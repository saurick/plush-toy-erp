package data

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"server/internal/biz"
	corevalue "server/internal/core/value"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/adminuser"
	"server/internal/data/model/ent/adminuserrole"
	"server/internal/data/model/ent/permission"
	"server/internal/data/model/ent/predicate"
	"server/internal/data/model/ent/processinstance"
	"server/internal/data/model/ent/processnodeinstance"
	"server/internal/data/model/ent/role"
	"server/internal/data/model/ent/rolepermission"
	"server/internal/data/model/ent/workflowbusinessstate"
	"server/internal/data/model/ent/workflowtask"
	"server/internal/data/model/ent/workflowtaskevent"

	"entgo.io/ent/dialect"
	entsql "entgo.io/ent/dialect/sql"
	"github.com/go-kratos/kratos/v2/log"
)

type workflowRepo struct {
	data *Data
	log  *log.Helper
}

const workflowTaskMutationResultContractV1 = "workflow.task-mutation-result/v1"

type workflowTaskMutationResultEnvelopeV1 struct {
	Contract string                            `json:"contract"`
	Task     *workflowTaskMutationResultTaskV1 `json:"task"`
}

type workflowTaskMutationResultTaskV1 struct {
	ID                    int            `json:"id"`
	TaskNo                string         `json:"task_no,omitempty"`
	TaskCode              string         `json:"task_code"`
	TaskGroup             string         `json:"task_group"`
	TaskName              string         `json:"task_name"`
	SourceType            string         `json:"source_type"`
	SourceID              int            `json:"source_id"`
	SourceNo              *string        `json:"source_no,omitempty"`
	BusinessStatusKey     *string        `json:"business_status_key,omitempty"`
	TaskStatusKey         string         `json:"task_status_key"`
	OwnerRoleKey          string         `json:"owner_role_key"`
	OwnerPoolKey          *string        `json:"owner_pool_key,omitempty"`
	RequiredCapabilityKey *string        `json:"required_capability_key,omitempty"`
	ConfigRevision        *string        `json:"config_revision,omitempty"`
	ProcessInstanceID     *int           `json:"process_instance_id,omitempty"`
	ProcessNodeInstanceID *int           `json:"process_node_instance_id,omitempty"`
	AssigneeID            *int           `json:"assignee_id,omitempty"`
	Priority              int16          `json:"priority"`
	BlockedReason         *string        `json:"blocked_reason,omitempty"`
	CriticalPath          bool           `json:"critical_path"`
	UrgeCount             int            `json:"urge_count"`
	LastUrgedAt           *time.Time     `json:"last_urged_at,omitempty"`
	LastUrgedBy           *int           `json:"last_urged_by,omitempty"`
	LastUrgedByRoleKey    *string        `json:"last_urged_by_role_key,omitempty"`
	EscalatedAt           *time.Time     `json:"escalated_at,omitempty"`
	EscalateTargetRoleKey *string        `json:"escalate_target_role_key,omitempty"`
	DueAt                 *time.Time     `json:"due_at,omitempty"`
	CompletedAt           *time.Time     `json:"completed_at,omitempty"`
	Payload               map[string]any `json:"payload"`
	Version               int            `json:"version"`
	CreatedBy             *int           `json:"created_by,omitempty"`
	UpdatedBy             *int           `json:"updated_by,omitempty"`
	CreatedAt             time.Time      `json:"created_at"`
	UpdatedAt             time.Time      `json:"updated_at"`
}

func NewWorkflowRepo(d *Data, logger log.Logger) *workflowRepo {
	return &workflowRepo{
		data: d,
		log:  log.NewHelper(log.With(logger, "module", "data.workflow_repo")),
	}
}

var _ biz.WorkflowRepo = (*workflowRepo)(nil)
var _ biz.ProcessLinkedWorkflowTaskSettlementCandidateRepo = (*workflowRepo)(nil)

func (r *workflowRepo) GetWorkflowTask(ctx context.Context, id int) (*biz.WorkflowTask, error) {
	row, err := r.data.postgres.WorkflowTask.Get(ctx, id)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrWorkflowTaskNotFound
		}
		return nil, err
	}
	task := entWorkflowTaskToBiz(row)
	if err := hydrateWorkflowTaskDisplayContexts(ctx, r.data.postgres, []*biz.WorkflowTask{task}); err != nil {
		return nil, err
	}
	return task, nil
}

func (r *workflowRepo) GetWorkflowTaskByTaskCode(ctx context.Context, taskCode string) (*biz.WorkflowTask, error) {
	taskCode = strings.TrimSpace(taskCode)
	if taskCode == "" {
		return nil, biz.ErrBadParam
	}
	row, err := r.data.postgres.WorkflowTask.Query().
		Where(workflowtask.TaskCode(taskCode)).
		Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrWorkflowTaskNotFound
		}
		return nil, err
	}
	return entWorkflowTaskToBiz(row), nil
}

func (r *workflowRepo) ListPendingLinkedWorkflowTaskSettlements(ctx context.Context, afterWorkflowTaskID int, limit int) ([]*biz.WorkflowTask, error) {
	if r == nil || r.data == nil || r.data.postgres == nil || afterWorkflowTaskID < 0 || limit < 1 || limit > biz.ProcessLinkedWorkflowTaskReconcileMaxLimit {
		return nil, biz.ErrBadParam
	}
	rows, err := r.data.postgres.WorkflowTask.Query().
		Where(
			workflowtask.IDGT(afterWorkflowTaskID),
			workflowtask.TaskStatusKeyIn("done", "rejected"),
			workflowtask.ProcessInstanceIDNotNil(),
			workflowtask.ProcessNodeInstanceIDNotNil(),
			workflowtask.UpdatedByNotNil(),
			workflowtask.HasProcessInstanceWith(processinstance.StatusEQ(biz.ProcessStatusActive)),
			workflowtask.HasProcessNodeInstanceWith(
				processnodeinstance.NodeTypeIn(biz.ProcessNodeTypeHumanTask, biz.ProcessNodeTypeApproval),
				processnodeinstance.Or(
					processnodeinstance.Status(biz.ProcessNodeStatusActive),
					processnodeinstance.And(
						processnodeinstance.Status(biz.ProcessNodeStatusCompleted),
						processnodeinstance.RoutingCompletedAtIsNil(),
					),
				),
			),
		).
		Order(ent.Asc(workflowtask.FieldID)).
		Limit(limit).
		All(ctx)
	if err != nil {
		return nil, err
	}
	tasks := make([]*biz.WorkflowTask, 0, len(rows))
	for _, row := range rows {
		tasks = append(tasks, entWorkflowTaskToBiz(row))
	}
	return tasks, nil
}

func (r *workflowRepo) ListWorkflowTaskEvents(ctx context.Context, taskID int, limit int, beforeEventID int) ([]*biz.WorkflowTaskEvent, error) {
	if r == nil || r.data == nil || r.data.postgres == nil || taskID <= 0 || limit < 1 || limit > biz.WorkflowTaskEventPageMaxLimit+1 || beforeEventID < 0 {
		return nil, biz.ErrBadParam
	}
	query := r.data.postgres.WorkflowTaskEvent.Query().Where(workflowtaskevent.TaskID(taskID))
	if beforeEventID > 0 {
		query = query.Where(workflowtaskevent.IDLT(beforeEventID))
	}
	rows, err := query.
		Order(ent.Desc(workflowtaskevent.FieldID)).
		Limit(limit).
		All(ctx)
	if err != nil {
		return nil, err
	}
	actorIDs := make(map[int]struct{})
	for _, row := range rows {
		if row.ActorID != nil && *row.ActorID > 0 {
			actorIDs[*row.ActorID] = struct{}{}
		}
	}
	adminByID := make(map[int]*ent.AdminUser, len(actorIDs))
	if len(actorIDs) > 0 {
		ids := make([]int, 0, len(actorIDs))
		for actorID := range actorIDs {
			ids = append(ids, actorID)
		}
		admins, adminErr := r.data.postgres.AdminUser.Query().
			Select(adminuser.FieldID, adminuser.FieldUsername, adminuser.FieldDisplayName).
			Where(adminuser.IDIn(ids...)).
			All(ctx)
		if adminErr != nil {
			return nil, adminErr
		}
		for _, admin := range admins {
			if admin != nil {
				adminByID[admin.ID] = admin
			}
		}
	}
	events := make([]*biz.WorkflowTaskEvent, 0, len(rows))
	for _, row := range rows {
		actorUsername := ""
		actorDisplayName := ""
		if row.ActorID != nil {
			if actor := adminByID[*row.ActorID]; actor != nil {
				actorUsername = strings.TrimSpace(actor.Username)
				actorDisplayName = strings.TrimSpace(stringValue(actor.DisplayName))
			}
		}
		events = append(events, &biz.WorkflowTaskEvent{
			ID: row.ID, TaskID: row.TaskID, TaskVersion: row.TaskVersion,
			EventType: row.EventType, FromStatusKey: row.FromStatusKey, ToStatusKey: row.ToStatusKey,
			ActorRoleKey: row.ActorRoleKey, ActorID: row.ActorID,
			ActorUsername: actorUsername, ActorDisplayName: actorDisplayName, Reason: row.Reason,
			Payload: copyWorkflowPayload(row.Payload), CreatedAt: row.CreatedAt,
		})
	}
	return events, nil
}

