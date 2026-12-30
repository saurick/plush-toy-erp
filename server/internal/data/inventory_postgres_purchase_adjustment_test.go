package data

import (
	"context"
	"errors"
	"fmt"
	"io"
	"sync"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/inventorytxn"
	"server/internal/data/model/ent/purchasereceiptadjustment"
	"server/internal/data/model/ent/purchasereceiptadjustmentitem"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

func TestPurchaseReceiptAdjustmentPostgresShapeAndFlow(t *testing.T) {
	ctx := context.Background()
	data, client := openPurchaseOperationalPostgresTestData(t)

	for _, table := range []string{
		"purchase_receipt_adjustments",
		"purchase_receipt_adjustment_items",
	} {
		assertPostgresTableExists(t, data.sqldb, table)
	}
	assertPostgresNumericColumn(t, data.sqldb, "purchase_receipt_adjustment_items", "quantity", 20, 6)
	assertPostgresColumnExists(t, data.sqldb, "purchase_receipt_adjustments", "idempotency_key")
	assertPostgresColumnExists(t, data.sqldb, "purchase_receipt_adjustments", "idempotency_payload_hash")
	assertPostgresColumnExists(t, data.sqldb, "purchase_receipt_adjustments", "idempotency_item_count")
	assertPostgresUniqueIndex(t, data.sqldb, "purchase_receipt_adjustments", "purchasereceiptadjustment_adjustment_no")
	assertPostgresUniqueIndex(t, data.sqldb, "purchase_receipt_adjustments", "purchasereceiptadjustment_idempotency_key")
	assertPostgresCheckConstraint(t, data.sqldb, "purchase_receipt_adjustments", "purchase_receipt_adjustments_idempotency_bundle_complete", "idempotency_item_count > 0")
	assertPostgresCheckConstraint(t, data.sqldb, "purchase_receipt_adjustment_items", "purchase_receipt_adjustment_items_quantity_positive", "quantity > 0")
	assertPostgresForeignKeyDeleteRule(t, data.sqldb, "purchase_receipt_adjustments", "purchase_receipt_adjustments_purchase_receipts_purchase_receipt", "NO ACTION")
	assertPostgresForeignKeyDeleteRule(t, data.sqldb, "purchase_receipt_adjustment_items", "purchase_receipt_adjustment_items_purchase_receipt_items_purcha", "NO ACTION")
	assertPostgresForeignKeyDeleteRule(t, data.sqldb, "purchase_receipt_adjustment_items", "purchase_receipt_adjustment_items_inventory_lots_purchase_recei", "NO ACTION")

	fixtures, uc, invFixtures := purchaseInventorySetup(t, ctx, data, client)

	headerOnlyReceipt, err := client.PurchaseReceipt.Create().
		SetReceiptNo("PG-PRA-FK-HEAD-" + fixtures.suffix).
		SetSupplierName("PG调整供应商").
		SetStatus(biz.PurchaseReceiptStatusPosted).
		SetReceivedAt(time.Date(2026, 4, 26, 20, 0, 0, 0, time.UTC)).
		SetPostedAt(time.Date(2026, 4, 26, 20, 0, 0, 0, time.UTC)).
		Save(ctx)
	if err != nil {
		t.Fatalf("create header-only receipt for adjustment FK test failed: %v", err)
	}
	headerAdjustment, err := client.PurchaseReceiptAdjustment.Create().SetStatus(biz.PurchaseReceiptAdjustmentStatusDraft).
		SetAdjustmentNo("PG-PRA-FK-HEAD-" + fixtures.suffix).
		SetPurchaseReceiptID(headerOnlyReceipt.ID).
		SetAdjustedAt(time.Date(2026, 4, 26, 20, 10, 0, 0, time.UTC)).Save(ctx)
	if err != nil {
		t.Fatalf("create header adjustment failed: %v", err)
	}
	if _, err := data.sqldb.ExecContext(ctx, `DELETE FROM purchase_receipts WHERE id = $1`, headerOnlyReceipt.ID); err == nil {
		t.Fatalf("expected direct SQL delete of purchase_receipt referenced by adjustment to fail")
	}
	if _, err := client.PurchaseReceiptAdjustment.Get(ctx, headerAdjustment.ID); err != nil {
		t.Fatalf("adjustment should remain after failed receipt delete: %v", err)
	}
	if _, err := client.PurchaseReceiptAdjustment.Create().SetStatus(biz.PurchaseReceiptAdjustmentStatusDraft).
		SetAdjustmentNo("PG-PRA-FK-HEAD-" + fixtures.suffix).
		SetPurchaseReceiptID(headerOnlyReceipt.ID).
		SetAdjustedAt(time.Date(2026, 4, 26, 20, 20, 0, 0, time.UTC)).Save(ctx); !ent.IsConstraintError(err) {
		t.Fatalf("expected adjustment_no unique constraint, got %v", err)
	}

	postedReceipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-PRA-FLOW-IN-"+fixtures.suffix, invFixtures, stringPtr("PG-PRA-FLOW-LOT-"+fixtures.suffix), mustDecimal(t, "10"))
	receiptItem := postedReceipt.Items[0]
	if receiptItem.LotID == nil {
		t.Fatalf("expected postgres adjustment receipt lot_id")
	}
	adjustment := historicalAdjustment(t, client, "PG-PRA-FLOW-DEC-"+fixtures.suffix, postedReceipt.ID)
	item, err := client.PurchaseReceiptAdjustmentItem.Create().
		SetAdjustmentID(adjustment.ID).
		SetPurchaseReceiptItemID(receiptItem.ID).
		SetAdjustType(biz.PurchaseReceiptAdjustmentQuantityDecrease).
		SetMaterialID(fixtures.materialID).
		SetWarehouseID(fixtures.warehouseID).
		SetUnitID(fixtures.unitID).
		SetNillableLotID(receiptItem.LotID).
		SetQuantity(mustDecimal(t, "4")).
		SetNillableSourceLineNo(stringPtr("same-line")).Save(ctx)
	if err != nil {
		t.Fatalf("add postgres adjustment item failed: %v", err)
	}
	if _, err := client.PurchaseReceiptAdjustmentItem.Create().
		SetAdjustmentID(adjustment.ID).
		SetPurchaseReceiptItemID(receiptItem.ID).
		SetAdjustType(biz.PurchaseReceiptAdjustmentQuantityDecrease).
		SetMaterialID(fixtures.materialID).
		SetWarehouseID(fixtures.warehouseID).
		SetUnitID(fixtures.unitID).
		SetNillableLotID(receiptItem.LotID).
		SetQuantity(mustDecimal(t, "1")).
		SetNillableSourceLineNo(stringPtr("same-line")).Save(ctx); err != nil {
		t.Fatalf("split source receipt rows must retain the same source line display number, got %v", err)
	}
	if _, err := client.PurchaseReceiptAdjustmentItem.Create().
		SetAdjustmentID(adjustment.ID).
		SetPurchaseReceiptItemID(receiptItem.ID).
		SetAdjustType(biz.PurchaseReceiptAdjustmentQuantityDecrease).
		SetMaterialID(fixtures.materialID).
		SetWarehouseID(fixtures.warehouseID).
		SetUnitID(fixtures.unitID).
		SetLotID(*receiptItem.LotID).
		SetQuantity(decimal.Zero).
		Save(ctx); !ent.IsConstraintError(err) {
		t.Fatalf("expected adjustment quantity DB check, got %v", err)
	}
	if _, err := data.sqldb.ExecContext(ctx, `DELETE FROM purchase_receipt_items WHERE id = $1`, receiptItem.ID); err == nil {
		t.Fatalf("expected direct SQL delete of purchase_receipt_item referenced by adjustment item to fail")
	}

	postedAdjustment, err := uc.PostPurchaseReceiptAdjustment(ctx, adjustment.ID)
	if err != nil {
		t.Fatalf("post postgres adjustment failed: %v", err)
	}
	if postedAdjustment.Status != biz.PurchaseReceiptAdjustmentStatusPosted {
		t.Fatalf("expected postgres posted adjustment, got %s", postedAdjustment.Status)
	}
	adjustOutTxn, err := client.InventoryTxn.Query().
		Where(
			inventorytxn.SourceType(biz.PurchaseReceiptAdjustmentSourceType),
			inventorytxn.SourceID(adjustment.ID),
			inventorytxn.SourceLineID(item.ID),
			inventorytxn.TxnType(biz.InventoryTxnAdjustOut),
		).
		Only(ctx)
	if err != nil {
		t.Fatalf("find postgres adjustment adjust-out txn failed: %v", err)
	}
	assertOptionalIntEqual(t, adjustOutTxn.LotID, *receiptItem.LotID)
	if adjustOutTxn.IdempotencyKey != biz.PurchaseReceiptAdjustmentIdempotencyKey(adjustment.ID, item.ID, biz.InventoryTxnAdjustOut) {
		t.Fatalf("unexpected postgres adjustment idempotency key %s", adjustOutTxn.IdempotencyKey)
	}
	if _, err := uc.PostPurchaseReceiptAdjustment(ctx, adjustment.ID); err != nil {
		t.Fatalf("repeat postgres adjustment post failed: %v", err)
	}
	adjustOutCount, err := client.InventoryTxn.Query().
		Where(
			inventorytxn.SourceType(biz.PurchaseReceiptAdjustmentSourceType),
			inventorytxn.SourceID(adjustment.ID),
			inventorytxn.SourceLineID(item.ID),
			inventorytxn.TxnType(biz.InventoryTxnAdjustOut),
		).
		Count(ctx)
	if err != nil {
		t.Fatalf("count repeated postgres adjust-out txns failed: %v", err)
	}
	if adjustOutCount != 1 {
		t.Fatalf("repeat adjustment post should keep one adjust-out txn, got %d", adjustOutCount)
	}
	balance, err := uc.GetInventoryBalance(ctx, biz.InventoryBalanceKey{
		SubjectType: biz.InventorySubjectMaterial,
		SubjectID:   fixtures.materialID,
		WarehouseID: fixtures.warehouseID,
		LotID:       receiptItem.LotID,
		UnitID:      fixtures.unitID,
	})
	if err != nil {
		t.Fatalf("get postgres balance after adjustment failed: %v", err)
	}
	assertDecimalEqual(t, balance.Quantity, "5")

	if _, err := client.PurchaseReceiptAdjustment.UpdateOneID(adjustment.ID).SetStatus(biz.PurchaseReceiptAdjustmentStatusDraft).Save(ctx); err == nil {
		t.Fatalf("expected postgres posted adjustment status update to be rejected")
	}
	if _, err := client.PurchaseReceiptAdjustmentItem.UpdateOneID(item.ID).SetQuantity(mustDecimal(t, "5")).Save(ctx); err == nil {
		t.Fatalf("expected postgres posted adjustment item quantity update to be rejected")
	}
	if _, err := client.PurchaseReceiptAdjustment.Delete().Where(purchasereceiptadjustment.ID(adjustment.ID)).Exec(ctx); err == nil {
		t.Fatalf("expected postgres adjustment delete to be rejected")
	}
	if _, err := client.PurchaseReceiptAdjustmentItem.Delete().Where(purchasereceiptadjustmentitem.ID(item.ID)).Exec(ctx); err == nil {
		t.Fatalf("expected postgres adjustment item delete to be rejected")
	}

	cancelledAdjustment, err := uc.CancelPostedPurchaseReceiptAdjustment(ctx, adjustment.ID)
	if err != nil {
		t.Fatalf("cancel postgres adjustment failed: %v", err)
	}
	if cancelledAdjustment.Status != biz.PurchaseReceiptAdjustmentStatusCancelled {
		t.Fatalf("expected postgres cancelled adjustment, got %s", cancelledAdjustment.Status)
	}
	reversalTxn, err := client.InventoryTxn.Query().
		Where(inventorytxn.ReversalOfTxnID(adjustOutTxn.ID)).
		Only(ctx)
	if err != nil {
		t.Fatalf("find postgres adjustment reversal txn failed: %v", err)
	}
	if reversalTxn.IdempotencyKey != biz.PurchaseReceiptAdjustmentReversalIdempotencyKey(adjustment.ID, item.ID, adjustOutTxn.ID) {
		t.Fatalf("unexpected postgres adjustment reversal idempotency key %s", reversalTxn.IdempotencyKey)
	}
	assertOptionalIntEqual(t, reversalTxn.SourceID, adjustment.ID)
	assertOptionalIntEqual(t, reversalTxn.SourceLineID, item.ID)
	if _, err := uc.CancelPostedPurchaseReceiptAdjustment(ctx, adjustment.ID); err != nil {
		t.Fatalf("repeat postgres adjustment cancel failed: %v", err)
	}
	reversalCount, err := client.InventoryTxn.Query().
		Where(inventorytxn.ReversalOfTxnID(adjustOutTxn.ID)).
		Count(ctx)
	if err != nil {
		t.Fatalf("count repeated postgres adjustment reversals failed: %v", err)
	}
	if reversalCount != 1 {
		t.Fatalf("repeat adjustment cancel should keep one reversal txn, got %d", reversalCount)
	}
}

func TestPurchaseReceiptAdjustmentPostgresDraftPostCancelConcurrency(t *testing.T) {
	ctx := context.Background()
	data, client := openPurchaseOperationalPostgresTestData(t)
	postgresFixtures := createPurchaseOperationalPostgresFixtures(t, ctx, client)
	fixtures := inventoryTestFixtures{
		unitID:      postgresFixtures.unitID,
		materialID:  postgresFixtures.materialID,
		productID:   postgresFixtures.productID,
		warehouseID: postgresFixtures.warehouseID,
	}
	uc := biz.NewInventoryUsecase(NewInventoryRepo(data, log.NewStdLogger(io.Discard)))

	for _, postFirst := range []bool{true, false} {
		name := "cancel first"
		if postFirst {
			name = "post first"
		}
		t.Run(name, func(t *testing.T) {
			suffix := fmt.Sprintf("%s-%t", postgresFixtures.suffix, postFirst)
			receipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-PRA-DRAFT-RACE-IN-"+suffix, fixtures, stringPtr("PG-PRA-DRAFT-RACE-LOT-"+suffix), mustDecimal(t, "10"))
			adjustment := receiptAdjustment(t, uc, "PG-PRA-DRAFT-RACE-"+suffix, receipt.ID,
				biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{PurchaseReceiptItemID: receipt.Items[0].ID, AdjustType: biz.PurchaseReceiptAdjustmentQuantityDecrease, Quantity: mustDecimal(t, "2")},
			)

			blocker, err := data.sqldb.BeginTx(ctx, nil)
			if err != nil {
				t.Fatalf("begin adjustment lock blocker failed: %v", err)
			}
			blockerOpen := true
			t.Cleanup(func() {
				if blockerOpen {
					_ = blocker.Rollback()
				}
			})
			var lockedID int
			if err := blocker.QueryRowContext(ctx, `SELECT id FROM purchase_receipt_adjustments WHERE id = $1 FOR UPDATE`, adjustment.ID).Scan(&lockedID); err != nil {
				t.Fatalf("lock draft receipt adjustment failed: %v", err)
			}

			postDone := make(chan error, 1)
			cancelDone := make(chan error, 1)
			startPost := func() {
				go func() { _, err := uc.PostPurchaseReceiptAdjustment(ctx, adjustment.ID); postDone <- err }()
			}
			startCancel := func() {
				go func() { _, err := uc.CancelPostedPurchaseReceiptAdjustment(ctx, adjustment.ID); cancelDone <- err }()
			}
			if postFirst {
				startPost()
			} else {
				startCancel()
			}
			waitForPostgresBlockedQueryCount(t, ctx, data.sqldb, "SELECT id FROM purchase_receipt_adjustments", 1)
			if postFirst {
				startCancel()
			} else {
				startPost()
			}
			waitForPostgresBlockedQueryCount(t, ctx, data.sqldb, "SELECT id FROM purchase_receipt_adjustments", 2)
			if err := blocker.Rollback(); err != nil {
				t.Fatalf("release adjustment lock blocker failed: %v", err)
			}
			blockerOpen = false
			postErr := receivePurchaseOperationError(t, postDone, "purchase receipt adjustment post")
			cancelErr := receivePurchaseOperationError(t, cancelDone, "purchase receipt adjustment cancel")

			persisted := client.PurchaseReceiptAdjustment.GetX(ctx, adjustment.ID)
			if persisted.Status != biz.PurchaseReceiptAdjustmentStatusCancelled {
				t.Fatalf("final receipt adjustment status=%s, want CANCELLED", persisted.Status)
			}
			txnCount := client.InventoryTxn.Query().Where(
				inventorytxn.SourceType(biz.PurchaseReceiptAdjustmentSourceType),
				inventorytxn.SourceID(adjustment.ID),
			).CountX(ctx)
			balance, err := uc.GetInventoryBalance(ctx, biz.InventoryBalanceKey{
				SubjectType: biz.InventorySubjectMaterial,
				SubjectID:   fixtures.materialID,
				WarehouseID: fixtures.warehouseID,
				LotID:       receipt.Items[0].LotID,
				UnitID:      fixtures.unitID,
			})
			if err != nil {
				t.Fatalf("get final adjustment lot balance failed: %v", err)
			}
			assertDecimalEqual(t, balance.Quantity, "10")
			if postFirst {
				if postErr != nil || cancelErr != nil || persisted.PostedAt == nil || txnCount != 2 {
					t.Fatalf("post-first result post=%v cancel=%v posted_at=%v txns=%d", postErr, cancelErr, persisted.PostedAt, txnCount)
				}
			} else if !errors.Is(postErr, biz.ErrBadParam) || cancelErr != nil || persisted.PostedAt != nil || txnCount != 0 {
				t.Fatalf("cancel-first result post=%v cancel=%v posted_at=%v txns=%d", postErr, cancelErr, persisted.PostedAt, txnCount)
			}
		})
	}
}

func TestPurchaseReceiptAdjustmentPostgresAggregateCreateIdempotency(t *testing.T) {
	ctx := context.Background()
	data, client := openPurchaseOperationalPostgresTestData(t)
	fixtures := createPurchaseOperationalPostgresFixtures(t, ctx, client)
	uc := biz.NewInventoryUsecase(NewInventoryRepo(data, log.NewStdLogger(io.Discard)))
	invFixtures := inventoryTestFixtures{
		unitID:      fixtures.unitID,
		materialID:  fixtures.materialID,
		productID:   fixtures.productID,
		warehouseID: fixtures.warehouseID,
	}
	postedReceipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-PRA-IDEM-IN-"+fixtures.suffix, invFixtures, stringPtr("PG-PRA-IDEM-LOT-"+fixtures.suffix), mustDecimal(t, "10"))
	command := &biz.PurchaseReceiptAdjustmentFromReceiptCreate{
		AdjustmentNo:      "PG-PRA-IDEM-" + fixtures.suffix,
		PurchaseReceiptID: postedReceipt.ID,
		AdjustedAt:        time.Date(2026, 7, 14, 12, 0, 0, 0, time.UTC),
		IdempotencyKey:    "pg-purchase-adjustment-idem-" + fixtures.suffix,
		Items: []biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{{
			PurchaseReceiptItemID: postedReceipt.Items[0].ID,
			AdjustType:            biz.PurchaseReceiptAdjustmentQuantityIncrease,
			Quantity:              mustDecimal(t, "2"),
		}},
	}
	first, err := uc.CreatePurchaseReceiptAdjustmentFromReceipt(ctx, command)
	if err != nil {
		t.Fatalf("create postgres aggregate adjustment failed: %v", err)
	}
	replayed, err := uc.CreatePurchaseReceiptAdjustmentFromReceipt(ctx, command)
	if err != nil || replayed.ID != first.ID {
		t.Fatalf("same postgres adjustment intent did not replay id=%d replay=%#v err=%v", first.ID, replayed, err)
	}
	changed := *command
	changed.Items = append([]biz.PurchaseReceiptAdjustmentFromReceiptItemCreate(nil), command.Items...)
	changed.Items[0].Quantity = mustDecimal(t, "3")
	if _, err := uc.CreatePurchaseReceiptAdjustmentFromReceipt(ctx, &changed); !errors.Is(err, biz.ErrIdempotencyConflict) {
		t.Fatalf("changed postgres adjustment intent error=%v, want ErrIdempotencyConflict", err)
	}
	row, err := client.PurchaseReceiptAdjustment.Get(ctx, first.ID)
	if err != nil {
		t.Fatalf("read postgres aggregate adjustment idempotency bundle: %v", err)
	}
	if row.IdempotencyKey == nil || *row.IdempotencyKey != command.IdempotencyKey || row.IdempotencyPayloadHash == nil || len(*row.IdempotencyPayloadHash) != 64 || row.IdempotencyItemCount == nil || *row.IdempotencyItemCount != 1 {
		t.Fatalf("unexpected postgres aggregate adjustment idempotency bundle: %#v", row)
	}
}

func TestPurchaseReceiptAdjustmentPostgresEffectiveReceiptQuantityAndConcurrentAdjustOut(t *testing.T) {
	ctx := context.Background()
	data, client := openPurchaseOperationalPostgresTestData(t)

	fixtures, uc, invFixtures := purchaseInventorySetup(t, ctx, data, client)

	effectiveReceipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-PRA-EFF-IN-"+fixtures.suffix, invFixtures, stringPtr("PG-PRA-EFF-LOT-"+fixtures.suffix), mustDecimal(t, "100"))
	effectiveItem := effectiveReceipt.Items[0]
	if effectiveItem.LotID == nil {
		t.Fatalf("expected postgres effective receipt lot_id")
	}
	decreaseAdjustment := receiptAdjustment(t, uc, "PG-PRA-EFF-DEC-"+fixtures.suffix, effectiveReceipt.ID,
		biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{PurchaseReceiptItemID: effectiveItem.ID, AdjustType: biz.PurchaseReceiptAdjustmentQuantityDecrease, Quantity: mustDecimal(t, "30")},
	)
	if _, err := uc.PostPurchaseReceiptAdjustment(ctx, decreaseAdjustment.ID); err != nil {
		t.Fatalf("post postgres effective decrease adjustment failed: %v", err)
	}
	extraStock := createAndPostPurchaseReceipt(t, ctx, uc, "PG-PRA-EFF-EXTRA-"+fixtures.suffix, invFixtures, stringPtr("PG-PRA-EFF-LOT-"+fixtures.suffix), mustDecimal(t, "10"))
	if extraStock.Items[0].LotID == nil || *extraStock.Items[0].LotID == *effectiveItem.LotID {
		t.Fatalf("same supplier lot snapshot must keep postgres receipt-line stock isolated")
	}
	overEffectiveReturn := createLinkedPurchaseReturn(t, ctx, uc, "PG-PRA-EFF-RET-71-"+fixtures.suffix, effectiveReceipt.ID, effectiveItem, invFixtures, mustDecimal(t, "71"))
	if _, err := uc.PostPurchaseReturn(ctx, overEffectiveReturn.ID); !errors.Is(err, biz.ErrBadParam) {
		t.Fatalf("expected postgres return over effective receipt quantity to be rejected, got %v", err)
	}
	okEffectiveReturn := createLinkedPurchaseReturn(t, ctx, uc, "PG-PRA-EFF-RET-70-"+fixtures.suffix, effectiveReceipt.ID, effectiveItem, invFixtures, mustDecimal(t, "70"))
	if _, err := uc.PostPurchaseReturn(ctx, okEffectiveReturn.ID); err != nil {
		t.Fatalf("post postgres return within effective receipt quantity failed: %v", err)
	}

	increaseReceipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-PRA-EFF-INCREASE-IN-"+fixtures.suffix, invFixtures, stringPtr("PG-PRA-EFF-INCREASE-LOT-"+fixtures.suffix), mustDecimal(t, "100"))
	increaseItem := increaseReceipt.Items[0]
	increaseAdjustment := receiptAdjustment(t, uc, "PG-PRA-EFF-INCREASE-ADJ-"+fixtures.suffix, increaseReceipt.ID,
		biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{PurchaseReceiptItemID: increaseItem.ID, AdjustType: biz.PurchaseReceiptAdjustmentQuantityIncrease, Quantity: mustDecimal(t, "10")},
	)
	if _, err := uc.PostPurchaseReceiptAdjustment(ctx, increaseAdjustment.ID); err != nil {
		t.Fatalf("post postgres increase adjustment failed: %v", err)
	}
	return110 := createLinkedPurchaseReturn(t, ctx, uc, "PG-PRA-EFF-INCREASE-RET-110-"+fixtures.suffix, increaseReceipt.ID, increaseItem, invFixtures, mustDecimal(t, "110"))
	if _, err := uc.PostPurchaseReturn(ctx, return110.ID); err != nil {
		t.Fatalf("post postgres return against increased quantity failed: %v", err)
	}
	if _, err := uc.CancelPostedPurchaseReceiptAdjustment(ctx, increaseAdjustment.ID); !errors.Is(err, biz.ErrBadParam) {
		t.Fatalf("expected postgres cancelling increase below returned quantity to be rejected, got %v", err)
	}

	returnLimitReceipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-PRA-RET-LIMIT-IN-"+fixtures.suffix, invFixtures, stringPtr("PG-PRA-RET-LIMIT-LOT-"+fixtures.suffix), mustDecimal(t, "100"))
	returnLimitItem := returnLimitReceipt.Items[0]
	return80 := createLinkedPurchaseReturn(t, ctx, uc, "PG-PRA-RET-LIMIT-80-"+fixtures.suffix, returnLimitReceipt.ID, returnLimitItem, invFixtures, mustDecimal(t, "80"))
	if _, err := uc.PostPurchaseReturn(ctx, return80.ID); err != nil {
		t.Fatalf("post postgres return 80 before adjustment failed: %v", err)
	}
	decrease21 := receiptAdjustment(t, uc, "PG-PRA-RET-LIMIT-DEC21-"+fixtures.suffix, returnLimitReceipt.ID,
		biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{PurchaseReceiptItemID: returnLimitItem.ID, AdjustType: biz.PurchaseReceiptAdjustmentQuantityDecrease, Quantity: mustDecimal(t, "21")},
	)
	if _, err := uc.PostPurchaseReceiptAdjustment(ctx, decrease21.ID); !errors.Is(err, biz.ErrBadParam) {
		t.Fatalf("expected postgres adjustment decrease below returned quantity to be rejected, got %v", err)
	}

	rollbackReceipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-PRA-ROLLBACK-IN-"+fixtures.suffix, invFixtures, stringPtr("PG-PRA-ROLLBACK-LOT-"+fixtures.suffix), mustDecimal(t, "10"))
	rollbackItem := rollbackReceipt.Items[0]
	if rollbackItem.LotID == nil {
		t.Fatalf("expected postgres rollback receipt lot_id")
	}
	rollbackNewLot := createTestInventoryLot(t, ctx, uc, biz.InventorySubjectMaterial, fixtures.materialID, "PG-PRA-ROLLBACK-NEW-LOT-"+fixtures.suffix)
	rollbackAdjustment := receiptAdjustment(t, uc, "PG-PRA-ROLLBACK-ADJ-"+fixtures.suffix, rollbackReceipt.ID,
		biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{PurchaseReceiptItemID: rollbackItem.ID, AdjustType: biz.PurchaseReceiptAdjustmentQuantityIncrease, Quantity: mustDecimal(t, "1")},
		biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{PurchaseReceiptItemID: rollbackItem.ID, AdjustType: biz.PurchaseReceiptAdjustmentLotCorrectionOut, Quantity: mustDecimal(t, "12"), CorrectionGroup: stringPtr("ROLLBACK")},
		biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{PurchaseReceiptItemID: rollbackItem.ID, AdjustType: biz.PurchaseReceiptAdjustmentLotCorrectionIn, Quantity: mustDecimal(t, "12"), CorrectionGroup: stringPtr("ROLLBACK"), LotID: &rollbackNewLot.ID},
	)
	if _, err := uc.PostPurchaseReceiptAdjustment(ctx, rollbackAdjustment.ID); !errors.Is(err, biz.ErrInventoryInsufficientStock) {
		t.Fatalf("expected postgres partial adjustment to rollback on later insufficient stock, got %v", err)
	}
	rollbackTxnCount, err := client.InventoryTxn.Query().
		Where(
			inventorytxn.SourceType(biz.PurchaseReceiptAdjustmentSourceType),
			inventorytxn.SourceID(rollbackAdjustment.ID),
		).
		Count(ctx)
	if err != nil {
		t.Fatalf("count postgres rollback adjustment txns failed: %v", err)
	}
	if rollbackTxnCount != 0 {
		t.Fatalf("failed postgres adjustment should not leave partial txns, got %d", rollbackTxnCount)
	}
	rollbackOldBalance, err := uc.GetInventoryBalance(ctx, biz.InventoryBalanceKey{
		SubjectType: biz.InventorySubjectMaterial,
		SubjectID:   fixtures.materialID,
		WarehouseID: fixtures.warehouseID,
		LotID:       rollbackItem.LotID,
		UnitID:      fixtures.unitID,
	})
	if err != nil {
		t.Fatalf("get rollback old lot balance failed: %v", err)
	}
	assertDecimalEqual(t, rollbackOldBalance.Quantity, "10")
	if rollbackNewBalance, err := uc.GetInventoryBalance(ctx, biz.InventoryBalanceKey{
		SubjectType: biz.InventorySubjectMaterial,
		SubjectID:   fixtures.materialID,
		WarehouseID: fixtures.warehouseID,
		LotID:       &rollbackNewLot.ID,
		UnitID:      fixtures.unitID,
	}); err == nil {
		assertDecimalEqual(t, rollbackNewBalance.Quantity, "0")
	} else if !errors.Is(err, biz.ErrInventoryBalanceNotFound) {
		t.Fatalf("unexpected rollback new lot balance error: %v", err)
	}

	concurrentReceipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-PRA-CONCURRENT-IN-"+fixtures.suffix, invFixtures, stringPtr("PG-PRA-CONCURRENT-LOT-"+fixtures.suffix), mustDecimal(t, "10"))
	concurrentItem := concurrentReceipt.Items[0]
	if concurrentItem.LotID == nil {
		t.Fatalf("expected postgres concurrent adjustment lot_id")
	}
	var wg sync.WaitGroup
	errs := make(chan error, 20)
	for i := 0; i < 20; i++ {
		i := i
		wg.Add(1)
		go func() {
			defer wg.Done()
			no := fmt.Sprintf("PG-PRA-CONCURRENT-%s-%02d", fixtures.suffix, i)
			adj, err := uc.CreatePurchaseReceiptAdjustmentFromReceipt(ctx, &biz.PurchaseReceiptAdjustmentFromReceiptCreate{AdjustmentNo: no, PurchaseReceiptID: concurrentReceipt.ID, AdjustedAt: time.Now(), IdempotencyKey: no, Items: []biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{{PurchaseReceiptItemID: concurrentItem.ID, AdjustType: biz.PurchaseReceiptAdjustmentQuantityDecrease, Quantity: decimal.NewFromInt(1)}}})
			if err != nil {
				errs <- err
				return
			}
			_, err = uc.PostPurchaseReceiptAdjustment(ctx, adj.ID)
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)

	successes := 0
	failures := 0
	for err := range errs {
		switch {
		case err == nil:
			successes++
		case errors.Is(err, biz.ErrInventoryInsufficientStock) || errors.Is(err, biz.ErrBadParam):
			failures++
		default:
			t.Fatalf("unexpected postgres concurrent adjustment error: %v", err)
		}
	}
	if successes > 10 {
		t.Fatalf("postgres concurrent adjustments must not exceed stock, successes=%d", successes)
	}
	if failures < 10 {
		t.Fatalf("expected at least 10 postgres concurrent adjustment failures, got %d", failures)
	}
	balance, err := uc.GetInventoryBalance(ctx, biz.InventoryBalanceKey{
		SubjectType: biz.InventorySubjectMaterial,
		SubjectID:   fixtures.materialID,
		WarehouseID: fixtures.warehouseID,
		LotID:       concurrentItem.LotID,
		UnitID:      fixtures.unitID,
	})
	if err != nil {
		t.Fatalf("get postgres concurrent adjustment balance failed: %v", err)
	}
	if balance.Quantity.Cmp(decimal.Zero) < 0 {
		t.Fatalf("postgres concurrent adjustments produced negative balance: %s", balance.Quantity)
	}
	assertDecimalEqual(t, balance.Quantity, fmt.Sprintf("%d", 10-successes))
}

func TestPurchaseReceiptAdjustmentPostgresChangedReplayVsPostConcurrency(t *testing.T) {
	ctx := context.Background()
	data, client := openPurchaseOperationalPostgresTestData(t)

	fixtures, uc, invFixtures := purchaseInventorySetup(t, ctx, data, client)

	receipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-PRA-ADD-POST-IN-"+fixtures.suffix, invFixtures, stringPtr("PG-PRA-ADD-POST-LOT-"+fixtures.suffix), mustDecimal(t, "10"))
	receiptItem := receipt.Items[0]
	if receiptItem.LotID == nil {
		t.Fatalf("expected postgres replay-vs-post receipt lot_id")
	}
	intent := biz.PurchaseReceiptAdjustmentFromReceiptCreate{AdjustmentNo: "PG-PRA-REPLAY-" + fixtures.suffix, PurchaseReceiptID: receipt.ID, AdjustedAt: time.Now(), IdempotencyKey: "adj-" + fixtures.suffix, Items: []biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{{PurchaseReceiptItemID: receiptItem.ID, AdjustType: biz.PurchaseReceiptAdjustmentQuantityIncrease, Quantity: decimal.NewFromInt(3)}}}
	draft, err := uc.CreatePurchaseReceiptAdjustmentFromReceipt(ctx, &intent)
	if err != nil {
		t.Fatal(err)
	}
	changed := intent
	changed.Items = append([]biz.PurchaseReceiptAdjustmentFromReceiptItemCreate(nil), intent.Items...)
	changed.Items[0].Quantity = decimal.NewFromInt(4)
	start := make(chan struct{})
	done := make(chan error, 2)
	go func() { <-start; _, err := uc.PostPurchaseReceiptAdjustment(ctx, draft.ID); done <- err }()
	go func() { <-start; _, err := uc.CreatePurchaseReceiptAdjustmentFromReceipt(ctx, &changed); done <- err }()
	close(start)
	first, second := <-done, <-done
	onePostedOneConflict := first == nil && errors.Is(second, biz.ErrIdempotencyConflict) || second == nil && errors.Is(first, biz.ErrIdempotencyConflict)
	if !onePostedOneConflict {
		t.Fatalf("post vs changed replay: %v %v", first, second)
	}
	posted, err := uc.GetPurchaseReceiptAdjustment(ctx, draft.ID)
	if err != nil || posted.Status != biz.PurchaseReceiptAdjustmentStatusPosted || len(posted.Items) != 1 || posted.Items[0].ID != draft.Items[0].ID {
		t.Fatalf("posted lines: %v", err)
	}
	assertAdjustmentTxnCount(t, ctx, client, draft.ID, 1)
	balance, err := uc.GetInventoryBalance(ctx, biz.InventoryBalanceKey{SubjectType: biz.InventorySubjectMaterial, SubjectID: fixtures.materialID, WarehouseID: fixtures.warehouseID, LotID: receiptItem.LotID, UnitID: fixtures.unitID})
	if err != nil {
		t.Fatal(err)
	}
	assertDecimalEqual(t, balance.Quantity, "13")
}

func TestPurchaseReceiptAdjustmentPostgresLotStatusGuardAndReturnException(t *testing.T) {
	ctx := context.Background()
	data, client := openPurchaseOperationalPostgresTestData(t)

	fixtures, uc, invFixtures := purchaseInventorySetup(t, ctx, data, client)

	for _, status := range []string{biz.InventoryLotHold, biz.InventoryLotRejected} {
		status := status
		receipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-STATUS-GUARD-IN-"+status+"-"+fixtures.suffix, invFixtures, stringPtr("PG-STATUS-GUARD-LOT-"+status+"-"+fixtures.suffix), mustDecimal(t, "5"))
		item := receipt.Items[0]
		if item.LotID == nil {
			t.Fatalf("expected postgres %s guard lot_id", status)
		}
		changeLotToStatus(t, ctx, uc, *item.LotID, status)
		if _, err := uc.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{
			SubjectType:    biz.InventorySubjectMaterial,
			SubjectID:      fixtures.materialID,
			WarehouseID:    fixtures.warehouseID,
			LotID:          item.LotID,
			TxnType:        biz.InventoryTxnAdjustOut,
			Direction:      -1,
			Quantity:       mustDecimal(t, "1"),
			UnitID:         fixtures.unitID,
			SourceType:     "PG_STATUS_GUARD",
			IdempotencyKey: "pg-status-guard-adjust-out-" + status + "-" + fixtures.suffix,
		}); !errors.Is(err, biz.ErrInventoryLotStatusBlocked) {
			t.Fatalf("expected postgres %s ADJUST_OUT to be blocked, got %v", status, err)
		}
	}

	for _, status := range []string{biz.InventoryLotHold, biz.InventoryLotRejected} {
		status := status
		receipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-STATUS-RETURN-IN-"+status+"-"+fixtures.suffix, invFixtures, stringPtr("PG-STATUS-RETURN-LOT-"+status+"-"+fixtures.suffix), mustDecimal(t, "5"))
		item := receipt.Items[0]
		if item.LotID == nil {
			t.Fatalf("expected postgres %s return lot_id", status)
		}
		changeLotToStatus(t, ctx, uc, *item.LotID, status)
		purchaseReturn := createLinkedPurchaseReturn(t, ctx, uc, "PG-STATUS-RETURN-"+status+"-"+fixtures.suffix, receipt.ID, item, invFixtures, mustDecimal(t, "2"))
		if _, err := uc.PostPurchaseReturn(ctx, purchaseReturn.ID); err != nil {
			t.Fatalf("expected postgres %s purchase return to succeed, got %v", status, err)
		}
		balance, err := uc.GetInventoryBalance(ctx, biz.InventoryBalanceKey{
			SubjectType: biz.InventorySubjectMaterial,
			SubjectID:   fixtures.materialID,
			WarehouseID: fixtures.warehouseID,
			LotID:       item.LotID,
			UnitID:      fixtures.unitID,
		})
		if err != nil {
			t.Fatalf("get postgres %s return balance failed: %v", status, err)
		}
		assertDecimalEqual(t, balance.Quantity, "3")
	}

	disabledReceipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-STATUS-RETURN-DISABLED-IN-"+fixtures.suffix, invFixtures, stringPtr("PG-STATUS-RETURN-DISABLED-LOT-"+fixtures.suffix), mustDecimal(t, "5"))
	disabledItem := disabledReceipt.Items[0]
	if disabledItem.LotID == nil {
		t.Fatalf("expected postgres DISABLED return lot_id")
	}
	if _, err := client.InventoryLot.UpdateOneID(*disabledItem.LotID).SetStatus(biz.InventoryLotDisabled).Save(ctx); err != nil {
		t.Fatalf("force postgres lot to DISABLED fixture failed: %v", err)
	}
	disabledReturn := createLinkedPurchaseReturn(t, ctx, uc, "PG-STATUS-RETURN-DISABLED-"+fixtures.suffix, disabledReceipt.ID, disabledItem, invFixtures, mustDecimal(t, "2"))
	if _, err := uc.PostPurchaseReturn(ctx, disabledReturn.ID); !errors.Is(err, biz.ErrInventoryLotStatusBlocked) {
		t.Fatalf("expected postgres DISABLED purchase return to be blocked, got %v", err)
	}

	receiptCancel := createAndPostPurchaseReceipt(t, ctx, uc, "PG-STATUS-REV-RECEIPT-IN-"+fixtures.suffix, invFixtures, stringPtr("PG-STATUS-REV-RECEIPT-LOT-"+fixtures.suffix), mustDecimal(t, "5"))
	receiptCancelItem := receiptCancel.Items[0]
	if receiptCancelItem.LotID == nil {
		t.Fatalf("expected postgres receipt reversal lot_id")
	}
	changeLotToStatus(t, ctx, uc, *receiptCancelItem.LotID, biz.InventoryLotHold)
	if _, err := uc.CancelPostedPurchaseReceipt(ctx, receiptCancel.ID); err != nil {
		t.Fatalf("expected postgres purchase receipt reversal to ignore HOLD lot status, got %v", err)
	}

	returnCancelReceipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-STATUS-REV-RETURN-IN-"+fixtures.suffix, invFixtures, stringPtr("PG-STATUS-REV-RETURN-LOT-"+fixtures.suffix), mustDecimal(t, "5"))
	returnCancelItem := returnCancelReceipt.Items[0]
	if returnCancelItem.LotID == nil {
		t.Fatalf("expected postgres return reversal lot_id")
	}
	returnCancel := createLinkedPurchaseReturn(t, ctx, uc, "PG-STATUS-REV-RETURN-"+fixtures.suffix, returnCancelReceipt.ID, returnCancelItem, invFixtures, mustDecimal(t, "2"))
	if _, err := uc.PostPurchaseReturn(ctx, returnCancel.ID); err != nil {
		t.Fatalf("post postgres return before reversal status failed: %v", err)
	}
	changeLotToStatus(t, ctx, uc, *returnCancelItem.LotID, biz.InventoryLotRejected)
	if _, err := uc.CancelPostedPurchaseReturn(ctx, returnCancel.ID); err != nil {
		t.Fatalf("expected postgres purchase return reversal to ignore REJECTED lot status, got %v", err)
	}

	adjustmentReceipt := createAndPostPurchaseReceipt(t, ctx, uc, "PG-STATUS-REV-ADJ-IN-"+fixtures.suffix, invFixtures, stringPtr("PG-STATUS-REV-ADJ-OLD-"+fixtures.suffix), mustDecimal(t, "5"))
	adjustmentItem := adjustmentReceipt.Items[0]
	if adjustmentItem.LotID == nil {
		t.Fatalf("expected postgres adjustment reversal lot_id")
	}
	newLot := createTestInventoryLot(t, ctx, uc, biz.InventorySubjectMaterial, fixtures.materialID, "PG-STATUS-REV-ADJ-NEW-"+fixtures.suffix)
	adjustment := receiptAdjustment(t, uc, "PG-STATUS-REV-ADJ-"+fixtures.suffix, adjustmentReceipt.ID,
		biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{PurchaseReceiptItemID: adjustmentItem.ID, AdjustType: biz.PurchaseReceiptAdjustmentLotCorrectionOut, Quantity: mustDecimal(t, "2"), CorrectionGroup: stringPtr("PG-STATUS-REV-ADJ")},
		biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{PurchaseReceiptItemID: adjustmentItem.ID, AdjustType: biz.PurchaseReceiptAdjustmentLotCorrectionIn, Quantity: mustDecimal(t, "2"), CorrectionGroup: stringPtr("PG-STATUS-REV-ADJ"), LotID: &newLot.ID},
	)
	if _, err := uc.PostPurchaseReceiptAdjustment(ctx, adjustment.ID); err != nil {
		t.Fatalf("post postgres adjustment before reversal status failed: %v", err)
	}
	changeLotToStatus(t, ctx, uc, *adjustmentItem.LotID, biz.InventoryLotHold)
	changeLotToStatus(t, ctx, uc, newLot.ID, biz.InventoryLotRejected)
	if _, err := uc.CancelPostedPurchaseReceiptAdjustment(ctx, adjustment.ID); err != nil {
		t.Fatalf("expected postgres adjustment reversal to ignore HOLD/REJECTED lot status, got %v", err)
	}
}
