package data

import (
	"context"
	"fmt"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/predicate"
	"server/internal/data/model/ent/workflowtask"

	entsql "entgo.io/ent/dialect/sql"
	"entgo.io/ent/dialect/sql/sqljson"
)

var _ biz.WorkflowWorkbenchRepo = (*workflowRepo)(nil)

func (r *workflowRepo) GetWorkflowWorkbench(ctx context.Context, query biz.WorkflowWorkbenchQuery) (*biz.WorkflowWorkbenchPage, error) {
	if query.SnapshotAt.IsZero() {
		return nil, biz.ErrBadParam
	}
	var page *biz.WorkflowWorkbenchPage
	err := r.readWorkflowSnapshot(ctx, query.Keyword, func(client *ent.Client) error {
		var err error
		page, err = loadWorkflowWorkbench(ctx, client, query)
		return err
	})
	return page, err
}

func loadWorkflowWorkbench(ctx context.Context, client *ent.Client, query biz.WorkflowWorkbenchQuery) (*biz.WorkflowWorkbenchPage, error) {
	if client == nil {
		return nil, biz.ErrBadParam
	}

	predicates := map[string]predicate.WorkflowTask{
		biz.WorkflowWorkbenchQueueActionable: workflowWorkbenchActionablePredicate(query),
		biz.WorkflowWorkbenchQueueRisk:       workflowWorkbenchRiskPredicate(query),
		biz.WorkflowWorkbenchQueueApproval:   workflowWorkbenchApprovalPredicate(query),
	}
	counts := biz.WorkflowWorkbenchCounts{}
	for _, queueKey := range []string{
		biz.WorkflowWorkbenchQueueActionable,
		biz.WorkflowWorkbenchQueueRisk,
		biz.WorkflowWorkbenchQueueApproval,
	} {
		count, err := client.WorkflowTask.Query().Where(predicates[queueKey]).Count(ctx)
		if err != nil {
			return nil, err
		}
		switch queueKey {
		case biz.WorkflowWorkbenchQueueActionable:
			counts.Actionable = count
		case biz.WorkflowWorkbenchQueueRisk:
			counts.Risk = count
		case biz.WorkflowWorkbenchQueueApproval:
			counts.Approval = count
		}
	}

	total, ok := counts.QueueTotal(query.QueueKey)
	if !ok {
		return nil, biz.ErrBadParam
	}
	selected := client.WorkflowTask.Query().Where(predicates[query.QueueKey])
	attentionCounts := biz.WorkflowWorkbenchAttentionCounts{}
	if query.QueueKey == biz.WorkflowWorkbenchQueueRisk {
		if query.RouteRole != "" {
			selected.Where(workflowTaskRoutePredicate(query.RouteRole))
		}
		if query.Keyword != "" {
			selected.Where(workflowTaskKeywordPredicate(query.Keyword))
		}
		var err error
		total, attentionCounts, err = loadWorkflowWorkbenchRiskCounts(ctx, selected, query.SnapshotAt)
		if err != nil {
			return nil, err
		}
		if attention := workflowTaskAttentionPredicate(query.Attention, query.SnapshotAt); attention != nil {
			selected.Where(attention)
		}
		switch query.Attention {
		case biz.WorkflowTaskAttentionOverdue:
			total = attentionCounts.Overdue
		case biz.WorkflowTaskAttentionBlocked:
			total = attentionCounts.Blocked
		}
	}
	direction := entsql.OrderAsc()
	if query.Sort == biz.WorkflowTaskBoardSortTimeDesc {
		direction = entsql.OrderDesc()
	}
	rows, err := selected.
		Order(
			workflowtask.ByDueAt(direction, entsql.OrderNullsLast()),
			workflowtask.ByTaskName(entsql.OrderAsc()),
			workflowtask.ByID(entsql.OrderDesc()),
		).
		Limit(query.Limit).
		Offset(query.Offset).
		All(ctx)
	if err != nil {
		return nil, err
	}
	items := make([]*biz.WorkflowTask, 0, len(rows))
	for _, row := range rows {
		items = append(items, entWorkflowTaskToBiz(row))
	}
	if err := hydrateWorkflowTaskDisplayContexts(ctx, client, items); err != nil {
		return nil, err
	}
	return &biz.WorkflowWorkbenchPage{
		SnapshotAt:      query.SnapshotAt,
		QueueKey:        query.QueueKey,
		Total:           total,
		Limit:           query.Limit,
		Offset:          query.Offset,
		Items:           items,
		Counts:          counts,
		AttentionCounts: attentionCounts,
	}, nil
}

