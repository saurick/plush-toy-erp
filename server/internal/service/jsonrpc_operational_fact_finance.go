package service

import (
	"context"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
	pkglogger "server/pkg/logger"
)

func (d *jsonrpcDispatcher) handleOperationalFactFinance(
	ctx context.Context,
	method, id string,
	pm map[string]any,
	actorID int,
) (string, *v1.JsonrpcResult, error) {
	switch method {
	case "get_finance_month_review", "save_finance_month_review":
		return d.handleFinanceMonthReview(ctx, method, id, pm, actorID)
	case "get_finance_statement", "list_finance_source_adjustments", "create_finance_source_adjustment", "list_finance_payment_allocation_candidates", "allocate_finance_payment", "reverse_finance_allocation", "create_finance_payment", "cancel_finance_payment", "reverse_finance_payment", "get_finance_payment", "list_finance_payments", "get_finance_credit_note", "list_finance_credit_notes", "create_finance_credit_note", "reverse_finance_credit_note":
		return d.handleFinancePayment(ctx, method, id, pm, actorID)
	}
	switch method {
	case "create_receivable_from_shipment":
		if res := d.RequireAdminPermission(ctx, biz.PermissionFinanceReceivableConfirm); res != nil {
			return id, res, nil
		}
		if res := d.requireSourceActionReadPermissions(ctx, "operational_fact", method); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), "finance"); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesReadable(ctx, "shipments"); res != nil {
			return id, res, nil
		}
		in, ok := financeReceivableFromShipmentCreateFromParams(pm)
		if !ok {
			return id, invalidParamResult(), nil
		}
		item, err := d.financeFactUC.CreateReceivableFromShipment(ctx, in)
		return id, operationalFactFinanceFactResult(ctx, d, item, err), nil
	case "create_invoice_from_shipment":
		if res := d.RequireAdminPermission(ctx, biz.PermissionFinanceInvoiceConfirm); res != nil {
			return id, res, nil
		}
		if res := d.requireSourceActionReadPermissions(ctx, "operational_fact", method); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), "finance"); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesReadable(ctx, "shipments"); res != nil {
			return id, res, nil
		}
		in, ok := financeInvoiceFromShipmentCreateFromParams(pm)
		if !ok {
			return id, invalidParamResult(), nil
		}
		item, err := d.financeFactUC.CreateInvoiceFromShipment(ctx, in)
		return id, operationalFactFinanceFactResult(ctx, d, item, err), nil
	case "create_payable_from_purchase_receipt":
		if res := d.RequireAdminPermission(ctx, biz.PermissionFinancePayableConfirm); res != nil {
			return id, res, nil
		}
		if res := d.requireSourceActionReadPermissions(ctx, "operational_fact", method); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), "finance"); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesReadable(ctx, "purchase_receipts"); res != nil {
			return id, res, nil
		}
		in, ok := financeFactFromPurchaseReceiptCreateFromParams(pm)
		if !ok {
			return id, invalidParamResult(), nil
		}
		item, err := d.financeFactUC.CreatePayableFromPurchaseReceipt(ctx, in)
		return id, operationalFactFinanceFactResult(ctx, d, item, err), nil
	case "create_payable_from_outsourcing_return":
		if res := d.RequireAdminPermission(ctx, biz.PermissionFinancePayableConfirm); res != nil {
			return id, res, nil
		}
		if res := d.requireSourceActionReadPermissions(ctx, "operational_fact", method); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), "finance"); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesReadable(ctx, "outsourcing_orders", "quality_inspections"); res != nil {
			return id, res, nil
		}
		in, ok := financeFactFromOutsourcingReturnCreateFromParams(pm)
		if !ok {
			return id, invalidParamResult(), nil
		}
		item, err := d.financeFactUC.CreatePayableFromOutsourcingReturn(ctx, in)
		return id, operationalFactFinanceFactResult(ctx, d, item, err), nil
	case "create_payable_from_outsourcing_order":
		if res := d.RequireAdminPermission(ctx, biz.PermissionFinancePayableConfirm); res != nil {
			return id, res, nil
		}
		if res := d.requireSourceActionReadPermissions(ctx, "operational_fact", method); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), "finance"); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesReadable(ctx, "outsourcing_orders", "production_orders"); res != nil {
			return id, res, nil
		}
		in, ok := financeFactFromOutsourcingOrderCreateFromParams(pm)
		if !ok {
			return id, invalidParamResult(), nil
		}
		item, err := d.financeFactUC.CreatePayableFromOutsourcingOrder(ctx, in)
		return id, operationalFactFinanceFactResult(ctx, d, item, err), nil
	case "create_reconciliation_from_finance_fact":
		if res := d.RequireAdminPermission(ctx, biz.PermissionFinanceReconciliationConfirm); res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), "finance"); res != nil {
			return id, res, nil
		}
		in, ok := financeReconciliationFromFactCreateFromParams(pm)
		if !ok {
			return id, invalidParamResult(), nil
		}
		if res := d.requireAnySourceActionReadPermission(ctx, "operational_fact", method); res != nil {
			return id, res, nil
		}
		source, err := d.financeFactUC.GetFinanceFact(ctx, in.FinanceFactID)
		if err != nil {
			return id, d.mapOperationalFactError(ctx, err), nil
		}
		if source == nil {
			return id, d.mapOperationalFactError(ctx, biz.ErrFinanceFactNotFound), nil
		}
		condition, ok := biz.FinanceSourceReadCondition(source.FactType)
		if !ok {
			return id, invalidParamResult(), nil
		}
		if res := d.requireSourceActionReadPermissions(ctx, "operational_fact", method, condition); res != nil {
			return id, res, nil
		}
		item, err := d.financeFactUC.CreateReconciliationFromFinanceFact(ctx, in)
		return id, operationalFactFinanceFactResult(ctx, d, item, err), nil
	case "post_finance_fact":
		if !jsonRPCParamsAllowed(pm, "customer_key", "id", "expected_version") {
			return id, invalidParamResult(), nil
		}
		mutation, ok := operationalFactStatusMutationFromParams(pm, actorID, false)
		if !ok {
			return id, invalidParamResult(), nil
		}
		scope, res := d.financeFactConfirmAccessScope(ctx)
		if res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), "finance"); res != nil {
			return id, res, nil
		}
		factID := mutation.ID
		if res := d.requireFinanceFactAccess(ctx, factID, scope); res != nil {
			return id, res, nil
		}
		pkglogger.SetRequestObject(ctx, "finance_fact", mutation.ID)
		item, err := d.financeFactUC.PostFinanceFact(ctx, mutation)
		return id, operationalFactFinanceFactResult(ctx, d, item, err), nil
	case "settle_finance_fact":
		if !jsonRPCParamsAllowed(pm, "customer_key", "id", "expected_version") {
			return id, invalidParamResult(), nil
		}
		mutation, ok := operationalFactStatusMutationFromParams(pm, actorID, false)
		if !ok {
			return id, invalidParamResult(), nil
		}
		scope, res := d.financeFactConfirmAccessScope(ctx)
		if res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), "finance"); res != nil {
			return id, res, nil
		}
		factID := mutation.ID
		if res := d.requireFinanceFactAccess(ctx, factID, scope); res != nil {
			return id, res, nil
		}
		pkglogger.SetRequestObject(ctx, "finance_fact", mutation.ID)
		item, err := d.financeFactUC.SettleFinanceFact(ctx, mutation)
		return id, operationalFactFinanceFactResult(ctx, d, item, err), nil
	case "cancel_finance_fact":
		if !jsonRPCParamsAllowed(pm, "customer_key", "id", "expected_version", "reason") {
			return id, invalidParamResult(), nil
		}
		scope, res := d.financeFactConfirmAccessScope(ctx)
		if res != nil {
			return id, res, nil
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), "finance"); res != nil {
			return id, res, nil
		}
		mutation, ok := operationalFactStatusMutationFromParams(pm, actorID, true)
		if !ok {
			return id, invalidParamResult(), nil
		}
		factID := mutation.ID
		if res := d.requireFinanceFactAccess(ctx, factID, scope); res != nil {
			return id, res, nil
		}
		pkglogger.SetRequestObject(ctx, "finance_fact", mutation.ID)
		item, err := d.financeFactUC.CancelPostedFinanceFact(ctx, mutation)
		return id, operationalFactFinanceFactResult(ctx, d, item, err), nil
	case "get_finance_fact":
		scope, res := d.financeFactReadAccessScope(ctx)
		if res != nil {
			return id, res, nil
		}
		factID, valid := getRequiredJSONRPCPositiveInt(pm, "id")
		if !valid || !jsonRPCParamsAllowed(pm, "customer_key", "id") {
			return id, invalidParamResult(), nil
		}
		item, err := d.financeFactUC.GetFinanceFact(ctx, factID)
		if err != nil {
			return id, d.mapOperationalFactError(ctx, err), nil
		}
		if item == nil || !scope.AllowsType(item.FactType) {
			return id, financeFactPermissionDeniedResult(), nil
		}
		return id, okData(map[string]any{"finance_fact": financeFactToAny(item)}), nil
	case "list_finance_facts":
		scope, res := d.financeFactReadAccessScope(ctx)
		if res != nil {
			return id, res, nil
		}
		filter, ok := operationalFactFilterFromParams(pm)
		if _, exists := pm["id"]; exists && ok {
			value, valid := getOptionalJSONRPCPositiveInt(pm, "id")
			if !valid || value == nil {
				return id, invalidParamResult(), nil
			}
			filter.ID = *value
		}
		if ok {
			filter.DueFilter, ok = productionOrderOptionalExactString(pm, "due_filter")
		}
		if ok {
			filter.Currency, ok = productionOrderOptionalExactString(pm, "currency")
		}
		if ok {
			filter.CreditEligible, ok = productionOrderOptionalBool(pm, "credit_eligible", false)
		}
		var counts biz.FinanceDueCounts
		if filter.DueFilter != "" {
			filter.DueCounts = &counts
		}

		if !ok {
			return id, invalidParamResult(), nil
		}
		if filter.FactType != "" && !scope.AllowsType(filter.FactType) {
			return id, financeFactPermissionDeniedResult(), nil
		}
		items, total, err := d.financeFactUC.ListFinanceFactsForAccess(ctx, filter, scope)
		if err != nil {
			return id, d.mapOperationalFactError(ctx, err), nil
		}
		statusCounts, err := requestedBusinessStatusCounts(pm, func() (map[string]int, error) {
			return d.financeFactUC.CountFinanceFactsByStatusForAccess(ctx, filter, scope)
		})
		if err != nil {
			return id, d.mapOperationalFactError(ctx, err), nil
		}

		return id, okData(withBusinessStatusCounts(map[string]any{"finance_facts": financeFactsToAny(items), "due_counts": map[string]any{"total": counts.Total, "overdue": counts.Overdue, "dueSoon": counts.DueSoon, "unscheduled": counts.Unscheduled, "unknown": counts.Unknown, "settled": counts.Settled}, "total": total, "limit": normalizedBusinessListLimit(pm), "offset": normalizedOffset(pm)}, statusCounts)), nil
	default:
		return id, unknownOperationalFactResult(method), nil
	}
}

