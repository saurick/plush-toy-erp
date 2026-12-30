package data

import (
	"context"
	"database/sql"
	"fmt"
	"strconv"
	"strings"

	"github.com/shopspring/decimal"
	"server/internal/biz"
)

// All branches use the detail transaction. Build only authorized projections:
// unauthorized financial tables and commercial columns never enter the query.
const lineageWork = `WITH work AS (
 SELECT i.* FROM production_order_items i JOIN sales_order_items l ON l.id=i.sales_order_item_id
 WHERE l.sales_order_id=$1
), batches AS (
 SELECT b.* FROM production_wip_batches b JOIN work w ON w.id=b.production_order_item_id AND w.production_order_id=b.production_order_id
) `

type lineageSource struct {
	kind, id, number, parent, status, date, created, detail, quantity, unit, amount, currency, balance, unitPrice, from string
}

func (s lineageSource) query(dialect string, quality bool) string {
	text := func(v string) string {
		if v == "" {
			return "''"
		}
		return "COALESCE(CAST(" + v + " AS TEXT),'')"
	}
	return "SELECT " + strings.Join([]string{"'" + s.kind + "'", s.id, text(s.number), text(s.parent), text(s.status), text(progressDateSQL(s.date, dialect)), s.created, lineageEnteredSQL(s, quality), text(s.detail), text(s.quantity), text(s.unit), text(s.amount), text(s.currency), text(s.balance), text(s.unitPrice)}, ",") + " " + s.from
}

// The normalized scope contains only positive integer IDs from the authenticated
// account. An absent or empty scope never grants access to warehouse documents.
func lineageWarehouseFilter(ctx context.Context) func(string) string {
	scope, _ := biz.WarehouseDataScopeFromContext(ctx)
	if scope.IsAll() {
		return func(string) string { return "TRUE" }
	}
	if scope.Mode != biz.DataScopeModeAssigned || len(scope.WarehouseIDs) == 0 {
		return func(string) string { return "FALSE" }
	}
	ids := make([]string, len(scope.WarehouseIDs))
	for i, id := range scope.WarehouseIDs {
		ids[i] = strconv.Itoa(id)
	}
	list := strings.Join(ids, ",")
	return func(alias string) string { return alias + ".warehouse_id IN (" + list + ")" }
}

