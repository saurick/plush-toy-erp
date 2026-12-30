package data

import (
	"fmt"
	"strings"
	"time"

	"entgo.io/ent/dialect"
	"server/internal/biz"
	"server/internal/data/model/ent/workflowtask"
)

func progressTaskSQL(q biz.BusinessProgressQuery) (string, []any) {
	var scope *biz.WorkflowTaskVisibilityScope
	if q.Access.Tasks {
		scope = q.TaskVisibility
	}
	return workflowTaskVisibilitySQL(scope, workflowtask.FieldID, workflowtask.FieldTaskNo, workflowtask.FieldTaskName, workflowtask.FieldSourceType, workflowtask.FieldSourceID, workflowtask.FieldTaskStatusKey, workflowtask.FieldTaskGroup, workflowtask.FieldOwnerRoleKey, workflowtask.FieldAssigneeID, workflowtask.FieldDueAt, workflowtask.FieldBlockedReason)
}

// Production lines, rather than order headers, are the join key. One production
// order may contain products for different sales orders.
func progressCTE(q biz.BusinessProgressQuery) (string, []any) {
	visibleSQL, args := progressTaskSQL(q)
	taskScope := "x.view_key='" + q.View + "'"
	if q.ID > 0 {
		args = append(args, q.ID)
		taskScope += fmt.Sprintf(" AND x.board_id=$%d", len(args))
	}
	boardID, workJoin := "pi.production_order_id", ""
	if q.View == "orders" {
		boardID = "si.sales_order_id"
		workJoin = "JOIN sales_order_items si ON si.id=pi.sales_order_item_id AND si.line_status<>'canceled'"
	}
	productionAllowed := "TRUE"
	if !q.Access.Production {
		productionAllowed = "FALSE"
	}
	wipAllowed := "TRUE"
	if !q.Access.WIP {
		wipAllowed = "FALSE"
	}
	// Keep source-type filters and joins on the task table instead of repeatedly
	// scanning a materialized visibility result for each source document.
	return fmt.Sprintf(`WITH
visible_tasks AS NOT MATERIALIZED (%s),
work_lines AS (
 SELECT pi.*, po.status AS production_status, %s AS board_id
 FROM production_order_items pi JOIN production_orders po ON po.id=pi.production_order_id
 %s WHERE po.status<>'CANCELLED' AND %s
),
issued AS (
 SELECT source_line_id, SUM(quantity) AS quantity FROM (
  SELECT source_line_id, quantity FROM production_facts
  WHERE source_type='PRODUCTION_ORDER' AND fact_type='MATERIAL_ISSUE' AND status='POSTED'
  UNION ALL
  SELECT a.production_order_material_requirement_id, f.quantity
  FROM outsourcing_facts f
  JOIN production_wip_outsourcing_allocations a ON a.outsourcing_order_item_id=f.source_line_id AND a.subject_type='MATERIAL'
  JOIN production_wip_batches b ON b.id=a.production_wip_batch_id AND b.flow_type='NORMAL'
  JOIN outsourcing_order_items oi ON oi.id=f.source_line_id AND oi.outsourcing_order_id=f.source_id
  WHERE f.source_type='OUTSOURCING_ORDER' AND f.fact_type='MATERIAL_ISSUE' AND f.status='POSTED'
 ) issues GROUP BY source_line_id
),
completion_rework AS (
 SELECT source_id,SUM(quantity) AS quantity FROM production_facts
 WHERE source_type='PRODUCTION_FACT' AND fact_type='REWORK' AND status='POSTED' GROUP BY source_id
),
completed AS (
 SELECT f.source_line_id,SUM(f.quantity-COALESCE(r.quantity,0)) AS quantity
 FROM production_facts f LEFT JOIN completion_rework r ON r.source_id=f.id
 WHERE f.source_type='PRODUCTION_ORDER' AND f.fact_type='FINISHED_GOODS_RECEIPT' AND f.status='POSTED' AND %s
 GROUP BY f.source_line_id
),
material_lines AS (
 SELECT w.board_id,m.id,m.production_order_id,m.unit_name_snapshot,
 COALESCE(m.replacement_material_code,m.material_code_snapshot) AS material_code,
 COALESCE(m.replacement_material_name,m.material_name_snapshot) AS material_name,
 m.replacement_material_id IS NOT NULL AS material_replaced,
 m.planned_quantity AS original_quantity,COALESCE(m.revised_quantity,m.planned_quantity) AS planned_quantity,
 COALESCE(i.quantity,0) AS issued_quantity
 FROM production_order_material_requirements m JOIN work_lines w ON w.id=m.production_order_item_id
 LEFT JOIN issued i ON i.source_line_id=m.id
),
material_progress AS (
 SELECT m.*,CASE WHEN issued_quantity<planned_quantity THEN 1 ELSE 0 END AS pending
 FROM material_lines m
),
materials AS (
 SELECT board_id,COUNT(*) AS material_total,SUM(pending) AS material_pending
 FROM material_progress GROUP BY board_id
),
production AS (
 SELECT board_id, COUNT(DISTINCT production_order_id) AS production_orders,
 COUNT(DISTINCT CASE WHEN production_status='CLOSED' THEN production_order_id END) AS production_closed
 FROM work_lines GROUP BY board_id
),
batches AS (
 SELECT w.board_id,
 MIN(CASE WHEN b.status IN ('IN_PROGRESS','OUTSOURCED','WAITING_QUALITY') THEN o.process_name_snapshot END) AS current_operation,
 COUNT(DISTINCT CASE WHEN b.status IN ('IN_PROGRESS','OUTSOURCED','WAITING_QUALITY') THEN o.id END) AS operation_count,
 SUM(CASE WHEN b.status='IN_PROGRESS' THEN 1 ELSE 0 END) AS in_progress_batches,
 SUM(CASE WHEN b.status='OUTSOURCED' THEN 1 ELSE 0 END) AS outsourced_batches,
 SUM(CASE WHEN b.status='WAITING_QUALITY' THEN 1 ELSE 0 END) AS waiting_batches,
 SUM(CASE WHEN b.status='REJECTED' THEN 1 ELSE 0 END) AS rejected_batches,
 SUM(CASE WHEN b.status='PLANNED' THEN 1 ELSE 0 END) AS planned_batches
 FROM production_wip_batches b JOIN work_lines w ON w.id=b.production_order_item_id
 JOIN production_order_operations o ON o.id=b.production_order_operation_id
 WHERE b.status NOT IN ('SPLIT','CANCELLED') AND %s GROUP BY w.board_id
),
shipped AS (
 SELECT si.sales_order_item_id, SUM(si.quantity) AS quantity
 FROM shipment_items si JOIN shipments s ON s.id=si.shipment_id
 WHERE s.status='SHIPPED' GROUP BY si.sales_order_item_id
),
shipment_mismatch AS (
 SELECT s.sales_order_id AS order_id FROM shipment_items i JOIN shipments s ON s.id=i.shipment_id
 LEFT JOIN sales_order_items l ON l.id=i.sales_order_item_id
 WHERE s.status='SHIPPED' AND (l.id IS NULL OR s.sales_order_id IS NULL OR l.sales_order_id<>s.sales_order_id)
 UNION
 SELECT l.sales_order_id FROM shipment_items i JOIN shipments s ON s.id=i.shipment_id
 JOIN sales_order_items l ON l.id=i.sales_order_item_id
 WHERE s.status='SHIPPED' AND (s.sales_order_id IS NULL OR l.sales_order_id<>s.sales_order_id)
),
sales_delivery_base AS (
 SELECT l.*, last_change.id AS change_id,last_change.reason AS change_reason,last_change.status AS change_status,last_change.new_delivery_date AS requested_due,
 COALESCE(l.planned_delivery_date,s.planned_delivery_date) AS original_due_at,
 CASE WHEN s.lifecycle_status='active' AND l.line_status='open' AND COALESCE(d.quantity,0)<l.ordered_quantity
 THEN a.new_delivery_date END AS revised_due_at,
 a.reviewed_at AS change_reviewed_at,a.reviewed_remaining_quantity AS approved_remaining,
 EXISTS(SELECT 1 FROM sales_order_delivery_changes c WHERE c.sales_order_item_id=l.id AND c.status='pending') AS delivery_change_pending,
 COALESCE(d.quantity,0) AS shipped_quantity,
 COALESCE(NULLIF(l.product_name_snapshot,''),NULLIF(l.requested_product_name,''),p.name,'未填写产品') AS product_label,
 u.name AS unit_name FROM sales_order_items l JOIN sales_orders s ON s.id=l.sales_order_id
 LEFT JOIN products p ON p.id=l.product_id JOIN units u ON u.id=l.unit_id
 LEFT JOIN shipped d ON d.sales_order_item_id=l.id
 LEFT JOIN sales_order_delivery_changes last_change ON last_change.id=(
 SELECT c.id FROM sales_order_delivery_changes c WHERE c.sales_order_item_id=l.id ORDER BY c.id DESC LIMIT 1)
 LEFT JOIN sales_order_delivery_changes a ON a.id=(
 SELECT c.id FROM sales_order_delivery_changes c WHERE c.sales_order_item_id=l.id AND c.status='confirmed' ORDER BY c.id DESC LIMIT 1)
),
sales_delivery_checked AS (
 SELECT l.*, CASE WHEN revised_due_at IS NOT NULL AND (
 ordered_quantity-shipped_quantity>approved_remaining OR
 EXISTS(SELECT 1 FROM shipment_mismatch m WHERE m.order_id=l.sales_order_id) OR
 EXISTS(SELECT 1 FROM shipment_items i JOIN shipments s ON s.id=i.shipment_id
 WHERE i.sales_order_item_id=l.id AND s.sales_order_id=l.sales_order_id AND s.status='CANCELLED'
 AND s.shipped_at<=l.change_reviewed_at AND s.updated_at>=l.change_reviewed_at))
 THEN 1 ELSE 0 END AS delivery_date_requires_review FROM sales_delivery_base l
),
sales_delivery_lines AS (
 SELECT *,CASE WHEN delivery_date_requires_review=0 THEN COALESCE(revised_due_at,original_due_at) END AS due_at,
 CASE WHEN ordered_quantity>shipped_quantity THEN ordered_quantity-shipped_quantity ELSE 0 END AS remaining_quantity FROM sales_delivery_checked
),
sales_lines AS (
 SELECT * FROM sales_delivery_lines WHERE line_status<>'canceled'
),
ranked_sales_lines AS (
 SELECT *,ROW_NUMBER() OVER (PARTITION BY sales_order_id ORDER BY
 CASE WHEN line_status='open' AND shipped_quantity<ordered_quantity THEN 0 ELSE 1 END,
 CASE WHEN line_status='open' AND shipped_quantity<ordered_quantity THEN due_at ELSE original_due_at END NULLS LAST,id) AS due_rank,
 ROW_NUMBER() OVER (PARTITION BY sales_order_id ORDER BY product_label,id) AS product_rank
 FROM sales_lines
),
sales_summary AS (
 SELECT l.sales_order_id, COUNT(*) AS product_count, MIN(l.product_label) AS product,
 COUNT(DISTINCT l.product_id) AS linked_product_count,
 COALESCE(MAX(CASE WHEN product_rank=1 THEN product_id END),0) AS product_id,
 MIN(CASE WHEN line_status='open' AND shipped_quantity<ordered_quantity THEN due_at END) AS open_due,
 MAX(delivery_date_requires_review) AS delivery_date_requires_review,
 MAX(change_id) AS last_change_id,MAX(CASE WHEN delivery_change_pending THEN 1 ELSE 0 END) AS change_pending,
 MAX(CASE WHEN due_rank=1 THEN original_due_at END) AS baseline,
 MIN(original_due_at) AS any_due, COUNT(DISTINCT unit_id) AS unit_count, MIN(unit_name) AS unit_name,
 SUM(CASE WHEN ordered_quantity>0 AND shipped_quantity>=ordered_quantity THEN 1 ELSE 0 END) AS delivered_lines,
 SUM(remaining_quantity) AS remaining_quantity, SUM(ordered_quantity) AS ordered_quantity, SUM(shipped_quantity) AS shipped_quantity,
 SUM(CASE WHEN line_status='open' AND shipped_quantity<ordered_quantity THEN 1 ELSE 0 END) AS unfulfilled,
 SUM(CASE WHEN bom_id IS NOT NULL AND bom_fingerprint IS NOT NULL THEN 1 ELSE 0 END) AS engineering_ready
 FROM ranked_sales_lines l GROUP BY l.sales_order_id
),
%s,
task_rows AS (
 SELECT t.*, x.view_key,x.board_id,COALESCE(NULLIF(a.display_name,''),a.username,'') AS assignee_name,
 ROW_NUMBER() OVER (PARTITION BY x.view_key,x.board_id ORDER BY
 CASE WHEN t.task_status_key='blocked' THEN 0 WHEN t.task_status_key='ready' THEN 1 ELSE 2 END,
 CASE WHEN t.due_at IS NULL THEN 1 ELSE 0 END,t.due_at,t.id) AS attention_rank
 FROM task_sources x JOIN visible_tasks t ON t.id=x.task_id LEFT JOIN admin_users a ON a.id=t.assignee_id
 WHERE %s
),
task_summary AS MATERIALIZED (
 SELECT view_key,board_id,
 SUM(CASE WHEN task_status_key IN ('ready','blocked') THEN 1 ELSE 0 END) AS open_tasks,
 SUM(CASE WHEN task_status_key='blocked' THEN 1 ELSE 0 END) AS blocked_tasks,
 SUM(CASE WHEN task_status_key IN ('ready','blocked') AND assignee_id IS NULL THEN 1 ELSE 0 END) AS unassigned_tasks,
 MAX(CASE WHEN attention_rank=1 AND task_status_key IN ('ready','blocked') THEN id ELSE 0 END) AS attention_task_id,
 MAX(CASE WHEN attention_rank=1 AND task_status_key IN ('ready','blocked') THEN task_name ELSE '' END) AS attention_task,
 MAX(CASE WHEN attention_rank=1 AND task_status_key='blocked' THEN COALESCE(blocked_reason,'') ELSE '' END) AS attention_reason,
 MAX(CASE WHEN attention_rank=1 AND task_status_key IN ('ready','blocked') THEN assignee_name ELSE '' END) AS attention_owner,
 MAX(CASE WHEN attention_rank=1 AND task_status_key IN ('ready','blocked') THEN owner_role_key ELSE '' END) AS attention_role
 FROM task_rows GROUP BY view_key,board_id
)`, visibleSQL, boardID, workJoin, productionAllowed, wipAllowed, wipAllowed, workflowTaskSourceLinksCTE, taskScope), args
}

