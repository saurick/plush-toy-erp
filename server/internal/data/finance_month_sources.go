package data

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"entgo.io/ent/dialect"
	"github.com/shopspring/decimal"
	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/financefact"
	disp "server/internal/data/model/ent/outsourcingreturndisposition"
	pc "server/internal/data/model/ent/productioncostreview"
	"server/internal/data/model/ent/productionorder"
	"server/internal/data/model/ent/purchaseinvoicecheck"
	"server/internal/data/model/ent/purchasereceipt"
	pri "server/internal/data/model/ent/purchasereceiptitem"
)

type monthSources struct {
	ctx      context.Context
	tx       *sql.Tx
	c        *ent.Client
	db       string
	q        biz.MonthReviewQuery
	out      *biz.FinanceMonthReview
	versions []string
	receipts map[int]*biz.PurchaseInvoiceComparison
}

func (s *monthSources) add(key, kind, title string) {
	s.out.Lines = append(s.out.Lines, biz.MonthLine{Key: key, Kind: kind, Title: title})
	if kind == "stop" {
		s.out.CanConfirm = false
	}
}

func (s *monthSources) scan(query string, args []any, read func(*sql.Rows) error) error {
	if s.db == dialect.SQLite {
		query = statisticsBindParameter.ReplaceAllString(query, `?${1}`)
	}
	rows, err := s.tx.QueryContext(s.ctx, query, args...)
	if err != nil {
		return err
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		if err := read(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}

func (s *monthSources) cash(choices bool) error {
	s.add("statement", "reference", "银行对账单或现金日记账（无发生也须提供依据）")
	s.add("receipt", "reference", "交接回执")
	// 银行先到账时在实际发生月选后月 ERP 单据。候选本身不进入历史依据，只有选中的流水落版。
	until := s.q.Until
	if choices {
		until = time.Now().AddDate(0, 1, 0)
	}
	return s.scan(`SELECT id,payment_no,account_ref,currency,direction,CAST(amount AS TEXT),0 AS rev,posted_at FROM finance_payments WHERE posted_at >= $1 AND posted_at < $2
 UNION ALL SELECT id,payment_no,account_ref,currency,direction,CAST(amount AS TEXT),1,reversed_at FROM finance_payments WHERE reversed_at >= $1 AND reversed_at < $2 ORDER BY 1,7`, []any{s.q.From, until}, func(rows *sql.Rows) error {
		var id, rev int
		var at time.Time
		var no, account, currency, direction, raw string
		if err := rows.Scan(&id, &no, &account, &currency, &direction, &raw, &rev, &at); err != nil {
			return err
		}
		amount, err := decimal.NewFromString(raw)
		if err != nil {
			return err
		}
		if (direction == biz.FinancePaymentDirectionDisbursement) != (rev == 1) {
			amount = amount.Neg()
		}
		if rev == 1 {
			no += " · 冲销"
		}
		line := biz.MonthLine{Key: fmt.Sprintf("payment:%d:%d", id, rev), Kind: "payment", Title: no, Amount: amount.String(), Account: account, Currency: currency}
		if !at.Before(s.q.Until) {
			start, _, _ := biz.CostMonth(s.q.Period)
			line.Kind = "later"
			line.Title = at.In(start.Location()).Format("2006-01") + " 后月入账 · " + no
			s.out.LaterPayments = append(s.out.LaterPayments, line)
		} else {
			s.out.Lines = append(s.out.Lines, line)
		}
		return nil
	})
}

func (s *monthSources) settlement() error {
	// 不要求为已经结清的账款撤销核销。没有可关联的有效单笔核对时，逐单提交补核依据。
	err := s.scan(`SELECT f.id,f.fact_no,f.fact_type,f.status,CAST(f.amount AS TEXT),f.currency,
 (SELECT COUNT(*) FROM finance_facts x WHERE x.source_type=$8 AND x.source_id=f.id AND x.fact_type=$9 AND x.status=$7)
 FROM finance_facts f WHERE f.fact_type IN ($3,$4,$5) AND f.posted_at < $2 AND (f.posted_at >= $1
 OR EXISTS(SELECT 1 FROM finance_credit_notes n WHERE n.finance_fact_id=f.id AND n.created_at >= $1 AND n.created_at < $2)
 OR EXISTS(SELECT 1 FROM finance_allocations a WHERE a.finance_fact_id=f.id AND a.created_at >= $1 AND a.created_at < $2))
 AND f.status IN ($6,$7)
 AND NOT EXISTS (SELECT 1 FROM finance_facts x WHERE x.source_type=$8 AND x.source_id=f.id AND x.fact_type=$9 AND x.status=$7
 AND NOT EXISTS(SELECT 1 FROM finance_credit_notes n WHERE n.finance_fact_id=f.id AND n.created_at>x.settled_at AND n.created_at<$2)
 AND NOT EXISTS(SELECT 1 FROM finance_allocations a WHERE a.finance_fact_id=f.id AND a.created_at>x.settled_at AND a.created_at<$2))
 ORDER BY f.id`, []any{s.q.From, s.q.Until, biz.FinanceFactReceivable, biz.FinanceFactPayable, biz.FinanceFactInvoice, biz.OperationalFactStatusPosted, biz.OperationalFactStatusSettled, biz.FinanceFactSourceType, biz.FinanceFactReconciliation}, func(r *sql.Rows) error {
		var id int
		var no, kind, status, amount, currency string
		var completed int
		if err := r.Scan(&id, &no, &kind, &status, &amount, &currency, &completed); err != nil {
			return err
		}
		label := map[string]string{biz.FinanceFactReceivable: "应收", biz.FinanceFactPayable: "应付", biz.FinanceFactInvoice: "发票"}[kind]
		mode := "stop"
		text := "请生成或完成单笔核对"
		if completed > 0 {
			mode = "difference"
			text = "单笔核对后有调整，须重新核实"
		} else if status == biz.OperationalFactStatusSettled {
			mode = "reference"
			text = "已结清，请补录单笔核对依据"
		}
		s.add(fmt.Sprintf("bill:%d", id), mode, label+" "+no+" · "+amount+" "+currency+" · "+text)
		return nil
	})
	if err != nil {
		return err
	}
	type party struct {
		kind, currency, name string
		id                   int
	}
	var parties []party
	err = s.scan(`WITH parties AS (
 SELECT counterparty_type t,counterparty_id i,currency c FROM finance_facts WHERE posted_at < $1 AND fact_type IN ($2,$3)
 UNION SELECT counterparty_type,counterparty_id,currency FROM finance_payments WHERE posted_at < $1)
 SELECT t,i,c,COALESCE(customers.name,suppliers.name,'') FROM parties
 LEFT JOIN customers ON t=$4 AND customers.id=i LEFT JOIN suppliers ON t=$5 AND suppliers.id=i ORDER BY t,i,c`, []any{s.q.Until, biz.FinanceFactReceivable, biz.FinanceFactPayable, biz.FinanceCounterpartyCustomer, biz.FinanceCounterpartySupplier}, func(rows *sql.Rows) error {
		var p party
		if err := rows.Scan(&p.kind, &p.id, &p.currency, &p.name); err != nil {
			return err
		}
		parties = append(parties, p)
		return nil
	})
	if err != nil {
		return err
	}
	for _, p := range parties {
		stat, _, _, err := statementSummary(s.ctx, s.tx, s.db, biz.FinanceStatementQuery{CounterpartyType: p.kind, CounterpartyID: p.id, Currency: p.currency, SnapshotAt: s.q.Until}, s.q.From, s.q.Until)
		if err != nil {
			return err
		}
		if stat.Total == 0 && stat.Closing.IsZero() {
			continue
		}
		side := "应付"
		if p.kind == biz.FinanceCounterpartyCustomer {
			side = "应收"
		}
		title := fmt.Sprintf("%s · %s · 期初 %s，增加 %s，减少 %s", side, p.name, stat.Opening.Round(6), stat.Increase.Round(6), stat.Decrease.Round(6))
		s.out.Lines = append(s.out.Lines, biz.MonthLine{Key: fmt.Sprintf("%s:%d:%s", p.kind, p.id, p.currency), Kind: "balance", Title: title, Currency: p.currency, Amount: stat.Closing.Round(6).String()})
	}
	return nil
}

func (s *monthSources) supply() error {
	// 先从正式业务来源出发，不能只遍历已生成的财务单。委外回货与工序合同互斥。
	args := []any{s.q.From, s.q.Until, biz.ShipmentStatusShipped, biz.PurchaseReceiptStatusPosted, biz.OutsourcingFactReturnReceipt, biz.OperationalFactStatusPosted, biz.OutsourcingOrderSourceType, biz.ProductionWIPStatusAccepted, biz.OutsourcingOrderItemStatusCanceled, biz.OperationalFactStatusCancelled}
	type source struct {
		kind, no, posting string
		id, count, factID int
	}
	var sources []source
	s.receipts = map[int]*biz.PurchaseInvoiceComparison{}
	err := s.scan(`WITH stage AS (
 SELECT o.id,o.outsourcing_order_no,MAX(b.completed_at) AS at_time FROM outsourcing_orders o
 JOIN outsourcing_order_items i ON i.outsourcing_order_id=o.id AND i.line_status<>$9
 LEFT JOIN production_wip_outsourcing_allocations a ON a.outsourcing_order_item_id=i.id
 LEFT JOIN production_wip_batches b ON b.id=a.production_wip_batch_id AND b.status=$8
 GROUP BY o.id,o.outsourcing_order_no HAVING COUNT(b.completed_at)=COUNT(i.id)
 ), sources AS (
 SELECT 'SHIPMENT' AS kind,id,shipment_no AS no,shipped_at AS at_time,'RECEIVABLE' AS expected FROM shipments WHERE status=$3
 UNION ALL SELECT 'PURCHASE_RECEIPT',id,receipt_no,posted_at,'PAYABLE' FROM purchase_receipts WHERE status=$4
 UNION ALL SELECT 'OUTSOURCING_FACT',f.id,f.fact_no,f.posted_at,'PAYABLE' FROM outsourcing_facts f
 JOIN outsourcing_orders o ON o.id=f.source_id AND f.source_type=$7
 WHERE f.fact_type=$5 AND f.status=$6 AND o.source_wip_batch_id IS NULL AND NOT EXISTS(SELECT 1 FROM production_wip_outsourcing_allocations a WHERE a.outsourcing_order_item_id=f.source_line_id)
 UNION ALL SELECT 'OUTSOURCING_ORDER',id,outsourcing_order_no,at_time,'PAYABLE' FROM stage
 )
 SELECT s.kind,s.id,s.no,COUNT(f.id),COALESCE(MAX(f.id),0),COALESCE(MAX(SUBSTR(CAST(`+progressDateSQL("f.posted_at", s.db)+` AS TEXT),1,7)),'')
 FROM sources s LEFT JOIN finance_facts f ON f.source_type=s.kind AND f.source_id=s.id AND f.fact_type=s.expected AND f.status<>$10 AND f.posted_at IS NOT NULL
 WHERE s.at_time >= $1 AND s.at_time < $2 GROUP BY s.kind,s.id,s.no ORDER BY s.kind,s.id`, args, func(r *sql.Rows) error {
		var x source
		if err := r.Scan(&x.kind, &x.id, &x.no, &x.count, &x.factID, &x.posting); err != nil {
			return err
		}
		sources = append(sources, x)
		return nil
	})
	if err != nil {
		return err
	}
	for _, x := range sources {
		key := x.kind + ":" + strconv.Itoa(x.id)
		s.versions = append(s.versions, fmt.Sprintf("%s:%d:%d", key, x.count, x.factID))
		if x.kind == biz.OutsourcingFactSourceType {
			quality := requireAcceptedOutsourcingReturnQuality(s.ctx, s.c, x.id)
			switch {
			case errors.Is(quality, biz.ErrOutsourcingReturnQualityPending):
				s.add(key, "stop", x.no+" · 委外回货待质检，暂不能生成应付")
				continue
			case errors.Is(quality, biz.ErrOutsourcingReturnQualityRejected):
				posted, err := s.c.OutsourcingReturnDisposition.Query().Where(disp.OutsourcingReturnFactID(x.id), disp.Status(biz.OutsourcingDispositionPosted)).Exist(s.ctx)
				if err != nil {
					return err
				}
				if x.count > 0 {
					s.add(key, "stop", x.no+" · 拒收仍有应付，请核实并纠正")
				} else if !posted {
					s.add(key, "stop", x.no+" · 拒收待处置")
				} else {
					s.add(key, "info", x.no+" · 拒收已处置，不生成应付")
				}
				continue
			case quality != nil:
				return quality
			}
		}
		if x.count != 1 {
			label := "应付"
			if x.kind == biz.ShipmentSourceType {
				label = "应收"
			}
			s.add(key, "stop", fmt.Sprintf("%s · 有效%s %d 笔，请核实来源并完成过账", x.no, label, x.count))
		}
		if x.count == 1 && x.posting != s.q.Period {
			s.add("posting:"+key, "difference", x.no+" · 账款记入 "+x.posting+"，请说明跨期原因并核实归属")
		}
		if x.kind == biz.PurchaseReceiptSourceType {
			if err := s.receipt(x.id, x.no); err != nil {
				return err
			}
		}
		if x.kind == biz.ShipmentSourceType {
			ids, err := s.c.FinanceFact.Query().Where(financefact.SourceType(x.kind), financefact.SourceID(x.id), financefact.FactType(biz.FinanceFactInvoice), financefact.StatusIn(biz.OperationalFactStatusPosted, biz.OperationalFactStatusSettled)).Order(ent.Asc(financefact.FieldID)).IDs(s.ctx)
			if err != nil {
				return err
			}
			s.versions = append(s.versions, fmt.Sprintf("invoice:%d:%v", x.id, ids))
			if len(ids) == 0 {
				s.add("invoice:"+key, "difference", x.no+" · 未开票，请核实无需开票或跨期开票依据")
			}
		}
	}
	if err := s.invoiceLimits(); err != nil {
		return err
	}
	if err := s.checkCumulativeReceipts(); err != nil {
		return err
	}
	return s.scan(financeAdjustmentCandidates+"SELECT source_type,source_id,source_no FROM candidates WHERE posted_at >= $2 AND posted_at < $3 ORDER BY source_type,source_id", []any{0, s.q.From, s.q.Until}, func(r *sql.Rows) error {
		var kind, no string
		var id int
		if err := r.Scan(&kind, &id, &no); err != nil {
			return err
		}
		s.add(kind+":"+strconv.Itoa(id), "stop", no+" · 请先在采购待调整确认应付差额")
		return nil
	})
}

func (s *monthSources) receipt(id int, no string) error {
	b, err := invoiceReceiptBasis(s.ctx, s.c, id)
	if errors.Is(err, biz.ErrBadParam) || errors.Is(err, biz.ErrFinanceFactSourceAmountInvalid) {
		s.add(fmt.Sprintf("missing-receipt:%d", id), "stop", no+" · 采购入库核对来源缺失，请核对供应商、采购行及价格")
		return nil
	}
	if err != nil {
		return err
	}
	row, err := s.c.PurchaseInvoiceCheck.Query().Where(purchaseinvoicecheck.ReceiptID(id)).Order(ent.Desc(purchaseinvoicecheck.FieldRevision)).First(s.ctx)
	if err != nil && !ent.IsNotFound(err) {
		return err
	}
	if row != nil {
		saved, err := invoiceSnapshot(row)
		if err != nil {
			return err
		}
		b.Invoice = saved.Comparison.Invoice
		s.versions = append(s.versions, fmt.Sprintf("receipt:%d:%d", id, row.Revision))
	}
	if err = biz.ComparePurchaseInvoice(b); err != nil {
		return err
	}
	s.receipts[id] = b
	s.versions = append(s.versions, biz.CostDigest(b))
	issues := append([]string{}, b.Differences...)
	for _, line := range b.Lines {
		for _, issue := range line.Differences {
			issues = append(issues, fmt.Sprintf("%s 第%d行 %s", line.OrderNo, line.LineNo, issue))
		}
	}
	for i, issue := range issues {
		s.add(fmt.Sprintf("match:%d:%d", id, i), "difference", b.ReceiptNo+" · "+issue)
	}
	return nil
}

func remainingCost(v biz.ProductionCost) bool {
	if !reviewZero(v.Input.Closing) {
		return true
	}
	for _, m := range v.Input.Materials {
		if m.Remaining != "" && !reviewZero(m.Remaining) {
			return true
		}
	}
	return false
}

func reviewZero(text string) bool {
	d, err := decimal.NewFromString(text)
	return err == nil && d.IsZero()
}

func (s *monthSources) costs() error {
	savedIDs, err := s.c.ProductionCostReview.Query().Where(pc.Period(s.q.Period)).Select(pc.FieldProductionOrderID).Ints(s.ctx)
	if err != nil {
		return err
	}
	orders, err := s.c.ProductionOrder.Query().Where(productionorder.ReleasedAtLT(s.q.Until), productionorder.StatusIn(biz.ProductionOrderStatusReleased, biz.ProductionOrderStatusClosed), productionorder.Or(productionorder.ClosedAtIsNil(), productionorder.ClosedAtGTE(s.q.From), productionorder.IDIn(savedIDs...))).Order(ent.Asc(productionorder.FieldID)).All(s.ctx)
	if err != nil {
		return err
	}
	for _, o := range orders {
		key := "cost:" + strconv.Itoa(o.ID)
		// 与月度成本历史共用当前来源判定，冻结版由后续版本承接差额。
		records, err := readCostRecords(s.ctx, s.c, biz.CostQuery{Period: s.q.Period, OrderID: o.ID})
		if err != nil {
			return err
		}
		if len(records) == 0 {
			s.add(key, "stop", o.OrderNo+" · 尚未保存成本核对")
			continue
		}
		saved := records[0]
		s.versions = append(s.versions, fmt.Sprintf("%s:%d:%s", key, saved.Revision, saved.Basis))
		if saved.Estimated || saved.Finished == nil || len(saved.Problems) > 0 {
			s.add(key, "stop", o.OrderNo+" · 暂估或待核，请补价并重新归集")
			continue
		}
		// 结转后的历史版本不可改写。补价和退料由最新可调整月份承接。
		frozen, err := s.c.ProductionCostReview.Query().Where(pc.ProductionOrderID(o.ID), pc.PeriodGT(s.q.Period)).Exist(s.ctx)
		if err != nil {
			return err
		}
		if !frozen {
			if o.Status == biz.ProductionOrderStatusClosed && o.ClosedAt != nil && o.ClosedAt.Before(s.q.Until) && remainingCost(saved) {
				s.add(key, "stop", o.OrderNo+" · 关单尚有期末在制或余料，请核实退料及完工结转")
				continue
			}
			if saved.SourceChanged {
				s.add(key, "stop", o.OrderNo+" · 来源已变化，请核查用料、完工与在制并另存版本")
				continue
			}
		}
		s.add(key, "info", fmt.Sprintf("%s · 第%d版，完工 %s，在制 %s 元", o.OrderNo, saved.Revision, saved.Finished, saved.Input.Closing))
	}
	return nil
}

// 单次收货允许分批。按采购行和币种累计历史净入库及最新票行分摊，不能让多批各自低于订购量掩盖合计超量。
type receiptTotal struct {
	batches                                       int
	ordered, received, invoiced, expected, billed decimal.Decimal
	comparable                                    bool
}

func (s *monthSources) checkCumulativeReceipts() error {
	if len(s.receipts) == 0 {
		return nil
	}
	key := func(c *biz.PurchaseInvoiceComparison, l *biz.InvoiceMatchLine) string {
		return fmt.Sprintf("%s 第%d行 · %s", l.OrderNo, l.LineNo, c.Currency)
	}
	totals := map[string]*receiptTotal{}
	for _, c := range s.receipts {
		for _, l := range c.Lines {
			totals[key(c, l)] = &receiptTotal{ordered: l.Ordered, comparable: true}
		}
	}
	add := func(c *biz.PurchaseInvoiceComparison) {
		for _, l := range c.Lines {
			t := totals[key(c, l)]
			if t == nil {
				continue
			}
			t.batches++
			t.received = t.received.Add(l.Received)
			t.invoiced = t.invoiced.Add(l.Invoiced)
			if l.ReceiptPrice == nil || (c.Invoice != nil && c.Invoice.Currency != c.Currency) {
				t.comparable = false
				continue
			}
			t.expected = t.expected.Add(l.ReceiptPrice.Mul(l.Received).Round(6))
			t.billed = t.billed.Add(l.InvoiceAmount)
		}
	}
	for _, c := range s.receipts {
		add(c)
	}
	currentIDs := make([]int, 0, len(s.receipts))
	for id := range s.receipts {
		currentIDs = append(currentIDs, id)
	}
	orderItems, err := s.c.PurchaseReceiptItem.Query().Where(pri.ReceiptIDIn(currentIDs...), pri.PurchaseOrderItemIDNotNil(), purchaseReceiptItemPostedPredicate()).Select(pri.FieldPurchaseOrderItemID).Ints(s.ctx)
	if err != nil {
		return err
	}
	ids, err := s.c.PurchaseReceiptItem.Query().Where(pri.PurchaseOrderItemIDIn(orderItems...), pri.HasReceiptWith(purchasereceipt.Status(biz.PurchaseReceiptStatusPosted), purchasereceipt.PostedAtLT(s.q.From)), purchaseReceiptItemPostedPredicate()).Unique(true).Order(ent.Asc(pri.FieldReceiptID)).Select(pri.FieldReceiptID).Ints(s.ctx)
	if err != nil {
		return err
	}
	for i, id := range ids {
		if i > 0 && ids[i-1] == id {
			continue
		}
		b, err := invoiceReceiptBasis(s.ctx, s.c, id)
		if err != nil {
			return err
		}
		relevant := false
		for _, l := range b.Lines {
			if totals[key(b, l)] != nil {
				relevant = true
				break
			}
		}
		if !relevant {
			continue
		}
		row, err := s.c.PurchaseInvoiceCheck.Query().Where(purchaseinvoicecheck.ReceiptID(id)).Order(ent.Desc(purchaseinvoicecheck.FieldRevision)).First(s.ctx)
		if err != nil && !ent.IsNotFound(err) {
			return err
		}
		if row != nil {
			saved, err := invoiceSnapshot(row)
			if err != nil {
				return err
			}
			b.Invoice = saved.Comparison.Invoice
		}
		if err = biz.ComparePurchaseInvoice(b); err != nil {
			return err
		}
		s.versions = append(s.versions, biz.CostDigest(b))
		add(b)
	}
	keys := []string{}
	for k := range totals {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		t := totals[k]
		if t.batches < 2 {
			continue
		}
		kind := "info"
		if !t.comparable || t.received.GreaterThan(t.ordered) || !t.received.Equal(t.invoiced) || !t.expected.Equal(t.billed) {
			kind = "difference"
		}
		title := fmt.Sprintf("%s · 累计订购 %s，净入库 %s，开票 %s", k, t.ordered, t.received, t.invoiced)
		if t.comparable {
			title += fmt.Sprintf("，应计 %s，票额 %s", t.expected, t.billed)
		} else {
			title += "，请核对缺价或异币种"
		}
		s.add("cumulative:"+biz.CostDigest(k), kind, title)
	}
	return nil
}

// 应办月份来自业务事件和在制区间。未保存的月份不能从核对记录表本身发现。
func (s *monthSources) requiredMonths() (map[string]bool, error) {
	required := map[string]bool{}
	var events []string
	if s.q.Item == biz.MonthCash || s.q.Item == biz.MonthSettlement || s.q.Item == biz.MonthHandoff {
		events = append(events, `SELECT posted_at t FROM finance_payments UNION ALL SELECT reversed_at FROM finance_payments UNION ALL SELECT occurred_at FROM finance_payments WHERE status IN ('DRAFT','APPROVED')`)
	}
	if s.q.Item == biz.MonthSettlement || s.q.Item == biz.MonthHandoff {
		events = append(events, `SELECT posted_at t FROM finance_facts UNION ALL SELECT cancelled_at FROM finance_facts WHERE posted_at IS NOT NULL UNION ALL SELECT occurred_at FROM finance_facts WHERE status='DRAFT' UNION ALL SELECT created_at FROM finance_allocations UNION ALL SELECT created_at FROM finance_credit_notes`)
	}
	if s.q.Item == biz.MonthSupply || s.q.Item == biz.MonthHandoff {
		events = append(events, `SELECT shipped_at t FROM shipments WHERE status='SHIPPED' UNION ALL SELECT posted_at FROM purchase_receipts WHERE status='POSTED' UNION ALL SELECT posted_at FROM purchase_returns WHERE status='POSTED' UNION ALL SELECT posted_at FROM purchase_receipt_adjustments WHERE status='POSTED' UNION ALL SELECT posted_at FROM outsourcing_facts WHERE status='POSTED' AND fact_type='RETURN_RECEIPT' UNION ALL SELECT completed_at FROM production_wip_batches WHERE status='ACCEPTED' AND EXISTS (SELECT 1 FROM production_wip_outsourcing_allocations a WHERE a.production_wip_batch_id=production_wip_batches.id)`)
	}
	if len(events) > 0 {
		query := "SELECT DISTINCT SUBSTR(CAST(" + progressDateSQL("t", s.db) + " AS TEXT),1,7) FROM (" + strings.Join(events, " UNION ALL ") + ") e WHERE t<$1"
		err := s.scan(query, []any{s.q.From}, func(r *sql.Rows) error {
			var m string
			if err := r.Scan(&m); err != nil {
				return err
			}
			if _, _, err := biz.CostMonth(m); err != nil {
				return err
			}
			required[m] = true
			return nil
		})
		if err != nil {
			return nil, err
		}
	}
	if s.q.Item == biz.MonthCost || s.q.Item == biz.MonthHandoff {
		orders, err := s.c.ProductionOrder.Query().Where(productionorder.ReleasedAtLT(s.q.From), productionorder.StatusIn(biz.ProductionOrderStatusReleased, biz.ProductionOrderStatusClosed)).Select(productionorder.FieldReleasedAt, productionorder.FieldClosedAt).All(s.ctx)
		if err != nil {
			return nil, err
		}
		periods, err := s.c.ProductionCostReview.Query().Where(pc.PeriodLT(s.q.Period)).Select(pc.FieldPeriod).Strings(s.ctx)
		if err != nil {
			return nil, err
		}
		for _, month := range periods {
			required[month] = true
		}
		start, _, _ := biz.CostMonth(s.q.Period)
		for _, o := range orders {
			released := o.ReleasedAt.In(start.Location())
			for m := time.Date(released.Year(), released.Month(), 1, 0, 0, 0, 0, start.Location()); m.Before(start) && (o.ClosedAt == nil || !o.ClosedAt.Before(m)); m = m.AddDate(0, 1, 0) {
				required[m.Format("2006-01")] = true
			}
		}
	}
	return required, nil
}
