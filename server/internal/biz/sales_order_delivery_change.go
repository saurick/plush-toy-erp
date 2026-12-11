package biz

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/shopspring/decimal"
)

const (
	SalesDeliveryChangePending          = "pending"
	SalesDeliveryChangeConfirmed        = "confirmed"
	SalesDeliveryChangeNoRemainder      = "no_remainder"
	SalesDeliveryChangeSourceClosed     = "source_closed"
	SalesDeliveryChangeQuantityReopened = "quantity_reopened"
)

const (
	SalesDeliveryReasonMaxCharacters   = 500
	SalesDeliveryEvidenceMaxCharacters = 1000
)

var (
	ErrSalesDeliveryChangeNotFound    = errors.New("sales delivery change not found")
	ErrSalesDeliveryChangePending     = errors.New("sales delivery change already pending")
	ErrSalesDeliveryChangeUnavailable = errors.New("sales delivery change unavailable")
	ErrSalesDeliveryChangeStale       = errors.New("sales delivery commitment or remainder changed")
	ErrSalesDeliveryChangeSelfReview  = errors.New("sales delivery change cannot be reviewed by applicant")
	ErrSalesDeliveryChangeSameDate    = errors.New("sales delivery change requires a different date")
	ErrSalesDeliveryChangeBeforeOrder = errors.New("sales delivery change precedes order date")
	salesDeliveryDateZone             = time.FixedZone("Asia/Shanghai", 8*3600)
)

type SalesOrderDeliveryCommitment struct {
	OriginalDeliveryDate       string
	CurrentDeliveryDate        string
	LatestDeliveryChangeID     *int
	PendingDeliveryChangeID    *int
	DeliveryDateRequiresReview bool
	DeliveryChangeCanRequest   bool
	DeliveryChangeOutcome      string
}

type SalesOrderDeliveryChange struct {
	ID                int
	LineID            int
	Status            string
	PreviousDate      *time.Time
	NewDate           time.Time
	RequestedQuantity decimal.Decimal
	ReviewedQuantity  *decimal.Decimal
	Reason            string
	CustomerEvidence  string
	RequestedBy       int
	RequestedByName   string
	RequestedAt       time.Time
	ReviewedBy        *int
	ReviewedByName    string
	ReviewedAt        *time.Time
}

type SalesDeliveryChangeRequest struct {
	OrderID             int
	LineID              int
	ActorID             int
	ExpectedCurrentDate string
	ExpectedQuantity    decimal.Decimal
	NewDate             string
	Reason              string
	CustomerEvidence    string
	RequestKey          string
}

type SalesDeliveryChangeReview struct {
	OrderID          int
	LineID           int
	ChangeID         int
	ActorID          int
	ExpectedQuantity decimal.Decimal
	ExpectedOutcome  string
}

type SalesDeliveryChangeResult struct {
	Change *SalesOrderDeliveryChange
	Line   *SalesOrderItem
}

type SalesOrderDeliveryChangeRepo interface {
	ListSalesOrderDeliveryChanges(context.Context, int, int, int, int) ([]*SalesOrderDeliveryChange, *SalesOrderItem, int, error)
	RequestSalesOrderDeliveryChange(context.Context, SalesDeliveryChangeRequest, time.Time) (*SalesDeliveryChangeResult, error)
	ReviewSalesOrderDeliveryChange(context.Context, SalesDeliveryChangeReview) (*SalesDeliveryChangeResult, error)
}

func SalesDeliveryDate(value *time.Time) string {
	if value == nil {
		return ""
	}
	return value.In(salesDeliveryDateZone).Format(time.DateOnly)
}

func (uc *SalesOrderUsecase) ListSalesOrderDeliveryChanges(ctx context.Context, orderID, lineID, limit, offset int) ([]*SalesOrderDeliveryChange, *SalesOrderItem, int, error) {
	repo, ok := uc.repo.(SalesOrderDeliveryChangeRepo)
	if !ok || orderID <= 0 || lineID <= 0 || limit <= 0 || limit > 50 || offset < 0 {
		return nil, nil, 0, ErrBadParam
	}
	return repo.ListSalesOrderDeliveryChanges(ctx, orderID, lineID, limit, offset)
}

func (uc *SalesOrderUsecase) RequestSalesOrderDeliveryChange(ctx context.Context, in SalesDeliveryChangeRequest) (*SalesDeliveryChangeResult, error) {
	repo, ok := uc.repo.(SalesOrderDeliveryChangeRepo)
	in.Reason = strings.TrimSpace(in.Reason)
	in.CustomerEvidence = strings.TrimSpace(in.CustomerEvidence)
	in.RequestKey = strings.TrimSpace(in.RequestKey)
	if !ok || in.OrderID <= 0 || in.LineID <= 0 || in.ActorID <= 0 ||
		!in.ExpectedQuantity.IsPositive() || in.RequestKey == "" || len(in.RequestKey) > 128 ||
		!validSalesDeliveryChangeText(in.Reason, SalesDeliveryReasonMaxCharacters) ||
		!validSalesDeliveryChangeText(in.CustomerEvidence, SalesDeliveryEvidenceMaxCharacters) {
		return nil, ErrBadParam
	}
	date, err := time.ParseInLocation(time.DateOnly, in.NewDate, salesDeliveryDateZone)
	if err != nil || date.Year() == 0 {
		return nil, ErrBadParam
	}
	if in.ExpectedCurrentDate != "" {
		if _, err := time.ParseInLocation(time.DateOnly, in.ExpectedCurrentDate, salesDeliveryDateZone); err != nil {
			return nil, ErrBadParam
		}
	}
	return repo.RequestSalesOrderDeliveryChange(ctx, in, date)
}

func validSalesDeliveryChangeText(text string, limit int) bool {
	return text != "" && utf8.ValidString(text) && !strings.ContainsRune(text, 0) && utf8.RuneCountInString(text) <= limit
}

func (uc *SalesOrderUsecase) ReviewSalesOrderDeliveryChange(ctx context.Context, in SalesDeliveryChangeReview) (*SalesDeliveryChangeResult, error) {
	repo, ok := uc.repo.(SalesOrderDeliveryChangeRepo)
	if !ok || in.OrderID <= 0 || in.LineID <= 0 || in.ChangeID <= 0 || in.ActorID <= 0 || in.ExpectedQuantity.IsNegative() {
		return nil, ErrBadParam
	}
	switch in.ExpectedOutcome {
	case SalesDeliveryChangeConfirmed, SalesDeliveryChangeNoRemainder, SalesDeliveryChangeSourceClosed, SalesDeliveryChangeQuantityReopened:
		return repo.ReviewSalesOrderDeliveryChange(ctx, in)
	default:
		return nil, ErrBadParam
	}
}
