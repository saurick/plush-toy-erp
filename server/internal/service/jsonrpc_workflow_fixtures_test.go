package service

import (
	"context"
	"strings"
	"testing"
	"time"

	"server/internal/biz"

	_ "github.com/mattn/go-sqlite3"
)

type stubWorkflowJSONRPCRepo struct {
	createInput        *biz.WorkflowTaskCreate
	createActorID      int
	createTask         func(*biz.WorkflowTaskCreate, int) (*biz.WorkflowTask, error)
	urgeInput          *biz.WorkflowTaskUrge
	urgeActorID        int
	urgeActorRoleKey   string
	assignmentInput    *biz.WorkflowTaskAssignment
	assignmentActorID  int
	assignmentRoleKey  string
	updateInput        *biz.WorkflowTaskStatusUpdate
	updateCalls        int
	updateActorID      int
	updateActorRoleKey string
	upsertStateInput   *biz.WorkflowBusinessStateUpsert
	upsertStateActorID int
	currentTask        *biz.WorkflowTask
	tasksByCode        map[string]*biz.WorkflowTask
	events             []*biz.WorkflowTaskEvent
	taskEventLimit     int
	listTaskFilter     biz.WorkflowTaskFilter
	resolveMutation    func(taskID int, idempotencyKey string, intentHash string) (*biz.WorkflowTask, bool, error)
}

type stubProcessRuntimeJSONRPCRepo struct {
	process          *biz.ProcessInstance
	node             *biz.ProcessNodeInstance
	nodes            []*biz.ProcessNodeInstance
	completedNode    *biz.ProcessNodeInstanceComplete
	completedProcess *biz.ProcessInstanceComplete
	blockedNode      *biz.ProcessNodeInstanceBlock
	blockedProcess   *biz.ProcessInstanceBlock
	createdAttempt   *biz.ProcessNodeInstanceAttemptCreate
}

func workflowJSONRPCAdmin(roleKeys []string, permissionKeys ...string) *biz.AdminUser {
	roles := make([]biz.AdminRole, 0, len(roleKeys))
	for _, roleKey := range roleKeys {
		roles = append(roles, biz.AdminRole{Key: biz.NormalizeRoleKey(roleKey)})
	}
	return &biz.AdminUser{
		ID:          7,
		Username:    "admin",
		Roles:       roles,
		Permissions: biz.NormalizePermissionKeys(permissionKeys),
	}
}

func workflowJSONRPCAdminContext() context.Context {
	return biz.NewContextWithClaims(context.Background(), &biz.AuthClaims{
		UserID:   7,
		Username: "admin",
		Role:     biz.RoleAdmin,
	})
}

func workflowCustomerConfigUCWithWorkflowTasksState(t *testing.T, state string) *biz.CustomerConfigUsecase {
	t.Helper()
	uc := biz.NewCustomerConfigUsecase(newServiceCustomerConfigRepo())
	in, ok := customerConfigPublishInputFromParams(
		customerConfigPublishParamsWithRevisionAndModuleState(
			t,
			customerConfigPublishParamsForRevision(t, "2026.06.30.workflow-tasks-"+state),
			"2026.06.30.workflow-tasks-"+state,
			workflowModuleKeyTasks,
			state,
		).AsMap(),
	)
	if !ok {
		t.Fatalf("invalid workflow customer config params")
	}
	published, err := uc.PublishCustomerConfig(context.Background(), in, 1)
	if err != nil {
		t.Fatalf("publish workflow customer config %s err = %v", in.Revision, err)
	}
	activatePublishedCustomerConfigForTest(t, uc, in, published, 1)
	return uc
}

