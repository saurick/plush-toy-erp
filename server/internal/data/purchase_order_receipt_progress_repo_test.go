package data

import (
	"context"
	"errors"
	"io"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/inventorytxn"
	"server/internal/data/model/ent/purchasereceiptitem"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

func TestPurchaseOrderReceiptProgressProjectsExactServerOwnedQuantities(t *testing.T) {
	ctx := context.Background()
	data, client := openInventoryRepoTestData(t, "purchase_order_receipt_progress")
	fixtures := createInventoryTestFixtures(t, ctx, client)
	client.Unit.UpdateOneID(fixtures.unitID).SetName("码").SetPrecision(6).SaveX(ctx)
	orderItem := createApprovedPurchaseOrderItemForReceiptTest(
		t,
		ctx,
		client,
		fixtures,
		"PROGRESS",
		mustDecimal(t, "10.000006"),
	)
	orderItem = client.PurchaseOrderItem.UpdateOneID(orderItem.ID).
		SetMaterialCodeSnapshot("MAT-SNAPSHOT-PROGRESS").
		SetMaterialNameSnapshot("订单时材料名称").
		SaveX(ctx)
	inventoryUC := biz.NewInventoryUsecase(NewInventoryRepo(data, log.NewStdLogger(io.Discard)))
	receipt := createLinkedPurchaseReceiptDraftForTest(
		t,
		ctx,
		client,
		inventoryUC,
		fixtures,
		orderItem.ID,
		"PR-PROGRESS-POSTED",
		mustDecimal(t, "4.000001"),
	)
	if _, err := inventoryUC.PostPurchaseReceipt(ctx, receipt.ID); err != nil {
		t.Fatalf("post source receipt: %v", err)
	}
	receiptItem := client.PurchaseReceiptItem.Query().
		Where(purchasereceiptitem.ReceiptID(receipt.ID)).
		OnlyX(ctx)
	increase := createPurchaseReceiptQuantityAdjustmentForTest(
		t,
		ctx,
		inventoryUC,
		fixtures,
		entPurchaseReceiptItemToBiz(receiptItem),
		"PRA-PROGRESS-INCREASE",
		biz.PurchaseReceiptAdjustmentQuantityIncrease,
		mustDecimal(t, "1.000001"),
	)
	if _, err := inventoryUC.PostPurchaseReceiptAdjustment(ctx, increase.ID); err != nil {
		t.Fatalf("post quantity increase: %v", err)
	}
	decrease := createPurchaseReceiptQuantityAdjustmentForTest(
		t,
		ctx,
		inventoryUC,
		fixtures,
		entPurchaseReceiptItemToBiz(receiptItem),
		"PRA-PROGRESS-DECREASE",
		biz.PurchaseReceiptAdjustmentQuantityDecrease,
		mustDecimal(t, "0.000001"),
	)
	if _, err := inventoryUC.PostPurchaseReceiptAdjustment(ctx, decrease.ID); err != nil {
		t.Fatalf("post quantity decrease: %v", err)
	}
	createLinkedPurchaseReceiptDraftForTest(
		t,
		ctx,
		client,
		inventoryUC,
		fixtures,
		orderItem.ID,
		"PR-PROGRESS-DRAFT",
		mustDecimal(t, "2.000002"),
	)

	postedAt := time.Now()
	purchaseReturn := client.PurchaseReturn.Create().
		SetReturnNo("PR-RETURN-PROGRESS").
		SetPurchaseReceiptID(receipt.ID).
		SetSupplierName("退货不重开采购需求").
		SetStatus(biz.PurchaseReturnStatusPosted).
		SetReturnedAt(postedAt).
		SetPostedAt(postedAt).
		SaveX(ctx)
	client.PurchaseReturnItem.Create().
		SetReturnID(purchaseReturn.ID).
		SetPurchaseReceiptItemID(receiptItem.ID).
		SetMaterialID(fixtures.materialID).
		SetWarehouseID(fixtures.warehouseID).
		SetUnitID(fixtures.unitID).
		SetQuantity(mustDecimal(t, "1")).
		SaveX(ctx)

	uc := biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(data, log.NewStdLogger(io.Discard)))
	progress, err := uc.GetPurchaseOrderReceiptProgress(ctx, orderItem.PurchaseOrderID)
	if err != nil {
		t.Fatalf("get receipt progress: %v", err)
	}
	if progress.PurchaseOrderID != orderItem.PurchaseOrderID ||
		progress.PurchaseOrderNo != "PO-RECEIPT-PROGRESS" ||
		progress.LifecycleStatus != biz.PurchaseOrderStatusApproved ||
		len(progress.Items) != 1 {
		t.Fatalf("unexpected progress header: %#v", progress)
	}
	item := progress.Items[0]
	if item.PurchaseOrderItemID != orderItem.ID ||
		item.MaterialCode != "MAT-SNAPSHOT-PROGRESS" ||
		item.MaterialName != "订单时材料名称" ||
		item.UnitCode == "" ||
		item.UnitName == "" ||
		!item.PurchasedQuantity.Equal(mustDecimal(t, "10.000006")) ||
		!item.EffectiveReceivedQuantity.Equal(mustDecimal(t, "5.000001")) ||
		!item.DraftReservedQuantity.Equal(mustDecimal(t, "2.000002")) ||
		!item.RegisteredQuantity.Equal(mustDecimal(t, "7.000003")) ||
		!item.RemainingReceivableQuantity.Equal(mustDecimal(t, "5.000005")) ||
		!item.RemainingGeneratableQuantity.Equal(mustDecimal(t, "3.000003")) ||
		!item.CanGenerate ||
		item.DisabledReason != "" {
		t.Fatalf("unexpected receipt progress item: %#v", item)
	}
	orders, _, err := uc.ListPurchaseOrders(ctx, biz.PurchaseOrderFilter{ID: orderItem.PurchaseOrderID, IncludeReceiptProgress: true})
	if err != nil || len(orders) != 1 || orders[0].ReceiptProgressSummary == nil {
		t.Fatalf("get list progress: %v, rows=%d", err, len(orders))
	}
	summary := orders[0].ReceiptProgressSummary
	line := summary.SingleLine
	if !summary.HasRegistered || !summary.HasInbound || summary.AllRegistered || summary.AllInbound || line == nil ||
		!line.RegisteredQuantity.Equal(item.RegisteredQuantity) || !line.PurchasedQuantity.Equal(item.PurchasedQuantity) ||
		!line.EffectiveReceivedQuantity.Equal(item.EffectiveReceivedQuantity) || line.UnitName != item.UnitName {
		t.Fatalf("list and detail quantities differ: %+v", summary)
	}
}

