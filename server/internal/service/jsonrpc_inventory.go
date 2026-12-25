package service

import (
	"context"
	"errors"
	"fmt"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"

	"google.golang.org/protobuf/types/known/structpb"
)

func (d *jsonrpcDispatcher) handleInventory(
	ctx context.Context,
	method, id string,
	params *structpb.Struct,
) (string, *v1.JsonrpcResult, error) {
	pm := map[string]any{}
	if params != nil {
		pm = params.AsMap()
	}
	claims, res := d.requireAdmin(ctx)
	if res != nil {
		return id, res, nil
	}
	if d.inventoryUC == nil {
		return id, &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: errcode.Internal.Message}, nil
	}

	switch method {
	case "create_inventory_operation", "save_inventory_operation_draft", "post_inventory_operation", "cancel_inventory_operation", "get_inventory_operation", "list_inventory_operations":
		return d.handleInventoryOperation(ctx, method, id, pm, claims.UserID)
	case "get_inventory_distribution":
		if res := d.RequireAdminPermission(ctx, biz.PermissionWarehouseInventoryRead); res != nil {
			return id, res, nil
		}
		scope, scopeResult := d.currentWarehouseDataScope(ctx)
		if scopeResult != nil {
			return id, scopeResult, nil
		}
		items, err := d.inventoryUC.GetInventoryDistributionForAccess(ctx, inventoryBalanceSelectionFromParams(pm), scope)
		if err != nil {
			return id, d.mapInventoryError(ctx, err), nil
		}
		rows := make([]any, 0, len(items))
		for _, row := range items {
			rows = append(rows, map[string]any{"warehouse_id": row.WarehouseID, "warehouse_name": row.WarehouseName, "warehouse_code": row.WarehouseCode, "record_count": row.RecordCount, "stock_count": row.StockCount, "available_record_count": row.AvailableRecordCount, "unavailable_record_count": row.UnavailableRecordCount})
		}
		return id, okData(map[string]any{"distribution": map[string]any{"warehouses": rows}}), nil
	case "list_inventory_balances":
		if res := d.RequireAdminPermission(ctx, biz.PermissionWarehouseInventoryRead); res != nil {
			return id, res, nil
		}
		scope, scopeResult := d.currentWarehouseDataScope(ctx)
		if scopeResult != nil {
			return id, scopeResult, nil
		}
		filter := inventoryBalanceFilterFromParams(pm)
		if filter.SortBy == biz.InventorySortSKUCode {
			if res := d.RequireAdminPermission(ctx, biz.PermissionProductSKURead); res != nil {
				return id, res, nil
			}
		}
		items, total, err := d.inventoryUC.ListInventoryBalancesForAccess(ctx, filter, scope)
		if err != nil {
			return id, d.mapInventoryError(ctx, err), nil
		}
		return id, okData(map[string]any{
			"inventory_balances": inventoryBalancesToAny(items),
			"total":              total,
			"limit":              normalizedBusinessListLimit(pm),
			"offset":             normalizedOffset(pm),
		}), nil
	case "list_inventory_lots":
		if res := d.RequireAdminPermission(ctx, biz.PermissionWarehouseInventoryRead); res != nil {
			return id, res, nil
		}
		filter, ok := inventoryLotFilterFromParams(pm)
		if !ok {
			return id, invalidParamResult(), nil
		}
		scope, scopeResult := d.currentWarehouseDataScope(ctx)
		if scopeResult != nil {
			return id, scopeResult, nil
		}
		statusCounts, err := requestedBusinessStatusCounts(pm, func() (map[string]int, error) {
			return d.inventoryUC.CountInventoryLotsByStatusForAccess(ctx, filter, scope)
		})
		if err != nil {
			return id, d.mapInventoryError(ctx, err), nil
		}
		items, total, err := d.inventoryUC.ListInventoryLotsForAccess(ctx, filter, scope)
		if err != nil {
			return id, d.mapInventoryError(ctx, err), nil
		}
		return id, okData(withBusinessStatusCounts(map[string]any{
			"inventory_lots": inventoryLotsToAny(items),
			"total":          total,
			"limit":          normalizedBusinessListLimit(pm),
			"offset":         normalizedOffset(pm),
		}, statusCounts)), nil
	case "list_inventory_txns":
		if res := d.RequireAdminPermission(ctx, biz.PermissionWarehouseInventoryRead); res != nil {
			return id, res, nil
		}
		filter, ok := inventoryTxnFilterFromParams(pm)
		if !ok {
			return id, invalidParamResult(), nil
		}
		scope, scopeResult := d.currentWarehouseDataScope(ctx)
		if scopeResult != nil {
			return id, scopeResult, nil
		}
		items, total, err := d.inventoryUC.ListInventoryTxnsForAccess(ctx, filter, scope)
		if err != nil {
			return id, d.mapInventoryError(ctx, err), nil
		}
		return id, okData(map[string]any{
			"inventory_txns": inventoryTxnsToAny(items),
			"total":          total,
			"limit":          normalizedBusinessListLimit(pm),
			"offset":         normalizedOffset(pm),
		}), nil
	default:
		return id, &v1.JsonrpcResult{Code: errcode.UnknownMethod.Code, Message: fmt.Sprintf("未知 inventory 接口 method=%s", method)}, nil
	}
}

