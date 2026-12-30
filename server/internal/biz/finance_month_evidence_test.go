package biz

import "testing"

func TestMonthEvidenceNoOffsetOrDuplicate(t *testing.T) {
	r := FinanceMonthReview{Period: "2026-03", Lines: []MonthLine{{Key: "a", Kind: "balance", Amount: "100", Title: "甲"}, {Key: "b", Kind: "balance", Amount: "80", Title: "乙"}, {Key: "i", Kind: "difference", Title: "票差"}}}
	input := MonthInput{Entries: []MonthEntry{{Key: "a", Amount: "90", Ref: "甲"}, {Key: "b", Amount: "90", Ref: "乙"}, {Key: "i", Ref: "说明"}}}
	if len(r.Problems(input)) != 4 {
		t.Fatal(r.Problems(input))
	}
	input.Entries[0].Amount = "100.000000"
	input.Entries[1].Amount = "80"
	input.Entries[2].Decision = "accepted"
	input.Entries[2].Resolution = "分批开票已核实"
	if len(r.Problems(input)) != 0 {
		t.Fatal(r.Problems(input))
	}
	r.Lines = []MonthLine{{Key: "1", Kind: "payment", Account: "户一", Currency: "CNY", Amount: "3"}, {Key: "2", Kind: "payment", Account: "户二", Currency: "USD", Amount: "-3"}}
	bank := []BankLine{{Key: "1", Account: "户一", Currency: "CNY", Amount: "3", Ref: "B1", Date: "2026-03-01"}, {Key: "2", Account: "户二", Currency: "USD", Amount: "-3", Ref: "B2", Date: "2026-03-31"}}
	if len(r.Problems(MonthInput{Bank: bank})) != 0 {
		t.Fatal("valid matches rejected")
	}
	for _, change := range []func(*BankLine){
		func(b *BankLine) { b.Key = "1" }, func(b *BankLine) { b.Date = "2026-02-28" }, func(b *BankLine) { b.Currency = "CNY" }, func(b *BankLine) { b.Account = "户一"; b.Ref = "B1" }, func(b *BankLine) { b.Amount = "3" }, func(b *BankLine) { b.Amount = "-3.0000001" }, func(b *BankLine) { b.Ref = "" },
	} {
		altered := append([]BankLine{}, bank...)
		change(&altered[1])
		if len(r.Problems(MonthInput{Bank: altered})) == 0 {
			t.Fatalf("bad match accepted %v", altered)
		}
	}
	if len(r.Problems(MonthInput{Bank: bank[:1]})) == 0 || len(r.Problems(MonthInput{Bank: append(bank, BankLine{Key: "extra"})})) == 0 {
		t.Fatal("one-sided match")
	}
}

func TestMonthStatementCompleteness(t *testing.T) {
	r := FinanceMonthReview{Item: MonthCash, Period: "2025-10", Lines: []MonthLine{{Kind: "carry", Account: "A", Currency: "CNY", Amount: "-100"}}}
	in := MonthInput{Statements: []StatementControl{{Account: "A", Currency: "CNY", Ref: "对账单", Count: "2", Income: "0", Expense: "102"}}}
	if len(r.Problems(in)) == 0 {
		t.Fatal("missing fee accepted")
	}
	in.Statements[0].Count = "1"
	if len(r.Problems(in)) == 0 {
		t.Fatal("wrong totals accepted")
	}
	in.Statements[0].Expense = "100"
	if len(r.Problems(in)) != 0 {
		t.Fatal(r.Problems(in))
	}
	in.Statements = append(in.Statements, StatementControl{Account: "B", Currency: "CNY", Ref: "零发生", Count: "0", Income: "0", Expense: "0"})
	if len(r.Problems(in)) != 0 {
		t.Fatal(r.Problems(in))
	}
	r = FinanceMonthReview{Item: MonthSupply, Lines: []MonthLine{{Kind: "difference", Key: "d"}}}
	diff := MonthInput{Entries: []MonthEntry{{Key: "d", Ref: "test", Resolution: "待供应商处理"}}}
	if len(r.Problems(diff)) == 0 {
		t.Fatal("free text was treated as a settlement")
	}
}
