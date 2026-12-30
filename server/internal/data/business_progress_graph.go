package data

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/shopspring/decimal"
	"server/internal/biz"
)

func batchEnteredSQL(quality bool) string {
	rejected := "NULL"
	if quality {
		rejected = `(SELECT MAX(i.inspected_at) FROM quality_inspections i WHERE i.production_wip_batch_id=b.id AND i.source_type='PRODUCTION_WIP' AND i.warehouse_id IS NULL AND i.status='REJECTED' AND i.superseded_at IS NULL)`
	}
	return `CASE WHEN b.status IN ('PLANNED','IN_PROGRESS','OUTSOURCED','WAITING_QUALITY','REJECTED') THEN
 COALESCE((SELECT e.created_at FROM production_wip_events e WHERE e.production_wip_batch_id=b.id AND e.to_status=b.status AND (e.from_status IS NULL OR e.from_status<>e.to_status) ORDER BY e.batch_version DESC LIMIT 1),
 CASE b.status WHEN 'PLANNED' THEN b.created_at WHEN 'WAITING_QUALITY' THEN b.completed_at WHEN 'REJECTED' THEN ` + rejected + ` ELSE b.started_at END) END`
}

func lineageEnteredSQL(s lineageSource, quality bool) string {
	switch s.kind {
	case "wip_batch":
		return batchEnteredSQL(quality)
	case "production_order":
		return "CASE WHEN p.status='RELEASED' THEN p.released_at WHEN p.status='DRAFT' THEN p.created_at END"
	case "production_exception":
		return "CASE WHEN d.status='SUBMITTED' THEN d.requested_at WHEN d.status='APPROVED' AND d.execution_status='PENDING' THEN d.decided_at END"
	case "material_review":
		return "CASE WHEN r.status='SUBMITTED' THEN r.submitted_at WHEN r.status='BOSS_APPROVED' THEN r.boss_reviewed_at END"
	case "sales_order", "purchase_order", "outsourcing_order":
		return fmt.Sprintf(`CASE WHEN %s NOT IN ('closed','canceled') THEN (SELECT e.created_at FROM source_order_lifecycle_events e WHERE e.source_type='%s' AND e.source_id=%s AND e.to_status=%s AND e.from_status<>e.to_status ORDER BY e.source_version DESC LIMIT 1) END`, s.status, s.kind, s.id, s.status)
	case "shipment":
		return "CASE WHEN h.status NOT IN ('SHIPPED','CANCELLED') AND h.finance_release_status='APPROVED' THEN h.finance_released_at END"
	case "receivable":
		return "CASE WHEN f.status='POSTED' THEN f.posted_at END"
	}
	return "NULL"
}

func nodeKey(kind string, id int) string { return kind + ":" + strconv.Itoa(id) }