func (d *jsonrpcDispatcher) financeFactConfirmAccessScope(ctx context.Context) (biz.FinanceFactAccessScope, *v1.JsonrpcResult) {
	permissions, res := d.CurrentEffectiveAdminPermissions(ctx)
	if res != nil {
		return biz.FinanceFactAccessScope{}, res
	}
	scope := biz.FinanceFactConfirmAccessScope(permissions)
	if scope.Empty() {
		return biz.FinanceFactAccessScope{}, financeFactPermissionDeniedResult()
	}
	return scope, nil
}

func (d *jsonrpcDispatcher) financeFactReadAccessScope(ctx context.Context) (biz.FinanceFactAccessScope, *v1.JsonrpcResult) {
	permissions, res := d.CurrentEffectiveAdminPermissions(ctx)
	if res != nil {
		return biz.FinanceFactAccessScope{}, res
	}
	scope := biz.FinanceFactReadAccessScope(permissions)
	if scope.Empty() {
		return biz.FinanceFactAccessScope{}, financeFactPermissionDeniedResult()
	}
	return scope, nil
}

func (d *jsonrpcDispatcher) requireFinanceFactAccess(ctx context.Context, factID int, scope biz.FinanceFactAccessScope) *v1.JsonrpcResult {
	item, err := d.financeFactUC.GetFinanceFact(ctx, factID)
	if err != nil {
		return d.mapOperationalFactError(ctx, err)
	}
	if item == nil || !scope.AllowsType(item.FactType) {
		return financeFactPermissionDeniedResult()
	}
	return nil
}

