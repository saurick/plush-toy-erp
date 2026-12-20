package data

import (
	"context"
	"fmt"
	"strings"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/engineeringmaterialrequest"
	"server/internal/data/model/ent/engineeringmaterialrequestitem"
	"server/internal/data/model/ent/purchaseorder"
	"server/internal/data/model/ent/purchaseorderitem"

	"entgo.io/ent/dialect"
	"github.com/shopspring/decimal"
)

var _ biz.MaterialPreparationCheckRepo = (*purchaseOrderRepo)(nil)

type preparationMaterialKey struct {
	materialID, unitID int
}

type preparationPurchaseLine struct {
	order *ent.PurchaseOrder
	item  *ent.PurchaseOrderItem
	row   *biz.MaterialPreparationItem
}

func (r *purchaseOrderRepo) GetMaterialPreparationCheck(ctx context.Context, q biz.MaterialPreparationQuery) (*biz.MaterialPreparationCheck, error) {
	read, err := beginReadSnapshot(ctx, r.data)
	if err != nil {
		return nil, err
	}
	defer read.Rollback()
	request, err := read.client.EngineeringMaterialRequest.Query().Where(
		engineeringmaterialrequest.ID(q.RequestID),
		engineeringmaterialrequest.Status(biz.MaterialRequestApproved),
	).Only(ctx)
	if ent.IsNotFound(err) {
		return nil, biz.ErrMaterialRequestNotFound
	}
	if err != nil {
		return nil, err
	}
	query := read.client.EngineeringMaterialRequestItem.Query().Where(engineeringmaterialrequestitem.RequestID(request.ID))
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, err
	}
	items, err := query.Order(ent.Asc(engineeringmaterialrequestitem.FieldID)).Limit(q.Limit).Offset(q.Offset).All(ctx)
	if err != nil {
		return nil, err
	}
	result := &biz.MaterialPreparationCheck{
		RequestID: request.ID, SalesOrderID: request.SalesOrderID, OrderNo: request.OrderNoSnapshot,
		Total: total, Limit: q.Limit, Offset: q.Offset, Items: make([]*biz.MaterialPreparationItem, 0, len(items)),
		ReceiptsReadable: q.ReadReceipts, InspectionReadable: q.ReadInspections, InventoryScope: biz.DataScopeModeNone,
	}
	if q.ReadInventory {
		result.InventoryScope = q.WarehouseScope.Mode
	}
	if len(items) > 0 {
		if err := r.projectMaterialPreparationPage(ctx, read, q, items, result); err != nil {
			return nil, err
		}
	}
	if err := read.Commit(); err != nil {
		return nil, err
	}
	return result, nil
}

