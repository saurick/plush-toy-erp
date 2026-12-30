package data

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent/productionwipbatch"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

func TestProductionCostReviewReplaysAndCarries(t *testing.T) {
	ctx := context.Background()
	f, warehouse, lot, facts := openProductionMaterialIssueFixture(t, "cost-review")
	a := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-COST-01", "cost-test")
	in := productionMaterialIssueInput("COST-ISSUE", "cost-issue", a.Order.ID, a.Items[0].ID, a.MaterialRequirements[0].ID, warehouse, lot, decimal.NewFromInt(10))
	in.OccurredAt = *a.Order.ReleasedAt
	issue, err := facts.CreateProductionMaterialIssueFromOrder(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}
	now := a.Order.ReleasedAt.In(time.FixedZone("CST", 8*3600))
	q := biz.CostQuery{Actor: f.actorID, OrderID: a.Order.ID, Period: now.Format("2006-01"), Input: &biz.CostInput{Labor: "0", Overhead: "0", Closing: "20", ClosingSource: "盘点"}}
	skipped := q
	skipped.Period = now.AddDate(0, 0, 1-now.Day()).AddDate(0, 1, 0).Format("2006-01")
	skipped.Key = "skip"
	skipped.Save = true
	skipped.Basis = biz.CostDigest("empty")
	var reason *biz.CostValidation
	if _, err = f.uc.Costs(ctx, skipped); !errors.As(err, &reason) || !strings.Contains(reason.Message, "未来月份") {
		t.Fatalf("future month: %v", err)
	}
	if _, err = (&productionOrderRepo{data: f.data}).saveProductionCost(ctx, skipped, now.AddDate(0, 2, 0)); !errors.As(err, &reason) || !strings.Contains(reason.Message, "不能跳月") {
		t.Fatalf("expected skipped month denied, got %v", err)
	}
	preview, err := f.uc.Costs(ctx, q)
	if err != nil || len(preview) != 1 || len(preview[0].Rows) != 1 || preview[0].Total != nil {
		t.Fatalf("preview: %v %v", preview, err)
	}
	k := preview[0].Rows[0].Key
	q.Input.Materials = map[string]biz.CostConfirmation{k: {Price: "2.5", PriceSource: "计价单", Remaining: "2"}}
	q.Save = true
	q.Key = "cost-1"
	q.Basis = preview[0].Basis
	saved, err := f.uc.Costs(ctx, q)
	if err != nil || saved[0].Revision != 1 || saved[0].Finished.String() != "0" {
		t.Fatalf("save: %v %v", saved, err)
	}
	if _, err = f.uc.Costs(ctx, q); err != nil {
		t.Fatal(err)
	}
	q.Input.Labor = "9"
	if _, err = f.uc.Costs(ctx, q); !errors.Is(err, biz.ErrIdempotencyConflict) {
		t.Fatalf("expected idempotency conflict: %v", err)
	}
	q.Key = "another-attempt"
	if _, err = f.uc.Costs(ctx, q); !errors.Is(err, biz.ErrProductionOrderConflict) {
		t.Fatalf("expected stale revision: %v", err)
	}
	previous := q.Period
	q.Period = now.AddDate(0, 0, 1-now.Day()).AddDate(0, 1, 0).Format("2006-01")
	q.Save = false
	q.Input = &biz.CostInput{Labor: "0", Overhead: "0", Closing: "25", ClosingSource: "次月盘点", Materials: map[string]biz.CostConfirmation{k: {Remaining: "0"}}}
	next, err := f.uc.Costs(ctx, q)
	if err != nil || next[0].Opening.String() != "20" || next[0].Finished.String() != "0" || next[0].Total.String() != "25" || next[0].PriorFinished.String() != "0" {
		t.Fatalf("next: %v %v", next, err)
	}
	history, err := f.uc.Costs(ctx, biz.CostQuery{Period: previous, Actor: f.actorID})
	if err != nil || len(history) != 1 || history[0].Actor == "" || history[0].Finished.String() != "0" {
		t.Fatalf("history %v %v", err, history)
	}
}