func lineageSources(key string, q biz.BusinessProgressQuery, deliveryKnown bool, warehouse func(string) string) (string, []lineageSource) {
	a := q.Lineage
	var sources []lineageSource
	add := func(s lineageSource) { sources = append(sources, s) }
	var prefix string
	switch key {
	case "sales_order":
		so := lineageSource{kind: "sales_order", id: "s.id", number: "s.order_no", status: "s.lifecycle_status", date: "s.order_date", created: "s.created_at",
			detail: "'明细 ' || CAST((SELECT COUNT(*) FROM sales_order_items i WHERE i.sales_order_id=s.id) AS TEXT) || ' 款'", from: "FROM sales_orders s WHERE s.id=$1"}
		if a.SalesAmount {
			so.amount, so.currency = "s.order_total", "s.currency"
		}
		add(so)
	case "procurement":
		// The application has a persistent ID and submission time, but no document number.
		if a.Engineering {
			add(lineageSource{kind: "material_review", id: "r.id", parent: "r.order_no_snapshot", status: "r.status", date: "r.submitted_at", created: "r.submitted_at", from: "FROM engineering_material_requests r WHERE r.sales_order_id=$1"})
		}
		if !a.Purchase {
			break
		}
		po := lineageSource{kind: "purchase_order", id: "p.id", number: "p.purchase_order_no", parent: "r.order_no_snapshot", status: "p.lifecycle_status", date: "p.purchase_date", created: "p.created_at",
			from: "FROM purchase_orders p JOIN engineering_material_requests r ON r.id=p.engineering_material_request_id WHERE r.sales_order_id=$1"}
		if a.Engineering {
			po.detail = "'用料申请记录 ' || CAST(r.id AS TEXT)"
		}
		if a.Commercial {
			// 多种单价或单位不能合成一项采购单价。存在未核价行时不显示部分合计。
			po.unitPrice = "(SELECT CASE WHEN COUNT(*)=COUNT(i.unit_price) AND COUNT(DISTINCT i.unit_price)=1 AND COUNT(DISTINCT i.unit_id)=1 THEN MIN(i.unit_price) END FROM purchase_order_items i WHERE i.purchase_order_id=p.id AND i.line_status<>'canceled')"
			po.amount, po.currency = "(SELECT CASE WHEN COUNT(*)=COUNT(i.amount) THEN SUM(i.amount) END FROM purchase_order_items i WHERE i.purchase_order_id=p.id AND i.line_status<>'canceled')", "p.currency"
		}
		add(po)
		if !a.Receipt {
			break
		}
		prefix = `WITH receipt_lines AS (
 SELECT i.id,i.receipt_id,i.quantity,i.unit_id,p.purchase_order_no
 FROM engineering_material_requests r JOIN purchase_orders p ON p.engineering_material_request_id=r.id
 JOIN purchase_order_items l ON l.purchase_order_id=p.id JOIN purchase_receipt_items i ON i.purchase_order_item_id=l.id
 WHERE r.sales_order_id=$1 AND NOT EXISTS (
 SELECT 1 FROM purchase_receipt_items sibling WHERE sibling.receipt_id=i.receipt_id
 AND (sibling.warehouse_id IS NULL OR NOT (` + warehouse("sibling") + `)))
 ), receipts AS (
 SELECT l.receipt_id,CASE WHEN COUNT(DISTINCT l.purchase_order_no)=1 THEN MIN(l.purchase_order_no) ELSE '' END AS parent,
 CASE WHEN COUNT(DISTINCT l.unit_id)=1 THEN SUM(l.quantity) END AS qty,
 CASE WHEN COUNT(DISTINCT l.unit_id)=1 THEN MIN(u.name) END AS unit
 FROM receipt_lines l LEFT JOIN units u ON u.id=l.unit_id GROUP BY l.receipt_id
 ) `
		add(lineageSource{kind: "purchase_receipt", id: "r.id", number: "r.receipt_no", parent: "x.parent", status: "r.status", date: "r.received_at", created: "r.created_at", quantity: "x.qty", unit: "x.unit", from: "FROM receipts x JOIN purchase_receipts r ON r.id=x.receipt_id"})
		if a.Quality {
			add(lineageSource{kind: "incoming_inspection", id: "i.id", number: "i.inspection_no", parent: "r.receipt_no", status: "i.status", date: "i.inspected_at", created: "i.created_at", detail: "i.result", from: `FROM receipts x JOIN purchase_receipts r ON r.id=x.receipt_id JOIN quality_inspections i ON i.purchase_receipt_id=r.id AND ` + warehouse("i") + `
 WHERE (i.purchase_receipt_item_id IS NULL AND NOT EXISTS (
 SELECT 1 FROM purchase_receipt_items other WHERE other.receipt_id=r.id AND NOT EXISTS (SELECT 1 FROM receipt_lines own WHERE own.id=other.id)
 )) OR EXISTS (SELECT 1 FROM receipt_lines l WHERE l.id=i.purchase_receipt_item_id AND l.receipt_id=r.id)`})
		}
		for _, correction := range []struct {
			allowed                              bool
			kind, table, items, fk, number, date string
		}{
			{a.Returns, "purchase_return", "purchase_returns", "purchase_return_items", "return_id", "return_no", "returned_at"},
			{a.Adjustments, "receipt_adjustment", "purchase_receipt_adjustments", "purchase_receipt_adjustment_items", "adjustment_id", "adjustment_no", "adjusted_at"},
		} {
			if !correction.allowed {
				continue
			}
			lines := " FROM " + correction.items + " t WHERE t." + correction.fk + "=c.id"
			add(lineageSource{kind: correction.kind, id: "c.id", number: "c." + correction.number, parent: "r.receipt_no", status: "c.status", date: "c." + correction.date, created: "c.created_at",
				from: "FROM receipts x JOIN purchase_receipts r ON r.id=x.receipt_id JOIN " + correction.table + " c ON c.purchase_receipt_id=r.id WHERE EXISTS(SELECT 1" + lines + ") AND NOT EXISTS(SELECT 1" + lines + " AND (NOT (" + warehouse("t") + ") OR NOT EXISTS (SELECT 1 FROM receipt_lines l WHERE l.id=t.purchase_receipt_item_id AND l.receipt_id=r.id)))"})
		}
	case "production":
		prefix = lineageWork
		add(lineageSource{kind: "production_order", id: "p.id", number: "p.order_no", parent: "s.order_no", status: "p.status", date: "p.released_at", created: "p.created_at", quantity: "x.qty", unit: "x.unit",
			from: `FROM (SELECT production_order_id,CASE WHEN COUNT(DISTINCT unit_id)=1 THEN SUM(planned_quantity) END qty,
 CASE WHEN COUNT(DISTINCT unit_id)=1 THEN MIN(unit_name_snapshot) END unit FROM work GROUP BY production_order_id) x
 JOIN production_orders p ON p.id=x.production_order_id JOIN sales_orders s ON s.id=$1`})
		if a.ProductionFact {
			// 退料直接引用原领料事实，二者必须属于同一用料需求行。
			prefix += `, issues AS (
 SELECT f.id,f.fact_no,f.status,f.occurred_at,f.created_at,f.fact_type,f.quantity,f.unit_id,f.source_line_id,p.order_no
 FROM work w JOIN production_order_material_requirements m ON m.production_order_item_id=w.id AND m.production_order_id=w.production_order_id
 JOIN production_orders p ON p.id=w.production_order_id JOIN production_facts f ON f.source_type='PRODUCTION_ORDER' AND f.source_id=p.id AND f.source_line_id=m.id
 WHERE f.fact_type='MATERIAL_ISSUE' AND ` + warehouse("f") + `) `
			issue := lineageSource{kind: "material_issue", id: "f.id", number: "f.fact_no", parent: "f.order_no", status: "f.status", date: "f.occurred_at", created: "f.created_at", detail: "f.fact_type", quantity: "f.quantity", unit: "u.name",
				from: "FROM issues f JOIN units u ON u.id=f.unit_id"}
			add(issue)
			returned := issue
			returned.parent = "original.fact_no"
			returned.from = `FROM issues original JOIN production_facts f ON f.source_type='PRODUCTION_FACT' AND f.source_id=original.id AND f.source_line_id=original.source_line_id
 JOIN units u ON u.id=f.unit_id WHERE f.fact_type='MATERIAL_RETURN' AND ` + warehouse("f")
			add(returned)
		}
		if !q.Access.WIP {
			break
		}
		add(lineageSource{kind: "wip_batch", id: "b.id", number: "b.batch_no", parent: "p.order_no", status: "b.status", date: "b.started_at", created: "b.created_at", quantity: "b.quantity", unit: "w.unit_name_snapshot", from: "FROM batches b JOIN production_orders p ON p.id=b.production_order_id JOIN work w ON w.id=b.production_order_item_id"})
		if a.Exception {
			add(lineageSource{kind: "production_exception", id: "d.id", number: "d.decision_no", status: "d.status", detail: "d.execution_status", date: "d.requested_at", created: "d.requested_at", from: "FROM work w JOIN production_exception_decisions d ON d.production_order_item_id=w.id AND d.production_order_id=w.production_order_id"})
		}
		if a.ProductionFact {
			add(lineageSource{kind: "production_rework", id: "f.id", number: "f.fact_no", parent: "r.fact_no", status: "f.status", date: "f.occurred_at", created: "f.created_at", quantity: "f.quantity", unit: "u.name",
				from: `FROM work w JOIN production_facts r ON r.source_type='PRODUCTION_ORDER' AND r.source_id=w.production_order_id AND r.source_line_id=w.id AND r.fact_type='FINISHED_GOODS_RECEIPT'
 JOIN production_facts f ON f.source_type='PRODUCTION_FACT' AND f.source_id=r.id AND f.source_line_id=w.id AND f.fact_type='REWORK' JOIN units u ON u.id=f.unit_id WHERE ` + warehouse("f") + " AND " + warehouse("r")})
		}
		if !a.Outsourcing {
			break
		}
		prefix += `, linked AS (
 SELECT o.id order_id,b.batch_no FROM batches b JOIN outsourcing_orders o ON o.source_wip_batch_id=b.id
 UNION SELECT i.outsourcing_order_id,b.batch_no FROM batches b JOIN production_wip_outsourcing_allocations a ON a.production_wip_batch_id=b.id
 JOIN outsourcing_order_items i ON i.id=a.outsourcing_order_item_id
 ), contracts AS (SELECT order_id,CASE WHEN COUNT(*)=1 THEN MIN(batch_no) ELSE '' END parent FROM linked GROUP BY order_id),
 contract_lines AS (
 SELECT i.id,i.outsourcing_order_id
 FROM contracts x JOIN outsourcing_orders o ON o.id=x.order_id
 JOIN outsourcing_order_items i ON i.outsourcing_order_id=o.id
 LEFT JOIN production_wip_outsourcing_allocations a ON a.outsourcing_order_item_id=i.id
 JOIN batches b ON b.id=COALESCE(a.production_wip_batch_id,o.source_wip_batch_id)
 ) `
		os := lineageSource{kind: "outsourcing_order", id: "o.id", number: "o.outsourcing_order_no", parent: "x.parent", status: "o.lifecycle_status", date: "o.order_date", created: "o.created_at", from: "FROM contracts x JOIN outsourcing_orders o ON o.id=x.order_id"}
		if a.Purchase && a.Commercial {
			// 混单或有无法归属的合同明细时，不把整单加工费归入本销售订单。
			const activeLines = ` FROM outsourcing_order_items i LEFT JOIN contract_lines l ON l.id=i.id
 WHERE i.outsourcing_order_id=o.id AND i.line_status<>'canceled')`
			os.unitPrice = "(SELECT CASE WHEN COUNT(*)=COUNT(l.id) AND COUNT(*)=COUNT(i.unit_price) AND COUNT(DISTINCT i.unit_price)=1 AND COUNT(DISTINCT i.unit_id)=1 THEN MIN(i.unit_price) END" + activeLines
			os.amount = "(SELECT CASE WHEN COUNT(*)=COUNT(l.id) AND COUNT(*)=COUNT(i.amount) THEN SUM(i.amount) END" + activeLines
			os.currency = "o.currency"
		}
		add(os)
		if a.OutsourcingFact {
			add(lineageSource{kind: "wip_return", id: "e.id", number: "b.batch_no", parent: "b.batch_no", status: "e.to_status", quantity: "e.quantity", unit: "w.unit_name_snapshot", date: "e.created_at", created: "e.created_at", from: `FROM batches b JOIN work w ON w.id=b.production_order_item_id JOIN production_wip_events e ON e.production_wip_batch_id=b.id AND e.action='OUTSOURCE_RETURN'`})
			add(lineageSource{kind: "outsourcing_return", id: "f.id", number: "f.fact_no", parent: "o.outsourcing_order_no", status: "f.status", date: "f.occurred_at", created: "f.created_at", quantity: "f.quantity", unit: "u.name",
				from: `FROM contracts x JOIN outsourcing_orders o ON o.id=x.order_id JOIN outsourcing_facts f ON f.source_type='OUTSOURCING_ORDER' AND f.source_id=o.id
 JOIN contract_lines l ON l.outsourcing_order_id=o.id AND l.id=f.source_line_id
 JOIN units u ON u.id=f.unit_id WHERE f.fact_type='RETURN_RECEIPT' AND ` + warehouse("f")})
		}
	case "quality_inbound":
		prefix = lineageWork
		if q.Access.WIP && a.Quality {
			add(lineageSource{kind: "production_inspection", id: "i.id", number: "i.inspection_no", parent: "b.batch_no", status: "i.status", date: "i.inspected_at", created: "i.created_at", detail: "i.result", from: "FROM batches b JOIN quality_inspections i ON i.production_wip_batch_id=b.id WHERE (i.source_type='PRODUCTION_WIP' AND i.warehouse_id IS NULL) OR " + warehouse("i")})
		}
		if a.ProductionFact {
			add(lineageSource{kind: "finished_goods_receipt", id: "f.id", number: "f.fact_no", parent: "p.order_no", status: "f.status", date: "f.occurred_at", created: "f.created_at", quantity: "f.quantity", unit: "u.name",
				from: `FROM work w JOIN production_orders p ON p.id=w.production_order_id JOIN production_facts f ON f.source_id=p.id AND f.source_line_id=w.id
 JOIN units u ON u.id=f.unit_id WHERE f.source_type='PRODUCTION_ORDER' AND f.fact_type='FINISHED_GOODS_RECEIPT' AND ` + warehouse("f")})
		}
	case "shipment":
		sh := lineageSource{kind: "shipment", id: "h.id", number: "h.shipment_no", parent: "s.order_no", status: "h.status", date: "h.shipped_at", created: "h.created_at", detail: "h.finance_release_status",
			from: "FROM shipments h JOIN sales_orders s ON s.id=h.sales_order_id WHERE s.id=$1"}
		if deliveryKnown {
			sh.quantity = "CASE WHEN h.status='SHIPPED' THEN (SELECT CASE WHEN COUNT(DISTINCT unit_id)=1 THEN SUM(quantity) END FROM shipment_items WHERE shipment_id=h.id) END"
			sh.unit = "(SELECT CASE WHEN COUNT(DISTINCT l.unit_id)=1 THEN MIN(u.name) END FROM shipment_items l JOIN units u ON u.id=l.unit_id WHERE l.shipment_id=h.id AND h.status='SHIPPED')"
		}
		add(sh)
	case "finance":
		return financeLineageSources(a)
	}
	return prefix, sources
}

