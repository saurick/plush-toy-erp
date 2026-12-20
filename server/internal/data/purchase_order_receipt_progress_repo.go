package data

import (
	"context"
	"fmt"
	"strings"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/purchaseorder"
	"server/internal/data/model/ent/purchaseorderitem"

	"github.com/shopspring/decimal"
)

var _ biz.PurchaseOrderReceiptProgressRepo = (*purchaseOrderRepo)(nil)

func (r *purchaseOrderRepo) GetPurchaseOrderReceiptProgress(
	ctx context.Context,
	id int,
) (*biz.PurchaseOrderReceiptProgress, error) {
	if r == nil || r.data == nil || id <= 0 {
		return nil, biz.ErrBadParam
	}
	snapshot, err := beginReadSnapshot(ctx, r.data)
	if err != nil {
		return nil, err
	}
	defer snapshot.Rollback()

	order, err := snapshot.client.PurchaseOrder.Query().
		Where(purchaseorder.ID(id)).
		WithItems(func(query *ent.PurchaseOrderItemQuery) {
			query.
				WithMaterial().
				WithUnit().
				Order(sourceDocumentItemOrder(
					purchaseorderitem.FieldDisplayOrder,
					purchaseorderitem.FieldLineNo,
					purchaseorderitem.FieldID,
				))
		}).
		Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderNotFound
		}
		return nil, err
	}
	items, err := order.Edges.ItemsOrErr()
	if err != nil {
		return nil, err
	}
	quantities, _, err := loadPurchaseOrderReceiptQuantities(ctx, snapshot.client, items)
	if err != nil {
		return nil, err
	}

	result := &biz.PurchaseOrderReceiptProgress{
		PurchaseOrderID: order.ID,
		PurchaseOrderNo: order.PurchaseOrderNo,
		LifecycleStatus: order.LifecycleStatus,
		Items:           make([]*biz.PurchaseOrderReceiptProgressItem, 0, len(items)),
	}
	for _, item := range items {
		quantity := quantities[item.ID]
		if !quantity.inboundValid(item.PurchasedQuantity) {
			return nil, fmt.Errorf(
				"%w: purchase order item %d has effective received quantity %s for purchased quantity %s",
				biz.ErrPurchaseOrderReceiptProgressInvalid,
				item.ID,
				quantity.inbound.String(),
				item.PurchasedQuantity.String(),
			)
		}
		remainingReceivable := item.PurchasedQuantity.Sub(quantity.inbound)
		remainingGeneratable := decimal.Max(decimal.Zero, item.PurchasedQuantity.Sub(quantity.registered()))

		material, materialErr := item.Edges.MaterialOrErr()
		if materialErr != nil {
			return nil, materialErr
		}
		unit, unitErr := item.Edges.UnitOrErr()
		if unitErr != nil {
			return nil, unitErr
		}
		materialCode := strings.TrimSpace(purchaseOrderReceiptProgressSnapshotValue(item.MaterialCodeSnapshot))
		if materialCode == "" {
			materialCode = material.Code
		}
		materialName := strings.TrimSpace(purchaseOrderReceiptProgressSnapshotValue(item.MaterialNameSnapshot))
		if materialName == "" {
			materialName = material.Name
		}
		canGenerate, disabledReason := purchaseOrderReceiptProgressAvailability(
			order.LifecycleStatus,
			item.LineStatus,
			quantity.inbound,
			item.PurchasedQuantity,
			quantity.awaiting,
			remainingReceivable,
		)
		result.Items = append(result.Items, &biz.PurchaseOrderReceiptProgressItem{
			PurchaseOrderItemID:          item.ID,
			LineNo:                       item.LineNo,
			MaterialID:                   item.MaterialID,
			MaterialCode:                 materialCode,
			MaterialName:                 materialName,
			UnitID:                       item.UnitID,
			UnitCode:                     unit.Code,
			UnitName:                     purchaseOrderReceiptUnitName(item, unit),
			LineStatus:                   item.LineStatus,
			PurchasedQuantity:            item.PurchasedQuantity,
			EffectiveReceivedQuantity:    quantity.inbound,
			DraftReservedQuantity:        quantity.awaiting,
			RegisteredQuantity:           quantity.registered(),
			RemainingReceivableQuantity:  remainingReceivable,
			RemainingGeneratableQuantity: remainingGeneratable,
			CanGenerate:                  canGenerate,
			DisabledReason:               disabledReason,
		})
	}
	if err := snapshot.Commit(); err != nil {
		return nil, err
	}
	return result, nil
}