func (r *workflowRepo) ResolveWorkflowTaskMutation(
	ctx context.Context,
	taskID int,
	idempotencyKey string,
	intentHash string,
	commandKey string,
	actorID int,
) (*biz.WorkflowTask, bool, error) {
	idempotencyKey = strings.TrimSpace(idempotencyKey)
	intentHash = strings.TrimSpace(intentHash)
	commandKey = strings.TrimSpace(commandKey)
	if taskID <= 0 || idempotencyKey == "" || !workflowTaskIntentHashValid(intentHash) || commandKey == "" || actorID <= 0 {
		return nil, false, biz.ErrBadParam
	}
	event, err := r.data.postgres.WorkflowTaskEvent.Query().
		Where(
			workflowtaskevent.TaskID(taskID),
			workflowtaskevent.IdempotencyKey(idempotencyKey),
		).
		Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, false, nil
		}
		return nil, false, err
	}
	return workflowTaskReceiptWithNumber(ctx, r.data.postgres, event, intentHash, commandKey, actorID)
}

func workflowTaskListQuery(client *ent.Client, filter biz.WorkflowTaskFilter) *ent.WorkflowTaskQuery {
	query := client.WorkflowTask.Query()
	if filter.VisibilityScope != nil {
		query = query.Where(workflowTaskRevisionVisibilityPredicate(filter.VisibilityScope, filter.OwnerRoleKey))
	} else if scopePredicate := workflowTaskVisibilityPredicate(filter); scopePredicate != nil {
		query = query.Where(scopePredicate)
	} else if filter.OwnerRoleKey != "" {
		query = query.Where(workflowtask.OwnerRoleKey(filter.OwnerRoleKey))
	}
	if filter.Keyword != "" {
		query = query.Where(workflowTaskKeywordPredicate(filter.Keyword))
	}
	if filter.TaskStatusKey != "" {
		query = query.Where(workflowtask.TaskStatusKey(filter.TaskStatusKey))
	}
	if filter.TaskGroup != "" {
		query = query.Where(workflowtask.TaskGroup(filter.TaskGroup))
	}
	if filter.SourceType != "" {
		query = query.Where(workflowtask.SourceType(filter.SourceType))
	}
	if filter.SourceID > 0 {
		query = query.Where(workflowtask.SourceID(filter.SourceID))
	}
	if filter.DueFrom != nil {
		query = query.Where(workflowtask.DueAtGTE(*filter.DueFrom))
	}
	if filter.DueTo != nil {
		query = query.Where(workflowtask.DueAtLTE(*filter.DueTo))
	}

	return query
}

func (r *workflowRepo) ListWorkflowTasks(ctx context.Context, filter biz.WorkflowTaskFilter) ([]*biz.WorkflowTask, int, error) {
	var items []*biz.WorkflowTask
	var total int
	err := r.readWorkflowSnapshot(ctx, filter.Keyword, func(client *ent.Client) error {
		var err error
		items, total, err = loadWorkflowTasks(ctx, client, filter)
		return err
	})
	return items, total, err
}

func loadWorkflowTasks(ctx context.Context, client *ent.Client, filter biz.WorkflowTaskFilter) ([]*biz.WorkflowTask, int, error) {
	query := workflowTaskListQuery(client, filter)
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}

	rows, err := query.
		Order(ent.Desc(workflowtask.FieldID)).
		Limit(filter.Limit).
		Offset(filter.Offset).
		All(ctx)
	if err != nil {
		return nil, 0, err
	}

	out := make([]*biz.WorkflowTask, 0, len(rows))
	for _, row := range rows {
		out = append(out, entWorkflowTaskToBiz(row))
	}
	if err := hydrateWorkflowTaskDisplayContexts(ctx, client, out); err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

func workflowTaskVisibilityPredicate(filter biz.WorkflowTaskFilter) predicate.WorkflowTask {
	visible := make([]predicate.WorkflowTask, 0, 2)
	if filter.OwnerRoleKey != "" {
		for _, roleKey := range filter.VisibleOwnerRoleKeys {
			if roleKey == filter.OwnerRoleKey {
				visible = append(visible, workflowtask.OwnerRoleKey(filter.OwnerRoleKey))
				break
			}
		}
	} else if len(filter.VisibleOwnerRoleKeys) > 0 {
		visible = append(visible, workflowtask.OwnerRoleKeyIn(filter.VisibleOwnerRoleKeys...))
	}
	if filter.VisibleAssigneeID != nil && *filter.VisibleAssigneeID > 0 {
		assigned := workflowtask.AssigneeID(*filter.VisibleAssigneeID)
		if filter.OwnerRoleKey != "" {
			assigned = workflowtask.And(assigned, workflowtask.OwnerRoleKey(filter.OwnerRoleKey))
		}
		visible = append(visible, assigned)
	}
	switch len(visible) {
	case 0:
		return nil
	case 1:
		return visible[0]
	default:
		return workflowtask.Or(visible...)
	}
}

func (r *workflowRepo) CreateWorkflowTask(ctx context.Context, in *biz.WorkflowTaskCreate, actorID int) (*biz.WorkflowTask, error) {
	if in == nil || in.TaskStatusKey != strings.TrimSpace(in.TaskStatusKey) ||
		!biz.IsCreatableWorkflowTaskState(in.TaskStatusKey) || in.BlockedReason != nil {
		return nil, biz.ErrBadParam
	}
	publicCreate := strings.TrimSpace(in.IdempotencyKey) != ""
	if publicCreate && (actorID <= 0 || in.IdempotencyKey != strings.TrimSpace(in.IdempotencyKey) ||
		!workflowTaskIntentHashValid(in.IntentHash)) {
		return nil, biz.ErrBadParam
	}
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	if publicCreate {
		if replayed, found, err := resolveWorkflowTaskCreateInTx(ctx, tx, actorID, in.IdempotencyKey, in.IntentHash); err != nil || found {
			return replayed, err
		}
	}
	if in.TaskGroup == biz.WorkflowFollowupTaskGroup {
		if err := r.prepareWorkflowFollowupInTx(ctx, tx, in); err != nil {
			return nil, err
		}
	}
	if err := validateWorkflowTaskProcessAnchors(
		ctx,
		tx.Client(),
		in.ProcessInstanceID,
		in.ProcessNodeInstanceID,
	); err != nil {
		return nil, err
	}

	builder := tx.WorkflowTask.Create().
		SetTaskCode(in.TaskCode).
		SetTaskGroup(in.TaskGroup).
		SetTaskName(in.TaskName).
		SetNillableSourceNo(in.SourceNo).
		SetNillableBusinessStatusKey(in.BusinessStatusKey).
		SetTaskStatusKey(in.TaskStatusKey).
		SetOwnerRoleKey(in.OwnerRoleKey).
		SetNillableOwnerPoolKey(in.OwnerPoolKey).
		SetNillableRequiredCapabilityKey(in.RequiredCapabilityKey).
		SetNillableConfigRevision(in.ConfigRevision).
		SetNillableProcessInstanceID(in.ProcessInstanceID).
		SetNillableProcessNodeInstanceID(in.ProcessNodeInstanceID).
		SetNillableAssigneeID(in.AssigneeID).
		SetPriority(in.Priority).
		SetNillableBlockedReason(in.BlockedReason).
		SetCriticalPath(in.CriticalPath).
		SetNillableDueAt(in.DueAt).
		SetPayload(in.Payload)
	if in.SourceType != "" {
		builder.SetSourceType(in.SourceType).SetSourceID(in.SourceID)
	}
	if actorID > 0 {
		builder.SetCreatedBy(actorID).SetUpdatedBy(actorID)
	}
	if publicCreate {
		builder.SetCreateIdempotencyKey(in.IdempotencyKey).SetCreateIntentHash(in.IntentHash)
	}

	row, err := builder.Save(ctx)
	if err != nil {
		if ent.IsConstraintError(err) {
			if publicCreate {
				_ = tx.Rollback()
				tx = nil
				if replayed, found, replayErr := r.resolveWorkflowTaskCreate(ctx, actorID, in.IdempotencyKey, in.IntentHash); replayErr != nil || found {
					return replayed, replayErr
				}
			}
			return nil, biz.ErrWorkflowTaskExists
		}
		return nil, err
	}

	eventBuilder := tx.WorkflowTaskEvent.Create().
		SetTaskID(row.ID).
		SetTaskVersion(row.Version).
		SetEventType("created").
		SetToStatusKey(in.TaskStatusKey).
		SetPayload(map[string]any{})
	if actorID > 0 {
		eventBuilder.SetActorID(actorID)
	}
	if role := biz.WorkflowInitiatorRoleKey(ctx, actorID); role != "" {
		eventBuilder.SetActorRoleKey(role)
	}
	if publicCreate {
		mutationResult, resultErr := workflowTaskMutationResultMap(entWorkflowTaskToBiz(row))
		if resultErr != nil {
			return nil, resultErr
		}
		eventBuilder.
			SetCommandKey("create_task").
			SetIdempotencyKey(in.IdempotencyKey).
			SetIntentHash(in.IntentHash).
			SetMutationResult(mutationResult)
	}
	if _, err := eventBuilder.Save(ctx); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entWorkflowTaskToBiz(row), nil
}