func TestPurchaseOrderReceiptSummaryFollowsInspectionAndEarlyClosure(t *testing.T) {
	f := newPartialInboundFixture(t, "order-receipt-summary")
	ctx := t.Context()
	uc := biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(f.data, log.NewStdLogger(io.Discard)))
	visible := biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{f.fixtures.warehouseID}}
	hidden := biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{f.fixtures.productWarehouseID}}
	list := func(scope *biz.WarehouseDataScope, include bool) *biz.PurchaseOrder {
		t.Helper()
		rows, total, err := uc.ListPurchaseOrders(ctx, biz.PurchaseOrderFilter{ID: f.orderID, Limit: 1, IncludeReceiptProgress: include, ReceiptInspectionScope: scope})
		if err != nil || total != 1 || len(rows) != 1 || rows[0].ReceiptProgressSummary == nil && include {
			t.Fatalf("read list progress: total=%d rows=%d err=%v", total, len(rows), err)
		}
		return rows[0]
	}
	if list(&visible, false).ReceiptProgressSummary != nil {
		t.Fatal("ordinary list must omit the receipt summary")
	}
	summary := list(&visible, true).ReceiptProgressSummary
	if !summary.AllRegistered || !summary.AwaitingInspection || summary.HasInbound || summary.AllInbound || summary.SingleLine != nil {
		t.Fatalf("fully registered before inspection: %+v", summary)
	}
	if list(&hidden, true).ReceiptProgressSummary.AwaitingInspection || list(nil, true).ReceiptProgressSummary.AwaitingInspection {
		t.Fatal("inspection must stay within the viewer's warehouse and inspection access")
	}
	f.decide(t, 4, true)
	if list(&visible, true).ReceiptProgressSummary.AwaitingInspection {
		t.Fatal("a receipt with one released line is no longer fully awaiting inspection")
	}
	f.decide(t, 6, false)
	if _, err := f.inv.PostPurchaseReceipt(ctx, f.receipt.ID); err != nil {
		t.Fatal(err)
	}
	f.dispose(t)
	order := list(&visible, true)
	if summary := order.ReceiptProgressSummary; !summary.HasInbound || summary.AllInbound || summary.AllRegistered {
		t.Fatalf("disposed rejected line must no longer count as registered: %+v", summary)
	}
	if _, err := uc.ClosePurchaseOrderWithAction(ctx, &biz.SourceOrderLifecycleAction{
		ID: f.orderID, ExpectedVersion: order.Version, ActorID: 1,
		CloseMode: biz.SourceOrderCloseModeShort, Reason: "供应商余量不再交付", IdempotencyKey: "progress-close-short",
	}); err != nil {
		t.Fatal(err)
	}
	closed := list(&visible, true)
	if closed.LifecycleStatus != biz.PurchaseOrderStatusClosed || closed.SettlementMode == nil ||
		*closed.SettlementMode != biz.SourceOrderCloseModeShort || closed.ReceiptProgressSummary.AllInbound {
		t.Fatalf("early closure must keep the receipt shortfall: %+v", closed)
	}
	detail, err := uc.GetPurchaseOrderReceiptProgress(ctx, f.orderID)
	if err != nil || len(detail.Items) != 2 || detail.Items[0].CanGenerate || detail.Items[1].CanGenerate ||
		!detail.Items[0].EffectiveReceivedQuantity.Equal(decimal.NewFromInt(4)) {
		t.Fatalf("closed detail must remain visible and non-registerable: %+v, %v", detail, err)
	}
}