// Only the two sets of already authorized, bounded identifiers can form an edge.
// Repeated receipt lines of different units stay separate.
func projectLineageEdges(ctx context.Context, tx *sql.Tx, g *biz.BusinessLineage) error {
	ids := map[string][]string{}
	for _, d := range g.Nodes {
		ids[d.Type] = append(ids[d.Type], strconv.Itoa(d.ID))
	}
	var parts []string
	add := func(left, right, relation, from, to, source string, loop bool, measure ...string) {
		if len(ids[left]) == 0 || len(ids[right]) == 0 {
			return
		}
		qty, unit, group := "''", "''", ""
		if len(measure) > 0 {
			qty = "CAST(SUM(" + measure[0] + ") AS TEXT)"
			unit = "u.name"
			group = " GROUP BY " + from + "," + to + ",u.id,u.name"
		}
		parts = append(parts, fmt.Sprintf("SELECT DISTINCT '%s',%s,'%s',%s,'%s',%t,%s,%s FROM %s WHERE %s IN (%s) AND %s IN (%s)%s", left, from, right, to, relation, loop, qty, unit, source, from, strings.Join(ids[left], ","), to, strings.Join(ids[right], ","), group))
	}
	add("sales_order", "material_review", "requests", "r.sales_order_id", "r.id", "engineering_material_requests r", false)
	add("sales_order", "purchase_order", "purchases", "r.sales_order_id", "p.id", "purchase_orders p JOIN engineering_material_requests r ON r.id=p.engineering_material_request_id", false)
	add("material_review", "purchase_order", "sources", "p.engineering_material_request_id", "p.id", "purchase_orders p", false)
	add("sales_order", "production_order", "produces", "s.sales_order_id", "w.production_order_id", "production_order_items w JOIN sales_order_items s ON s.id=w.sales_order_item_id", false)
	add("sales_order", "shipment", "ships", "s.sales_order_id", "s.id", "shipments s", false)
	add("purchase_order", "purchase_receipt", "receives", "l.purchase_order_id", "i.receipt_id", "purchase_receipt_items i JOIN purchase_order_items l ON l.id=i.purchase_order_item_id JOIN units u ON u.id=i.unit_id", false, "i.quantity")
	add("purchase_receipt", "incoming_inspection", "inspects", "i.purchase_receipt_id", "i.id", "quality_inspections i", false)
	add("purchase_receipt", "purchase_return", "returns", "r.purchase_receipt_id", "r.id", "purchase_returns r", true)
	add("purchase_receipt", "receipt_adjustment", "adjusts", "r.purchase_receipt_id", "r.id", "purchase_receipt_adjustments r", true)
	add("production_order", "material_issue", "issues", "f.source_id", "f.id", "production_facts f JOIN units u ON f.unit_id=u.id AND f.fact_type='MATERIAL_ISSUE'", false, "f.quantity")
	add("material_issue", "material_issue", "returns", "f.source_id", "f.id", "production_facts f JOIN units u ON f.unit_id=u.id AND f.fact_type='MATERIAL_RETURN'", true, "f.quantity")
	add("production_order", "material_issue", "returns", "o.source_id", "f.id", "production_facts f JOIN production_facts o ON o.id=f.source_id AND f.fact_type='MATERIAL_RETURN'", true)
	add("production_order", "wip_batch", "batch", "b.production_order_id", "b.id", "production_wip_batches b", false)
	add("wip_batch", "wip_batch", "transfer", "b.source_batch_id", "b.id", "production_wip_batches b JOIN production_wip_batches p ON p.id=b.source_batch_id AND p.production_order_item_id=b.production_order_item_id AND p.production_order_operation_id<>b.production_order_operation_id AND p.flow_type=b.flow_type AND COALESCE(p.origin_exception_decision_id,0)=COALESCE(b.origin_exception_decision_id,0)", false)
	add("wip_batch", "wip_batch", "split", "b.source_batch_id", "b.id", "production_wip_batches b JOIN production_wip_batches p ON p.id=b.source_batch_id AND p.status='SPLIT' AND p.production_order_item_id=b.production_order_item_id", false)
	add("wip_batch", "wip_batch", "rework", "b.source_batch_id", "b.id", "production_wip_batches b JOIN production_wip_batches p ON p.id=b.source_batch_id AND p.status<>'SPLIT' AND b.flow_type IN ('REWORK','REMAKE') AND (p.flow_type<>b.flow_type OR p.status='REJECTED' OR COALESCE(p.origin_exception_decision_id,0)<>COALESCE(b.origin_exception_decision_id,0))", true)
	add("wip_batch", "production_inspection", "inspects", "i.production_wip_batch_id", "i.id", "quality_inspections i", false)
	for _, k := range []string{"incoming_inspection", "production_inspection"} {
		add(k, k, "reinspect", "i.correction_of_inspection_id", "i.id", "quality_inspections i", true)
	}
	add("production_inspection", "production_exception", "exception", "d.quality_inspection_id", "d.id", "production_exception_decisions d", false)
	add("wip_batch", "production_exception", "exception", "d.production_wip_batch_id", "d.id", "production_exception_decisions d", false)
	add("production_exception", "wip_batch", "rework", "d.id", "b.id", "production_wip_batches b JOIN production_exception_decisions d ON d.id=b.origin_exception_decision_id AND b.source_batch_id=d.production_wip_batch_id AND b.flow_type IN ('REWORK','REMAKE')", true)
	add("production_order", "finished_goods_receipt", "inbound", "f.source_id", "f.id", "production_facts f", false)
	add("wip_batch", "finished_goods_receipt", "inbound", "f.production_wip_batch_id", "f.id", "production_facts f", false)
	add("finished_goods_receipt", "production_rework", "rework", "f.source_id", "f.id", "production_facts f", true)
	add("production_rework", "wip_batch", "restart", "f.id", "b.id", "production_wip_batches b JOIN production_facts f ON f.id=b.origin_rework_fact_id AND b.source_batch_id IS NULL", true)
	add("wip_batch", "outsourcing_order", "allocate", "a.production_wip_batch_id", "i.outsourcing_order_id", "production_wip_outsourcing_allocations a JOIN outsourcing_order_items i ON i.id=a.outsourcing_order_item_id JOIN units u ON u.id=a.unit_id", false, "a.allocated_quantity")
	add("wip_batch", "outsourcing_order", "contract", "o.source_wip_batch_id", "o.id", "outsourcing_orders o JOIN production_wip_batches b ON b.id=o.source_wip_batch_id AND NOT EXISTS(SELECT 1 FROM production_wip_outsourcing_allocations a JOIN outsourcing_order_items x ON x.id=a.outsourcing_order_item_id WHERE x.outsourcing_order_id=o.id AND a.production_wip_batch_id=b.id)", false)
	add("outsourcing_order", "outsourcing_return", "receive_outsource", "f.source_id", "f.id", "outsourcing_facts f", false)
	add("wip_batch", "outsourcing_return", "receive_outsource", "a.production_wip_batch_id", "f.id", "outsourcing_facts f JOIN production_wip_outsourcing_allocations a ON a.outsourcing_order_item_id=f.source_line_id", false)
	add("wip_batch", "wip_return", "receive_outsource", "e.production_wip_batch_id", "e.id", "production_wip_events e", false)
	add("outsourcing_order", "wip_return", "receive_outsource", "i.outsourcing_order_id", "e.id", "production_wip_events e JOIN production_wip_outsourcing_allocations a ON a.production_wip_batch_id=e.production_wip_batch_id JOIN outsourcing_order_items i ON i.id=a.outsourcing_order_item_id", false)
	add("finished_goods_receipt", "wip_batch", "packing", "b.finished_goods_receipt_id", "b.id", "production_wip_batches b", false)
	add("production_order", "production_exception", "exception", "d.production_order_id", "d.id", "production_exception_decisions d", false)
	add("sales_order", "advance", "advance", "p.source_id", "p.id", "finance_payments p", false)
	for _, k := range []string{"receivable", "invoice"} {
		add("shipment", k, k, "f.source_id", "f.id", "finance_facts f", false)
	}
	add("receivable", "allocation", "allocate_payment", "a.finance_fact_id", "a.id", "finance_allocations a", false)
	add("advance", "allocation", "allocate_payment", "a.payment_id", "a.id", "finance_allocations a", false)
	if len(parts) == 0 {
		return nil
	}
	rows, err := tx.QueryContext(ctx, strings.Join(parts, " UNION ALL ")+" ORDER BY 1,2,3,4,5,8")
	if err != nil {
		return err
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var e biz.BusinessLineageEdge
		var l, r string
		var x, y int
		if err := rows.Scan(&l, &x, &r, &y, &e.Relation, &e.Loop, &e.Quantity, &e.Unit); err != nil {
			return err
		}
		if e.Quantity != "" {
			qty, err := decimal.NewFromString(e.Quantity)
			if err != nil {
				return err
			}
			e.Quantity = qty.String()
		}
		e.From, e.To = nodeKey(l, x), nodeKey(r, y)
		g.Edges = append(g.Edges, e)
	}
	return rows.Err()
}

