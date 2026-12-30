package data

import (
	"context"
	"errors"
	"fmt"
	"github.com/go-kratos/kratos/v2/log"
	"io"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/shopspring/decimal"
	"server/internal/biz"
)

func TestFinanceMonthReviewLifecycle(t *testing.T) {
	data, c := openInventoryRepoTestData(t, "finance_month_review")
	ctx := context.Background()
	uc := biz.NewFinanceFactUsecase(&operationalFactRepo{data: data})
	actor := c.AdminUser.Create().SetUsername("month-review").SetPasswordHash("test-password-hash").SaveX(ctx)
	checker := c.AdminUser.Create().SetUsername("month-check").SetPasswordHash("test-password-hash").SaveX(ctx)
	customer := c.Customer.Create().SetCode("month-review").SetName("模拟月末客户").SaveX(ctx)
	get := func(period, item string) *biz.FinanceMonthReview {
		t.Helper()
		out, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: period, Item: item})
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	input := biz.MonthInput{Statements: []biz.StatementControl{{Account: "模拟账户", Currency: "CNY", Ref: "无发生", Count: "0", Income: "0", Expense: "0"}}, Entries: []biz.MonthEntry{{Key: "statement", Ref: "流水清单"}, {Key: "receipt", Ref: "接收回执"}}}
	save := func(v *biz.FinanceMonthReview, key, note, action string, user int, want error) *biz.FinanceMonthReview {
		t.Helper()
		record := biz.MonthInput{}
		if action == biz.ReviewSubmit || action == biz.ReviewDraft {
			record = input
		}
		out, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: v.Period, Item: v.Item, Actor: user, Save: &biz.MonthReviewCommand{Actor: user, Key: key, Note: note, Revision: v.Revision, Basis: v.Basis, Action: action, Input: record}})
		if !errors.Is(err, want) {
			t.Fatalf("%s got %v want %v", key, err, want)
		}
		return out
	}
	const month = "2025-09"
	cash := get(month, biz.MonthCash)
	for _, name := range []string{biz.MonthCost, biz.MonthSupply, biz.MonthHandoff} {
		v := get(month, name)
		if v.Confirmed || (name == biz.MonthHandoff && v.CanConfirm) {
			t.Fatal(v)
		}
	}
	if cash.Confirmed || !cash.CanConfirm || cash.Revision != 0 {
		t.Fatal(cash)
	}
	if _, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: "2025-13", Item: biz.MonthCash}); !errors.Is(err, biz.ErrBadParam) {
		t.Fatal(err)
	}
	save(get("9998-01", biz.MonthCash), "future", "未到月份", biz.ReviewSubmit, actor.ID, biz.ErrBadParam)
	save(cash, "empty", " ", biz.ReviewSubmit, actor.ID, biz.ErrBadParam)
	first := save(cash, "one", "模拟交接单 01", biz.ReviewSubmit, actor.ID, nil)
	if first.Confirmed || !first.Submitted || first.Revision != 1 || first.History[0].Actor != actor.Username {
		t.Fatal(first)
	}
	save(cash, "one", "其他依据", biz.ReviewSubmit, actor.ID, biz.ErrIdempotencyConflict)
	save(cash, "second", "版本过期", biz.ReviewSubmit, actor.ID, biz.ErrOperationalFactVersionConflict)
	save(first, "self", "同人复核", biz.ReviewApprove, actor.ID, biz.ErrForbidden)
	approved := save(first, "check", "独立复核", biz.ReviewApprove, checker.ID, nil)
	if !approved.Confirmed {
		t.Fatal(approved)
	}
	second := save(approved, "reopen", "遗漏对账单", biz.ReviewReturn, actor.ID, nil)
	if second.Confirmed || second.Revision != 3 {
		t.Fatal(second)
	}
	if replay := save(cash, "one", "模拟交接单 01", biz.ReviewSubmit, actor.ID, nil); replay.Revision != 3 || replay.Confirmed {
		t.Fatal(replay)
	}
	verified := save(second, "again", "确认完成", biz.ReviewSubmit, actor.ID, nil)
	verified = save(verified, "check2", "复核", biz.ReviewApprove, checker.ID, nil)
	settlement := get(month, biz.MonthSettlement)
	start, until, _ := biz.CostMonth(month)
	payment := func(no string, at time.Time, posted bool) {
		at = at.UTC()
		p := c.FinancePayment.Create().SetPaymentNo(no).SetDirection(biz.FinancePaymentDirectionReceipt).SetCounterpartyType(biz.FinanceCounterpartyCustomer).SetCounterpartyID(customer.ID).SetAmount(decimal.NewFromInt(10)).SetCurrency("CNY").SetAccountRef("模拟账户").SetEvidenceRef("模拟凭据" + no).SetIdempotencyKey(no).SetIdempotencyPayloadHash(strings.Repeat("a", 64)).SetCreatedBy(actor.ID).SetOccurredAt(at)
		if posted {
			p.SetStatus(biz.FinancePaymentStatusPosted).SetApprovedBy(checker.ID).SetApprovedAt(at).SetPostedBy(actor.ID).SetPostedAt(at)
		}
		p.SaveX(ctx)
	}
	payment("NEXT", until, true)
	if v := get(month, biz.MonthCash); v.Basis != verified.Basis || !v.Confirmed {
		t.Fatal(v)
	}
	payment("OPENING", start.Add(-time.Second), true)
	if v := get(month, biz.MonthCash); v.Confirmed || v.CanConfirm || len(v.OpenPeriods) != 1 || v.OpenPeriods[0] != "2025-08" {
		t.Fatal(v)
	}
	previous := get("2025-08", biz.MonthCash)
	input.Statements[0].Count = "1"
	input.Statements[0].Income = "10"
	input.Bank = []biz.BankLine{{Key: previous.Lines[2].Key, Date: "2025-08-31", Ref: "AUG", Account: "模拟账户", Currency: "CNY", Amount: "10"}}
	previous = save(previous, "prev", "核对补录", biz.ReviewSubmit, actor.ID, nil)
	save(previous, "prev-ok", "复核", biz.ReviewApprove, checker.ID, nil)
	if v := get(month, biz.MonthCash); v.Confirmed || !v.Changed || !v.CanConfirm {
		t.Fatal("old approval resurrected", v)
	}
	input = biz.MonthInput{}
	save(settlement, "old", "过期期初", biz.ReviewSubmit, actor.ID, biz.ErrOperationalFactVersionConflict)
	payment("CURRENT", start, true)
	changed := get(month, biz.MonthCash)
	if changed.Confirmed || !changed.Changed || changed.Counts["RECEIPT"] != 1 {
		t.Fatal(changed)
	}
	save(changed, "missing", "缺少流水", biz.ReviewSubmit, actor.ID, biz.ErrBadParam)
	input = biz.MonthInput{Statements: []biz.StatementControl{{Account: "模拟账户", Currency: "CNY", Ref: "账单", Count: "1", Income: "10", Expense: "0"}}, Entries: []biz.MonthEntry{{Key: "statement", Ref: "流水清单"}, {Key: "receipt", Ref: "接收回执"}}, Bank: []biz.BankLine{{Key: changed.Lines[2].Key, Account: "模拟账户", Currency: "CNY", Amount: "10", Date: "2025-09-01", Ref: "银行001"}}}
	saved := save(changed, "new", "核实补录", biz.ReviewSubmit, actor.ID, nil)
	saved = save(saved, "check3", "复核", biz.ReviewApprove, checker.ID, nil)
	if !saved.Confirmed || saved.Changed || len(saved.History) != 7 {
		t.Fatal(saved)
	}
	nextCash := get("2025-10", biz.MonthCash)
	input.Bank[0].Key = nextCash.Lines[2].Key
	input.Bank[0].Date = "2025-10-02"
	save(nextCash, "reuse", "重复占用流水", biz.ReviewSubmit, actor.ID, biz.ErrBadParam)
	input.Bank[0].Ref = "另一笔"
	input.Bank[0].Date = "2025-11-01"
	save(nextCash, "no-explanation", "跨月无凭据", biz.ReviewSubmit, actor.ID, biz.ErrBadParam)
	input.Statements[0].Count = "0"
	input.Statements[0].Income = "0"
	input.Bank[0].Resolution = "未达项跟踪表 A"
	sent := save(nextCash, "arrived", "跨月到账", biz.ReviewSubmit, actor.ID, nil)
	save(sent, "arrived-approved", "核准跨月", biz.ReviewApprove, checker.ID, nil)
	nov := get("2025-11", biz.MonthCash)
	input.Bank = nil
	save(nov, "ignored-carry", "漏前期转入", biz.ReviewSubmit, actor.ID, biz.ErrBadParam)
	input.Statements[0].Count = "1"
	input.Statements[0].Income = "10"
	nov = save(nov, "nov", "核对转入", biz.ReviewSubmit, actor.ID, nil)
	if !save(nov, "nov-approved", "无差异", biz.ReviewApprove, checker.ID, nil).Confirmed {
		t.Fatal("carry unresolved")
	}
	missed, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: "2025-12", Item: biz.MonthHandoff})
	if err != nil || !slices.Contains(missed.OpenPeriods, "2025-11") {
		t.Fatal("missing carry-only handoff", missed, err)
	}
	payment("DRAFT", start.Add(time.Hour), false)
	input = biz.MonthInput{}
	for _, item := range []string{biz.MonthSettlement, biz.MonthCash} {
		open := get(month, item)
		if open.CanConfirm || open.Confirmed || open.Counts["pending_payment"] != 1 {
			t.Fatal(open)
		}
		save(open, item, "有未办单", biz.ReviewSubmit, actor.ID, biz.ErrBadParam)
	}
}

