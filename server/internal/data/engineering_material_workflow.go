package data

import (
	"context"
	"strings"
	"time"

	"entgo.io/ent/dialect"
	"entgo.io/ent/dialect/sql"
	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/engineeringmaterialrequest"
	"server/internal/data/model/ent/workflowtask"
	"server/internal/data/model/ent/workflowtaskevent"
)

func (r *salesOrderRepo) GetEngineeringMaterialRequestByID(ctx context.Context, orderID, requestID int) (*biz.EngineeringMaterialRequest, error) {
	snapshot, err := beginClientReadSnapshot(ctx, r.data)
	if err != nil {
		return nil, err
	}
	defer snapshot.Rollback()
	row, err := snapshot.client.EngineeringMaterialRequest.Query().Where(engineeringmaterialrequest.ID(requestID), engineeringmaterialrequest.SalesOrderID(orderID)).Only(ctx)
	if ent.IsNotFound(err) {
		return nil, biz.ErrMaterialRequestNotFound
	}
	if err != nil {
		return nil, err
	}
	result, err := loadEngineeringMaterialRequest(ctx, snapshot.client, row)
	if err != nil {
		return nil, err
	}
	if err := snapshot.Commit(); err != nil {
		return nil, err
	}
	return result, nil
}

func ensureEngineeringMaterialTask(ctx context.Context, client *ent.Client, request *biz.EngineeringMaterialRequest, actorID int) (*biz.WorkflowTask, error) {
	if request.Status == biz.MaterialRequestApproved {
		return nil, nil
	}
	task, err := biz.BuildEngineeringMaterialTask(request)
	if err != nil {
		return nil, err
	}
	current, _, err := ensureSourceWorkflowTaskRecordWithClient(ctx, client, task, actorID)
	return current, err
}

func (r *salesOrderRepo) getEngineeringMaterialTask(ctx context.Context, client *ent.Client, request *biz.EngineeringMaterialRequest, group string) (*biz.WorkflowTask, error) {
	if !biz.IsEngineeringMaterialTaskGroup(group) {
		return nil, biz.ErrBadParam
	}
	query := client.WorkflowTask.Query().Where(workflowtask.TaskCode(biz.WorkflowSourceTaskCode(group, request.ID)))
	if r.data.sqlDialect == dialect.Postgres {
		query.Where(func(s *sql.Selector) { s.ForUpdate() })
	}
	row, err := query.Only(ctx)
	if ent.IsNotFound(err) {
		return nil, biz.ErrMaterialRequestConflict
	}
	if err != nil {
		return nil, err
	}
	// Approval uses the frozen source and task identity. The creation intent is
	// historical evidence; later changes to display text must not recreate it.
	task := entWorkflowTaskToBiz(row)
	if !biz.IsTrustedEngineeringMaterialTask(task) || task.TaskGroup != group || task.SourceID != request.ID ||
		!sameOptionalString(task.SourceNo, &request.OrderNo) || workflowPayloadInt(task.Payload, "sales_order_id") != request.SalesOrderID {
		return nil, biz.ErrMaterialRequestConflict
	}
	return task, nil
}

func (r *salesOrderRepo) requireEngineeringMaterialTask(ctx context.Context, client *ent.Client, request *biz.EngineeringMaterialRequest, actorID, taskID, expectedVersion int) (*biz.WorkflowTask, error) {
	task, err := r.getEngineeringMaterialTask(ctx, client, request, biz.EngineeringMaterialTaskGroup(request.Status))
	if err != nil {
		return nil, err
	}
	if task.TaskStatusKey != "ready" ||
		(taskID > 0 && (taskID != task.ID || expectedVersion != task.Version)) {
		return nil, biz.ErrMaterialRequestConflict
	}
	if task.AssigneeID != nil && *task.AssigneeID != actorID {
		return nil, biz.ErrForbidden
	}
	return task, nil
}

