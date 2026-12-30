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

func TestProductionOrderPostgresCostWriters(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	f := openProductionOrderPGFixture(t)
	order := f.createReleasedOrder(t, ctx, "COST")
	month := order.Order.ReleasedAt.In(time.FixedZone("CST", 28800)).Format("2006-01")
	q := biz.CostQuery{Actor: f.actorID, OrderID: order.Order.ID, Period: month, Input: &biz.CostInput{Labor: "0", Overhead: "0", Closing: "0", Plan: "0"}}
	start, err := f.uc.Costs(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	q.Save, q.Basis = true, start[0].Basis
	ready := make(chan struct{})
	results := make(chan error, 2)
	for _, key := range []string{"left-", "right-"} {
		go func(in biz.CostQuery) {
			<-ready
			in.Key = key + f.suffix
			_, err := f.uc.Costs(ctx, in)
			results <- err
		}(q)
	}
	close(ready)
	wins, conflicts := 0, 0
	for range 2 {
		err := <-results
		switch {
		case err == nil:
			wins++
		case errors.Is(err, biz.ErrProductionOrderConflict):
			conflicts++
		default:
			t.Errorf("writer: %v", err)
		}
	}
	saved, err := f.uc.Costs(ctx, biz.CostQuery{Actor: f.actorID, OrderID: order.Order.ID, Period: month})
	if wins != 1 || conflicts != 1 || err != nil || len(saved) != 1 || saved[0].Revision != 1 || saved[0].SourceChanged {
		t.Fatalf("writes=%d conflicts=%d versions=%d err=%v", wins, conflicts, len(saved), err)
	}
}

// 让补价准确落在首次取价与保存提交之间，不能靠请求发起顺序或 sleep 猜测。
func TestProductionOrderPostgresCostPurchaseChange(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	f := openProductionOrderPGFixture(t)
	a := f.createReleasedOrder(t, ctx, "COSTPRICE")
	logger := log.NewStdLogger(io.Discard)
	inv := biz.NewInventoryUsecase(NewInventoryRepo(f.data, logger))
	amount := decimal.NewFromInt(10)
	source := createApprovedPurchaseOrderItemForReceiptTest(t, ctx, f.client, inventoryTestFixtures{materialID: f.materialID, unitID: f.unitID}, f.suffix, amount)
	po := f.client.PurchaseOrder.GetX(ctx, source.PurchaseOrderID)
	receipt, err := inv.CreatePurchaseReceiptFromPurchaseOrder(ctx, &biz.PurchaseReceiptFromPurchaseOrderCreate{
		PurchaseOrderID: po.ID, ReceiptNo: "CP-" + f.suffix, ReceivedAt: *a.Order.ReleasedAt, IdempotencyKey: "cp-receive-" + f.suffix,
		Lines: []biz.PurchaseReceiptOrderLine{{PurchaseOrderItemID: source.ID, WarehouseID: f.materialWarehouseID, Quantity: amount, LotNo: stringPtr("CP-" + f.suffix)}},
	})
	if err != nil {
		t.Fatal(err)
	}
	passAllPurchaseReceiptQualityInspections(t, ctx, inv, receipt.ID)
	posted, err := inv.PostPurchaseReceipt(ctx, receipt.ID)
	if err != nil {
		t.Fatal(err)
	}
	in := productionMaterialIssueInput("CP-"+f.suffix, "cp-issue-"+f.suffix, a.Order.ID, a.Items[0].ID, a.MaterialRequirements[0].ID, f.materialWarehouseID, *posted.Items[0].LotID, amount)
	in.OccurredAt = *a.Order.ReleasedAt
	issue, err := f.factUC.CreateProductionMaterialIssueFromOrder(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.factUC.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}

	// 凭证随仓库授权过滤，整单汇总仍按工单累计量展示。
	for _, sc := range []struct {
		scope biz.WarehouseDataScope
		count int
	}{
		{biz.WarehouseDataScope{Mode: biz.DataScopeModeAll}, 1},
		{biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{f.materialWarehouseID}}, 1},
		{biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{f.warehouseID}}, 0},
		{biz.WarehouseDataScope{Mode: biz.DataScopeModeNone}, 0},
	} {
		_, review, err := f.uc.GetMaterialReview(ctx, a.Order.ID, sc.scope)
		if err != nil || len(review) != 1 || !review[0].Net.Equal(amount) || len(review[0].Entries) != sc.count || sc.count > 0 && review[0].Entries[0].FactNo != in.FactNo {
			t.Fatalf("scope %v review %+v %v", sc.scope, review, err)
		}
	}

	history := biz.CostQuery{Actor: f.actorID, OrderID: a.Order.ID, Period: in.OccurredAt.In(time.FixedZone("CST", 28800)).Format("2006-01")}
	q := history
	q.Input = &biz.CostInput{Labor: "0", Overhead: "0", Closing: "50", ClosingSource: "盘点"}
	initial, err := f.uc.Costs(ctx, q)
	if err != nil || len(initial) != 1 || len(initial[0].Rows) != 1 {
		t.Fatalf("preview: %v", err)
	}
	key := initial[0].Rows[0].Key
	q.Input.Materials = map[string]biz.CostConfirmation{key: {Remaining: "0", Price: "5", PriceSource: "核价单"}}
	q.Key, q.Save, q.Basis = "cp-original-"+f.suffix, true, initial[0].Basis
	original, err := f.uc.Costs(ctx, q)
	if err != nil || original[0].Total == nil || original[0].Total.String() != "50" {
		t.Fatalf("save original: %v", err)
	}
	before, err := f.uc.Costs(ctx, history)
	if err != nil || len(before) != 1 || before[0].SourceChanged {
		t.Fatalf("unchanged source flagged: %v", err)
	}

	locker, err := f.data.sqldb.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = locker.Rollback() }()
	if _, err = locker.ExecContext(ctx, "LOCK TABLE shipment_items IN ACCESS EXCLUSIVE MODE"); err != nil {
		t.Fatal(err)
	}
	var blocker int
	if err = locker.QueryRowContext(ctx, "SELECT pg_backend_pid()").Scan(&blocker); err != nil {
		t.Fatal(err)
	}
	stale := q
	stale.Revision, stale.Key = 1, "cp-stale-"+f.suffix
	result := make(chan error, 1)
	go func() { _, e := f.uc.Costs(ctx, stale); result <- e }()
	blocked := waitForPostgresSessionBlockedByPID(t, ctx, f.data.sqldb, blocker)
	var readPrice bool
	if err = f.data.sqldb.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM pg_locks WHERE pid=$1 AND relation='source_order_lifecycle_events'::regclass AND granted AND mode='AccessShareLock')", blocked).Scan(&readPrice); err != nil || !readPrice {
		t.Fatalf("purchase confirmation not read before barrier: %v", err)
	}
	price := decimal.NewFromInt(6)
	due := po.PurchaseDate.AddDate(0, 0, 10)
	_, err = biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(f.data, logger)).CompletePurchaseOrderTerms(ctx, &biz.PurchaseOrderTermsCompletion{
		ID: po.ID, ExpectedVersion: po.Version, ActorID: f.actorID, IdempotencyKey: "cp-terms-" + f.suffix, ExpectedArrivalDate: &due,
		Items: []biz.PurchaseOrderTermsItem{{ID: source.ID, UnitPrice: &price, ExpectedArrivalDate: &due}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err = locker.Rollback(); err != nil {
		t.Fatal(err)
	}
	if err = <-result; !errors.Is(err, biz.ErrProductionOrderConflict) {
		t.Fatalf("stale save: %v", err)
	}
	replay, err := f.uc.Costs(ctx, q)
	if err != nil || biz.CostDigest(replay) != biz.CostDigest(original) {
		t.Fatalf("changed replay: %v", err)
	}
	changed, err := f.uc.Costs(ctx, history)
	if err != nil || len(changed) != 1 || !changed[0].SourceChanged || changed[0].Total.String() != "50" {
		t.Fatalf("missing change flag or mutated snapshot: %+v %v", changed, err)
	}
	current := history
	revised := changed[0].Input
	revised.Closing = "60"
	current.Input = &revised
	latest, err := f.uc.Costs(ctx, current)
	if err != nil || latest[0].Total == nil || latest[0].Total.String() != "60" || latest[0].Basis == q.Basis {
		t.Fatalf("repricing: %+v %v", latest, err)
	}
	current.Input = &latest[0].Input
	current.Basis, current.Revision, current.Save, current.Key = latest[0].Basis, 1, true, "cp-reprice-"+f.suffix
	if _, err = f.uc.Costs(ctx, current); err != nil {
		t.Fatal(err)
	}
	after, err := f.uc.Costs(ctx, history)
	if err != nil || len(after) != 2 || after[0].SourceChanged || after[1].SourceChanged || after[0].Total.String() != "60" || after[1].Total.String() != "50" {
		t.Fatalf("wrong historical or live status: %+v %v", after, err)
	}
}