func loadWorkflowWorkbenchRiskCounts(ctx context.Context, base *ent.WorkflowTaskQuery, snapshotAt time.Time) (int, biz.WorkflowWorkbenchAttentionCounts, error) {
	var rows []struct {
		Total   int `json:"total"`
		Overdue int `json:"overdue"`
		Blocked int `json:"blocked"`
	}
	// Count both reasons against the same keyword scope, including tasks that match both.
	err := base.Clone().Where(func(s *entsql.Selector) {
		s.Select(entsql.As("COUNT(*)", "total"))
		for _, key := range []string{biz.WorkflowTaskAttentionOverdue, biz.WorkflowTaskAttentionBlocked} {
			condition := entsql.Dialect(s.Dialect()).Select().From(entsql.Table(workflowtask.Table))
			workflowTaskAttentionPredicate(key, snapshotAt)(condition)
			s.AppendSelectExprAs(entsql.ExprFunc(func(b *entsql.Builder) {
				b.WriteString("COALESCE(SUM(CASE WHEN ").Join(condition.P()).WriteString(" THEN 1 ELSE 0 END), 0)")
			}), key)
		}
	}).Select().Scan(ctx, &rows)
	if err != nil {
		return 0, biz.WorkflowWorkbenchAttentionCounts{}, err
	}
	if len(rows) != 1 {
		return 0, biz.WorkflowWorkbenchAttentionCounts{}, fmt.Errorf("expected one workflow workbench risk count row, got %d", len(rows))
	}
	return rows[0].Total, biz.WorkflowWorkbenchAttentionCounts{Overdue: rows[0].Overdue, Blocked: rows[0].Blocked}, nil
}

func workflowWorkbenchActionablePredicate(query biz.WorkflowWorkbenchQuery) predicate.WorkflowTask {
	return workflowtask.And(
		workflowWorkbenchVisibilityPredicate(query.VisibilityScope),
		workflowWorkbenchNonRiskPredicate(query.SnapshotAt),
	)
}

func workflowWorkbenchNonRiskPredicate(snapshotAt time.Time) predicate.WorkflowTask {
	return workflowtask.And(
		workflowtask.TaskStatusKey("ready"),
		workflowtask.Or(workflowtask.DueAtIsNil(), workflowtask.DueAtGTE(snapshotAt)),
		workflowtask.PriorityLT(3),
		workflowtask.CriticalPath(false),
		workflowtask.UrgeCountLTE(0),
		workflowtask.EscalatedAtIsNil(),
		predicate.WorkflowTask(func(selector *entsql.Selector) {
			path := sqljson.Path("critical_path")
			selector.Where(entsql.Or(
				entsql.Not(sqljson.HasKey(workflowtask.FieldPayload, path)),
				sqljson.ValueIsNull(workflowtask.FieldPayload, path),
				sqljson.ValueNEQ(workflowtask.FieldPayload, true, path),
			))
		}),
	)
}

func workflowWorkbenchRiskPredicate(query biz.WorkflowWorkbenchQuery) predicate.WorkflowTask {
	return workflowtask.And(
		workflowWorkbenchVisibilityPredicate(query.RiskVisibilityScope),
		workflowRoleTaskRiskPredicate(query.SnapshotAt),
	)
}

func workflowWorkbenchApprovalPredicate(query biz.WorkflowWorkbenchQuery) predicate.WorkflowTask {
	return workflowtask.And(
		workflowApprovalTaskVisibilityPredicate(query.ApprovalVisibilityScopes, ""),
		workflowtask.TaskStatusKeyIn("ready", "blocked"),
	)
}

func workflowWorkbenchVisibilityPredicate(scope *biz.WorkflowTaskVisibilityScope) predicate.WorkflowTask {
	visibility := workflowTaskRevisionVisibilityPredicate(scope, "")
	if visibility == nil {
		return workflowtask.ID(0)
	}
	return visibility
}