func (s *stubWorkflowJSONRPCRepo) GetWorkflowTask(_ context.Context, id int) (*biz.WorkflowTask, error) {
	if s.currentTask != nil {
		if s.currentTask.Version == 0 {
			s.currentTask.Version = 1
		}
		return s.currentTask, nil
	}
	return &biz.WorkflowTask{
		ID:            id,
		TaskGroup:     "generic",
		SourceType:    "generic-source",
		SourceID:      1,
		TaskStatusKey: "ready",
		OwnerRoleKey:  biz.SalesRoleKey,
		Payload:       map[string]any{},
		Version:       1,
	}, nil
}

func (s *stubWorkflowJSONRPCRepo) GetWorkflowTaskByTaskCode(_ context.Context, taskCode string) (*biz.WorkflowTask, error) {
	if task, ok := s.tasksByCode[strings.TrimSpace(taskCode)]; ok {
		return task, nil
	}
	if s.currentTask != nil && strings.TrimSpace(s.currentTask.TaskCode) == strings.TrimSpace(taskCode) {
		return s.currentTask, nil
	}
	return nil, biz.ErrWorkflowTaskNotFound
}

func (s *stubWorkflowJSONRPCRepo) ListWorkflowTasks(_ context.Context, filter biz.WorkflowTaskFilter) ([]*biz.WorkflowTask, int, error) {
	s.listTaskFilter = filter
	return nil, 0, nil
}

func (s *stubWorkflowJSONRPCRepo) ListWorkflowTaskEvents(_ context.Context, _ int, limit int, beforeEventID int) ([]*biz.WorkflowTaskEvent, error) {
	s.taskEventLimit = limit
	events := make([]*biz.WorkflowTaskEvent, 0, limit)
	for _, event := range s.events {
		if beforeEventID == 0 || event.ID < beforeEventID {
			events = append(events, event)
			if len(events) == limit {
				break
			}
		}
	}
	return events, nil
}

func (s *stubWorkflowJSONRPCRepo) CreateWorkflowTask(_ context.Context, in *biz.WorkflowTaskCreate, actorID int) (*biz.WorkflowTask, error) {
	s.createInput = in
	s.createActorID = actorID
	if s.createTask != nil {
		return s.createTask(in, actorID)
	}
	return &biz.WorkflowTask{ID: 1, TaskStatusKey: in.TaskStatusKey, Payload: in.Payload}, nil
}

func (s *stubWorkflowJSONRPCRepo) ResolveWorkflowTaskMutation(_ context.Context, taskID int, idempotencyKey string, intentHash string, _ string, _ int) (*biz.WorkflowTask, bool, error) {
	if s.resolveMutation != nil {
		return s.resolveMutation(taskID, idempotencyKey, intentHash)
	}
	return nil, false, nil
}

func (s *stubWorkflowJSONRPCRepo) UpdateWorkflowTaskStatus(_ context.Context, in *biz.WorkflowTaskStatusUpdate, actorID int, actorRoleKey string) (*biz.WorkflowTask, error) {
	s.updateCalls++
	s.updateInput = in
	s.updateActorID = actorID
	s.updateActorRoleKey = actorRoleKey
	task := &biz.WorkflowTask{ID: in.ID, TaskStatusKey: in.TaskStatusKey, Payload: in.Payload, Version: in.ExpectedVersion + 1}
	if in.Reason != "" {
		reason := in.Reason
		task.BlockedReason = &reason
	}
	if s.currentTask != nil {
		task.TaskGroup = s.currentTask.TaskGroup
		task.SourceType = s.currentTask.SourceType
		task.SourceID = s.currentTask.SourceID
		task.SourceNo = s.currentTask.SourceNo
		task.OwnerRoleKey = s.currentTask.OwnerRoleKey
		task.OwnerPoolKey = s.currentTask.OwnerPoolKey
		task.RequiredCapabilityKey = s.currentTask.RequiredCapabilityKey
		task.ConfigRevision = s.currentTask.ConfigRevision
		task.ProcessInstanceID = s.currentTask.ProcessInstanceID
		task.ProcessNodeInstanceID = s.currentTask.ProcessNodeInstanceID
	}
	s.currentTask = task
	return task, nil
}

