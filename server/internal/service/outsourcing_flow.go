package service

import (
	"context"
	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
)

func (d *jsonrpcDispatcher) outsourcingFlowAccess(ctx context.Context) (biz.OutsourcingFlowAccess, *v1.JsonrpcResult) {
	var a biz.OutsourcingFlowAccess
	permissions, res := d.CurrentEffectiveAdminPermissions(ctx)
	if res != nil {
		return a, res
	}
	keys := biz.PermissionKeySet(permissions)
	if !biz.PermissionSetHasAny(keys, biz.PermissionOutsourcingFactRead) || d.adminManageUC == nil || d.requireCustomerConfigModulesReadable(ctx, "outsourcing_orders") != nil {
		return a, nil
	}
	scope, res := d.currentWarehouseDataScope(ctx)
	if res != nil {
		return a, res
	}
	if !scope.IsAll() {
		return a, nil
	}
	a.Full = true
	a.Quality = biz.PermissionSetHasAny(keys, biz.PermissionQualityInspectionRead) && d.requireCustomerConfigModulesReadable(ctx, "quality_inspections") == nil
	a.WIP = biz.PermissionSetHasAny(keys, biz.PermissionProductionWIPRead) && d.requireCustomerConfigModulesReadable(ctx, productionOrderModuleKey, "quality_inspections") == nil
	key, err := runtimeCustomerKey("")
	if err != nil {
		return a, d.mapCustomerConfigError(ctx, err)
	}
	a.Schedule, err = d.customerConfigUC.ProgressSchedule(ctx, key)
	if err != nil {
		return a, d.mapCustomerConfigError(ctx, err)
	}
	return a, nil
}

func outsourcingFlowMap(x *biz.OutsourcingFlow) any {
	if x == nil {
		return nil
	}
	return map[string]any{"item_id": x.ItemID, "order_no": x.Number, "line_no": x.Line, "unit": x.Unit, "batch_no": x.Batch, "batch_unit": x.BatchUnit,
		"issued_quantity": x.Issued, "returned_quantity": x.Returned, "good_quantity": x.Good, "outstanding_quantity": x.Remaining, "in_transit_quantity": x.Transit, "dwell_hours": optionalIntValue(x.Hours), "dwell_level": x.Level}
}
