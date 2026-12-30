package data

import (
	"database/sql"
	"fmt"
	"sort"
	"strings"

	"github.com/shopspring/decimal"
	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/purchaseinvoicecheck"
)

// 按供方、票号核整票分摊。币种、单位分开，数量和金额分别对照票面，不能让不同收货单各用一遍整票。
func (s *monthSources) invoiceLimits() error {
	if len(s.receipts) == 0 {
		return nil
	}
	latest, err := s.c.PurchaseInvoiceCheck.Query().Order(ent.Desc(purchaseinvoicecheck.FieldRevision), ent.Asc(purchaseinvoicecheck.FieldReceiptID)).All(s.ctx)
	if err != nil {
		return err
	}
	type ticket struct {
		supplier int
		no       string
	}
	type total struct {
		title, unit string
		amount      decimal.Decimal
	}
	used := map[ticket]bool{}
	seen := map[int]bool{}
	sums := map[string]total{}
	tickets := map[string]ticket{}
	for _, row := range latest {
		if seen[row.ReceiptID] {
			continue
		}
		seen[row.ReceiptID] = true
		check, err := invoiceSnapshot(row)
		if err != nil {
			return err
		}
		source, err := s.c.PurchaseReceipt.Get(s.ctx, row.ReceiptID)
		if err != nil {
			return err
		}
		if source.Status != biz.PurchaseReceiptStatusPosted || source.SupplierID == nil {
			continue
		}
		c := check.Comparison
		units := map[int]string{}
		for _, l := range c.Lines {
			units[l.ReceiptItemID] = l.Unit
		}
		for _, line := range c.Invoice.Items {
			t := ticket{*source.SupplierID, strings.ToUpper(strings.TrimSpace(line.InvoiceNo))}
			if s.receipts[row.ReceiptID] != nil {
				used[t] = true
			}
			for _, v := range []struct {
				label, unit string
				amount      decimal.Decimal
			}{{"票面总额", c.Invoice.Currency, line.Amount}, {"票面总量", units[line.ReceiptItemID], line.Quantity}} {
				key := biz.CostDigest([]any{t.supplier, t.no, v.label, v.unit})
				tickets[key] = t
				x := sums[key]
				x.title = c.SupplierName + " · " + t.no + " · " + v.label
				x.unit = v.unit
				x.amount = x.amount.Add(v.amount)
				sums[key] = x
			}
		}
	}
	keys := []string{}
	for k, t := range tickets {
		if used[t] {
			keys = append(keys, k)
		}
	}
	sort.Strings(keys)
	for _, k := range keys {
		t := sums[k]
		s.out.Lines = append(s.out.Lines, biz.MonthLine{Kind: "invoice", Key: "ticket:" + k, Title: t.title + "（已分摊）", Amount: t.amount.String(), Currency: t.unit})
	}
	return nil
}

// 延期差异和跨月到账分别落在下月、实际银行发生月，原录入版本永久保留。
func (s *monthSources) carriedItems() (map[string]bool, error) {
	required := map[string]bool{}
	if s.q.Item != biz.MonthHandoff && s.q.Item != biz.MonthCash && s.q.Item != biz.MonthSupply && s.q.Item != biz.MonthSettlement {
		return required, nil
	}
	var ids []int
	err := s.scan(`SELECT id FROM finance_month_reviews m WHERE (item=$1 OR ($1='handoff' AND item IN ('cash','settlement','supply'))) AND period<$2 AND confirmed
 AND NOT EXISTS(SELECT 1 FROM finance_month_reviews n WHERE n.period=m.period AND n.item=m.item AND n.revision>m.revision) ORDER BY period`, []any{s.q.Item, s.q.Period}, func(rows *sql.Rows) error {
		var id int
		if err := rows.Scan(&id); err != nil {
			return err
		}
		ids = append(ids, id)
		return nil
	})
	if err != nil {
		return nil, err
	}
	for _, id := range ids {
		row, err := s.c.FinanceMonthReview.Get(s.ctx, id)
		if err != nil {
			return nil, err
		}
		evidence, err := readMonthEvidence(row)
		if err != nil {
			return nil, err
		}
		if evidence == nil {
			continue
		}
		for i, b := range evidence.Input.Bank {
			if s.q.Item == biz.MonthCash {
				for j, line := range s.out.Lines {
					if line.Kind == "payment" && line.Key == b.Key {
						s.out.Lines[j].Kind = "account"
						s.out.Lines[j].Title = line.Title + " · 已于 " + row.Period + " 匹配银行流水 " + b.Ref
					}
				}
			}
			if len(b.Date) < 7 {
				continue
			}
			// 银行先记时，流水月可能没有 ERP 业务，也必须汇交。
			// 只在 ERP 先记时向实际流水月转入金额，避免重复归集。
			m := b.Date[:7]
			if m < s.q.Period && (s.q.Item == biz.MonthHandoff || m > row.Period) {
				required[m] = true
			}
			if m > row.Period && m == s.q.Period && s.q.Item == biz.MonthCash {
				s.out.Lines = append(s.out.Lines, biz.MonthLine{Kind: "carry", Key: fmt.Sprintf("carry:%d:%d", id, i), Title: row.Period + " 未达转入 · " + b.Ref, Amount: b.Amount, Account: b.Account, Currency: b.Currency})
			}
		}
		_, until, err := biz.CostMonth(row.Period)
		if err != nil {
			return nil, err
		}
		next := until.Format("2006-01")
		titles := map[string]string{}
		for _, l := range evidence.Lines {
			if l.Kind == "difference" || l.Kind == "followup" {
				titles[l.Key] = l.Title
			}
		}
		for i, e := range evidence.Input.Entries {
			if e.Decision != "defer" || titles[e.Key] == "" {
				continue
			}
			if next < s.q.Period {
				required[next] = true
			}
			if next == s.q.Period && s.q.Item != biz.MonthHandoff {
				s.add(fmt.Sprintf("follow:%d:%d", id, i), "followup", row.Period+" 待消项 · "+titles[e.Key]+" · "+e.Ref)
			}
		}
	}
	return required, nil
}