func TestFinanceMonthReviewIndependentHandoff(t *testing.T) {
	data, c := openInventoryRepoTestData(t, "finance_handoff")
	ctx := context.Background()
	uc := biz.NewFinanceFactUsecase(&operationalFactRepo{data: data})
	a := c.AdminUser.Create().SetUsername("preparer").SetPasswordHash("test-password-hash").SaveX(ctx)
	b := c.AdminUser.Create().SetUsername("controller").SetPasswordHash("test-password-hash").SaveX(ctx)
	read := func(item string) *biz.FinanceMonthReview {
		t.Helper()
		out, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Item: item, Period: "2025-11", Actor: a.ID})
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	save := func(v *biz.FinanceMonthReview, user int, action string) *biz.FinanceMonthReview {
		t.Helper()
		input := biz.MonthInput{}
		if action == biz.ReviewSubmit {
			if v.Item == biz.MonthCash {
				input.Statements = []biz.StatementControl{{Account: "日记账", Currency: "CNY", Ref: "零", Count: "0", Income: "0", Expense: "0"}}
			}
			for _, l := range v.Lines {
				if l.Kind == "reference" {
					input.Entries = append(input.Entries, biz.MonthEntry{Key: l.Key, Ref: l.Title + "模拟编号"})
				}
			}
		}
		out, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Item: v.Item, Period: v.Period, Actor: user, Save: &biz.MonthReviewCommand{Actor: user, Action: action, Key: v.Item + "-" + action, Note: "无业务已核查", Input: input, Revision: v.Revision, Basis: v.Basis}})
		if err != nil {
			t.Fatalf("%s %s %v", v.Item, action, err)
		}
		return out
	}
	for _, item := range []string{biz.MonthSettlement, biz.MonthSupply, biz.MonthCost, biz.MonthCash, biz.MonthHandoff} {
		v := read(item)
		if !v.CanConfirm || v.Confirmed {
			t.Fatalf("%s %+v", item, v)
		}
		submitted := save(v, a.ID, biz.ReviewSubmit)
		if !submitted.Submitted || submitted.CanApprove {
			t.Fatal(submitted)
		}
		if !save(submitted, b.ID, biz.ReviewApprove).Confirmed {
			t.Fatal("approval lost")
		}
	}
	if !read(biz.MonthHandoff).Confirmed {
		t.Fatal("handoff missing")
	}
	save(read(biz.MonthCash), b.ID, biz.ReviewReturn)
	v := read(biz.MonthHandoff)
	if v.Confirmed || !v.Changed || v.CanConfirm {
		t.Fatal(v)
	}
	next, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: "2025-12", Item: biz.MonthCash})
	if err != nil || next.CanConfirm || len(next.OpenPeriods) != 1 {
		t.Fatal(next, err)
	}
}

