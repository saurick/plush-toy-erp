package data

import (
	"context"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/predicate"
	"server/internal/data/model/ent/workflowtask"

	entsql "entgo.io/ent/dialect/sql"
	"entgo.io/ent/dialect/sql/sqljson"
)

var _ biz.WorkflowRoleTaskViewRepo = (*workflowRepo)(nil)

func (r *workflowRepo) ListWorkflowRoleTaskView(ctx context.Context, query biz.WorkflowRoleTaskViewQuery) (*biz.WorkflowRoleTaskViewPage, error) {
	var page *biz.WorkflowRoleTaskViewPage
	err := r.readWorkflowSnapshot(ctx, query.Keyword, func(client *ent.Client) error {
		var err error
		page, err = loadWorkflowRoleTaskView(ctx, client, query)
		return err
	})
	return page, err
}

func loadWorkflowRoleTaskView(ctx context.Context, client *ent.Client, query biz.WorkflowRoleTaskViewQuery) (*biz.WorkflowRoleTaskViewPage, error) {
	if client == nil {
		return nil, biz.ErrBadParam
	}
	dbQuery := buildWorkflowRoleTaskEntQuery(client, query, query.ViewKey, query.BeforeID)
	if query.Document.View != "" {
		roleScope := biz.WorkflowRoleTaskViewQuery{
			RoleKey:                  query.RoleKey,
			ReviewRoleKeys:           query.ReviewRoleKeys,
			VisibilityScope:          query.VisibilityScope,
			VisibleAssigneeID:        query.VisibleAssigneeID,
			ApprovalVisibilityScopes: query.ApprovalVisibilityScopes,
			CrossRoleRiskAllowed:     query.CrossRoleRiskAllowed,
		}
		visibility := workflowRoleTaskViewAuthorization(roleScope, query.ViewKey)
		if query.ViewKey == biz.WorkflowRoleTaskViewRisk && query.CrossRoleRiskAllowed && len(query.ReviewRoleKeys) == 0 {
			// Cross-role risk visibility extends to the qualifying open records only.
			roleScope.CrossRoleRiskAllowed = false
			risk := workflowRoleTaskRiskPredicate(query.SnapshotAt)
			if visibility != nil {
				risk = workflowtask.And(visibility, risk)
			}
			visibility = workflowtask.Or(workflowRoleTaskViewAuthorization(roleScope, query.ViewKey), risk)
		}
		visible := client.WorkflowTask.Query()
		if visibility != nil {
			visible.Where(visibility)
		}
		page, err := loadWorkflowTaskDocumentPage(ctx, client, dbQuery, visible, query.Document, query.Limit, query.SnapshotAt, workflowRoleTaskOrderExpressions(query))
		return &biz.WorkflowRoleTaskViewPage{Document: page}, err
	}
	if query.Calendar != nil {
		calendar, err := loadWorkflowTaskCalendar(ctx, client, dbQuery, query.Calendar, query.Limit, query.SnapshotAt)
		return &biz.WorkflowRoleTaskViewPage{Calendar: calendar}, err
	}

	var counts *biz.WorkflowRoleTaskViewCounts
	var statusCounts map[string]int
	if query.IncludeCounts {
		var err error
		counts, err = countWorkflowRoleTaskViews(ctx, client, query)
		if err != nil {
			return nil, err
		}
		facet := query
		facet.StatusKey = ""
		statusCounts, err = scanBusinessStatusCounts(ctx, buildWorkflowRoleTaskEntQuery(client, facet, query.ViewKey, 0).
			GroupBy(workflowtask.FieldTaskStatusKey).Aggregate(ent.Count()).Scan)
		if err != nil {
			return nil, err
		}
	}

	rows, err := orderWorkflowRoleTasks(dbQuery, query).
		Limit(query.Limit + 1).
		All(ctx)
	if err != nil {
		return nil, err
	}
	hasMore := len(rows) > query.Limit
	if hasMore {
		rows = rows[:query.Limit]
	}
	items := make([]*biz.WorkflowTask, 0, len(rows))
	for _, row := range rows {
		items = append(items, entWorkflowTaskToBiz(row))
	}
	if err := hydrateWorkflowTaskDisplayContexts(ctx, client, items); err != nil {
		return nil, err
	}
	nextID := 0
	var nextTime *time.Time
	if hasMore && len(rows) > 0 {
		last := rows[len(rows)-1]
		nextID = last.ID
		if query.ViewKey == biz.WorkflowRoleTaskViewHistory {
			nextTime = last.CompletedAt
		} else {
			switch query.SortKey {
			case biz.WorkflowRoleTaskSortNewest, biz.WorkflowRoleTaskSortOldest:
				nextTime = &last.CreatedAt
			case biz.WorkflowRoleTaskSortDue:
				nextTime = last.DueAt
			}
		}
	}
	return &biz.WorkflowRoleTaskViewPage{
		Items:        items,
		NextID:       nextID,
		NextTime:     nextTime,
		HasMore:      hasMore,
		SnapshotAt:   query.SnapshotAt,
		Counts:       counts,
		StatusCounts: statusCounts,
	}, nil
}