func applyMilestones(detail *biz.BusinessProgressDetail, q biz.BusinessProgressQuery) {
	row := detail.Row
	due, err := time.Parse(time.DateOnly, row.DueDate)
	for i := range detail.Lineage.Stages {
		s := &detail.Lineage.Stages[i]
		if err == nil {
			s.PlannedDate = due.AddDate(0, 0, -q.Schedule.Effective().LeadDays[s.Key]).Format(time.DateOnly)
		}
		if !s.Readable {
			continue
		}
		s.Actual = "unknown"
		switch s.Key {
		case "sales_order":
			if row.Status == "active" {
				s.Actual = "confirmed"
			}
		case "procurement":
			if row.PurchaseReady {
				s.Actual = "posted"
			}
		case "production", "quality_inbound":
			if row.ProductionReady && row.InProgressBatches == 0 && row.WaitingBatches == 0 && row.OutsourcedBatches == 0 && row.RejectedBatches == 0 {
				s.Actual = "posted"
			}
		case "shipment":
			if row.DeliveryKnown && row.ProductCount > 0 && row.DeliveredLineCount != nil && *row.DeliveredLineCount == row.ProductCount {
				s.Actual = "shipped"
			}
		case "finance":
			if s.Truncated || !q.Lineage.Receivable || !q.Lineage.Invoice || !q.Lineage.Payment {
				continue
			}
			settled, invoiced, allocated := false, false, false
			for _, d := range s.Documents {
				if d.Type == "receivable" && d.Status == "SETTLED" {
					settled = true
				}
				if d.Type == "allocation" && d.Status == biz.FinanceAllocationStatusPosted && d.Detail == "POSTED" {
					allocated = true
				}
				if d.Type == "invoice" && d.Status == "POSTED" {
					invoiced = true
				}
			}
			if settled && invoiced && allocated {
				s.Actual = "recorded"
			}
		}
	}
}

