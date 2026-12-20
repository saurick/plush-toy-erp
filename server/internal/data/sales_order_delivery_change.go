package data

import (
	"context"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/adminuser"
	"server/internal/data/model/ent/salesorder"
	"server/internal/data/model/ent/salesorderdeliverychange"
	"server/internal/data/model/ent/salesorderitem"
	"server/internal/data/model/ent/shipment"
	"server/internal/data/model/ent/shipmentitem"

	"entgo.io/ent/dialect"
	"entgo.io/ent/dialect/sql"
	"github.com/shopspring/decimal"
)

var _ biz.SalesOrderDeliveryChangeRepo = (*salesOrderRepo)(nil)

func (r *salesOrderRepo) ListSalesOrderDeliveryChanges(ctx context.Context, orderID, lineID, limit, offset int) ([]*biz.SalesOrderDeliveryChange, *biz.SalesOrderItem, int, error) {
	snapshot, err := beginClientReadSnapshot(ctx, r.data)
	if err != nil {
		return nil, nil, 0, err
	}
	defer snapshot.Rollback()
	client := snapshot.client
	order, row, err := r.salesDeliveryChangeSource(ctx, client, orderID, lineID, false)
	if err != nil {
		return nil, nil, 0, err
	}
	line, err := loadSalesDeliveryChangeLine(ctx, client, order, row)
	if err != nil {
		return nil, nil, 0, err
	}
	query := client.SalesOrderDeliveryChange.Query().Where(salesorderdeliverychange.SalesOrderItemID(lineID))
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, nil, 0, err
	}
	rows, err := query.Order(ent.Desc(salesorderdeliverychange.FieldID)).Limit(limit).Offset(offset).All(ctx)
	if err != nil {
		return nil, nil, 0, err
	}
	changes, err := salesDeliveryChangesWithActors(ctx, client, rows)
	if err != nil {
		return nil, nil, 0, err
	}
	return changes, line, total, snapshot.Commit()
}

func (r *salesOrderRepo) RequestSalesOrderDeliveryChange(ctx context.Context, in biz.SalesDeliveryChangeRequest, newDate time.Time) (*biz.SalesDeliveryChangeResult, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	client := tx.Client()
	order, row, err := r.salesDeliveryChangeSource(ctx, client, in.OrderID, in.LineID, true)
	if err != nil {
		return nil, err
	}
	existing, err := client.SalesOrderDeliveryChange.Query().Where(
		salesorderdeliverychange.SalesOrderItemID(in.LineID),
		salesorderdeliverychange.RequestKey(in.RequestKey),
	).Only(ctx)
	if err != nil && !ent.IsNotFound(err) {
		return nil, err
	}
	if existing != nil {
		if existing.RequestedBy != in.ActorID || existing.Reason != in.Reason ||
			existing.CustomerEvidence != in.CustomerEvidence || !existing.NewDeliveryDate.Equal(newDate) ||
			!existing.RequestedRemainingQuantity.Equal(in.ExpectedQuantity) ||
			biz.SalesDeliveryDate(existing.PreviousDeliveryDate) != in.ExpectedCurrentDate {
			return nil, biz.ErrIdempotencyConflict
		}
	} else {
		line, err := loadSalesDeliveryChangeLine(ctx, client, order, row)
		if err != nil {
			return nil, err
		}
		if line.PendingDeliveryChangeID != nil {
			return nil, biz.ErrSalesDeliveryChangePending
		}
		if !line.DeliveryChangeCanRequest {
			return nil, biz.ErrSalesDeliveryChangeUnavailable
		}
		if line.CurrentDeliveryDate != in.ExpectedCurrentDate || !line.UnshippedQuantity.Equal(in.ExpectedQuantity) {
			return nil, biz.ErrSalesDeliveryChangeStale
		}
		if in.NewDate == line.CurrentDeliveryDate {
			return nil, biz.ErrSalesDeliveryChangeSameDate
		}
		if in.NewDate < biz.SalesDeliveryDate(&order.OrderDate) {
			return nil, biz.ErrSalesDeliveryChangeBeforeOrder
		}
		builder := client.SalesOrderDeliveryChange.Create().
			SetSalesOrderItemID(row.ID).
			SetStatus(biz.SalesDeliveryChangePending).
			SetNewDeliveryDate(newDate).
			SetRequestedRemainingQuantity(*line.UnshippedQuantity).
			SetReason(in.Reason).
			SetCustomerEvidence(in.CustomerEvidence).
			SetRequestKey(in.RequestKey).
			SetRequestedBy(in.ActorID)
		if line.CurrentDeliveryDate != "" {
			// The date was validated by the usecase. Use the same calendar
			// boundary as the prospective promise.
			previousDate, err := time.ParseInLocation(time.DateOnly, line.CurrentDeliveryDate, newDate.Location())
			if err != nil {
				return nil, err
			}
			builder.SetPreviousDeliveryDate(previousDate)
		}
		existing, err = builder.Save(ctx)
		if err != nil {
			return nil, err
		}
	}
	result, err := salesDeliveryChangeResult(ctx, client, order, row, existing)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return result, nil
}