func TestFinanceMonthReviewCostCoverage(t *testing.T) {
	ctx := context.Background()
	f, warehouse, lot, facts := openProductionMaterialIssueFixture(t, "month-cost-review")
	a := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-CYCLE-01", "cycle-test")
	uc := biz.NewFinanceFactUsecase(&operationalFactRepo{data: f.data})
	period := a.Order.ReleasedAt.In(time.FixedZone("CST", 28800)).Format("2006-01")
	check := func(blocked bool) {
		t.Helper()
		out, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: period, Item: biz.MonthCost})
		if err != nil {
			t.Fatal(err)
		}
		for _, line := range out.Lines {
			if strings.Contains(line.Title, "MO-CYCLE-01") {
				if (line.Kind == "stop") != blocked {
					t.Fatal(line)
				}
				return
			}
		}
		t.Fatal("order omitted")
	}
	check(true)
	q := biz.CostQuery{Actor: f.actorID, OrderID: a.Order.ID, Period: period, Input: &biz.CostInput{Labor: "0", Overhead: "0", Closing: "0"}}
	preview, err := f.uc.Costs(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	q.Save = true
	q.Key = "cycle-cost"
	q.Basis = preview[0].Basis
	if _, err = f.uc.Costs(ctx, q); err != nil {
		t.Fatal(err)
	}
	check(false)
	in := productionMaterialIssueInput("CYCLE-ISSUE", "cycle-issue", a.Order.ID, a.Items[0].ID, a.MaterialRequirements[0].ID, warehouse, lot, decimal.NewFromInt(2))
	in.OccurredAt = *a.Order.ReleasedAt
	issue, err := facts.CreateProductionMaterialIssueFromOrder(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	posted, err := facts.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, ""))
	if err != nil {
		t.Fatal(err)
	}
	check(true)
	saveLot := func(key string) biz.ProductionCost {
		t.Helper()
		current := biz.CostQuery{Actor: f.actorID, OrderID: a.Order.ID, Period: period, Input: &biz.CostInput{Labor: "0", Overhead: "0", Closing: "10", ClosingSource: "盘点"}}
		rows, err := f.uc.Costs(ctx, current)
		if err != nil || len(rows[0].Rows) != 1 {
			t.Fatal(rows, err)
		}
		current.Input.Materials = map[string]biz.CostConfirmation{rows[0].Rows[0].Key: {Price: "5", PriceSource: "模拟计价", Remaining: "0"}}
		current.Key = key
		current.Save = true
		current.Basis = rows[0].Basis
		current.Revision = rows[0].Revision
		res, err := f.uc.Costs(ctx, current)
		if err != nil || res[0].Total == nil {
			t.Fatal(res, err)
		}
		return res[0]
	}
	original := saveLot("first-lot")
	check(false)
	before, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: period, Item: biz.MonthCost})
	if err != nil {
		t.Fatal(err)
	}
	inv := biz.NewInventoryUsecase(NewInventoryRepo(f.data, log.NewStdLogger(io.Discard)))
	other := createTestInventoryLot(t, ctx, inv, biz.InventorySubjectMaterial, f.materialID, "REPLACE-LOT")
	if _, err = inv.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID, WarehouseID: warehouse, LotID: &other.ID, UnitID: f.unitID, TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: decimal.NewFromInt(2), SourceType: "TEST_PRODUCTION_MATERIAL_ISSUE", IdempotencyKey: "replacement-opening", OccurredAt: *a.Order.ReleasedAt}); err != nil {
		t.Fatal(err)
	}
	if _, err = facts.CancelPostedProductionFact(ctx, operationalFactStatusMutation(posted.ID, posted.Version, f.actorID, "换批")); err != nil {
		t.Fatal(err)
	}
	second := productionMaterialIssueInput("CYCLE-ALT", "cycle-alt", a.Order.ID, a.Items[0].ID, a.MaterialRequirements[0].ID, warehouse, other.ID, decimal.NewFromInt(2))
	second.OccurredAt = *a.Order.ReleasedAt
	replacement, err := facts.CreateProductionMaterialIssueFromOrder(ctx, second)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(replacement.ID, replacement.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}
	check(true)
	next := saveLot("second-lot")
	if !next.Total.Equal(*original.Total) || original.Rows[0].Key == next.Rows[0].Key {
		t.Fatal("lot substitution not exercised")
	}
	check(false)
	after, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: period, Item: biz.MonthCost})
	if err != nil || before.Basis == after.Basis {
		t.Fatal("same amount retained old approval", after, err)
	}

}

