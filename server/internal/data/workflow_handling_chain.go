package data

import (
	"context"
	stdsql "database/sql"
	"fmt"
	"strings"

	"server/internal/biz"
	"server/internal/data/model/ent/workflowtask"
)

func (r *workflowRepo) GetWorkflowHandlingChain(ctx context.Context, taskID int, view biz.WorkflowHandlingChainView, scope *biz.WorkflowTaskVisibilityScope) (*biz.WorkflowHandlingChain, error) {
	return r.GetWorkflowHandlingChainPage(ctx, taskID, view, scope, 0, "")
}

func (r *workflowRepo) GetWorkflowHandlingChainPage(ctx context.Context, taskID int, view biz.WorkflowHandlingChainView, scope *biz.WorkflowTaskVisibilityScope, offset int, sourceKey string) (*biz.WorkflowHandlingChain, error) {
	if r == nil || r.data == nil || r.data.sqldb == nil || taskID <= 0 || offset < 0 || scope == nil || (sourceKey != "" && view != biz.WorkflowHandlingChainOrderView) || (view != biz.WorkflowHandlingChainTaskView && view != biz.WorkflowHandlingChainOrderView && view != biz.WorkflowHandlingChainLinkView) {
		return nil, biz.ErrBadParam
	}
	result := &biz.WorkflowHandlingChain{Items: []biz.WorkflowHandlingChainItem{}}
	reader := &businessProgressRepo{data: r.data}
	err := reader.read(ctx, func(tx *stdsql.Tx) error {
		var query string
		var args []any
		if view == biz.WorkflowHandlingChainOrderView {
			sources, err := workflowOrderChainSources(ctx, tx, taskID, scope)
			if err != nil {
				return err
			}
			for _, source := range sources {
				result.Sources = append(result.Sources, source.WorkflowHandlingChainSource)
			}
			if sourceKey == "" {
				if len(sources) > 1 {
					if offset > 0 {
						return biz.ErrBadParam
					}
					return nil
				}
				sourceKey = sources[0].Key
			}
			for _, source := range sources {
				if source.Key == sourceKey {
					result.SourceKey = source.Key
					query, args = workflowOrderHandlingChainSQL(taskID, scope, source)
					break
				}
			}
			if result.SourceKey == "" {
				return biz.ErrWorkflowTaskNotFound
			}
		} else {
			// 区分锚点失去可见性和可见清单正常翻完。
			if view == biz.WorkflowHandlingChainTaskView && offset > 0 {
				visible, visibleArgs := workflowTaskVisibilitySQL(scope, workflowtask.FieldID)
				visibleArgs = append(visibleArgs, taskID)
				var allowed bool
				checkAnchor := fmt.Sprintf("SELECT EXISTS (SELECT 1 FROM (%s) permitted WHERE id=$%d)", visible, len(visibleArgs))
				if err := tx.QueryRowContext(ctx, checkAnchor, visibleArgs...).Scan(&allowed); err != nil {
					return err
				}
				if !allowed {
					return biz.ErrWorkflowTaskNotFound
				}
			}
			query, args = workflowHandlingChainSQL(taskID, view, scope, view == biz.WorkflowHandlingChainTaskView)
		}
		anchor := fmt.Sprintf("$%d", len(args))
		// Keep the link reader's original order. Task progress pages prioritize
		// open work, then the most recent actual completions (including ties).
		order := "CASE WHEN t.id=" + anchor + " THEN 0 WHEN t.task_status_key IN ('ready','blocked') THEN 1 ELSE 2 END,"
		if view != biz.WorkflowHandlingChainLinkView {
			order += "CASE WHEN t.task_status_key IN ('ready','blocked') THEN t.created_at END ASC, t.completed_at DESC NULLS LAST, t.id DESC"
		} else {
			order += "t.created_at,t.id"
		}
		query += `
 SELECT t.id,t.task_name,t.task_group,t.task_status_key,t.completed_at,t.owner_role_key,t.source_type,COALESCE(t.source_no,''),
 COALESCE(t.process_instance_id,0),t.chain_operation_code,t.chain_batch_no,t.chain_exception_id,t.chain_exception_no,t.chain_exception_operation_code,
 ` + workflowTaskStageSQL(func(name string) string { return "t." + name }) + `,COALESCE(t.assignee_id,0),COALESCE((SELECT COALESCE(NULLIF(display_name,''),username) FROM admin_users WHERE id=t.assignee_id),'')
 FROM chain_tasks t
 ORDER BY ` + order + ` LIMIT 101 OFFSET ` + fmt.Sprint(offset)
		rows, err := tx.QueryContext(ctx, query, args...)
		if err != nil {
			return err
		}
		defer func() { _ = rows.Close() }()
		for rows.Next() {
			var item biz.WorkflowHandlingChainItem
			var stageKey, assigneeName string
			if err := rows.Scan(&item.ID, &item.Name, &item.Group, &item.Status, &item.CompletedAt, &item.OwnerRoleKey, &item.SourceType, &item.SourceNo, &item.ProcessInstanceID, &item.OperationCode, &item.BatchNo, &item.ExceptionID, &item.ExceptionNo, &item.ExceptionOperationCode, &stageKey, &item.AssigneeID, &assigneeName); err != nil {
				return err
			}
			if len(result.Items) == 100 {
				result.Truncated = true
				continue
			}
			item.Discovery = biz.WorkflowTaskDiscoveryFor(stageKey, assigneeName)
			result.Items = append(result.Items, item)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		if len(result.Items) == 0 && offset == 0 {
			return biz.ErrWorkflowTaskNotFound
		}
		return nil
	})
	return result, err
}

// The progress detail and its event stream share visibility and exact handoff
// relations. The progress detail can additionally show peer tasks.
func workflowHandlingChainSQL(taskID int, view biz.WorkflowHandlingChainView, scope *biz.WorkflowTaskVisibilityScope, includePeers bool) (string, []any) {
	visible, args := workflowTaskVisibilitySQL(scope)
	args = append(args, taskID)
	anchor := fmt.Sprintf("$%d", len(args))
	contextTasks := "SELECT * FROM visible_tasks"
	if view == biz.WorkflowHandlingChainLinkView {
		contextTasks += " UNION ALL SELECT " + strings.Join(workflowtask.Columns, ",") + " FROM workflow_tasks WHERE id=" + anchor + " AND NOT EXISTS(SELECT 1 FROM visible_tasks WHERE id=" + anchor + ")"
	}
	// Keep forwarded links tied to their existing handoff rules. In an open
	// task detail, same-document follow-ups are peers, and a formal exception
	// can show the work on its exact batch without pulling in other decisions.
	followupRelation := "FALSE"
	exceptionRelation := "t.chain_exception_id=a.chain_exception_id"
	if includePeers {
		followupRelation = "a.task_group=t.task_group AND a.source_id>0 AND a.source_type=t.source_type AND a.source_id=t.source_id"
		exceptionRelation += " OR (a.process_instance_id>0 AND t.chain_exception_id=0 AND a.chain_batch_id=t.chain_batch_id)"
		// A failed reinspection belongs to its originating batch and can trigger a new decision.
		exceptionRelation += " OR (t.source_type='quality_inspection' AND t.source_id=a.chain_reinspection_id AND t.task_status_key='done')"
	}
	// Task detail follows the exact source, batch or exception identity. Sharing
	// a sales order is only sufficient in the explicitly requested order view.
	query := "WITH RECURSIVE visible_tasks AS (" + visible + "),context_tasks AS (" + contextTasks + ")," + workflowHandlingChainReceiptRootsCTE + "," + workflowHandlingChainContextCTE(true) + `,
anchor_context AS MATERIALIZED (
 SELECT * FROM task_context WHERE id=` + anchor + `
), chain_tasks AS (
 SELECT DISTINCT t.* FROM task_context t WHERE t.id IN (SELECT id FROM visible_tasks)
 AND EXISTS(SELECT 1 FROM anchor_context a WHERE t.id=a.id OR (CASE
 WHEN a.task_group='business_followup' OR t.task_group='business_followup' THEN (` + followupRelation + `)
 WHEN a.chain_exception_id>0 THEN (` + exceptionRelation + `)
 WHEN a.chain_rework_id>0 THEN t.chain_rework_id=a.chain_rework_id
 WHEN a.process_instance_id>0 THEN t.process_instance_id=a.process_instance_id
 WHEN a.chain_batch_id>0 THEN t.chain_batch_id=a.chain_batch_id
 WHEN a.chain_receipt_id>0 THEN t.chain_receipt_id=a.chain_receipt_id
 ELSE t.source_type=a.source_type AND t.source_id=a.source_id END))
)`
	return query, args
}

type workflowOrderChainSource struct {
	biz.WorkflowHandlingChainSource
	viewKey string
	boardID int
}

func workflowOrderChainSources(ctx context.Context, tx *stdsql.Tx, taskID int, scope *biz.WorkflowTaskVisibilityScope) ([]workflowOrderChainSource, error) {
	visible, args := workflowTaskVisibilitySQL(scope, workflowtask.FieldID, workflowtask.FieldSourceType, workflowtask.FieldSourceID, workflowtask.FieldSourceNo)
	args = append(args, taskID)
	anchor := fmt.Sprintf("$%d", len(args))
	// Resolve only the visible anchor's persisted links, in the same snapshot
	// as the task page. Sales orders take precedence over other source boards.
	query := "WITH visible_tasks AS MATERIALIZED (SELECT * FROM (" + visible + ") permitted WHERE id=" + anchor + "), " + workflowTaskSourceLinksCTE + `
 SELECT COALESCE(x.view_key,''), COALESCE(x.board_id,0),
 CASE x.view_key WHEN 'orders' THEN 'sales_order' WHEN 'purchase' THEN 'purchase_order'
  WHEN 'production' THEN 'production_order' ELSE 'source' END,
 CASE x.view_key WHEN 'orders' THEN COALESCE(s.order_no,'') WHEN 'purchase' THEN COALESCE(p.purchase_order_no,'')
  WHEN 'production' THEN COALESCE(m.order_no,'') ELSE COALESCE(t.source_no,'') END
 FROM visible_tasks t LEFT JOIN task_sources x ON x.task_id=t.id
  AND (x.view_key='orders' OR NOT EXISTS(SELECT 1 FROM task_sources WHERE view_key='orders'))
 LEFT JOIN sales_orders s ON x.view_key='orders' AND s.id=x.board_id
 LEFT JOIN purchase_orders p ON x.view_key='purchase' AND p.id=x.board_id
 LEFT JOIN production_orders m ON x.view_key='production' AND m.id=x.board_id
 ORDER BY x.view_key, x.board_id`
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	var sources []workflowOrderChainSource
	for rows.Next() {
		var source workflowOrderChainSource
		if err := rows.Scan(&source.viewKey, &source.boardID, &source.Kind, &source.No); err != nil {
			return nil, err
		}
		source.Key = "source"
		if source.viewKey != "" {
			source.Key = fmt.Sprintf("%s:%d", source.viewKey, source.boardID)
		}
		sources = append(sources, source)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(sources) == 0 {
		return nil, biz.ErrWorkflowTaskNotFound
	}
	return sources, nil
}

func workflowOrderHandlingChainSQL(taskID int, scope *biz.WorkflowTaskVisibilityScope, source workflowOrderChainSource) (string, []any) {
	visible, args := workflowTaskVisibilitySQL(scope, workflowtask.FieldID, workflowtask.FieldSourceType, workflowtask.FieldSourceID)
	sourceCTE := ""
	related := "SELECT t.id FROM visible_tasks t JOIN anchor_task a USING (source_type,source_id) WHERE a.source_id>0"
	if source.viewKey != "" {
		sourceCTE = ", " + workflowTaskSourceLinksCTE +
			fmt.Sprintf(", chosen_board AS (SELECT CAST($%d AS TEXT) AS view_key, CAST($%d AS INTEGER) AS board_id)", len(args)+1, len(args)+2)
		related = "SELECT s.task_id FROM task_sources s JOIN chosen_board x USING (view_key,board_id) WHERE EXISTS(SELECT 1 FROM anchor_task)"
		args = append(args, source.viewKey, source.boardID)
	}
	args = append(args, taskID)
	anchor := fmt.Sprintf("$%d", len(args))
	// Inline visibility so the source joins can use base-table statistics and indexes.
	query := "WITH visible_tasks AS NOT MATERIALIZED (" + visible + ")" + sourceCTE + `,
anchor_task AS MATERIALIZED (
 SELECT id,source_type,source_id FROM visible_tasks WHERE id=` + anchor + `
), related_task_ids AS (
 SELECT id FROM anchor_task
 UNION
 ` + related + `
), context_tasks AS (
 SELECT id,task_name,task_group,task_status_key,owner_role_key,source_type,source_id,source_no,process_instance_id,assignee_id,created_at,completed_at
 FROM workflow_tasks WHERE id IN (SELECT id FROM related_task_ids)
), ` + workflowHandlingChainContextCTE(false) + `,
chain_tasks AS (
 SELECT DISTINCT * FROM task_context
)`
	return query, args
}

const workflowHandlingChainReceiptRootsCTE = `receipt_roots(receipt_id,root_id) AS (
 SELECT p.id,p.id FROM purchase_receipts p WHERE NOT EXISTS(SELECT 1 FROM purchase_rejection_dispositions d WHERE d.replacement_receipt_id=p.id)
 UNION ALL SELECT d.replacement_receipt_id,r.root_id FROM receipt_roots r JOIN purchase_rejection_dispositions d ON d.purchase_receipt_id=r.receipt_id WHERE d.replacement_receipt_id IS NOT NULL
)`

func workflowHandlingChainContextCTE(focused bool) string {
	var relationFields, relationJoins string
	if focused {
		relationFields = `,
 CASE WHEN eb.origin_exception_decision_id<>e.id OR eb.origin_rework_fact_id IS NOT NULL
  THEN e.quality_inspection_id END AS chain_reinspection_id,
 COALESCE(CASE WHEN f.fact_type='REWORK' THEN f.id END,b.origin_rework_fact_id,0) AS chain_rework_id,
 COALESCE(rr.root_id,0) AS chain_receipt_id`
		relationJoins = `
 LEFT JOIN production_facts f ON t.source_type IN ('production_fact','production-progress') AND t.source_id=f.id
 LEFT JOIN quality_inspections q ON t.source_type='quality_inspection' AND t.source_id=q.id
 LEFT JOIN purchase_receipt_items ri ON ri.id=q.purchase_receipt_item_id
 LEFT JOIN purchase_rejection_dispositions pd ON t.source_type='purchase_rejection_disposition' AND t.source_id=pd.id
 LEFT JOIN receipt_roots rr ON rr.receipt_id=COALESCE(CASE WHEN t.source_type='purchase_receipt' THEN t.source_id END,ri.receipt_id,pd.purchase_receipt_id)`
	}
	return `task_batches AS (
 SELECT t.id AS task_id,b.id AS batch_id FROM context_tasks t JOIN production_wip_batches b ON t.source_type='production_wip_batch' AND t.source_id=b.id
 UNION SELECT t.id,q.production_wip_batch_id FROM context_tasks t JOIN quality_inspections q ON t.source_type='quality_inspection' AND t.source_id=q.id WHERE q.production_wip_batch_id IS NOT NULL
 UNION SELECT t.id,f.production_wip_batch_id FROM context_tasks t JOIN production_facts f ON t.source_type IN ('production_fact','production-progress') AND t.source_id=f.id WHERE f.production_wip_batch_id IS NOT NULL
 UNION SELECT t.id,o.source_wip_batch_id FROM context_tasks t JOIN outsourcing_orders o ON t.source_type='outsourcing_order' AND t.source_id=o.id WHERE o.source_wip_batch_id IS NOT NULL
 UNION SELECT t.id,e.production_wip_batch_id FROM context_tasks t JOIN production_exception_decisions e ON t.source_type='production_exception_decision' AND t.source_id=e.id WHERE e.production_wip_batch_id IS NOT NULL
 UNION SELECT t.id,o.source_wip_batch_id FROM context_tasks t JOIN outsourcing_facts f ON t.source_type='outsourcing_fact' AND t.source_id=f.id JOIN outsourcing_orders o ON f.source_type='OUTSOURCING_ORDER' AND o.id=f.source_id WHERE o.source_wip_batch_id IS NOT NULL
 UNION SELECT t.id,o.source_wip_batch_id FROM context_tasks t JOIN quality_inspections q ON t.source_type='quality_inspection' AND t.source_id=q.id JOIN outsourcing_facts f ON q.source_type='OUTSOURCING_FACT' AND q.source_id=f.id JOIN outsourcing_orders o ON f.source_type='OUTSOURCING_ORDER' AND o.id=f.source_id WHERE o.source_wip_batch_id IS NOT NULL
), task_context AS (
 SELECT t.*,b.id AS chain_batch_id,COALESCE(b.batch_no,'') AS chain_batch_no,COALESCE(o.operation_code,'') AS chain_operation_code,
 COALESCE(e.id,0) AS chain_exception_id,COALESCE(e.decision_no,'') AS chain_exception_no,COALESCE(eo.operation_code,'') AS chain_exception_operation_code` + relationFields + `
 FROM context_tasks t LEFT JOIN task_batches x ON x.task_id=t.id
 LEFT JOIN production_wip_batches b ON b.id=x.batch_id LEFT JOIN production_order_operations o ON o.id=b.production_order_operation_id` + relationJoins + `
 LEFT JOIN production_exception_decisions e ON e.id=COALESCE(CASE WHEN t.source_type='production_exception_decision' THEN t.source_id END,b.origin_exception_decision_id,
 CASE WHEN t.task_group='handoff_production_exception' THEN (SELECT d.id FROM production_exception_decisions d WHERE d.production_wip_batch_id=b.id ORDER BY d.id DESC LIMIT 1) END)
 LEFT JOIN production_wip_batches eb ON eb.id=e.production_wip_batch_id LEFT JOIN production_order_operations eo ON eo.id=eb.production_order_operation_id
)`
}