func financeFactPermissionDeniedResult() *v1.JsonrpcResult {
	return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: errcode.PermissionDenied.Message}
}

func financeReceivableFromShipmentCreateFromParams(pm map[string]any) (*biz.FinanceFactFromShipmentCreate, bool) {
	if !jsonRPCParamsAllowed(pm, "customer_key", "fact_no", "shipment_id", "idempotency_key", "note") {
		return nil, false
	}
	shipmentID, ok := getRequiredJSONRPCPositiveInt(pm, "shipment_id")
	if !ok {
		return nil, false
	}
	return &biz.FinanceFactFromShipmentCreate{
		FactNo:         getString(pm, "fact_no"),
		ShipmentID:     shipmentID,
		IdempotencyKey: getString(pm, "idempotency_key"),
		Note:           getWorkflowStringPtr(pm, "note"),
	}, true
}

func financeInvoiceFromShipmentCreateFromParams(pm map[string]any) (*biz.FinanceFactFromShipmentCreate, bool) {
	if !jsonRPCParamsAllowed(pm, "customer_key", "fact_no", "shipment_id", "idempotency_key", "occurred_at", "note", "invoice_category") {
		return nil, false
	}
	occurredAt, ok := getOptionalJSONRPCTime(pm, "occurred_at")
	if !ok {
		return nil, false
	}
	invoiceCategory := getWorkflowStringPtr(pm, "invoice_category")
	if invoiceCategory == nil {
		return nil, false
	}
	shipmentID, ok := getRequiredJSONRPCPositiveInt(pm, "shipment_id")
	if !ok {
		return nil, false
	}
	return &biz.FinanceFactFromShipmentCreate{
		FactNo:          getString(pm, "fact_no"),
		ShipmentID:      shipmentID,
		IdempotencyKey:  getString(pm, "idempotency_key"),
		OccurredAt:      optionalTimeValue(occurredAt),
		Note:            getWorkflowStringPtr(pm, "note"),
		InvoiceCategory: invoiceCategory,
	}, true
}

