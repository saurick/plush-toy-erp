package data

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/runtimeauditevent"

	"entgo.io/ent/dialect"
	entsql "entgo.io/ent/dialect/sql"
)

// The union contains only event references and the fields needed for filtering.
// Event IDs are local to their source. The origin and action disambiguate them
// for stable paging, even when several decisions have the same timestamp.
type auditQuery struct {
	dialect string
	args    []any
	filter  biz.RuntimeAuditEventListFilter
}

func (q *auditQuery) bind(value any) string {
	q.args = append(q.args, value)
	prefix := "?"
	if q.dialect == dialect.Postgres {
		prefix = "$"
	}
	return prefix + strconv.Itoa(len(q.args))
}

func (q *auditQuery) values(values []string) string {
	if len(values) == 0 {
		return "(NULL)"
	}
	params := make([]string, len(values))
	for i, v := range values {
		params[i] = q.bind(v)
	}
	return "(" + strings.Join(params, ",") + ")"
}

// All column names and JSON paths here are fixed repository expressions.
func (q *auditQuery) field(column, path string) string {
	if q.dialect == dialect.Postgres {
		return "(CAST(" + column + " AS jsonb) #>> '{" + strings.ReplaceAll(path, ".", ",") + "}')"
	}
	return "CAST(json_extract(" + column + ", '$." + path + "') AS TEXT)"
}

func (q *auditQuery) allowed(kind string) bool {
	return (q.filter.TargetType == "" || q.filter.TargetType == kind) && slices.Contains(q.filter.Access.Types, kind)
}

func (q *auditQuery) documentReferences() []string {
	access := q.filter.Access
	warehouseIDs := []string{}
	for _, id := range access.Warehouses.WarehouseIDs {
		if id > 0 {
			warehouseIDs = append(warehouseIDs, strconv.Itoa(id))
		}
	}
	allowed := "(NULL)"
	if len(warehouseIDs) > 0 && access.Warehouses.Mode == biz.DataScopeModeAssigned {
		allowed = "(" + strings.Join(warehouseIDs, ",") + ")"
	}
	refs := []string{}
	add := func(kind, table, number, condition string) {
		if !q.allowed(kind) {
			return
		}
		if condition == "" {
			condition = "TRUE"
		}
		if q.filter.DocumentID > 0 {
			condition += " AND d.id=" + q.bind(q.filter.DocumentID)
		}
		refs = append(refs, "SELECT '"+kind+"' AS kind,d.id AS doc_id,d."+number+" AS doc_no FROM "+table+" d WHERE "+condition)
	}
	add("sales_order", "sales_orders", "order_no", "")
	add("purchase_order", "purchase_orders", "purchase_order_no", "")
	add("outsourcing_order", "outsourcing_orders", "outsourcing_order_no", "")
	add("production_order", "production_orders", "order_no", "")
	reworkScope := "d.fact_type='REWORK'"
	if !access.Warehouses.IsAll() {
		reworkScope += " AND d.warehouse_id IN " + allowed
	}
	add("production_rework", "production_facts", "fact_no", reworkScope)
	add("finance_payment", "finance_payments", "payment_no", "")
	add("production_exception_decision", "production_exception_decisions", "decision_no", "")
	add("engineering_material_request", "engineering_material_requests", "order_no_snapshot", "")
	if q.allowed("quality_inspection") && len(access.QualitySources) > 0 {
		condition := "d.source_type IN " + q.values(access.QualitySources)
		if !access.Warehouses.IsAll() {
			condition += " AND ((d.source_type=" + q.bind(biz.QualityInspectionSourceProductionWIP) + " AND d.warehouse_id IS NULL) OR d.warehouse_id IN " + allowed + ")"
		}
		add("quality_inspection", "quality_inspections", "inspection_no", condition)
	}
	// An out-of-scope line hides the whole document, including its number and count.
	warehouseGuard := func(table, foreignKey, warehouse string) string {
		if access.Warehouses.IsAll() {
			return "TRUE"
		}
		if allowed == "(NULL)" {
			return "FALSE"
		}
		base := "SELECT 1 FROM " + table + " i WHERE i." + foreignKey + "=d.id"
		return "EXISTS (" + base + ") AND NOT EXISTS (" + base + " AND (" + warehouse + "))"
	}
	add("purchase_receipt", "purchase_receipts", "receipt_no", warehouseGuard("purchase_receipt_items", "receipt_id", "i.warehouse_id NOT IN "+allowed))
	add("inventory_operation", "inventory_operations", "operation_no", "d.operation_type='"+biz.InventoryOperationManualAdjustment+"' AND "+warehouseGuard("inventory_operation_items", "operation_id", "i.from_warehouse_id NOT IN "+allowed+" OR (i.to_warehouse_id IS NOT NULL AND i.to_warehouse_id NOT IN "+allowed+")"))
	add("shipment", "shipments", "shipment_no", warehouseGuard("shipment_items", "shipment_id", "i.warehouse_id NOT IN "+allowed))
	return refs
}