func TestPurchaseOrderReceiptProgressAcrossInspectedAndPendingLots(t *testing.T) {
	ctx := t.Context()
	data, client := openInventoryRepoTestData(t, "receipt_progress_split_lots")
	f := createInventoryTestFixtures(t, ctx, client)
	client.Unit.UpdateOneID(f.unitID).SetCode("M").SetName("米").SetPrecision(2).SaveX(ctx)
	line := createApprovedPurchaseOrderItemForReceiptTest(t, ctx, client, f, "SPLIT", decimal.NewFromInt(1000))
	logger := log.NewStdLogger(io.Discard)
	inv := biz.NewInventoryUsecase(NewInventoryRepo(data, logger))
	orders := biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(data, logger))
	receive := func(no string, quantity int64) *biz.PurchaseReceipt {
		t.Helper()
		r, err := inv.CreatePurchaseReceiptFromPurchaseOrder(ctx, &biz.PurchaseReceiptFromPurchaseOrderCreate{
			PurchaseOrderID: line.PurchaseOrderID, ReceiptNo: no, IdempotencyKey: no,
			Lines: []biz.PurchaseReceiptOrderLine{{
				PurchaseOrderItemID: line.ID, WarehouseID: f.warehouseID,
				Quantity: decimal.NewFromInt(quantity), LotNo: &no,
			}},
		})
		if err != nil {
			t.Fatal(err)
		}
		if len(r.Items) != 1 || len(r.QualityInspections) != 1 || r.Items[0].LotID == nil ||
			r.Items[0].PurchaseOrderItemID == nil || *r.Items[0].PurchaseOrderItemID != line.ID ||
			r.QualityInspections[0].PurchaseReceiptItemID == nil || *r.QualityInspections[0].PurchaseReceiptItemID != r.Items[0].ID {
			t.Fatalf("missing source or inspection binding for %s", no)
		}
		return r
	}
	check := func(posted, reserved, available int64, movements int) {
		t.Helper()
		progress, err := orders.GetPurchaseOrderReceiptProgress(ctx, line.PurchaseOrderID)
		if err != nil || len(progress.Items) != 1 {
			t.Fatalf("read receipt progress: %v", err)
		}
		item := progress.Items[0]
		if item.PurchaseOrderItemID != line.ID || item.UnitName != "米" || !item.PurchasedQuantity.Equal(decimal.NewFromInt(1000)) ||
			!item.EffectiveReceivedQuantity.Equal(decimal.NewFromInt(posted)) ||
			!item.DraftReservedQuantity.Equal(decimal.NewFromInt(reserved)) ||
			!item.RemainingReceivableQuantity.Equal(decimal.NewFromInt(1000-posted)) ||
			!item.RemainingGeneratableQuantity.Equal(decimal.NewFromInt(available)) || item.CanGenerate != (available > 0) {
			t.Fatalf("wrong progress for posted=%d reserved=%d available=%d: %+v", posted, reserved, available, item)
		}
		txns := client.InventoryTxn.Query().Where(inventorytxn.SourceType(biz.PurchaseReceiptSourceType)).AllX(ctx)
		total := decimal.Zero
		for _, txn := range txns {
			if txn.Direction != 1 || txn.WarehouseID != f.warehouseID || txn.UnitID != f.unitID || txn.SubjectID != f.materialID {
				t.Fatalf("incorrect inventory dimensions on transaction %d", txn.ID)
			}
			total = total.Add(txn.Quantity)
		}
		if len(txns) != movements || !total.Equal(item.EffectiveReceivedQuantity) {
			t.Fatalf("transaction mismatch: %d movements for %s metres", len(txns), total)
		}
		t.Logf("order=%d line=%d posted=%s reserved=%s receivable=%s generatable=%s movements=%d",
			line.PurchaseOrderID, line.ID, total, item.DraftReservedQuantity, item.RemainingReceivableQuantity, item.RemainingGeneratableQuantity, len(txns))
	}
	post := func(r *biz.PurchaseReceipt) {
		t.Helper()
		if _, err := inv.PostPurchaseReceipt(ctx, r.ID); err != nil {
			t.Fatal(err)
		}
		item := r.Items[0]
		txn := client.InventoryTxn.Query().Where(inventorytxn.SourceID(r.ID), inventorytxn.SourceLineID(item.ID),
			inventorytxn.SourceType(biz.PurchaseReceiptSourceType)).OnlyX(ctx)
		if txn.LotID == nil || *txn.LotID != *item.LotID || !txn.Quantity.Equal(item.Quantity) {
			t.Fatalf("transaction is not for the inspected lot of receipt %d", r.ID)
		}
		balance, err := inv.GetInventoryBalance(ctx, biz.InventoryBalanceKey{
			SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID, WarehouseID: f.warehouseID, LotID: item.LotID, UnitID: f.unitID,
		})
		if err != nil || !balance.Quantity.Equal(item.Quantity) {
			t.Fatalf("lot balance for receipt %d: %v", r.ID, err)
		}
		t.Logf("receipt=%d line=%d inspection=%d lot=%d transaction=%d balance=%s", r.ID, item.ID, r.QualityInspections[0].ID, *item.LotID, txn.ID, balance.Quantity)
	}

	// Separate arrivals on one order line retain independent quality decisions.
	first, second := receive("PR-SPLIT-A", 550), receive("PR-SPLIT-B", 50)
	check(0, 600, 400, 0)
	passAllPurchaseReceiptQualityInspections(t, ctx, inv, first.ID)
	check(0, 600, 400, 0)
	post(first)
	check(550, 50, 400, 1)
	post(first)
	if _, err := inv.PostPurchaseReceipt(ctx, second.ID); !errors.Is(err, biz.ErrPurchaseReceiptQualityPending) {
		t.Fatalf("pending lot should remain blocked: %v", err)
	}
	check(550, 50, 400, 1)
	passAllPurchaseReceiptQualityInspections(t, ctx, inv, second.ID)
	post(second)
	check(600, 0, 400, 2)
	last := receive("PR-SPLIT-C", 400)
	check(600, 400, 0, 2)
	passAllPurchaseReceiptQualityInspections(t, ctx, inv, last.ID)
	post(last)
	check(1000, 0, 0, 3)
}

