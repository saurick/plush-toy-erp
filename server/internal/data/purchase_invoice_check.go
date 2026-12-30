package data

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/purchaseinvoicecheck"
	"server/internal/data/model/ent/purchasereceiptadjustment"
	"server/internal/data/model/ent/purchasereceiptadjustmentitem"
	"server/internal/data/model/ent/purchasereceiptitem"
	"server/internal/data/model/ent/purchasereturn"
	"server/internal/data/model/ent/purchasereturnitem"
)

func invoiceSnapshot(row *ent.PurchaseInvoiceCheck) (*biz.PurchaseInvoiceCheck, error) {
	raw, err := json.Marshal(row.Snapshot)
	if err != nil {
		return nil, err
	}
	var result biz.PurchaseInvoiceComparison
	if err := json.Unmarshal(raw, &result); err != nil {
		return nil, err
	}
	if result.Invoice == nil || len(result.Lines) == 0 {
		return nil, biz.ErrPurchaseRecordConflict
	}
	return &biz.PurchaseInvoiceCheck{ReceiptID: row.ReceiptID, Revision: row.Revision, CreatedAt: row.CreatedAt.Unix(), CreatedBy: row.CreatedBy, Comparison: &result}, nil
}

func (r *inventoryRepo) PurchaseInvoiceCheck(ctx context.Context, id int, scope biz.WarehouseDataScope, actor, revision int, input *biz.PurchaseInvoiceInput, hash string) (out *biz.PurchaseInvoiceCheck, resultErr error) {
	defer func() { resultErr = mapInventoryPersistenceError(resultErr, biz.ErrPurchaseRecordConflict) }()
	tx, err := r.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	if err = validatePurchaseReceiptWarehouseScope(ctx, tx.client, id, &scope); err != nil {
		return nil, err
	}
	if input != nil {
		if err = lockPurchaseReceipt(ctx, tx, id); err != nil {
			return nil, err
		}
		if err = validatePurchaseReceiptWarehouseScope(ctx, tx.client, id, &scope); err != nil {
			return nil, err
		}
		replay, err := tx.client.PurchaseInvoiceCheck.Query().Where(purchaseinvoicecheck.CreatedBy(actor), purchaseinvoicecheck.IdempotencyKey(input.IdempotencyKey)).Only(ctx)
		if err == nil {
			if replay.ReceiptID != id || replay.PayloadHash != hash {
				return nil, biz.ErrIdempotencyConflict
			}
			return invoiceSnapshot(replay)
		}
		if !ent.IsNotFound(err) {
			return nil, err
		}
	}
	q := tx.client.PurchaseInvoiceCheck.Query().Where(purchaseinvoicecheck.ReceiptID(id))
	if input == nil && revision > 0 {
		q.Where(purchaseinvoicecheck.Revision(revision))
	}
	last, err := q.Order(ent.Desc(purchaseinvoicecheck.FieldRevision)).First(ctx)
	if err != nil && !ent.IsNotFound(err) {
		return nil, err
	}
	current := &biz.PurchaseInvoiceCheck{ReceiptID: id}
	if last != nil {
		current, err = invoiceSnapshot(last)
		if err != nil {
			return nil, err
		}
		if input == nil && revision > 0 {
			return current, nil
		}
	} else if revision > 0 {
		return nil, biz.ErrPurchaseRecordConflict
	}
	if input != nil && current.Revision != revision {
		return nil, biz.ErrPurchaseRecordConflict
	}
	comparison, err := invoiceReceiptBasis(ctx, tx.client, id)
	if err != nil {
		return nil, err
	}
	if input != nil {
		comparison.Invoice = input
	} else if current.Comparison != nil {
		comparison.Invoice = current.Comparison.Invoice
	}
	if err = biz.ComparePurchaseInvoice(comparison); err != nil {
		return nil, err
	}
	current.Comparison = comparison
	if input == nil {
		return current, nil
	}
	raw, err := json.Marshal(comparison)
	if err != nil {
		return nil, err
	}
	var snapshot map[string]any
	if err = json.Unmarshal(raw, &snapshot); err != nil {
		return nil, err
	}
	saved, err := tx.client.PurchaseInvoiceCheck.Create().SetReceiptID(id).SetRevision(revision + 1).SetCreatedBy(actor).SetPayloadHash(hash).SetIdempotencyKey(input.IdempotencyKey).SetSnapshot(snapshot).Save(ctx)
	if err != nil {
		return nil, err
	}
	if err = tx.sqlTx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return invoiceSnapshot(saved)
}

