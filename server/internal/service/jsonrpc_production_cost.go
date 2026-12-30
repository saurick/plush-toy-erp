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

func (d *jsonrpcDispatcher) requireCostRead(ctx context.Context) *v1.JsonrpcResult {
	if res := d.RequireAdminAnyPermission(ctx, biz.PermissionPMCPlanRead, biz.PermissionProductionWIPRead); res != nil {
		return res
	}
	for _, key := range []string{biz.PermissionProductionFactRead, biz.PermissionWarehouseInventoryRead, biz.PermissionFinanceReportRead, biz.PermissionFieldSalesCommercialRead, biz.PermissionFieldProcurementCommercialRead, biz.PermissionFieldFinanceSettlementRead, biz.PermissionSalesOrderRead, biz.PermissionSalesOrderItemRead, biz.PermissionShipmentRead, biz.PermissionPurchaseReceiptRead, biz.PermissionPurchaseOrderRead, biz.PermissionOutsourcingOrderRead, biz.PermissionOutsourcingFactRead} {
		if res := d.RequireAdminPermission(ctx, key); res != nil {
			return res
		}
	}
	if res := d.requireCustomerConfigModulesReadable(ctx, "production", "production_orders", "finance", "sales_orders", "shipments", "purchase_orders", "purchase_receipts", "outsourcing_orders"); res != nil {
		return res
	}
	scope, denied := d.currentWarehouseDataScope(ctx)
	if denied != nil {
		return denied
	}
	if !scope.IsAll() {
		return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: "完整成本核对需要全部仓库数据范围"}
	}
	return nil
}

func (d *jsonrpcDispatcher) productionCosts(ctx context.Context, method string, pm map[string]any) *v1.JsonrpcResult {
	save := method == "save_production_cost_review"
	history := method == "list_production_cost_reviews"
	if res := d.requireCostRead(ctx); res != nil {
		return res
	}
	if save {
		if res := d.RequireAdminPermission(ctx, biz.PermissionFinanceCostConfirm); res != nil {
			return res
		}
		if res := d.requireCustomerConfigModulesEnabled(ctx, "", "finance"); res != nil {
			return res
		}
	}
	admin, res := d.CurrentAdmin(ctx)
	if res != nil {
		return res
	}
	period, ok := getOptionalJSONRPCString(pm, "period")
	if !ok || period == nil {
		return invalidParamResult()
	}
	q := biz.CostQuery{Actor: admin.ID, Period: *period, Save: save}
	if history {
		if !jsonRPCParamsAllowed(pm, "period", "production_order_id", "before") {
			return invalidParamResult()
		}
		id, ok := getOptionalJSONRPCPositiveInt(pm, "production_order_id")
		if !ok {
			return invalidParamResult()
		}
		if id != nil {
			q.OrderID = *id
		}
		before, ok := getOptionalJSONRPCPositiveInt(pm, "before")
		if !ok {
			return invalidParamResult()
		}
		if before != nil {
			q.Before = *before
		}
	} else {
		if save {
			if !jsonRPCParamsAllowed(pm, "period", "production_order_id", "input", "expected_revision", "basis", "idempotency_key") {
				return invalidParamResult()
			}
			revision, ok := getOptionalJSONRPCNonNegativeInt(pm, "expected_revision")
			if !ok || revision == nil {
				return invalidParamResult()
			}
			key, ok := getOptionalJSONRPCString(pm, "idempotency_key")
			if !ok || key == nil {
				return invalidParamResult()
			}
			basis, ok := getOptionalJSONRPCString(pm, "basis")
			if !ok || basis == nil {
				return invalidParamResult()
			}
			q.Revision = *revision
			q.Key = *key
			q.Basis = *basis
		} else if !jsonRPCParamsAllowed(pm, "period", "production_order_id", "input") {
			return invalidParamResult()
		}
		id, ok := getRequiredJSONRPCPositiveInt(pm, "production_order_id")
		if !ok {
			return invalidParamResult()
		}
		input, ok := getOptionalJSONRPCMap(pm, "input")
		if !ok || pm["input"] == nil || input == nil {
			return invalidParamResult()
		}
		encoded, err := json.Marshal(input)
		if err != nil || len(encoded) > 512*1024 {
			return invalidParamResult()
		}
		decoder := json.NewDecoder(bytes.NewReader(encoded))
		decoder.DisallowUnknownFields()
		q.OrderID = id
		q.Input = &biz.CostInput{}
		if decoder.Decode(q.Input) != nil {
			return invalidParamResult()
		}
	}
	records, err := d.productionOrderUC.Costs(ctx, q)
	if err != nil {
		var invalid *biz.CostValidation
		if errors.As(err, &invalid) {
			return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: invalid.Message}
		}
		return d.mapProductionOrderError(ctx, err)
	}
	if !save {
		if res := d.auditSensitiveRead(ctx, biz.AuditProductionCost, q.OrderID, len(records)); res != nil {
			return res
		}
	}
	return okData(map[string]any{"reviews": productionCostMaps(records)})
}

