package service

import (
	"context"
	"strings"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"

	"github.com/shopspring/decimal"
)

func (d *jsonrpcDispatcher) handleProductionException(ctx context.Context, method, id string, pm map[string]any, actorID int) (string, *v1.JsonrpcResult, error) {
	if method == "get_production_exception" || method == "list_production_exceptions" {
		if res := d.RequireAdminAnyPermission(
			ctx,
			biz.PermissionPMCRiskRead,
			biz.PermissionProductionFactRead,
			biz.PermissionProductionExceptionSubmit,
			biz.PermissionProductionOverIssueSubmit,
			biz.PermissionProductionExceptionApprove,
		); res != nil {
			return id, res, nil
		}
	} else {
		permission := biz.PermissionProductionExceptionSubmit
		switch method {
		case "submit_production_exception":
			var valid bool
			permission, valid = biz.ProductionExceptionSubmissionPermission(getString(pm, "decision_type"))
			if !valid {
				return id, invalidParamResult(), nil
			}
		case "cancel_production_exception":
			if res := d.RequireAdminAnyPermission(ctx, biz.PermissionProductionExceptionSubmit, biz.PermissionProductionOverIssueSubmit); res != nil {
				return id, res, nil
			}
			item, err := d.productionFactUC.GetProductionException(ctx, getInt(pm, "id", 0))
			if err != nil {
				return id, d.mapOperationalFactError(ctx, err), nil
			}
			var valid bool
			permission, valid = biz.ProductionExceptionSubmissionPermission(item.DecisionType)
			if !valid {
				return id, invalidParamResult(), nil
			}
		case "reverse_production_exception":
			permission = biz.PermissionProductionExceptionExecute
		}
		if res := d.RequireAdminPermission(ctx, permission); res != nil {
			return id, res, nil
		}
	}
	if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), "production", "quality_inspections"); res != nil {
		return id, res, nil
	}
	var item *biz.ProductionExceptionDecision
	var err error
	switch method {
	case "get_production_exception_context":
		if !jsonRPCParamsAllowed(pm, "customer_key", "quality_inspection_id") {
			return id, invalidParamResult(), nil
		}
		inspectionID, valid := getRequiredJSONRPCPositiveInt(pm, "quality_inspection_id")
		if !valid {
			return id, invalidParamResult(), nil
		}
		if res := d.requireSourceActionReadPermissions(ctx, "operational_fact", method); res != nil {
			return id, res, nil
		}
		value, err := d.productionFactUC.GetProductionExceptionContext(ctx, inspectionID)
		if err != nil {
			return id, d.mapOperationalFactError(ctx, err), nil
		}
		return id, okData(map[string]any{"exception_context": map[string]any{
			"production_order_id": value.ProductionOrderID, "production_order_item_id": value.ProductionOrderItemID,
			"production_wip_batch_id": value.BatchID, "batch_no": value.BatchNo, "quantity": value.Quantity,
			"unit_precision": value.UnitPrecision, "unit_name": value.UnitName, "operation_id": value.OperationID,
			"operation_name": value.OperationName, "fabric_operation_id": value.FabricOperationID,
			"original_supplier_id": optionalIntToAny(value.OriginalSupplierID), "original_supplier_name": value.OriginalSupplierName,
			"stock_disposition_required": value.StockDispositionRequired,
		}}), nil
	case "submit_production_exception":
		decisionType := strings.ToUpper(strings.TrimSpace(getString(pm, "decision_type")))
		condition := ""
		switch decisionType {
		case biz.ProductionExceptionOverIssue:
			condition = biz.SourceReadConditionProductionExceptionIssue
		case biz.ProductionExceptionScrap, biz.ProductionExceptionWIPConcession, biz.ProductionExceptionReworkOriginal, biz.ProductionExceptionReworkSwitch, biz.ProductionExceptionRemake:
			condition = biz.SourceReadConditionProductionExceptionWIP
		default:
			return id, invalidParamResult(), nil
		}
		if res := d.requireSourceActionReadPermissions(ctx, "operational_fact", method, condition); res != nil {
			return id, res, nil
		}
		if !jsonRPCParamsAllowed(pm, "customer_key", "decision_no", "decision_type", "production_order_id", "production_order_item_id", "production_material_requirement_id", "production_wip_batch_id", "quality_inspection_id", "target_operation_id", "target_supplier_id", "requested_quantity", "reason", "idempotency_key") {
			return id, invalidParamResult(), nil
		}
		quantity, ok := getRequiredJSONRPCNumeric20Scale6(pm, "requested_quantity")
		if !ok {
			return id, invalidParamResult(), nil
		}
		targetOperationID, validOperation := productionOrderOptionalPositiveInt(pm, "target_operation_id")
		targetSupplierID, validSupplier := productionOrderOptionalPositiveInt(pm, "target_supplier_id")
		if !validOperation || !validSupplier {
			return id, invalidParamResult(), nil
		}
		item, err = d.productionFactUC.SubmitProductionException(ctx, &biz.ProductionExceptionSubmit{DecisionNo: getString(pm, "decision_no"), DecisionType: decisionType, ProductionOrderID: getInt(pm, "production_order_id", 0), ProductionOrderItemID: getInt(pm, "production_order_item_id", 0), ProductionMaterialRequirementID: getOptionalInt(pm, "production_material_requirement_id"), ProductionWIPBatchID: getOptionalInt(pm, "production_wip_batch_id"), QualityInspectionID: getOptionalInt(pm, "quality_inspection_id"), TargetOperationID: targetOperationID, TargetSupplierID: targetSupplierID, RequestedQuantity: quantity, Reason: getString(pm, "reason"), IdempotencyKey: getString(pm, "idempotency_key"), RequestedBy: actorID})
	case "cancel_production_exception":
		mutation, ok := productionExceptionMutationFromParams(pm, actorID, false)
		if !ok {
			return id, invalidParamResult(), nil
		}
		item, err = d.productionFactUC.CancelProductionException(ctx, mutation)
	case "reverse_production_exception":
		mutation, ok := productionExceptionMutationFromParams(pm, actorID, false)
		if !ok {
			return id, invalidParamResult(), nil
		}
		scope, result := d.currentWarehouseDataScope(ctx)
		if result != nil {
			return id, result, nil
		}
		mutation.WarehouseScope = &scope
		item, err = d.productionFactUC.ReverseProductionException(ctx, mutation)
	case "get_production_exception":
		if !jsonRPCParamsAllowed(pm, "customer_key", "id", "expected_version") {
			return id, invalidParamResult(), nil
		}
		item, err = d.productionFactUC.GetProductionException(ctx, getInt(pm, "id", 0))
	case "list_production_exceptions":
		if !jsonRPCParamsAllowed(pm, "keyword", "include_status_counts", "handling_status", "customer_key", "status", "execution_status", "decision_type", "production_order_id", "limit", "offset") {
			return id, invalidParamResult(), nil
		}
		filter := biz.ProductionExceptionFilter{Keyword: getString(pm, "keyword"), HandlingStatus: getString(pm, "handling_status"), Status: getString(pm, "status"), ExecutionStatus: getString(pm, "execution_status"), DecisionType: getString(pm, "decision_type"), ProductionOrderID: getInt(pm, "production_order_id", 0), Limit: getInt(pm, "limit", 50), Offset: getInt(pm, "offset", 0)}
		statusCounts, countErr := requestedBusinessStatusCounts(pm, func() (map[string]int, error) {
			return d.productionFactUC.CountProductionExceptionsByStatus(ctx, filter)
		})
		if countErr != nil {
			return id, d.mapOperationalFactError(ctx, countErr), nil
		}
		items, total, listErr := d.productionFactUC.ListProductionExceptions(ctx, filter)
		if listErr != nil {
			return id, d.mapOperationalFactError(ctx, listErr), nil
		}
		out := make([]any, 0, len(items))
		for _, current := range items {
			out = append(out, productionExceptionToAny(current))
		}
		return id, okData(withBusinessStatusCounts(map[string]any{"production_exceptions": out, "total": total}, statusCounts)), nil
	}
	if err != nil {
		return id, d.mapOperationalFactError(ctx, err), nil
	}
	return id, okData(map[string]any{"production_exception": productionExceptionToAny(item)}), nil
}