func TestFinanceMonthReviewMissingSources(t *testing.T) {
	data, c := openInventoryRepoTestData(t, "month-missing")
	ctx := context.Background()
	customer := c.Customer.Create().SetCode("MONTH-AR").SetName("模拟月末客户").SaveX(ctx)
	repo, shipment, actor := createShippedShipmentForFinanceFactFixture(t, ctx, data, c, customer, "MONTH-MISSING", 120)
	uc := biz.NewFinanceFactUsecase(repo)
	read := func(item string) *biz.FinanceMonthReview {
		t.Helper()
		v, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: time.Now().In(time.FixedZone("CST", 28800)).Format("2006-01"), Item: item})
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	before := read(biz.MonthSupply)
	if before.CanConfirm || len(before.Lines) == 0 {
		t.Fatal(before)
	}
	d := createReceivableViaProcessCommandForTest(t, ctx, data, repo, shipment, actor.ID, "MONTH-AR", "month-ar")
	if _, err := repo.PostFinanceFact(ctx, operationalFactStatusMutation(d.ID, d.Version, actor.ID, "")); err != nil {
		t.Fatal(err)
	}
	after := read(biz.MonthSupply)
	if before.Basis == after.Basis || !after.CanConfirm {
		t.Fatal(after)
	}
	checker := c.AdminUser.Create().SetUsername("invoice-review").SetPasswordHash("test-password-hash").SaveX(ctx)
	if len(after.Lines) != 1 || after.Lines[0].Kind != "difference" {
		t.Fatal(after)
	}
	deferred := biz.MonthInput{Entries: []biz.MonthEntry{{Key: after.Lines[0].Key, Ref: "开票约定", Decision: "defer", Resolution: "下月开票"}}}
	send := func(v *biz.FinanceMonthReview, action string, id int, input biz.MonthInput) *biz.FinanceMonthReview {
		t.Helper()
		entry, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: v.Period, Item: v.Item, Actor: id, Save: &biz.MonthReviewCommand{Action: action, Revision: v.Revision, Key: fmt.Sprintf("invoice-%s-%d", action, v.Revision), Basis: v.Basis, Note: "模拟延期", Actor: id, Input: input}})
		if err != nil {
			t.Fatal(err)
		}
		return entry
	}
	submitted := send(after, biz.ReviewSubmit, actor.ID, deferred)
	verified := send(submitted, biz.ReviewApprove, checker.ID, biz.MonthInput{})
	if !verified.Confirmed {
		t.Fatal(verified)
	}
	_, next, _ := biz.CostMonth(after.Period)
	follow, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: next.Format("2006-01"), Item: biz.MonthSupply})
	if err != nil || len(follow.Lines) != 1 || follow.Lines[0].Kind != "followup" || len(follow.Problems(biz.MonthInput{})) == 0 {
		t.Fatal(follow, err)
	}
	resolved := biz.MonthInput{Entries: []biz.MonthEntry{{Key: follow.Lines[0].Key, Decision: "corrected", Ref: "更正记录", Resolution: "已补票"}}}
	if len(follow.Problems(resolved)) == 0 {
		t.Fatal(follow.Problems(resolved))
	}
	resolved.Entries[0].Decision = "accepted"
	if len(follow.Problems(resolved)) != 0 {
		t.Fatal("accepted exception rejected")
	}
	missed, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: next.AddDate(0, 1, 0).Format("2006-01"), Item: biz.MonthHandoff})
	if err != nil || !slices.Contains(missed.OpenPeriods, follow.Period) {
		t.Fatal("missing deferred-only handoff", missed, err)
	}
	invoice, err := uc.CreateInvoiceFromShipment(ctx, &biz.FinanceFactFromShipmentCreate{FactNo: "INV-MONTH", ShipmentID: shipment.ID, IdempotencyKey: "inv-month", InvoiceCategory: stringPointer(biz.FinanceInvoiceCategoryVATSpecial13)})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = repo.PostFinanceFact(ctx, operationalFactStatusMutation(invoice.ID, invoice.Version, actor.ID, "")); err != nil {
		t.Fatal(err)
	}
	refreshed := read(biz.MonthSupply)
	if refreshed.Confirmed || !refreshed.Changed || len(refreshed.Lines) != 0 {
		t.Fatal("invoicing must supersede the original discrepancy", refreshed)
	}
	rechecked := send(refreshed, biz.ReviewSubmit, actor.ID, biz.MonthInput{})
	if !send(rechecked, biz.ReviewApprove, checker.ID, biz.MonthInput{}).Confirmed {
		t.Fatal("cannot close after actual invoicing")
	}
	cleared, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: next.Format("2006-01"), Item: biz.MonthSupply})
	if err != nil || len(cleared.Lines) != 0 {
		t.Fatal("stale deferral after actual invoicing", cleared, err)
	}
	settlement := read(biz.MonthSettlement)
	if settlement.CanConfirm || len(settlement.Lines) != 3 || settlement.Lines[0].Kind != "stop" || settlement.Lines[1].Kind != "stop" || settlement.Lines[2].Amount != "120" {
		t.Fatal(settlement)
	}
}

