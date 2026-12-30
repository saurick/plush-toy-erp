package biz

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/shopspring/decimal"
)

var (
	ErrProductionReviewPending             = errors.New("production plan review pending")
	ErrProductionReviewStale               = errors.New("production plan review requires resubmission")
	ErrProductionReviewSelf                = errors.New("production plan reviewer must be independent")
	ErrProductionReviewCommitted           = errors.New("production plan has no adjustable remainder")
	ErrProductionOrderPlanAlreadyCommitted = errors.New("production order line has execution commitments")
	ErrProductionOrderPlanBelowIssue       = errors.New("production order plan is below existing issues")
	ErrProductionOrderReplacementInvalid   = errors.New("production order substitute material invalid")
	ErrProductionOrderReplacementUsed      = errors.New("production order material has existing dependencies")
	ErrProductionOrderPlanUnchanged        = errors.New("production order plan is unchanged")
)

const (
	ProductionPlanSubmit   = "submit"
	ProductionPlanApprove  = "approve"
	ProductionPlanReject   = "reject"
	ProductionPlanWithdraw = "withdraw"
)

type ProductionOrderPlanAdjust struct {
	ReviewAction                         string `json:"review_action,omitempty"`
	ID, ItemID, ExpectedVersion, ActorID int
	PlannedQuantity                      *decimal.Decimal
	RequirementID, ReplacementMaterialID int
	Reason, IdempotencyKey               string
}

type ProductionOrderPlanAdjustCommand struct {
	ProductionOrderPlanAdjust
	IntentHash string
}

type ProductionOrderPlanSnapshot struct {
	Item                 *ProductionOrderItem                  `json:"item"`
	MaterialRequirements []*ProductionOrderMaterialRequirement `json:"material_requirements"`
}

type ProductionOrderPlanAdjustRepo interface {
	AdjustProductionOrderPlan(context.Context, *ProductionOrderPlanAdjustCommand) (*ProductionOrderAggregate, error)
}

func (uc *ProductionOrderUsecase) AdjustProductionOrderPlan(ctx context.Context, in *ProductionOrderPlanAdjust) (_ *ProductionOrderAggregate, err error) {
	ctx, span := startBusinessTrace(ctx, "production.adjust_order_plan")
	defer endBusinessTrace(span, &err)
	if uc == nil || in == nil || in.ID <= 0 || in.ItemID <= 0 || in.ExpectedVersion <= 0 || in.ActorID <= 0 {
		return nil, ErrBadParam
	}
	repo, ok := uc.repo.(ProductionOrderPlanAdjustRepo)
	if !ok {
		return nil, ErrBadParam
	}
	input := *in
	input.IdempotencyKey = strings.TrimSpace(input.IdempotencyKey)
	input.Reason = strings.TrimSpace(input.Reason)
	if input.IdempotencyKey == "" || utf8.RuneCountInString(input.IdempotencyKey) > 128 || input.Reason == "" || utf8.RuneCountInString(input.Reason) > 255 {
		return nil, ErrBadParam
	}
	switch input.ReviewAction {
	case "", ProductionPlanSubmit:
	case ProductionPlanApprove, ProductionPlanReject, ProductionPlanWithdraw:
		if input.PlannedQuantity != nil || input.RequirementID != 0 || input.ReplacementMaterialID != 0 {
			return nil, ErrBadParam
		}
	default:
		return nil, ErrBadParam
	}
	hasReplacement := input.RequirementID > 0 && input.ReplacementMaterialID > 0
	if (!hasReplacement && (input.RequirementID != 0 || input.ReplacementMaterialID != 0)) || ((input.ReviewAction == "" || input.ReviewAction == ProductionPlanSubmit) && input.PlannedQuantity == nil && !hasReplacement) {
		return nil, ErrBadParam
	}
	if input.PlannedQuantity != nil {
		if !input.PlannedQuantity.IsPositive() {
			return nil, ErrBadParam
		}
		if err := ValidateUnitQuantity(*input.PlannedQuantity, 6); err != nil {
			return nil, err
		}
	}
	payload, err := json.Marshal(input)
	if err != nil {
		return nil, err
	}
	digest := sha256.Sum256(payload)
	return repo.AdjustProductionOrderPlan(ctx, &ProductionOrderPlanAdjustCommand{ProductionOrderPlanAdjust: input, IntentHash: hex.EncodeToString(digest[:])})
}
