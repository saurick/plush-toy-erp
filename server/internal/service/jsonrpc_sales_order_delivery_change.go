package service

import (
	"context"
	"errors"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
)

func (d *jsonrpcDispatcher) handleSalesOrderDeliveryChange(
	ctx context.Context, method, id string, pm map[string]any, actorID int,
) (string, *v1.JsonrpcResult, error) {
	if res := d.RequireAdminPermission(ctx, biz.PermissionSalesOrderRead); res != nil {
		return id, res, nil
	}
	if res := d.RequireAdminPermission(ctx, biz.PermissionSalesOrderItemRead); res != nil {
		return id, res, nil
	}
	if res := d.requireCustomerConfigModulesReadable(ctx, "sales_orders"); res != nil {
		return id, res, nil
	}
	orderID, orderOK := getRequiredJSONRPCPositiveInt(pm, "sales_order_id")
	lineID, lineOK := getRequiredJSONRPCPositiveInt(pm, "sales_order_item_id")
	if !orderOK || !lineOK {
		return id, invalidParamResult(), nil
	}
	switch method {
	case "list_delivery_changes":
		if !jsonRPCParamsAllowed(pm, "sales_order_id", "sales_order_item_id", "limit", "offset") {
			return id, invalidParamResult(), nil
		}
		limit, limitOK := getOptionalWorkflowTaskBoardInteger(pm, "limit", 10, 1)
		offset, offsetOK := getOptionalWorkflowTaskBoardInteger(pm, "offset", 0, 0)
		if !limitOK || !offsetOK {
			return id, invalidParamResult(), nil
		}
		changes, line, total, err := d.salesOrderUC.ListSalesOrderDeliveryChanges(ctx, orderID, lineID, limit, offset)
		if err != nil {
			return id, d.mapSalesDeliveryChangeError(ctx, err), nil
		}
		return id, okData(map[string]any{
			"changes": salesOrderDeliveryChangesToAny(changes),
			"line":    salesOrderDeliveryChangeLineToMap(line),
			"total":   total, "limit": limit, "offset": offset,
		}), nil
	case "request_delivery_change":
		if res := d.RequireAdminPermission(ctx, biz.PermissionSalesOrderUpdate); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, "", "sales_orders"); res != nil {
			return id, res, nil
		}
		if !jsonRPCParamsAllowed(pm, "sales_order_id", "sales_order_item_id", "expected_remaining_quantity",
			"expected_current_date", "new_delivery_date", "reason", "customer_evidence", "request_key") {
			return id, invalidParamResult(), nil
		}
		expected, expectedOK := getRequiredJSONRPCNumeric20Scale6(pm, "expected_remaining_quantity")
		currentDate, currentOK := pm["expected_current_date"].(string)
		newDate, dateOK := pm["new_delivery_date"].(string)
		reason, reasonOK := pm["reason"].(string)
		evidence, evidenceOK := pm["customer_evidence"].(string)
		key, keyOK := pm["request_key"].(string)
		if !expectedOK || !currentOK || !dateOK || !reasonOK || !evidenceOK || !keyOK {
			return id, invalidParamResult(), nil
		}
		result, err := d.salesOrderUC.RequestSalesOrderDeliveryChange(ctx, biz.SalesDeliveryChangeRequest{
			OrderID: orderID, LineID: lineID, ActorID: actorID, ExpectedQuantity: expected,
			ExpectedCurrentDate: currentDate, NewDate: newDate, Reason: reason, CustomerEvidence: evidence, RequestKey: key,
		})
		return id, d.salesOrderDeliveryChangeMutationResult(ctx, result, err), nil
	case "confirm_delivery_change":
		if res := d.RequireAdminPermission(ctx, biz.PermissionSalesDeliveryChangeConfirm); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, "", "sales_orders"); res != nil {
			return id, res, nil
		}
		if !jsonRPCParamsAllowed(pm, "sales_order_id", "sales_order_item_id", "change_id", "expected_remaining_quantity", "expected_outcome") {
			return id, invalidParamResult(), nil
		}
		changeID, idOK := getRequiredJSONRPCPositiveInt(pm, "change_id")
		expected, expectedOK := getRequiredJSONRPCNumeric20Scale6(pm, "expected_remaining_quantity")
		outcome, outcomeOK := pm["expected_outcome"].(string)
		if !idOK || !expectedOK || !outcomeOK {
			return id, invalidParamResult(), nil
		}
		result, err := d.salesOrderUC.ReviewSalesOrderDeliveryChange(ctx, biz.SalesDeliveryChangeReview{
			OrderID: orderID, LineID: lineID, ChangeID: changeID, ActorID: actorID,
			ExpectedQuantity: expected, ExpectedOutcome: outcome,
		})
		return id, d.salesOrderDeliveryChangeMutationResult(ctx, result, err), nil
	default:
		return id, unknownSalesOrderResult(method), nil
	}
}