func resolveWorkflowTaskCreateInTx(
	ctx context.Context,
	tx *ent.Tx,
	actorID int,
	idempotencyKey string,
	intentHash string,
) (*biz.WorkflowTask, bool, error) {
	row, err := tx.WorkflowTask.Query().Where(
		workflowtask.CreatedBy(actorID),
		workflowtask.CreateIdempotencyKey(idempotencyKey),
	).Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, false, nil
		}
		return nil, false, err
	}
	if row.CreateIntentHash == nil || *row.CreateIntentHash != intentHash {
		return nil, false, biz.ErrIdempotencyConflict
	}
	event, err := tx.WorkflowTaskEvent.Query().Where(
		workflowtaskevent.TaskID(row.ID),
		workflowtaskevent.EventType("created"),
	).Only(ctx)
	if err != nil {
		return nil, false, err
	}
	return workflowTaskReceiptWithNumber(ctx, tx.Client(), event, intentHash, "create_task", actorID)
}

func (r *workflowRepo) resolveWorkflowTaskCreate(
	ctx context.Context,
	actorID int,
	idempotencyKey string,
	intentHash string,
) (*biz.WorkflowTask, bool, error) {
	row, err := r.data.postgres.WorkflowTask.Query().Where(
		workflowtask.CreatedBy(actorID),
		workflowtask.CreateIdempotencyKey(idempotencyKey),
	).Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, false, nil
		}
		return nil, false, err
	}
	if row.CreateIntentHash == nil || *row.CreateIntentHash != intentHash {
		return nil, false, biz.ErrIdempotencyConflict
	}
	event, err := r.data.postgres.WorkflowTaskEvent.Query().Where(
		workflowtaskevent.TaskID(row.ID),
		workflowtaskevent.EventType("created"),
	).Only(ctx)
	if err != nil {
		return nil, false, err
	}
	return workflowTaskReceiptWithNumber(ctx, r.data.postgres, event, intentHash, "create_task", actorID)
}

func (r *workflowRepo) UpdateWorkflowTaskStatus(ctx context.Context, in *biz.WorkflowTaskStatusUpdate, actorID int, actorRoleKey string) (*biz.WorkflowTask, error) {
	if in == nil || in.ID <= 0 || in.ExpectedVersion <= 0 || actorID <= 0 ||
		!workflowTaskMutationIdentityValid(in.CommandKey, in.IdempotencyKey, in.IntentHash) {
		return nil, biz.ErrBadParam
	}
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	if replayed, found, err := resolveWorkflowTaskMutationInTx(ctx, tx, in.ID, in.IdempotencyKey, in.IntentHash, in.CommandKey, actorID); err != nil || found {
		return replayed, err
	}

	current, err := tx.WorkflowTask.Get(ctx, in.ID)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrWorkflowTaskNotFound
		}
		return nil, err
	}
	expectedVersion := in.ExpectedVersion
	if current.Version != expectedVersion {
		return nil, workflowTaskMutationConflict(current.TaskStatusKey)
	}
	if biz.IsTerminalWorkflowTaskStatus(current.TaskStatusKey) {
		return nil, biz.ErrWorkflowTaskSettled
	}
	if !biz.CanTransitionWorkflowTaskStatus(current.TaskStatusKey, in.TaskStatusKey) {
		return nil, biz.ErrBadParam
	}
	if (in.TaskStatusKey == "blocked" || in.TaskStatusKey == "rejected") && strings.TrimSpace(in.Reason) == "" {
		return nil, biz.ErrBadParam
	}
	rejectSchedule := in.TaskStatusKey == "rejected" && biz.IsTrustedProductionSchedulingSourceTask(entWorkflowTaskToBiz(current))
	if rejectSchedule {
		// 与开工、领料、委外发料和收仓共用生产单锁。锁后重查回执，避免并发重试误报。
		if _, err := r.workflowFollowupSource(ctx, tx.Client(), "production_order", current.SourceID, true); err != nil {
			return nil, err
		}
		if replayed, found, err := resolveWorkflowTaskMutationInTx(ctx, tx, in.ID, in.IdempotencyKey, in.IntentHash, in.CommandKey, actorID); err != nil || found {
			return replayed, err
		}
		if err := validateProductionSchedulingRejection(ctx, tx.Client(), current.SourceID); err != nil {
			return nil, err
		}
	}
	resumePreservesBusinessProjection := current.TaskStatusKey == "blocked" && in.TaskStatusKey == "ready"
	if resumePreservesBusinessProjection && (strings.TrimSpace(in.BusinessStatusKey) != "" || in.SideEffects != nil) {
		return nil, biz.ErrBadParam
	}

	now := time.Now()
	update := tx.WorkflowTask.Update().
		Where(
			workflowtask.IDEQ(in.ID),
			workflowtask.VersionEQ(expectedVersion),
			workflowtask.TaskStatusKeyEQ(current.TaskStatusKey),
			workflowtask.TaskStatusKeyNotIn("done", "rejected", "withdrawn"),
		).
		SetTaskStatusKey(in.TaskStatusKey).
		SetPayload(in.Payload).
		AddVersion(1)
	if actorID > 0 {
		update.SetUpdatedBy(actorID)
	}
	// Resuming a collaboration task never invents a previous business phase. The
	// source usecase must move the business projection in a later explicit action.
	if !resumePreservesBusinessProjection && in.BusinessStatusKey != "" {
		update.SetBusinessStatusKey(in.BusinessStatusKey)
	}

	switch in.TaskStatusKey {
	case "done", "rejected":
		update.SetCompletedAt(now)
	}

	switch in.TaskStatusKey {
	case "blocked", "rejected":
		if in.Reason != "" {
			update.SetBlockedReason(in.Reason)
		} else {
			update.ClearBlockedReason()
		}
	default:
		update.ClearBlockedReason()
	}

	updatedCount, err := update.Save(ctx)
	if err != nil {
		return nil, err
	}
	if updatedCount == 0 {
		if replayed, found, replayErr := resolveWorkflowTaskMutationInTx(ctx, tx, in.ID, in.IdempotencyKey, in.IntentHash, in.CommandKey, actorID); replayErr != nil || found {
			return replayed, replayErr
		}
		latest, getErr := tx.WorkflowTask.Get(ctx, in.ID)
		if getErr != nil {
			if ent.IsNotFound(getErr) {
				return nil, biz.ErrWorkflowTaskNotFound
			}
			return nil, getErr
		}
		return nil, workflowTaskMutationConflict(latest.TaskStatusKey)
	}
	if rejectSchedule {
		if err := syncProductionHandoffs(ctx, tx.Client(), current.SourceID, actorID); err != nil {
			return nil, err
		}
	}
	row, err := tx.WorkflowTask.Get(ctx, in.ID)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrWorkflowTaskNotFound
		}
		return nil, err
	}

	resultTask := entWorkflowTaskToBiz(row)
	eventBuilder := tx.WorkflowTaskEvent.Create().
		SetTaskID(row.ID).
		SetTaskVersion(row.Version).
		SetEventType("status_changed").
		SetFromStatusKey(current.TaskStatusKey).
		SetToStatusKey(in.TaskStatusKey).
		SetPayload(in.Payload)
	if actorID > 0 {
		eventBuilder.SetActorID(actorID)
	}
	if actorRoleKey != "" {
		eventBuilder.SetActorRoleKey(actorRoleKey)
	}
	if in.Reason != "" {
		eventBuilder.SetReason(in.Reason)
	}
	mutationResult, resultErr := workflowTaskMutationResultMap(resultTask)
	if resultErr != nil {
		return nil, resultErr
	}
	eventBuilder.
		SetCommandKey(strings.TrimSpace(in.CommandKey)).
		SetIdempotencyKey(strings.TrimSpace(in.IdempotencyKey)).
		SetIntentHash(strings.TrimSpace(in.IntentHash)).
		SetMutationResult(mutationResult)
	if _, err := eventBuilder.Save(ctx); err != nil {
		return nil, err
	}

	if effects := in.SideEffects; effects != nil {
		if effects.BusinessState != nil {
			if _, err := upsertWorkflowBusinessStateInTx(ctx, tx, effects.BusinessState); err != nil {
				return nil, err
			}
		}
		if effects.DerivedTask != nil {
			eventPayload := map[string]any{
				"derived_from_task_id": effects.DerivedFromTaskID,
				"workflow_rule_key":    effects.WorkflowRuleKey,
			}
			if _, _, err := ensureActiveWorkflowTaskInTx(ctx, tx, effects.DerivedTask, actorID, actorRoleKey, eventPayload, effects.RefreshExistingDerivedTaskPayload); err != nil {
				return nil, err
			}
		}
	}
	if in.AuditEvent != nil {
		if err := createRuntimeAuditEventInTx(ctx, tx, in.AuditEvent); err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return resultTask, nil
}