func TestProductionCostLotPriceFromPostedPurchase(t *testing.T) {
	f := openProductionWIPQualityTestFixture(t, "cost-price")
	ctx := f.ctx
	fixture := createInventoryTestFixtures(t, ctx, f.client)
	source := createApprovedPurchaseOrderItemForReceiptTest(t, ctx, f.client, fixture, "COST", decimal.NewFromInt(10))
	f.client.PurchaseOrderItem.UpdateOneID(source.ID).SetUnitPrice(decimal.NewFromInt(5)).SetAmount(decimal.NewFromInt(50)).SaveX(ctx)
	receipt, err := f.uc.CreatePurchaseReceiptFromPurchaseOrder(ctx, &biz.PurchaseReceiptFromPurchaseOrderCreate{
		PurchaseOrderID: source.PurchaseOrderID, ReceiptNo: "COST-RK", ReceivedAt: time.Now(), IdempotencyKey: "cost-receive", Lines: []biz.PurchaseReceiptOrderLine{{PurchaseOrderItemID: source.ID, WarehouseID: fixture.warehouseID, Quantity: decimal.NewFromInt(4), LotNo: stringPtr("COST-LOT")}},
	})
	if err != nil {
		t.Fatal(err)
	}
	passAllPurchaseReceiptQualityInspections(t, ctx, f.uc, receipt.ID)
	posted, err := f.uc.PostPurchaseReceipt(ctx, receipt.ID)
	if err != nil {
		t.Fatal(err)
	}
	item := posted.Items[0]
	if item.LotID == nil {
		t.Fatal("missing lot")
	}
	key := "1:1:本厂"
	check := func(until time.Time, unit int) *biz.CostMaterial {
		t.Helper()
		row := &biz.CostMaterial{}
		if err := priceCostLots(ctx, f.client, map[string]int{key: *item.LotID}, map[string]*biz.CostMaterial{key: row}, map[int]*biz.ProductionOrderMaterialRequirement{1: {MaterialID: item.MaterialID, UnitID: unit}}, until); err != nil {
			t.Fatal(err)
		}
		return row
	}
	if row := check(time.Now().Add(time.Hour), item.UnitID); row.Price == nil || row.Price.String() != "5" || row.PriceSource == "" {
		t.Fatalf("missing purchase evidence: %+v", row)
	}
	if check(time.Now().Add(-time.Hour), item.UnitID).Price != nil || check(time.Now().Add(time.Hour), item.UnitID+1).Price != nil {
		t.Fatal("borrowed a future or mismatched price")
	}
}