func buildWorkflowRoleTaskEntQuery(
	client *ent.Client,
	query biz.WorkflowRoleTaskViewQuery,
	viewKey string,
	beforeID int,
) *ent.WorkflowTaskQuery {
	dbQuery := buildWorkflowRoleTaskVisibilityEntQuery(client, query, viewKey)
	if beforeID > 0 {
		dbQuery = dbQuery.Where(workflowRoleTaskPageAfter(query, beforeID))
	}

	switch viewKey {
	case biz.WorkflowRoleTaskViewTodo:
		dbQuery = dbQuery.Where(workflowtask.TaskStatusKeyIn("ready", "blocked"))
	case biz.WorkflowRoleTaskViewApproval:
		dbQuery = dbQuery.Where(
			workflowtask.TaskStatusKeyIn("ready", "blocked"),
			workflowtask.RequiredCapabilityKeyIn(biz.WorkflowApprovalCapabilityKeys()...),
		)
	case biz.WorkflowRoleTaskViewHistory:
		dbQuery = dbQuery.Where(workflowtask.TaskStatusKeyIn("done", "rejected", "withdrawn"))
	case biz.WorkflowRoleTaskViewRisk:
		dbQuery = dbQuery.Where(workflowRoleTaskRiskPredicate(query.SnapshotAt))
	}
	return dbQuery
}

func countWorkflowRoleTaskViews(
	ctx context.Context,
	client *ent.Client,
	query biz.WorkflowRoleTaskViewQuery,
) (*biz.WorkflowRoleTaskViewCounts, error) {
	var groupedStatuses []struct {
		TaskStatusKey string `json:"task_status_key"`
		Count         int    `json:"count"`
	}
	if err := buildWorkflowRoleTaskVisibilityEntQuery(
		client, query, biz.WorkflowRoleTaskViewTodo,
	).
		Where(workflowtask.TaskStatusKeyIn("ready", "blocked", "done", "rejected", "withdrawn")).
		GroupBy(workflowtask.FieldTaskStatusKey).
		Aggregate(ent.Count()).
		Scan(ctx, &groupedStatuses); err != nil {
		return nil, err
	}
	counts := &biz.WorkflowRoleTaskViewCounts{}
	for _, grouped := range groupedStatuses {
		switch grouped.TaskStatusKey {
		case "ready":
			counts.Ready = grouped.Count
		case "blocked":
			counts.Blocked = grouped.Count
		case "done":
			counts.Done = grouped.Count
		case "rejected":
			counts.Rejected = grouped.Count
		case "withdrawn":
			counts.Withdrawn = grouped.Count
		}
	}
	counts.Todo = counts.Ready + counts.Blocked
	counts.History = counts.Done + counts.Rejected + counts.Withdrawn
	counts.Total = counts.Todo + counts.History

	approval, err := buildWorkflowRoleTaskEntQuery(
		client, query, biz.WorkflowRoleTaskViewApproval, 0,
	).Count(ctx)
	if err != nil {
		return nil, err
	}
	counts.Approval = approval
	risk, err := buildWorkflowRoleTaskEntQuery(
		client, query, biz.WorkflowRoleTaskViewRisk, 0,
	).Count(ctx)
	if err != nil {
		return nil, err
	}
	counts.Risk = risk
	overdue, err := buildWorkflowRoleTaskVisibilityEntQuery(
		client, query, biz.WorkflowRoleTaskViewRisk,
	).Where(
		workflowtask.TaskStatusKeyIn("ready", "blocked"),
		workflowtask.DueAtLT(query.SnapshotAt),
	).Count(ctx)
	if err != nil {
		return nil, err
	}
	counts.Overdue = overdue
	if !counts.IsConserved() {
		return nil, biz.ErrBadParam
	}
	return counts, nil
}

