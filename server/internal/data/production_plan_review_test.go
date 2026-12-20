package data

import (
	"context"
	"errors"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"

	"github.com/shopspring/decimal"
)

func TestProductionPlanReviewApprovesOnlyRemainingDemand(t *testing.T) {
	ctx := t.Context()
	f, w, lot, facts := openProductionMaterialIssueFixture(t, "replan")
	order := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-REPLAN", "replan")
	item := order.Items[0]
	material := order.MaterialRequirements[0]
	issue := func(key string, n int64) {
		draft, err := facts.CreateProductionMaterialIssueFromOrder(ctx, productionMaterialIssueInput("REPLAN-"+key, key, order.Order.ID, item.ID, material.ID, w, lot, decimal.NewFromInt(n)))
		if err != nil {
			t.Fatal(err)
		}
		if _, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(draft.ID, draft.Version, f.actorID, "")); err != nil {
			t.Fatal(err)
		}
	}
	issue("A", 3)
	qty := decimal.NewFromInt(5)
	submit := biz.ProductionOrderPlanAdjust{ID: order.Order.ID, ItemID: item.ID, ActorID: f.actorID, ExpectedVersion: order.Order.Version, Reason: "调整未投入余量", IdempotencyKey: "changed", PlannedQuantity: &qty}
	if _, err := f.uc.AdjustProductionOrderPlan(ctx, &submit); !errors.Is(err, biz.ErrProductionOrderPlanAlreadyCommitted) {
		t.Fatalf("unreviewed change: %v", err)
	}
	submit.ReviewAction = biz.ProductionPlanSubmit
	pending, err := f.uc.AdjustProductionOrderPlan(ctx, &submit)
	if err != nil {
		t.Fatal(err)
	}
	snap := pending.Order.PlanReview
	if snap == nil || snap.Decision != "" || pending.Items[0].PlannedQuantity.String() != "10" || len(snap.Materials) != 1 || snap.Materials[0].Issued != "3" || snap.Materials[0].Required != "11" || snap.Materials[0].Remaining != "8" {
		t.Fatalf("invalid submitted plan %+v", snap)
	}
	decide := biz.ProductionOrderPlanAdjust{ID: order.Order.ID, ItemID: item.ID, ExpectedVersion: pending.Order.Version, ActorID: f.actorID, ReviewAction: biz.ProductionPlanApprove, IdempotencyKey: "approve", Reason: "按余量审批"}
	if _, err := f.uc.AdjustProductionOrderPlan(ctx, &decide); !errors.Is(err, biz.ErrProductionReviewSelf) {
		t.Fatalf("self approval %v", err)
	}
	decide.ActorID = f.client.AdminUser.Create().SetUsername("review-manager").SetPasswordHash("test-password-hash").SaveX(ctx).ID
	issue("B", 2)
	if _, err := f.uc.AdjustProductionOrderPlan(ctx, &decide); !errors.Is(err, biz.ErrProductionReviewStale) {
		t.Fatalf("recheck %v", err)
	}
	reject := decide
	reject.ReviewAction = biz.ProductionPlanReject
	reject.IdempotencyKey = "reject"
	rejected, err := f.uc.AdjustProductionOrderPlan(ctx, &reject)
	if err != nil || rejected.Order.PlanReview.Decision != "reject" || rejected.Items[0].PlannedQuantity.String() != "10" {
		t.Fatalf("reject %v", err)
	}
	submit.ExpectedVersion = rejected.Order.Version
	submit.IdempotencyKey = "resubmit"
	next, err := f.uc.AdjustProductionOrderPlan(ctx, &submit)
	if err != nil {
		t.Fatal(err)
	}
	decide.ExpectedVersion = next.Order.Version
	approved, err := f.uc.AdjustProductionOrderPlan(ctx, &decide)
	if err != nil || approved.Order.PlanReview.Decision != "approve" || approved.Items[0].PlannedQuantity.String() != "5" || approved.MaterialRequirements[0].IssuedQuantity.String() != "5" {
		t.Fatalf("approval: %+v %v", approved, err)
	}
	replay, err := f.uc.AdjustProductionOrderPlan(ctx, &decide)
	if err != nil || replay.Order.Version != approved.Order.Version {
		t.Fatalf("approval replay %v", err)
	}
	ready, err := f.uc.GetProductionOrderPreparation(ctx, order.Order.ID, biz.WarehouseDataScope{Mode: biz.DataScopeModeAll})
	if err != nil || ready.Items[0].RemainingQuantity.String() != "6" || ready.OrderVersion != approved.Order.Version {
		t.Fatalf("recheck: %+v %v", ready, err)
	}
	submit.ExpectedVersion = approved.Order.Version
	submit.IdempotencyKey = "below"
	qty = decimal.NewFromInt(1)
	if _, err := f.uc.AdjustProductionOrderPlan(ctx, &submit); !errors.Is(err, biz.ErrProductionOrderPlanBelowIssue) {
		t.Fatalf("cannot spend issued quantity twice: %v", err)
	}
}

