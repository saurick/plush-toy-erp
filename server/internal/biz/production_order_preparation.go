package biz

import (
	"context"

	"github.com/shopspring/decimal"
)

const (
	ProductionPreparationUnknown     = "UNKNOWN"
	ProductionPreparationNotRequired = "NOT_REQUIRED"
	ProductionPreparationEnough      = "ENOUGH"
	ProductionPreparationIssued      = "ISSUED"
	ProductionPreparationShort       = "SHORT"
)

type ProductionOrderPreparation struct {
	ProductionOrderID int
	OrderVersion      int
	InventoryScope    string
	State             string
	UnknownReason     string
	Items             []*ProductionPreparationItem
}

type ProductionPreparationItem struct {
	MaterialID        int
	MaterialCode      string
	MaterialName      string
	UnitID            int
	UnitName          string
	PlannedQuantity   decimal.Decimal
	IssuedQuantity    decimal.Decimal
	RemainingQuantity decimal.Decimal
	IssuableQuantity  *decimal.Decimal
	ShortageQuantity  *decimal.Decimal
}

type ProductionOrderPreparationRepo interface {
	GetProductionOrderPreparation(context.Context, int, WarehouseDataScope) (*ProductionOrderPreparation, error)
}

func (uc *ProductionOrderUsecase) GetProductionOrderPreparation(ctx context.Context, orderID int, scope WarehouseDataScope) (*ProductionOrderPreparation, error) {
	if uc == nil || orderID <= 0 {
		return nil, ErrBadParam
	}
	repo, ok := uc.repo.(ProductionOrderPreparationRepo)
	if !ok {
		return nil, ErrBadParam
	}
	return repo.GetProductionOrderPreparation(ctx, orderID, NormalizeWarehouseDataScope(scope))
}