func (r *salesOrderRepo) ReviewSalesOrderDeliveryChange(ctx context.Context, in biz.SalesDeliveryChangeReview) (*biz.SalesDeliveryChangeResult, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	client := tx.Client()
	order, row, err := r.salesDeliveryChangeSource(ctx, client, in.OrderID, in.LineID, true)
	if err != nil {
		return nil, err
	}
	change, err := client.SalesOrderDeliveryChange.Query().Where(
		salesorderdeliverychange.ID(in.ChangeID),
		salesorderdeliverychange.SalesOrderItemID(in.LineID),
	).Only(ctx)
	if ent.IsNotFound(err) {
		return nil, biz.ErrSalesDeliveryChangeNotFound
	}
	if err != nil {
		return nil, err
	}
	if change.RequestedBy == in.ActorID {
		return nil, biz.ErrSalesDeliveryChangeSelfReview
	}
	if change.Status != biz.SalesDeliveryChangePending {
		if change.ReviewedBy == nil || *change.ReviewedBy != in.ActorID ||
			change.Status != in.ExpectedOutcome || change.ReviewedRemainingQuantity == nil ||
			!change.ReviewedRemainingQuantity.Equal(in.ExpectedQuantity) {
			return nil, biz.ErrSalesDeliveryChangeStale
		}
	} else {
		line, err := loadSalesDeliveryChangeLine(ctx, client, order, row)
		if err != nil {
			return nil, err
		}
		if line.DeliveryChangeOutcome == "" || line.UnshippedQuantity == nil {
			return nil, biz.ErrSalesDeliveryChangeUnavailable
		}
		if line.DeliveryChangeOutcome != in.ExpectedOutcome || !line.UnshippedQuantity.Equal(in.ExpectedQuantity) {
			return nil, biz.ErrSalesDeliveryChangeStale
		}
		change, err = client.SalesOrderDeliveryChange.UpdateOne(change).
			SetStatus(line.DeliveryChangeOutcome).
			SetReviewedBy(in.ActorID).
			SetReviewedAt(time.Now().UTC()).
			SetReviewedRemainingQuantity(*line.UnshippedQuantity).
			Save(ctx)
		if err != nil {
			return nil, err
		}
	}
	result, err := salesDeliveryChangeResult(ctx, client, order, row, change)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return result, nil
}