// A material change can concern an unused trim even after the cutting
// contract has been assigned. Neither the assigned cloth nor its batch moves.
func TestProductionReplanPreservesAssignedClothAndChangesOnlyUnusedTrim(t *testing.T) {
	ctx := t.Context()
	var trim *ent.Material
	f := openProductionOrderRepoTest(t, "replan-assigned", func(ctx context.Context, client *ent.Client, unitID, bomID int) {
		trim = createTestMaterial(t, ctx, client, unitID, "REPLAN-TRIM")
		client.BOMItem.Create().SetBomHeaderID(bomID).SetMaterialID(trim.ID).SetQuantity(decimal.NewFromInt(1)).SetUnitID(unitID).SetLossRate(decimal.Zero).SaveX(ctx)
	})
	manager := f.client.AdminUser.Create().SetUsername("substitute-manager").SetPasswordHash("test-password-hash").SaveX(ctx).ID
	processes := createProductionWIPRouteProcesses(t, ctx, f.client)
	flow := releaseProductionWIPRoute(t, ctx, f, "MO-REPLAN-ASSIGNED", 10, false)
	batch := flow.Batches[0]
	cloth, other := flow.MaterialRequirements[0], flow.MaterialRequirements[1]
	if cloth.MaterialID == trim.ID {
		cloth, other = other, cloth
	}
	supplier := f.client.Supplier.Create().SetCode("REVIEW-OUT").SetName("模拟委外").SetSupplierType("outsourcing").SaveX(ctx)
	contract := f.client.OutsourcingOrder.Create().SetOutsourcingOrderNo("REVIEW-OUT-1").SetSupplierID(supplier.ID).SetOrderDate(time.Now().UTC()).SetLifecycleStatus(biz.OutsourcingOrderStatusConfirmed).SaveX(ctx)
	line := f.client.OutsourcingOrderItem.Create().SetOutsourcingOrderID(contract.ID).SetLineNo(1).SetSubjectType(biz.OutsourcingOrderSubjectMaterial).SetMaterialID(cloth.MaterialID).SetProcessID(processes[biz.ProductionWIPOperationFabricProcessing].ID).SetUnitID(f.unitID).SetOutsourcingQuantity(cloth.PlannedQuantity).SetLineStatus(biz.OutsourcingOrderItemStatusOpen).SaveX(ctx)
	assigned, err := f.uc.AssignProductionWIPExecution(ctx, &biz.ProductionWIPAction{ProductionOrderID: flow.ProductionOrderID, BatchID: batch.ID, ExpectedVersion: batch.Version, ActorID: manager, IdempotencyKey: "assign-only-cloth", ExecutionMode: biz.ProductionWIPExecutionOutsourced, OutsourcingAllocations: []biz.ProductionWIPOutsourcingAllocationInput{{OutsourcingOrderItemID: line.ID, ProductionOrderMaterialRequirementID: &cloth.ID}}})
	if err != nil {
		t.Fatal(err)
	}
	alternative := createTestMaterial(t, ctx, f.client, f.unitID, "REPLAN-TRIM-B")
	amount := decimal.NewFromInt(9)
	req := biz.ProductionOrderPlanAdjust{ID: flow.ProductionOrderID, ItemID: batch.ProductionOrderItemID, ExpectedVersion: assigned.ProductionOrder.Version, ActorID: f.actorID, ReviewAction: biz.ProductionPlanSubmit, Reason: "核对外发后余量", IdempotencyKey: "cannot-cut", PlannedQuantity: &amount}
	if _, err := f.uc.AdjustProductionOrderPlan(ctx, &req); !errors.Is(err, biz.ErrProductionReviewCommitted) {
		t.Fatalf("assigned quantity changed: %v", err)
	}
	req.PlannedQuantity = nil
	req.RequirementID = cloth.ID
	req.ReplacementMaterialID = alternative.ID
	if _, err := f.uc.AdjustProductionOrderPlan(ctx, &req); !errors.Is(err, biz.ErrProductionOrderReplacementUsed) {
		t.Fatalf("allocated material changed: %v", err)
	}
	req.RequirementID = other.ID
	pending, err := f.uc.AdjustProductionOrderPlan(ctx, &req)
	if err != nil {
		t.Fatal(err)
	}
	if r := pending.Order.PlanReview; r.CommittedQuantity != "10" || r.RemainingQuantity != "0" || r.ReplacementID != alternative.ID {
		t.Fatalf("wrong execution basis %+v", r)
	}
	decision := biz.ProductionOrderPlanAdjust{ID: req.ID, ItemID: req.ItemID, ExpectedVersion: pending.Order.Version, ActorID: f.actorID, ReviewAction: biz.ProductionPlanWithdraw, Reason: "复核规格", IdempotencyKey: "retract"}
	withdrawn, err := f.uc.AdjustProductionOrderPlan(ctx, &decision)
	if err != nil || withdrawn.Order.PlanReview.Decision != "withdraw" {
		t.Fatalf("withdraw %v", err)
	}
	req.ExpectedVersion = withdrawn.Order.Version
	req.IdempotencyKey = "new-request"
	pending, err = f.uc.AdjustProductionOrderPlan(ctx, &req)
	if err != nil {
		t.Fatal(err)
	}
	decision.ExpectedVersion = pending.Order.Version
	decision.ActorID = manager
	decision.ReviewAction = biz.ProductionPlanApprove
	decision.IdempotencyKey = "confirm"
	result, err := f.uc.AdjustProductionOrderPlan(ctx, &decision)
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range result.MaterialRequirements {
		if r.ID == cloth.ID && r.MaterialID != cloth.MaterialID || r.ID == other.ID && r.MaterialID != alternative.ID {
			t.Fatalf("wrong substitution %+v", r)
		}
	}
	wip, err := f.uc.GetProductionWIP(ctx, req.ID)
	if err != nil || len(wip.OutsourcingAllocations) != 1 || wip.Batches[0].Version != assigned.Batches[0].Version || !wip.Batches[0].Quantity.Equal(batch.Quantity) {
		t.Fatalf("assignment changed: %v", err)
	}
}