func TestFinanceMonthReviewConcurrentPostgres(t *testing.T) {
	data, c := openPurchaseReceiptPostgresTestData(t)
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	uc := biz.NewFinanceFactUsecase(&operationalFactRepo{data: data})
	suffix := postgresTestSuffix()
	a := c.AdminUser.Create().SetUsername("prep-" + suffix).SetPasswordHash("test-password-hash").SaveX(ctx)
	b := c.AdminUser.Create().SetUsername("check-" + suffix).SetPasswordHash("test-password-hash").SaveX(ctx)
	period := "2001-01"
	read := func(item string) *biz.FinanceMonthReview {
		t.Helper()
		out, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: period, Item: item, Actor: a.ID})
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	write := func(v *biz.FinanceMonthReview, actor int, action string) (*biz.FinanceMonthReview, error) {
		in := biz.MonthInput{}
		if action == biz.ReviewSubmit {
			for _, l := range v.Lines {
				if l.Kind == "reference" {
					in.Entries = append(in.Entries, biz.MonthEntry{Key: l.Key, Ref: "模拟" + l.Key})
				}
			}
			if v.Item == biz.MonthCash {
				in.Statements = []biz.StatementControl{{Account: "现金", Ref: "日记账", Currency: "CNY", Count: "0", Income: "0", Expense: "0"}}
			}
		}
		return uc.MonthReview(ctx, biz.MonthReviewQuery{Period: period, Item: v.Item, Actor: actor, Save: &biz.MonthReviewCommand{Actor: actor, Key: suffix + v.Item + action, Action: action, Note: "模拟交接", Input: in, Revision: v.Revision, Basis: v.Basis}})
	}
	for _, item := range []string{biz.MonthCash, biz.MonthCost, biz.MonthSettlement, biz.MonthSupply, biz.MonthHandoff} {
		v, err := write(read(item), a.ID, biz.ReviewSubmit)
		if err != nil {
			t.Fatalf("%s submit: %v", item, err)
		}
		if item != biz.MonthHandoff {
			if _, err = write(v, b.ID, biz.ReviewApprove); err != nil {
				t.Fatal(err)
			}
		}
	}
	h, cash := read(biz.MonthHandoff), read(biz.MonthCash)
	// 排定两个真实写事务的次序：退回先等锁，旧汇交随后。释放后汇交必须读到退回版本。
	lock, err := data.sqldb.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = lock.Rollback() }()
	if _, err = lock.ExecContext(ctx, "LOCK TABLE finance_month_reviews IN SHARE ROW EXCLUSIVE MODE"); err != nil {
		t.Fatal(err)
	}
	wait := func(n int) {
		t.Helper()
		for {
			var count int
			if err := data.sqldb.QueryRowContext(ctx, "SELECT COUNT(*) FROM pg_locks WHERE relation='finance_month_reviews'::regclass AND mode='ShareRowExclusiveLock' AND NOT granted").Scan(&count); err != nil {
				t.Fatal(err)
			}
			if count >= n {
				return
			}
			time.Sleep(time.Millisecond * 10)
		}
	}
	undo := make(chan error, 1)
	confirm := make(chan error, 1)
	go func() { _, e := write(cash, b.ID, biz.ReviewReturn); undo <- e }()
	wait(1)
	go func() { _, e := write(h, b.ID, biz.ReviewApprove); confirm <- e }()
	wait(2)
	if err = lock.Commit(); err != nil {
		t.Fatal(err)
	}
	if e := <-undo; e != nil {
		t.Fatal(e)
	}
	if e := <-confirm; !errors.Is(e, biz.ErrOperationalFactVersionConflict) {
		t.Fatalf("stale concurrent approval: %v", e)
	}
	if v := read(biz.MonthHandoff); v.Confirmed || !v.Changed || v.Revision != h.Revision {
		t.Fatalf("stale handoff: %+v", v)
	}
}

