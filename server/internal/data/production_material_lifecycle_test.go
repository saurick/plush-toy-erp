package data

import (
	"context"
	"errors"
	"io"
	"testing"
	"time"

	"server/internal/biz"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

func TestProductionOrderPreparationGroupsDemandAndRespectsWarehouseScope(t *testing.T) {
	ctx := context.Background()
	f, firstWarehouseID, firstLotID, facts := openProductionMaterialIssueFixture(t, "prep")
	draft := f.draft("PREP-SHARED", 10)
	second := draft.Items[0]
	second.LineNo = 2
	draft.Items = append(draft.Items, second)
	created, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{Draft: draft, ActorID: f.actorID, IdempotencyKey: "prep-create"})
	if err != nil {
		t.Fatal(err)
	}
	order, err := f.uc.Release(ctx, &biz.ProductionOrderAction{ID: created.Order.ID, ExpectedVersion: created.Order.Version, ActorID: f.actorID, IdempotencyKey: "prep-release"})
	if err != nil {
		t.Fatal(err)
	}
	if len(order.MaterialRequirements) != 2 {
		t.Fatalf("expected two lines with one material, got %d requirements", len(order.MaterialRequirements))
	}
	requirement := order.MaterialRequirements[0]
	issue, err := facts.CreateProductionMaterialIssueFromOrder(ctx, productionMaterialIssueInput(
		"PREP-ISSUE", "prep-issue", order.Order.ID, requirement.ProductionOrderItemID,
		requirement.ID, firstWarehouseID, firstLotID, decimal.NewFromInt(3),
	))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := facts.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}
	inventory := biz.NewInventoryUsecase(NewInventoryRepo(f.data, log.NewStdLogger(io.Discard)))
	secondWarehouse := createTestWarehouse(t, ctx, f.client, "PREP-SECOND")
	secondLot := createTestInventoryLot(t, ctx, inventory, biz.InventorySubjectMaterial, f.materialID, "PREP-SECOND")
	if _, err := inventory.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{
		SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID, WarehouseID: secondWarehouse.ID,
		LotID: &secondLot.ID, UnitID: f.unitID, TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: decimal.NewFromInt(15),
		SourceType: "TEST_PRODUCTION_PREPARATION", IdempotencyKey: "prep-second",
	}); err != nil {
		t.Fatal(err)
	}
	res, err := f.uc.GetProductionOrderPreparation(ctx, order.Order.ID, biz.WarehouseDataScope{
		Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{firstWarehouseID},
	})
	if err != nil {
		t.Fatal(err)
	}
	if res.State != biz.ProductionPreparationShort || len(res.Items) != 1 {
		t.Fatalf("scoped response=%#v", res)
	}
	row := res.Items[0]
	if row.PlannedQuantity.String() != "44" || row.IssuedQuantity.String() != "3" || row.RemainingQuantity.String() != "41" ||
		row.IssuableQuantity == nil || row.IssuableQuantity.String() != "27" || row.ShortageQuantity == nil || row.ShortageQuantity.String() != "14" {
		t.Fatalf("scoped row=%#v", row)
	}
	res, err = f.uc.GetProductionOrderPreparation(ctx, order.Order.ID, biz.WarehouseDataScope{Mode: biz.DataScopeModeAll})
	if err != nil {
		t.Fatal(err)
	}
	if res.State != biz.ProductionPreparationEnough || len(res.Items) != 1 || res.Items[0].IssuableQuantity.String() != "42" || res.Items[0].ShortageQuantity.String() != "0" {
		t.Fatalf("all-warehouse response=%#v", res)
	}
	res, err = f.uc.GetProductionOrderPreparation(ctx, order.Order.ID, biz.WarehouseDataScope{Mode: biz.DataScopeModeNone})
	if err != nil {
		t.Fatal(err)
	}
	if res.State != biz.ProductionPreparationUnknown || len(res.Items) != 1 ||
		res.Items[0].IssuableQuantity != nil || res.Items[0].ShortageQuantity != nil {
		t.Fatalf("restricted response=%#v", res)
	}
}

