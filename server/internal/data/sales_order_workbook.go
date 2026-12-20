package data

import (
	"context"
	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/salesorderitem"
	"server/internal/data/model/ent/shipment"
	"server/internal/data/model/ent/shipmentitem"
)

// 调用者持有订单头所在的只读快照。只取制表和交期判定所需的列，不加载附件、导入原文或价格。
func readSalesWorkbook(ctx context.Context, client *ent.Client, ids []int, orders []*ent.SalesOrder, result *biz.SalesOrderExportResult, delivery bool) error {
	const limit = biz.SalesOrderExportMaxRows
	rows, err := client.SalesOrderItem.Query().Where(salesorderitem.SalesOrderIDIn(ids...)).
		Select(salesorderitem.FieldID, salesorderitem.FieldSalesOrderID, salesorderitem.FieldLineNo, salesorderitem.FieldUnitID,
			salesorderitem.FieldRequestedProductName, salesorderitem.FieldProductNameSnapshot, salesorderitem.FieldCustomerProductNo,
			salesorderitem.FieldColorSnapshot, salesorderitem.FieldOrderedQuantity, salesorderitem.FieldLineStatus, salesorderitem.FieldPlannedDeliveryDate).
		Order(sourceDocumentItemOrder(salesorderitem.FieldDisplayOrder, salesorderitem.FieldLineNo, salesorderitem.FieldID)).
		Limit(limit + 1).All(ctx)
	if err != nil {
		return err
	}
	if len(rows) > limit {
		return biz.ErrSalesOrderExportLimit
	}
	result.Items = entSalesOrderItemsToBiz(rows)
	owners := make(map[int]int, len(rows))
	byID := make(map[int]*ent.SalesOrder, len(orders))
	for _, order := range orders {
		byID[order.ID] = order
	}
	for _, line := range rows {
		owners[line.ID] = line.SalesOrderID
	}

	var shipped []*ent.ShipmentItem
	if len(rows) > 0 {
		q := shippedSourceItems(client, owners)
		if delivery {
			q = q.Order(ent.Asc(shipmentitem.FieldID)).Limit(limit - len(rows) + 1)
		}
		shipped, err = q.All(ctx)
		if err != nil {
			return err
		}
		if delivery && len(rows)+len(shipped) > limit {
			return biz.ErrSalesOrderExportLimit
		}
		quantities, err := shipmentSourceQuantities(shipped, owners)
		if err != nil {
			return err
		}
		for _, item := range result.Items {
			setSalesOrderItemShipmentQuantities(item, quantities[item.ID])
		}
		if err := populateOrderLineCommitments(ctx, client, byID, result.Items); err != nil {
			return err
		}
	}
	if !delivery {
		return nil
	}

	// 单独读取单头，避免无明细的异常出货单被内连接悄悄丢弃。
	headers, err := client.Shipment.Query().Where(shipment.Status(biz.ShipmentStatusShipped), shipment.SalesOrderIDIn(ids...)).
		Select(shipment.FieldID, shipment.FieldSalesOrderID, shipment.FieldShipmentNo, shipment.FieldStatus, shipment.FieldShippedAt).
		Order(ent.Desc(shipment.FieldID)).Limit(limit - len(rows) + 1).All(ctx)
	if err != nil {
		return err
	}
	if len(headers)+len(rows) > limit {
		return biz.ErrSalesOrderExportLimit
	}
	groups := make(map[int][]*ent.ShipmentItem, len(headers))
	for _, line := range shipped {
		groups[line.ShipmentID] = append(groups[line.ShipmentID], line)
	}
	for _, header := range headers {
		result.Shipments = append(result.Shipments, entShipmentToBiz(header, groups[header.ID]))
		delete(groups, header.ID)
	}
	if len(groups) != 0 {
		return biz.ErrBadParam
	}
	return nil
}
