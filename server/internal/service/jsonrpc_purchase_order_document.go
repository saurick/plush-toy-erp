package service

import (
	"context"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
)

func (d *jsonrpcDispatcher) handlePurchaseOrderDocument(
	ctx context.Context,
	method, id string,
	pm map[string]any,
) (string, *v1.JsonrpcResult, error) {
	switch method {
	case "save_purchase_order_with_items":
		orderID, valid := getOptionalJSONRPCID(pm, "id")
		if !valid {
			return id, invalidParamResult(), nil
		}
		orderPermission := biz.PermissionPurchaseOrderCreate
		if orderID > 0 {
			orderPermission = biz.PermissionPurchaseOrderUpdate
		}
		if res := d.RequireAdminPermission(ctx, orderPermission); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), "purchase_orders"); res != nil {
			return id, res, nil
		}
		expectedVersion := 0
		if orderID > 0 {
			var ok bool
			expectedVersion, ok = getRequiredJSONRPCPositiveInt(pm, "expected_version")
			if !ok {
				return id, invalidParamResult(), nil
			}
		}
		in, ok := purchaseOrderMutationFromParams(pm)
		if !ok {
			return id, invalidParamResult(), nil
		}
		in.ExpectedVersion = expectedVersion
		items, ok := parseSourceOrderItems(pm, purchaseOrderItemSaveRow)
		if !ok {
			return id, invalidParamResult(), nil
		}
		result, err := d.purchaseOrderUC.SavePurchaseOrderWithItems(ctx, orderID, in, items)
		return id, purchaseOrderWithItemsMutationResult(ctx, d, result, err), nil
	case "get_purchase_order":
		if res := d.RequireAdminPermission(ctx, biz.PermissionPurchaseOrderRead); res != nil {
			return id, res, nil
		}
		orderID, valid := getRequiredJSONRPCPositiveInt(pm, "id")
		if !valid || !jsonRPCParamsAllowed(pm, "id") {
			return id, invalidParamResult(), nil
		}
		item, err := d.purchaseOrderUC.GetPurchaseOrder(ctx, orderID)
		return id, purchaseOrderMutationResult(ctx, d, item, err), nil
	case "get_purchase_order_receipt_progress":
		if res := d.requireSourceActionReadPermissions(ctx, "purchase_order", method); res != nil {
			return id, res, nil
		}
		if res := d.requirePurchaseOrderReceiptProgressRead(ctx); res != nil {
			return id, res, nil
		}
		purchaseOrderID, ok := getRequiredJSONRPCPositiveInt(pm, "id")
		if !ok {
			return id, invalidParamResult(), nil
		}
		progress, err := d.purchaseOrderUC.GetPurchaseOrderReceiptProgress(ctx, purchaseOrderID)
		return id, purchaseOrderReceiptProgressResult(ctx, d, progress, err), nil
	case "list_purchase_orders":
		if res := d.RequireAdminPermission(ctx, biz.PermissionPurchaseOrderRead); res != nil {
			return id, res, nil
		}
		orderID, ok := getOptionalJSONRPCID(pm, "id")
		if !ok {
			return id, invalidParamResult(), nil
		}
		includeProgress, ok := getOptionalJSONRPCBool(pm, "include_receipt_progress")
		if !ok {
			return id, invalidParamResult(), nil
		}
		dateFrom, ok := getOptionalJSONRPCDateFilter(pm, "date_from")
		if !ok {
			return id, invalidParamResult(), nil
		}
		dateTo, ok := getOptionalJSONRPCDateFilter(pm, "date_to")
		if !ok {
			return id, invalidParamResult(), nil
		}
		filter := biz.PurchaseOrderFilter{
			Purpose:         getString(pm, "purchase_purpose"),
			ID:              orderID,
			Keyword:         getString(pm, "keyword"),
			SupplierID:      getInt(pm, "supplier_id", 0),
			LifecycleStatus: getString(pm, "lifecycle_status"),
			LifecycleScope:  getString(pm, "lifecycle_scope"),
			DateField:       getString(pm, "date_field"),
			DateFrom:        dateFrom,
			DateTo:          dateTo,
			SortBy:          getString(pm, "sort_by"),
			SortDirection:   getString(pm, "sort_direction"),
			Limit:           getInt(pm, "limit", 50),
			Offset:          getInt(pm, "offset", 0),
		}
		d.configurePurchaseOrderReceiptSummary(ctx, includeProgress, &filter)
		items, total, err := d.purchaseOrderUC.ListPurchaseOrders(ctx, filter)
		if err != nil {
			return id, d.mapPurchaseOrderError(ctx, err), nil
		}
		statusCounts, err := requestedBusinessStatusCounts(pm, func() (map[string]int, error) {
			return d.purchaseOrderUC.CountPurchaseOrdersByStatus(ctx, filter)
		})
		if err != nil {
			return id, d.mapPurchaseOrderError(ctx, err), nil
		}
		return id, &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(withBusinessStatusCounts(map[string]any{
			"purchase_orders": purchaseOrdersToAny(items),
			"total":           total,
			"limit":           normalizedBusinessListLimit(pm),
			"offset":          normalizedOffset(pm),
		}, statusCounts))}, nil
	default:
		return id, unknownPurchaseOrderResult(method), nil
	}
}

func (d *jsonrpcDispatcher) requirePurchaseOrderReceiptProgressRead(ctx context.Context) *v1.JsonrpcResult {
	if res := d.RequireAdminAnyPermission(ctx, biz.PermissionPurchaseReceiptRead, biz.PermissionWarehouseInboundRead); res != nil {
		return res
	}
	return d.requireCustomerConfigModulesReadable(ctx, "purchase_orders", "purchase_receipts")
}

func (d *jsonrpcDispatcher) configurePurchaseOrderReceiptSummary(ctx context.Context, requested *bool, filter *biz.PurchaseOrderFilter) {
	if requested == nil || !*requested || d.requirePurchaseOrderReceiptProgressRead(ctx) != nil {
		return
	}
	filter.IncludeReceiptProgress = true
	if d.RequireAdminPermission(ctx, biz.PermissionQualityInspectionRead) != nil ||
		d.requireCustomerConfigModulesReadable(ctx, "quality_inspections") != nil {
		return
	}
	if scope, res := d.currentWarehouseDataScope(ctx); res == nil {
		filter.ReceiptInspectionScope = &scope
	}
}