// Scope filters use the source column so PostgreSQL can use its statistics.
// The displayed active flag is derived from this same status predicate.
func progressActiveSQL(view string) string {
	if view == "orders" {
		statuses := []string{biz.SalesOrderStatusDraft, biz.SalesOrderStatusSubmitted, biz.SalesOrderStatusActive}
		return "s.lifecycle_status IN ('" + strings.Join(statuses, "','") + "') AND " +
			"(COALESCE(a.unfulfilled,0)>0 OR a.product_count IS NULL OR EXISTS(SELECT 1 FROM shipment_mismatch x WHERE x.order_id=s.id))"
	}
	statuses := []string{biz.ProductionOrderStatusDraft, biz.ProductionOrderStatusReleased}
	return "p.status IN ('" + strings.Join(statuses, "','") + "')"
}

func progressBaseScopeSQL(q biz.BusinessProgressQuery) string {
	switch q.Scope {
	case "active":
		return " WHERE " + progressActiveSQL(q.View)
	case "ended":
		return " WHERE NOT (" + progressActiveSQL(q.View) + ")"
	default:
		return ""
	}
}

func progressBase(q biz.BusinessProgressQuery) string {
	if q.View == "orders" {
		return `SELECT s.id,s.order_no,s.lifecycle_status AS status,s.customer_id,
 a.last_change_id,COALESCE(a.change_pending,0) AS change_pending,COALESCE(a.delivery_date_requires_review,0) AS review_due,
 COALESCE(a.baseline,s.planned_delivery_date) AS baseline,` + deliveryEvidenceSQL(q) + `,
 COALESCE(NULLIF(s.customer_snapshot->>'name',''),c.name,'') AS customer,
 COALESCE(a.product,'未填写产品') AS product,COALESCE(a.product_count,0) AS product_count,
 COALESCE(a.linked_product_count,0) AS linked_product_count,
 COALESCE(a.product_id,0) AS product_id,a.delivered_lines,
 COALESCE(s.sales_owner,'') AS sales_owner,
 CASE WHEN COALESCE(a.delivery_date_requires_review,0)=1 THEN a.open_due
 ELSE COALESCE(a.open_due,a.any_due,s.planned_delivery_date) END AS due_at,s.updated_at,
 CASE WHEN ` + progressActiveSQL(q.View) + ` THEN 1 ELSE 0 END AS active,0 AS unlinked,
 CASE WHEN a.unit_count=1 THEN a.unit_name ELSE '' END AS unit_name,
 CASE WHEN a.unit_count=1 THEN a.ordered_quantity END AS ordered_quantity,
 CASE WHEN a.unit_count=1 AND NOT EXISTS(SELECT 1 FROM shipment_mismatch x WHERE x.order_id=s.id) THEN a.remaining_quantity END AS remaining_quantity,
 CASE WHEN a.unit_count=1 AND NOT EXISTS(SELECT 1 FROM shipment_mismatch x WHERE x.order_id=s.id) THEN a.shipped_quantity END AS shipped_quantity,
 CASE WHEN a.product_count>0 AND NOT EXISTS(SELECT 1 FROM shipment_mismatch x WHERE x.order_id=s.id) THEN 1 ELSE 0 END AS delivery_known,
 NULL AS completed_quantity,COALESCE(a.product_count,0) AS engineering_total,COALESCE(a.engineering_ready,0) AS engineering_ready
 FROM sales_orders s JOIN customers c ON c.id=s.customer_id LEFT JOIN sales_summary a ON a.sales_order_id=s.id` + progressBaseScopeSQL(q)
	}
	customer, owner := "''", "''"
	completionAllowed := "TRUE"
	if !q.Access.WIP {
		completionAllowed = "FALSE"
	}
	if q.Access.Sales {
		customer = "(SELECT CASE WHEN COUNT(DISTINCT s.customer_id)>1 THEN '多客户 · 查看明细' ELSE MIN(COALESCE(NULLIF(s.customer_snapshot->>'name',''),c.name,'')) END FROM production_order_items i JOIN sales_order_items si ON si.id=i.sales_order_item_id JOIN sales_orders s ON s.id=si.sales_order_id JOIN customers c ON c.id=s.customer_id WHERE i.production_order_id=p.id)"
		owner = "(SELECT CASE WHEN COUNT(DISTINCT NULLIF(s.sales_owner,''))>1 THEN '多位业务负责人' ELSE MIN(NULLIF(s.sales_owner,'')) END FROM production_order_items i JOIN sales_order_items si ON si.id=i.sales_order_item_id JOIN sales_orders s ON s.id=si.sales_order_id WHERE i.production_order_id=p.id)"
	}
	return fmt.Sprintf(`SELECT p.id,p.order_no,p.status,COALESCE(%s,'') AS customer,
 COALESCE(MIN(COALESCE(NULLIF(i.product_name_snapshot,''),pr.name)),'未填写产品') AS product,
 COUNT(i.id) AS product_count,
 COUNT(DISTINCT i.product_id) AS linked_product_count,
 COALESCE((SELECT i2.product_id FROM production_order_items i2 LEFT JOIN products pr2 ON pr2.id=i2.product_id
 WHERE i2.production_order_id=p.id
 ORDER BY CASE WHEN COALESCE(NULLIF(i2.product_name_snapshot,''),pr2.name) IS NULL THEN 1 ELSE 0 END,
 COALESCE(NULLIF(i2.product_name_snapshot,''),pr2.name),i2.id LIMIT 1),0) AS product_id,
 COALESCE(%s,'') AS sales_owner,p.planned_end_at AS due_at,p.updated_at,
 CASE WHEN %s THEN 1 ELSE 0 END AS active,
 CASE WHEN COUNT(i.sales_order_item_id)<COUNT(i.id) OR COUNT(i.id)=0 THEN 1 ELSE 0 END AS unlinked,
 CASE WHEN COUNT(DISTINCT i.unit_id)=1 THEN MIN(COALESCE(NULLIF(i.unit_name_snapshot,''),u.name)) ELSE '' END AS unit_name,
 CASE WHEN COUNT(DISTINCT i.unit_id)=1 THEN SUM(i.planned_quantity) END AS ordered_quantity,
 CASE WHEN %s AND COUNT(DISTINCT i.unit_id)=1 AND MIN(COALESCE(done.quantity,0))>=0 THEN SUM(COALESCE(done.quantity,0)) END AS completed_quantity,
 NULL AS delivered_lines,NULL AS remaining_quantity,NULL AS shipped_quantity,0 AS delivery_known,0 AS engineering_total,0 AS engineering_ready
 FROM production_orders p LEFT JOIN production_order_items i ON i.production_order_id=p.id
 LEFT JOIN products pr ON pr.id=i.product_id LEFT JOIN units u ON u.id=i.unit_id
 LEFT JOIN completed done ON done.source_line_id=i.id%s
 GROUP BY p.id,p.order_no,p.status,p.planned_end_at,p.updated_at`, customer, owner, progressActiveSQL(q.View), completionAllowed, progressBaseScopeSQL(q))
}

