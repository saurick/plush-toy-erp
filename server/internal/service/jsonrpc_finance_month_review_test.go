package service

import (
	"context"
	"strings"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/errcode"
)

type monthReviewServiceRepo struct {
	financeReportingServiceRepo
	calls  int
	viewer int
}

func (r *monthReviewServiceRepo) MonthReview(_ context.Context, q biz.MonthReviewQuery) (*biz.FinanceMonthReview, error) {
	r.calls++
	r.viewer = q.Actor
	out := &biz.FinanceMonthReview{Period: q.Period, Item: q.Item, Basis: strings.Repeat("a", 64), CanConfirm: true, Lines: []biz.MonthLine{}, OpenPeriods: []string{}, Counts: map[string]int{"RECEIPT": 1}, History: []biz.MonthReviewRecord{}}
	if in := q.Save; in != nil {
		if in.Actor <= 0 || in.Revision != 0 || in.Basis != out.Basis || in.Action != biz.ReviewDraft || in.Key != "example-cash-review" {
			return nil, biz.ErrBadParam
		}
		out.Revision = 1
		out.Confirmed = false
		out.History = append(out.History, biz.MonthReviewRecord{Confirmed: false, Revision: 1, Evidence: &biz.MonthEvidence{Action: in.Action, Input: in.Input, Lines: []biz.MonthLine{}, Problems: []string{}}, Note: in.Note, Actor: "模拟出纳", SavedAt: time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC), Counts: out.Counts})
	}
	return out, nil
}

func TestFinanceMonthReviewContract(t *testing.T) {
	permissions := []string{biz.PermissionFinanceReportRead, biz.PermissionFinancePaymentRead, biz.PermissionFieldFinanceSettlementRead, biz.PermissionFinanceReconciliationConfirm}
	for i := 0; i <= len(permissions); i++ {
		repo := &monthReviewServiceRepo{}
		d := newOperationalFactJSONRPCTestDataWithRepo(t, workflowJSONRPCAdmin([]string{biz.FinanceRoleKey}, permissions[:i]...), repo)
		call := func(method string, pm map[string]any, code int32) map[string]any {
			t.Helper()
			_, res, err := d.handleOperationalFact(workflowJSONRPCAdminContext(), method, "month", mustJSONRPCStruct(t, pm))
			if err != nil || res.Code != code {
				t.Fatalf("%d %s got %v %v want %d", i, method, res, err, code)
			}
			if code != errcode.OK.Code {
				return nil
			}
			return res.Data.AsMap()["review"].(map[string]any)
		}
		params := map[string]any{"item": "cash", "period": "2026-09"}
		if i < 3 {
			call("get_finance_month_review", params, errcode.PermissionDenied.Code)
			if repo.calls != 0 {
				t.Fatal("unauthorized read")
			}
			continue
		}
		call("get_finance_month_review", map[string]any{"item": "settlement", "period": "2026-09"}, errcode.PermissionDenied.Code)
		out := call("get_finance_month_review", params, errcode.OK.Code)
		if (i == 3) != (repo.viewer == 0) {
			t.Fatalf("read-only caller incorrectly eligible for approval: %d", i)
		}
		if out["confirmed"] != false || out["period"] != params["period"] {
			t.Fatal(out)
		}
		params["action"] = "draft"
		params["input"] = map[string]any{"entries": []any{}, "bank": []any{}}
		params["expected_revision"] = float64(0)
		params["note"] = "模拟交接单 01"
		params["basis"] = out["basis"]
		params["idempotency_key"] = "example-cash-review"
		if i == 3 {
			call("save_finance_month_review", params, errcode.PermissionDenied.Code)
			continue
		}
		result := call("save_finance_month_review", params, errcode.OK.Code)
		if result["confirmed"] != false || result["revision"] != float64(1) || len(result["history"].([]any)) != 1 {
			t.Fatal(result)
		}
		params["actor"] = float64(99)
		call("save_finance_month_review", params, errcode.InvalidParam.Code)
		delete(params, "actor")
		params["note"] = " "
		call("save_finance_month_review", params, errcode.InvalidParam.Code)
		if repo.calls != 2 {
			t.Fatal("invalid write reached repo")
		}
	}
}