func (r *workflowRepo) UrgeWorkflowTask(ctx context.Context, in *biz.WorkflowTaskUrge, actorID int, actorRoleKey string) (*biz.WorkflowTask, error) {
	if in == nil || in.ID <= 0 || in.ExpectedVersion <= 0 || actorID <= 0 ||
		!workflowTaskMutationIdentityValid(in.CommandKey, in.IdempotencyKey, in.IntentHash) {
		return nil, biz.ErrBadParam
	}
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	if replayed, found, err := resolveWorkflowTaskMutationInTx(ctx, tx, in.ID, in.IdempotencyKey, in.IntentHash, in.CommandKey, actorID); err != nil || found {
		return replayed, err
	}

	current, err := tx.WorkflowTask.Get(ctx, in.ID)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrWorkflowTaskNotFound
		}
		return nil, err
	}
	expectedVersion := in.ExpectedVersion
	if current.Version != expectedVersion {
		return nil, workflowTaskMutationConflict(current.TaskStatusKey)
	}

	now := time.Now()
	nextPayload := copyWorkflowPayload(current.Payload)
	for key, value := range in.Payload {
		nextPayload[key] = value
	}
	urgeCount := current.UrgeCount + 1
	trimmedActorRoleKey := biz.NormalizeRoleKey(actorRoleKey)
	targetRoleKey := workflowEscalationTarget(in.Action)

	nextPayload["urged"] = true
	nextPayload["urge_count"] = urgeCount
	nextPayload["last_urge_at"] = now.Unix()
	nextPayload["last_urge_reason"] = in.Reason
	nextPayload["last_urge_action"] = in.Action
	nextPayload["last_urge_actor_role_key"] = trimmedActorRoleKey
	nextPayload["notification_type"] = "task_urged"
	nextPayload["alert_type"] = "urged_task"

	if targetRoleKey != "" {
		nextPayload["escalated"] = true
		nextPayload["escalate_target_role_key"] = targetRoleKey
		nextPayload["notification_type"] = "urgent_escalation"
		nextPayload["alert_type"] = "urgent_escalation"
	}

	update := tx.WorkflowTask.Update().
		Where(
			workflowtask.IDEQ(in.ID),
			workflowtask.VersionEQ(expectedVersion),
			workflowtask.TaskStatusKeyEQ(current.TaskStatusKey),
			workflowtask.TaskStatusKeyNotIn("done", "rejected", "withdrawn"),
		).
		SetPayload(nextPayload).
		AddUrgeCount(1).
		SetLastUrgedAt(now).
		SetLastUrgedBy(actorID).
		AddVersion(1)
	if trimmedActorRoleKey != "" {
		update.SetLastUrgedByRoleKey(trimmedActorRoleKey)
	} else {
		update.ClearLastUrgedByRoleKey()
	}
	if targetRoleKey != "" {
		update.SetEscalatedAt(now).SetEscalateTargetRoleKey(targetRoleKey)
	}
	if actorID > 0 {
		update.SetUpdatedBy(actorID)
	}

	updatedCount, err := update.Save(ctx)
	if err != nil {
		return nil, err
	}
	if updatedCount == 0 {
		if replayed, found, replayErr := resolveWorkflowTaskMutationInTx(ctx, tx, in.ID, in.IdempotencyKey, in.IntentHash, in.CommandKey, actorID); replayErr != nil || found {
			return replayed, replayErr
		}
		latest, getErr := tx.WorkflowTask.Get(ctx, in.ID)
		if getErr != nil {
			if ent.IsNotFound(getErr) {
				return nil, biz.ErrWorkflowTaskNotFound
			}
			return nil, getErr
		}
		return nil, workflowTaskMutationConflict(latest.TaskStatusKey)
	}
	row, err := tx.WorkflowTask.Get(ctx, in.ID)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrWorkflowTaskNotFound
		}
		return nil, err
	}

	resultTask := entWorkflowTaskToBiz(row)
	eventPayload := copyWorkflowPayload(nextPayload)
	eventPayload["action"] = in.Action
	eventPayload["urge_count"] = urgeCount

	eventBuilder := tx.WorkflowTaskEvent.Create().
		SetTaskID(row.ID).
		SetTaskVersion(row.Version).
		SetEventType(in.Action).
		SetFromStatusKey(current.TaskStatusKey).
		SetToStatusKey(current.TaskStatusKey).
		SetReason(in.Reason).
		SetPayload(eventPayload)
	if actorID > 0 {
		eventBuilder.SetActorID(actorID)
	}
	if trimmedActorRoleKey != "" {
		eventBuilder.SetActorRoleKey(trimmedActorRoleKey)
	}
	mutationResult, resultErr := workflowTaskMutationResultMap(resultTask)
	if resultErr != nil {
		return nil, resultErr
	}
	eventBuilder.
		SetCommandKey(strings.TrimSpace(in.CommandKey)).
		SetIdempotencyKey(strings.TrimSpace(in.IdempotencyKey)).
		SetIntentHash(strings.TrimSpace(in.IntentHash)).
		SetMutationResult(mutationResult)
	if _, err := eventBuilder.Save(ctx); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return resultTask, nil
}

func (r *workflowRepo) ReassignWorkflowTask(
	ctx context.Context,
	in *biz.WorkflowTaskAssignment,
	actorID int,
	actorRoleKey string,
) (*biz.WorkflowTask, error) {
	if in == nil ||
		in.ID <= 0 ||
		in.ExpectedVersion <= 0 ||
		actorID <= 0 ||
		!workflowTaskMutationIdentityValid(in.CommandKey, in.IdempotencyKey, in.IntentHash) {
		return nil, biz.ErrBadParam
	}
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	if replayed, found, err := resolveWorkflowTaskMutationInTx(
		ctx,
		tx,
		in.ID,
		in.IdempotencyKey,
		in.IntentHash,
		in.CommandKey,
		actorID,
	); err != nil || found {
		return replayed, err
	}

	if in.TargetAssigneeID != nil {
		if err := r.validateWorkflowAssignmentTargetInTx(ctx, tx, in); err != nil {
			return nil, err
		}
	}

	current, err := tx.WorkflowTask.Get(ctx, in.ID)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrWorkflowTaskNotFound
		}
		return nil, err
	}
	expectedVersion := in.ExpectedVersion
	if current.Version != expectedVersion {
		return nil, workflowTaskMutationConflict(current.TaskStatusKey)
	}
	if biz.IsTerminalWorkflowTaskStatus(current.TaskStatusKey) {
		return nil, biz.ErrWorkflowTaskSettled
	}
	if biz.NormalizeRoleKey(current.OwnerRoleKey) !=
		biz.NormalizeRoleKey(in.RequiredOwnerRoleKey) {
		return nil, biz.ErrWorkflowAssigneeIneligible
	}
	if workflowTaskAssignmentMatchesEnt(current, in) {
		return nil, biz.ErrWorkflowTaskAssignmentNoop
	}

	predicates := []predicate.WorkflowTask{
		workflowtask.IDEQ(in.ID),
		workflowtask.VersionEQ(expectedVersion),
		workflowtask.TaskStatusKeyEQ(current.TaskStatusKey),
		workflowtask.TaskStatusKeyNotIn("done", "rejected", "withdrawn"),
	}
	if current.AssigneeID == nil {
		predicates = append(predicates, workflowtask.AssigneeIDIsNil())
	} else {
		predicates = append(predicates, workflowtask.AssigneeIDEQ(*current.AssigneeID))
	}
	update := tx.WorkflowTask.Update().
		Where(predicates...).
		AddVersion(1).
		SetUpdatedBy(actorID)
	if in.TargetAssigneeID == nil {
		update.ClearAssigneeID()
	} else {
		update.SetAssigneeID(*in.TargetAssigneeID)
	}
	updatedCount, err := update.Save(ctx)
	if err != nil {
		return nil, err
	}
	if updatedCount == 0 {
		if replayed, found, replayErr := resolveWorkflowTaskMutationInTx(
			ctx,
			tx,
			in.ID,
			in.IdempotencyKey,
			in.IntentHash,
			in.CommandKey,
			actorID,
		); replayErr != nil || found {
			return replayed, replayErr
		}
		latest, getErr := tx.WorkflowTask.Get(ctx, in.ID)
		if getErr != nil {
			if ent.IsNotFound(getErr) {
				return nil, biz.ErrWorkflowTaskNotFound
			}
			return nil, getErr
		}
		return nil, workflowTaskMutationConflict(latest.TaskStatusKey)
	}
	row, err := tx.WorkflowTask.Get(ctx, in.ID)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrWorkflowTaskNotFound
		}
		return nil, err
	}

	resultTask := entWorkflowTaskToBiz(row)
	eventType := "reassigned"
	if in.ReleaseToPool {
		eventType = "unassigned"
	}
	eventPayload := map[string]any{
		"action":               eventType,
		"release_to_pool":      in.ReleaseToPool,
		"previous_assignee_id": nullableWorkflowAssigneeID(current.AssigneeID),
		"target_assignee_id":   nullableWorkflowAssigneeID(in.TargetAssigneeID),
	}
	eventBuilder := tx.WorkflowTaskEvent.Create().
		SetTaskID(row.ID).
		SetTaskVersion(row.Version).
		SetEventType(eventType).
		SetFromStatusKey(current.TaskStatusKey).
		SetToStatusKey(current.TaskStatusKey).
		SetReason(in.Reason).
		SetPayload(eventPayload).
		SetActorID(actorID)
	if actorRoleKey = biz.NormalizeRoleKey(actorRoleKey); actorRoleKey != "" {
		eventBuilder.SetActorRoleKey(actorRoleKey)
	}
	mutationResult, resultErr := workflowTaskMutationResultMap(resultTask)
	if resultErr != nil {
		return nil, resultErr
	}
	eventBuilder.
		SetCommandKey(strings.TrimSpace(in.CommandKey)).
		SetIdempotencyKey(strings.TrimSpace(in.IdempotencyKey)).
		SetIntentHash(strings.TrimSpace(in.IntentHash)).
		SetMutationResult(mutationResult)
	if _, err := eventBuilder.Save(ctx); err != nil {
		return nil, err
	}
	if in.AuditEvent != nil {
		if err := createRuntimeAuditEventInTx(ctx, tx, in.AuditEvent); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return resultTask, nil
}