func TestFinanceMonthReviewWholeInvoice(t *testing.T) {
	f := openProductionWIPQualityTestFixture(t, "month-invoice")
	ctx := f.ctx
	fixture := createInventoryTestFixtures(t, ctx, f.client)
	source := createApprovedPurchaseOrderItemForReceiptTest(t, ctx, f.client, fixture, "TICKET", decimal.NewFromInt(100))
	f.client.PurchaseOrderItem.UpdateOneID(source.ID).SetUnitPrice(decimal.NewFromInt(5)).SetAmount(decimal.NewFromInt(500)).SaveX(ctx)
	for _, id := range []string{"A", "B"} {
		receipt, err := f.uc.CreatePurchaseReceiptFromPurchaseOrder(ctx, &biz.PurchaseReceiptFromPurchaseOrderCreate{PurchaseOrderID: source.PurchaseOrderID, ReceiptNo: "PR-CHECK-" + id, ReceivedAt: time.Now(), IdempotencyKey: "ticket-order-" + id, Lines: []biz.PurchaseReceiptOrderLine{{PurchaseOrderItemID: source.ID, WarehouseID: fixture.warehouseID, Quantity: decimal.NewFromInt(50), LotNo: stringPtr("TICKET-LOT-" + id)}}})
		if err != nil {
			t.Fatal(err)
		}
		passAllPurchaseReceiptQualityInspections(t, ctx, f.uc, receipt.ID)
		posted, err := f.uc.PostPurchaseReceipt(ctx, receipt.ID)
		if err != nil {
			t.Fatal(err)
		}
		_, err = f.uc.CheckPurchaseInvoice(ctx, receipt.ID, biz.WarehouseDataScope{Mode: biz.DataScopeModeAll}, f.actorID, 0, &biz.PurchaseInvoiceInput{SupplierName: posted.SupplierName, Currency: "CNY", IdempotencyKey: "inv-" + id, Items: []*biz.InvoiceAllocation{{ReceiptItemID: posted.Items[0].ID, InvoiceNo: "ONE-TICKET", Quantity: decimal.NewFromInt(50), UnitPrice: decimal.NewFromInt(5), Amount: decimal.NewFromInt(250)}}})
		if err != nil {
			t.Fatal(err)
		}
	}
	out, err := biz.NewFinanceFactUsecase(&operationalFactRepo{data: f.data}).MonthReview(ctx, biz.MonthReviewQuery{Period: time.Now().In(time.FixedZone("CST", 28800)).Format("2006-01"), Item: biz.MonthSupply})
	if err != nil {
		t.Fatal(err)
	}
	invoice := biz.FinanceMonthReview{}
	var entry biz.MonthInput
	for _, l := range out.Lines {
		if l.Kind != "invoice" {
			continue
		}
		invoice.Lines = append(invoice.Lines, l)
		if l.Amount != "500" && l.Amount != "100" {
			t.Fatal(l)
		}
		entry.Entries = append(entry.Entries, biz.MonthEntry{Key: l.Key, Ref: "票面原件", Amount: l.Amount})
	}
	if len(invoice.Lines) != 2 || len(invoice.Problems(entry)) != 0 {
		t.Fatal(invoice, entry)
	}
	for i := range entry.Entries {
		if entry.Entries[i].Amount == "100" {
			entry.Entries[i].Amount = "50"
		} else {
			entry.Entries[i].Amount = "250"
		}
	}
	if len(invoice.Problems(entry)) != 2 {
		t.Fatal("duplicated invoice allocation accepted")
	}
}

func TestFinanceMonthReviewClosedBalance(t *testing.T) {
	v := biz.ProductionCost{Input: biz.CostInput{Closing: "100"}}
	if !remainingCost(v) {
		t.Fatal("closed order with WIP")
	}
	v.Input.Closing = "0"
	v.Input.Materials = map[string]biz.CostConfirmation{"lot": {Remaining: "0.01"}}
	if !remainingCost(v) {
		t.Fatal("closed order with leftovers")
	}
	v.Input.Materials = nil
	if remainingCost(v) {
		t.Fatal("zero ending balance")
	}
}