func TestPurchaseOrderReceiptProgressKeepsDraftOverReservationReadable(t *testing.T) {
	ctx := context.Background()
	data, client := openInventoryRepoTestData(t, "purchase_order_receipt_progress_draft_over")
	fixtures := createInventoryTestFixtures(t, ctx, client)
	orderItem := createApprovedPurchaseOrderItemForReceiptTest(
		t,
		ctx,
		client,
		fixtures,
		"DRAFT-OVER",
		mustDecimal(t, "10"),
	)
	postedItem := createDirectPurchaseReceiptItemForProgressTest(
		t,
		ctx,
		client,
		fixtures,
		orderItem,
		"PR-PROGRESS-POSTED-OVER",
		biz.PurchaseReceiptStatusPosted,
		mustDecimal(t, "8"),
	)
	_ = postedItem
	createDirectPurchaseReceiptItemForProgressTest(
		t,
		ctx,
		client,
		fixtures,
		orderItem,
		"PR-PROGRESS-DRAFT-OVER",
		biz.PurchaseReceiptStatusDraft,
		mustDecimal(t, "5"),
	)

	progress, err := NewPurchaseOrderRepo(data, log.NewStdLogger(io.Discard)).
		GetPurchaseOrderReceiptProgress(ctx, orderItem.PurchaseOrderID)
	if err != nil {
		t.Fatalf("draft over-reservation must stay readable: %v", err)
	}
	item := progress.Items[0]
	if !item.EffectiveReceivedQuantity.Equal(mustDecimal(t, "8")) ||
		!item.DraftReservedQuantity.Equal(mustDecimal(t, "5")) ||
		!item.RemainingReceivableQuantity.Equal(mustDecimal(t, "2")) ||
		!item.RemainingGeneratableQuantity.IsZero() ||
		item.CanGenerate ||
		item.DisabledReason != "现有入库草稿占用超过剩余可收数量，请先处理草稿" {
		t.Fatalf("unexpected draft over-reservation projection: %#v", item)
	}
}

