package service

import (
	"context"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
)

func (d *jsonrpcDispatcher) adjustProductionOrderPlan(ctx context.Context, pm map[string]any) *v1.JsonrpcResult {
	if !jsonRPCParamsAllowed(pm, "production_order_id", "production_order_item_id", "expected_version", "planned_quantity", "material_requirement_id", "replacement_material_id", "reason", "idempotency_key", "review_action") {
		return invalidParamResult()
	}
	if res := d.RequireAdminPermission(ctx, biz.PermissionPMCPlanUpdate); res != nil {
		return res
	}
	if res := d.requireCustomerConfigModulesEnabled(ctx, "", productionOrderModuleKey); res != nil {
		return res
	}
	actor, res := d.CurrentAdmin(ctx)
	if res != nil {
		return res
	}
	input, ok := productionOrderPlanAdjustmentFromParams(pm)
	if !ok {
		return invalidParamResult()
	}
	switch input.ReviewAction {
	case biz.ProductionPlanSubmit, biz.ProductionPlanWithdraw:
		if res := d.RequireAdminPermission(ctx, biz.PermissionProductionReplanSubmit); res != nil {
			return res
		}
	case biz.ProductionPlanApprove, biz.ProductionPlanReject:
		if res := d.RequireAdminPermission(ctx, biz.PermissionProductionReplanApprove); res != nil {
			return res
		}
	}
	if input.ReplacementMaterialID > 0 {
		if res := d.RequireAdminPermission(ctx, biz.PermissionMaterialRead); res != nil {
			return res
		}
		if res := d.requireCustomerConfigModulesReadable(ctx, masterDataModuleKeyMaterials); res != nil {
			return res
		}
	}
	input.ActorID = actor.ID
	result, err := d.productionOrderUC.AdjustProductionOrderPlan(ctx, input)
	return d.productionOrderAggregateResult(ctx, result, err)
}

func productionOrderPlanAdjustmentFromParams(pm map[string]any) (*biz.ProductionOrderPlanAdjust, bool) {
	orderID, orderOK := productionOrderRequiredPositiveInt(pm, "production_order_id")
	itemID, itemOK := productionOrderRequiredPositiveInt(pm, "production_order_item_id")
	version, versionOK := productionOrderRequiredPositiveInt(pm, "expected_version")
	reason, reasonOK := productionOrderRequiredString(pm, "reason", 255)
	key, keyOK := productionOrderRequiredString(pm, "idempotency_key", 128)
	if !orderOK || !itemOK || !versionOK || !reasonOK || !keyOK {
		return nil, false
	}
	input := &biz.ProductionOrderPlanAdjust{ID: orderID, ItemID: itemID, ExpectedVersion: version, Reason: reason, IdempotencyKey: key}
	if raw, exists := pm["review_action"]; exists {
		review, ok := raw.(string)
		if !ok || review == "" {
			return nil, false
		}
		input.ReviewAction = review
	}
	if _, has := pm["material_requirement_id"]; has {
		if _, ok := pm["replacement_material_id"]; !ok {
			return nil, false
		}
	}
	if _, exists := pm["planned_quantity"]; exists {
		quantity, ok := productionOrderRequiredDecimalString(pm, "planned_quantity")
		if !ok {
			return nil, false
		}
		input.PlannedQuantity = &quantity
	}
	if _, exists := pm["replacement_material_id"]; exists {
		requirement, requirementOK := productionOrderRequiredPositiveInt(pm, "material_requirement_id")
		replacement, replacementOK := productionOrderRequiredPositiveInt(pm, "replacement_material_id")
		if !requirementOK || !replacementOK {
			return nil, false
		}
		input.RequirementID, input.ReplacementMaterialID = requirement, replacement
	} else if _, exists := pm["material_requirement_id"]; exists {
		return nil, false
	}
	return input, input.PlannedQuantity != nil || input.ReplacementMaterialID > 0 || input.ReviewAction != ""
}