func (r *purchaseOrderRepo) projectMaterialPreparationPage(ctx context.Context, read *readSnapshot, q biz.MaterialPreparationQuery, items []*ent.EngineeringMaterialRequestItem, result *biz.MaterialPreparationCheck) error {
	rowsByKey := make(map[preparationMaterialKey]*biz.MaterialPreparationItem, len(items))
	sourcesByKey := make(map[preparationMaterialKey]*ent.EngineeringMaterialRequestItem, len(items))
	materialIDs := make([]int, 0, len(items))
	for _, item := range items {
		row := &biz.MaterialPreparationItem{
			ID: item.ID, MaterialID: item.MaterialID, MaterialCode: item.MaterialCode, MaterialName: item.MaterialName,
			UnitID: item.UnitID, UnitName: item.UnitName, RequiredQuantity: item.RequiredQuantity,
			PurchaseOrders: []biz.EngineeringMaterialPurchaseOrder{},
		}
		if q.ReadReceipts {
			row.InboundQuantity, row.NotReceivedQuantity = new(decimal.Decimal), new(decimal.Decimal)
		}
		if q.ReadInspections {
			row.PendingInspectionQuantity = new(decimal.Decimal)
		}
		key := preparationMaterialKey{item.MaterialID, item.UnitID}
		rowsByKey[key], sourcesByKey[key] = row, item
		materialIDs = append(materialIDs, item.MaterialID)
		result.Items = append(result.Items, row)
	}
	orders, err := read.client.PurchaseOrder.Query().Where(
		purchaseorder.EngineeringMaterialRequestID(q.RequestID),
		purchaseorder.LifecycleStatusIn(biz.PurchaseOrderStatusApproved, biz.PurchaseOrderStatusClosed),
	).Order(ent.Asc(purchaseorder.FieldID)).WithItems(func(query *ent.PurchaseOrderItemQuery) {
		query.Where(purchaseorderitem.MaterialIDIn(materialIDs...), purchaseorderitem.LineStatusNEQ(biz.PurchaseOrderItemStatusCanceled))
	}).All(ctx)
	if err != nil {
		return err
	}
	var lines []preparationPurchaseLine
	for _, order := range orders {
		for _, item := range order.Edges.Items {
			key := preparationMaterialKey{item.MaterialID, item.UnitID}
			row := rowsByKey[key]
			if row == nil {
				continue
			}
			source := sourcesByKey[key]
			if source.SupplierID != order.SupplierID {
				return fmt.Errorf("%w: purchase line %d does not match the frozen supplier", biz.ErrPurchaseOrderReceiptProgressInvalid, item.ID)
			}
			row.OrderedQuantity = row.OrderedQuantity.Add(item.PurchasedQuantity)
			if refs := row.PurchaseOrders; len(refs) == 0 || refs[len(refs)-1].ID != order.ID {
				row.PurchaseOrders = append(refs, biz.EngineeringMaterialPurchaseOrder{
					ID: order.ID, PurchaseOrderNo: order.PurchaseOrderNo, SupplierID: source.SupplierID, SupplierName: source.SupplierName,
				})
			}
			lines = append(lines, preparationPurchaseLine{order: order, item: item, row: row})
		}
	}
	if q.ReadReceipts {
		if err := r.projectMaterialPreparationReceipts(ctx, read, lines, q.ReadInspections); err != nil {
			return err
		}
	}
	if q.ReadInventory {
		stock, err := r.materialPreparationIssuable(ctx, read, materialIDs, q.WarehouseScope)
		if err != nil {
			return err
		}
		for key, row := range rowsByKey {
			quantity := stock[key]
			row.IssuableQuantity = &quantity
		}
	}
	return nil
}

func (r *purchaseOrderRepo) projectMaterialPreparationReceipts(ctx context.Context, read *readSnapshot, lines []preparationPurchaseLine, readInspections bool) error {
	ids := make([]int, 0, len(lines))
	for _, line := range lines {
		ids = append(ids, line.item.ID)
	}
	inbound, err := purchaseOrderEffectiveReceivedQuantities(ctx, read.client, ids, 0, 0)
	if err != nil {
		return err
	}
	awaiting, err := purchaseOrderAwaitingInboundItems(ctx, read.client, ids)
	if err != nil {
		return err
	}
	registered := purchaseOrderReservedQuantities(awaiting)
	var pending map[int]decimal.Decimal
	if readInspections {
		pending, err = r.purchaseOrderPendingInspectionQuantities(ctx, read, awaiting)
		if err != nil {
			return err
		}
	}
	for _, line := range lines {
		item, row := line.item, line.row
		received := inbound[item.ID]
		if received.IsNegative() || received.GreaterThan(item.PurchasedQuantity) {
			return fmt.Errorf("%w: purchase line %d has inconsistent inbound quantity", biz.ErrPurchaseOrderReceiptProgressInvalid, item.ID)
		}
		*row.InboundQuantity = row.InboundQuantity.Add(received)
		if readInspections {
			*row.PendingInspectionQuantity = row.PendingInspectionQuantity.Add(pending[item.ID])
		}
		if line.order.LifecycleStatus == biz.PurchaseOrderStatusApproved && item.LineStatus == biz.PurchaseOrderItemStatusOpen {
			remaining := item.PurchasedQuantity.Sub(received).Sub(registered[item.ID])
			if remaining.IsPositive() {
				*row.NotReceivedQuantity = row.NotReceivedQuantity.Add(remaining)
				row.NextExpectedArrivalDate = firstPreparationArrivalDate(row.NextExpectedArrivalDate, line)
			}
		}
	}
	return nil
}

