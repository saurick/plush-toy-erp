package data

import (
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"

	"server/internal/biz"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

// 前期完工行降价，不应挤占另一行本月新投入、尚未完工的在制金额。
func TestProductionCostPriorCreditAndCurrentWIP(t *testing.T) {
	ctx := t.Context()
	f, wh, lotB, facts := openProductionMaterialIssueFixture(t, "credit-wip")
	draft := f.draft("MO-CREDIT-WIP", 10)
	b := draft.Items[0]
	b.LineNo = 2
	draft.Items = append(draft.Items, b)
	created, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{Draft: draft, ActorID: f.actorID, IdempotencyKey: "credit-create"})
	if err != nil {
		t.Fatal(err)
	}
	order, err := f.uc.Release(ctx, &biz.ProductionOrderAction{ID: created.Order.ID, ExpectedVersion: created.Order.Version, ActorID: f.actorID, IdempotencyKey: "credit-release"})
	if err != nil {
		t.Fatal(err)
	}
	id := order.Order.ID
	completeProductionSchedulingTaskForTest(t, ctx, f.data, f.client, id, f.actorID)
	at := *order.Order.ReleasedAt
	period := at.In(time.FixedZone("CST", 28800)).Format("2006-01")
	_, next, _ := biz.CostMonth(period)

	logger := log.NewStdLogger(io.Discard)
	inv := biz.NewInventoryUsecase(NewInventoryRepo(f.data, logger))
	ten := decimal.NewFromInt(10)
	source := createApprovedPurchaseOrderItemForReceiptTest(t, ctx, f.client, inventoryTestFixtures{materialID: f.materialID, unitID: f.unitID}, "CREDIT", ten)
	po := f.client.PurchaseOrder.GetX(ctx, source.PurchaseOrderID)
	receipt, err := inv.CreatePurchaseReceiptFromPurchaseOrder(ctx, &biz.PurchaseReceiptFromPurchaseOrderCreate{
		PurchaseOrderID: po.ID, ReceiptNo: "PR-CREDIT", ReceivedAt: at, IdempotencyKey: "credit-receive",
		Lines: []biz.PurchaseReceiptOrderLine{{PurchaseOrderItemID: source.ID, WarehouseID: wh, Quantity: ten, LotNo: stringPtr("CREDIT-A")}},
	})
	if err != nil {
		t.Fatal(err)
	}
	passAllPurchaseReceiptQualityInspections(t, ctx, inv, receipt.ID)
	posted, err := inv.PostPurchaseReceipt(ctx, receipt.ID)
	if err != nil {
		t.Fatal(err)
	}
	post := func(fact *biz.ProductionFact, err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		if _, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(fact.ID, fact.Version, f.actorID, "")); err != nil {
			t.Fatal(err)
		}
	}
	issue := func(line, lot int, when time.Time) string {
		t.Helper()
		item := order.Items[line-1]
		for _, req := range order.MaterialRequirements {
			if req.ProductionOrderItemID != item.ID {
				continue
			}
			no := fmt.Sprintf("CREDIT-ISSUE-%d", line)
			in := productionMaterialIssueInput(no, no, id, item.ID, req.ID, wh, lot, ten)
			in.OccurredAt = when
			post(facts.CreateProductionMaterialIssueFromOrder(ctx, in))
			return fmt.Sprintf("%d:%d:本厂", req.ID, lot)
		}
		t.Fatal("missing material requirement")
		return ""
	}
	keyA := issue(1, *posted.Items[0].LotID, at)
	productWH := createTestProductWarehouse(t, ctx, f.client, "CREDIT-FG")
	batch := prepareProductionHandworkBatchForFactTest(t, ctx, f.client, order.Items[0].ID, f.actorID)
	post(facts.CreateProductionCompletionFromOrder(ctx, &biz.ProductionCompletionFromOrderCreate{
		FactNo: "FG-CREDIT", ProductionOrderID: id, ProductionOrderItemID: order.Items[0].ID, ProductionWIPBatchID: batch, WarehouseID: productWH.ID, NewLotNo: stringPtr("CREDIT-FG-LOT"), Quantity: ten, IdempotencyKey: "credit-complete", OccurredAt: at, OccurredAtSpecified: true,
	}))
	repo := &productionOrderRepo{data: f.data}
	prepare := func(month, key, price, closing, allocation string) biz.CostQuery {
		t.Helper()
		q := biz.CostQuery{Actor: f.actorID, OrderID: id, Period: month, Input: &biz.CostInput{
			Materials: map[string]biz.CostConfirmation{key: {Price: price, PriceSource: "材料核价单", Remaining: "0"}},
			Labor:     "0", Overhead: "0", Closing: closing, ClosingSource: "盘点单", Allocation: map[string]string{"1": allocation, "2": "0"}, AllocationSource: "工单分配表",
		}}
		preview, err := f.uc.Costs(ctx, q)
		if err != nil {
			t.Fatal(err)
		}
		if len(preview) != 1 || len(preview[0].Problems) != 0 {
			t.Fatalf("preview %+v", preview)
		}
		q.Key, q.Save, q.Basis, q.Revision = "credit-"+month, true, preview[0].Basis, preview[0].Revision
		return q
	}
	first := prepare(period, keyA, "5", "0", "50")
	saved, err := f.uc.Costs(ctx, first)
	if err != nil || saved[0].Finished == nil || saved[0].Finished.String() != "50" {
		t.Fatalf("first %+v %v", saved, err)
	}

	keyB := issue(2, lotB, next)
	price := decimal.NewFromInt(4)
	due := po.PurchaseDate.AddDate(0, 0, 10)
	_, err = biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(f.data, logger)).CompletePurchaseOrderTerms(ctx, &biz.PurchaseOrderTermsCompletion{
		ID: po.ID, ExpectedVersion: po.Version, ActorID: f.actorID, IdempotencyKey: "credit-terms", ExpectedArrivalDate: &due,
		Items: []biz.PurchaseOrderTermsItem{{ID: source.ID, UnitPrice: &price, ExpectedArrivalDate: &due}},
	})
	if err != nil {
		t.Fatal(err)
	}
	current := prepare(next.Format("2006-01"), keyB, "2", "20", "40")
	invalid := current
	bad := *current.Input
	bad.Closing = "21"
	bad.Allocation = map[string]string{"1": "39", "2": "0"}
	invalid.Input, invalid.Key = &bad, "too-much-wip"
	var reason *biz.CostValidation
	if _, err = repo.saveProductionCost(ctx, invalid, next); !errors.As(err, &reason) || !strings.Contains(reason.Message, "期末在制不能超过") {
		t.Fatalf("excess WIP: %v", err)
	}
	committed, err := repo.saveProductionCost(ctx, current, next)
	if err != nil {
		t.Fatal(err)
	}
	v := committed[0]
	if len(v.Problems) != 0 || v.Revision != 1 || v.PriorFinished.String() != "50" || v.Total.String() != "10" || v.Finished.String() != "-10" || v.Input.Closing != "20" || len(v.Products) != 2 || v.Products[0].Cost.String() != "40" || !v.Products[1].Cost.IsZero() || v.Products[1].Direct.String() != "20" || !v.Products[1].Quantity.IsZero() {
		t.Fatalf("saved costs %+v", v)
	}
	if len(v.Rows) != 2 {
		t.Fatalf("materials %+v", v.Rows)
	}
	for _, r := range v.Rows {
		if r.Line == 1 && (r.PriorPeriod != period || r.Amount.String() != "-10") || r.Line == 2 && (r.PriorPeriod != "" || r.Amount.String() != "20") {
			t.Fatalf("wrong month %+v", r)
		}
	}
	replay, err := repo.saveProductionCost(ctx, current, next)
	if err != nil || biz.CostDigest(committed) != biz.CostDigest(replay) {
		t.Fatalf("repeat %v", err)
	}
	for month, want := range map[string]string{period: "50", current.Period: "-10"} {
		history, err := f.uc.Costs(ctx, biz.CostQuery{Actor: f.actorID, OrderID: id, Period: month})
		if err != nil || len(history) != 1 || history[0].Finished.String() != want || history[0].SourceChanged {
			t.Fatalf("history %s %+v %v", month, history, err)
		}
	}
}