func progressQuery(q biz.BusinessProgressQuery, sqlDialect string) (string, []any) {
	cte, args := progressCTE(q)
	bind := func(v any) string { args = append(args, v); return fmt.Sprintf("$%d", len(args)) }
	dueDate := progressDateSQL("b.due_at", sqlDialect)
	dateConditions := []string{"1=1"}
	if q.DateFrom != "" {
		dateConditions = append(dateConditions, dueDate+">="+bind(q.DateFrom))
	}
	if q.DateTo != "" {
		dateConditions = append(dateConditions, dueDate+"<="+bind(q.DateTo))
	}
	day, soon := progressDateWindow(q.SnapshotAt)
	dayArg, soonArg := bind(day), bind(soon)
	cte += ", base AS (" + progressBase(q) + `), joined AS (
 SELECT b.*,` + dueDate + ` AS due_date,
 CASE WHEN ` + strings.Join(dateConditions, " AND ") + ` THEN 1 ELSE 0 END AS in_date_range,
 CASE WHEN b.active=1 AND ` + dueDate + `<` + dayArg + ` THEN 1 ELSE 0 END AS overdue,
 CASE WHEN b.active=1 AND ` + dueDate + `>=` + dayArg + ` AND ` + dueDate + `<=` + soonArg + ` THEN 1 ELSE 0 END AS due_soon,
 CASE WHEN b.active=1 AND COALESCE(t.blocked_tasks,0)>0 THEN 1 ELSE 0 END AS blocked,
 COALESCE(p.production_orders,0) AS production_orders,COALESCE(p.production_closed,0) AS production_closed,
 COALESCE(m.material_total,0) AS material_total,COALESCE(m.material_pending,0) AS material_pending,
 COALESCE(w.current_operation,'') AS current_operation,COALESCE(w.operation_count,0) AS operation_count,
 COALESCE(w.in_progress_batches,0) AS in_progress_batches,COALESCE(w.outsourced_batches,0) AS outsourced_batches,
 COALESCE(w.waiting_batches,0) AS waiting_batches,COALESCE(w.rejected_batches,0) AS rejected_batches,COALESCE(w.planned_batches,0) AS planned_batches,
 COALESCE(t.open_tasks,0) AS open_tasks,COALESCE(t.blocked_tasks,0) AS blocked_tasks,COALESCE(t.unassigned_tasks,0) AS unassigned_tasks,
 COALESCE(t.attention_task_id,0) AS attention_task_id,
 COALESCE(t.attention_task,'') AS attention_task,
 COALESCE(t.attention_reason,'') AS attention_reason,
 COALESCE(t.attention_owner,'') AS attention_owner,
 COALESCE(t.attention_role,'') AS attention_role
 FROM base b LEFT JOIN production p ON p.board_id=b.id LEFT JOIN materials m ON m.board_id=b.id
 LEFT JOIN batches w ON w.board_id=b.id LEFT JOIN task_summary t ON t.board_id=b.id AND t.view_key='` + q.View + `'
), scored AS (SELECT j.*,` + deliveryHealthSQL(q, bind) + ` AS delivery_health FROM joined j),
 filtered AS (SELECT * FROM scored j WHERE ` + progressScopeSQL(q, bind)
	like := func(value string) string {
		return bind(progressLikePattern(value))
	}
	ownerSearch := func(key string) string {
		return progressOwnerMatch(q, key)
	}
	if q.Keyword != "" {
		key := like(q.Keyword)
		match := func(field string) string { return "lower(COALESCE(" + field + ",'')) LIKE " + key + " ESCAPE '\\'" }
		table, parent, _ := progressIdentitySource(q.View)
		sourceSearch := "SELECT 1 FROM " + table + " z LEFT JOIN products p ON p.id=z.product_id WHERE z." + parent + "=j.id AND " + progressIdentityMatch(q.View, key)
		if q.View == "orders" {
			sourceSearch += " AND z.line_status<>'canceled'"
		}
		linkedSalesSearch := ""
		if q.View == "production" && q.Access.Sales {
			linkedSalesSearch = " OR EXISTS(SELECT 1 FROM production_order_items i JOIN sales_order_items l ON l.id=i.sales_order_item_id JOIN sales_orders s ON s.id=l.sales_order_id JOIN customers c ON c.id=s.customer_id WHERE i.production_order_id=j.id AND (" + match("s.order_no") + " OR " + match("COALESCE(NULLIF(s.customer_snapshot->>'name',''),c.name)") + "))"
		}
		cte += " AND (lower(j.order_no) LIKE " + key + " ESCAPE '\\' OR lower(j.customer) LIKE " + key + " ESCAPE '\\' OR lower(j.product) LIKE " + key + " ESCAPE '\\' OR EXISTS(" + sourceSearch + ")" + linkedSalesSearch + " OR " + ownerSearch(key) + ")"
	}
	if q.Owner != "" {
		cte += " AND " + ownerSearch(like(q.Owner))
	}
	return cte + ")", args
}

