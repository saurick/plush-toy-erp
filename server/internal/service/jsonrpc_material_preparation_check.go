package service

import (
	"context"
	"encoding/json"
	"errors"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
)

func (d *jsonrpcDispatcher) handleMaterialPreparationCheck(ctx context.Context, id string, pm map[string]any) (string, *v1.JsonrpcResult, error) {
	for _, permission := range []string{biz.PermissionEngineeringMaterialRead, biz.PermissionSalesOrderRead, biz.PermissionPurchaseOrderRead} {
		if res := d.RequireAdminPermission(ctx, permission); res != nil {
			return id, res, nil
		}
	}
	if res := d.requireCustomerConfigModulesReadable(ctx, "sales_orders", "material_bom", "purchase_orders"); res != nil {
		return id, res, nil
	}
	if !jsonRPCParamsAllowed(pm, "request_id", "limit", "offset") {
		return id, invalidParamResult(), nil
	}
	requestID, ok := getRequiredJSONRPCPositiveInt(pm, "request_id")
	if !ok {
		return id, invalidParamResult(), nil
	}
	limit, ok := getOptionalWorkflowTaskBoardInteger(pm, "limit", 20, 1)
	if !ok {
		return id, invalidParamResult(), nil
	}
	offset, ok := getOptionalWorkflowTaskBoardInteger(pm, "offset", 0, 0)
	if !ok {
		return id, invalidParamResult(), nil
	}
	scope, denied := d.currentWarehouseDataScope(ctx)
	if denied != nil {
		return id, denied, nil
	}
	result, err := d.purchaseOrderUC.GetMaterialPreparationCheck(ctx, biz.MaterialPreparationQuery{
		RequestID: requestID, Limit: limit, Offset: offset, WarehouseScope: scope,
		ReadReceipts: d.RequireAdminAnyPermission(ctx, biz.PermissionPurchaseReceiptRead, biz.PermissionWarehouseInboundRead) == nil &&
			d.requireCustomerConfigModulesReadable(ctx, "purchase_receipts") == nil,
		ReadInspections: d.RequireAdminPermission(ctx, biz.PermissionQualityInspectionRead) == nil &&
			d.requireCustomerConfigModulesReadable(ctx, "quality_inspections") == nil,
		ReadInventory: d.RequireAdminPermission(ctx, biz.PermissionWarehouseInventoryRead) == nil &&
			d.requireCustomerConfigModulesReadable(ctx, "inventory") == nil,
	})
	if errors.Is(err, biz.ErrMaterialRequestNotFound) {
		return id, d.mapSalesOrderError(ctx, err), nil
	}
	if err != nil {
		return id, d.mapPurchaseOrderError(ctx, err), nil
	}
	encoded, err := json.Marshal(result)
	if err != nil {
		return id, nil, err
	}
	data := map[string]any{}
	if err = json.Unmarshal(encoded, &data); err != nil {
		return id, nil, err
	}
	return id, &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(data)}, nil
}