// Project only recorded outcomes from older documents. The current status is
// never used to infer the previous state, an operator, or an action time.
func (q *auditQuery) priorResults() []string {
	var parts []string
	add := func(kind, table, key, at, who, why, condition string) {
		if !q.allowed(kind) {
			return
		}
		if why == "" {
			why = "NULL"
		}
		if condition == "" {
			condition = "TRUE"
		}
		parts = append(parts, fmt.Sprintf("SELECT '%s' AS kind,d.id AS doc_id,'%s' AS action,d.%s AS happened,d.%s AS actor_id,%s AS reason FROM %s d WHERE d.%s IS NOT NULL AND %s", kind, key, at, who, why, table, at, condition))
	}
	for _, kind := range []string{"inventory_operation", "finance_payment"} {
		if kind == "inventory_operation" {
			add(kind, kind+"s", "submit", "submitted_at", "submitted_by", "", "")
		}
		add(kind, kind+"s", "approve", "approved_at", "approved_by", "", "")
		add(kind, kind+"s", "reject", "rejected_at", "rejected_by", "d.reject_reason", "")
		add(kind, kind+"s", "post", "posted_at", "posted_by", "", "")
		add(kind, kind+"s", "cancel", "cancelled_at", "cancelled_by", "d.cancel_reason", "")
	}
	add("production_rework", "production_facts", "handover", "handover_at", "handover_by", "d.note", "d.fact_type='REWORK'")
	add("production_rework", "production_facts", "post", "posted_at", "posted_by", "d.note", "d.fact_type='REWORK'")
	add("production_rework", "production_facts", "cancel", "cancelled_at", "cancelled_by", "d.cancel_reason", "d.fact_type='REWORK'")
	add("finance_payment", "finance_payments", "reverse", "reversed_at", "reversed_by", "d.reverse_reason", "")
	if q.allowed("shipment") {
		parts = append(parts, "SELECT 'shipment' AS kind,id AS doc_id,'ship' AS action,shipped_at AS happened,CAST(NULL AS bigint) AS actor_id,CAST(NULL AS text) AS reason FROM shipments WHERE shipped_at IS NOT NULL")
	}
	add("shipment", "shipments", "finance_release", "finance_released_at", "finance_released_by", "", "")
	for _, kind := range []string{"sales_order", "purchase_order"} {
		add(kind, kind+"s", "reject", "settled_at", "settled_by", "d.settlement_reason", "d.settlement_action='"+biz.SourceOrderSettlementActionWorkflowReject+"'")
	}
	const material = "engineering_material_request"
	add(material, material+"s", "submit", "submitted_at", "submitted_by", "", "")
	add(material, material+"s", "boss_approve", "boss_reviewed_at", "boss_reviewed_by", "d.boss_review_note", "")
	add(material, material+"s", "finance_approve", "finance_reviewed_at", "finance_reviewed_by", "d.finance_review_note", "")
	add(material, material+"s", "boss_reject", "rejected_at", "rejected_by", "d.review_note", "d.boss_reviewed_at IS NULL")
	add(material, material+"s", "finance_reject_request", "rejected_at", "rejected_by", "d.review_note", "d.boss_reviewed_at IS NOT NULL")
	const exception = "production_exception_decision"
	add(exception, exception+"s", "submit", "requested_at", "requested_by", "d.reason", "")
	for key, status := range map[string]string{"approve": biz.ProductionExceptionApproved, "reject": biz.ProductionExceptionRejected, "cancel": biz.ProductionExceptionCancelled} {
		add(exception, exception+"s", key, "decided_at", "decided_by", "d.decision_reason", "d.status='"+status+"'")
	}
	add(exception, exception+"s", "execute", "executed_at", "executed_by", "d.execution_reason", "")
	add(exception, exception+"s", "reverse", "reversed_at", "reversed_by", "d.reverse_reason", "")
	if q.allowed("purchase_receipt") {
		parts = append(parts, "SELECT 'purchase_receipt' AS kind,id AS doc_id,'post' AS action,posted_at AS happened,CAST(NULL AS bigint) AS actor_id,CAST(NULL AS text) AS reason FROM purchase_receipts WHERE posted_at IS NOT NULL")
	}
	if q.allowed("quality_inspection") {
		parts = append(parts, "SELECT 'quality_inspection' AS kind,id AS doc_id,CASE WHEN result='"+biz.QualityInspectionResultConcession+"' THEN 'concession' WHEN status='"+biz.QualityInspectionStatusPassed+"' THEN 'pass' ELSE 'fail' END AS action, inspected_at AS happened, inspector_id AS actor_id,decision_note AS reason FROM quality_inspections WHERE inspected_at IS NOT NULL AND status IN ('PASSED','REJECTED')")
	}
	for _, cmd := range []struct{ kind, action, key string }{
		{"sales_order", "submit", biz.ProcessDomainCommandSalesOrderSubmit}, {"sales_order", "activate", biz.ProcessDomainCommandSalesOrderActivate},
		{"purchase_order", "submit", biz.ProcessDomainCommandPurchaseOrderSubmit}, {"purchase_order", "approve", biz.ProcessDomainCommandPurchaseOrderApprove},
		{"shipment", "finance_reject", biz.ProcessDomainCommandShipmentFinanceReject},
	} {
		if !q.allowed(cmd.kind) {
			continue
		}
		parts = append(parts, "SELECT '"+cmd.kind+"' AS kind,domain_command_effect_ref_id AS doc_id,'"+cmd.action+"' AS action,domain_command_result_recorded_at AS happened,domain_command_result_recorded_by AS actor_id,CAST(NULL AS TEXT) AS reason FROM process_node_instances WHERE domain_command_effect_ref_type='"+cmd.kind+"' AND domain_command_result_state='succeeded' AND domain_command_effect_state IN ('applied','compensated') AND domain_command_result_recorded_at IS NOT NULL AND "+q.field("policy_snapshot", "command_key")+"="+q.bind(cmd.key))
	}
	return parts
}