func TestProductionCostEstimateRequiresRepricingAndBlocking(t *testing.T) {
	ctx := context.Background()
	f, warehouse, lot, facts := openProductionMaterialIssueFixture(t, "estimate-review")
	a := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-COST-EST", "estimate")
	in := productionMaterialIssueInput("EST-ISSUE", "est-issue", a.Order.ID, a.Items[0].ID, a.MaterialRequirements[0].ID, warehouse, lot, decimal.NewFromInt(10))
	in.OccurredAt = *a.Order.ReleasedAt
	issue, err := facts.CreateProductionMaterialIssueFromOrder(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}
	period := in.OccurredAt.In(time.FixedZone("CST", 8*3600)).Format("2006-01")
	q := biz.CostQuery{Actor: f.actorID, OrderID: a.Order.ID, Period: period, Input: &biz.CostInput{Labor: "0", Overhead: "0", Closing: "20", ClosingSource: "月末盘点"}}
	preview, err := f.uc.Costs(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	k := preview[0].Rows[0].Key
	q.Input.Materials = map[string]biz.CostConfirmation{k: {Price: "2", PriceSource: "本月暂估单", Estimate: true, Remaining: "0"}}
	q.Save = true
	q.Key = "est-a"
	q.Basis = preview[0].Basis
	first, err := f.uc.Costs(ctx, q)
	if err != nil || !first[0].Estimated || first[0].Total.String() != "20" {
		t.Fatalf("estimate %v %v", first, err)
	}
	_, to, _ := biz.CostMonth(period)
	next := biz.CostQuery{Actor: f.actorID, OrderID: q.OrderID, Period: to.Format("2006-01"), Input: &biz.CostInput{Labor: "0", Overhead: "0", Closing: "25", ClosingSource: "次月盘点"}}
	var reason *biz.CostValidation
	if _, err = f.uc.Costs(ctx, next); !errors.As(err, &reason) {
		t.Fatalf("carried estimate %v", err)
	}
	q.Input.Materials[k] = biz.CostConfirmation{Price: "2.5", PriceSource: "本月结算价", Remaining: "0"}
	q.Input.Closing = "25"
	q.Save = false
	q.Revision = 1
	priced, err := f.uc.Costs(ctx, q)
	if err != nil || priced[0].Estimated || priced[0].Rows[0].Adjustment.String() != "5" {
		t.Fatalf("repricing %v %v", priced, err)
	}
	q.Save = true
	q.Key = "est-b"
	q.Basis = priced[0].Basis
	if _, err = f.uc.Costs(ctx, q); err != nil {
		t.Fatal(err)
	}
	carried, err := f.uc.Costs(ctx, next)
	if err != nil || carried[0].Opening.String() != "25" {
		t.Fatalf("opening %v %v", carried, err)
	}
	next.Save = true
	next.Key = "carry-b"
	next.Basis = carried[0].Basis
	repo := &productionOrderRepo{data: f.data}
	if _, err = repo.saveProductionCost(ctx, next, to.Add(-time.Nanosecond)); !errors.As(err, &reason) || reason.Message != "未来月份仅可试算，请到当月再保存" {
		t.Fatalf("premature carry: %v", err)
	}
	if _, err = repo.saveProductionCost(ctx, next, to); err != nil {
		t.Fatal(err)
	}
	if replay, err := f.uc.Costs(ctx, next); err != nil || replay[0].Revision != 1 {
		t.Fatalf("carry replay: %v %v", replay, err)
	}
	q.Key = "est-c"
	if _, err = f.uc.Costs(ctx, q); !errors.As(err, &reason) {
		t.Fatalf("changed a referenced month: %v", err)
	}
	records, err := f.uc.Costs(ctx, biz.CostQuery{Actor: f.actorID, Period: period})
	if err != nil || len(records) != 2 || !records[1].Estimated || records[1].Total.String() != "20" || records[0].Total.String() != "25" {
		t.Fatalf("immutable versions %v %v", records, err)
	}
}

func TestProductionMaterialReturnPostgresFrozenCostCorrection(t *testing.T) {
	ctx := t.Context()
	f := openProductionOrderPGFixture(t)
	a := f.createReleasedOrder(t, ctx, "cost")
	item := a.Items[0]
	handwork := f.client.ProductionWIPBatch.Query().Where(productionwipbatch.ProductionOrderItemID(item.ID), productionwipbatch.Status(biz.ProductionWIPStatusAccepted)).OnlyX(ctx)
	f.client.ProductionWIPBatch.UpdateOneID(handwork.ID).SetCompletedAt(time.Now()).SetStatus(biz.ProductionWIPStatusWaitingQuality).SaveX(ctx)
	inventory := NewInventoryRepo(f.data, log.NewStdLogger(io.Discard))
	lot := createTestInventoryLot(t, ctx, biz.NewInventoryUsecase(inventory), biz.InventorySubjectMaterial, f.materialID, "COST-"+f.suffix)
	key := biz.InventoryBalanceKey{SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID, WarehouseID: f.materialWarehouseID, LotID: &lot.ID, UnitID: f.unitID}
	_, err := inventory.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{SubjectType: key.SubjectType, SubjectID: key.SubjectID, WarehouseID: key.WarehouseID, LotID: key.LotID, UnitID: key.UnitID, TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: decimal.NewFromInt(30), SourceType: "TEST_PRODUCTION_RETURN", IdempotencyKey: "open-" + f.suffix})
	if err != nil {
		t.Fatal(err)
	}
	at := *a.Order.ReleasedAt
	in := productionMaterialIssueInput("CI-"+f.suffix, "issue-"+f.suffix, a.Order.ID, item.ID, a.MaterialRequirements[0].ID, f.materialWarehouseID, lot.ID, decimal.NewFromInt(10))
	in.OccurredAt = at
	issue, err := f.factUC.CreateProductionMaterialIssueFromOrder(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.factUC.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}
	ret, err := f.factUC.CreateProductionMaterialReturn(ctx, &biz.ProductionMaterialReturnCreate{FactNo: "CR-" + f.suffix, SourceIssueID: issue.ID, Quantity: decimal.NewFromInt(2), Reason: "月末退回余料", IdempotencyKey: "return-" + f.suffix, OccurredAt: at, OccurredAtSpecified: true})
	if err != nil {
		t.Fatal(err)
	}
	ret, err = f.factUC.PostProductionFact(ctx, operationalFactStatusMutation(ret.ID, ret.Version, f.actorID, ""))
	if err != nil {
		t.Fatal(err)
	}
	repo := &productionOrderRepo{data: f.data}
	period := at.In(time.FixedZone("CST", 8*3600)).Format("2006-01")
	_, next, _ := biz.CostMonth(period)
	q := biz.CostQuery{OrderID: a.Order.ID, Actor: f.actorID, Period: period, Input: &biz.CostInput{Labor: "0", Overhead: "0", Closing: "80", ClosingSource: "在制盘点"}}
	preview := func() biz.ProductionCost {
		t.Helper()
		rows, err := f.uc.Costs(ctx, q)
		if err != nil {
			t.Fatal(err)
		}
		return rows[0]
	}
	save := func(id string, when time.Time) biz.ProductionCost {
		t.Helper()
		record := preview()
		request := q
		request.Key, request.Save, request.Basis, request.Revision = id+f.suffix, true, record.Basis, record.Revision
		rows, err := repo.saveProductionCost(ctx, request, when)
		if err != nil {
			t.Fatal(err)
		}
		replay, err := repo.saveProductionCost(ctx, request, when)
		if err != nil || biz.CostDigest(rows) != biz.CostDigest(replay) {
			t.Fatalf("replay: %v", err)
		}
		return rows[0]
	}
	material := preview().Rows[0].Key
	q.Input.Materials = map[string]biz.CostConfirmation{material: {Remaining: "0", Price: "10", PriceSource: "核价凭证"}}
	first := save("first", at)
	if first.Total == nil || first.Total.String() != "80" {
		t.Fatalf("first %+v", first)
	}
	q.Period = next.Format("2006-01")
	q.Input.Materials = nil
	if saved := save("second", next); saved.Total == nil || saved.Total.String() != "80" {
		t.Fatalf("second %+v", saved)
	}
	if _, err = f.factUC.CancelPostedProductionFact(ctx, operationalFactStatusMutation(ret.ID, ret.Version, f.actorID, "冲销退料")); err != nil {
		t.Fatal(err)
	}
	balance, err := inventory.GetInventoryBalance(ctx, key)
	if err != nil || balance.Quantity.String() != "20" {
		t.Fatalf("inventory %+v %v", balance, err)
	}
	q.Input.Closing = "100"
	for _, id := range []string{"adjust", "repeat"} {
		revised := save(id, next)
		if revised.Total == nil || revised.Total.String() != "100" || len(revised.Rows) != 1 || revised.Rows[0].PriorPeriod != period || revised.Rows[0].Amount.String() != "20" || len(revised.Rows[0].Documents) != 2 {
			t.Fatalf("adjustment %+v", revised)
		}
	}
	q.Period = next.AddDate(0, 1, 0).Format("2006-01")
	if later := preview(); later.Total == nil || later.Total.String() != "100" || len(later.Rows) != 0 {
		t.Fatalf("duplicate carry %+v", later)
	}
	old, err := f.uc.Costs(ctx, biz.CostQuery{Actor: f.actorID, OrderID: q.OrderID, Period: period})
	if err != nil || len(old) != 1 || old[0].Total.String() != "80" || old[0].Revision != 1 {
		t.Fatalf("prior changed %+v %v", old, err)
	}
}

