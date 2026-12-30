package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
)

func (d *jsonrpcDispatcher) handleFinanceMonthReview(ctx context.Context, method, id string, pm map[string]any, actorID int) (string, *v1.JsonrpcResult, error) {
	for _, key := range []string{biz.PermissionFinanceReportRead, biz.PermissionFieldFinanceSettlementRead, biz.PermissionFinancePaymentRead} {
		if res := d.RequireAdminPermission(ctx, key); res != nil {
			return id, res, nil
		}
	}
	item, ok := pm["item"].(string)
	if !ok || !biz.MonthItemValid(item) {
		return id, invalidParamResult(), nil
	}
	if item == biz.MonthSettlement || item == biz.MonthHandoff {
		for _, key := range []string{biz.PermissionFinanceInvoiceRead, biz.PermissionFinanceReceivableRead, biz.PermissionFinancePayableRead, biz.PermissionFinanceReconciliationRead} {
			if res := d.RequireAdminPermission(ctx, key); res != nil {
				return id, res, nil
			}
		}
	}
	if item == biz.MonthCost || item == biz.MonthHandoff {
		if res := d.requireCostRead(ctx); res != nil {
			return id, res, nil
		}
	}
	if item == biz.MonthSupply || item == biz.MonthHandoff {
		for _, key := range []string{biz.PermissionFinanceInvoiceRead, biz.PermissionFinanceReconciliationRead, biz.PermissionFinanceReceivableRead, biz.PermissionFinancePayableRead, biz.PermissionFieldSalesCommercialRead, biz.PermissionFieldProcurementCommercialRead, biz.PermissionPurchaseOrderRead, biz.PermissionPurchaseReceiptRead, biz.PermissionQualityInspectionRead, biz.PermissionPurchaseReturnRead, biz.PermissionPurchaseReceiptAdjustmentRead, biz.PermissionShipmentRead, biz.PermissionOutsourcingFactRead, biz.PermissionOutsourcingOrderRead} {
			if res := d.RequireAdminPermission(ctx, key); res != nil {
				return id, res, nil
			}
		}
		if res := d.requireCustomerConfigModulesReadable(ctx, "shipments", "purchase_orders", "purchase_receipts", "outsourcing_orders"); res != nil {
			return id, res, nil
		}
		scope, res := d.currentWarehouseDataScope(ctx)
		if res != nil {
			return id, res, nil
		}
		if !scope.IsAll() {
			return id, &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: "来源核对需要全部仓库范围"}, nil
		}
	}
	period, _ := pm["period"].(string)
	q := biz.MonthReviewQuery{Period: period, Item: item, Actor: actorID}
	permission := biz.PermissionFinanceReconciliationConfirm
	if item == biz.MonthCost {
		permission = biz.PermissionFinanceCostConfirm
	}
	canWrite := d.RequireAdminPermission(ctx, permission)
	if canWrite == nil && item == biz.MonthSupply {
		canWrite = d.RequireAdminPermission(ctx, biz.PermissionFinanceInvoiceConfirm)
	}
	if canWrite != nil {
		q.Actor = 0
	}
	switch method {
	case "get_finance_month_review":
		if !jsonRPCParamsAllowed(pm, "period", "item") {
			return id, invalidParamResult(), nil
		}
		if res := d.requireCustomerConfigModulesReadable(ctx, "finance", "finance_payments"); res != nil {
			return id, res, nil
		}
	case "save_finance_month_review":
		if canWrite != nil {
			return id, canWrite, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, "", "finance", "finance_payments"); res != nil {
			return id, res, nil
		}
		if !jsonRPCParamsAllowed(pm, "period", "item", "expected_revision", "basis", "action", "input", "note", "idempotency_key") {
			return id, invalidParamResult(), nil
		}
		revision, ok := getOptionalJSONRPCNonNegativeInt(pm, "expected_revision")
		if !ok || revision == nil {
			return id, invalidParamResult(), nil
		}
		action, _ := pm["action"].(string)
		var input biz.MonthInput
		if obj, ok := pm["input"].(map[string]any); ok {
			raw, err := json.Marshal(obj)
			if err != nil {
				return id, invalidParamResult(), nil
			}
			dec := json.NewDecoder(bytes.NewReader(raw))
			dec.DisallowUnknownFields()
			if err = dec.Decode(&input); err != nil {
				return id, invalidParamResult(), nil
			}
		} else {
			return id, invalidParamResult(), nil
		}
		basis, _ := pm["basis"].(string)
		note, _ := pm["note"].(string)
		key, _ := pm["idempotency_key"].(string)
		q.Save = &biz.MonthReviewCommand{Actor: actorID, Revision: *revision, Action: action, Input: input, Basis: basis, Note: note, Key: key}
	default:
		return id, unknownOperationalFactResult(method), nil
	}
	out, err := d.financeFactUC.MonthReview(ctx, q)
	var issues *biz.MonthReviewIssues
	if errors.As(err, &issues) {
		return id, &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: issues.Error()}, nil
	}
	if errors.Is(err, biz.ErrForbidden) {
		return id, &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: "请交由其他有权限的人员复核"}, nil
	}
	if err != nil {
		return id, d.mapOperationalFactError(ctx, err), nil
	}
	if q.Save == nil {
		if res := d.auditSensitiveRead(ctx, biz.AuditFinanceMonthReview, 0, len(out.History)); res != nil {
			return id, res, nil
		}
	}
	result, err := financeReportingResult(map[string]any{"review": out})
	return id, result, err
}