func TestProductionOrderAdjustmentReplaysAndUsesReplacementInWIPAndIssue(t *testing.T) {
	ctx := context.Background()
	f, warehouseID, lotID, facts := openProductionMaterialIssueFixture(t, "plan")
	order := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-PLAN", "plan")
	item := order.Items[0]
	original := order.MaterialRequirements[0]
	substitute := createTestMaterial(t, ctx, f.client, f.unitID, "PLAN-SUB")
	quantity := decimal.NewFromInt(5)
	input := &biz.ProductionOrderPlanAdjust{
		ID: order.Order.ID, ItemID: item.ID, ExpectedVersion: order.Order.Version, ActorID: f.actorID,
		PlannedQuantity: &quantity, RequirementID: original.ID, ReplacementMaterialID: substitute.ID,
		Reason: "测试改量及换料后的用料和工序", IdempotencyKey: "plan-amend",
	}
	changed, err := f.uc.AdjustProductionOrderPlan(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	if changed.Order.Version != order.Order.Version+1 || changed.PreviousPlan == nil ||
		!changed.PreviousPlan.Item.PlannedQuantity.Equal(item.PlannedQuantity) ||
		changed.PreviousPlan.MaterialRequirements[0].MaterialID != f.materialID {
		t.Fatalf("plan version/receipt did not retain old demand: %#v", changed)
	}
	current := changed.MaterialRequirements[0]
	if current.ID != original.ID || current.MaterialID != substitute.ID || current.PlannedQuantity.String() != "11" {
		t.Fatalf("expected 11 substitute units on stable need, got %#v", current)
	}
	replay, err := f.uc.AdjustProductionOrderPlan(ctx, input)
	if err != nil || replay.Order.Version != changed.Order.Version || replay.PreviousPlan == nil {
		t.Fatalf("old replay failed: %v", err)
	}
	wip, err := f.uc.GetProductionWIP(ctx, order.Order.ID)
	if err != nil || len(wip.Batches) != 1 || !wip.Batches[0].Quantity.Equal(quantity) {
		t.Fatalf("new WIP root was not executable: %v", err)
	}
	for _, operation := range wip.Operations {
		if !operation.PlannedQuantity.Equal(quantity) {
			t.Fatalf("operation still using the old plan: %#v", operation)
		}
	}
	ready, err := f.uc.GetProductionOrderPreparation(ctx, order.Order.ID, biz.WarehouseDataScope{Mode: biz.DataScopeModeAll})
	if err != nil || ready.State != biz.ProductionPreparationShort || len(ready.Items) != 1 ||
		ready.Items[0].MaterialID != substitute.ID || ready.Items[0].ShortageQuantity.String() != "11" {
		t.Fatalf("recheck included old material's stock: %#v err=%v", ready, err)
	}
	if _, err := facts.CreateProductionMaterialIssueFromOrder(ctx, productionMaterialIssueInput(
		"PLAN-WRONG-LOT", "plan-wrong-lot", order.Order.ID, item.ID,
		original.ID, warehouseID, lotID, decimal.NewFromInt(1),
	)); err == nil {
		t.Fatal("the old material's lot must not fulfill the substitute requirement")
	}
	inventory := biz.NewInventoryUsecase(NewInventoryRepo(f.data, log.NewStdLogger(io.Discard)))
	subLot := createTestInventoryLot(t, ctx, inventory, biz.InventorySubjectMaterial, substitute.ID, "PLAN-SUB-LOT")
	if _, err := inventory.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{
		SubjectType: biz.InventorySubjectMaterial, SubjectID: substitute.ID, WarehouseID: warehouseID,
		LotID: &subLot.ID, UnitID: f.unitID, TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: decimal.NewFromInt(12),
		SourceType: "TEST_PRODUCTION_ADJUST", IdempotencyKey: "plan-sub-stock",
	}); err != nil {
		t.Fatal(err)
	}
	issue, err := facts.CreateProductionMaterialIssueFromOrder(ctx, productionMaterialIssueInput(
		"PLAN-CORRECT-LOT", "plan-correct-lot", order.Order.ID, item.ID,
		original.ID, warehouseID, subLot.ID, decimal.NewFromInt(3),
	))
	if err != nil || issue.SubjectID != substitute.ID {
		t.Fatalf("replacement cannot issue through official source: %#v err=%v", issue, err)
	}
	if _, err := facts.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}
	ready, err = f.uc.GetProductionOrderPreparation(ctx, order.Order.ID, biz.WarehouseDataScope{Mode: biz.DataScopeModeAll})
	if err != nil || ready.State != biz.ProductionPreparationEnough || ready.Items[0].IssuedQuantity.String() != "3" ||
		ready.Items[0].RemainingQuantity.String() != "8" || ready.Items[0].IssuableQuantity.String() != "9" {
		t.Fatalf("posted substitute issue not reflected consistently: %#v err=%v", ready, err)
	}
	progress := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	checkProgress := func(issued, status string, pending int) {
		t.Helper()
		for view, id := range map[string]int{"orders": f.client.SalesOrder.Query().OnlyX(ctx).ID, "production": order.Order.ID} {
			q := biz.BusinessProgressQuery{View: view, ID: id, Access: biz.BusinessProgressAccess{Sales: true, Production: true}}
			detail, err := progress.Detail(ctx, q)
			if err != nil || detail.Row.MaterialTotal != 1 || detail.Row.MaterialPending != pending || len(detail.Sections.Materials) != 1 {
				t.Fatalf("%s: material summary = %+v, %v", view, detail, err)
			}
			row := detail.Sections.Materials[0]
			if row.ID != original.ID || row.ParentID != order.Order.ID || !row.MaterialReplaced ||
				row.Number != substitute.Code || row.Label != substitute.Name || row.OriginalQuantity != original.PlannedQuantity.String() ||
				row.Quantity != "11" || row.IssuedQuantity != issued || row.Status != status || row.Note != "" {
				t.Fatalf("%s: adjusted material = %+v", view, row)
			}
		}
	}
	checkProgress("3", "PENDING", 1)
	last, err := facts.CreateProductionMaterialIssueFromOrder(ctx, productionMaterialIssueInput(
		"PLAN-LAST", "plan-last", order.Order.ID, item.ID, original.ID, warehouseID, subLot.ID, decimal.NewFromInt(8),
	))
	if err != nil {
		t.Fatal(err)
	}
	checkProgress("3", "PENDING", 1)
	if _, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(last.ID, last.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}
	checkProgress("11", "ISSUED", 0)
}