func TestFinanceMonthReviewBankFirst(t *testing.T) {
	data, c := openInventoryRepoTestData(t, "bank-first")
	ctx := context.Background()
	uc := biz.NewFinanceFactUsecase(&operationalFactRepo{data: data})
	a := c.AdminUser.Create().SetUsername("bank-entry").SetPasswordHash("test-password-hash").SaveX(ctx)
	b := c.AdminUser.Create().SetUsername("bank-approval").SetPasswordHash("test-password-hash").SaveX(ctx)
	customer := c.Customer.Create().SetCode("BANK-FIRST").SetName("模拟提前到账").SaveX(ctx)
	at, _, _ := biz.CostMonth("2025-10")
	c.FinancePayment.Create().SetPaymentNo("BANK-FIRST").SetDirection(biz.FinancePaymentDirectionReceipt).SetCounterpartyType(biz.FinanceCounterpartyCustomer).SetCounterpartyID(customer.ID).SetAmount(decimal.NewFromInt(100)).SetCurrency("CNY").SetAccountRef("户一").SetEvidenceRef("凭证").SetIdempotencyKey("bank-first").SetIdempotencyPayloadHash(strings.Repeat("a", 64)).SetCreatedBy(a.ID).SetOccurredAt(at).SetStatus(biz.FinancePaymentStatusPosted).SetApprovedBy(b.ID).SetApprovedAt(at).SetPostedBy(a.ID).SetPostedAt(at).SaveX(ctx)
	for _, m := range []string{"2025-09", "2025-10"} {
		q := biz.MonthReviewQuery{Period: m, Item: biz.MonthCash, Actor: a.ID}
		v, err := uc.MonthReview(ctx, q)
		if err != nil {
			t.Fatal(err)
		}
		input := biz.MonthInput{Entries: []biz.MonthEntry{{Key: "statement", Ref: m}, {Key: "receipt", Ref: m}}, Statements: []biz.StatementControl{{Account: "户一", Currency: "CNY", Count: "0", Income: "0", Expense: "0", Ref: m}}}
		if m == "2025-09" {
			if len(v.LaterPayments) != 1 {
				t.Fatal(v)
			}
			input.Bank = []biz.BankLine{{Key: v.LaterPayments[0].Key, Ref: "提前到账", Account: "户一", Currency: "CNY", Amount: "100", Date: "2025-09-30", Resolution: "10月补记"}}
			input.Statements[0].Count = "1"
			input.Statements[0].Income = "100"
		} else if len(v.Lines) != 3 || v.Lines[2].Kind != "account" {
			t.Fatal("earlier bank match not carried", v)
		}
		for _, action := range []string{biz.ReviewSubmit, biz.ReviewApprove} {
			if action == biz.ReviewApprove {
				input = biz.MonthInput{}
				q.Actor = b.ID
			}
			q.Save = &biz.MonthReviewCommand{Actor: q.Actor, Action: action, Revision: v.Revision, Basis: v.Basis, Key: m + action, Note: "核实跨期", Input: input}
			v, err = uc.MonthReview(ctx, q)
			if err != nil {
				t.Fatal(m, action, err)
			}
		}
		if !v.Confirmed {
			t.Fatal(m, v)
		}
	}
	read := func(period, item string) *biz.FinanceMonthReview {
		t.Helper()
		v, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: period, Item: item, Actor: a.ID})
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	finish := func(period, item string) {
		t.Helper()
		v := read(period, item)
		if !v.CanConfirm {
			t.Fatalf("%s %s unexpectedly blocked: %+v", period, item, v)
		}
		input := biz.MonthInput{}
		for _, l := range v.Lines {
			if l.Kind == "balance" || l.Kind == "reference" {
				input.Entries = append(input.Entries, biz.MonthEntry{Key: l.Key, Amount: l.Amount, Ref: "核对凭证"})
			}
		}
		for _, action := range []string{biz.ReviewSubmit, biz.ReviewApprove} {
			id := a.ID
			if action == biz.ReviewApprove {
				id = b.ID
				input = biz.MonthInput{}
			}
			var err error
			v, err = uc.MonthReview(ctx, biz.MonthReviewQuery{Period: period, Item: item, Actor: id, Save: &biz.MonthReviewCommand{Revision: v.Revision, Basis: v.Basis, Action: action, Actor: id, Note: "模拟办理", Key: period + item + action, Input: input}})
			if err != nil {
				t.Fatal(period, item, err)
			}
		}
		if !v.Confirmed {
			t.Fatal(v)
		}
	}
	for _, period := range []string{"2025-09", "2025-10"} {
		for _, item := range []string{biz.MonthSettlement, biz.MonthSupply, biz.MonthCost} {
			finish(period, item)
		}
		if !read(period, biz.MonthCash).Confirmed {
			t.Fatal("cash must stay approved", period)
		}
	}
	missed := read("2025-10", biz.MonthHandoff)
	if missed.CanConfirm || !slices.Equal(missed.OpenPeriods, []string{"2025-09"}) {
		t.Fatalf("bank-only September missing or empty month included: %+v", missed)
	}
	if _, err := uc.MonthReview(ctx, biz.MonthReviewQuery{Period: missed.Period, Item: missed.Item, Actor: a.ID, Save: &biz.MonthReviewCommand{Actor: a.ID, Note: "尝试跳月", Basis: missed.Basis, Action: biz.ReviewSubmit, Key: "skip", Input: biz.MonthInput{Entries: []biz.MonthEntry{{Key: "ledger", Ref: "凭据"}, {Key: "asset", Ref: "折旧"}, {Key: "tax", Ref: "税务"}}}}}); !errors.Is(err, biz.ErrBadParam) {
		t.Fatal("skipped bank month", err)
	}
	finish("2025-09", biz.MonthHandoff)
	finish("2025-10", biz.MonthHandoff)
	if !read("2025-10", biz.MonthHandoff).Confirmed || len(read("2025-08", biz.MonthHandoff).OpenPeriods) > 0 {
		t.Fatal("handoff did not recover")
	}

}