func (r *salesOrderRepo) salesDeliveryChangeSource(
	ctx context.Context, client *ent.Client, orderID, lineID int, lock bool,
) (*ent.SalesOrder, *ent.SalesOrderItem, error) {
	orderQuery := client.SalesOrder.Query().Where(salesorder.ID(orderID))
	lineQuery := client.SalesOrderItem.Query().Where(salesorderitem.ID(lineID), salesorderitem.SalesOrderID(orderID))
	if lock && r.data.sqlDialect == dialect.Postgres {
		forUpdate := func(selector *sql.Selector) { selector.ForUpdate() }
		orderQuery.Where(forUpdate)
		lineQuery.Where(forUpdate)
	}
	// Source lifecycle, shipment posting and reversal serialize on the order.
	// Lock the order before the item, matching the shipment posting path.
	order, err := orderQuery.Only(ctx)
	if ent.IsNotFound(err) {
		return nil, nil, biz.ErrSalesOrderNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	item, err := lineQuery.Only(ctx)
	if ent.IsNotFound(err) {
		return nil, nil, biz.ErrSalesOrderItemNotFound
	}
	return order, item, err
}

func loadSalesDeliveryChangeLine(ctx context.Context, client *ent.Client, order *ent.SalesOrder, row *ent.SalesOrderItem) (*biz.SalesOrderItem, error) {
	line := entSalesOrderItemToBiz(row)
	quantities, err := loadShipmentSourceLineQuantities(ctx, client, map[int]int{row.ID: order.ID})
	if err != nil {
		return nil, err
	}
	setSalesOrderItemShipmentQuantities(line, quantities[row.ID])
	if err := populateSalesOrderDeliveryCommitments(ctx, client, order, []*biz.SalesOrderItem{line}); err != nil {
		return nil, err
	}
	return line, nil
}

func salesDeliveryChangeResult(ctx context.Context, client *ent.Client, order *ent.SalesOrder, row *ent.SalesOrderItem, change *ent.SalesOrderDeliveryChange) (*biz.SalesDeliveryChangeResult, error) {
	changes, err := salesDeliveryChangesWithActors(ctx, client, []*ent.SalesOrderDeliveryChange{change})
	if err != nil {
		return nil, err
	}
	line, err := loadSalesDeliveryChangeLine(ctx, client, order, row)
	if err != nil {
		return nil, err
	}
	return &biz.SalesDeliveryChangeResult{Change: changes[0], Line: line}, nil
}

func salesDeliveryChangesWithActors(ctx context.Context, client *ent.Client, rows []*ent.SalesOrderDeliveryChange) ([]*biz.SalesOrderDeliveryChange, error) {
	out := make([]*biz.SalesOrderDeliveryChange, 0, len(rows))
	if len(rows) == 0 {
		return out, nil
	}
	actorIDs := make([]int, 0, len(rows)*2)
	for _, row := range rows {
		actorIDs = append(actorIDs, row.RequestedBy)
		if row.ReviewedBy != nil {
			actorIDs = append(actorIDs, *row.ReviewedBy)
		}
	}
	actors, err := client.AdminUser.Query().Where(adminuser.IDIn(actorIDs...)).
		Select(adminuser.FieldID, adminuser.FieldDisplayName).All(ctx)
	if err != nil {
		return nil, err
	}
	names := make(map[int]string, len(actors))
	for _, actor := range actors {
		names[actor.ID] = optionalStringValue(actor.DisplayName)
	}
	for _, row := range rows {
		change := &biz.SalesOrderDeliveryChange{
			ID: row.ID, LineID: row.SalesOrderItemID, Status: row.Status,
			PreviousDate: row.PreviousDeliveryDate, NewDate: row.NewDeliveryDate,
			RequestedQuantity: row.RequestedRemainingQuantity, ReviewedQuantity: row.ReviewedRemainingQuantity,
			Reason: row.Reason, CustomerEvidence: row.CustomerEvidence,
			RequestedBy: row.RequestedBy, RequestedByName: names[row.RequestedBy], RequestedAt: row.RequestedAt,
			ReviewedBy: row.ReviewedBy, ReviewedAt: row.ReviewedAt,
		}
		if row.ReviewedBy != nil {
			change.ReviewedByName = names[*row.ReviewedBy]
		}
		out = append(out, change)
	}
	return out, nil
}

func populateSalesOrderDeliveryCommitments(ctx context.Context, client *ent.Client, order *ent.SalesOrder, items []*biz.SalesOrderItem) error {
	return populateOrderLineCommitments(ctx, client, map[int]*ent.SalesOrder{order.ID: order}, items)
}

// 单据详情与批量导出共用同一交期判定。冲销只影响同单同一行。
func populateOrderLineCommitments(ctx context.Context, client *ent.Client, orders map[int]*ent.SalesOrder, items []*biz.SalesOrderItem) error {
	lineIDs := make([]int, 0, len(items))
	owners := make(map[int]int, len(items))
	for _, item := range items {
		if orders[item.SalesOrderID] == nil {
			return biz.ErrBadParam
		}
		lineIDs = append(lineIDs, item.ID)
		owners[item.ID] = item.SalesOrderID
	}
	// One row per line and status supplies the affordances, without loading
	// every request or its evidence into the order detail.
	var latest []struct {
		LineID int    `json:"sales_order_item_id"`
		Status string `json:"status"`
		ID     int    `json:"max"`
	}
	if err := client.SalesOrderDeliveryChange.Query().Where(salesorderdeliverychange.SalesOrderItemIDIn(lineIDs...)).
		GroupBy(salesorderdeliverychange.FieldSalesOrderItemID, salesorderdeliverychange.FieldStatus).
		Aggregate(ent.Max(salesorderdeliverychange.FieldID)).Scan(ctx, &latest); err != nil {
		return err
	}
	ids := make([]int, 0, len(latest))
	for _, row := range latest {
		ids = append(ids, row.ID)
	}
	changes, err := client.SalesOrderDeliveryChange.Query().Where(salesorderdeliverychange.IDIn(ids...)).
		Select(salesorderdeliverychange.FieldID, salesorderdeliverychange.FieldSalesOrderItemID, salesorderdeliverychange.FieldStatus,
			salesorderdeliverychange.FieldNewDeliveryDate, salesorderdeliverychange.FieldRequestedAt,
			salesorderdeliverychange.FieldRequestedRemainingQuantity, salesorderdeliverychange.FieldReviewedAt,
			salesorderdeliverychange.FieldReviewedRemainingQuantity).
		All(ctx)
	if err != nil {
		return err
	}
	latestByLine, confirmedByLine, pendingByLine := map[int]*ent.SalesOrderDeliveryChange{}, map[int]*ent.SalesOrderDeliveryChange{}, map[int]*ent.SalesOrderDeliveryChange{}
	var reversalLineIDs []int
	for _, change := range changes {
		lineID := change.SalesOrderItemID
		if last := latestByLine[lineID]; last == nil || change.ID > last.ID {
			latestByLine[lineID] = change
		}
		switch change.Status {
		case biz.SalesDeliveryChangeConfirmed:
			confirmedByLine[lineID] = change
			reversalLineIDs = append(reversalLineIDs, lineID)
		case biz.SalesDeliveryChangePending:
			pendingByLine[lineID] = change
			reversalLineIDs = append(reversalLineIDs, lineID)
		}
	}
	reversals := map[int][]*ent.Shipment{}
	if len(reversalLineIDs) > 0 {
		rows, err := client.ShipmentItem.Query().Where(
			shipmentitem.SalesOrderItemIDIn(reversalLineIDs...),
			shipmentitem.HasShipmentWith(shipment.Status(biz.ShipmentStatusCancelled), shipment.ShippedAtNotNil()),
		).WithShipment().All(ctx)
		if err != nil {
			return err
		}
		for _, row := range rows {
			if row.Edges.Shipment.SalesOrderID == nil || *row.Edges.Shipment.SalesOrderID != owners[*row.SalesOrderItemID] {
				continue
			}
			reversals[*row.SalesOrderItemID] = append(reversals[*row.SalesOrderItemID], row.Edges.Shipment)
		}
	}
	for _, line := range items {
		applySalesDeliveryCommitment(orders[line.SalesOrderID], line, latestByLine[line.ID], confirmedByLine[line.ID], pendingByLine[line.ID], reversals[line.ID])
	}
	return nil
}

func applySalesDeliveryCommitment(order *ent.SalesOrder, line *biz.SalesOrderItem, latest, confirmed, pending *ent.SalesOrderDeliveryChange, reversals []*ent.Shipment) {
	original := line.PlannedDeliveryDate
	if original == nil {
		original = order.PlannedDeliveryDate
	}
	line.OriginalDeliveryDate = biz.SalesDeliveryDate(original)
	line.CurrentDeliveryDate = line.OriginalDeliveryDate
	if latest != nil {
		line.LatestDeliveryChangeID = &latest.ID
	}
	if pending != nil {
		line.PendingDeliveryChangeID = &pending.ID
	}
	open := order.LifecycleStatus == biz.SalesOrderStatusActive && line.LineStatus == biz.SalesOrderItemStatusOpen
	remaining := line.UnshippedQuantity
	if open && (remaining == nil || remaining.IsPositive()) && confirmed != nil {
		if remaining == nil || remaining.GreaterThan(*confirmed.ReviewedRemainingQuantity) || shipmentReversedAfter(reversals, *confirmed.ReviewedAt) {
			line.CurrentDeliveryDate = ""
			line.DeliveryDateRequiresReview = true
		} else {
			line.CurrentDeliveryDate = biz.SalesDeliveryDate(&confirmed.NewDeliveryDate)
		}
	}
	line.DeliveryChangeCanRequest = open && pending == nil && remaining != nil && remaining.IsPositive()
	if pending == nil || remaining == nil {
		return
	}
	switch {
	case !open:
		line.DeliveryChangeOutcome = biz.SalesDeliveryChangeSourceClosed
	case !remaining.IsPositive():
		line.DeliveryChangeOutcome = biz.SalesDeliveryChangeNoRemainder
	case remaining.GreaterThan(pending.RequestedRemainingQuantity) || shipmentReversedAfter(reversals, pending.RequestedAt):
		line.DeliveryChangeOutcome = biz.SalesDeliveryChangeQuantityReopened
	default:
		line.DeliveryChangeOutcome = biz.SalesDeliveryChangeConfirmed
	}
}

func shipmentReversedAfter(reversals []*ent.Shipment, changeAt time.Time) bool {
	for _, row := range reversals {
		if !row.ShippedAt.After(changeAt) && !row.UpdatedAt.Before(changeAt) {
			return true
		}
	}
	return false
}

func setSalesOrderItemShipmentQuantities(item *biz.SalesOrderItem, quantity shipmentSourceLineQuantity) {
	if !quantity.sourceMismatch && !quantity.shipped.GreaterThan(item.OrderedQuantity) {
		shipped := quantity.shipped
		remaining := decimal.Max(decimal.Zero, item.OrderedQuantity.Sub(shipped))
		item.ShippedQuantity, item.UnshippedQuantity = &shipped, &remaining
	}
}