func (r *workflowRepo) validateWorkflowAssignmentTargetInTx(
	ctx context.Context,
	tx *ent.Tx,
	in *biz.WorkflowTaskAssignment,
) error {
	if tx == nil || in == nil || in.TargetAssigneeID == nil || *in.TargetAssigneeID <= 0 {
		return biz.ErrBadParam
	}
	targetID := *in.TargetAssigneeID
	adminQuery := tx.AdminUser.Query().Where(adminuser.ID(targetID))
	if r.data.sqlDialect == dialect.Postgres {
		adminQuery = adminQuery.Where(func(selector *entsql.Selector) {
			selector.ForUpdate()
		})
	}
	target, err := adminQuery.Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return biz.ErrWorkflowAssigneeIneligible
		}
		return err
	}
	if target.Disabled || target.RevokedAt != nil {
		return biz.ErrWorkflowAssigneeIneligible
	}

	assignmentQuery := tx.AdminUserRole.Query().
		Where(adminuserrole.AdminUserID(targetID))
	if r.data.sqlDialect == dialect.Postgres {
		assignmentQuery = assignmentQuery.Where(func(selector *entsql.Selector) {
			selector.ForUpdate()
		})
	}
	assignments, err := assignmentQuery.All(ctx)
	if err != nil {
		return err
	}
	roleIDs := make([]int, 0, len(assignments))
	for _, assignment := range assignments {
		roleIDs = append(roleIDs, assignment.RoleID)
	}
	if len(roleIDs) == 0 {
		return biz.ErrWorkflowAssigneeIneligible
	}
	roleQuery := tx.Role.Query().
		Where(role.IDIn(roleIDs...), role.Disabled(false)).
		Order(role.ByID())
	if r.data.sqlDialect == dialect.Postgres {
		roleQuery = roleQuery.Where(func(selector *entsql.Selector) {
			selector.ForUpdate()
		})
	}
	roles, err := roleQuery.All(ctx)
	if err != nil {
		return err
	}
	requiredOwnerRoleKey := biz.NormalizeRoleKey(in.RequiredOwnerRoleKey)
	activeRoleIDs := make([]int, 0, len(roles))
	ownerRoleIDs := make([]int, 0, 1)
	for _, item := range roles {
		activeRoleIDs = append(activeRoleIDs, item.ID)
		if biz.NormalizeRoleKey(item.RoleKey) == requiredOwnerRoleKey {
			ownerRoleIDs = append(ownerRoleIDs, item.ID)
		}
	}
	if len(ownerRoleIDs) == 0 {
		return biz.ErrWorkflowAssigneeIneligible
	}
	if target.IsSuperAdmin {
		return nil
	}

	rolePermissionQuery := tx.RolePermission.Query().
		Where(rolepermission.RoleIDIn(ownerRoleIDs...))
	if r.data.sqlDialect == dialect.Postgres {
		rolePermissionQuery = rolePermissionQuery.Where(func(selector *entsql.Selector) {
			selector.ForUpdate()
		})
	}
	rolePermissions, err := rolePermissionQuery.All(ctx)
	if err != nil {
		return err
	}
	permissionIDs := make([]int, 0, len(rolePermissions))
	for _, item := range rolePermissions {
		permissionIDs = append(permissionIDs, item.PermissionID)
	}
	if len(permissionIDs) == 0 {
		return biz.ErrWorkflowAssigneeIneligible
	}
	permissionQuery := tx.Permission.Query().
		Where(permission.IDIn(permissionIDs...))
	if r.data.sqlDialect == dialect.Postgres {
		permissionQuery = permissionQuery.Where(func(selector *entsql.Selector) {
			selector.ForUpdate()
		})
	}
	permissions, err := permissionQuery.All(ctx)
	if err != nil {
		return err
	}
	effective := make(map[string]struct{}, len(permissions))
	for _, item := range permissions {
		effective[strings.TrimSpace(item.PermissionKey)] = struct{}{}
	}
	for _, required := range biz.NormalizePermissionKeys(in.RequiredPermissionKeys) {
		if _, ok := effective[required]; !ok {
			return biz.ErrWorkflowAssigneeIneligible
		}
	}
	requiredAccountAll := biz.NormalizePermissionKeys(in.RequiredAccountPermissionAll)
	requiredAccountAny := biz.NormalizePermissionKeys(in.RequiredAccountPermissionAny)
	if len(requiredAccountAll) == 0 && len(requiredAccountAny) == 0 {
		return nil
	}
	accountRolePermissionQuery := tx.RolePermission.Query().
		Where(rolepermission.RoleIDIn(activeRoleIDs...))
	if r.data.sqlDialect == dialect.Postgres {
		accountRolePermissionQuery = accountRolePermissionQuery.Where(func(selector *entsql.Selector) {
			selector.ForUpdate()
		})
	}
	accountRolePermissions, err := accountRolePermissionQuery.All(ctx)
	if err != nil {
		return err
	}
	accountPermissionIDs := make([]int, 0, len(accountRolePermissions))
	for _, item := range accountRolePermissions {
		accountPermissionIDs = append(accountPermissionIDs, item.PermissionID)
	}
	if len(accountPermissionIDs) == 0 {
		return biz.ErrWorkflowAssigneeIneligible
	}
	accountPermissionQuery := tx.Permission.Query().
		Where(permission.IDIn(accountPermissionIDs...))
	if r.data.sqlDialect == dialect.Postgres {
		accountPermissionQuery = accountPermissionQuery.Where(func(selector *entsql.Selector) {
			selector.ForUpdate()
		})
	}
	accountPermissions, err := accountPermissionQuery.All(ctx)
	if err != nil {
		return err
	}
	accountEffective := make(map[string]struct{}, len(accountPermissions))
	for _, item := range accountPermissions {
		accountEffective[strings.TrimSpace(item.PermissionKey)] = struct{}{}
	}
	for _, required := range requiredAccountAll {
		if _, ok := accountEffective[required]; !ok {
			return biz.ErrWorkflowAssigneeIneligible
		}
	}
	if len(requiredAccountAny) > 0 {
		allowed := false
		for _, required := range requiredAccountAny {
			if _, ok := accountEffective[required]; ok {
				allowed = true
				break
			}
		}
		if !allowed {
			return biz.ErrWorkflowAssigneeIneligible
		}
	}
	return nil
}

func workflowTaskAssignmentMatchesEnt(
	current *ent.WorkflowTask,
	in *biz.WorkflowTaskAssignment,
) bool {
	if current == nil || in == nil {
		return false
	}
	if in.ReleaseToPool {
		return current.AssigneeID == nil
	}
	return current.AssigneeID != nil &&
		in.TargetAssigneeID != nil &&
		*current.AssigneeID == *in.TargetAssigneeID
}

func nullableWorkflowAssigneeID(value *int) any {
	if value == nil {
		return nil
	}
	return *value
}

func resolveWorkflowTaskMutationInTx(
	ctx context.Context,
	tx *ent.Tx,
	taskID int,
	idempotencyKey string,
	intentHash string,
	commandKey string,
	actorID int,
) (*biz.WorkflowTask, bool, error) {
	idempotencyKey = strings.TrimSpace(idempotencyKey)
	intentHash = strings.TrimSpace(intentHash)
	commandKey = strings.TrimSpace(commandKey)
	if taskID <= 0 || idempotencyKey == "" || !workflowTaskIntentHashValid(intentHash) || commandKey == "" || actorID <= 0 {
		return nil, false, biz.ErrBadParam
	}
	event, err := tx.WorkflowTaskEvent.Query().
		Where(
			workflowtaskevent.TaskID(taskID),
			workflowtaskevent.IdempotencyKey(idempotencyKey),
		).
		Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, false, nil
		}
		return nil, false, err
	}
	return workflowTaskReceiptWithNumber(ctx, tx.Client(), event, intentHash, commandKey, actorID)
}

// Receipts created before task numbering keep their frozen business result.
// Only the immutable public identity is read from the migrated task record.
func workflowTaskReceiptWithNumber(ctx context.Context, client *ent.Client, event *ent.WorkflowTaskEvent, intentHash, commandKey string, actorID int) (*biz.WorkflowTask, bool, error) {
	task, found, err := workflowTaskMutationReceiptResult(event, intentHash, commandKey, actorID)
	if err != nil || !found || task.TaskNo != "" {
		return task, found, err
	}
	number, err := client.WorkflowTask.Query().Where(workflowtask.IDEQ(task.ID)).Select(workflowtask.FieldTaskNo).String(ctx)
	if err != nil {
		return nil, false, err
	}
	task.TaskNo = number
	if err := corevalue.ValidateWorkflowTaskNumber(number); err != nil {
		return nil, false, err
	}
	return task, true, nil
}

