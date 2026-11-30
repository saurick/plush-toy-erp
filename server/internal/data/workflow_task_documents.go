package data

import (
	"context"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/workflowtask"

	"entgo.io/ent/dialect/sql"
)

const workflowDocumentGroupPartition = "document_type, source_id, CASE WHEN source_type IS NULL OR source_type='' OR source_id IS NULL OR source_id<=0 THEN id ELSE 0 END"

func workflowDocumentTypeExpression() sql.Querier {
	return sql.ExprFunc(func(b *sql.Builder) {
		b.WriteString("CASE")
		for _, doc := range biz.WorkflowDocumentTypes() {
			if len(doc.Sources) < 2 {
				continue
			}
			values := make([]any, len(doc.Sources))
			for i, source := range doc.Sources {
				values[i] = source
			}
			b.WriteString(" WHEN ").Join(sql.In("source_type", values...)).WriteString(" THEN ").Arg(doc.Key)
		}
		b.WriteString(" ELSE source_type END")
	})
}

type workflowDocumentGroup struct {
	ID        int
	TaskCount int `json:"task_count"`
	Total     int
}

func scanWorkflowDocumentGroups(ctx context.Context, candidates *ent.WorkflowTaskQuery, limit, offset int, order []sql.Querier) ([]workflowDocumentGroup, error) {
	var groups []workflowDocumentGroup
	err := candidates.Clone().Where(func(s *sql.Selector) {
		fields := []string{"id", "task_status_key", "source_type", "source_id", "critical_path", "priority", "due_at", "completed_at", "created_at", "updated_at"}
		source := s.Clone().Select(fields...).
			AppendSelectExprAs(workflowDocumentTypeExpression(), "document_type").As("document_candidates")
		d := sql.Dialect(s.Dialect())
		ranked := d.Select(fields...).From(source).
			AppendSelectExprAs(sql.RowNumber().PartitionExpr(sql.Expr(workflowDocumentGroupPartition)).OrderExpr(order...), "position").
			AppendSelectExprAs(sql.Expr("COUNT(*) OVER (PARTITION BY "+workflowDocumentGroupPartition+")"), "task_count").As("document_ranked")
		*s = *d.Select("id", "task_count").From(ranked).Where(sql.EQ("position", 1)).
			AppendSelectExprAs(sql.Expr("COUNT(*) OVER ()"), "total").
			OrderExpr(order...).Limit(limit).Offset(offset)
	}).Select().Scan(ctx, &groups)
	return groups, err
}

func loadWorkflowTaskDocumentPage(ctx context.Context, client *ent.Client, candidates, visible *ent.WorkflowTaskQuery, view biz.WorkflowTaskDocumentQuery, limit int, snapshot time.Time, order []sql.Querier) (*biz.WorkflowTaskDocumentPage, error) {
	page := &biz.WorkflowTaskDocumentPage{SnapshotAt: snapshot}
	if view.View == "groups" {
		groups, err := scanWorkflowDocumentGroups(ctx, candidates, limit, view.Offset, order)
		if err != nil {
			return nil, err
		}
		if len(groups) == 0 {
			if view.Offset > 0 {
				first, err := scanWorkflowDocumentGroups(ctx, candidates, 1, 0, order)
				if err != nil {
					return nil, err
				}
				if len(first) > 0 {
					page.Total = first[0].Total
				}
			}
			return page, nil
		}
		page.Total = groups[0].Total
		ids := make([]int, 0, len(groups))
		for _, group := range groups {
			ids = append(ids, group.ID)
		}
		rows, err := visible.Clone().Where(workflowtask.IDIn(ids...)).All(ctx)
		if err != nil {
			return nil, err
		}
		tasks := make(map[int]*biz.WorkflowTask, len(rows))
		for _, row := range rows {
			tasks[row.ID] = workflowBoardTask(row)
		}
		for _, group := range groups {
			task := tasks[group.ID]
			if task == nil {
				return nil, biz.ErrBadParam
			}
			page.Rows = append(page.Rows, biz.WorkflowTaskDocumentRow{Task: task, Count: group.TaskCount})
		}
	} else {
		// The selected task must still match the active list and its authorization.
		anchor, err := candidates.Clone().Where(workflowtask.ID(view.Anchor)).Only(ctx)
		if ent.IsNotFound(err) || (err == nil && (anchor.SourceID <= 0 || anchor.SourceType == "")) {
			return page, nil
		}
		if err != nil {
			return nil, err
		}
		related := visible.Clone().Where(
			workflowtask.SourceIDEQ(anchor.SourceID),
			workflowtask.SourceTypeIn(biz.WorkflowDocumentSourceTypes(anchor.SourceType)...),
		)
		lane := biz.WorkflowTaskBoardLaneActionable
		if view.View == "history" {
			lane = biz.WorkflowTaskBoardLaneFinished
			related.Where(workflowtask.TaskStatusKeyIn("done", "rejected", "withdrawn"))
		} else {
			related.Where(workflowTaskBoardUnsettledStatusPredicate())
		}
		page.Total, err = related.Clone().Count(ctx)
		if err != nil {
			return nil, err
		}
		relatedOrder, err := workflowTaskBoardOrder(biz.WorkflowTaskBoardSortSmart, lane)
		if err != nil {
			return nil, err
		}
		rows, err := related.Order(relatedOrder...).Limit(limit).Offset(view.Offset).All(ctx)
		if err != nil {
			return nil, err
		}
		for _, row := range rows {
			page.Rows = append(page.Rows, biz.WorkflowTaskDocumentRow{Task: entWorkflowTaskToBiz(row), Count: 1})
		}
	}
	tasks := make([]*biz.WorkflowTask, 0, len(page.Rows))
	for _, row := range page.Rows {
		tasks = append(tasks, row.Task)
	}
	if err := hydrateWorkflowTaskDisplayContexts(ctx, client, tasks); err != nil {
		return nil, err
	}
	return page, nil
}
