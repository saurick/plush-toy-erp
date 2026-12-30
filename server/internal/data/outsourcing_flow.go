package data

import (
	"context"
	"database/sql"
	"strconv"
	"strings"
	"time"

	"github.com/shopspring/decimal"
	"server/internal/biz"
)

type flowReader interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

func attachOutsourcingFlows(ctx context.Context, db flowReader, items []*biz.OutsourcingOrderItem, a biz.OutsourcingFlowAccess) error {
	if !a.Full || len(items) == 0 {
		return nil
	}
	ids := []string{}
	byID := map[int]*biz.OutsourcingOrderItem{}
	for _, i := range items {
		ids = append(ids, strconv.Itoa(i.ID))
		byID[i.ID] = i
	}
	flows, err := readOutsourcingFlows(ctx, db, "i.id IN ("+strings.Join(ids, ",")+")", a, time.Now())
	if err != nil {
		return err
	}
	for i := range flows {
		byID[flows[i].ItemID].Flow = &flows[i]
	}
	return nil
}

// Material issues are not returned product units. Stage contracts are returned
// as whole WIP batches, and several material lines may reference the same batch.
func readOutsourcingFlows(ctx context.Context, db flowReader, scope string, a biz.OutsourcingFlowAccess, now time.Time) ([]biz.OutsourcingFlow, error) {
	if !a.Full {
		return nil, nil
	}
	pass := "FALSE"
	if a.Quality {
		pass = `EXISTS (SELECT 1 FROM quality_inspections q WHERE q.source_type='OUTSOURCING_FACT' AND q.source_id=f.id AND q.inspection_type='OUTSOURCING_RETURN' AND q.superseded_at IS NULL AND q.status='PASSED' AND q.result='PASS' AND q.warehouse_id=f.warehouse_id)`
	}
	wip := "NULL,NULL,NULL,NULL,NULL,0,NULL,0"
	if a.WIP {
		wip = `b.batch_no,b.status,b.quantity,w.unit_name_snapshot,b.started_at,
 CASE WHEN EXISTS(SELECT 1 FROM production_wip_events e WHERE e.production_wip_batch_id=b.id AND e.action='OUTSOURCE_RETURN') THEN 1 ELSE 0 END,b.production_order_id`
		if a.Quality {
			wip += `,CASE WHEN EXISTS(SELECT 1 FROM quality_inspections qi WHERE qi.production_wip_batch_id=b.id AND qi.source_type='PRODUCTION_WIP' AND qi.status='PASSED' AND qi.result='PASS' AND qi.superseded_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM quality_inspections qi WHERE qi.production_wip_batch_id=b.id AND qi.source_type='PRODUCTION_WIP' AND qi.status IN ('PASSED','REJECTED') AND qi.result<>'PASS' AND qi.superseded_at IS NULL) THEN 1 ELSE 0 END`
		} else {
			wip += ",0"
		}
	}
	rows, err := db.QueryContext(ctx, `WITH selected AS (
 SELECT i.id,i.line_no,i.subject_type,i.outsourcing_quantity,i.line_status,o.lifecycle_status,u.name AS unit,o.outsourcing_order_no,
 i.outsourcing_order_id,i.unit_id,COALESCE(a.production_wip_batch_id,o.source_wip_batch_id) AS batch_id
 FROM outsourcing_order_items i JOIN outsourcing_orders o ON o.id=i.outsourcing_order_id JOIN units u ON u.id=i.unit_id
 LEFT JOIN production_wip_outsourcing_allocations a ON a.outsourcing_order_item_id=i.id
 LEFT JOIN production_wip_batches b ON b.id=COALESCE(a.production_wip_batch_id,o.source_wip_batch_id)
 WHERE i.line_status<>'canceled' AND o.lifecycle_status IN ('confirmed','closed') AND `+scope+`
 ), facts AS (
 SELECT f.source_line_id AS item_id,f.fact_type,f.posted_at,f.quantity-COALESCE((SELECT SUM(d.quantity) FROM outsourcing_return_dispositions d
 WHERE d.outsourcing_return_fact_id=f.id AND d.status='POSTED' AND d.disposition_type='RETURN_TO_VENDOR'),0) AS net,
 CASE WHEN `+pass+` THEN 1 ELSE 0 END AS passed
 FROM outsourcing_facts f JOIN selected s ON s.id=f.source_line_id AND s.outsourcing_order_id=f.source_id AND s.unit_id=f.unit_id
 WHERE f.status='POSTED' AND f.source_type='OUTSOURCING_ORDER'
 ), totals AS (
 SELECT item_id,SUM(CASE WHEN fact_type='MATERIAL_ISSUE' THEN net ELSE 0 END) issued,
 SUM(CASE WHEN fact_type='RETURN_RECEIPT' THEN net ELSE 0 END) received,
 SUM(CASE WHEN fact_type='RETURN_RECEIPT' AND passed=1 THEN net ELSE 0 END) good
 FROM facts GROUP BY item_id)
 SELECT s.id,s.line_no,s.subject_type,s.outsourcing_quantity,s.unit,s.outsourcing_order_no,s.batch_id,
 s.line_status,s.lifecycle_status,
 (SELECT MIN(x.posted_at) FROM outsourcing_facts x JOIN outsourcing_order_items m ON m.id=x.source_line_id AND m.outsourcing_order_id=s.outsourcing_order_id
 WHERE x.source_type='OUTSOURCING_ORDER' AND x.source_id=s.outsourcing_order_id AND x.status='POSTED' AND x.fact_type='MATERIAL_ISSUE'),
 COALESCE(t.issued,0),COALESCE(t.received,0),COALESCE(t.good,0),`+wip+`
 FROM selected s LEFT JOIN totals t ON t.item_id=s.id LEFT JOIN production_wip_batches b ON b.id=s.batch_id
 LEFT JOIN production_order_items w ON w.id=b.production_order_item_id ORDER BY s.outsourcing_order_id,s.line_no,s.id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	var out []biz.OutsourcingFlow
	for rows.Next() {
		var x biz.OutsourcingFlow
		var kind, lineStatus, orderStatus string
		var firstIssue any
		var batch, production sql.NullInt64
		var plan, issued, received, good decimal.Decimal
		var name, state, unit sql.NullString
		var quantity decimal.NullDecimal
		var started sql.NullTime
		var returned, passed bool
		if err := rows.Scan(&x.ItemID, &x.Line, &kind, &plan, &x.Unit, &x.Number, &batch, &lineStatus, &orderStatus, &firstIssue, &issued, &received, &good, &name, &state, &quantity, &unit, &started, &returned, &production, &passed); err != nil {
			return nil, err
		}
		if kind == "MATERIAL" {
			x.Issued = issued.String()
		}
		if !batch.Valid && kind == "PRODUCT" {
			x.Returned = received.String()
			if a.Quality {
				x.Good = good.String()
			}
			if plan.GreaterThanOrEqual(received) && orderStatus == "confirmed" && lineStatus == "open" {
				x.Remaining = plan.Sub(received).String()
				// No one-to-one issue/receipt allocation exists. Only the contract's
				// first posted dispatch can anchor the open contract clock.
				if plan.GreaterThan(received) && firstIssue != nil {
					at, err := auditEventTime(firstIssue)
					if err != nil {
						return nil, err
					}
					x.ProgressDwell = a.Schedule.Dwell(now, at)
				}
			}
		}
		if batch.Valid && !a.WIP && kind != "MATERIAL" {
			continue
		}
		if batch.Valid && a.WIP && quantity.Valid {
			x.ProductionID = int(production.Int64)
			x.Batch, x.BatchUnit = name.String, unit.String
			if state.String == "OUTSOURCED" {
				x.Transit = quantity.Decimal.String()
				x.ProgressDwell = a.Schedule.Dwell(now, started.Time)
			} else if returned {
				x.Transit = "0"
				x.Returned = quantity.Decimal.String()
				if a.Quality && passed && state.String == "ACCEPTED" {
					x.Good = quantity.Decimal.String()
				}
			}
		}
		out = append(out, x)
	}
	return out, rows.Err()
}

func attachBoardOutsourcing(ctx context.Context, tx *sql.Tx, q biz.BusinessProgressQuery, rows []*biz.BusinessProgressRow) error {
	if q.View != "production" || !q.Access.WIP || !q.FlowAccess.WIP || !q.FlowAccess.Full || len(rows) == 0 {
		return nil
	}
	ids := []string{}
	orders := map[int]*biz.BusinessProgressRow{}
	for _, row := range rows {
		ids = append(ids, strconv.Itoa(row.ID))
		orders[row.ID] = row
	}
	flows, err := readOutsourcingFlows(ctx, tx, "b.production_order_id IN ("+strings.Join(ids, ",")+")", q.FlowAccess, q.SnapshotAt)
	if err != nil {
		return err
	}
	for _, x := range flows {
		row := orders[x.ProductionID]
		row.Outsourcing = append(row.Outsourcing, x)
	}
	return nil
}