func inventoryBalanceSelectionFromParams(pm map[string]any) biz.InventoryBalanceFilter {
	return biz.InventoryBalanceFilter{
		SubjectType: getString(pm, "subject_type"), StockCategory: getString(pm, "stock_category"), SubjectID: getInt(pm, "subject_id", 0), ProductSkuID: getInt(pm, "product_sku_id", 0), WarehouseID: getInt(pm, "warehouse_id", 0), LotID: getInt(pm, "lot_id", 0), Keyword: getString(pm, "keyword"),
	}
}

func inventoryBalanceFilterFromParams(pm map[string]any) biz.InventoryBalanceFilter {
	filter := inventoryBalanceSelectionFromParams(pm)
	filter.SortBy = getString(pm, "sort_by")
	filter.QuantityFilter = getString(pm, "quantity_filter")
	filter.SortDirection = getString(pm, "sort_direction")
	filter.Limit = getInt(pm, "limit", 50)
	filter.Offset = getInt(pm, "offset", 0)
	return filter
}

func inventoryLotFilterFromParams(pm map[string]any) (biz.InventoryLotFilter, bool) {
	ids, valid := optionalReferenceIDs(pm, "ids")
	if !valid {
		return biz.InventoryLotFilter{}, false
	}
	dateFrom, ok := getOptionalJSONRPCDateFilter(pm, "date_from")
	if !ok {
		return biz.InventoryLotFilter{}, false
	}
	dateTo, ok := getOptionalJSONRPCDateFilter(pm, "date_to")
	if !ok {
		return biz.InventoryLotFilter{}, false
	}
	return biz.InventoryLotFilter{
		IDs:           ids,
		SubjectType:   getString(pm, "subject_type"),
		StockCategory: getString(pm, "stock_category"),
		SubjectID:     getInt(pm, "subject_id", 0),
		ProductSkuID:  getInt(pm, "product_sku_id", 0),
		WarehouseID:   getInt(pm, "warehouse_id", 0),
		Status:        getString(pm, "status"),
		Keyword:       getString(pm, "keyword"),
		DateFrom:      dateFrom,
		DateTo:        dateTo,
		SortBy:        getString(pm, "sort_by"),
		SortDirection: getString(pm, "sort_direction"),
		Limit:         getInt(pm, "limit", 50),
		Offset:        getInt(pm, "offset", 0),
	}, true
}