type purchaseOrderReceiptQuantities struct {
	inbound  decimal.Decimal
	awaiting decimal.Decimal
}

func (q purchaseOrderReceiptQuantities) inboundValid(purchased decimal.Decimal) bool {
	return !q.inbound.IsNegative() && !q.inbound.GreaterThan(purchased)
}

func (q purchaseOrderReceiptQuantities) registered() decimal.Decimal {
	return q.inbound.Add(q.awaiting)
}

func loadPurchaseOrderReceiptQuantities(ctx context.Context, client *ent.Client, items []*ent.PurchaseOrderItem) (map[int]purchaseOrderReceiptQuantities, []*ent.PurchaseReceiptItem, error) {
	itemIDs := make([]int, 0, len(items))
	for _, item := range items {
		itemIDs = append(itemIDs, item.ID)
	}
	inbound, err := purchaseOrderEffectiveReceivedQuantities(ctx, client, itemIDs, 0, 0)
	if err != nil {
		return nil, nil, err
	}
	awaitingItems, err := purchaseOrderAwaitingInboundItems(ctx, client, itemIDs)
	if err != nil {
		return nil, nil, err
	}
	awaiting := purchaseOrderReservedQuantities(awaitingItems)
	quantities := make(map[int]purchaseOrderReceiptQuantities, len(items))
	for _, id := range itemIDs {
		quantities[id] = purchaseOrderReceiptQuantities{inbound: inbound[id], awaiting: awaiting[id]}
	}
	return quantities, awaitingItems, nil
}

