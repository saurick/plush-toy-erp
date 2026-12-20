package service

import (
	"context"
	"encoding/json"
	"errors"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
)

func (d *jsonrpcDispatcher) exportSalesOrders(ctx context.Context, pm map[string]any) *v1.JsonrpcResult {
	if res := d.RequireAdminPermission(ctx, biz.PermissionSalesOrderRead); res != nil {
		return res
	}
	if res := d.requireCustomerConfigModulesReadable(ctx, "sales_orders"); res != nil {
		return res
	}
	if !jsonRPCParamsAllowed(pm, "id", "workbook", "keyword", "customer_id", "bom_id", "lifecycle_status", "lifecycle_scope", "date_field", "date_from", "date_to", "sort_by", "sort_direction") {
		return invalidParamResult()
	}
	query := biz.SalesOrderExportQuery{}
	if raw, present := pm["workbook"]; present {
		mode, ok := raw.(string)
		if !ok || (mode != biz.SalesWorkbookLines && mode != biz.SalesWorkbookDelivery) {
			return invalidParamResult()
		}
		if res := d.RequireAdminPermission(ctx, biz.PermissionSalesOrderItemRead); res != nil {
			return res
		}
		if mode == biz.SalesWorkbookDelivery {
			if res := d.RequireAdminPermission(ctx, biz.PermissionShipmentRead); res != nil {
				return res
			}
			if res := d.requireCustomerConfigModulesReadable(ctx, "shipments"); res != nil {
				return res
			}
		}
		query.Workbook = mode
	}
	if _, present := pm["id"]; present {
		id, valid := getRequiredJSONRPCPositiveInt(pm, "id")
		if !valid || !jsonRPCParamsAllowed(pm, "id", "workbook") {
			return invalidParamResult()
		}
		query.ID = id
		query.Filter.LifecycleScope = "all"
	} else {
		if _, present := pm["customer_id"]; present {
			if _, valid := getRequiredJSONRPCPositiveInt(pm, "customer_id"); !valid {
				return invalidParamResult()
			}
		}
		filter, valid := salesOrderListFilterFromParams(pm)
		if !valid {
			return invalidParamResult()
		}
		query.Filter = filter
	}
	includeItemCount, res := d.AdminHasPermission(ctx, biz.PermissionSalesOrderItemRead)
	if res != nil {
		return res
	}
	ctx, release, err := d.salesOrderUC.BeginSalesOrderExport(ctx)
	if err != nil {
		return d.salesOrderExportError(ctx, err)
	}
	defer release()
	snapshot, err := d.salesOrderUC.ExportSalesOrders(ctx, query)
	if err != nil {
		return d.salesOrderExportError(ctx, err)
	}
	orders := snapshot.Orders
	data := map[string]any{"total": len(orders)}
	if query.Workbook == "" {
		data["sales_orders"] = salesOrdersToAny(orders, includeItemCount)
	} else {
		data["sales_orders"] = salesWorkbookHeaders(orders)
		data["sales_order_items"] = salesWorkbookItems(snapshot.Items, query.Workbook == biz.SalesWorkbookDelivery)
		if query.Workbook == biz.SalesWorkbookDelivery {
			data["shipments"] = salesWorkbookShipments(snapshot.Shipments)
		}
	}
	payload, err := json.Marshal(data)
	if err != nil {
		return d.mapSalesOrderError(ctx, err)
	}
	if len(payload) > biz.SalesOrderExportMaxBytes {
		return d.salesOrderExportError(ctx, biz.ErrSalesOrderExportLimit)
	}
	result := &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(data)}
	if err := ctx.Err(); err != nil {
		return d.salesOrderExportError(ctx, err)
	}
	if res := d.auditSensitiveRead(ctx, biz.AuditSalesExport, query.ID, len(orders)); res != nil {
		return res
	}
	return result
}

func (d *jsonrpcDispatcher) salesOrderExportError(ctx context.Context, err error) *v1.JsonrpcResult {
	definition := errcode.Definition{}
	switch {
	case errors.Is(err, biz.ErrSalesOrderExportLimit):
		definition = errcode.SalesOrderExportLimit
	case errors.Is(err, biz.ErrSalesOrderExportBusy):
		definition = errcode.SalesOrderExportBusy
	case errors.Is(err, biz.ErrSalesOrderExportTimeout), errors.Is(err, context.DeadlineExceeded):
		definition = errcode.SalesOrderExportTimeout
	default:
		return d.mapSalesOrderError(ctx, err)
	}
	return &v1.JsonrpcResult{Code: definition.Code, Message: definition.Message}
}