func firstPreparationArrivalDate(current *string, line preparationPurchaseLine) *string {
	for _, candidate := range []*time.Time{line.item.ExpectedArrivalDate, line.order.SupplierConfirmedArrivalDate, line.order.ExpectedArrivalDate} {
		if candidate != nil {
			date := candidate.In(time.FixedZone("Asia/Shanghai", 8*3600)).Format(time.DateOnly)
			if current == nil || date < *current {
				return &date
			}
			break
		}
	}
	return current
}

func (r *purchaseOrderRepo) purchaseOrderPendingInspectionQuantities(ctx context.Context, read *readSnapshot, items []*ent.PurchaseReceiptItem) (map[int]decimal.Decimal, error) {
	pending := make(map[int]decimal.Decimal)
	if len(items) == 0 {
		return pending, nil
	}
	args := make([]any, 0, len(items))
	for _, item := range items {
		args = append(args, item.ID)
	}
	if read.sqlTx == nil {
		return nil, biz.ErrBadParam
	}
	ids := strings.Join(inventorySQLPlaceholders(r.preparationSQLDialect(), len(args)), ",")
	sql := `WITH selected AS (SELECT * FROM purchase_receipt_items WHERE id IN (` + ids + `)), inspections AS (` +
		purchaseFollowupInspectionSQL(" AND i.id IN (SELECT id FROM selected)") + `), disposed AS (
 SELECT purchase_receipt_item_id,SUM(quantity) AS quantity FROM purchase_rejection_dispositions
 WHERE status='POSTED' AND purchase_receipt_item_id IN (SELECT id FROM selected) GROUP BY purchase_receipt_item_id
 ) SELECT i.purchase_order_item_id,CAST(SUM(i.quantity-COALESCE(d.quantity,0)) AS TEXT)
 FROM selected i LEFT JOIN inspections q ON q.purchase_receipt_item_id=i.id
 LEFT JOIN disposed d ON d.purchase_receipt_item_id=i.id LEFT JOIN inventory_lots l ON l.id=i.lot_id
 WHERE COALESCE(q.rejected,0)=0 AND (` + purchaseFollowupInspectionPending + `) GROUP BY i.purchase_order_item_id`
	rows, err := read.sqlTx.QueryContext(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var id int
		var quantity decimal.Decimal
		if err := rows.Scan(&id, &quantity); err != nil {
			return nil, err
		}
		pending[id] = quantity
	}
	return pending, rows.Err()
}

func (r *purchaseOrderRepo) materialPreparationIssuable(ctx context.Context, read *readSnapshot, materialIDs []int, scope biz.WarehouseDataScope) (map[preparationMaterialKey]decimal.Decimal, error) {
	if read.sqlTx == nil {
		return nil, biz.ErrBadParam
	}
	args := make([]any, 0, len(materialIDs)+len(scope.WarehouseIDs))
	for _, id := range materialIDs {
		args = append(args, id)
	}
	if scope.Mode == biz.DataScopeModeAssigned {
		for _, id := range scope.WarehouseIDs {
			args = append(args, id)
		}
	}
	params := inventorySQLPlaceholders(r.preparationSQLDialect(), len(args))
	conditions := "b.subject_type='MATERIAL' AND b.subject_id IN (" + strings.Join(params[:len(materialIDs)], ",") + ")"
	if scope.Mode == biz.DataScopeModeAssigned {
		conditions += " AND b.warehouse_id IN (" + strings.Join(params[len(materialIDs):], ",") + ")"
	}
	sql := `SELECT b.subject_id,b.unit_id,CAST(SUM(` +
		materialIssuableQuantitySQL("b.quantity", "COALESCE(l.status,'ACTIVE')") + `) AS TEXT)
 FROM inventory_balances b LEFT JOIN inventory_lots l ON l.id=b.lot_id WHERE ` + conditions + ` GROUP BY b.subject_id,b.unit_id`
	rows, err := read.sqlTx.QueryContext(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := make(map[preparationMaterialKey]decimal.Decimal)
	for rows.Next() {
		var key preparationMaterialKey
		var quantity decimal.Decimal
		if err := rows.Scan(&key.materialID, &key.unitID, &quantity); err != nil {
			return nil, err
		}
		out[key] = quantity
	}
	return out, rows.Err()
}

func (r *purchaseOrderRepo) preparationSQLDialect() string {
	if r.data.sqlDialect == "" {
		return dialect.Postgres
	}
	return r.data.sqlDialect
}