// Load only the identifiers already admitted by the stage query. Invoice rows
// and private notes stay inside the transaction; only a discrepancy flag leaves.
func lineageEvidence(ctx context.Context, tx *sql.Tx, s *biz.BusinessLineageStage, a biz.BusinessLineageAccess) error {
	docs := map[int]*biz.BusinessLineageDocument{}
	var ids []string
	var kind, query string
	switch s.Key {
	case "production":
		kind = "wip_batch"
		query = "SELECT production_wip_batch_id,to_status,created_at FROM production_wip_events WHERE production_wip_batch_id IN (%s) AND (from_status IS NULL OR from_status<>to_status) ORDER BY batch_version DESC,id DESC"
	case "procurement":
		if !a.InvoiceCheck {
			return nil
		}
		kind = "purchase_receipt"
		query = "SELECT c.receipt_id,c.snapshot FROM purchase_invoice_checks c WHERE c.receipt_id IN (%s) AND c.revision=(SELECT MAX(x.revision) FROM purchase_invoice_checks x WHERE x.receipt_id=c.receipt_id)"
	case "quality_inbound":
		kind = "production_inspection"
		query = "SELECT id FROM quality_inspections WHERE id IN (%s) AND gate_code='CUSTOMER_ACCEPTANCE'"
	default:
		return nil
	}
	for i := range s.Documents {
		d := &s.Documents[i]
		if d.Type != kind {
			continue
		}
		ids = append(ids, strconv.Itoa(d.ID))
		docs[d.ID] = d
	}
	if len(ids) == 0 {
		return nil
	}
	rows, err := tx.QueryContext(ctx, fmt.Sprintf(query, strings.Join(ids, ",")))
	if err != nil {
		return err
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var id int
		switch kind {
		case "production_inspection":
			if err := rows.Scan(&id); err != nil {
				return err
			}
			docs[id].CustomerInspection = true
		case "wip_batch":
			var state string
			var at time.Time
			if err := rows.Scan(&id, &state, &at); err != nil {
				return err
			}
			docs[id].Transitions = append(docs[id].Transitions, biz.BatchTransition{Status: state, At: at.Unix()})
		case "purchase_receipt":
			var raw []byte
			if err := rows.Scan(&id, &raw); err != nil {
				return err
			}
			var snapshot biz.PurchaseInvoiceComparison
			if err := json.Unmarshal(raw, &snapshot); err != nil {
				return err
			}
			diff := len(snapshot.Differences) > 0
			for _, line := range snapshot.Lines {
				if line != nil && len(line.Differences) > 0 {
					diff = true
				}
			}
			docs[id].InvoiceDifference = diff
		}
	}
	return rows.Err()
}