func financeLineageSources(a biz.BusinessLineageAccess) (string, []lineageSource) {
	var docs []lineageSource
	if a.Payment {
		p := lineageSource{kind: "advance", id: "p.id", number: "p.payment_no", parent: "s.order_no", status: "p.status", date: "p.occurred_at", created: "p.created_at",
			from: `FROM finance_payments p JOIN sales_orders s ON p.source_id=s.id AND p.counterparty_id=s.customer_id
 WHERE s.id=$1 AND p.source_type='sales_order' AND p.kind='ADVANCE' AND p.counterparty_type='CUSTOMER' AND p.direction='RECEIPT'`}
		if a.Settlement {
			p.amount, p.currency = "p.amount", "p.currency"
		}
		docs = append(docs, p)
	}
	// Receivables and invoices are independent facts originating at a shipment.
	origin := ` FROM shipments h JOIN sales_orders s ON s.id=h.sales_order_id
 JOIN finance_facts f ON f.source_type='SHIPMENT' AND f.source_id=h.id AND f.counterparty_type='CUSTOMER' AND f.counterparty_id=s.customer_id `
	for _, kind := range []string{"receivable", "invoice"} {
		if (kind == "receivable" && !a.Receivable) || (kind == "invoice" && !a.Invoice) {
			continue
		}
		f := lineageSource{kind: kind, id: "f.id", number: "f.fact_no", status: "f.status", date: "f.occurred_at", created: "f.created_at",
			from: origin + " WHERE s.id=$1 AND f.fact_type='" + strings.ToUpper(kind) + "'"}
		if a.Shipment {
			f.parent = "h.shipment_no"
		}
		if a.Settlement {
			f.amount, f.currency = "f.amount", "f.currency"
			if kind == "receivable" {
				f.balance = `CASE WHEN f.status IN ('POSTED','SETTLED') THEN f.amount
 -COALESCE((SELECT ` + allocatedTotalSQL + ` FROM finance_allocations WHERE finance_fact_id=f.id),0)
 -COALESCE((SELECT ` + creditedTotalSQL + ` FROM finance_credit_notes WHERE finance_fact_id=f.id),0) END`
			}
		}
		docs = append(docs, f)
	}
	if a.Receivable && a.Payment {
		x := lineageSource{kind: "allocation", id: "x.id", number: "p.payment_no", parent: "f.fact_no", status: "x.status", detail: "p.status", date: "p.occurred_at", created: "x.created_at",
			from: origin + ` JOIN finance_allocations x ON x.finance_fact_id=f.id AND x.currency=f.currency
 JOIN finance_payments p ON p.id=x.payment_id AND p.currency=x.currency AND p.counterparty_id=f.counterparty_id AND p.counterparty_type='CUSTOMER'
 WHERE s.id=$1 AND f.fact_type='RECEIVABLE' AND p.direction='RECEIPT'`}
		if a.Settlement {
			x.amount, x.currency = "x.amount", "x.currency"
		}
		docs = append(docs, x)
	}
	return "", docs
}