func productionExceptionMutationFromParams(pm map[string]any, actorID int, approval bool) (*biz.ProductionExceptionMutation, bool) {
	allowed := []string{"customer_key", "id", "expected_version", "reason"}
	if approval {
		allowed = append(allowed, "approved_quantity")
	}
	if !jsonRPCParamsAllowed(pm, allowed...) {
		return nil, false
	}
	var approved *decimal.Decimal
	if _, exists := pm["approved_quantity"]; exists {
		parsed, ok := getRequiredJSONRPCNumeric20Scale6(pm, "approved_quantity")
		if !ok {
			return nil, false
		}
		approved = &parsed
	}
	return &biz.ProductionExceptionMutation{ID: getInt(pm, "id", 0), ExpectedVersion: getInt(pm, "expected_version", 0), ActorID: actorID, ApprovedQuantity: approved, Reason: getString(pm, "reason")}, true
}

func productionExceptionToAny(item *biz.ProductionExceptionDecision) map[string]any {
	if item == nil {
		return nil
	}
	return map[string]any{"id": item.ID, "decision_no": item.DecisionNo, "decision_type": item.DecisionType, "status": item.Status, "execution_status": item.ExecutionStatus, "stock_disposition_required": item.StockDispositionRequired, "production_order_id": item.ProductionOrderID, "production_order_item_id": item.ProductionOrderItemID, "production_material_requirement_id": optionalIntToAny(item.ProductionMaterialRequirementID), "production_wip_batch_id": optionalIntToAny(item.ProductionWIPBatchID), "quality_inspection_id": optionalIntToAny(item.QualityInspectionID), "target_operation_id": optionalIntToAny(item.TargetOperationID), "target_supplier_id": optionalIntToAny(item.TargetSupplierID), "requested_quantity": item.RequestedQuantity.String(), "approved_quantity": optionalDecimalToAny(item.ApprovedQuantity), "reason": item.Reason, "version": item.Version, "requested_by": item.RequestedBy, "requested_at": item.RequestedAt.Unix(), "decided_by": optionalIntToAny(item.DecidedBy), "decided_at": optionalTimeUnix(item.DecidedAt), "decision_reason": optionalStringToAny(item.DecisionReason), "executed_by": optionalIntToAny(item.ExecutedBy), "executed_at": optionalTimeUnix(item.ExecutedAt), "execution_reason": optionalStringToAny(item.ExecutionReason), "reversed_by": optionalIntToAny(item.ReversedBy), "reversed_at": optionalTimeUnix(item.ReversedAt), "reverse_reason": optionalStringToAny(item.ReverseReason), "source_identity": productionExceptionSourceIdentityToAny(item.SourceIdentity)}
}

