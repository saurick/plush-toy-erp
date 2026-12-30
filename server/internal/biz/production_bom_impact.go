package biz

import (
	"context"
	"github.com/shopspring/decimal"
)

type BOMImpactLine struct {
	Hair, Pieces, Note string

	Material, Unit, Position, Operation, Usage, Loss string
	HeaderID, MaterialID, UnitID                     int
	Required                                         decimal.Decimal
}
type BOMImpactOrder struct {
	Changes []string

	Number   string
	Line     int
	HeaderID int
	Quantity decimal.Decimal
}
type BOMImpact struct {
	Planned                          decimal.Decimal
	OriginalReason, FromHair, ToHair string

	From, To, Reason string
	Lines            []BOMImpactLine
	Orders           []BOMImpactOrder
}
type ProductionBOMImpactRepo interface {
	ProductionBOMImpact(context.Context, int, int, int) (*BOMImpact, error)
}

func (uc *ProductionOrderUsecase) BOMImpact(ctx context.Context, item, from, to int) (*BOMImpact, error) {
	if uc == nil || item <= 0 || from <= 0 || to <= 0 {
		return nil, ErrBadParam
	}
	repo, ok := uc.repo.(ProductionBOMImpactRepo)
	if !ok {
		return nil, ErrBadParam
	}
	return repo.ProductionBOMImpact(ctx, item, from, to)
}