func TestProductionCostRestoreManualPriceAfterPurchaseConfirmation(t *testing.T) {
	for _, estimated := range []bool{false, true} {
		for _, newPrice := range []int64{4, 5, 6} {
			t.Run(fmt.Sprintf("estimated=%t/price=%d", estimated, newPrice), func(t *testing.T) {
				ctx := t.Context()
				f, wh, _, facts := openProductionMaterialIssueFixture(t, "repricing")
				logger := log.NewStdLogger(io.Discard)
				inv := biz.NewInventoryUsecase(NewInventoryRepo(f.data, logger))
				source := createApprovedPurchaseOrderItemForReceiptTest(t, ctx, f.client, inventoryTestFixtures{materialID: f.materialID, unitID: f.unitID}, "COST-REP", decimal.NewFromInt(10))
				po := f.client.PurchaseOrder.GetX(ctx, source.PurchaseOrderID)
				a := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-REPRICE", "reprice")
				receipt, err := inv.CreatePurchaseReceiptFromPurchaseOrder(ctx, &biz.PurchaseReceiptFromPurchaseOrderCreate{
					PurchaseOrderID: po.ID, ReceiptNo: "PR-REP", ReceivedAt: *a.Order.ReleasedAt, IdempotencyKey: "rep-receive", Lines: []biz.PurchaseReceiptOrderLine{{PurchaseOrderItemID: source.ID, WarehouseID: wh, Quantity: decimal.NewFromInt(10), LotNo: stringPtr("REP-LOT")}}})
				if err != nil {
					t.Fatal(err)
				}
				passAllPurchaseReceiptQualityInspections(t, ctx, inv, receipt.ID)
				posted, err := inv.PostPurchaseReceipt(ctx, receipt.ID)
				if err != nil {
					t.Fatal(err)
				}
				lot := *posted.Items[0].LotID
				in := productionMaterialIssueInput("REP-ISSUE", "rep-issue", a.Order.ID, a.Items[0].ID, a.MaterialRequirements[0].ID, wh, lot, decimal.NewFromInt(10))
				in.OccurredAt = *a.Order.ReleasedAt
				issue, err := facts.CreateProductionMaterialIssueFromOrder(ctx, in)
				if err != nil {
					t.Fatal(err)
				}
				if _, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, "")); err != nil {
					t.Fatal(err)
				}
				q := biz.CostQuery{OrderID: a.Order.ID, Actor: f.actorID, Period: in.OccurredAt.In(time.FixedZone("CST", 8*3600)).Format("2006-01"), Input: &biz.CostInput{Labor: "0", Overhead: "0", Closing: "50", ClosingSource: "盘点"}}
				rows, err := f.uc.Costs(ctx, q)
				if err != nil || len(rows[0].Rows) != 1 {
					t.Fatalf("preview %v %v", rows, err)
				}
				key := rows[0].Rows[0].Key
				manual := biz.CostConfirmation{Price: "5", PriceSource: "财务核价单", Remaining: "0", Reason: "材料复核", Estimate: estimated}
				q.Input.Materials = map[string]biz.CostConfirmation{key: manual}
				q.Save, q.Key, q.Basis = true, "rep-save", rows[0].Basis
				saved, err := f.uc.Costs(ctx, q)
				if err != nil {
					t.Fatal(err)
				}
				price := decimal.NewFromInt(newPrice)
				due := po.PurchaseDate.AddDate(0, 0, 10)
				_, err = biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(f.data, logger)).CompletePurchaseOrderTerms(ctx, &biz.PurchaseOrderTermsCompletion{ID: po.ID, ExpectedVersion: po.Version, ActorID: f.actorID, IdempotencyKey: "rep-terms", ExpectedArrivalDate: &due, Items: []biz.PurchaseOrderTermsItem{{ID: source.ID, UnitPrice: &price, ExpectedArrivalDate: &due}}})
				if err != nil {
					t.Fatal(err)
				}
				q.Save = false
				q.Input = &saved[0].Input
				if newPrice < 5 {
					recovered, err := f.uc.Costs(ctx, q)
					if err != nil || len(recovered[0].Problems) == 0 || recovered[0].Input.Materials[key].Price != "" {
						t.Fatalf("lower price must allow correcting WIP %+v %v", recovered, err)
					}
					invalid := q
					invalid.Basis, invalid.Key, invalid.Revision, invalid.Save = recovered[0].Basis, "reject-closing", 1, true
					if _, err = f.uc.Costs(ctx, invalid); err == nil {
						t.Fatal("invalid closing posted")
					}
				}
				q.Input.Closing = price.Mul(decimal.NewFromInt(10)).String()
				preview, err := f.uc.Costs(ctx, q)
				if err != nil {
					t.Fatal(err)
				}
				row := preview[0].Rows[0]
				if row.Price == nil || !row.Price.Equal(price) || !strings.Contains(row.PriceSource, "正式补价") || row.Adjustment == nil || row.Adjustment.IntPart() != 10*(newPrice-5) || preview[0].Input.Materials[key].Price != "" || preview[0].Input.Materials[key].Reason != manual.Reason || q.Input.Materials[key] != manual {
					t.Fatalf("invalid recovery %+v %+v", row, preview[0].Input)
				}
				changed := manual
				changed.Price = "9"
				q.Input.Materials[key] = changed
				if _, err = f.uc.Costs(ctx, q); err == nil {
					t.Fatal("unexpected manual override")
				}
				q.Input = &preview[0].Input
				q.Save, q.Key, q.Basis, q.Revision = true, "rep-confirm", preview[0].Basis, 1
				if _, err = f.uc.Costs(ctx, q); err != nil {
					t.Fatal(err)
				}
				history, err := f.uc.Costs(ctx, biz.CostQuery{OrderID: a.Order.ID, Period: q.Period, Actor: f.actorID})
				if err != nil || len(history) != 2 || history[1].Input.Materials[key] != manual {
					t.Fatalf("lost price evidence %v %v", history, err)
				}
			})
		}
	}
}

