package service

import (
	"context"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
)

func (d *jsonrpcDispatcher) getProductionOrderPreparation(ctx context.Context, pm map[string]any) *v1.JsonrpcResult {
	if !jsonRPCParamsAllowed(pm, "production_order_id") {
		return invalidParamResult()
	}
	if res := d.RequireAdminAnyPermission(ctx, biz.PermissionPMCPlanRead, biz.PermissionProductionWIPRead); res != nil {
		return res
	}
	if res := d.requireCustomerConfigModulesReadable(ctx, productionOrderModuleKey); res != nil {
		return res
	}
	orderID, ok := productionOrderRequiredPositiveInt(pm, "production_order_id")
	if !ok {
		return invalidParamResult()
	}
	scope := biz.WarehouseDataScope{Mode: biz.DataScopeModeNone}
	if d.RequireAdminPermission(ctx, biz.PermissionWarehouseInventoryRead) == nil && d.requireCustomerConfigModulesReadable(ctx, "inventory") == nil {
		var denied *v1.JsonrpcResult
		scope, denied = d.currentWarehouseDataScope(ctx)
		if denied != nil {
			return denied
		}
	}
	result, err := d.productionOrderUC.GetProductionOrderPreparation(ctx, orderID, scope)
	if err != nil {
		return d.mapProductionOrderError(ctx, err)
	}
	return okData(productionOrderPreparationToMap(result))
}

func productionOrderPreparationToMap(result *biz.ProductionOrderPreparation) map[string]any {
	items := make([]any, 0, len(result.Items))
	for _, item := range result.Items {
		row := map[string]any{
			"material_id": item.MaterialID, "material_code": item.MaterialCode, "material_name": item.MaterialName,
			"unit_id": item.UnitID, "unit_name": item.UnitName, "planned_quantity": item.PlannedQuantity.String(),
			"issued_quantity": item.IssuedQuantity.String(), "remaining_quantity": item.RemainingQuantity.String(),
			"issuable_quantity": nil, "shortage_quantity": nil,
		}
		if item.IssuableQuantity != nil {
			row["issuable_quantity"] = item.IssuableQuantity.String()
			row["shortage_quantity"] = item.ShortageQuantity.String()
		}
		items = append(items, row)
	}
	return map[string]any{
		"production_order_id": result.ProductionOrderID, "order_version": result.OrderVersion,
		"inventory_scope": result.InventoryScope, "state": result.State,
		"unknown_reason": result.UnknownReason, "items": items,
	}
}