func (s *stubWorkflowJSONRPCRepo) UrgeWorkflowTask(_ context.Context, in *biz.WorkflowTaskUrge, actorID int, actorRoleKey string) (*biz.WorkflowTask, error) {
	s.urgeInput = in
	s.urgeActorID = actorID
	s.urgeActorRoleKey = actorRoleKey
	return &biz.WorkflowTask{
		ID:            in.ID,
		TaskCode:      "TASK-001",
		TaskGroup:     "shipment_release",
		TaskName:      "出货放行",
		SourceType:    "shipping-release",
		SourceID:      1,
		TaskStatusKey: "ready",
		OwnerRoleKey:  "warehouse",
		Version:       in.ExpectedVersion + 1,
		Payload: map[string]any{
			"urged":            true,
			"urge_count":       1,
			"last_urge_reason": in.Reason,
		},
	}, nil
}

func (s *stubWorkflowJSONRPCRepo) ReassignWorkflowTask(
	_ context.Context,
	in *biz.WorkflowTaskAssignment,
	actorID int,
	actorRoleKey string,
) (*biz.WorkflowTask, error) {
	s.assignmentInput = in
	s.assignmentActorID = actorID
	s.assignmentRoleKey = actorRoleKey
	task := *s.currentTask
	task.AssigneeID = in.TargetAssigneeID
	task.Version = in.ExpectedVersion + 1
	s.currentTask = &task
	return &task, nil
}

func (s *stubWorkflowJSONRPCRepo) ListWorkflowBusinessStates(context.Context, biz.WorkflowBusinessStateFilter) ([]*biz.WorkflowBusinessState, int, error) {
	return nil, 0, nil
}

func (s *stubWorkflowJSONRPCRepo) UpsertWorkflowBusinessState(_ context.Context, in *biz.WorkflowBusinessStateUpsert, actorID int) (*biz.WorkflowBusinessState, error) {
	s.upsertStateInput = in
	s.upsertStateActorID = actorID
	return &biz.WorkflowBusinessState{ID: 1, BusinessStatusKey: in.BusinessStatusKey, Payload: in.Payload}, nil
}

func (s *stubProcessRuntimeJSONRPCRepo) CreateProcessInstance(context.Context, *biz.ProcessInstanceCreate, int) (*biz.ProcessInstance, []*biz.ProcessNodeInstance, error) {
	return nil, nil, biz.ErrBadParam
}

func (s *stubProcessRuntimeJSONRPCRepo) GetProcessInstance(_ context.Context, id int) (*biz.ProcessInstance, error) {
	if s.process != nil && s.process.ID == id {
		return s.process, nil
	}
	return nil, biz.ErrProcessInstanceNotFound
}

func (s *stubProcessRuntimeJSONRPCRepo) GetProcessNodeInstance(_ context.Context, id int) (*biz.ProcessNodeInstance, error) {
	if s.node != nil && s.node.ID == id {
		return s.node, nil
	}
	return nil, biz.ErrProcessNodeInstanceNotFound
}

func (s *stubProcessRuntimeJSONRPCRepo) ListProcessNodeInstances(_ context.Context, processInstanceID int) ([]*biz.ProcessNodeInstance, error) {
	if len(s.nodes) > 0 {
		return s.nodes, nil
	}
	if s.node != nil {
		return []*biz.ProcessNodeInstance{s.node}, nil
	}
	return []*biz.ProcessNodeInstance{}, nil
}