func TestProductionCostPriorIssueBackfillThenCancellation(t *testing.T) {
	for name, input := range map[string]string{"omitted": `{}`, "null": `{"notes":null}`, "empty": `{"notes":{}}`} {
		t.Run(name, func(t *testing.T) { checkCanceledCostSource(t, input) })
	}
}

func checkCanceledCostSource(t *testing.T, input string) {
	t.Helper()
	ctx := t.Context()
	f, wh, lot, facts := openProductionMaterialIssueFixture(t, "cost-backfill")
	a := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-LATE", "late")
	at := *a.Order.ReleasedAt
	period := at.In(time.FixedZone("CST", 8*3600)).Format("2006-01")
	_, next, _ := biz.CostMonth(period)
	q := biz.CostQuery{OrderID: a.Order.ID, Actor: f.actorID, Period: period, Input: &biz.CostInput{Labor: "0", Overhead: "0", Closing: "0"}}
	repo := &productionOrderRepo{data: f.data}
	preview := func() biz.ProductionCost {
		t.Helper()
		r, err := f.uc.Costs(ctx, q)
		if err != nil {
			t.Fatal(err)
		}
		return r[0]
	}
	save := func(id string, when time.Time) {
		t.Helper()
		v := preview()
		in := q
		in.Save, in.Key, in.Basis, in.Revision = true, id, v.Basis, v.Revision
		first, err := repo.saveProductionCost(ctx, in, when)
		if err != nil {
			t.Fatal(err)
		}
		second, err := repo.saveProductionCost(ctx, in, when)
		if err != nil || biz.CostDigest(first) != biz.CostDigest(second) {
			t.Fatalf("replay %v", err)
		}
		if id == "backfill" && in.Input.Notes == nil {
			altered := *in.Input
			altered.Notes = map[string]string{}
			in.Input = &altered
			if _, err = repo.saveProductionCost(ctx, in, when); !errors.Is(err, biz.ErrIdempotencyConflict) {
				t.Fatalf("changed replay input: %v", err)
			}
		}
	}
	save("prior", at)
	q.Period = next.Format("2006-01")
	save("next", next)
	in := productionMaterialIssueInput("LATE", "late-issue", a.Order.ID, a.Items[0].ID, a.MaterialRequirements[0].ID, wh, lot, decimal.NewFromInt(3))
	in.OccurredAt = at
	issue, err := facts.CreateProductionMaterialIssueFromOrder(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	posted, err := facts.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, ""))
	if err != nil {
		t.Fatal(err)
	}
	v := preview()
	if len(v.Rows) != 1 || v.Rows[0].Lot != "cost-backfill-LOT" || v.Rows[0].PriorPeriod != period || v.Total != nil {
		t.Fatalf("unpriced backfill %+v", v)
	}
	q.Input.Materials = map[string]biz.CostConfirmation{v.Rows[0].Key: {Price: "5", PriceSource: "原月凭证"}}
	q.Input.Closing, q.Input.ClosingSource = "15", "盘点"
	if err := json.Unmarshal([]byte(input), q.Input); err != nil {
		t.Fatal(err)
	}
	save("backfill", next)
	if _, err = facts.CancelPostedProductionFact(ctx, operationalFactStatusMutation(posted.ID, posted.Version, f.actorID, "冲正补录")); err != nil {
		t.Fatal(err)
	}
	q.Period = next.AddDate(0, 1, 0).Format("2006-01")
	q.Input = &biz.CostInput{Labor: "0", Overhead: "0", Closing: "0"}
	v = preview()
	if len(v.Rows) != 1 || v.Rows[0].Amount.String() != "-15" || v.Total == nil || !v.Total.IsZero() {
		t.Fatalf("late issue reversal %+v", v)
	}

	// 回到最近已保存月份，更正同一差异已消失的情况。
	q.Period = next.Format("2006-01")
	records, err := f.uc.Costs(ctx, biz.CostQuery{Period: q.Period, OrderID: q.OrderID, Actor: q.Actor})
	if err != nil || len(records) != 2 {
		t.Fatalf("history %v %v", records, err)
	}
	q.Input = &records[0].Input
	if (q.Input.Notes == nil) != (input != `{"notes":{}}`) {
		t.Fatal("history changed notes representation")
	}
	if original := preview(); len(original.RemovedMaterials) != 1 {
		t.Fatal("direct history restore failed")
	}
	// trialFromCost 会将缺省说明带回为 {}。不同的真实说明仍不能借旧输入豁免校验。
	raw, err := json.Marshal(q.Input)
	if err != nil {
		t.Fatal(err)
	}
	var restored biz.CostInput
	if err := json.Unmarshal(raw, &restored); err != nil {
		t.Fatal(err)
	}
	if restored.Notes == nil {
		restored.Notes = map[string]string{}
	}
	q.Input = &restored
	recovered := preview()
	if len(recovered.RemovedMaterials) != 1 || len(recovered.Input.Materials) != 0 || len(q.Input.Materials) != 1 {
		t.Fatalf("stale input %+v", recovered)
	}
	invalid := q
	invalid.Basis, invalid.Key, invalid.Save, invalid.Revision = recovered.Basis, "gone", true, 2
	if _, err = repo.saveProductionCost(ctx, invalid, next); err == nil {
		t.Fatal("stale direct save")
	}
	changed := *q.Input
	changed.Materials = map[string]biz.CostConfirmation{records[0].Rows[0].Key: {Price: "7", PriceSource: "未提交变更"}}
	probe := q
	probe.Input = &changed
	if _, err = f.uc.Costs(ctx, probe); err == nil {
		t.Fatal("silently dropped an edited value")
	}
	q.Input = &recovered.Input
	q.Input.Closing = "0"
	save("correction-gone", next)
	versions, err := f.uc.Costs(ctx, biz.CostQuery{Period: q.Period, OrderID: q.OrderID, Actor: q.Actor})
	if err != nil || len(versions) != 3 || !versions[0].Total.IsZero() || versions[1].Total.String() != "15" || versions[1].Input.Materials[records[0].Rows[0].Key].Price != "5" {
		t.Fatalf("frozen evidence %+v %v", versions, err)
	}
	fake := *q.Input
	fake.Materials = map[string]biz.CostConfirmation{"unknown": {Remaining: "0"}}
	probe.Input = &fake
	if _, err = f.uc.Costs(ctx, probe); err == nil {
		t.Fatal("unknown material accepted")
	}
	q.Period = next.AddDate(0, 1, 0).Format("2006-01")
	if v = preview(); v.Total == nil || !v.Total.IsZero() || len(v.Rows) != 0 {
		t.Fatalf("repeated correction %+v", v)
	}
}