func productionCostMaps(records []biz.ProductionCost) []any {
	out := make([]any, 0, len(records))
	for _, r := range records {
		rows := make([]any, 0, len(r.Rows))
		for _, m := range r.Rows {
			rows = append(rows, map[string]any{"key": m.Key, "prior_period": m.PriorPeriod, "documents": toAnySliceString(m.Documents), "line": m.Line, "name": m.Name, "unit": m.Unit, "lot": m.Lot, "channel": m.Channel, "opening": m.Opening.String(), "issued": m.Issued.String(), "returned": m.Returned.String(), "price": optionalDecimalString(m.Price), "price_source": m.PriceSource, "estimated": m.Estimated, "used": optionalDecimalString(m.Used), "amount": optionalDecimalString(m.Amount), "adjustment": optionalDecimalString(m.Adjustment), "original_price": optionalDecimalString(m.OriginalPrice)})
		}
		products := make([]any, 0, len(r.Products))
		for _, p := range r.Products {
			// 早期保存版本没有产品标识、本月产量和直接材料明细，不能把缺值解释为零。
			var monthQuantity, direct any
			if p.ProductID > 0 {
				monthQuantity = p.MonthQuantity.String()
				direct = p.Direct.String()
			}
			products = append(products, map[string]any{"planned_quantity": optionalDecimalString(p.Planned), "product_id": p.ProductID, "product_sku_id": p.SKUID, "sales_line_id": p.SalesLine, "month_quantity": monthQuantity, "direct": direct, "pending": p.Pending, "shipments": toAnySliceString(p.Shipments), "shipped_cost": optionalDecimalString(p.ShippedCost), "line": p.Line, "product": p.Product, "sku": p.SKU, "sale": p.Sale, "quantity": p.Quantity.String(), "shipped": p.Shipped.String(), "revenue": optionalDecimalString(p.Revenue), "cost": optionalDecimalString(p.Cost), "unit_cost": optionalDecimalString(p.UnitCost), "margin": optionalDecimalString(p.Margin)})
		}
		input := map[string]any{}
		raw, _ := json.Marshal(r.Input)
		_ = json.Unmarshal(raw, &input)
		missing := []any{}
		for _, req := range r.Missing {
			missing = append(missing, map[string]any{"key": req.Key, "label": req.Label})
		}
		labels := map[string]any{}
		for k, v := range r.NoteLabels {
			labels[k] = v
		}
		out = append(out, map[string]any{"exceptions": toAnySliceString(r.Exceptions), "missing": missing, "source_changed": r.SourceChanged, "note_labels": labels, "cursor": r.Cursor, "period": r.Period, "production_order_id": r.OrderID, "order_no": r.OrderNo, "revision": r.Revision, "basis": r.Basis, "actor": r.Actor, "saved_at": r.SavedAt, "input": input, "rows": rows, "products": products, "contracts": toAnySliceString(r.Contracts), "problems": toAnySliceString(r.Problems), "removed_materials": toAnySliceString(r.RemovedMaterials), "opening": r.Opening.String(), "prior_finished": r.PriorFinished.String(), "estimated": r.Estimated, "outsourced": r.Outsourced.String(), "material": optionalDecimalString(r.Material), "total": optionalDecimalString(r.Total), "finished": optionalDecimalString(r.Finished), "variance": optionalDecimalString(r.Variance)})
	}
	return out
}

func (d *jsonrpcDispatcher) productionBOMImpact(ctx context.Context, pm map[string]any) *v1.JsonrpcResult {
	if !jsonRPCParamsAllowed(pm, "production_order_item_id", "from_id", "to_id") {
		return invalidParamResult()
	}
	if res := d.RequireAdminPermission(ctx, biz.PermissionBOMRead); res != nil {
		return res
	}
	if res := d.RequireAdminPermission(ctx, biz.PermissionMaterialRead); res != nil {
		return res
	}
	if res := d.RequireAdminAnyPermission(ctx, biz.PermissionPMCPlanRead, biz.PermissionProductionWIPRead); res != nil {
		return res
	}
	if res := d.requireCustomerConfigModulesReadable(ctx, "production_orders", "material_bom", "materials"); res != nil {
		return res
	}
	item, ok := getRequiredJSONRPCPositiveInt(pm, "production_order_item_id")
	if !ok {
		return invalidParamResult()
	}
	from, ok := getRequiredJSONRPCPositiveInt(pm, "from_id")
	if !ok {
		return invalidParamResult()
	}
	to, ok := getRequiredJSONRPCPositiveInt(pm, "to_id")
	if !ok {
		return invalidParamResult()
	}
	data, err := d.productionOrderUC.BOMImpact(ctx, item, from, to)
	if err != nil {
		return d.mapProductionOrderError(ctx, err)
	}
	lines := []any{}
	orders := []any{}
	for _, x := range data.Lines {
		lines = append(lines, map[string]any{"hair_direction": x.Hair, "piece_count": x.Pieces, "note": x.Note, "bom_header_id": x.HeaderID, "material_id": x.MaterialID, "unit_id": x.UnitID, "material": x.Material, "unit": x.Unit, "position": x.Position, "operation": x.Operation, "quantity": x.Usage, "loss_rate": x.Loss, "required": x.Required.String()})
	}
	for _, x := range data.Orders {
		orders = append(orders, map[string]any{"changes": toAnySliceString(x.Changes), "order_no": x.Number, "line_no": x.Line, "bom_header_id": x.HeaderID, "quantity": x.Quantity.String()})
	}
	return okData(map[string]any{"planned_quantity": data.Planned.String(), "original_note": data.OriginalReason, "from_hair": data.FromHair, "to_hair": data.ToHair, "from_version": data.From, "to_version": data.To, "note": data.Reason, "lines": lines, "orders": orders})
}