func (r *purchaseOrderRepo) populatePurchaseOrderReceiptSummaries(ctx context.Context, snapshot *readSnapshot, orders []*biz.PurchaseOrder, inspectionScope *biz.WarehouseDataScope) error {
	ids := make([]int, 0, len(orders))
	for _, order := range orders {
		if order.LifecycleStatus == biz.PurchaseOrderStatusApproved || order.LifecycleStatus == biz.PurchaseOrderStatusClosed {
			ids = append(ids, order.ID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	items, err := snapshot.client.PurchaseOrderItem.Query().
		Where(purchaseorderitem.PurchaseOrderIDIn(ids...), purchaseorderitem.LineStatusNEQ(biz.PurchaseOrderItemStatusCanceled)).
		WithUnit().All(ctx)
	if err != nil {
		return err
	}
	quantities, awaitingItems, err := loadPurchaseOrderReceiptQuantities(ctx, snapshot.client, items)
	if err != nil {
		return err
	}
	itemsByOrder := make(map[int][]*ent.PurchaseOrderItem, len(ids))
	for _, item := range items {
		itemsByOrder[item.PurchaseOrderID] = append(itemsByOrder[item.PurchaseOrderID], item)
	}
	pendingOrderItems := make(map[int]bool)
	for _, order := range orders {
		lines := itemsByOrder[order.ID]
		order.ReceiptProgressSummary = purchaseOrderReceiptSummary(lines, quantities)
		if summary := order.ReceiptProgressSummary; inspectionScope != nil && order.LifecycleStatus == biz.PurchaseOrderStatusApproved &&
			summary != nil && summary.AllRegistered && !summary.HasInbound && !summary.NeedsReview {
			for _, item := range lines {
				pendingOrderItems[item.ID] = true
			}
		}
	}
	if len(pendingOrderItems) == 0 {
		return nil
	}
	visible := make([]*ent.PurchaseReceiptItem, 0, len(awaitingItems))
	for _, item := range awaitingItems {
		if pendingOrderItems[*item.PurchaseOrderItemID] && inspectionScope.Allows(item.WarehouseID) {
			visible = append(visible, item)
		}
	}
	pending, err := r.purchaseOrderPendingInspectionQuantities(ctx, snapshot, visible)
	if err != nil {
		return err
	}
	for _, order := range orders {
		lines := itemsByOrder[order.ID]
		if len(lines) == 0 || !pendingOrderItems[lines[0].ID] {
			continue
		}
		order.ReceiptProgressSummary.AwaitingInspection = true
		for _, item := range lines {
			if !pending[item.ID].Equal(quantities[item.ID].awaiting) {
				order.ReceiptProgressSummary.AwaitingInspection = false
				break
			}
		}
	}
	return nil
}

func purchaseOrderReceiptSummary(items []*ent.PurchaseOrderItem, quantities map[int]purchaseOrderReceiptQuantities) *biz.PurchaseOrderReceiptSummary {
	if len(items) == 0 {
		return nil
	}
	summary := &biz.PurchaseOrderReceiptSummary{AllRegistered: true, AllInbound: true}
	for _, item := range items {
		quantity := quantities[item.ID]
		registered := quantity.registered()
		summary.NeedsReview = summary.NeedsReview || !item.PurchasedQuantity.IsPositive() ||
			!quantity.inboundValid(item.PurchasedQuantity) || registered.GreaterThan(item.PurchasedQuantity)
		summary.HasRegistered = summary.HasRegistered || registered.IsPositive()
		summary.AllRegistered = summary.AllRegistered && registered.Equal(item.PurchasedQuantity)
		summary.HasInbound = summary.HasInbound || quantity.inbound.IsPositive()
		summary.AllInbound = summary.AllInbound && quantity.inbound.Equal(item.PurchasedQuantity)
	}
	if len(items) == 1 && !summary.NeedsReview {
		item := items[0]
		if unit, err := item.Edges.UnitOrErr(); err == nil {
			quantity := quantities[item.ID]
			summary.SingleLine = &biz.PurchaseOrderReceiptSummaryLine{
				UnitName:                  purchaseOrderReceiptUnitName(item, unit),
				PurchasedQuantity:         item.PurchasedQuantity,
				RegisteredQuantity:        quantity.registered(),
				EffectiveReceivedQuantity: quantity.inbound,
			}
		} else {
			summary.NeedsReview = true
		}
	}
	return summary
}

func purchaseOrderReceiptUnitName(item *ent.PurchaseOrderItem, unit *ent.Unit) string {
	if name := strings.TrimSpace(purchaseOrderReceiptProgressSnapshotValue(item.UnitNameSnapshot)); name != "" {
		return name
	}
	return unit.Name
}

func purchaseOrderReceiptProgressSnapshotValue(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func purchaseOrderReceiptProgressAvailability(
	orderStatus string,
	lineStatus string,
	effectiveReceived decimal.Decimal,
	purchased decimal.Decimal,
	draftReserved decimal.Decimal,
	remainingReceivable decimal.Decimal,
) (bool, string) {
	switch {
	case orderStatus != biz.PurchaseOrderStatusApproved:
		return false, "采购订单不是已批准状态，不能生成入库草稿"
	case lineStatus != biz.PurchaseOrderItemStatusOpen:
		return false, "采购订单行不是开放状态，不能生成入库草稿"
	case effectiveReceived.Equal(purchased):
		return false, "采购订单行已全部入库"
	case draftReserved.Cmp(remainingReceivable) > 0:
		return false, "现有入库草稿占用超过剩余可收数量，请先处理草稿"
	case draftReserved.Equal(remainingReceivable):
		return false, "现有入库草稿已占用全部剩余可收数量"
	default:
		return true, ""
	}
}