func inventoryTxnFilterFromParams(pm map[string]any) (biz.InventoryTxnFilter, bool) {
	dateFrom, ok := getOptionalJSONRPCDateFilter(pm, "date_from")
	if !ok {
		return biz.InventoryTxnFilter{}, false
	}
	dateTo, ok := getOptionalJSONRPCDateFilter(pm, "date_to")
	if !ok {
		return biz.InventoryTxnFilter{}, false
	}
	return biz.InventoryTxnFilter{
		SubjectType:   getString(pm, "subject_type"),
		StockCategory: getString(pm, "stock_category"),
		SubjectID:     getInt(pm, "subject_id", 0),
		ProductSkuID:  getInt(pm, "product_sku_id", 0),
		WarehouseID:   getInt(pm, "warehouse_id", 0),
		LotID:         getInt(pm, "lot_id", 0),
		TxnType:       getString(pm, "txn_type"),
		SourceType:    getString(pm, "source_type"),
		SourceID:      getInt(pm, "source_id", 0),
		Keyword:       getString(pm, "keyword"),
		DateFrom:      dateFrom,
		DateTo:        dateTo,
		Limit:         getInt(pm, "limit", 50),
		Offset:        getInt(pm, "offset", 0),
	}, true
}

func (d *jsonrpcDispatcher) mapInventoryError(ctx context.Context, err error) *v1.JsonrpcResult {
	if result := canceledRequestResult(ctx, err); result != nil {
		return result
	}
	if result := d.inventoryErrorResult(ctx, err); result != nil {
		return result
	}
	d.log.WithContext(ctx).Errorf("[inventory] internal err=%v", err)
	return &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: errcode.Internal.Message}
}

func (d *jsonrpcDispatcher) inventoryErrorResult(ctx context.Context, err error) *v1.JsonrpcResult {
	if errors.Is(err, biz.ErrShipmentPackingPending) {
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "成品尚未完成检验、查货或包装，请先办理对应任务；返工请从成品入库记录发起"}
	}
	if result := unitQuantityErrorResult(err); result != nil {
		return result
	}
	if result := warehouseClassificationError(err); result != nil {
		return result
	}
	l := d.log.WithContext(ctx)
	switch {
	case errors.Is(err, biz.ErrProcessRuntimeRequired):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该动作必须通过业务流程任务办理，请刷新流程状态"}
	case errors.Is(err, biz.ErrProcessSourceLifecycleDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该单据仍有未收口的业务流程，请先在任务中心完成或驳回流程后再操作"}
	case errors.Is(err, biz.ErrDataScopeForbidden):
		return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: errcode.PermissionDenied.Message}
	case errors.Is(err, biz.ErrIdempotencyConflict):
		return &v1.JsonrpcResult{Code: errcode.IdempotencyConflict.Code, Message: errcode.IdempotencyConflict.Message}
	case errors.Is(err, biz.ErrInventoryOperationNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "库存作业单不存在"}
	case errors.Is(err, biz.ErrInventoryOperationVersionConflict):
		return &v1.JsonrpcResult{Code: errcode.ResourceVersionConflict.Code, Message: "库存作业已被其他人处理，请刷新后重试"}
	case errors.Is(err, biz.ErrInventoryOperationStaleCount):
		return &v1.JsonrpcResult{Code: errcode.ResourceVersionConflict.Code, Message: "盘点期间账面库存已变化，请刷新后重新盘点"}
	case errors.Is(err, biz.ErrInventoryOperationSaveOwner):
		return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: "只有创建人可以编辑库存作业草稿"}
	case errors.Is(err, biz.ErrInventoryOperationSubmitOwner):
		return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: "只有创建人可以提交库存盘点与调整"}
	case errors.Is(err, biz.ErrInventoryOperationSelfApproval):
		return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: "库存盘点与调整必须由另一位有权人员审批"}
	case errors.Is(err, biz.ErrInventoryOperationCancelOwner):
		return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: "只有创建人或过账人可以取消库存作业"}
	case errors.Is(err, biz.ErrInventoryInsufficientStock):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "库存不足，无法完成本次库存作业"}
	case errors.Is(err, biz.ErrBadParam):
		l.Warnf("[inventory] invalid param err=%v", err)
		return invalidParamResult()
	default:
		return nil
	}
}

func inventoryBalancesToAny(items []*biz.InventoryBalance) []any {
	out := make([]any, 0, len(items))
	for _, item := range items {
		out = append(out, inventoryBalanceToAny(item))
	}
	return out
}

