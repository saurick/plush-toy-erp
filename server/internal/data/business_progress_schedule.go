package data

import (
	"fmt"
	"server/internal/biz"
)

// Each demand line must be covered. Never net unlike units or infer receipt from approval.
func deliveryEvidenceSQL(q biz.BusinessProgressQuery) string {
	purchase, production := "CAST(NULL AS integer)", "CAST(NULL AS integer)"
	if q.PurchaseEvidence {
		purchase = `(SELECT MIN(CASE WHEN l.purchased_quantity<=COALESCE((
 SELECT SUM(i.quantity
 - COALESCE((SELECT SUM(t.quantity) FROM purchase_return_items t JOIN purchase_returns r ON r.id=t.return_id WHERE t.purchase_receipt_item_id=i.id AND r.status='POSTED'),0)
 + COALESCE((SELECT SUM(CASE t.adjust_type WHEN 'QUANTITY_INCREASE' THEN t.quantity WHEN 'QUANTITY_DECREASE' THEN -t.quantity ELSE 0 END)
 FROM purchase_receipt_adjustment_items t JOIN purchase_receipt_adjustments r ON r.id=t.adjustment_id WHERE t.purchase_receipt_item_id=i.id AND r.status='POSTED'),0))
 FROM purchase_receipt_items i JOIN purchase_receipts r ON r.id=i.receipt_id
 WHERE i.purchase_order_item_id=l.id AND i.unit_id=l.unit_id AND r.status='POSTED'
 AND EXISTS(SELECT 1 FROM inventory_txns x WHERE x.source_type='PURCHASE_RECEIPT' AND x.source_id=r.id AND x.source_line_id=i.id AND x.txn_type='IN' AND x.direction=1)
 ),0) THEN 1 ELSE 0 END)
 FROM engineering_material_requests m JOIN purchase_orders p ON p.engineering_material_request_id=m.id
 JOIN purchase_order_items l ON l.purchase_order_id=p.id
 WHERE m.sales_order_id=s.id AND p.lifecycle_status<>'canceled' AND l.line_status<>'canceled')`
	}
	if q.ProductionEvidence {
		production = `(SELECT MIN(CASE WHEN COALESCE(done.quantity,0)>=w.planned_quantity THEN 1 ELSE 0 END)
 FROM work_lines w LEFT JOIN completed done ON done.source_line_id=w.id WHERE w.board_id=s.id)`
	}
	return purchase + " AS purchase_ready," + production + " AS production_ready"
}

// Use the same score before counting and slicing; no hidden task or warehouse signals.
func deliveryHealthSQL(q biz.BusinessProgressQuery, bind func(any) string) string {
	if q.View != "orders" {
		return "''"
	}
	s := q.Schedule.Effective()
	threshold := func(key string) string {
		day, _ := progressDateWindow(q.SnapshotAt.AddDate(0, 0, s.LeadDays[key]))
		return bind(day)
	}
	return fmt.Sprintf(`CASE WHEN active=0 THEN ''
 WHEN overdue=1 OR blocked=1 OR rejected_batches>0 THEN 'overdue_blocked'
 WHEN change_pending=1 OR review_due=1 OR delivery_known=0 THEN 'buffer_warning'
 WHEN due_date IS NULL THEN ''
 WHEN (status<>'active' AND due_date<=%s)
 OR (purchase_ready=0 AND due_date<=%s)
 OR ((production_ready=0 OR material_pending>0 OR outsourced_batches>0 OR in_progress_batches>0 OR planned_batches>0) AND due_date<=%s)
 OR ((waiting_batches>0 OR production_ready=0) AND due_date<=%s)
 OR due_date<=%s THEN 'buffer_warning' ELSE 'on_track' END`, threshold("sales_order"), threshold("procurement"), threshold("production"), threshold("quality_inbound"), threshold("shipment"))
}

func changeProjection(q biz.BusinessProgressQuery, dialect string) string {
	if q.View != "orders" {
		return "'' AS original_date,0,'' AS reason,'' AS change_status,0,'' AS requested,0,0"
	}
	return `CAST(` + progressDateSQL("baseline", dialect) + ` AS TEXT),change_pending,
 COALESCE(c.reason,''),COALESCE(c.latest_status,''),COALESCE(c.latest_line,0),CAST(` + progressDateSQL("c.new_delivery_date", dialect) + ` AS TEXT),
 COALESCE(purchase_ready,0),COALESCE(production_ready,0)`
}

func changeJoin(q biz.BusinessProgressQuery) string {
	if q.View != "orders" {
		return ""
	}
	return ` LEFT JOIN (SELECT ch.id AS change_key,ch.reason,ch.status AS latest_status,ch.new_delivery_date,l.line_no AS latest_line
 FROM sales_order_delivery_changes ch JOIN sales_order_items l ON l.id=ch.sales_order_item_id) c
 ON c.change_key=filtered.last_change_id `
}