func progressDateWindow(t time.Time) (string, string) {
	local := t.In(time.FixedZone("Asia/Shanghai", 8*3600))
	return local.Format("2006-01-02"), local.AddDate(0, 0, 6).Format("2006-01-02")
}

func progressScopeSQL(q biz.BusinessProgressQuery, bind func(any) string) string {
	conditions := []string{"1=1"}
	if q.ID > 0 {
		conditions = append(conditions, "j.id="+bind(q.ID))
	}
	if q.OwnerName != "" {
		conditions = append(conditions, "j.id IN (SELECT owners.board_id FROM ("+progressOwnerRowsSQL(q)+") owners WHERE owners.name="+bind(q.OwnerName)+")")
	}
	if q.CustomerID > 0 {
		conditions = append(conditions, "j.customer_id="+bind(q.CustomerID))
	}
	return strings.Join(conditions, " AND ")
}

func progressLikePattern(value string) string {
	return "%" + strings.NewReplacer("\\", "\\\\", "%", "\\%", "_", "\\_").Replace(strings.ToLower(value)) + "%"
}

// Both the picker and exact filtering use accountable people on readable sources.
func progressOwnerRowsSQL(q biz.BusinessProgressQuery) string {
	boardTable := "sales_orders"
	if q.View == "production" {
		boardTable = "production_orders"
	}
	names := "SELECT tr.board_id, tr.assignee_name AS name FROM task_rows tr JOIN " + boardTable +
		" board ON board.id=tr.board_id WHERE tr.task_status_key IN ('ready','blocked') AND tr.assignee_name<>''"
	if !q.Access.Sales {
		return names
	}
	if q.View == "orders" {
		return names + " UNION ALL SELECT id, sales_owner FROM sales_orders WHERE sales_owner<>''"
	}
	return names + ` UNION ALL SELECT i.production_order_id, s.sales_owner FROM production_order_items i
		JOIN sales_order_items l ON l.id=i.sales_order_item_id JOIN sales_orders s ON s.id=l.sales_order_id WHERE s.sales_owner<>''`
}