// 测试时钟只用于进入下一核算期，不更改订单、库存凭证或历史月的时间。
type monthReviewClock struct {
	*operationalFactRepo
	now time.Time
}

func (r *monthReviewClock) MonthReview(ctx context.Context, q biz.MonthReviewQuery) (*biz.FinanceMonthReview, error) {
	q.AsOf = r.now
	return r.operationalFactRepo.MonthReview(ctx, q)
}

func TestFinanceMonthReviewLockedCostRecovery(t *testing.T) {
	ctx := t.Context()
	f, wh, lot, facts := openProductionMaterialIssueFixture(t, "cost-month-cycle")
	a := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-LOCK-CYCLE", "lock-cycle")
	at := *a.Order.ReleasedAt
	first, next, _ := biz.CostMonth(at.In(time.FixedZone("CST", 28800)).Format("2006-01"))
	r := &monthReviewClock{&operationalFactRepo{data: f.data}, at}
	uc := biz.NewFinanceFactUsecase(r)
	checker := f.client.AdminUser.Create().SetUsername("cost-controller").SetPasswordHash("test-password-hash").SaveX(ctx)
	read := func(m time.Time, item string) *biz.FinanceMonthReview {
		t.Helper()
		v, e := uc.MonthReview(ctx, biz.MonthReviewQuery{Item: item, Period: m.Format("2006-01"), Actor: f.actorID})
		if e != nil {
			t.Fatal(e)
		}
		return v
	}
	finish := func(m time.Time) {
		t.Helper()
		for _, item := range []string{biz.MonthCash, biz.MonthSettlement, biz.MonthSupply, biz.MonthCost, biz.MonthHandoff} {
			v := read(m, item)
			if v.Confirmed {
				continue
			}
			if !v.CanConfirm {
				t.Fatalf("%s %s %v", v.Period, item, v.Lines)
			}
			input := biz.MonthInput{}
			for _, l := range v.Lines {
				if l.Kind == "reference" {
					input.Entries = append(input.Entries, biz.MonthEntry{Key: l.Key, Ref: l.Title})
				}
			}
			if item == biz.MonthCash {
				input.Statements = []biz.StatementControl{{Account: "现金", Currency: "CNY", Count: "0", Income: "0", Expense: "0", Ref: "日记账"}}
			}
			for _, action := range []string{biz.ReviewSubmit, biz.ReviewApprove} {
				actor := f.actorID
				if action == biz.ReviewApprove {
					actor = checker.ID
					input = biz.MonthInput{}
				}
				var err error
				v, err = uc.MonthReview(ctx, biz.MonthReviewQuery{Period: v.Period, Item: item, Actor: actor, Save: &biz.MonthReviewCommand{Action: action, Actor: actor, Basis: v.Basis, Revision: v.Revision, Key: fmt.Sprintf("%s-%s-%d", item, v.Period, v.Revision), Note: "模拟核对", Input: input}})
				if err != nil {
					t.Fatal(m, item, action, err)
				}
			}
			if !v.Confirmed {
				t.Fatal(v)
			}
		}
	}
	prior := saveLockedCostMonth(t, f, a.Order.ID, first, "first", "0", nil)
	finish(first)
	r.now = next
	saveLockedCostMonth(t, f, a.Order.ID, next, "next", "0", nil)
	finish(next)
	in := productionMaterialIssueInput("LATE-CYCLE", "late-cycle", a.Order.ID, a.Items[0].ID, a.MaterialRequirements[0].ID, wh, lot, decimal.NewFromInt(3))
	in.OccurredAt = at
	issue, err := facts.CreateProductionMaterialIssueFromOrder(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}
	if read(next, biz.MonthHandoff).Confirmed || read(next, biz.MonthCost).CanConfirm || !read(first, biz.MonthHandoff).Confirmed {
		t.Fatal("wrong frozen or current status")
	}
	q := biz.CostQuery{Actor: f.actorID, OrderID: a.Order.ID, Period: next.Format("2006-01"), Input: &biz.CostInput{Labor: "0", Overhead: "0", Closing: "0"}}
	v, err := f.uc.Costs(ctx, q)
	if err != nil || len(v[0].Rows) != 1 {
		t.Fatal(v, err)
	}
	adjusted := saveLockedCostMonth(t, f, a.Order.ID, next, "adjust", "15", map[string]biz.CostConfirmation{v[0].Rows[0].Key: {Price: "5", PriceSource: "原月凭证"}})
	if adjusted.Total.String() != "15" {
		t.Fatal(adjusted)
	}
	finish(next)
	if !read(next, biz.MonthHandoff).Confirmed {
		t.Fatal("cannot recover handoff")
	}
	later := saveLockedCostMonth(t, f, a.Order.ID, next.AddDate(0, 1, 0), "last", "15", nil)
	if len(later.Rows) > 0 || later.Total.String() != "15" {
		t.Fatal("duplicate", later)
	}
	old, err := f.uc.Costs(ctx, biz.CostQuery{Actor: f.actorID, OrderID: a.Order.ID, Period: prior.Period})
	if err != nil || len(old) != 1 || old[0].Basis != prior.Basis || !old[0].Total.Equal(*prior.Total) {
		t.Fatal(old, err)
	}
}