func (d *jsonrpcDispatcher) salesOrderDeliveryChangeMutationResult(ctx context.Context, result *biz.SalesDeliveryChangeResult, err error) *v1.JsonrpcResult {
	if err != nil {
		return d.mapSalesDeliveryChangeError(ctx, err)
	}
	return okData(map[string]any{
		"change": salesOrderDeliveryChangeToMap(result.Change),
		"line":   salesOrderDeliveryChangeLineToMap(result.Line),
	})
}

func (d *jsonrpcDispatcher) mapSalesDeliveryChangeError(ctx context.Context, err error) *v1.JsonrpcResult {
	switch {
	case errors.Is(err, biz.ErrSalesDeliveryChangeNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "改期申请不存在，请重新读取"}
	case errors.Is(err, biz.ErrSalesDeliveryChangeStale), errors.Is(err, biz.ErrSalesDeliveryChangePending):
		return &v1.JsonrpcResult{Code: errcode.ResourceVersionConflict.Code, Message: "交期、待交数量或申请状态已变化，请刷新后核对"}
	case errors.Is(err, biz.ErrSalesDeliveryChangeUnavailable):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "明细状态或实际出货暂不符合改期条件，请刷新后核对"}
	case errors.Is(err, biz.ErrSalesDeliveryChangeSameDate):
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "请选择与当前承诺不同的交期"}
	case errors.Is(err, biz.ErrSalesDeliveryChangeBeforeOrder):
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "新交期不能早于下单日"}
	case errors.Is(err, biz.ErrSalesDeliveryChangeSelfReview):
		return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: "请由其他具备确认权限的经办人办理"}
	default:
		return d.mapSalesOrderError(ctx, err)
	}
}

func salesOrderDeliveryChangeLineToMap(line *biz.SalesOrderItem) map[string]any {
	return map[string]any{
		"id":                            line.ID,
		"sales_order_id":                line.SalesOrderID,
		"original_delivery_date":        line.OriginalDeliveryDate,
		"current_delivery_date":         line.CurrentDeliveryDate,
		"shipped_quantity":              optionalDecimalString(line.ShippedQuantity),
		"unshipped_quantity":            optionalDecimalString(line.UnshippedQuantity),
		"latest_delivery_change_id":     optionalIntValue(line.LatestDeliveryChangeID),
		"pending_delivery_change_id":    optionalIntValue(line.PendingDeliveryChangeID),
		"delivery_date_requires_review": line.DeliveryDateRequiresReview,
		"delivery_change_can_request":   line.DeliveryChangeCanRequest,
		"delivery_change_outcome":       line.DeliveryChangeOutcome,
	}
}

func salesOrderDeliveryChangeToMap(change *biz.SalesOrderDeliveryChange) map[string]any {
	return map[string]any{
		"id":                           change.ID,
		"sales_order_item_id":          change.LineID,
		"status":                       change.Status,
		"previous_delivery_date":       biz.SalesDeliveryDate(change.PreviousDate),
		"new_delivery_date":            biz.SalesDeliveryDate(&change.NewDate),
		"requested_remaining_quantity": change.RequestedQuantity.String(),
		"reviewed_remaining_quantity":  optionalDecimalString(change.ReviewedQuantity),
		"reason":                       change.Reason,
		"customer_evidence":            change.CustomerEvidence,
		"requested_by":                 change.RequestedBy,
		"requested_by_name":            change.RequestedByName,
		"requested_at":                 change.RequestedAt.Unix(),
		"reviewed_by":                  optionalIntValue(change.ReviewedBy),
		"reviewed_by_name":             change.ReviewedByName,
		"reviewed_at":                  optionalTimeUnix(change.ReviewedAt),
	}
}

func salesOrderDeliveryChangesToAny(changes []*biz.SalesOrderDeliveryChange) []any {
	out := make([]any, 0, len(changes))
	for _, change := range changes {
		out = append(out, salesOrderDeliveryChangeToMap(change))
	}
	return out
}