func buildWorkflowRoleTaskVisibilityEntQuery(
	client *ent.Client,
	query biz.WorkflowRoleTaskViewQuery,
	viewKey string,
) *ent.WorkflowTaskQuery {
	dbQuery := client.WorkflowTask.Query().Where(workflowTaskDiscoveryPredicate(query.WorkflowTaskDiscoveryFilter))
	if query.SourceType != "" {
		dbQuery = dbQuery.Where(workflowtask.SourceTypeIn(biz.WorkflowDocumentSourceTypes(query.SourceType)...))
	}
	duePredicate, dueErr := workflowTaskBoardDueFilterPredicate(biz.WorkflowTaskBoardQuery{Due: query.Due, SnapshotAt: query.SnapshotAt})
	if dueErr != nil {
		return dbQuery.Where(workflowtask.ID(0))
	}
	if duePredicate != nil {
		dbQuery = dbQuery.Where(duePredicate)
	}
	if query.CompletedFrom != nil {
		dbQuery = dbQuery.Where(workflowtask.CompletedAtGTE(*query.CompletedFrom))
	}
	if query.CompletedBefore != nil {
		dbQuery = dbQuery.Where(workflowtask.CompletedAtLT(*query.CompletedBefore))
	}
	if query.StatusKey != "" {
		dbQuery = dbQuery.Where(workflowtask.TaskStatusKey(query.StatusKey))
	}
	if query.Keyword != "" {
		dbQuery = dbQuery.Where(workflowTaskKeywordPredicate(query.Keyword))
	}
	if visibility := workflowRoleTaskViewAuthorization(query, viewKey); visibility != nil {
		dbQuery.Where(visibility)
	}
	return dbQuery
}

func workflowRoleTaskViewAuthorization(query biz.WorkflowRoleTaskViewQuery, viewKey string) predicate.WorkflowTask {
	if len(query.ReviewRoleKeys) > 0 {
		roles := workflowtask.OwnerRoleKeyIn(query.ReviewRoleKeys...)
		if viewKey == biz.WorkflowRoleTaskViewApproval {
			return workflowtask.And(roles, workflowApprovalTaskVisibilityPredicate(query.ApprovalVisibilityScopes, ""))
		}
		visibility := workflowTaskRevisionVisibilityPredicate(query.VisibilityScope, "")
		if visibility == nil {
			return workflowtask.ID(0)
		}
		return workflowtask.And(roles, visibility)
	}
	if viewKey == biz.WorkflowRoleTaskViewApproval {
		return workflowApprovalRoleTaskVisibilityPredicate(
			query.ApprovalVisibilityScopes,
			query.RoleKey,
		)
	}
	if query.VisibilityScope != nil {
		return workflowTaskRoleViewRevisionVisibilityPredicate(
			query.VisibilityScope,
			query.RoleKey,
			query.CrossRoleRiskAllowed && viewKey == biz.WorkflowRoleTaskViewRisk,
		)
	}
	if query.CrossRoleRiskAllowed && viewKey == biz.WorkflowRoleTaskViewRisk {
		return nil
	}
	visibility := []predicate.WorkflowTask{workflowtask.OwnerRoleKey(query.RoleKey)}
	if query.VisibleAssigneeID != nil && *query.VisibleAssigneeID > 0 {
		visibility = append(visibility, workflowtask.AssigneeID(*query.VisibleAssigneeID))
	}
	return workflowtask.Or(visibility...)
}