func financeFactFromPurchaseReceiptCreateFromParams(pm map[string]any) (*biz.FinanceFactFromPurchaseReceiptCreate, bool) {
	if !jsonRPCParamsAllowed(pm, "customer_key", "fact_no", "purchase_receipt_id", "idempotency_key", "note") {
		return nil, false
	}
	receiptID, ok := getRequiredJSONRPCPositiveInt(pm, "purchase_receipt_id")
	if !ok {
		return nil, false
	}
	return &biz.FinanceFactFromPurchaseReceiptCreate{
		FactNo:            getString(pm, "fact_no"),
		PurchaseReceiptID: receiptID,
		IdempotencyKey:    getString(pm, "idempotency_key"),
		Note:              getWorkflowStringPtr(pm, "note"),
	}, true
}

func financeFactFromOutsourcingReturnCreateFromParams(pm map[string]any) (*biz.FinanceFactFromOutsourcingReturnCreate, bool) {
	if !jsonRPCParamsAllowed(pm, "customer_key", "fact_no", "outsourcing_fact_id", "idempotency_key", "note") {
		return nil, false
	}
	factID, ok := getRequiredJSONRPCPositiveInt(pm, "outsourcing_fact_id")
	if !ok {
		return nil, false
	}
	return &biz.FinanceFactFromOutsourcingReturnCreate{
		FactNo:            getString(pm, "fact_no"),
		OutsourcingFactID: factID,
		IdempotencyKey:    getString(pm, "idempotency_key"),
		Note:              getWorkflowStringPtr(pm, "note"),
	}, true
}