func (q *auditQuery) documentEvents() string {
	events := []string{"SELECT * FROM recorded"}
	if q.allowed("sales_order") || q.allowed("purchase_order") || q.allowed("outsourcing_order") {
		terms := ""
		if !q.filter.Access.Prices {
			terms = " AND action_key <> '" + biz.PurchaseOrderActionCompleteTerms + "'"
		}
		events = append(events, "SELECT 'order',id,source_type,source_id,CASE WHEN action_key='close' AND close_mode='short' THEN 'short_close' ELSE action_key END,created_at,actor_id,from_status,to_status,reason FROM source_order_lifecycle_events WHERE TRUE"+terms)
	}
	if q.allowed("production_order") {
		// A later order operation may still display the last decision. Only
		// the exact submission or decision version owns that audit action.
		version := q.field("mutation_result", "aggregate.order.plan_review.review_version")
		decision := q.field("mutation_result", "aggregate.order.plan_review.decision")
		action := "CASE WHEN command_key='ADJUST_PLAN' AND " + version + "=CAST(order_version AS TEXT) THEN 'replan_submit' WHEN command_key='ADJUST_PLAN' AND " + version + "=CAST(order_version-1 AS TEXT) AND " + decision + " IN ('approve','reject','withdraw') THEN 'replan_'||" + decision + " ELSE LOWER(command_key) END"
		events = append(events, "SELECT 'production',id,'production_order',production_order_id,"+action+",created_at,actor_id,from_status,to_status,reason FROM production_order_events WHERE command_key IN ('RELEASE','ADJUST_PLAN','CLOSE','CANCEL')")
	}
	if q.allowed("sales_order") && q.filter.Access.SalesLines {
		join := " FROM sales_order_delivery_changes c JOIN sales_order_items l ON c.sales_order_item_id=l.id"
		events = append(events, "SELECT 'delivery',c.id,'sales_order',l.sales_order_id,'request_date',c.requested_at,c.requested_by,NULL,NULL,c.reason"+join,
			"SELECT 'delivery',c.id,'sales_order',l.sales_order_id,CASE WHEN c.status='confirmed' THEN 'confirm_date' ELSE 'end_date' END,c.reviewed_at,c.reviewed_by,NULL,NULL,c.reason"+join+" WHERE c.reviewed_at IS NOT NULL")
	}
	if prior := q.priorResults(); len(prior) > 0 {
		events = append(events, "SELECT DISTINCT 'result',p.doc_id,p.kind,p.doc_id,p.action,p.happened,p.actor_id,NULL,NULL,p.reason FROM ("+strings.Join(prior, " UNION ALL ")+") p WHERE NOT EXISTS (SELECT 1 FROM recorded e WHERE e.kind=p.kind AND e.doc_id=p.doc_id AND e.action=p.action)")
	}
	return strings.Join(events, " UNION ALL ")
}