func workflowTaskMutationReceiptResult(event *ent.WorkflowTaskEvent, intentHash string, commandKey string, actorID int) (*biz.WorkflowTask, bool, error) {
	if event == nil || event.TaskVersion == nil || event.IdempotencyKey == nil || event.IntentHash == nil || event.CommandKey == nil ||
		*event.IdempotencyKey != strings.TrimSpace(*event.IdempotencyKey) || strings.TrimSpace(*event.IdempotencyKey) == "" ||
		!workflowTaskIntentHashValid(*event.IntentHash) ||
		strings.TrimSpace(*event.CommandKey) == "" || len(event.MutationResult) == 0 {
		return nil, false, fmt.Errorf("workflow task mutation receipt is incomplete")
	}
	intentHash = strings.TrimSpace(intentHash)
	if !workflowTaskIntentHashValid(intentHash) {
		return nil, false, biz.ErrBadParam
	}
	if *event.IntentHash != intentHash {
		return nil, false, biz.ErrIdempotencyConflict
	}
	commandKey = strings.TrimSpace(commandKey)
	storedCommandKey := *event.CommandKey
	if event.ActorID == nil || *event.ActorID != actorID ||
		storedCommandKey != strings.TrimSpace(storedCommandKey) || storedCommandKey != commandKey || event.ToStatusKey == nil {
		return nil, false, fmt.Errorf("workflow task mutation receipt identity is inconsistent")
	}
	storedStatusKey := *event.ToStatusKey
	if storedStatusKey != strings.TrimSpace(storedStatusKey) || !biz.IsKnownWorkflowTaskState(storedStatusKey) {
		return nil, false, fmt.Errorf("workflow task mutation receipt status is invalid")
	}
	task, err := workflowTaskMutationResultFromMap(event.MutationResult)
	if err != nil {
		return nil, false, err
	}
	if task.ID != event.TaskID || task.Version != *event.TaskVersion || task.TaskStatusKey != storedStatusKey {
		return nil, false, fmt.Errorf("workflow task mutation receipt result does not match event")
	}
	return task, true, nil
}

func workflowTaskMutationIdentityValid(commandKey string, idempotencyKey string, intentHash string) bool {
	commandKey = strings.TrimSpace(commandKey)
	idempotencyKey = strings.TrimSpace(idempotencyKey)
	intentHash = strings.TrimSpace(intentHash)
	return commandKey != "" && idempotencyKey != "" && workflowTaskIntentHashValid(intentHash)
}

func workflowTaskIntentHashValid(intentHash string) bool {
	if len(intentHash) != 64 {
		return false
	}
	for index := range intentHash {
		if (intentHash[index] < '0' || intentHash[index] > '9') &&
			(intentHash[index] < 'a' || intentHash[index] > 'f') {
			return false
		}
	}
	return true
}

func workflowTaskMutationResultMap(task *biz.WorkflowTask) (map[string]any, error) {
	if task == nil {
		return nil, biz.ErrBadParam
	}
	taskSnapshot := workflowTaskMutationResultTaskV1FromBiz(task)
	if _, err := taskSnapshot.toBiz(); err != nil {
		return nil, err
	}
	envelope := workflowTaskMutationResultEnvelopeV1{
		Contract: workflowTaskMutationResultContractV1,
		Task:     taskSnapshot,
	}
	encoded, err := json.Marshal(envelope)
	if err != nil {
		return nil, err
	}
	result := map[string]any{}
	if err := json.Unmarshal(encoded, &result); err != nil {
		return nil, err
	}
	return result, nil
}

func workflowTaskMutationResultFromMap(result map[string]any) (*biz.WorkflowTask, error) {
	if len(result) == 0 {
		return nil, fmt.Errorf("workflow task mutation result is empty")
	}
	contract, ok := result["contract"].(string)
	if !ok || contract != workflowTaskMutationResultContractV1 {
		return nil, fmt.Errorf("workflow task mutation result contract is unsupported")
	}
	encoded, err := json.Marshal(result)
	if err != nil {
		return nil, err
	}
	var envelope workflowTaskMutationResultEnvelopeV1
	if err := json.Unmarshal(encoded, &envelope); err != nil {
		return nil, err
	}
	if envelope.Contract != workflowTaskMutationResultContractV1 || envelope.Task == nil {
		return nil, fmt.Errorf("workflow task mutation result envelope is invalid")
	}
	task, err := envelope.Task.toBiz()
	if err != nil {
		return nil, err
	}
	return task, nil
}

func workflowTaskMutationResultTaskV1FromBiz(task *biz.WorkflowTask) *workflowTaskMutationResultTaskV1 {
	if task == nil {
		return nil
	}
	payload := task.Payload
	if payload == nil {
		payload = map[string]any{}
	}
	return &workflowTaskMutationResultTaskV1{
		ID:                    task.ID,
		TaskNo:                task.TaskNo,
		TaskCode:              task.TaskCode,
		TaskGroup:             task.TaskGroup,
		TaskName:              task.TaskName,
		SourceType:            task.SourceType,
		SourceID:              task.SourceID,
		SourceNo:              task.SourceNo,
		BusinessStatusKey:     task.BusinessStatusKey,
		TaskStatusKey:         task.TaskStatusKey,
		OwnerRoleKey:          task.OwnerRoleKey,
		OwnerPoolKey:          task.OwnerPoolKey,
		RequiredCapabilityKey: task.RequiredCapabilityKey,
		ConfigRevision:        task.ConfigRevision,
		ProcessInstanceID:     task.ProcessInstanceID,
		ProcessNodeInstanceID: task.ProcessNodeInstanceID,
		AssigneeID:            task.AssigneeID,
		Priority:              task.Priority,
		BlockedReason:         task.BlockedReason,
		CriticalPath:          task.CriticalPath,
		UrgeCount:             task.UrgeCount,
		LastUrgedAt:           task.LastUrgedAt,
		LastUrgedBy:           task.LastUrgedBy,
		LastUrgedByRoleKey:    task.LastUrgedByRoleKey,
		EscalatedAt:           task.EscalatedAt,
		EscalateTargetRoleKey: task.EscalateTargetRoleKey,
		DueAt:                 task.DueAt,
		CompletedAt:           task.CompletedAt,
		Payload:               payload,
		Version:               task.Version,
		CreatedBy:             task.CreatedBy,
		UpdatedBy:             task.UpdatedBy,
		CreatedAt:             task.CreatedAt,
		UpdatedAt:             task.UpdatedAt,
	}
}

func (task workflowTaskMutationResultTaskV1) toBiz() (*biz.WorkflowTask, error) {
	if task.TaskNo != "" {
		if err := corevalue.ValidateWorkflowTaskNumber(task.TaskNo); err != nil {
			return nil, err
		}
	}
	taskStatusKey := strings.TrimSpace(task.TaskStatusKey)
	if task.ID <= 0 || task.Version <= 0 || task.SourceID < 0 ||
		((strings.TrimSpace(task.SourceType) == "") != (task.SourceID == 0)) ||
		(task.SourceID == 0 && (task.SourceNo != nil || task.ProcessInstanceID != nil || task.ProcessNodeInstanceID != nil)) ||
		strings.TrimSpace(task.TaskCode) == "" || strings.TrimSpace(task.TaskGroup) == "" ||
		strings.TrimSpace(task.TaskName) == "" ||
		task.TaskStatusKey != taskStatusKey || !biz.IsKnownWorkflowTaskState(taskStatusKey) || strings.TrimSpace(task.OwnerRoleKey) == "" ||
		task.CreatedAt.IsZero() || task.UpdatedAt.IsZero() {
		return nil, fmt.Errorf("workflow task mutation result is invalid")
	}
	if task.BusinessStatusKey != nil {
		businessStatusKey := strings.TrimSpace(*task.BusinessStatusKey)
		if *task.BusinessStatusKey != businessStatusKey ||
			businessStatusKey == "" ||
			!biz.IsValidWorkflowBusinessState(businessStatusKey) {
			return nil, fmt.Errorf("workflow task mutation result business status is invalid")
		}
	}
	payload := task.Payload
	if payload == nil {
		payload = map[string]any{}
	}
	return &biz.WorkflowTask{
		ID:                    task.ID,
		TaskNo:                task.TaskNo,
		TaskCode:              task.TaskCode,
		TaskGroup:             task.TaskGroup,
		TaskName:              task.TaskName,
		SourceType:            task.SourceType,
		SourceID:              task.SourceID,
		SourceNo:              task.SourceNo,
		BusinessStatusKey:     task.BusinessStatusKey,
		TaskStatusKey:         task.TaskStatusKey,
		OwnerRoleKey:          task.OwnerRoleKey,
		OwnerPoolKey:          task.OwnerPoolKey,
		RequiredCapabilityKey: task.RequiredCapabilityKey,
		ConfigRevision:        task.ConfigRevision,
		ProcessInstanceID:     task.ProcessInstanceID,
		ProcessNodeInstanceID: task.ProcessNodeInstanceID,
		AssigneeID:            task.AssigneeID,
		Priority:              task.Priority,
		BlockedReason:         task.BlockedReason,
		CriticalPath:          task.CriticalPath,
		UrgeCount:             task.UrgeCount,
		LastUrgedAt:           task.LastUrgedAt,
		LastUrgedBy:           task.LastUrgedBy,
		LastUrgedByRoleKey:    task.LastUrgedByRoleKey,
		EscalatedAt:           task.EscalatedAt,
		EscalateTargetRoleKey: task.EscalateTargetRoleKey,
		DueAt:                 task.DueAt,
		CompletedAt:           task.CompletedAt,
		Payload:               payload,
		Version:               task.Version,
		CreatedBy:             task.CreatedBy,
		UpdatedBy:             task.UpdatedBy,
		CreatedAt:             task.CreatedAt,
		UpdatedAt:             task.UpdatedAt,
	}, nil
}