func (r *salesOrderRepo) verifyEngineeringMaterialFinanceReplay(ctx context.Context, client *ent.Client, request *biz.EngineeringMaterialRequest, in *biz.EngineeringMaterialReview) error {
	if in.ExpectedVersion != request.Version-1 || request.FinanceReviewedBy == nil || *request.FinanceReviewedBy != in.ActorID ||
		!sameOptionalString(request.FinanceReviewNote, in.Note) {
		return biz.ErrMaterialRequestConflict
	}
	task, err := r.getEngineeringMaterialTask(ctx, client, request, biz.WorkflowMaterialFinanceReviewGroup)
	if err != nil {
		return err
	}
	if task.TaskStatusKey != "done" || (in.WorkflowTaskID > 0 && in.WorkflowTaskID != task.ID) {
		return biz.ErrMaterialRequestConflict
	}
	completion, err := client.WorkflowTaskEvent.Query().Where(
		workflowtaskevent.TaskID(task.ID),
		workflowtaskevent.EventType("status_changed"),
		workflowtaskevent.FromStatusKey("ready"),
		workflowtaskevent.ToStatusKey("done"),
		workflowtaskevent.ActorID(in.ActorID),
	).Only(ctx)
	if ent.IsNotFound(err) || ent.IsNotSingular(err) {
		return biz.ErrMaterialRequestConflict
	}
	if err != nil {
		return err
	}
	if completion.TaskVersion == nil || *completion.TaskVersion <= 1 || *completion.TaskVersion > task.Version ||
		(in.WorkflowTaskID > 0 && in.ExpectedTaskVersion != *completion.TaskVersion-1) ||
		!sameOptionalString(completion.Reason, in.Note) ||
		completion.Payload["source_task_contract"] != biz.WorkflowSourceTaskContractV1 ||
		completion.Payload["source_action"] != "engineering_material_request.done" ||
		workflowPayloadInt(completion.Payload, "engineering_material_request_id") != request.ID {
		return biz.ErrMaterialRequestConflict
	}
	return nil
}

func settleEngineeringMaterialTask(ctx context.Context, client *ent.Client, task *biz.WorkflowTask, status string, actorID int, reason *string) error {
	if task == nil || !biz.IsTrustedEngineeringMaterialTask(task) || !biz.IsTerminalWorkflowTaskStatus(status) {
		return biz.ErrBadParam
	}
	update := client.WorkflowTask.Update().Where(workflowtask.ID(task.ID), workflowtask.Version(task.Version), workflowtask.TaskStatusKey(task.TaskStatusKey)).
		SetTaskStatusKey(status).SetCompletedAt(time.Now()).SetUpdatedBy(actorID).AddVersion(1)
	if status == "rejected" || status == "withdrawn" {
		update.SetNillableBlockedReason(reason)
	} else {
		update.ClearBlockedReason()
	}
	count, err := update.Save(ctx)
	if err != nil {
		return err
	}
	if count != 1 {
		return biz.ErrMaterialRequestConflict
	}
	_, err = client.WorkflowTaskEvent.Create().SetTaskID(task.ID).SetTaskVersion(task.Version + 1).
		SetEventType("status_changed").SetFromStatusKey(task.TaskStatusKey).SetToStatusKey(status).
		SetActorID(actorID).SetNillableReason(reason).
		SetPayload(map[string]any{"source_task_contract": biz.WorkflowSourceTaskContractV1, "source_action": "engineering_material_request." + status, "engineering_material_request_id": task.SourceID}).Save(ctx)
	return err
}

func (r *salesOrderRepo) settleMaterialRevisionForResubmit(ctx context.Context, client *ent.Client, orderID, actorID, taskID, expectedVersion int) error {
	previous, err := client.EngineeringMaterialRequest.Query().Where(engineeringmaterialrequest.SalesOrderID(orderID), engineeringmaterialrequest.Status(biz.MaterialRequestRejected)).Order(ent.Desc(engineeringmaterialrequest.FieldID)).First(ctx)
	if ent.IsNotFound(err) {
		if taskID > 0 {
			return biz.ErrMaterialRequestConflict
		}
		return nil
	}
	if err != nil {
		return err
	}
	request, err := loadEngineeringMaterialRequest(ctx, client, previous)
	if err != nil {
		return err
	}
	task, err := r.requireEngineeringMaterialTask(ctx, client, request, actorID, taskID, expectedVersion)
	if err != nil {
		return err
	}
	return settleEngineeringMaterialTask(ctx, client, task, "done", actorID, nil)
}

func withdrawEngineeringMaterialTasks(ctx context.Context, client *ent.Client, orderID, actorID int, reason string) error {
	requestIDs, err := client.EngineeringMaterialRequest.Query().Where(engineeringmaterialrequest.SalesOrderID(orderID)).IDs(ctx)
	if err != nil || len(requestIDs) == 0 {
		return err
	}
	rows, err := client.WorkflowTask.Query().Where(
		workflowtask.SourceType(biz.WorkflowMaterialRequestSourceType),
		workflowtask.SourceIDIn(requestIDs...),
		workflowtask.TaskGroupIn(biz.WorkflowMaterialBossReviewGroup, biz.WorkflowMaterialFinanceReviewGroup, biz.WorkflowMaterialRevisionGroup),
		workflowtask.TaskStatusKeyIn("ready", "blocked"),
	).All(ctx)
	if err != nil {
		return err
	}
	if strings.TrimSpace(reason) == "" {
		reason = "销售订单已结束"
	}
	for _, row := range rows {
		if err := settleEngineeringMaterialTask(ctx, client, entWorkflowTaskToBiz(row), "withdrawn", actorID, &reason); err != nil {
			return err
		}
	}
	return nil
}