func (q *auditQuery) compose() (string, []any) {
	f := q.filter
	var control string
	if f.Source == "" {
		builder := entsql.Dialect(q.dialect)
		t := builder.Table(runtimeauditevent.Table)
		selector := builder.Select("id", "event_type", "event_key", "created_at", "payload", "source").From(t)
		for _, pred := range controlAuditPredicates(f) {
			pred(selector)
		}
		control, q.args = selector.Query()
		if q.dialect != dialect.Postgres {
			placeholders := strings.Split(control, "?")
			var numbered strings.Builder
			for i, part := range placeholders {
				if i > 0 {
					fmt.Fprintf(&numbered, "?%d", i)
				}
				numbered.WriteString(part)
			}
			control = numbered.String()
		}
		control = " UNION ALL SELECT 'control',c.id,c.event_type,0,c.event_key,c.created_at,NULL,NULL,NULL,NULL,'',c.payload,c.source FROM (" + control + ") c"
	}
	refs := q.documentReferences()
	if len(refs) == 0 {
		return "", nil
	}
	where := []string{"TRUE"}
	if f.EventKey != "" {
		where = append(where, "e.action="+q.bind(f.EventKey))
	}
	if f.EventType != "" {
		where = append(where, "e.kind="+q.bind(f.EventType))
	}
	if f.TargetKey != "" {
		where = append(where, "LOWER(d.doc_no)="+q.bind(strings.ToLower(f.TargetKey)))
	}
	if !f.CreatedFrom.IsZero() {
		where = append(where, auditTimestamp(q.dialect, "e.happened")+">="+auditTimestamp(q.dialect, q.bind(f.CreatedFrom)))
	}
	if !f.CreatedTo.IsZero() {
		where = append(where, auditTimestamp(q.dialect, "e.happened")+"<="+auditTimestamp(q.dialect, q.bind(f.CreatedTo)))
	}
	if f.RiskLevel != "" {
		where = append(where, "e.action IN "+q.values(biz.AuditRiskKeys(f.RiskLevel)))
	}
	actorName := q.field("x.payload", "actor.display_name")
	actorUser := q.field("x.payload", "actor.username")
	if f.ActorKey != "" {
		value := q.bind(strings.ToLower(f.ActorKey))
		where = append(where, "("+value+" IN (LOWER(a.username),LOWER(a.display_name),LOWER("+actorName+"),LOWER("+actorUser+"),CAST(e.actor_id AS TEXT)))")
	}
	requestID := q.field("x.payload", "request_id")
	traceID := q.field("x.payload", "trace_id")
	if f.RequestID != "" {
		where = append(where, "LOWER("+requestID+")="+q.bind(strings.ToLower(f.RequestID)))
	}
	if f.TraceID != "" {
		where = append(where, "LOWER("+traceID+")="+q.bind(strings.ToLower(f.TraceID)))
	}
	if f.Keyword != "" {
		pattern := "%" + strings.NewReplacer("\\", "\\\\", "%", "\\%", "_", "\\_").Replace(strings.ToLower(f.Keyword)) + "%"
		value := q.bind(pattern)
		parts := []string{}
		for _, col := range []string{"d.doc_no", "a.username", "a.display_name", actorName, actorUser, "e.reason", "e.action"} {
			parts = append(parts, "LOWER("+col+") LIKE "+value+" ESCAPE '\\'")
		}
		where = append(where, "("+strings.Join(parts, " OR ")+")")
	}
	rec := "SELECT CAST('transition' AS TEXT),id,event_type,CAST(" + q.field("payload", "target.id") + " AS bigint),event_key,created_at,CAST(" + q.field("payload", "actor.id") + " AS bigint)," + q.field("payload", "from_status") + "," + q.field("payload", "to_status") + "," + q.field("payload", "reason") + " FROM runtime_audit_events WHERE source='business'"
	const cols = "origin,record_id,kind,doc_id,action,happened,actor_id,prior,subsequent,reason"
	order := "happened DESC,record_id DESC,origin,kind,action,doc_id"
	if q.dialect != dialect.Postgres {
		order = "julianday(happened) DESC,record_id DESC,origin,kind,action,doc_id"
	}
	query := "WITH docs AS (" + strings.Join(refs, " UNION ALL ") + "), recorded(" + cols + ") AS (" + rec + "), evidence(" + cols + ") AS (" + q.documentEvents() + "), matched AS (" +
		"SELECT e.*,d.doc_no,x.payload AS payload,'business' AS source FROM evidence e JOIN docs d ON e.kind=d.kind AND e.doc_id=d.doc_id LEFT JOIN admin_users a ON e.actor_id=a.id LEFT JOIN runtime_audit_events x ON e.origin='transition' AND e.record_id=x.id WHERE " + strings.Join(where, " AND ") + control +
		"), page AS (SELECT * FROM matched ORDER BY " + order + " LIMIT " + q.bind(f.Limit) + " OFFSET " + q.bind(f.Offset) + ") SELECT totals.n,page.* FROM (SELECT COUNT(*) AS n FROM matched) totals LEFT JOIN page ON TRUE ORDER BY " + order
	return query, q.args
}