// Each stage has its own bound: many batches must not displace a later shipment or receipt.
const lineageStageLimit = 50

func loadOrderLineage(ctx context.Context, tx *sql.Tx, q biz.BusinessProgressQuery, dialect string, deliveryKnown bool) (*biz.BusinessLineage, error) {
	result := biz.NewBusinessLineage(q)
	warehouse := lineageWarehouseFilter(ctx)
	for i := range result.Stages {
		stage := &result.Stages[i]
		if !stage.Readable {
			result.Restricted = true
			continue
		}
		prefix, sources := lineageSources(stage.Key, q, deliveryKnown, warehouse)
		if len(sources) == 0 {
			return nil, fmt.Errorf("missing lineage source %s", stage.Key)
		}
		parts := make([]string, len(sources))
		for j, s := range sources {
			parts[j] = s.query(dialect, q.Lineage.Quality)
		}
		if prefix == "" {
			prefix = "WITH "
		} else {
			prefix += ", "
		}
		query := prefix + `documents(kind,id,number,parent,status,business_date,created,entered,detail,qty,unit,price,ccy,balance,unit_price) AS (` + strings.Join(parts, " UNION ALL ") + `)
 SELECT kind,id,number,parent,status,business_date,detail,qty,unit,price,ccy,balance,unit_price,entered,COUNT(*) OVER()
 FROM documents ORDER BY created DESC NULLS LAST,id DESC,kind LIMIT $2`
		if err := readLineageStage(ctx, tx, query, q, stage); err != nil {
			return nil, fmt.Errorf("read lineage %s: %w", stage.Key, err)
		}
		if err := lineageEvidence(ctx, tx, stage, q.Lineage); err != nil {
			return nil, err
		}
		result.Nodes = append(result.Nodes, stage.Documents...)
		result.Truncated = result.Truncated || stage.Truncated
	}
	if err := projectLineageEdges(ctx, tx, result); err != nil {
		return nil, err
	}
	return result, nil
}