func salesOrderListFilterFromParams(pm map[string]any) (biz.SalesOrderFilter, bool) {
	ids, valid := optionalReferenceIDs(pm, "ids")
	if !valid {
		return biz.SalesOrderFilter{}, false
	}
	sampleBOMID := 0
	if _, exists := pm["bom_id"]; exists {
		var valid bool
		sampleBOMID, valid = getRequiredJSONRPCPositiveInt(pm, "bom_id")
		if !valid {
			return biz.SalesOrderFilter{}, false
		}
	}
	dateFrom, ok := getOptionalJSONRPCDateFilter(pm, "date_from")
	if !ok {
		return biz.SalesOrderFilter{}, false
	}
	dateTo, ok := getOptionalJSONRPCDateFilter(pm, "date_to")
	if !ok {
		return biz.SalesOrderFilter{}, false
	}
	return biz.SalesOrderFilter{
		IDs:     ids,
		Keyword: getString(pm, "keyword"), CustomerID: getInt(pm, "customer_id", 0), BOMID: sampleBOMID,
		LifecycleStatus: getString(pm, "lifecycle_status"), LifecycleScope: getString(pm, "lifecycle_scope"),
		DateField: getString(pm, "date_field"), DateFrom: dateFrom, DateTo: dateTo,
		SortBy: getString(pm, "sort_by"), SortDirection: getString(pm, "sort_direction"),
		Limit: getInt(pm, "limit", 50), Offset: getInt(pm, "offset", 0),
	}, true
}

// 对账文件只需要关联键、数量和交期，避免序列化联系人、单价、附件与导入原文。
func salesWorkbookHeaders(orders []*biz.SalesOrder) []any {
	rows := make([]any, 0, len(orders))
	for _, order := range orders {
		rows = append(rows, map[string]any{
			"id": order.ID, "version": order.Version, "order_no": order.OrderNo, "lifecycle_status": order.LifecycleStatus,
			"customer_snapshot": map[string]any{"name": order.CustomerSnapshot["name"]}, "customer_order_no": optionalStringValue(order.CustomerOrderNo), "item_count": optionalIntValue(order.ItemCount),
		})
	}
	return rows
}

func salesWorkbookItems(items []*biz.SalesOrderItem, delivery bool) []any {
	rows := make([]any, 0, len(items))
	for _, item := range items {
		row := map[string]any{
			"id": item.ID, "sales_order_id": item.SalesOrderID, "line_no": item.LineNo, "unit_id": item.UnitID,
			"requested_product_name": optionalStringValue(item.RequestedProductName), "product_name_snapshot": optionalStringValue(item.ProductNameSnapshot),
			"customer_product_no": optionalStringValue(item.CustomerProductNo), "color_snapshot": optionalStringValue(item.ColorSnapshot),
			"current_delivery_date": item.CurrentDeliveryDate, "delivery_date_requires_review": item.DeliveryDateRequiresReview,
			"ordered_quantity": item.OrderedQuantity.String(),
		}
		if delivery {
			row["shipped_quantity"] = optionalDecimalString(item.ShippedQuantity)
			row["unshipped_quantity"] = optionalDecimalString(item.UnshippedQuantity)
		}
		rows = append(rows, row)
	}
	return rows
}

func salesWorkbookShipments(shipments []*biz.Shipment) []any {
	rows := make([]any, 0, len(shipments))
	for _, batch := range shipments {
		items := make([]any, 0, len(batch.Items))
		for _, item := range batch.Items {
			items = append(items, map[string]any{"id": item.ID, "shipment_id": item.ShipmentID, "sales_order_item_id": optionalIntValue(item.SalesOrderItemID), "unit_id": item.UnitID, "quantity": item.Quantity.String()})
		}
		rows = append(rows, map[string]any{"id": batch.ID, "shipment_no": batch.ShipmentNo, "sales_order_id": optionalIntValue(batch.SalesOrderID), "status": batch.Status, "shipped_at": optionalTimeUnix(batch.ShippedAt), "items": items})
	}
	return rows
}