func (r *adminManageRepo) listAuditWithDocuments(ctx context.Context, client *ent.Client, f biz.RuntimeAuditEventListFilter) (out biz.RuntimeAuditEventListResult, err error) {
	out = biz.RuntimeAuditEventListResult{Limit: f.Limit, Offset: f.Offset, Events: []biz.RuntimeAuditEvent{}}
	q := auditQuery{dialect: r.data.sqlDialect, filter: f}
	query, args := q.compose()
	if query == "" {
		return out, nil
	}
	rows, err := client.QueryContext(ctx, query, args...)
	if err != nil {
		return out, fmt.Errorf("list audit evidence: %w", err)
	}
	defer func() {
		if closeErr := rows.Close(); closeErr != nil && err == nil {
			err = fmt.Errorf("close audit evidence rows: %w", closeErr)
		}
	}()
	for rows.Next() {
		var origin, kind, action, before, after, reason, no, raw, source sql.NullString
		var id, documentID, actorID sql.NullInt64
		var at any
		if err := rows.Scan(&out.Total, &origin, &id, &kind, &documentID, &action, &at, &actorID, &before, &after, &reason, &no, &raw, &source); err != nil {
			return out, err
		}
		if !id.Valid {
			continue
		}
		when, err := auditEventTime(at)
		if err != nil {
			return out, err
		}
		if origin.String == "control" {
			out.Events = append(out.Events, controlAuditEvent(int(id.Int64), kind.String, action.String, source.String, raw.String, when))
			continue
		}
		if !biz.DocumentAuditActionAllowed(kind.String, action.String) {
			return out, fmt.Errorf("unknown document audit action %s/%s", kind.String, action.String)
		}
		actor := map[string]any{}
		var stored struct {
			Actor     map[string]any `json:"actor"`
			Lines     []int          `json:"line_ids"`
			RequestID string         `json:"request_id"`
			TraceID   string         `json:"trace_id"`
		}
		if origin.String == "transition" {
			if err := json.Unmarshal([]byte(raw.String), &stored); err != nil {
				return out, err
			}
			if stored.Actor != nil {
				actor = stored.Actor
			}
		}
		if actorID.Int64 > 0 {
			actor["id"] = actorID.Int64
		}
		label := biz.DocumentAuditLabel(kind.String)
		payload := map[string]any{
			"actor": actor, "target": map[string]any{"type": kind.String, "id": documentID.Int64, "key": no.String, "name": label + " · " + no.String},
			"line_ids": stored.Lines, "origin": origin.String, "document_label": label, "from_status": before.String, "to_status": after.String, "reason": reason.String,
		}
		out.Events = append(out.Events, biz.RuntimeAuditEvent{ID: int(id.Int64), Source: biz.BusinessAuditSource, EventType: kind.String, EventKey: action.String, CreatedAt: when, Payload: payload, RequestID: stored.RequestID, TraceID: stored.TraceID})
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	if err := loadAuditReferences(ctx, client, out.Events, f.Access); err != nil {
		return out, err
	}
	return out, nil
}

// SQLite returns timestamps from compound selects as text. PostgreSQL returns time.Time.
func auditEventTime(value any) (time.Time, error) {
	if t, ok := value.(time.Time); ok {
		return t, nil
	}
	if v, ok := value.(string); ok {
		for _, layout := range []string{time.RFC3339Nano, "2006-01-02 15:04:05.999999999Z07:00", "2006-01-02 15:04:05.999999999"} {
			if t, err := time.Parse(layout, v); err == nil {
				return t, nil
			}
		}
	}
	return time.Time{}, fmt.Errorf("invalid audit timestamp type %T", value)
}
