package biz

import "context"

type BOMUsageExport struct {
	Headers   []*BOMHeader
	Items     []*BOMItem
	Products  []*Product
	Materials []*Material
	Units     []*Unit
}

type BOMUsageExportRepo interface {
	ExportBOMUsage(context.Context, BOMHeaderFilter) (*BOMUsageExport, error)
}

func (uc *BOMUsecase) BeginBOMUsageExport(ctx context.Context) (context.Context, func(), error) {
	return beginWorkbookExport(ctx, uc.exportSlots)
}

func (uc *BOMUsecase) ExportBOMUsage(ctx context.Context, filter BOMHeaderFilter) (_ *BOMUsageExport, resultErr error) {
	ctx, span := startBusinessTrace(ctx, AuditBOMUsageExport)
	defer endBusinessTrace(span, &resultErr)
	repo, ok := uc.repo.(BOMUsageExportRepo)
	if !ok || filter.ProductID < 0 {
		return nil, ErrBadParam
	}
	filter, err := normalizeBOMHeaderFilter(filter)
	if err != nil {
		return nil, err
	}
	filter.Offset, filter.Limit = 0, 0
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	result, err := repo.ExportBOMUsage(ctx, filter)
	if err != nil {
		return nil, err
	}
	if result == nil || result.Headers == nil {
		return nil, ErrBadParam
	}
	if len(result.Headers) > WorkbookExportMaxRows || len(result.Items) > WorkbookExportMaxRows {
		return nil, ErrWorkbookExportLimit
	}
	return result, nil
}