func TestProductionMaterialReturnAfterHandworkPostsAndReversesOriginalBatch(t *testing.T) {
	ctx := context.Background()
	f, warehouseID, lotID, facts := openProductionMaterialIssueFixture(t, "return")
	order := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-RETURN", "return")
	item, requirement := order.Items[0], order.MaterialRequirements[0]
	issue, err := facts.CreateProductionMaterialIssueFromOrder(ctx, productionMaterialIssueInput(
		"RETURN-ISSUE", "return-issue", order.Order.ID, item.ID, requirement.ID,
		warehouseID, lotID, decimal.NewFromInt(10),
	))
	if err != nil {
		t.Fatal(err)
	}
	issue, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, ""))
	if err != nil {
		t.Fatal(err)
	}
	input := &biz.ProductionMaterialReturnCreate{
		SourceIssueID: issue.ID, Quantity: decimal.NewFromInt(5),
		Reason: "模拟退回完工剩余布料", IdempotencyKey: "return-draft",
	}
	if _, err := facts.CreateProductionMaterialReturn(ctx, input); !errors.Is(err, biz.ErrProductionMaterialReturnNotReady) {
		t.Fatalf("before handwork completion should refuse return, got %v", err)
	}
	handworkID := prepareProductionHandworkBatchForFactTest(t, ctx, f.client, item.ID, f.actorID)
	f.client.ProductionWIPBatch.UpdateOneID(handworkID).
		SetCompletedAt(time.Now()).SetStatus(biz.ProductionWIPStatusWaitingQuality).SaveX(ctx)
	inventory := NewInventoryRepo(f.data, log.NewStdLogger(io.Discard))
	stockKey := biz.InventoryBalanceKey{SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID, WarehouseID: warehouseID, LotID: &lotID, UnitID: f.unitID}
	checkStock := func(want string) {
		t.Helper()
		balance, err := inventory.GetInventoryBalance(ctx, stockKey)
		if err != nil || balance.Quantity.String() != want {
			t.Fatalf("stock want %s, got %#v, err %v", want, balance, err)
		}
	}
	created, err := facts.CreateProductionMaterialReturn(ctx, input)
	if err != nil || created.Status != biz.OperationalFactStatusDraft ||
		created.SourceID == nil || *created.SourceID != issue.ID || created.LotID == nil || *created.LotID != lotID {
		t.Fatalf("handwork complete, before finished-goods receipt should permit original-batch draft: %#v %v", created, err)
	}
	draftReplay, err := facts.CreateProductionMaterialReturn(ctx, input)
	if err != nil || draftReplay.ID != created.ID || draftReplay.FactNo != created.FactNo || len(created.FactNo) < 16 || created.FactNo[:4] != "PRT-" || created.FactNo == "PRT-"+input.IdempotencyKey {
		t.Fatalf("server numbering draftReplay: %+v %v", draftReplay, err)
	}
	checkReview := func(wantReturn, wantNet string, count int) {
		t.Helper()
		_, rows, err := f.uc.GetMaterialReview(ctx, order.Order.ID, biz.WarehouseDataScope{Mode: biz.DataScopeModeAll})
		if err != nil || len(rows) != 1 || rows[0].Returned.String() != wantReturn || rows[0].Net.String() != wantNet || rows[0].Difference == nil || !rows[0].Difference.Equal(rows[0].Net.Sub(requirement.PlannedQuantity)) || len(rows[0].Entries) != count {
			t.Fatalf("review %v: %#v", err, rows)
		}
		_, hidden, err := f.uc.GetMaterialReview(ctx, order.Order.ID, biz.WarehouseDataScope{Mode: biz.DataScopeModeNone})
		if err != nil || len(hidden) != 1 || len(hidden[0].Entries) != 0 {
			t.Fatalf("restricted review %v: %#v", err, hidden)
		}
	}
	checkReview("0", "10", 1)
	checkStock("20")
	deniedCtx := biz.WithWarehouseDataScope(ctx, biz.WarehouseDataScope{Mode: biz.DataScopeModeNone})
	if _, err := facts.PostProductionFact(deniedCtx, operationalFactStatusMutation(created.ID, created.Version, f.actorID, "")); !errors.Is(err, biz.ErrDataScopeForbidden) {
		t.Fatalf("insufficient warehouse scope should reject approval: %v", err)
	}
	posted, err := facts.PostProductionFact(ctx, operationalFactStatusMutation(created.ID, created.Version, f.actorID, ""))
	if err != nil || posted.Status != biz.OperationalFactStatusPosted {
		t.Fatalf("posting material return failed: %#v %v", posted, err)
	}
	checkStock("25")
	checkReview("5", "5", 2)
	replay, err := facts.PostProductionFact(ctx, operationalFactStatusMutation(created.ID, created.Version, f.actorID, ""))
	if err != nil || replay.ID != posted.ID {
		t.Fatalf("posting replay failed: %#v %v", replay, err)
	}
	checkStock("25")
	over := *input
	over.FactNo, over.IdempotencyKey, over.Quantity = "RETURN-OVER", "return-over", decimal.NewFromInt(6)
	if _, err := facts.CreateProductionMaterialReturn(ctx, &over); !errors.Is(err, biz.ErrProductionMaterialReturnQuantity) {
		t.Fatalf("cumulative overshoot should reject: %v", err)
	}
	if _, err := facts.CancelPostedProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, "模拟冲正原领料")); !errors.Is(err, biz.ErrProductionMaterialReturnLinked) {
		t.Fatalf("source issue must remain while return is effective, got %v", err)
	}
	cancelled, err := facts.CancelPostedProductionFact(ctx, operationalFactStatusMutation(posted.ID, posted.Version, f.actorID, "模拟冲正退仓"))
	if err != nil || cancelled.Status != biz.OperationalFactStatusCancelled {
		t.Fatalf("return reversal failed: %#v %v", cancelled, err)
	}
	checkStock("20")
	checkReview("0", "10", 1)
}