func orderWorkflowRoleTasks(query *ent.WorkflowTaskQuery, options biz.WorkflowRoleTaskViewQuery) *ent.WorkflowTaskQuery {
	return query.Order(func(s *entsql.Selector) { s.OrderExpr(workflowRoleTaskOrderExpressions(options)...) })
}

func workflowRoleTaskOrderExpressions(options biz.WorkflowRoleTaskViewQuery) []entsql.Querier {
	last := entsql.Expr("id DESC")
	if options.ViewKey == biz.WorkflowRoleTaskViewHistory {
		return []entsql.Querier{entsql.Expr("completed_at DESC NULLS LAST"), last}
	}
	switch options.SortKey {
	case biz.WorkflowRoleTaskSortNewest:
		return []entsql.Querier{entsql.Expr("created_at DESC"), last}
	case biz.WorkflowRoleTaskSortOldest:
		return []entsql.Querier{entsql.Expr("created_at ASC"), last}
	case biz.WorkflowRoleTaskSortDue:
		return []entsql.Querier{entsql.Expr("due_at ASC NULLS LAST"), last}
	}
	return []entsql.Querier{last}
}

// The timestamp and ID form a stable cursor, including rows with unknown times.
func workflowRoleTaskPageAfter(query biz.WorkflowRoleTaskViewQuery, beforeID int) predicate.WorkflowTask {
	idAfter := workflowtask.IDLT(beforeID)
	if query.ViewKey == biz.WorkflowRoleTaskViewHistory {
		if query.BeforeTime == nil {
			return workflowtask.And(workflowtask.CompletedAtIsNil(), idAfter)
		}
		return workflowtask.Or(
			workflowtask.CompletedAtLT(*query.BeforeTime),
			workflowtask.And(workflowtask.CompletedAtEQ(*query.BeforeTime), idAfter),
			workflowtask.CompletedAtIsNil(),
		)
	}
	switch query.SortKey {
	case biz.WorkflowRoleTaskSortNewest, biz.WorkflowRoleTaskSortOldest:
		if query.BeforeTime == nil {
			return workflowtask.IDEQ(0)
		}
		afterTime := workflowtask.CreatedAtLT(*query.BeforeTime)
		if query.SortKey == biz.WorkflowRoleTaskSortOldest {
			afterTime = workflowtask.CreatedAtGT(*query.BeforeTime)
		}
		return workflowtask.Or(afterTime, workflowtask.And(workflowtask.CreatedAtEQ(*query.BeforeTime), idAfter))
	case biz.WorkflowRoleTaskSortDue:
		if query.BeforeTime == nil {
			return workflowtask.And(workflowtask.DueAtIsNil(), idAfter)
		}
		return workflowtask.Or(
			workflowtask.DueAtGT(*query.BeforeTime),
			workflowtask.And(workflowtask.DueAtEQ(*query.BeforeTime), idAfter),
			workflowtask.DueAtIsNil(),
		)
	default:
		return idAfter
	}
}

func workflowRoleTaskRiskPredicate(snapshotAt time.Time) predicate.WorkflowTask {
	return workflowtask.And(
		workflowtask.TaskStatusKeyIn("ready", "blocked"),
		workflowtask.Or(
			workflowtask.TaskStatusKey("blocked"),
			workflowtask.DueAtLT(snapshotAt),
			workflowtask.PriorityGTE(3),
			workflowtask.CriticalPath(true),
			workflowtask.UrgeCountGT(0),
			workflowtask.EscalatedAtNotNil(),
			predicate.WorkflowTask(func(selector *entsql.Selector) {
				selector.Where(sqljson.ValueEQ(workflowtask.FieldPayload, true, sqljson.Path("critical_path")))
			}),
		),
	)
}