func productionExceptionSourceIdentityToAny(item *biz.ProductionExceptionSourceIdentity) any {
	if item == nil {
		return nil
	}
	return map[string]any{
		"subject_type": item.SubjectType, "subject_id": item.SubjectID, "name": item.Name, "code": item.Code,
		"sku_code": item.SKUCode, "batch_no": item.BatchNo, "unit_name": item.UnitName,
	}
}

func (d *jsonrpcDispatcher) handleOutsourcingReturnDisposition(ctx context.Context, method, id string, pm map[string]any, actorID int) (string, *v1.JsonrpcResult, error) {
	permission := biz.PermissionOutsourcingFactRead
	switch method {
	case "create_outsourcing_return_disposition":
		permission = biz.PermissionQualityExceptionHandle
	case "post_outsourcing_return_disposition":
		permission = biz.PermissionOutsourcingFactPost
	case "cancel_outsourcing_return_disposition":
		permission = biz.PermissionOutsourcingFactCancel
	}
	if res := d.RequireAdminPermission(ctx, permission); res != nil {
		return id, res, nil
	}
	if res := d.requireCustomerConfigModulesEnabled(ctx, getString(pm, "customer_key"), "outsourcing_orders", "quality_inspections"); res != nil {
		return id, res, nil
	}
	var item *biz.OutsourcingReturnDisposition
	var err error
	switch method {
	case "create_outsourcing_return_disposition":
		if res := d.requireSourceActionReadPermissions(ctx, "operational_fact", method); res != nil {
			return id, res, nil
		}
		if !jsonRPCParamsAllowed(pm, "customer_key", "disposition_no", "quality_inspection_id", "disposition_type", "quantity", "production_wip_batch_id", "reason", "idempotency_key") {
			return id, invalidParamResult(), nil
		}
		quantity, ok := getRequiredJSONRPCNumeric20Scale6(pm, "quantity")
		if !ok {
			return id, invalidParamResult(), nil
		}
		item, err = d.outsourcingFactUC.CreateOutsourcingReturnDisposition(ctx, &biz.OutsourcingReturnDispositionCreate{DispositionNo: getString(pm, "disposition_no"), QualityInspectionID: getInt(pm, "quality_inspection_id", 0), DispositionType: getString(pm, "disposition_type"), Quantity: quantity, ProductionWIPBatchID: getOptionalInt(pm, "production_wip_batch_id"), Reason: getString(pm, "reason"), IdempotencyKey: getString(pm, "idempotency_key"), CreatedBy: actorID})
	case "post_outsourcing_return_disposition":
		if !jsonRPCParamsAllowed(pm, "customer_key", "id", "expected_version") {
			return id, invalidParamResult(), nil
		}
		item, err = d.outsourcingFactUC.PostOutsourcingReturnDisposition(ctx, &biz.OutsourcingReturnDispositionMutation{ID: getInt(pm, "id", 0), ExpectedVersion: getInt(pm, "expected_version", 0), ActorID: actorID})
	case "cancel_outsourcing_return_disposition":
		if !jsonRPCParamsAllowed(pm, "customer_key", "id", "expected_version", "reason") {
			return id, invalidParamResult(), nil
		}
		item, err = d.outsourcingFactUC.CancelOutsourcingReturnDisposition(ctx, &biz.OutsourcingReturnDispositionMutation{ID: getInt(pm, "id", 0), ExpectedVersion: getInt(pm, "expected_version", 0), ActorID: actorID, Reason: getString(pm, "reason")})
	case "get_outsourcing_return_disposition":
		if !jsonRPCParamsAllowed(pm, "customer_key", "id") {
			return id, invalidParamResult(), nil
		}
		item, err = d.outsourcingFactUC.GetOutsourcingReturnDisposition(ctx, getInt(pm, "id", 0))
	case "list_outsourcing_return_dispositions":
		if !jsonRPCParamsAllowed(pm, "customer_key", "quality_inspection_id", "outsourcing_return_fact_id", "status", "limit", "offset") {
			return id, invalidParamResult(), nil
		}
		items, total, listErr := d.outsourcingFactUC.ListOutsourcingReturnDispositions(ctx, biz.OutsourcingReturnDispositionFilter{QualityInspectionID: getInt(pm, "quality_inspection_id", 0), OutsourcingReturnFactID: getInt(pm, "outsourcing_return_fact_id", 0), Status: getString(pm, "status"), Limit: getInt(pm, "limit", 50), Offset: getInt(pm, "offset", 0)})
		if listErr != nil {
			return id, d.mapOperationalFactError(ctx, listErr), nil
		}
		out := make([]any, 0, len(items))
		for _, current := range items {
			out = append(out, outsourcingDispositionToAny(current))
		}
		return id, okData(map[string]any{"outsourcing_return_dispositions": out, "limit": normalizedBusinessListLimit(pm), "offset": normalizedOffset(pm), "total": total}), nil
	}
	if err != nil {
		return id, d.mapOperationalFactError(ctx, err), nil
	}
	return id, okData(map[string]any{"outsourcing_return_disposition": outsourcingDispositionToAny(item)}), nil
}

func outsourcingDispositionToAny(item *biz.OutsourcingReturnDisposition) map[string]any {
	if item == nil {
		return nil
	}
	return map[string]any{"id": item.ID, "disposition_no": item.DispositionNo, "quality_inspection_id": item.QualityInspectionID, "outsourcing_return_fact_id": item.OutsourcingReturnFactID, "disposition_type": item.DispositionType, "status": item.Status, "quantity": item.Quantity.String(), "production_wip_batch_id": optionalIntToAny(item.ProductionWIPBatchID), "result_wip_batch_id": optionalIntToAny(item.ResultWIPBatchID), "reason": item.Reason, "version": item.Version, "posted_at": optionalTimeUnix(item.PostedAt), "posted_by": optionalIntToAny(item.PostedBy), "cancelled_at": optionalTimeUnix(item.CancelledAt), "cancelled_by": optionalIntToAny(item.CancelledBy), "cancel_reason": optionalStringToAny(item.CancelReason), "created_by": item.CreatedBy}
}