func progressOwnerMatch(q biz.BusinessProgressQuery, key string) string {
	linkedOwnerSearch := ""
	if q.View == "production" && q.Access.Sales {
		linkedOwnerSearch = " OR EXISTS(SELECT 1 FROM production_order_items i JOIN sales_order_items l ON l.id=i.sales_order_item_id JOIN sales_orders s ON s.id=l.sales_order_id WHERE i.production_order_id=j.id AND lower(s.sales_owner) LIKE " + key + " ESCAPE '\\')"
	}
	return "(lower(j.sales_owner) LIKE " + key + " ESCAPE '\\'" + linkedOwnerSearch + " OR j.id IN (SELECT tr.board_id FROM task_rows tr WHERE tr.view_key='" + q.View + "' AND tr.task_status_key IN ('ready','blocked') AND (lower(tr.assignee_name) LIKE " + key + " ESCAPE '\\' OR lower(tr.owner_role_key) LIKE " + key + " ESCAPE '\\')))"
}

// Each facet count is the result of selecting that option while retaining the
// other dimensions. Undated selection clears the date range in both clients.
func progressFilterCondition(q biz.BusinessProgressQuery) string {
	conditions := []string{"1=1"}
	if q.DueStatus != "undated" {
		conditions = append(conditions, "in_date_range=1")
	}
	switch q.DueStatus {
	case "overdue_blocked", "buffer_warning":
		conditions = append(conditions, "delivery_health='"+q.DueStatus+"'")
	case "change_pending":
		conditions = append(conditions, "change_pending=1")
	case "overdue", "due_soon":
		conditions = append(conditions, q.DueStatus+"=1")
	case "undated":
		conditions = append(conditions, "due_at IS NULL")
	}
	if q.BlockedOnly {
		conditions = append(conditions, "blocked=1")
	}
	if q.UnlinkedOnly {
		conditions = append(conditions, "unlinked=1")
	}
	return strings.Join(conditions, " AND ")
}

func progressCountsSQL(q biz.BusinessProgressQuery) string {
	columns := []string{}
	for _, due := range []string{"all", "overdue", "due_soon", "undated", "blocked", "unlinked"} {
		candidate := q
		switch due {
		case "blocked":
			candidate.BlockedOnly = true
		case "unlinked":
			candidate.UnlinkedOnly = true
		default:
			candidate.DueStatus = due
		}
		columns = append(columns, "COALESCE(SUM(CASE WHEN "+progressFilterCondition(candidate)+" THEN 1 ELSE 0 END),0)")
	}
	columns = append(columns, "COALESCE(SUM(CASE WHEN "+progressFilterCondition(q)+" THEN 1 ELSE 0 END),0)")
	return " SELECT " + strings.Join(columns, ",") + " FROM filtered"
}

// Dates entered by business users follow the deployment's China civil day;
// database session timezone must not change overdue classification.
func progressDateSQL(field, sqlDialect string) string {
	if sqlDialect == dialect.SQLite {
		return "DATE(" + field + ", '+8 hours')"
	}
	return "DATE(" + field + " AT TIME ZONE 'Asia/Shanghai')"
}