func TestPurchaseOrderReceiptProgressFailsClosedOnPostedQuantityInvariant(t *testing.T) {
	tests := []struct {
		name    string
		suffix  string
		prepare func(t *testing.T, ctx context.Context, client *ent.Client, fixtures inventoryTestFixtures, orderItem *ent.PurchaseOrderItem)
	}{
		{
			name:   "effective quantity exceeds purchased quantity",
			suffix: "OVER",
			prepare: func(t *testing.T, ctx context.Context, client *ent.Client, fixtures inventoryTestFixtures, orderItem *ent.PurchaseOrderItem) {
				createDirectPurchaseReceiptItemForProgressTest(
					t,
					ctx,
					client,
					fixtures,
					orderItem,
					"PR-PROGRESS-CORRUPT-OVER",
					biz.PurchaseReceiptStatusPosted,
					mustDecimal(t, "2"),
				)
			},
		},
		{
			name:   "effective quantity becomes negative",
			suffix: "NEGATIVE",
			prepare: func(t *testing.T, ctx context.Context, client *ent.Client, fixtures inventoryTestFixtures, orderItem *ent.PurchaseOrderItem) {
				receiptItem := createDirectPurchaseReceiptItemForProgressTest(
					t,
					ctx,
					client,
					fixtures,
					orderItem,
					"PR-PROGRESS-CORRUPT-NEGATIVE",
					biz.PurchaseReceiptStatusPosted,
					mustDecimal(t, "1"),
				)
				adjustedAt := time.Now()
				adjustment := client.PurchaseReceiptAdjustment.Create().
					SetAdjustmentNo("PRA-PROGRESS-CORRUPT-NEGATIVE").
					SetPurchaseReceiptID(receiptItem.ReceiptID).
					SetStatus(biz.PurchaseReceiptAdjustmentStatusPosted).
					SetAdjustedAt(adjustedAt).
					SetPostedAt(adjustedAt).
					SaveX(ctx)
				client.PurchaseReceiptAdjustmentItem.Create().
					SetAdjustmentID(adjustment.ID).
					SetPurchaseReceiptItemID(receiptItem.ID).
					SetAdjustType(biz.PurchaseReceiptAdjustmentQuantityDecrease).
					SetMaterialID(fixtures.materialID).
					SetWarehouseID(fixtures.warehouseID).
					SetUnitID(fixtures.unitID).
					SetQuantity(mustDecimal(t, "2")).
					SaveX(ctx)
			},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ctx := context.Background()
			data, client := openInventoryRepoTestData(t, "purchase_order_receipt_progress_invariant_"+tt.suffix)
			fixtures := createInventoryTestFixtures(t, ctx, client)
			orderItem := createApprovedPurchaseOrderItemForReceiptTest(
				t,
				ctx,
				client,
				fixtures,
				"INVARIANT-"+tt.suffix,
				mustDecimal(t, "1"),
			)
			tt.prepare(t, ctx, client, fixtures, orderItem)
			_, err := NewPurchaseOrderRepo(data, log.NewStdLogger(io.Discard)).
				GetPurchaseOrderReceiptProgress(ctx, orderItem.PurchaseOrderID)
			if !errors.Is(err, biz.ErrPurchaseOrderReceiptProgressInvalid) {
				t.Fatalf("error = %v, want ErrPurchaseOrderReceiptProgressInvalid", err)
			}
		})
	}
}

