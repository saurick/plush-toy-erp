package biz

import (
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/shopspring/decimal"
)

const (
	MonthSupply   = "supply"
	MonthCost     = "cost"
	MonthHandoff  = "handoff"
	ReviewDraft   = "draft"
	ReviewSubmit  = "submit"
	ReviewApprove = "approve"
	ReviewReturn  = "return"
)

func MonthItemValid(item string) bool {
	switch item {
	case MonthSettlement, MonthCash, MonthSupply, MonthCost, MonthHandoff:
		return true
	}
	return false
}

// Key identifies a source in the server snapshot. The browser never supplies the reference amount.
type MonthLine struct {
	Key      string `json:"key"`
	Kind     string `json:"kind"`
	Title    string `json:"title"`
	Amount   string `json:"amount"`
	Currency string `json:"currency"`
	Account  string `json:"account"`
}
type MonthEntry struct {
	Decision   string `json:"decision"`
	Key        string `json:"key"`
	Ref        string `json:"ref"`
	Amount     string `json:"amount"`
	Resolution string `json:"resolution"`
}
type BankLine struct {
	Resolution string `json:"resolution"`
	Key        string `json:"key"`
	Date       string `json:"date"`
	Ref        string `json:"ref"`
	Amount     string `json:"amount"`
	Currency   string `json:"currency"`
	Account    string `json:"account"`
}
type MonthInput struct {
	Statements []StatementControl `json:"statements"`
	Entries    []MonthEntry       `json:"entries"`
	Bank       []BankLine         `json:"bank"`
}
type MonthReviewIssues struct{ Count int }

func (e *MonthReviewIssues) Error() string {
	return fmt.Sprintf("还有 %d 项未核实，请暂存差异查看明细", e.Count)
}
func (e *MonthReviewIssues) Unwrap() error { return ErrBadParam }

type MonthEvidence struct {
	Action   string      `json:"action"`
	Input    MonthInput  `json:"input"`
	Lines    []MonthLine `json:"lines"`
	Problems []string    `json:"problems"`
}

var reviewAmount = regexp.MustCompile(`^-?[0-9]{1,24}([.][0-9]{1,6})?$`)

func reviewMoney(s, expected string) bool {
	if !reviewAmount.MatchString(s) {
		return false
	}
	a, e := decimal.NewFromString(s)
	b, err := decimal.NewFromString(expected)
	return e == nil && err == nil && a.Equal(b)
}

func (in *MonthInput) Normalize(item string) error {
	if item != MonthCash && len(in.Bank)+len(in.Statements) != 0 {
		return ErrBadParam
	}
	clean := func(fields ...*string) bool {
		for _, f := range fields {
			*f = strings.TrimSpace(*f)
			if utf8.RuneCountInString(*f) > 255 || strings.ContainsRune(*f, 0) {
				return false
			}
		}
		return true
	}
	for i := range in.Statements {
		x := &in.Statements[i]
		if !clean(&x.Account, &x.Currency, &x.Ref, &x.Count, &x.Income, &x.Expense) {
			return ErrBadParam
		}
		x.Currency = strings.ToUpper(x.Currency)
	}
	for i := range in.Entries {
		r := &in.Entries[i]
		if !clean(&r.Key, &r.Ref, &r.Amount, &r.Resolution, &r.Decision) || r.Key == "" {
			return ErrBadParam
		}
	}
	for i := range in.Bank {
		r := &in.Bank[i]
		if !clean(&r.Key, &r.Date, &r.Ref, &r.Currency, &r.Account, &r.Amount, &r.Resolution) {
			return ErrBadParam
		}
	}
	return nil
}