func invoiceReceiptBasis(ctx context.Context, client *ent.Client, id int) (*biz.PurchaseInvoiceComparison, error) {
	receipt, err := client.PurchaseReceipt.Get(ctx, id)
	if ent.IsNotFound(err) {
		return nil, biz.ErrPurchaseReceiptNotFound
	}
	if err != nil {
		return nil, err
	}
	if receipt.Status != biz.PurchaseReceiptStatusPosted || receipt.SupplierID == nil {
		return nil, biz.ErrBadParam
	}
	items, err := client.PurchaseReceiptItem.Query().Where(purchasereceiptitem.ReceiptID(id), purchaseReceiptItemPostedPredicate()).WithPurchaseOrderItem(func(q *ent.PurchaseOrderItemQuery) { q.WithPurchaseOrder() }).Order(ent.Asc(purchasereceiptitem.FieldID)).All(ctx)
	if err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, biz.ErrBadParam
	}
	prices, err := purchaseReceiptConfirmedPrices(ctx, client, items)
	if err != nil && !errors.Is(err, biz.ErrFinanceFactSourceAmountInvalid) {
		return nil, err
	}
	comparison := &biz.PurchaseInvoiceComparison{ReceiptNo: receipt.ReceiptNo, SupplierName: strings.TrimSpace(receipt.SupplierName)}
	lines := map[int]*biz.InvoiceMatchLine{}
	for _, item := range items {
		source := item.Edges.PurchaseOrderItem
		if source == nil || source.Edges.PurchaseOrder == nil || source.MaterialID != item.MaterialID || source.UnitID != item.UnitID {
			return nil, biz.ErrBadParam
		}
		order := source.Edges.PurchaseOrder
		if order.SupplierID != *receipt.SupplierID || comparison.Currency != "" && comparison.Currency != order.Currency {
			return nil, biz.ErrBadParam
		}
		comparison.Currency = order.Currency
		line := &biz.InvoiceMatchLine{ReceiptItemID: item.ID, OrderNo: order.PurchaseOrderNo, LineNo: source.LineNo, Material: optionalStringValueOrEmpty(source.MaterialNameSnapshot), Unit: optionalStringValueOrEmpty(source.UnitNameSnapshot), Ordered: source.PurchasedQuantity, Received: item.Quantity, OrderPrice: source.UnitPrice}
		if line.Material == "" {
			line.Material = optionalStringValueOrEmpty(source.MaterialCodeSnapshot)
		}
		_, price, err := confirmedPurchaseReceiptItemMoney(item, prices)
		if err == nil {
			line.ReceiptPrice = &price
		} else if !errors.Is(err, biz.ErrFinanceFactSourceAmountInvalid) {
			return nil, err
		}
		lines[item.ID] = line
		comparison.Lines = append(comparison.Lines, line)
	}
	returns, err := client.PurchaseReturnItem.Query().Where(purchasereturnitem.HasPurchaseReturnWith(purchasereturn.PurchaseReceiptID(id), purchasereturn.Status(biz.PurchaseReturnStatusPosted))).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, ret := range returns {
		if ret.PurchaseReceiptItemID == nil || lines[*ret.PurchaseReceiptItemID] == nil {
			return nil, biz.ErrBadParam
		}
		line := lines[*ret.PurchaseReceiptItemID]
		line.Received = line.Received.Sub(ret.Quantity)
	}
	adjustments, err := client.PurchaseReceiptAdjustmentItem.Query().Where(purchasereceiptadjustmentitem.HasPurchaseReceiptAdjustmentWith(purchasereceiptadjustment.PurchaseReceiptID(id), purchasereceiptadjustment.Status(biz.PurchaseReceiptAdjustmentStatusPosted))).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, adj := range adjustments {
		line := lines[adj.PurchaseReceiptItemID]
		if line == nil {
			return nil, biz.ErrBadParam
		}
		switch adj.AdjustType {
		case biz.PurchaseReceiptAdjustmentQuantityIncrease:
			line.Received = line.Received.Add(adj.Quantity)
		case biz.PurchaseReceiptAdjustmentQuantityDecrease:
			line.Received = line.Received.Sub(adj.Quantity)
		}
	}
	return comparison, nil
}
