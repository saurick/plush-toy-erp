package biz

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"server/internal/core/value"

	"github.com/shopspring/decimal"
)

var (
	ErrProductionMaterialReturnSource   = errors.New("production material return requires a posted issue with its original stock movement")
	ErrProductionMaterialReturnNotReady = errors.New("production material return requires completed production line")
	ErrProductionMaterialReturnQuantity = errors.New("production material return exceeds original issue")
	ErrProductionMaterialReturnLinked   = errors.New("production material issue has active returns")
)

type ProductionMaterialReturnCreate struct {
	// FactNo 仅供显式传号的原调用方使用。未传号时由仓储在回放核验后分配。
	FactNo, IdempotencyKey, Reason string
	SourceIssueID                  int
	Quantity                       decimal.Decimal
	OccurredAt                     time.Time
	OccurredAtSpecified            bool
}

type ProductionMaterialReturnRepo interface {
	CreateProductionMaterialReturn(context.Context, *ProductionMaterialReturnCreate) (*ProductionFact, error)
}

func (uc *ProductionFactUsecase) CreateProductionMaterialReturn(ctx context.Context, in *ProductionMaterialReturnCreate) (_ *ProductionFact, err error) {
	ctx, span := startBusinessTrace(ctx, "production.create_material_return")
	defer endBusinessTrace(span, &err)
	if uc == nil || in == nil || in.SourceIssueID <= 0 {
		return nil, ErrBadParam
	}
	repo, ok := uc.repo.(ProductionMaterialReturnRepo)
	if !ok {
		return nil, ErrBadParam
	}
	input := *in
	input.FactNo = strings.TrimSpace(input.FactNo)
	input.Reason = strings.TrimSpace(input.Reason)
	key, err := value.NewIdempotencyKey(input.IdempotencyKey)
	if err != nil || utf8.RuneCountInString(input.FactNo) > 64 || input.Reason == "" || utf8.RuneCountInString(input.Reason) > 255 {
		return nil, ErrBadParam
	}
	if _, err := value.NewPositiveQuantity(input.Quantity); err != nil {
		return nil, ErrBadParam
	}
	input.IdempotencyKey = key.String()
	input.OccurredAt, input.OccurredAtSpecified = normalizeIdempotencyIntentTime(input.OccurredAt)
	return repo.CreateProductionMaterialReturn(ctx, &input)
}
