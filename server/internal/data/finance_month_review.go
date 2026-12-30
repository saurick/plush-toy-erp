package data

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"sort"
	"time"

	"entgo.io/ent/dialect"
	entsql "entgo.io/ent/dialect/sql"
	"server/internal/biz"
	"server/internal/data/model/ent"
	mr "server/internal/data/model/ent/financemonthreview"
)

// 按期间对账的入账日与冲销日分别取数。往来期初也参与校验，现金交接只核本月。
// 逐笔纳入依据，等额相抵、笔数不变也不能沿用原确认。未过账单独按发生日提示。
func monthLedgerBasis(ctx context.Context, tx *sql.Tx, db string, q biz.MonthReviewQuery) (*biz.FinanceMonthReview, error) {
	events := `SELECT direction AS kind,id,posted_at AS at_time,amount FROM finance_payments WHERE posted_at IS NOT NULL
 UNION ALL SELECT 'reverse',id,reversed_at,amount FROM finance_payments WHERE reversed_at IS NOT NULL
 UNION ALL SELECT 'pending_payment',id,occurred_at,amount FROM finance_payments WHERE status IN ($3,$4) AND occurred_at >= $1`
	args := []any{q.From, q.Until, biz.FinancePaymentStatusDraft, biz.FinancePaymentStatusApproved}
	where := "at_time >= $1 AND at_time < $2"
	if q.Item == biz.MonthSettlement {
		events += `
 UNION ALL SELECT fact_type,id,posted_at,amount FROM finance_facts WHERE fact_type IN ($5,$6,$7,$10) AND posted_at IS NOT NULL
 UNION ALL SELECT 'cancel',id,cancelled_at,amount FROM finance_facts WHERE fact_type IN ($5,$6,$7,$10) AND posted_at IS NOT NULL AND cancelled_at IS NOT NULL
 UNION ALL SELECT 'pending_fact',id,occurred_at,amount FROM finance_facts WHERE fact_type IN ($5,$6,$7,$10) AND status=$8 AND occurred_at >= $1
 UNION ALL SELECT 'pending_check',id,posted_at,amount FROM finance_facts WHERE fact_type=$7 AND status=$9 AND posted_at >= $1
 UNION ALL SELECT 'allocation',id,created_at,amount FROM finance_allocations
 UNION ALL SELECT 'adjustment',id,created_at,amount FROM finance_credit_notes`
		args = append(args, biz.FinanceFactReceivable, biz.FinanceFactPayable, biz.FinanceFactReconciliation, biz.OperationalFactStatusDraft, biz.OperationalFactStatusPosted, biz.FinanceFactInvoice)
		where = "at_time < $2"
	}
	query := `SELECT kind,id,CAST(at_time AS TEXT),CAST(amount AS TEXT),at_time >= $1 FROM (` + events + `) e WHERE ` + where + ` ORDER BY kind,id`
	if db == dialect.SQLite {
		query = statisticsBindParameter.ReplaceAllString(query, `?${1}`)
	}
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := &biz.FinanceMonthReview{Period: q.Period, Item: q.Item, History: []biz.MonthReviewRecord{}, Counts: map[string]int{}, CanConfirm: !q.From.After(q.AsOf)}
	digest := sha256.New()
	enc := json.NewEncoder(digest)
	if err := enc.Encode([]string{q.Period, q.Item}); err != nil {
		return nil, err
	}
	for rows.Next() {
		var kind, at, amount string
		var id int
		var current bool
		if err := rows.Scan(&kind, &id, &at, &amount, &current); err != nil {
			return nil, err
		}
		if err := enc.Encode([]any{kind, id, at, amount}); err != nil {
			return nil, err
		}
		if current {
			out.Counts[kind]++
			switch kind {
			case "pending_payment", "pending_fact", "pending_check":
				out.CanConfirm = false
			}
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out.Basis = hex.EncodeToString(digest.Sum(nil))
	return out, nil
}

func monthProjection(ctx context.Context, tx *sql.Tx, c *ent.Client, db string, q biz.MonthReviewQuery, includePrior bool) (*biz.FinanceMonthReview, error) {
	out := &biz.FinanceMonthReview{Period: q.Period, Item: q.Item, Counts: map[string]int{}, CanConfirm: !q.From.After(q.AsOf)}
	if q.Item == biz.MonthCash || q.Item == biz.MonthSettlement {
		var err error
		out, err = monthLedgerBasis(ctx, tx, db, q)
		if err != nil {
			return nil, err
		}
	}
	out.Lines = []biz.MonthLine{}
	out.History = []biz.MonthReviewRecord{}
	out.OpenPeriods = []string{}
	s := &monthSources{ctx: ctx, tx: tx, c: c, db: db, q: q, out: out}
	var err error
	switch q.Item {
	case biz.MonthSettlement:
		err = s.settlement()
	case biz.MonthCash:
		err = s.cash(includePrior && q.Actor > 0 || q.Save != nil)
	case biz.MonthSupply:
		err = s.supply()
	case biz.MonthCost:
		err = s.costs()
	case biz.MonthHandoff:
		// 最终交接必须在同一个快照复算各项，不能信任浏览器展示的状态。
		for _, item := range []struct{ key, label string }{{biz.MonthSettlement, "往来"}, {biz.MonthSupply, "来源与三单"}, {biz.MonthCash, "出纳"}, {biz.MonthCost, "工单成本"}} {
			child := q
			child.Item = item.key
			child.Save = nil
			part, err := monthProjection(ctx, tx, c, db, child, includePrior)
			if err != nil {
				return nil, err
			}
			last, err := latestMonthVersion(ctx, c, child)
			if err != nil {
				return nil, err
			}
			if last == nil || !last.Confirmed || last.Basis != part.Basis || !part.CanConfirm {
				s.add(item.key, "stop", item.label+" 尚未复核或依据已变化")
			} else {
				s.add(item.key, "info", fmt.Sprintf("%s 第%d版已复核", item.label, last.Revision))
			}
			s.versions = append(s.versions, part.Basis)
			if last != nil {
				s.versions = append(s.versions, fmt.Sprint(last.Revision))
			}
		}
		s.add("ledger", "reference", "凭证与总账交接回执")
		s.add("asset", "reference", "折旧交接回执或不适用依据")
		s.add("tax", "reference", "发票与税务交接回执")
	default:
		return nil, biz.ErrBadParam
	}
	if err != nil {
		return nil, err
	}
	carried, err := s.carriedItems()
	if err != nil {
		return nil, err
	}
	// 重算已办历史，识别复核后跨期补录。只展开一层，不递归重放所有月份组合。
	{
		type prior struct {
			period, basis string
			revision      int
			approved      bool
		}
		var past []prior
		err = s.scan(`SELECT period,basis,confirmed,revision FROM finance_month_reviews m WHERE item=$1 AND period<$2
 AND NOT EXISTS(SELECT 1 FROM finance_month_reviews n WHERE n.period=m.period AND n.item=m.item AND n.revision>m.revision) ORDER BY period`, []any{q.Item, q.Period}, func(rows *sql.Rows) error {
			var x prior
			if err := rows.Scan(&x.period, &x.basis, &x.approved, &x.revision); err != nil {
				return err
			}
			past = append(past, x)
			// 退回再复核即使金额不变，也不能自动恢复后月的旧确认。
			s.versions = append(s.versions, fmt.Sprintf("%s:%d", x.period, x.revision))
			return nil
		})
		if err != nil {
			return nil, err
		}
		if includePrior {
			required, err := s.requiredMonths()
			if err != nil {
				return nil, err
			}
			for period := range carried {
				required[period] = true
			}
			for _, x := range past {
				delete(required, x.period)
			}
			for period := range required {
				past = append(past, prior{period: period})
			}
			sort.Slice(past, func(i, j int) bool { return past[i].period < past[j].period })
			for _, x := range past {
				if x.approved {
					from, until, err := biz.CostMonth(x.period)
					if err != nil {
						return nil, err
					}
					old, err := monthProjection(ctx, tx, c, db, biz.MonthReviewQuery{Item: q.Item, AsOf: q.AsOf, Period: x.period, From: from.UTC(), Until: until.UTC()}, false)
					if err != nil {
						return nil, err
					}
					if old.CanConfirm && x.basis == old.Basis {
						continue
					}
				}
				out.OpenPeriods = append(out.OpenPeriods, x.period)
				s.add("prior:"+x.period, "stop", x.period+" 有业务未复核或依据已变化，请回原月处理")
			}
		}
	}
	out.Basis = biz.CostDigest([]any{q.Period, q.Item, out.Basis, out.Lines, s.versions})
	if out.Basis == "" {
		return nil, biz.ErrBadParam
	}
	return out, nil
}

func latestMonthVersion(ctx context.Context, c *ent.Client, q biz.MonthReviewQuery) (*ent.FinanceMonthReview, error) {
	row, err := c.FinanceMonthReview.Query().Where(mr.Period(q.Period), mr.Item(q.Item)).Order(ent.Desc(mr.FieldRevision)).First(ctx)
	if ent.IsNotFound(err) {
		return nil, nil
	}
	return row, err
}

func readMonthEvidence(row *ent.FinanceMonthReview) (*biz.MonthEvidence, error) {
	if row == nil || row.Evidence == nil {
		return nil, nil
	}
	raw, err := json.Marshal(row.Evidence)
	if err != nil {
		return nil, err
	}
	var evidence biz.MonthEvidence
	if err = json.Unmarshal(raw, &evidence); err != nil {
		return nil, err
	}
	return &evidence, nil
}

func monthStatus(out *biz.FinanceMonthReview, last *ent.FinanceMonthReview, actor int) error {
	if last == nil {
		return nil
	}
	e, err := readMonthEvidence(last)
	if err != nil {
		return err
	}
	out.Revision = last.Revision
	out.Changed = last.Basis != out.Basis || e == nil
	out.Confirmed = !out.Changed && last.Confirmed && out.CanConfirm && e.Action == biz.ReviewApprove
	out.Submitted = !out.Changed && out.CanConfirm && e.Action == biz.ReviewSubmit
	out.CanApprove = out.Submitted && actor != last.CreatedBy && actor > 0
	return nil
}

func appendMonthVersion(ctx context.Context, c *ent.Client, q biz.MonthReviewQuery, out *biz.FinanceMonthReview, last *ent.FinanceMonthReview) error {
	in := q.Save
	old, err := c.FinanceMonthReview.Query().Where(mr.CreatedBy(in.Actor), mr.IdempotencyKey(in.Key)).Only(ctx)
	if err == nil {
		e, err := readMonthEvidence(old)
		if err != nil {
			return err
		}
		if e == nil || old.Period != q.Period || old.Item != q.Item || old.Revision != in.Revision+1 || old.Basis != in.Basis || old.Note != in.Note || e.Action != in.Action ||
			((in.Action == biz.ReviewSubmit || in.Action == biz.ReviewDraft) && biz.CostDigest(in.Input) != biz.CostDigest(e.Input)) {
			return biz.ErrIdempotencyConflict
		}
		return nil
	}
	if !ent.IsNotFound(err) {
		return err
	}
	if out.Revision != in.Revision || out.Basis != in.Basis {
		return biz.ErrOperationalFactVersionConflict
	}
	input := in.Input
	switch in.Action {
	case biz.ReviewDraft, biz.ReviewSubmit:
		if out.Confirmed || out.Submitted || q.From.After(q.AsOf) {
			return biz.ErrBadParam
		}
	case biz.ReviewApprove, biz.ReviewReturn:
		if (!out.Confirmed && !out.Submitted) || (in.Action == biz.ReviewApprove && (!out.Submitted || in.Actor == last.CreatedBy)) {
			return biz.ErrForbidden
		}
		e, err := readMonthEvidence(last)
		if err != nil {
			return err
		}
		input = e.Input
	default:
		return biz.ErrBadParam
	}
	issues := out.Problems(input)
	if q.Item == biz.MonthCash && len(input.Bank) > 0 {
		duplicate, err := claimedBankLine(ctx, c, q.Period, input.Bank)
		if err != nil {
			return err
		}
		if duplicate != "" {
			issues = append(issues, duplicate+" 已占用相同账户流水，请回原月核实")
		}
	}
	if (in.Action == biz.ReviewSubmit || in.Action == biz.ReviewApprove) && (!out.CanConfirm || len(issues) > 0) {
		if len(issues) > 0 {
			return &biz.MonthReviewIssues{Count: len(issues)}
		}
		return biz.ErrBadParam
	}
	snapshot := append([]biz.MonthLine{}, out.Lines...)
	selected := map[string]bool{}
	for _, b := range input.Bank {
		selected[b.Key] = true
	}
	for _, line := range out.LaterPayments {
		if selected[line.Key] {
			snapshot = append(snapshot, line)
		}
	}
	e := biz.MonthEvidence{Action: in.Action, Input: input, Lines: snapshot, Problems: issues}
	raw, err := json.Marshal(e)
	if err != nil {
		return err
	}
	var evidence map[string]any
	if err = json.Unmarshal(raw, &evidence); err != nil {
		return err
	}
	_, err = c.FinanceMonthReview.Create().SetPeriod(q.Period).SetItem(q.Item).SetRevision(out.Revision + 1).SetConfirmed(in.Action == biz.ReviewApprove).SetNote(in.Note).SetBasis(out.Basis).SetCounts(out.Counts).SetEvidence(evidence).SetCreatedBy(in.Actor).SetIdempotencyKey(in.Key).Save(ctx)
	if ent.IsConstraintError(err) {
		return biz.ErrOperationalFactVersionConflict
	}
	return err
}

func (r *operationalFactRepo) MonthReview(ctx context.Context, q biz.MonthReviewQuery) (*biz.FinanceMonthReview, error) {
	if q.AsOf.IsZero() {
		q.AsOf = time.Now()
	}
	db := r.data.sqlDialect
	if db == "" {
		db = dialect.Postgres
	}
	opts := readSnapshotOptions(db)
	if q.Save != nil {
		opts.ReadOnly = false
		// 跨月复核也读取其他月份的流水占用。并发提交不能各自看不到对方。
		if q.Item == biz.MonthCash && db == dialect.Postgres {
			opts.Isolation = sql.LevelSerializable
		}
	}
	tx, err := r.data.sqldb.BeginTx(ctx, opts)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()
	// 在取得可重复读快照之前串行所有核对版本写入。汇交与任一分项退回必须有确定顺序。
	if q.Save != nil && db == dialect.Postgres {
		if _, err := tx.ExecContext(ctx, "LOCK TABLE finance_month_reviews IN SHARE ROW EXCLUSIVE MODE"); err != nil {
			return nil, err
		}
	}
	c := newTransactionEntClient(db, tx)
	out, err := monthProjection(ctx, tx, c, db, q, true)
	if err != nil {
		return nil, err
	}
	if q.Save != nil {
		last, err := latestMonthVersion(ctx, c, q)
		if err != nil {
			return nil, err
		}
		if err = monthStatus(out, last, q.Actor); err != nil {
			return nil, err
		}
		if err = appendMonthVersion(ctx, c, q, out, last); err != nil {
			return nil, err
		}
	}
	records, err := c.FinanceMonthReview.Query().Where(mr.Period(q.Period), mr.Item(q.Item)).Order(ent.Desc(mr.FieldRevision)).WithOperator().Limit(10).All(ctx)
	if err != nil {
		return nil, err
	}
	if len(records) > 0 {
		if err = monthStatus(out, records[0], q.Actor); err != nil {
			return nil, err
		}
	}
	for _, row := range records {
		user := row.Edges.Operator
		if user == nil {
			return nil, biz.ErrBadParam
		}
		name := user.Username
		if user.DisplayName != nil && *user.DisplayName != "" {
			name = *user.DisplayName
		}
		e, err := readMonthEvidence(row)
		if err != nil {
			return nil, err
		}
		out.History = append(out.History, biz.MonthReviewRecord{Revision: row.Revision, Confirmed: row.Confirmed, Note: row.Note, Actor: name, SavedAt: row.CreatedAt, Counts: row.Counts, Evidence: e})
	}
	return out, tx.Commit()
}

// 只占用最新提交或已复核的流水。退回释放占用，原版仍保留。
func claimedBankLine(ctx context.Context, c *ent.Client, period string, bank []biz.BankLine) (string, error) {
	keys := map[string]bool{}
	for _, b := range bank {
		keys[b.Identity()] = true
		keys["payment/"+b.Key] = true
	}
	rows, err := c.FinanceMonthReview.Query().Where(mr.Item(biz.MonthCash), mr.PeriodNEQ(period), func(s *entsql.Selector) {
		t := entsql.Table(mr.Table)
		s.Where(entsql.In(s.C(mr.FieldID), entsql.Select(entsql.Max(t.C(mr.FieldID))).From(t).Where(entsql.EQ(t.C(mr.FieldItem), biz.MonthCash)).GroupBy(t.C(mr.FieldPeriod))))
	}).All(ctx)
	if err != nil {
		return "", err
	}
	for _, row := range rows {
		ev, err := readMonthEvidence(row)
		if err != nil {
			return "", err
		}
		if ev == nil || (ev.Action != biz.ReviewSubmit && ev.Action != biz.ReviewApprove) {
			continue
		}
		for _, b := range ev.Input.Bank {
			if keys[b.Identity()] || keys["payment/"+b.Key] {
				return row.Period, nil
			}
		}
	}
	return "", nil
}
