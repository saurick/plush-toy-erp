package service

import (
	"context"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
)

func (d *jsonrpcDispatcher) exportBOMUsage(ctx context.Context, pm map[string]any) *v1.JsonrpcResult {
	if res := d.RequireAdminPermission(ctx, biz.PermissionBOMRead); res != nil {
		return res
	}
	if res := d.RequireAdminPermission(ctx, biz.PermissionProductRead); res != nil {
		return res
	}
	if res := d.RequireAdminPermission(ctx, biz.PermissionMaterialRead); res != nil {
		return res
	}
	if !jsonRPCParamsAllowed(pm, "keyword", "product_id", "status", "lifecycle_scope") {
		return invalidParamResult()
	}
	if _, present := pm["product_id"]; present {
		if _, valid := getRequiredJSONRPCPositiveInt(pm, "product_id"); !valid {
			return invalidParamResult()
		}
	}
	if _, ok := getOptionalJSONRPCString(pm, "keyword"); !ok {
		return invalidParamResult()
	}
	if _, ok := getOptionalJSONRPCString(pm, "status"); !ok {
		return invalidParamResult()
	}
	if _, ok := getOptionalJSONRPCString(pm, "lifecycle_scope"); !ok {
		return invalidParamResult()
	}
	ctx, release, err := d.bomUC.BeginBOMUsageExport(ctx)
	if err != nil {
		return d.bomUsageExportError(ctx, err)
	}
	defer release()
	snapshot, err := d.bomUC.ExportBOMUsage(ctx, bomHeaderFilterFromParams(pm))
	if err != nil {
		return d.bomUsageExportError(ctx, err)
	}
	headers := make([]any, 0, len(snapshot.Headers))
	for _, h := range snapshot.Headers {
		headers = append(headers, map[string]any{
			"id": h.ID, "product_id": h.ProductID, "version": h.Version, "edit_version": h.EditVersion,
			"status": h.Status, "source_order_no": optionalStringToAny(h.SourceOrderNo), "item_count": optionalIntValue(h.ItemCount),
		})
	}
	items := make([]any, 0, len(snapshot.Items))
	for _, i := range snapshot.Items {
		items = append(items, map[string]any{
			"id": i.ID, "bom_header_id": i.BOMHeaderID, "material_id": i.MaterialID, "unit_id": i.UnitID,
			"quantity": i.Quantity.String(), "loss_rate": i.LossRate.String(), "position": optionalStringToAny(i.Position),
			"total_usage_snapshot": optionalStringToAny(i.TotalUsageSnapshot), "note": optionalStringToAny(i.Note),
		})
	}
	products := make([]any, 0, len(snapshot.Products))
	for _, p := range snapshot.Products {
		products = append(products, map[string]any{"id": p.ID, "code": p.Code, "name": p.Name, "style_no": optionalStringToAny(p.StyleNo)})
	}
	materials := make([]any, 0, len(snapshot.Materials))
	for _, m := range snapshot.Materials {
		materials = append(materials, map[string]any{"id": m.ID, "code": m.Code, "name": m.Name, "spec": optionalStringToAny(m.Spec)})
	}
	units := make([]any, 0, len(snapshot.Units))
	for _, u := range snapshot.Units {
		units = append(units, map[string]any{"id": u.ID, "code": u.Code, "name": u.Name})
	}
	data := map[string]any{"total": len(headers), "bom_versions": headers, "bom_items": items, "products": products, "materials": materials, "units": units}
	return d.workbookResult(ctx, data, biz.AuditBOMUsageExport, 0, len(headers), d.bomUsageExportError)
}

func (d *jsonrpcDispatcher) bomUsageExportError(ctx context.Context, err error) *v1.JsonrpcResult {
	if res := workbookError(err, errcode.BOMUsageExportLimit); res != nil {
		return res
	}
	return d.mapBOMError(ctx, err)
}
