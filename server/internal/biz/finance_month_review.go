package biz

import (
	"context"
	"encoding/hex"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	MonthSettlement = "settlement"
	MonthCash       = "cash"
)

type MonthReviewQuery struct {
	Period, Item      string
	Actor             int
	From, Until, AsOf time.Time
	Save              *MonthReviewCommand
}

type MonthReviewCommand struct {
	Actor, Revision  int
	Action           string
	Input            MonthInput
	Basis, Note, Key string
}

type MonthReviewRecord struct {
	Evidence  *MonthEvidence `json:"evidence"`
	Revision  int            `json:"revision"`
	Confirmed bool           `json:"confirmed"`
	Note      string         `json:"note"`
	Actor     string         `json:"actor"`
	SavedAt   time.Time      `json:"saved_at"`
	Counts    map[string]int `json:"counts"`
}

type FinanceMonthReview struct {
	LaterPayments []MonthLine         `json:"later_payments,omitempty"`
	Lines         []MonthLine         `json:"lines"`
	Submitted     bool                `json:"submitted"`
	CanApprove    bool                `json:"can_approve"`
	OpenPeriods   []string            `json:"open_periods"`
	Period        string              `json:"period"`
	Item          string              `json:"item"`
	Basis         string              `json:"basis"`
	Revision      int                 `json:"revision"`
	Counts        map[string]int      `json:"counts"`
	Changed       bool                `json:"changed"`
	Confirmed     bool                `json:"confirmed"`
	CanConfirm    bool                `json:"can_confirm"`
	History       []MonthReviewRecord `json:"history"`
}

type FinanceMonthRepo interface {
	MonthReview(context.Context, MonthReviewQuery) (*FinanceMonthReview, error)
}

func (uc *FinanceFactUsecase) MonthReview(ctx context.Context, q MonthReviewQuery) (*FinanceMonthReview, error) {
	repo, ok := uc.repo.(FinanceMonthRepo)
	from, until, err := CostMonth(q.Period)
	if !ok || err != nil || !MonthItemValid(q.Item) {
		return nil, ErrBadParam
	}
	q.AsOf = time.Now()
	q.From = from.UTC()
	q.Until = until.UTC()
	if in := q.Save; in != nil {
		switch in.Action {
		case ReviewApprove, ReviewReturn:
			if len(in.Input.Bank)+len(in.Input.Entries)+len(in.Input.Statements) != 0 {
				return nil, ErrBadParam
			}
		case ReviewDraft, ReviewSubmit:
			if err := in.Input.Normalize(q.Item); err != nil {
				return nil, err
			}
		default:
			return nil, ErrBadParam
		}
		in.Note = strings.TrimSpace(in.Note)
		in.Key = strings.TrimSpace(in.Key)
		if _, err := hex.DecodeString(in.Basis); err != nil || len(in.Basis) != 64 || in.Actor <= 0 || in.Revision < 0 || in.Key == "" || len(in.Key) > 128 || in.Note == "" || utf8.RuneCountInString(in.Note) > 255 {
			return nil, ErrBadParam
		}
	}
	return repo.MonthReview(ctx, q)
}