func (r *workflowRepo) ListWorkflowBusinessStates(ctx context.Context, filter biz.WorkflowBusinessStateFilter) ([]*biz.WorkflowBusinessState, int, error) {
	query := r.data.postgres.WorkflowBusinessState.Query()
	if filter.VisibilityScope != nil {
		query = query.Where(func(s *entsql.Selector) {
			tasks := entsql.Select(workflowtask.FieldID).From(entsql.Table(workflowtask.Table))
			workflowTaskRevisionVisibilityPredicate(filter.VisibilityScope, filter.OwnerRoleKey)(tasks)
			tasks.Where(entsql.And(
				entsql.ColumnsEQ(tasks.C(workflowtask.FieldSourceType), s.C(workflowbusinessstate.FieldSourceType)),
				entsql.ColumnsEQ(tasks.C(workflowtask.FieldSourceID), s.C(workflowbusinessstate.FieldSourceID)),
			))
			s.Where(entsql.Exists(tasks))
		})
	}
	if filter.SourceType != "" {
		query = query.Where(workflowbusinessstate.SourceType(filter.SourceType))
	}
	if filter.SourceID > 0 {
		query = query.Where(workflowbusinessstate.SourceID(filter.SourceID))
	}
	if filter.BusinessStatusKey != "" {
		query = query.Where(workflowbusinessstate.BusinessStatusKey(filter.BusinessStatusKey))
	}
	if filter.OwnerRoleKey != "" {
		query = query.Where(workflowbusinessstate.OwnerRoleKey(filter.OwnerRoleKey))
	}

	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}

	rows, err := query.
		Order(ent.Desc(workflowbusinessstate.FieldID)).
		Limit(filter.Limit).
		Offset(filter.Offset).
		All(ctx)
	if err != nil {
		return nil, 0, err
	}

	out := make([]*biz.WorkflowBusinessState, 0, len(rows))
	for _, row := range rows {
		out = append(out, entWorkflowBusinessStateToBiz(row))
	}
	return out, total, nil
}

func (r *workflowRepo) UpsertWorkflowBusinessState(ctx context.Context, in *biz.WorkflowBusinessStateUpsert, actorID int) (*biz.WorkflowBusinessState, error) {
	existing, err := r.data.postgres.WorkflowBusinessState.Query().
		Where(
			workflowbusinessstate.SourceType(in.SourceType),
			workflowbusinessstate.SourceID(in.SourceID),
		).
		Only(ctx)
	if err != nil && !ent.IsNotFound(err) {
		return nil, err
	}

	if existing == nil {
		builder := r.data.postgres.WorkflowBusinessState.Create().
			SetSourceType(in.SourceType).
			SetSourceID(in.SourceID).
			SetNillableSourceNo(in.SourceNo).
			SetNillableOrderID(in.OrderID).
			SetNillableBatchID(in.BatchID).
			SetBusinessStatusKey(in.BusinessStatusKey).
			SetNillableOwnerRoleKey(in.OwnerRoleKey).
			SetNillableBlockedReason(in.BlockedReason).
			SetStatusChangedAt(time.Now()).
			SetPayload(in.Payload)
		row, err := builder.Save(ctx)
		if err != nil {
			if ent.IsConstraintError(err) {
				return nil, biz.ErrWorkflowBusinessStateFound
			}
			return nil, err
		}
		return entWorkflowBusinessStateToBiz(row), nil
	}

	update := r.data.postgres.WorkflowBusinessState.UpdateOneID(existing.ID).
		SetBusinessStatusKey(in.BusinessStatusKey).
		SetStatusChangedAt(time.Now()).
		SetPayload(in.Payload)
	if in.SourceNo != nil {
		update.SetSourceNo(*in.SourceNo)
	} else {
		update.ClearSourceNo()
	}
	if in.OrderID != nil {
		update.SetOrderID(*in.OrderID)
	} else {
		update.ClearOrderID()
	}
	if in.BatchID != nil {
		update.SetBatchID(*in.BatchID)
	} else {
		update.ClearBatchID()
	}
	if in.OwnerRoleKey != nil {
		update.SetOwnerRoleKey(*in.OwnerRoleKey)
	} else {
		update.ClearOwnerRoleKey()
	}
	if in.BlockedReason != nil {
		update.SetBlockedReason(*in.BlockedReason)
	} else {
		update.ClearBlockedReason()
	}

	row, err := update.Save(ctx)
	if err != nil {
		return nil, err
	}
	_ = actorID
	return entWorkflowBusinessStateToBiz(row), nil
}

func upsertWorkflowBusinessStateInTx(ctx context.Context, tx *ent.Tx, in *biz.WorkflowBusinessStateUpsert) (*ent.WorkflowBusinessState, error) {
	existing, err := tx.WorkflowBusinessState.Query().
		Where(
			workflowbusinessstate.SourceType(in.SourceType),
			workflowbusinessstate.SourceID(in.SourceID),
		).
		Only(ctx)
	if err != nil && !ent.IsNotFound(err) {
		return nil, err
	}

	now := time.Now()
	if existing == nil {
		builder := tx.WorkflowBusinessState.Create().
			SetSourceType(in.SourceType).
			SetSourceID(in.SourceID).
			SetNillableSourceNo(in.SourceNo).
			SetNillableOrderID(in.OrderID).
			SetNillableBatchID(in.BatchID).
			SetBusinessStatusKey(in.BusinessStatusKey).
			SetNillableOwnerRoleKey(in.OwnerRoleKey).
			SetNillableBlockedReason(in.BlockedReason).
			SetStatusChangedAt(now).
			SetPayload(in.Payload)
		row, err := builder.Save(ctx)
		if err != nil {
			if ent.IsConstraintError(err) {
				return nil, biz.ErrWorkflowBusinessStateFound
			}
			return nil, err
		}
		return row, nil
	}

	update := tx.WorkflowBusinessState.UpdateOneID(existing.ID).
		SetBusinessStatusKey(in.BusinessStatusKey).
		SetStatusChangedAt(now).
		SetPayload(in.Payload)
	if in.SourceNo != nil {
		update.SetSourceNo(*in.SourceNo)
	} else {
		update.ClearSourceNo()
	}
	if in.OrderID != nil {
		update.SetOrderID(*in.OrderID)
	} else {
		update.ClearOrderID()
	}
	if in.BatchID != nil {
		update.SetBatchID(*in.BatchID)
	} else {
		update.ClearBatchID()
	}
	if in.OwnerRoleKey != nil {
		update.SetOwnerRoleKey(*in.OwnerRoleKey)
	} else {
		update.ClearOwnerRoleKey()
	}
	if in.BlockedReason != nil {
		update.SetBlockedReason(*in.BlockedReason)
	} else {
		update.ClearBlockedReason()
	}

	return update.Save(ctx)
}