func inventoryBalanceToAny(item *biz.InventoryBalance) map[string]any {
	if item == nil {
		return map[string]any{}
	}
	return map[string]any{
		"id":                          item.ID,
		"subject_type":                item.SubjectType,
		"stock_category":              item.StockCategory,
		"subject_id":                  item.SubjectID,
		"product_sku_id":              optionalIntToAny(item.ProductSkuID),
		"warehouse_id":                item.WarehouseID,
		"lot_id":                      optionalIntToAny(item.LotID),
		"unit_id":                     item.UnitID,
		"quantity":                    item.Quantity.String(),
		"active_reserved_quantity":    item.ActiveReservedQuantity.String(),
		"available_quantity":          item.AvailableQuantity.String(),
		"issuable_quantity":           item.IssuableQuantity.String(),
		"restricted_quantity":         item.RestrictedQuantity.String(),
		"lot_status":                  item.LotStatus,
		"pending_inspection_quantity": item.PendingInspectionQuantity.String(),
		"pending_packaging_quantity":  item.PendingPackagingQuantity.String(),
		"ready_to_ship_quantity":      item.ReadyToShipQuantity.String(),
		"updated_at":                  item.UpdatedAt.Unix(),
	}
}

func inventoryLotsToAny(items []*biz.InventoryLot) []any {
	out := make([]any, 0, len(items))
	for _, item := range items {
		out = append(out, inventoryLotToAny(item))
	}
	return out
}

func inventoryLotToAny(item *biz.InventoryLot) map[string]any {
	if item == nil {
		return map[string]any{}
	}
	return map[string]any{
		"id":                item.ID,
		"subject_type":      item.SubjectType,
		"stock_category":    item.StockCategory,
		"subject_id":        item.SubjectID,
		"product_sku_id":    optionalIntToAny(item.ProductSkuID),
		"lot_no":            item.LotNo,
		"supplier_lot_no":   optionalStringToAny(item.SupplierLotNo),
		"color_no":          optionalStringToAny(item.ColorNo),
		"dye_lot_no":        optionalStringToAny(item.DyeLotNo),
		"production_lot_no": optionalStringToAny(item.ProductionLotNo),
		"status":            item.Status,
		"version":           item.Version,
		"status_action":     optionalStringToAny(item.StatusAction),
		"status_reason":     optionalStringToAny(item.StatusReason),
		"status_changed_at": optionalTimeUnix(item.StatusChangedAt),
		"status_changed_by": optionalIntToAny(item.StatusChangedBy),
		"received_at":       optionalTimeUnix(item.ReceivedAt),
		"created_at":        item.CreatedAt.Unix(),
		"updated_at":        item.UpdatedAt.Unix(),
	}
}

func inventoryTxnsToAny(items []*biz.InventoryTxn) []any {
	out := make([]any, 0, len(items))
	for _, item := range items {
		out = append(out, inventoryTxnToAny(item))
	}
	return out
}

func inventoryTxnToAny(item *biz.InventoryTxn) map[string]any {
	if item == nil {
		return map[string]any{}
	}
	return map[string]any{
		"id":                   item.ID,
		"subject_type":         item.SubjectType,
		"stock_category":       item.StockCategory,
		"subject_id":           item.SubjectID,
		"product_sku_id":       optionalIntToAny(item.ProductSkuID),
		"warehouse_id":         item.WarehouseID,
		"lot_id":               optionalIntToAny(item.LotID),
		"txn_type":             item.TxnType,
		"direction":            item.Direction,
		"quantity":             item.Quantity.String(),
		"unit_id":              item.UnitID,
		"source_type":          item.SourceType,
		"source_no":            item.SourceNo,
		"source_document_type": item.SourceDocumentType,
		"source_document_id":   item.SourceDocumentID,
		"source_id":            optionalIntToAny(item.SourceID),
		"source_line_id":       optionalIntToAny(item.SourceLineID),
		"idempotency_key":      item.IdempotencyKey,
		"reversal_of_txn_id":   optionalIntToAny(item.ReversalOfTxnID),
		"occurred_at":          item.OccurredAt.Unix(),
		"created_at":           item.CreatedAt.Unix(),
		"created_by":           optionalIntToAny(item.CreatedBy),
		"note":                 optionalStringToAny(item.Note),
	}
}