func TestPurchaseOrderReceiptProgressHandlesEmptyOrdersAndAvailabilityReasons(t *testing.T) {
	ctx := context.Background()
	data, client := openInventoryRepoTestData(t, "purchase_order_receipt_progress_empty")
	supplier := createPurchaseOrderTestSupplier(t, ctx, client, "SUP-PROGRESS-EMPTY", true)
	order := client.PurchaseOrder.Create().
		SetPurchaseOrderNo("PO-PROGRESS-EMPTY").
		SetSupplierID(supplier.ID).
		SetSupplierSnapshot(map[string]any{"name": supplier.Name}).
		SetPurchaseDate(time.Now()).
		SetLifecycleStatus(biz.PurchaseOrderStatusApproved).
		SaveX(ctx)
	progress, err := NewPurchaseOrderRepo(data, log.NewStdLogger(io.Discard)).
		GetPurchaseOrderReceiptProgress(ctx, order.ID)
	if err != nil || progress.Items == nil || len(progress.Items) != 0 {
		t.Fatalf("empty progress = %#v err=%v", progress, err)
	}

	tests := []struct {
		name            string
		orderStatus     string
		lineStatus      string
		effective       string
		purchased       string
		draftReserved   string
		remaining       string
		wantCanGenerate bool
		wantReason      string
	}{
		{
			name:          "order not approved",
			orderStatus:   biz.PurchaseOrderStatusDraft,
			lineStatus:    biz.PurchaseOrderItemStatusOpen,
			effective:     "0",
			purchased:     "10",
			draftReserved: "0",
			remaining:     "10",
			wantReason:    "采购订单不是已批准状态，不能生成入库草稿",
		},
		{
			name:          "line not open",
			orderStatus:   biz.PurchaseOrderStatusApproved,
			lineStatus:    biz.PurchaseOrderItemStatusClosed,
			effective:     "0",
			purchased:     "10",
			draftReserved: "0",
			remaining:     "10",
			wantReason:    "采购订单行不是开放状态，不能生成入库草稿",
		},
		{
			name:          "fully received",
			orderStatus:   biz.PurchaseOrderStatusApproved,
			lineStatus:    biz.PurchaseOrderItemStatusOpen,
			effective:     "10",
			purchased:     "10",
			draftReserved: "0",
			remaining:     "0",
			wantReason:    "采购订单行已全部入库",
		},
		{
			name:          "draft occupies all remaining",
			orderStatus:   biz.PurchaseOrderStatusApproved,
			lineStatus:    biz.PurchaseOrderItemStatusOpen,
			effective:     "4",
			purchased:     "10",
			draftReserved: "6",
			remaining:     "6",
			wantReason:    "现有入库草稿已占用全部剩余可收数量",
		},
		{
			name:            "available",
			orderStatus:     biz.PurchaseOrderStatusApproved,
			lineStatus:      biz.PurchaseOrderItemStatusOpen,
			effective:       "4",
			purchased:       "10",
			draftReserved:   "1",
			remaining:       "6",
			wantCanGenerate: true,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			canGenerate, reason := purchaseOrderReceiptProgressAvailability(
				tt.orderStatus,
				tt.lineStatus,
				decimal.RequireFromString(tt.effective),
				decimal.RequireFromString(tt.purchased),
				decimal.RequireFromString(tt.draftReserved),
				decimal.RequireFromString(tt.remaining),
			)
			if canGenerate != tt.wantCanGenerate || reason != tt.wantReason {
				t.Fatalf("availability = (%t, %q), want (%t, %q)", canGenerate, reason, tt.wantCanGenerate, tt.wantReason)
			}
		})
	}
}

