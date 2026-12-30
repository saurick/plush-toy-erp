package data

import (
	"errors"
	"github.com/shopspring/decimal"
	"server/internal/biz"
	"testing"
	"time"
)

func TestPurchaseInvoiceCheckReceipt(t *testing.T) {
	f := openProductionWIPQualityTestFixture(t, "purchase-invoice-check")
	ctx := f.ctx
	fixture := createInventoryTestFixtures(t, ctx, f.client)
	source := createApprovedPurchaseOrderItemForReceiptTest(t, ctx, f.client, fixture, "CHECK", decimal.NewFromInt(10))
	f.client.PurchaseOrderItem.UpdateOneID(source.ID).SetUnitPrice(decimal.NewFromInt(5)).SetAmount(decimal.NewFromInt(50)).SaveX(ctx)
	receipt, err := f.uc.CreatePurchaseReceiptFromPurchaseOrder(ctx, &biz.PurchaseReceiptFromPurchaseOrderCreate{
		PurchaseOrderID: source.PurchaseOrderID, ReceiptNo: "PR-CHECK", ReceivedAt: time.Now(), IdempotencyKey: "order-invoice-receipt",
		Lines: []biz.PurchaseReceiptOrderLine{{PurchaseOrderItemID: source.ID, WarehouseID: fixture.warehouseID, Quantity: decimal.NewFromInt(4), LotNo: stringPtr("CHECK-LOT")}},
	})
	if err != nil {
		t.Fatal(err)
	}
	passAllPurchaseReceiptQualityInspections(t, ctx, f.uc, receipt.ID)
	posted, err := f.uc.PostPurchaseReceipt(ctx, receipt.ID)
	if err != nil {
		t.Fatal(err)
	}
	scope := biz.WarehouseDataScope{Mode: biz.DataScopeModeAll}
	get := func(rev int, in *biz.PurchaseInvoiceInput) (*biz.PurchaseInvoiceCheck, error) {
		return f.uc.CheckPurchaseInvoice(ctx, receipt.ID, scope, f.actorID, rev, in)
	}
	monthScope := func() *biz.FinanceMonthReview {
		t.Helper()
		v, err := biz.NewFinanceFactUsecase(&operationalFactRepo{data: f.data}).MonthReview(ctx, biz.MonthReviewQuery{Period: time.Now().In(time.FixedZone("CST", 28800)).Format("2006-01"), Item: biz.MonthSupply})
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	missing := monthScope()
	if missing.CanConfirm || len(missing.Lines) < 2 {
		t.Fatal("unbilled receipt or missing invoice omitted", missing)
	}
	initial, err := get(0, nil)
	if err != nil || initial.ReceiptID != receipt.ID || initial.Revision != 0 || len(initial.Comparison.Differences) != 1 || len(initial.Comparison.Lines) != 1 {
		t.Fatalf("initial %+v %v", initial, err)
	}
	before := inventoryTxnCount(t, ctx, f.client)
	in := &biz.PurchaseInvoiceInput{SupplierName: posted.SupplierName, Currency: "CNY", IdempotencyKey: "match", Items: []*biz.InvoiceAllocation{
		{ReceiptItemID: posted.Items[0].ID, InvoiceNo: "IN-1", Quantity: decimal.NewFromInt(4), UnitPrice: decimal.NewFromInt(5), Amount: decimal.NewFromInt(20)},
	}}
	saved, err := get(0, in)
	if err != nil {
		t.Fatal(err)
	}
	if saved.ReceiptID != receipt.ID || saved.Revision != 1 || len(saved.Comparison.Differences) > 0 || len(saved.Comparison.Lines[0].Differences) > 0 {
		t.Fatalf("partial delivery should match: %+v %+v", saved.Comparison, saved.Comparison.Lines[0])
	}
	matched := monthScope()
	limits := 0
	for _, l := range matched.Lines {
		if l.Kind == "difference" {
			t.Fatal("false discrepancy", l)
		}
		if l.Kind == "invoice" {
			limits++
		}
	}
	if matched.Basis == missing.Basis || limits != 2 {
		t.Fatal("invoice coverage did not change", matched)
	}
	checks := f.client.PurchaseInvoiceCheck
	check := checks.Query().OnlyX(ctx)
	if checks.UpdateOne(check).Exec(ctx) == nil || checks.Update().Exec(ctx) == nil {
		t.Fatal("invoice revision accepted an update")
	}
	if checks.DeleteOne(check).Exec(ctx) == nil {
		t.Fatal("invoice revision accepted deletion")
	}
	if _, err := checks.Delete().Exec(ctx); err == nil {
		t.Fatal("invoice revisions accepted bulk deletion")
	}
	if replay, err := get(0, in); err != nil || replay.ReceiptID != receipt.ID || replay.Revision != 1 {
		t.Fatalf("replay %v %v", replay, err)
	}
	in.Items[0].Amount = decimal.NewFromInt(18)
	if _, err := get(0, in); !errors.Is(err, biz.ErrIdempotencyConflict) {
		t.Fatalf("changed intent %v", err)
	}
	in.IdempotencyKey = "difference"
	if _, err := get(0, in); !errors.Is(err, biz.ErrPurchaseRecordConflict) {
		t.Fatalf("stale %v", err)
	}
	mismatch, err := get(1, in)
	if err != nil || len(mismatch.Comparison.Lines[0].Differences) == 0 {
		t.Fatalf("difference must save %v %v", mismatch, err)
	}
	old, err := get(1, nil)
	if err != nil || len(old.Comparison.Lines[0].Differences) != 0 {
		t.Fatalf("history %v %v", old, err)
	}
	if _, err := f.uc.CheckPurchaseInvoice(ctx, receipt.ID, biz.WarehouseDataScope{Mode: biz.DataScopeModeNone}, f.actorID, 1, in); !errors.Is(err, biz.ErrDataScopeForbidden) {
		t.Fatalf("replay warehouse scope %v", err)
	}
	in.Items[0].ReceiptItemID += 100
	in.IdempotencyKey = "foreign"
	if _, err := get(2, in); !errors.Is(err, biz.ErrBadParam) {
		t.Fatalf("wrong line %v", err)
	}
	if f.client.PurchaseInvoiceCheck.Query().CountX(ctx) != 2 || f.client.FinancePayment.Query().CountX(ctx) != 0 || f.client.FinanceFact.Query().CountX(ctx) != 0 {
		t.Fatal("comparison changed finance or duplicated evidence")
	}
	assertInventoryTxnCount(t, ctx, f.client, before)
	for _, tc := range []struct {
		column string
		total  int
	}{{biz.InventorySortIssuable, 1}, {biz.InventorySortReadyToShip, 0}, {biz.InventorySortRestricted, 0}} {
		rows, total, err := f.uc.ListInventoryBalancesForAccess(ctx, biz.InventoryBalanceFilter{QuantityFilter: tc.column, WarehouseID: fixture.warehouseID, Limit: 1}, scope)
		if err != nil || total != tc.total || len(rows) != total {
			t.Fatalf("%s %d %v %v", tc.column, total, rows, err)
		}
	}

	adjustment := createPurchaseReceiptQuantityAdjustmentForTest(t, ctx, f.uc, fixture, posted.Items[0], "ADJ-INVOICE", biz.PurchaseReceiptAdjustmentQuantityIncrease, decimal.NewFromInt(2))
	if _, err = f.uc.PostPurchaseReceiptAdjustment(ctx, adjustment.ID); err != nil {
		t.Fatal(err)
	}
	updated, err := get(0, nil)
	if err != nil || updated.Comparison.Lines[0].Received.String() != "6" {
		t.Fatalf("adjusted %v %v", updated, err)
	}
	returned, err := f.uc.CreatePurchaseReturnFromReceipt(ctx, &biz.PurchaseReturnFromReceiptCreate{ReturnNo: "RET-INVOICE", PurchaseReceiptID: receipt.ID, ReturnedAt: time.Now(), IdempotencyKey: "return-invoice", Items: []biz.PurchaseReturnFromReceiptItemCreate{{PurchaseReceiptItemID: posted.Items[0].ID, Quantity: decimal.NewFromInt(1)}}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.uc.PostPurchaseReturn(ctx, returned.ID); err != nil {
		t.Fatal(err)
	}
	updated, err = get(0, nil)
	if err != nil || updated.Comparison.Lines[0].Received.String() != "5" {
		t.Fatalf("returned %v %v", updated, err)
	}
	historical, err := get(1, nil)
	if err != nil || historical.Comparison.Lines[0].Received.String() != "4" {
		t.Fatalf("frozen %v %v", historical, err)
	}
}