func ensureActiveWorkflowTaskInTx(
	ctx context.Context,
	tx *ent.Tx,
	in *biz.WorkflowTaskCreate,
	actorID int,
	actorRoleKey string,
	eventPayload map[string]any,
	refreshExistingPayload bool,
) (*ent.WorkflowTask, bool, error) {
	if err := validateWorkflowTaskProcessAnchors(
		ctx,
		tx.Client(),
		in.ProcessInstanceID,
		in.ProcessNodeInstanceID,
	); err != nil {
		return nil, false, err
	}
	existing, err := tx.WorkflowTask.Query().
		Where(
			workflowtask.SourceType(in.SourceType),
			workflowtask.SourceID(in.SourceID),
			workflowtask.TaskGroup(in.TaskGroup),
			workflowtask.OwnerRoleKey(in.OwnerRoleKey),
			workflowtask.TaskStatusKeyNotIn("done", "rejected", "withdrawn"),
		).
		Order(ent.Asc(workflowtask.FieldID)).
		First(ctx)
	if err != nil && !ent.IsNotFound(err) {
		return nil, false, err
	}
	if existing != nil {
		if refreshExistingPayload {
			update := tx.WorkflowTask.Update().
				Where(
					workflowtask.IDEQ(existing.ID),
					workflowtask.VersionEQ(existing.Version),
					workflowtask.TaskStatusKeyEQ(existing.TaskStatusKey),
					workflowtask.TaskStatusKeyNotIn("done", "rejected", "withdrawn"),
				).
				SetPayload(in.Payload).
				SetNillableOwnerPoolKey(in.OwnerPoolKey).
				SetNillableRequiredCapabilityKey(in.RequiredCapabilityKey).
				SetNillableConfigRevision(in.ConfigRevision).
				SetNillableProcessInstanceID(in.ProcessInstanceID).
				SetNillableProcessNodeInstanceID(in.ProcessNodeInstanceID).
				AddVersion(1)
			if actorID > 0 {
				update.SetUpdatedBy(actorID)
			}
			updatedCount, err := update.Save(ctx)
			if err != nil {
				return nil, false, err
			}
			if updatedCount == 0 {
				return nil, false, biz.ErrWorkflowTaskConflict
			}
			updated, err := tx.WorkflowTask.Get(ctx, existing.ID)
			if err != nil {
				return nil, false, err
			}
			if eventPayload == nil {
				eventPayload = map[string]any{}
			}
			eventBuilder := tx.WorkflowTaskEvent.Create().
				SetTaskID(updated.ID).
				SetTaskVersion(updated.Version).
				SetEventType("payload_refreshed").
				SetFromStatusKey(updated.TaskStatusKey).
				SetToStatusKey(updated.TaskStatusKey).
				SetPayload(eventPayload)
			if actorID > 0 {
				eventBuilder.SetActorID(actorID)
			}
			if strings.TrimSpace(actorRoleKey) != "" {
				eventBuilder.SetActorRoleKey(strings.TrimSpace(actorRoleKey))
			}
			if _, err := eventBuilder.Save(ctx); err != nil {
				return nil, false, err
			}
			return updated, false, nil
		}
		return existing, false, nil
	}

	builder := tx.WorkflowTask.Create().
		SetTaskCode(in.TaskCode).
		SetTaskGroup(in.TaskGroup).
		SetTaskName(in.TaskName).
		SetNillableSourceNo(in.SourceNo).
		SetNillableBusinessStatusKey(in.BusinessStatusKey).
		SetTaskStatusKey(in.TaskStatusKey).
		SetOwnerRoleKey(in.OwnerRoleKey).
		SetNillableOwnerPoolKey(in.OwnerPoolKey).
		SetNillableRequiredCapabilityKey(in.RequiredCapabilityKey).
		SetNillableConfigRevision(in.ConfigRevision).
		SetNillableProcessInstanceID(in.ProcessInstanceID).
		SetNillableProcessNodeInstanceID(in.ProcessNodeInstanceID).
		SetNillableAssigneeID(in.AssigneeID).
		SetPriority(in.Priority).
		SetNillableBlockedReason(in.BlockedReason).
		SetCriticalPath(in.CriticalPath).
		SetNillableDueAt(in.DueAt).
		SetPayload(in.Payload)
	if in.SourceType != "" {
		builder.SetSourceType(in.SourceType).SetSourceID(in.SourceID)
	}
	if actorID > 0 {
		builder.SetCreatedBy(actorID).SetUpdatedBy(actorID)
	}
	row, err := builder.Save(ctx)
	if err != nil {
		if ent.IsConstraintError(err) {
			return nil, false, biz.ErrWorkflowTaskExists
		}
		return nil, false, err
	}

	if eventPayload == nil {
		eventPayload = map[string]any{}
	}
	eventBuilder := tx.WorkflowTaskEvent.Create().
		SetTaskID(row.ID).
		SetTaskVersion(row.Version).
		SetEventType("created").
		SetToStatusKey(in.TaskStatusKey).
		SetPayload(eventPayload)
	if actorID > 0 {
		eventBuilder.SetActorID(actorID)
	}
	if strings.TrimSpace(actorRoleKey) != "" {
		eventBuilder.SetActorRoleKey(strings.TrimSpace(actorRoleKey))
	}
	if _, err := eventBuilder.Save(ctx); err != nil {
		return nil, false, err
	}
	return row, true, nil
}

func entWorkflowTaskToBiz(row *ent.WorkflowTask) *biz.WorkflowTask {
	if row == nil {
		return nil
	}
	payload := make(map[string]any, len(row.Payload))
	for key, value := range row.Payload {
		payload[key] = value
	}
	blockedReason := row.BlockedReason
	if row.TaskStatusKey != "blocked" && row.TaskStatusKey != "rejected" && row.TaskStatusKey != "withdrawn" {
		blockedReason = nil
		delete(payload, "blocked_reason")
		delete(payload, "rejected_reason")
	}
	return &biz.WorkflowTask{
		ID:                    row.ID,
		TaskNo:                row.TaskNo,
		TaskCode:              row.TaskCode,
		TaskGroup:             row.TaskGroup,
		TaskName:              row.TaskName,
		SourceType:            row.SourceType,
		SourceID:              row.SourceID,
		SourceNo:              row.SourceNo,
		BusinessStatusKey:     row.BusinessStatusKey,
		TaskStatusKey:         row.TaskStatusKey,
		OwnerRoleKey:          biz.NormalizeRoleKey(row.OwnerRoleKey),
		OwnerPoolKey:          row.OwnerPoolKey,
		RequiredCapabilityKey: row.RequiredCapabilityKey,
		ConfigRevision:        row.ConfigRevision,
		ProcessInstanceID:     row.ProcessInstanceID,
		ProcessNodeInstanceID: row.ProcessNodeInstanceID,
		AssigneeID:            row.AssigneeID,
		Priority:              row.Priority,
		BlockedReason:         blockedReason,
		CriticalPath:          row.CriticalPath,
		UrgeCount:             row.UrgeCount,
		LastUrgedAt:           row.LastUrgedAt,
		LastUrgedBy:           row.LastUrgedBy,
		LastUrgedByRoleKey:    biz.NormalizeOptionalRoleKey(row.LastUrgedByRoleKey),
		EscalatedAt:           row.EscalatedAt,
		EscalateTargetRoleKey: biz.NormalizeOptionalRoleKey(row.EscalateTargetRoleKey),
		DueAt:                 row.DueAt,
		CompletedAt:           row.CompletedAt,
		Payload:               payload,
		Version:               row.Version,
		CreatedBy:             row.CreatedBy,
		UpdatedBy:             row.UpdatedBy,
		CreatedAt:             row.CreatedAt,
		UpdatedAt:             row.UpdatedAt,
	}
}

func workflowTaskMutationConflict(statusKey string) error {
	if biz.IsTerminalWorkflowTaskStatus(statusKey) {
		return biz.ErrWorkflowTaskSettled
	}
	return biz.ErrWorkflowTaskConflict
}

func entWorkflowBusinessStateToBiz(row *ent.WorkflowBusinessState) *biz.WorkflowBusinessState {
	if row == nil {
		return nil
	}
	payload := row.Payload
	if payload == nil {
		payload = map[string]any{}
	}
	return &biz.WorkflowBusinessState{
		ID:                row.ID,
		SourceType:        row.SourceType,
		SourceID:          row.SourceID,
		SourceNo:          row.SourceNo,
		OrderID:           row.OrderID,
		BatchID:           row.BatchID,
		BusinessStatusKey: row.BusinessStatusKey,
		OwnerRoleKey:      biz.NormalizeOptionalRoleKey(row.OwnerRoleKey),
		BlockedReason:     row.BlockedReason,
		StatusChangedAt:   row.StatusChangedAt,
		Payload:           payload,
		CreatedAt:         row.CreatedAt,
		UpdatedAt:         row.UpdatedAt,
	}
}

func rollbackEntTx(ctx context.Context, tx *ent.Tx, logger *log.Helper) {
	if tx == nil {
		return
	}
	if err := tx.Rollback(); err != nil && logger != nil {
		logger.WithContext(ctx).Warnf("rollback ent tx failed err=%v", err)
	}
}

func copyWorkflowPayload(payload map[string]any) map[string]any {
	out := map[string]any{}
	for key, value := range payload {
		out[key] = value
	}
	return out
}

func workflowPayloadInt(payload map[string]any, key string) int {
	raw, ok := payload[key]
	if !ok || raw == nil {
		return 0
	}
	switch value := raw.(type) {
	case int:
		return value
	case int8:
		return int(value)
	case int16:
		return int(value)
	case int32:
		return int(value)
	case int64:
		return int(value)
	case float32:
		return int(value)
	case float64:
		return int(value)
	default:
		return 0
	}
}

func workflowEscalationTarget(action string) string {
	switch strings.TrimSpace(action) {
	case "escalate_to_pmc":
		return "pmc"
	case "escalate_to_boss":
		return "boss"
	default:
		return ""
	}
}

func (r *workflowRepo) CountWorkflowTasksByStatus(ctx context.Context, filter biz.WorkflowTaskFilter) (map[string]int, error) {
	filter.TaskStatusKey = ""
	var counts map[string]int
	err := r.readWorkflowSnapshot(ctx, filter.Keyword, func(client *ent.Client) error {
		var err error
		counts, err = scanBusinessStatusCounts(ctx, workflowTaskListQuery(client, filter).GroupBy(workflowtask.FieldTaskStatusKey).Aggregate(ent.Count()).Scan)
		return err
	})
	return counts, err
}
