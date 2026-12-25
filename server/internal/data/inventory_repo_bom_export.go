package data

import (
	"context"
	"maps"
	"slices"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/bomheader"
	"server/internal/data/model/ent/bomitem"
	"server/internal/data/model/ent/material"
	"server/internal/data/model/ent/product"
	"server/internal/data/model/ent/unit"
)

var _ biz.BOMUsageExportRepo = (*inventoryRepo)(nil)

// 导出只读工作簿所需列，避免把原始导入快照、图片和供应商资料带入内存。
func (r *inventoryRepo) ExportBOMUsage(ctx context.Context, filter biz.BOMHeaderFilter) (*biz.BOMUsageExport, error) {
	snapshot, err := beginClientReadSnapshot(ctx, r.data)
	if err != nil {
		return nil, err
	}
	defer snapshot.Rollback()
	reader := &inventoryRepo{data: &Data{postgres: snapshot.client}, log: r.log}
	headers, err := orderedBOMHeaders(reader.bomHeaderListQuery(filter)).Limit(biz.WorkbookExportMaxRows+1).
		Select(bomheader.FieldID, bomheader.FieldProductID, bomheader.FieldVersion, bomheader.FieldUpdatedAt, bomheader.FieldStatus, bomheader.FieldSourceOrderNo).All(ctx)
	if err != nil {
		return nil, err
	}
	if len(headers) > biz.WorkbookExportMaxRows {
		return nil, biz.ErrWorkbookExportLimit
	}
	result := &biz.BOMUsageExport{Headers: make([]*biz.BOMHeader, 0, len(headers))}
	if len(headers) > 0 {
		if err := readBOMUsage(ctx, snapshot.client, headers, result); err != nil {
			return nil, err
		}
	}
	if err := snapshot.Commit(); err != nil {
		return nil, err
	}
	return result, nil
}

func readBOMUsage(ctx context.Context, client *ent.Client, headers []*ent.BOMHeader, result *biz.BOMUsageExport) error {
	ids := make([]int, 0, len(headers))
	products := map[int]struct{}{}
	for _, h := range headers {
		ids = append(ids, h.ID)
		products[h.ProductID] = struct{}{}
	}
	rows, err := client.BOMItem.Query().Where(bomitem.BomHeaderIDIn(ids...)).Order(ent.Asc(bomitem.FieldID)).
		Limit(biz.WorkbookExportMaxRows+1).Select(
		bomitem.FieldID, bomitem.FieldBomHeaderID, bomitem.FieldMaterialID, bomitem.FieldUnitID,
		bomitem.FieldQuantity, bomitem.FieldLossRate, bomitem.FieldPosition, bomitem.FieldTotalUsageSnapshot, bomitem.FieldNote,
	).All(ctx)
	if err != nil {
		return err
	}
	if len(rows) > biz.WorkbookExportMaxRows {
		return biz.ErrWorkbookExportLimit
	}
	materials, units := map[int]struct{}{}, map[int]struct{}{}
	counts := make(map[int]int, len(headers))
	for _, row := range rows {
		materials[row.MaterialID] = struct{}{}
		units[row.UnitID] = struct{}{}
		counts[row.BomHeaderID]++
		result.Items = append(result.Items, entBOMItemToBiz(row))
	}
	for _, row := range headers {
		h := entBOMHeaderToBiz(row)
		count := counts[h.ID]
		h.ItemCount = &count
		result.Headers = append(result.Headers, h)
	}
	// 停用的主数据仍可用于追溯旧版本，只取实际被引用的记录。
	ps, err := client.Product.Query().Where(product.IDIn(slices.Collect(maps.Keys(products))...)).Select(product.FieldID, product.FieldCode, product.FieldName, product.FieldStyleNo).All(ctx)
	if err != nil {
		return err
	}
	if len(ps) != len(products) {
		return biz.ErrProductNotFound
	}
	result.Products = entProductsToBiz(ps)
	if len(rows) == 0 {
		return nil
	}
	ms, err := client.Material.Query().Where(material.IDIn(slices.Collect(maps.Keys(materials))...)).Select(material.FieldID, material.FieldCode, material.FieldName, material.FieldSpec).All(ctx)
	if err != nil {
		return err
	}
	if len(ms) != len(materials) {
		return biz.ErrMaterialNotFound
	}
	result.Materials = entMaterialsToBiz(ms)
	us, err := client.Unit.Query().Where(unit.IDIn(slices.Collect(maps.Keys(units))...)).Select(unit.FieldID, unit.FieldCode, unit.FieldName).All(ctx)
	if err != nil {
		return err
	}
	if len(us) != len(units) {
		return biz.ErrUnitNotFound
	}
	result.Units = entUnitsToBiz(us)
	return nil
}