func (s *stubProcessRuntimeJSONRPCRepo) ClaimProcessNodeDomainCommand(_ context.Context, in *biz.ProcessNodeDomainCommandClaim) (*biz.ProcessNodeInstance, error) {
	if s.node == nil || s.node.ID != in.ProcessNodeInstanceID {
		return nil, biz.ErrProcessNodeInstanceNotFound
	}
	if s.node.ProcessInstanceID != in.ProcessInstanceID || s.node.Status != biz.ProcessNodeStatusActive || s.node.Version != in.ExpectedVersion {
		return nil, biz.ErrProcessNodeInstanceConflict
	}
	if s.node.NodeType != biz.ProcessNodeTypeDomainCommand {
		return nil, biz.ErrBadParam
	}
	if s.node.DomainCommandFingerprint != nil && *s.node.DomainCommandFingerprint != in.DomainCommandFingerprint {
		return nil, biz.ErrIdempotencyConflict
	}
	out := *s.node
	fingerprint := in.DomainCommandFingerprint
	out.DomainCommandFingerprint = &fingerprint
	protocolVersion := biz.ProcessDomainCommandProtocolVersionCurrent
	out.DomainCommandProtocolVersion = &protocolVersion
	s.node = &out
	return &out, nil
}

func (s *stubProcessRuntimeJSONRPCRepo) CompleteProcessNodeInstance(_ context.Context, in *biz.ProcessNodeInstanceComplete, actorID int) (*biz.ProcessNodeInstance, error) {
	s.completedNode = in
	if s.node == nil || s.node.ID != in.ID {
		return nil, biz.ErrProcessNodeInstanceNotFound
	}
	if s.node.Status != biz.ProcessNodeStatusActive || s.node.Version != in.ExpectedVersion {
		return nil, biz.ErrProcessNodeInstanceConflict
	}
	out := *s.node
	out.Status = biz.ProcessNodeStatusCompleted
	out.Version = in.ExpectedVersion + 1
	out.Outcome = &in.Outcome
	out.DomainCommandFingerprint = in.DomainCommandFingerprint
	s.node = &out
	return &out, nil
}

func (s *stubProcessRuntimeJSONRPCRepo) CompleteProcessInstance(_ context.Context, in *biz.ProcessInstanceComplete, actorID int) (*biz.ProcessInstance, error) {
	s.completedProcess = in
	if in == nil || in.ID <= 0 {
		return nil, biz.ErrBadParam
	}
	now := time.Now()
	return &biz.ProcessInstance{ID: in.ID, Status: biz.ProcessStatusCompleted, CompletedAt: &now}, nil
}

func (s *stubProcessRuntimeJSONRPCRepo) RecordProcessInstanceLinkedBusinessRef(_ context.Context, in *biz.ProcessInstanceLinkedBusinessRefRecord, actorID int) (*biz.ProcessInstance, error) {
	if in == nil || in.ProcessInstanceID <= 0 {
		return nil, biz.ErrBadParam
	}
	return &biz.ProcessInstance{ID: in.ProcessInstanceID}, nil
}

func (s *stubProcessRuntimeJSONRPCRepo) BlockProcessNodeInstance(_ context.Context, in *biz.ProcessNodeInstanceBlock, actorID int) (*biz.ProcessNodeInstance, error) {
	s.blockedNode = in
	if s.node == nil || s.node.ID != in.ProcessNodeInstanceID {
		return nil, biz.ErrProcessNodeInstanceNotFound
	}
	if s.node.Version != in.ExpectedVersion {
		return nil, biz.ErrProcessNodeInstanceConflict
	}
	out := *s.node
	out.Status = biz.ProcessNodeStatusBlocked
	out.Outcome = &in.Outcome
	out.DomainCommandFingerprint = in.DomainCommandFingerprint
	s.node = &out
	return &out, nil
}

func (s *stubProcessRuntimeJSONRPCRepo) BlockProcessNodeAndInstance(ctx context.Context, in *biz.ProcessNodeInstanceBlock, actorID int) (*biz.ProcessNodeInstance, error) {
	blockedNode, err := s.BlockProcessNodeInstance(ctx, in, actorID)
	if err != nil {
		return nil, err
	}
	s.blockedProcess = &biz.ProcessInstanceBlock{ID: in.ProcessInstanceID}
	return blockedNode, nil
}

