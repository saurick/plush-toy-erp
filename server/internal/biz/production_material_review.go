package biz

import (
	"context"
	"github.com/shopspring/decimal"
)

// 工单汇总不提供仓库、批次、经办人或金额。凭证另受生产事实读取权限和仓库范围约束。
type MaterialReviewEntry struct {
	FactNo     string
	FactType   string
	Quantity   decimal.Decimal
	OccurredAt int64
}

type ProductionMaterialReview struct {
	RequirementID int
	Returned      decimal.Decimal
	Net           decimal.Decimal
	Difference    *decimal.Decimal
	Entries       []MaterialReviewEntry
}

type ProductionMaterialReviewRepo interface {
	GetProductionMaterialReview(context.Context, int, WarehouseDataScope) (*ProductionOrderAggregate, []ProductionMaterialReview, error)
}

func (uc *ProductionOrderUsecase) GetMaterialReview(ctx context.Context, id int, scope WarehouseDataScope) (*ProductionOrderAggregate, []ProductionMaterialReview, error) {
	if uc == nil || id <= 0 {
		return nil, nil, ErrBadParam
	}
	repo, ok := uc.repo.(ProductionMaterialReviewRepo)
	if !ok {
		return nil, nil, ErrBadParam
	}
	return repo.GetProductionMaterialReview(ctx, id, NormalizeWarehouseDataScope(scope))
}