func financeFactFromOutsourcingOrderCreateFromParams(pm map[string]any) (*biz.FinanceFactFromOutsourcingOrderCreate, bool) {
	if !jsonRPCParamsAllowed(pm, "customer_key", "fact_no", "outsourcing_order_id", "idempotency_key", "note") {
		return nil, false
	}
	orderID, ok := getRequiredJSONRPCPositiveInt(pm, "outsourcing_order_id")
	if !ok {
		return nil, false
	}
	return &biz.FinanceFactFromOutsourcingOrderCreate{
		FactNo:             getString(pm, "fact_no"),
		OutsourcingOrderID: orderID,
		IdempotencyKey:     getString(pm, "idempotency_key"),
		Note:               getWorkflowStringPtr(pm, "note"),
	}, true
}

func financeReconciliationFromFactCreateFromParams(pm map[string]any) (*biz.FinanceReconciliationFromFactCreate, bool) {
	if !jsonRPCParamsAllowed(pm, "customer_key", "fact_no", "finance_fact_id", "idempotency_key", "occurred_at", "note") {
		return nil, false
	}
	occurredAt, ok := getOptionalJSONRPCTime(pm, "occurred_at")
	if !ok {
		return nil, false
	}
	factID, ok := getRequiredJSONRPCPositiveInt(pm, "finance_fact_id")
	if !ok {
		return nil, false
	}
	return &biz.FinanceReconciliationFromFactCreate{
		FactNo:         getString(pm, "fact_no"),
		FinanceFactID:  factID,
		IdempotencyKey: getString(pm, "idempotency_key"),
		OccurredAt:     optionalTimeValue(occurredAt),
		Note:           getWorkflowStringPtr(pm, "note"),
	}, true
}

func operationalFactFinanceFactResult(ctx context.Context, d *jsonrpcDispatcher, item *biz.FinanceFact, err error) *v1.JsonrpcResult {
	if err != nil {
		return d.mapOperationalFactError(ctx, err)
	}
	return okData(map[string]any{"finance_fact": financeFactToAny(item)})
}

func financeFactsToAny(items []*biz.FinanceFact) []any {
	out := make([]any, 0, len(items))
	for _, item := range items {
		out = append(out, financeFactToAny(item))
	}
	return out
}

func financeFactToAny(item *biz.FinanceFact) map[string]any {
	if item == nil {
		return map[string]any{}
	}
	return map[string]any{"id": item.ID, "fact_no": item.FactNo, "fact_type": item.FactType, "status": item.Status, "version": item.Version, "counterparty_type": item.CounterpartyType, "counterparty_id": optionalIntToAny(item.CounterpartyID), "amount": item.Amount.String(), "outstanding_amount": item.OutstandingAmount.String(), "fee_amount": item.FeeAmount.String(), "currency": item.Currency, "collection_type": optionalStringToAny(item.CollectionType), "payment_term": optionalStringToAny(item.PaymentTerm), "payment_term_days": optionalIntToAny(item.PaymentTermDays), "due_at": optionalTimeUnix(item.DueAt), "invoice_category": optionalStringToAny(item.InvoiceCategory), "source_type": optionalStringToAny(item.SourceType), "source_id": optionalIntToAny(item.SourceID), "source_no": optionalStringToAny(item.SourceNo), "source_line_id": optionalIntToAny(item.SourceLineID), "idempotency_key": item.IdempotencyKey, "occurred_at": item.OccurredAt.Unix(), "posted_at": optionalTimeUnix(item.PostedAt), "posted_by": optionalIntToAny(item.PostedBy), "posted_by_name": optionalStringToAny(item.PostedByName), "settled_at": optionalTimeUnix(item.SettledAt), "settled_by": optionalIntToAny(item.SettledBy), "settled_by_name": optionalStringToAny(item.SettledByName), "cancelled_at": optionalTimeUnix(item.CancelledAt), "cancelled_by": optionalIntToAny(item.CancelledBy), "cancelled_by_name": optionalStringToAny(item.CancelledByName), "cancel_reason": optionalStringToAny(item.CancelReason), "note": optionalStringToAny(item.Note), "created_at": item.CreatedAt.Unix(), "updated_at": item.UpdatedAt.Unix()}
}