func TestProductionCostReplacedMaterialNotes(t *testing.T) {
	ctx := context.Background()
	f, _, _, _ := openProductionMaterialIssueFixture(t, "plan")
	order := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-PLAN", "plan")
	item := order.Items[0]
	original := order.MaterialRequirements[0]
	key := fmt.Sprintf("%d:%d:%d", item.ID, original.MaterialID, original.UnitID)
	q := biz.CostQuery{Actor: f.actorID, OrderID: order.Order.ID, Period: order.Order.ReleasedAt.In(time.FixedZone("CST", 28800)).Format("2006-01"), Input: &biz.CostInput{Labor: "0", Overhead: "0", Closing: "0", Notes: map[string]string{key: "复核原料"}}}
	initial, err := f.uc.Costs(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	q.Save, q.Key, q.Basis = true, "before-change", initial[0].Basis
	saved, err := f.uc.Costs(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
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
	if changed.MaterialRequirements[0].MaterialID != substitute.ID {
		t.Fatal("replacement missing")
	}
	q.Save = false
	q.Input = &saved[0].Input
	preview, err := f.uc.Costs(ctx, q)
	if err != nil || len(preview[0].RemovedMaterials) != 1 || len(preview[0].Input.Notes) != 0 || q.Input.Notes[key] != "复核原料" {
		t.Fatalf("restore %v %v", preview, err)
	}
	q.Input.Notes[key] = "其他"
	if _, err = f.uc.Costs(ctx, q); err == nil {
		t.Fatal("unknown changed note accepted")
	}
	q.Input, q.Key, q.Save, q.Revision, q.Basis = &preview[0].Input, "after-change", true, 1, preview[0].Basis
	if _, err = f.uc.Costs(ctx, q); err != nil {
		t.Fatal(err)
	}
	history, err := f.uc.Costs(ctx, biz.CostQuery{Actor: f.actorID, OrderID: order.Order.ID, Period: q.Period})
	if err != nil || history[1].Input.Notes[key] != "复核原料" || history[1].NoteLabels[key] == "" || history[0].SourceChanged {
		t.Fatalf("history %v %v", history, err)
	}
}

func TestProductionCostEarlierIssueRequiresCorrection(t *testing.T) {
	ctx := t.Context()
	f, wh, lot, facts := openProductionMaterialIssueFixture(t, "early-issue")
	order := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-EARLY", "early")
	period := order.Order.ReleasedAt.In(time.FixedZone("CST", 28800)).Format("2006-01")
	start, _, _ := biz.CostMonth(period)
	for i, n := range []int64{8, 2} {
		id := fmt.Sprintf("EARLY-%d", i)
		in := productionMaterialIssueInput(id, id, order.Order.ID, order.Items[0].ID, order.MaterialRequirements[0].ID, wh, lot, decimal.NewFromInt(n))
		in.OccurredAt = *order.Order.ReleasedAt
		if i == 0 {
			in.OccurredAt = start.Add(-time.Minute)
		}
		issue, err := facts.CreateProductionMaterialIssueFromOrder(ctx, in)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, "")); err != nil {
			t.Fatal(err)
		}
	}
	rows, err := f.uc.Costs(ctx, biz.CostQuery{OrderID: order.Order.ID, Actor: f.actorID, Period: period, Input: &biz.CostInput{}})
	if err != nil || len(rows) != 1 || !strings.Contains(strings.Join(rows[0].Problems, " "), "EARLY-0") || rows[0].Finished != nil {
		t.Fatalf("unreported issue: %v %v", rows, err)
	}
}