// Both directions must reconcile. Recording an exception never waives a missing bank movement or a balance mismatch.
func (r *FinanceMonthReview) Problems(in MonthInput) []string {
	problems := []string{}
	refs := map[string]bool{}
	bank := map[string]BankLine{}
	entries := map[string]MonthEntry{}
	for _, e := range in.Entries {
		if _, ok := entries[e.Key]; ok {
			problems = append(problems, "同一事项重复登记")
		}
		entries[e.Key] = e
	}
	for _, b := range in.Bank {
		date, err := time.Parse("2006-01-02", b.Date)
		if b.Ref == "" || b.Account == "" || err != nil || date.Year() < 2000 || b.Date > time.Now().In(financeBusinessLocation).Format("2006-01-02") {
			problems = append(problems, "请核实流水日期、账户和流水号")
		}
		if date.Format("2006-01") < r.Period {
			problems = append(problems, "银行先发生，请回实际流水月选择后月入账单据")
		}
		if date.Format("2006-01") != r.Period && b.Resolution == "" {
			problems = append(problems, "跨月到账请补未达项处理依据")
		}
		ref := b.Identity()
		if refs[ref] {
			problems = append(problems, "同一账户流水号重复")
		}
		if _, ok := bank[b.Key]; ok {
			problems = append(problems, "同一收付记录重复匹配")
		}
		bank[b.Key] = b
		refs[ref] = true
	}
	for _, line := range r.Lines {
		switch line.Kind {
		case "stop":
			problems = append(problems, line.Title)
		case "info", "carry", "account":
			continue
		case "payment":
			b, ok := bank[line.Key]
			if !ok || b.Currency != line.Currency || b.Account != line.Account || !reviewMoney(b.Amount, line.Amount) {
				problems = append(problems, line.Title+" 尚未匹配或账户、币种、方向、金额不符")
			}
			delete(bank, line.Key)
		case "balance", "reference", "difference", "invoice", "followup":
			e := entries[line.Key]
			if e.Ref == "" {
				problems = append(problems, line.Title+" 缺少凭据")
			}
			if (line.Kind == "balance" || line.Kind == "invoice") && !reviewMoney(e.Amount, line.Amount) {
				problems = append(problems, line.Title+" 核对数值不一致")
			}
			if line.Kind == "difference" || line.Kind == "followup" {
				if e.Decision != "accepted" && e.Decision != "defer" {
					problems = append(problems, line.Title+" 仍待处理")
				}
				if e.Resolution == "" {
					problems = append(problems, line.Title+" 缺少差异处理结论")
				}
			}
			delete(entries, line.Key)
		default:
			problems = append(problems, "无法识别核对事项")
		}
	}
	for _, line := range r.LaterPayments {
		if b, ok := bank[line.Key]; ok {
			if !strings.HasPrefix(b.Date, r.Period+"-") || b.Resolution == "" || b.Currency != line.Currency || b.Account != line.Account || !reviewMoney(b.Amount, line.Amount) {
				problems = append(problems, "后月入账的流水须核实本月日期、账户、币种、金额及跨月依据")
			}
			delete(bank, line.Key)
		}
	}
	if len(bank) > 0 {
		problems = append(problems, "还有流水未匹配 ERP 记录")
	}
	if len(entries) > 0 {
		problems = append(problems, "核对项目已变化，请重新读取")
	}
	if r.Item == MonthCash {
		problems = append(problems, r.checkStatements(in)...)
	}
	return problems
}

func (b BankLine) Identity() string { return b.Account + "\x00" + strings.ToUpper(b.Ref) }

// StatementControl is transcribed independently of the matched ERP lines.
type StatementControl struct {
	Account  string `json:"account"`
	Currency string `json:"currency"`
	Ref      string `json:"ref"`
	Count    string `json:"count"`
	Income   string `json:"income"`
	Expense  string `json:"expense"`
}

func (r *FinanceMonthReview) checkStatements(in MonthInput) []string {
	type group struct{ account, currency string }
	type totals struct {
		count           int
		income, expense decimal.Decimal
	}
	all := map[group]*totals{}
	get := func(account, currency string) *totals {
		k := group{account, currency}
		if all[k] == nil {
			all[k] = &totals{}
		}
		return all[k]
	}
	add := func(t *totals, raw string) {
		n, err := decimal.NewFromString(raw)
		if err != nil {
			return
		}
		t.count++
		if n.IsNegative() {
			t.expense = t.expense.Sub(n)
		} else {
			t.income = t.income.Add(n)
		}
	}
	for _, l := range r.Lines {
		if l.Kind == "payment" || l.Kind == "account" {
			get(l.Account, l.Currency)
		}
		if l.Kind == "carry" {
			add(get(l.Account, l.Currency), l.Amount)
		}
	}
	for _, b := range in.Bank {
		if strings.HasPrefix(b.Date, r.Period+"-") && reviewAmount.MatchString(b.Amount) {
			add(get(b.Account, b.Currency), b.Amount)
		}
	}
	var issues []string
	if len(in.Statements) == 0 {
		return []string{"请录入逐账户对账单笔数与收支总额，无发生填零"}
	}
	seen := map[group]bool{}
	for _, v := range in.Statements {
		k := group{v.Account, v.Currency}
		_, valid := NormalizeFinanceCurrency(v.Currency)
		if seen[k] || v.Account == "" || !valid || v.Ref == "" {
			issues = append(issues, "请检查重复账户、币种和对账单编号")
			continue
		}
		seen[k] = true
		t := get(v.Account, v.Currency)
		if strconv.Itoa(t.count) != v.Count || !reviewMoney(v.Income, t.income.String()) || !reviewMoney(v.Expense, t.expense.String()) {
			issues = append(issues, fmt.Sprintf("%s %s 对账单不符，已录流水 %d 笔，收入 %s、支出 %s", v.Account, v.Currency, t.count, t.income, t.expense))
		}
	}
	for k := range all {
		if !seen[k] {
			issues = append(issues, k.account+" "+k.currency+" 缺少对账单汇总")
		}
	}
	sort.Strings(issues)
	return issues
}
