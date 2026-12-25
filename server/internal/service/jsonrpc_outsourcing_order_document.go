package service

import (
	"context"
	"strings"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
)

func (d *jsonrpcDispatcher) handleOutsourcingOrderDocument(
	ctx context.Context,
	method, id string,
	pm map[string]any,
) (string, *v1.JsonrpcResult, error) {
	switch method {
	case "save_outsourcing_order_with_items":
		orderID, valid := getOptionalJSONRPCID(pm, "id")
		if !valid {
			return id, invalidParamResult(), nil
		}
		permission := biz.PermissionOutsourcingOrderCreate
		if orderID > 0 {
			permission = biz.PermissionOutsourcingOrderUpdate
		}
		if res := d.RequireAdminPermission(ctx, permission); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), "outsourcing_orders"); res != nil {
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
		in, ok := outsourcingOrderMutationFromParams(pm)
		if !ok {
			return id, invalidParamResult(), nil
		}
		in.ExpectedVersion = expectedVersion
		items, ok := parseSourceOrderItems(pm, outsourcingOrderItemSaveRow)
		if !ok {
			return id, invalidParamResult(), nil
		}
		if subjectModules := outsourcingOrderSubjectModuleKeys(items); len(subjectModules) > 0 {
			if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), subjectModules...); res != nil {
				return id, res, nil
			}
		}
		result, err := d.outsourcingOrderUC.SaveOutsourcingOrderWithItems(ctx, orderID, in, items)
		return id, outsourcingOrderWithItemsMutationResult(ctx, d, result, err), nil
	case "get_outsourcing_order":
		if res := d.RequireAdminPermission(ctx, biz.PermissionOutsourcingOrderRead); res != nil {
			return id, res, nil
		}
		orderID, valid := getRequiredJSONRPCPositiveInt(pm, "id")
		if !valid || !jsonRPCParamsAllowed(pm, "id") {
			return id, invalidParamResult(), nil
		}
		item, err := d.outsourcingOrderUC.GetOutsourcingOrder(ctx, orderID)
		return id, outsourcingOrderMutationResult(ctx, d, item, err), nil
	case "list_outsourcing_orders":
		if res := d.RequireAdminPermission(ctx, biz.PermissionOutsourcingOrderRead); res != nil {
			return id, res, nil
		}
		dateFrom, ok := getOptionalJSONRPCDateFilter(pm, "date_from")
		if !ok {
			return id, invalidParamResult(), nil
		}
		dateTo, ok := getOptionalJSONRPCDateFilter(pm, "date_to")
		if !ok {
			return id, invalidParamResult(), nil
		}
		filter := biz.OutsourcingOrderFilter{
			ContractKind:    getString(pm, "contract_kind"),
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
		items, total, err := d.outsourcingOrderUC.ListOutsourcingOrders(ctx, filter)
		if err != nil {
			return id, d.mapOutsourcingOrderError(ctx, err), nil
		}
		statusCounts, err := requestedBusinessStatusCounts(pm, func() (map[string]int, error) {
			return d.outsourcingOrderUC.CountOutsourcingOrdersByStatus(ctx, filter)
		})
		if err != nil {
			return id, d.mapOutsourcingOrderError(ctx, err), nil
		}
		return id, &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(withBusinessStatusCounts(map[string]any{
			"outsourcing_orders": outsourcingOrdersToAny(items),
			"total":              total,
			"limit":              normalizedBusinessListLimit(pm),
			"offset":             normalizedOffset(pm),
		}, statusCounts))}, nil
	default:
		return id, unknownOutsourcingOrderResult(method), nil
	}
}

func outsourcingOrderSubjectModuleKeys(items []*biz.OutsourcingOrderItemSaveMutation) []string {
	seen := map[string]struct{}{}
	out := []string{}
	for _, item := range items {
		if item == nil {
			continue
		}
		moduleKey := ""
		switch strings.ToUpper(strings.TrimSpace(item.SubjectType)) {
		case biz.OutsourcingOrderSubjectProduct:
			moduleKey = "products"
		case biz.OutsourcingOrderSubjectMaterial:
			moduleKey = "materials"
		}
		if moduleKey == "" {
			continue
		}
		if _, ok := seen[moduleKey]; ok {
			continue
		}
		seen[moduleKey] = struct{}{}
		out = append(out, moduleKey)
	}
	return out
}