func (s *stubProcessRuntimeJSONRPCRepo) BlockProcessInstance(_ context.Context, in *biz.ProcessInstanceBlock, actorID int) (*biz.ProcessInstance, error) {
	s.blockedProcess = in
	if in == nil || in.ID <= 0 {
		return nil, biz.ErrBadParam
	}
	return &biz.ProcessInstance{ID: in.ID, Status: biz.ProcessStatusBlocked}, nil
}

func (s *stubProcessRuntimeJSONRPCRepo) ResumeProcessNodeAndInstance(_ context.Context, in *biz.ProcessNodeInstanceResume, actorID int) (*biz.ProcessNodeInstance, error) {
	if in == nil || in.ProcessInstanceID <= 0 || in.ProcessNodeInstanceID <= 0 || in.ExpectedVersion <= 0 || actorID <= 0 {
		return nil, biz.ErrBadParam
	}
	if s.node == nil || s.node.ID != in.ProcessNodeInstanceID || s.node.ProcessInstanceID != in.ProcessInstanceID {
		return nil, biz.ErrProcessNodeInstanceNotFound
	}
	if s.node.Status != biz.ProcessNodeStatusBlocked || s.node.Version != in.ExpectedVersion {
		return nil, biz.ErrProcessNodeInstanceConflict
	}
	now := time.Now()
	reason := in.Reason
	out := *s.node
	out.Status = biz.ProcessNodeStatusActive
	out.BlockKind = nil
	out.BlockedReasonCode = nil
	out.BlockedReason = nil
	out.BlockedAt = nil
	out.BlockedBy = nil
	out.ResumeReason = &reason
	out.ResumedAt = &now
	out.ResumedBy = &actorID
	out.Version++
	s.node = &out
	if s.process != nil && s.process.ID == in.ProcessInstanceID {
		s.process.Status = biz.ProcessStatusActive
	}
	return &out, nil
}

func (s *stubProcessRuntimeJSONRPCRepo) MarkProcessNodeRoutingCompleted(_ context.Context, in *biz.ProcessNodeRoutingCompletion, actorID int) (*biz.ProcessNodeInstance, error) {
	if in == nil || in.ProcessInstanceID <= 0 || in.ProcessNodeInstanceID <= 0 || actorID <= 0 {
		return nil, biz.ErrBadParam
	}
	if s.node == nil || s.node.ID != in.ProcessNodeInstanceID || s.node.ProcessInstanceID != in.ProcessInstanceID {
		return nil, biz.ErrProcessNodeInstanceNotFound
	}
	if s.node.Status != biz.ProcessNodeStatusCompleted && s.node.Status != biz.ProcessNodeStatusBlocked {
		return nil, biz.ErrProcessNodeInstanceConflict
	}
	if s.node.RoutingCompletedAt == nil {
		now := time.Now()
		s.node.RoutingCompletedAt = &now
		s.node.RoutingCompletedBy = &actorID
	}
	return s.node, nil
}

func (s *stubProcessRuntimeJSONRPCRepo) CreateProcessNodeInstanceAttempt(_ context.Context, in *biz.ProcessNodeInstanceAttemptCreate, actorID int) (*biz.ProcessNodeInstance, error) {
	s.createdAttempt = in
	return nil, biz.ErrBadParam
}

func (s *stubProcessRuntimeJSONRPCRepo) ActivateProcessNodeInstance(context.Context, *biz.ProcessNodeInstanceActivate, int) (*biz.ProcessNodeInstance, error) {
	return nil, biz.ErrBadParam
}