func createDirectPurchaseReceiptItemForProgressTest(
	t *testing.T,
	ctx context.Context,
	client *ent.Client,
	fixtures inventoryTestFixtures,
	orderItem *ent.PurchaseOrderItem,
	receiptNo string,
	status string,
	quantity decimal.Decimal,
) *ent.PurchaseReceiptItem {
	t.Helper()
	order := client.PurchaseOrder.GetX(ctx, orderItem.PurchaseOrderID)
	supplier := client.Supplier.GetX(ctx, order.SupplierID)
	receivedAt := time.Now()
	create := client.PurchaseReceipt.Create().
		SetReceiptNo(receiptNo).
		SetSupplierID(supplier.ID).
		SetSupplierName(supplier.Name).
		SetStatus(status).
		SetReceivedAt(receivedAt)
	if status == biz.PurchaseReceiptStatusPosted {
		create.SetPostedAt(receivedAt)
	}
	receipt := create.SaveX(ctx)
	item := client.PurchaseReceiptItem.Create().
		SetReceiptID(receipt.ID).
		SetMaterialID(fixtures.materialID).
		SetWarehouseID(fixtures.warehouseID).
		SetUnitID(fixtures.unitID).
		SetPurchaseOrderItemID(orderItem.ID).
		SetQuantity(quantity).
		SaveX(ctx)
	if status == biz.PurchaseReceiptStatusPosted {
		client.InventoryTxn.Create().SetSubjectType(biz.InventorySubjectMaterial).SetSubjectID(item.MaterialID).SetWarehouseID(item.WarehouseID).SetUnitID(item.UnitID).SetTxnType(biz.InventoryTxnIn).SetDirection(1).SetQuantity(item.Quantity).SetSourceType(biz.PurchaseReceiptSourceType).SetSourceID(receipt.ID).SetSourceLineID(item.ID).SetIdempotencyKey(biz.PurchaseReceiptInboundIdempotencyKey(receipt.ID, item.ID)).SetOccurredAt(receivedAt).SaveX(ctx)
	}
	return item
}