func readLineageStage(ctx context.Context, tx *sql.Tx, query string, q biz.BusinessProgressQuery, stage *biz.BusinessLineageStage) (err error) {
	rows, err := tx.QueryContext(ctx, query, q.ID, lineageStageLimit)
	if err != nil {
		return err
	}
	defer func() {
		if e := rows.Close(); err == nil {
			err = e
		}
	}()
	for rows.Next() {
		var doc biz.BusinessLineageDocument
		var currency string
		var entered any
		if err = rows.Scan(&doc.Type, &doc.ID, &doc.Number, &doc.Upstream, &doc.Status, &doc.Date, &doc.Detail, &doc.Quantity, &doc.Unit, &doc.Amount, &currency, &doc.Balance, &doc.UnitPrice, &entered, &stage.Count); err != nil {
			return err
		}
		doc.NodeKey, doc.StageKey = nodeKey(doc.Type, doc.ID), stage.Key
		if entered != nil {
			at, e := auditEventTime(entered)
			if e != nil {
				return e
			}
			doc.ProgressDwell = q.Schedule.Dwell(q.SnapshotAt, at)
			if doc.Hours != nil && (stage.Hours == nil || *doc.Hours > *stage.Hours) {
				stage.ProgressDwell = doc.ProgressDwell
			}
		}
		doc.Date = progressDate(doc.Date)
		for _, field := range []*string{&doc.Quantity, &doc.Amount, &doc.Balance, &doc.UnitPrice} {
			if *field == "" {
				continue
			}
			value, e := decimal.NewFromString(*field)
			if e != nil {
				return e
			}
			*field = value.String()
			if field != &doc.Quantity {
				if currency == "" {
					return fmt.Errorf("missing currency for %s", doc.Type)
				}
				*field = currency + " " + *field
			}
		}
		stage.Documents = append(stage.Documents, doc)
	}
	stage.Truncated = stage.Count > len(stage.Documents)
	return rows.Err()
}