func workflowCustomerConfigUCWithMemberships(memberships []biz.WorkPoolMembershipInput) *biz.CustomerConfigUsecase {
	entitlements := []biz.AccessEntitlementInput{}
	seen := map[string]bool{}
	for _, membership := range memberships {
		roleKey := biz.NormalizeRoleKey(membership.RoleKey)
		if roleKey == "" || seen[roleKey] {
			continue
		}
		seen[roleKey] = true
		for _, capabilityKey := range []string{
			biz.PermissionWorkflowTaskRead,
			biz.PermissionWorkflowTaskUpdate,
			biz.PermissionWorkflowTaskComplete,
			biz.PermissionWorkflowTaskReject,
		} {
			entitlements = append(entitlements, biz.AccessEntitlementInput{
				RoleKey:       roleKey,
				CapabilityKey: capabilityKey,
				ScopeType:     "customer",
				ScopeValue:    biz.DefaultCustomerKey,
				Enabled:       true,
			})
		}
	}
	return workflowCustomerConfigUCWithMembershipsAndEntitlements(memberships, entitlements)
}

func workflowCustomerConfigUCWithMembershipsAndEntitlements(memberships []biz.WorkPoolMembershipInput, entitlements []biz.AccessEntitlementInput) *biz.CustomerConfigUsecase {
	return workflowCustomerConfigUCWithMembershipsEntitlementsAndProfiles(memberships, entitlements, nil)
}

func workflowCustomerConfigUCWithMembershipsEntitlementsAndProfiles(
	memberships []biz.WorkPoolMembershipInput,
	entitlements []biz.AccessEntitlementInput,
	profiles []biz.RoleProfileInput,
) *biz.CustomerConfigUsecase {
	repo := newServiceCustomerConfigRepo()
	key := serviceCustomerConfigKey(biz.DefaultCustomerKey, "workflow-visible-rev")
	roleKeys := map[string]struct{}{}
	roleKeys[biz.SalesRoleKey] = struct{}{}
	for _, capabilityKey := range []string{
		biz.PermissionWorkflowTaskRead,
		biz.PermissionWorkflowTaskCreate,
		biz.PermissionWorkflowTaskUpdate,
		biz.PermissionWorkflowTaskComplete,
	} {
		entitlements = append(entitlements, biz.AccessEntitlementInput{
			RoleKey:       biz.SalesRoleKey,
			CapabilityKey: capabilityKey,
			ScopeType:     "customer",
			ScopeValue:    biz.DefaultCustomerKey,
			Enabled:       true,
		})
	}
	for _, membership := range memberships {
		if roleKey := biz.NormalizeRoleKey(membership.RoleKey); roleKey != "" {
			roleKeys[roleKey] = struct{}{}
		}
	}
	for _, entitlement := range entitlements {
		if roleKey := biz.NormalizeRoleKey(entitlement.RoleKey); roleKey != "" {
			roleKeys[roleKey] = struct{}{}
		}
	}
	profileByRole := map[string]biz.RoleProfileInput{}
	for _, profile := range profiles {
		if roleKey := biz.NormalizeRoleKey(profile.RoleKey); roleKey != "" {
			profileByRole[roleKey] = profile
		}
	}
	for roleKey := range roleKeys {
		profile, ok := profileByRole[roleKey]
		if !ok {
			profile = biz.RoleProfileInput{RoleKey: roleKey, DisplayName: roleKey}
		}
		repo.profiles[key] = append(repo.profiles[key], profile)
	}
	repo.revisions[key] = &biz.CustomerConfigRevision{
		CustomerKey:      biz.DefaultCustomerKey,
		Revision:         "workflow-visible-rev",
		ProductVersion:   "test",
		ConfigHash:       "workflow-visible-hash",
		Status:           biz.CustomerConfigStatusActive,
		CompiledSnapshot: map[string]any{"customer": map[string]any{"key": biz.DefaultCustomerKey}},
	}
	repo.memberships[key] = append([]biz.WorkPoolMembershipInput(nil), memberships...)
	repo.entitlements[key] = append([]biz.AccessEntitlementInput(nil), entitlements...)
	repo.modules[key] = []biz.DeploymentModuleStateInput{{ModuleKey: workflowModuleKeyTasks, State: "enabled"}}
	return biz.NewCustomerConfigUsecase(repo)
}
