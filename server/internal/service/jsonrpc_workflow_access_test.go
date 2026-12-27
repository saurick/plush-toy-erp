package service

import (
	"context"
	"errors"
	"io"
	"strings"
	"testing"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/go-kratos/kratos/v2/log"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestJsonrpcDispatcherWorkflowVisibleOwnerRoleKeysFixedCustomerFailsClosed(t *testing.T) {
	admin := workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, biz.PermissionWorkflowTaskRead)

	t.Run("fixed customer missing active revision", func(t *testing.T) {
		t.Setenv("ERP_CUSTOMER_KEY", "yoyoosun")
		j := &jsonrpcDispatcher{
			log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
			customerConfigUC: biz.NewCustomerConfigUsecase(newServiceCustomerConfigRepo()),
		}
		if roleKeys := j.workflowVisibleOwnerRoleKeys(context.Background(), admin, biz.PermissionWorkflowTaskRead); len(roleKeys) != 0 {
			t.Fatalf("fixed customer without active revision must fail closed, got %#v", roleKeys)
		}
	})

	t.Run("fixed customer repository error", func(t *testing.T) {
		t.Setenv("ERP_CUSTOMER_KEY", "yoyoosun")
		repo := newServiceCustomerConfigRepo()
		repo.activeErr = errors.New("customer config repository unavailable")
		j := &jsonrpcDispatcher{
			log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
			customerConfigUC: biz.NewCustomerConfigUsecase(repo),
		}
		if roleKeys := j.workflowVisibleOwnerRoleKeys(context.Background(), admin, biz.PermissionWorkflowTaskRead); len(roleKeys) != 0 {
			t.Fatalf("fixed customer repository error must fail closed, got %#v", roleKeys)
		}
	})

	t.Run("demo runtime keeps explicit builtin fallback", func(t *testing.T) {
		t.Setenv("ERP_CUSTOMER_KEY", biz.DefaultCustomerKey)
		j := &jsonrpcDispatcher{
			log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
			customerConfigUC: biz.NewCustomerConfigUsecase(newServiceCustomerConfigRepo()),
		}
		roleKeys := j.workflowVisibleOwnerRoleKeys(context.Background(), admin, biz.PermissionWorkflowTaskRead)
		if len(roleKeys) != 1 || roleKeys[0] != biz.WarehouseRoleKey {
			t.Fatalf("demo fallback roles = %#v", roleKeys)
		}
	})
}

func TestWorkflowTaskAccessRequiresEligibleOwnerRoleOrExactAssignee(t *testing.T) {
	admin := workflowJSONRPCAdmin(
		[]string{biz.WarehouseRoleKey},
		biz.PermissionWorkflowTaskRead,
		biz.PermissionWorkflowTaskUpdate,
		biz.PermissionWorkflowTaskComplete,
	)
	task := &biz.WorkflowTask{
		ID:            701,
		TaskStatusKey: "ready",
		OwnerRoleKey:  biz.WarehouseRoleKey,
	}

	if workflowAdminCanViewTask(admin, task, nil) ||
		workflowAdminCanHandleTask(admin, task, "done", nil) ||
		workflowAdminCanUrgeTask(admin, task, nil) {
		t.Fatal("raw owner role must not bypass an empty customer-eligible role set")
	}

	pmcAdmin := workflowJSONRPCAdmin([]string{biz.PMCRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskUpdate)
	if workflowAdminCanViewTask(pmcAdmin, task, nil) {
		t.Fatal("PMC oversight view must still require an eligible customer role")
	}
	if !workflowAdminCanViewTask(pmcAdmin, task, []string{biz.PMCRoleKey}) {
		t.Fatal("eligible PMC role must keep oversight view access")
	}

	if !workflowAdminCanViewTask(admin, task, []string{biz.WarehouseRoleKey}) ||
		!workflowAdminCanHandleTask(admin, task, "done", []string{biz.WarehouseRoleKey}) ||
		!workflowAdminCanUrgeTask(admin, task, []string{biz.WarehouseRoleKey}) {
		t.Fatal("matching customer-eligible warehouse role must keep ordinary workflow access")
	}

	assigneeID := admin.ID
	assignedTask := *task
	assignedTask.AssigneeID = &assigneeID
	if !workflowAdminCanViewTask(admin, &assignedTask, nil) ||
		!workflowAdminCanHandleTask(admin, &assignedTask, "done", nil) ||
		!workflowAdminCanUrgeTask(admin, &assignedTask, nil) {
		t.Fatal("exact assignee must remain allowed without owner-role eligibility")
	}
}

func TestWorkflowTaskUrgeAndBreakGlassSpecialRolesRemainAvailable(t *testing.T) {
	task := &biz.WorkflowTask{ID: 702, TaskStatusKey: "ready", OwnerRoleKey: biz.WarehouseRoleKey}
	for _, roleKey := range []string{biz.PMCRoleKey, biz.BossRoleKey} {
		admin := workflowJSONRPCAdmin([]string{roleKey}, biz.PermissionWorkflowTaskUpdate)
		if !workflowAdminCanUrgeTask(admin, task, nil) {
			t.Fatalf("%s must keep oversight urge access", roleKey)
		}
	}
	superAdmin := workflowJSONRPCAdmin([]string{biz.AdminRoleKey}, biz.PermissionWorkflowTaskUpdate, biz.PermissionWorkflowTaskComplete)
	superAdmin.IsSuperAdmin = true
	if !workflowAdminCanUrgeTask(superAdmin, task, nil) {
		t.Fatal("super admin must keep urge access")
	}
	if !workflowAdminCanUseBreakGlass(superAdmin, task, "done") {
		t.Fatal("super admin must keep explicit break-glass access")
	}
	if workflowAdminCanUseBreakGlass(workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, biz.PermissionWorkflowTaskComplete), task, "done") {
		t.Fatal("ordinary workflow owner must not gain break-glass access")
	}
}

func TestJsonrpcDispatcherWorkflowExplainUsesCustomerEligibleOwnerDecision(t *testing.T) {
	tests := []struct {
		name         string
		profile      biz.RoleProfileInput
		wantAllowed  bool
		wantActorKey string
	}{
		{
			name:         "matching warehouse profile remains effective",
			profile:      biz.RoleProfileInput{RoleKey: biz.WarehouseRoleKey, DisplayName: "仓库"},
			wantAllowed:  true,
			wantActorKey: biz.WarehouseRoleKey,
		},
		{
			name:    "revoked warehouse profile is not reported as effective owner",
			profile: biz.RoleProfileInput{RoleKey: biz.WarehouseRoleKey, DisplayName: "仓库", Revokes: []string{biz.PermissionWorkflowTaskComplete}},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv("ERP_CUSTOMER_KEY", biz.DefaultCustomerKey)
			task := &biz.WorkflowTask{
				ID:            703,
				TaskGroup:     "warehouse_inbound",
				SourceType:    "inbound",
				SourceID:      1,
				TaskStatusKey: "ready",
				OwnerRoleKey:  biz.WarehouseRoleKey,
				Payload:       map[string]any{},
			}
			admin := workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, biz.PermissionWorkflowTaskComplete)
			j := &jsonrpcDispatcher{
				log:         log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
				adminReader: stubAdminAccountReader{admin: admin},
				customerConfigUC: workflowCustomerConfigUCWithMembershipsEntitlementsAndProfiles(
					[]biz.WorkPoolMembershipInput{{PoolKey: biz.WarehouseRoleKey, RoleKey: biz.WarehouseRoleKey, Enabled: true}},
					[]biz.AccessEntitlementInput{{
						RoleKey:       biz.WarehouseRoleKey,
						CapabilityKey: biz.PermissionWorkflowTaskComplete,
						ScopeType:     "customer",
						ScopeValue:    biz.DefaultCustomerKey,
						Enabled:       true,
					}},
					[]biz.RoleProfileInput{tt.profile},
				),
			}
			action := j.workflowTaskActionAccessToMap(workflowJSONRPCAdminContext(), admin, task, workflowTaskActionExplainContract{
				ActionKey:          "complete",
				StatusKey:          "done",
				RequiredPermission: biz.PermissionWorkflowTaskComplete,
			})
			if action["allowed"] != tt.wantAllowed {
				t.Fatalf("allowed = %#v, want %v; action=%#v", action["allowed"], tt.wantAllowed, action)
			}
			if action["owner_role_matched"] != tt.wantAllowed {
				t.Fatalf("owner_role_matched = %#v, want %v; action=%#v", action["owner_role_matched"], tt.wantAllowed, action)
			}
			if action["actor_role_key"] != tt.wantActorKey {
				t.Fatalf("actor_role_key = %#v, want %q; action=%#v", action["actor_role_key"], tt.wantActorKey, action)
			}
			visibleRoleKeys, ok := action["visible_owner_role_keys"].([]any)
			if !ok || anyStringSliceContains(visibleRoleKeys, biz.WarehouseRoleKey) != tt.wantAllowed {
				t.Fatalf("visible owner roles must reuse effective decision, got %#v", action["visible_owner_role_keys"])
			}
			configuredRoleKeys, ok := action["configured_candidate_owner_role_keys"].([]any)
			if !ok || anyStringSliceContains(configuredRoleKeys, biz.WarehouseRoleKey) != tt.wantAllowed {
				t.Fatalf("configured candidates must honor the same profile decision, got %#v", action["configured_candidate_owner_role_keys"])
			}
		})
	}
}

func TestJsonrpcDispatcher_WorkflowListTasksIncludesCustomerWorkPoolScope(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{}
	j := &jsonrpcDispatcher{
		log:         log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionWorkflowTaskRead)},
		workflowUC:  biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithMemberships([]biz.WorkPoolMembershipInput{
			{PoolKey: "warehouse", RoleKey: biz.WarehouseRoleKey, UserID: 7, Strategy: "direct_user_pool", Enabled: true},
		}),
	}
	params, err := structpb.NewStruct(map[string]any{"limit": float64(25)})
	if err != nil {
		t.Fatalf("build params failed: %v", err)
	}

	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "list_tasks", "1", params)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("expected OK response, got %#v", res)
	}
	got := map[string]bool{}
	for _, roleKey := range repo.listTaskFilter.VisibilityScope.StandaloneVisibleOwnerRoleKeys {
		got[roleKey] = true
	}
	if !got[biz.SalesRoleKey] || !got[biz.WarehouseRoleKey] {
		t.Fatalf("expected sales and warehouse visibility, got %#v", repo.listTaskFilter.VisibilityScope)
	}
	if got[biz.FinanceRoleKey] {
		t.Fatalf("finance visibility must not be added without matching responsibility pool")
	}
}

func TestJsonrpcDispatcher_WorkflowListTasksRequiresCustomerWorkPoolReadEntitlement(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{}
	j := &jsonrpcDispatcher{
		log:         log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionWorkflowTaskRead)},
		workflowUC:  biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithMembershipsAndEntitlements(
			[]biz.WorkPoolMembershipInput{
				{PoolKey: "warehouse", RoleKey: biz.WarehouseRoleKey, UserID: 7, Strategy: "direct_user_pool", Enabled: true},
			},
			[]biz.AccessEntitlementInput{
				{RoleKey: biz.WarehouseRoleKey, CapabilityKey: biz.PermissionWorkflowTaskRead, ScopeType: "customer", ScopeValue: "other_customer", Enabled: true},
				{RoleKey: biz.WarehouseRoleKey, CapabilityKey: biz.PermissionWorkflowTaskUpdate, ScopeType: "customer", ScopeValue: biz.DefaultCustomerKey, Enabled: true},
			},
		),
	}
	params, err := structpb.NewStruct(map[string]any{"limit": float64(25)})
	if err != nil {
		t.Fatalf("build params failed: %v", err)
	}

	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "list_tasks", "1", params)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("expected OK response, got %#v", res)
	}
	got := map[string]bool{}
	for _, roleKey := range repo.listTaskFilter.VisibilityScope.StandaloneVisibleOwnerRoleKeys {
		got[roleKey] = true
	}
	if got[biz.WarehouseRoleKey] {
		t.Fatalf("warehouse visibility must require same-role same-scope workflow.task.read entitlement, got %#v", repo.listTaskFilter.VisibilityScope)
	}
}

func TestJsonrpcDispatcher_WorkflowActionAllowsCustomerWorkPoolScope(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{
		currentTask: &biz.WorkflowTask{
			ID:            1,
			TaskGroup:     "warehouse_inbound",
			SourceType:    "inbound",
			SourceID:      1,
			TaskStatusKey: "ready",
			OwnerRoleKey:  biz.WarehouseRoleKey,
			Payload:       map[string]any{},
		},
	}
	j := &jsonrpcDispatcher{
		log:         log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskComplete)},
		workflowUC:  biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithMemberships([]biz.WorkPoolMembershipInput{
			{PoolKey: "warehouse", RoleKey: biz.WarehouseRoleKey, UserID: 7, Strategy: "direct_user_pool", Enabled: true},
		}),
	}
	params, err := structpb.NewStruct(map[string]any{
		"task_id":          float64(1),
		"expected_version": float64(1),
		"idempotency_key":  "workflow-work-pool-complete-1",
		"action_key":       "complete",
		"payload":          map[string]any{},
	})
	if err != nil {
		t.Fatalf("build params failed: %v", err)
	}

	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "complete_task_action", "1", params)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("expected OK response, got %#v", res)
	}
	if repo.updateInput == nil || repo.updateInput.TaskStatusKey != "done" {
		t.Fatalf("expected workflow status update, got %#v", repo.updateInput)
	}
	if repo.updateActorRoleKey != biz.WarehouseRoleKey {
		t.Fatalf("expected actor role from work pool owner, got %q", repo.updateActorRoleKey)
	}
}

func TestJsonrpcDispatcher_WorkflowActionRequiresCustomerWorkPoolActionEntitlement(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{
		currentTask: &biz.WorkflowTask{
			ID:            1,
			TaskGroup:     "warehouse_inbound",
			SourceType:    "inbound",
			SourceID:      1,
			TaskStatusKey: "ready",
			OwnerRoleKey:  biz.WarehouseRoleKey,
			Payload:       map[string]any{},
		},
	}
	j := &jsonrpcDispatcher{
		log:         log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskComplete)},
		workflowUC:  biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithMembershipsAndEntitlements(
			[]biz.WorkPoolMembershipInput{
				{PoolKey: "warehouse", RoleKey: biz.WarehouseRoleKey, UserID: 7, Strategy: "direct_user_pool", Enabled: true},
			},
			[]biz.AccessEntitlementInput{
				{RoleKey: biz.WarehouseRoleKey, CapabilityKey: biz.PermissionWorkflowTaskRead, ScopeType: "customer", ScopeValue: biz.DefaultCustomerKey, Enabled: true},
				{RoleKey: biz.WarehouseRoleKey, CapabilityKey: biz.PermissionWorkflowTaskUpdate, ScopeType: "customer", ScopeValue: biz.DefaultCustomerKey, Enabled: true},
				{RoleKey: biz.WarehouseRoleKey, CapabilityKey: biz.PermissionWorkflowTaskComplete, ScopeType: "customer", ScopeValue: "other_customer", Enabled: true},
			},
		),
	}
	params, err := structpb.NewStruct(map[string]any{
		"task_id":          float64(1),
		"expected_version": float64(1),
		"idempotency_key":  "workflow-work-pool-denied-1",
		"action_key":       "complete",
		"payload":          map[string]any{},
	})
	if err != nil {
		t.Fatalf("build params failed: %v", err)
	}

	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "complete_task_action", "1", params)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if res == nil || res.Code != errcode.PermissionDenied.Code {
		t.Fatalf("expected permission denied, got %#v", res)
	}
	if repo.updateInput != nil {
		t.Fatalf("task completion must not use another role or scope permission with work pool membership: %#v", repo.updateInput)
	}
}

func TestJsonrpcDispatcher_WorkflowActionRequiresAuthoritativeSourceReadAccess(t *testing.T) {
	task := workflowAssignmentShipmentSourceTask()
	repo := &stubWorkflowJSONRPCRepo{currentTask: task}
	j := &jsonrpcDispatcher{
		log: log.NewHelper(log.With(
			log.NewStdLogger(io.Discard),
			"module",
			"service.jsonrpc.workflow_source_access.test",
		)),
		adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin(
			[]string{biz.WarehouseRoleKey},
			biz.PermissionWorkflowTaskRead,
			biz.PermissionWorkflowTaskComplete,
		)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params := mustJSONRPCStruct(t, map[string]any{
		"task_id":          float64(task.ID),
		"expected_version": float64(task.Version),
		"idempotency_key":  "workflow-source-access-denied",
		"action_key":       "complete",
		"payload":          map[string]any{},
	})

	_, res, err := j.handleWorkflow(
		workflowJSONRPCAdminContext(),
		"complete_task_action",
		"source-access-denied",
		params,
	)
	if err != nil {
		t.Fatalf("source access denial transport error: %v", err)
	}
	if res == nil || res.Code != errcode.PermissionDenied.Code {
		t.Fatalf("expected source access permission denied, got %#v", res)
	}
	if repo.updateInput != nil {
		t.Fatalf("source access denial must not update the task: %#v", repo.updateInput)
	}
}

func TestJsonrpcDispatcher_WorkflowActionExactReplaySurvivesSourceReadPermissionLoss(t *testing.T) {
	task := workflowAssignmentShipmentSourceTask()
	task.TaskStatusKey = "done"
	task.Version = 4
	repo := &stubWorkflowJSONRPCRepo{currentTask: task}
	repo.resolveMutation = func(taskID int, idempotencyKey string, intentHash string) (*biz.WorkflowTask, bool, error) {
		if taskID != task.ID ||
			idempotencyKey != "workflow-source-access-replay" ||
			strings.TrimSpace(intentHash) == "" {
			return nil, false, nil
		}
		return task, true, nil
	}
	j := &jsonrpcDispatcher{
		log: log.NewHelper(log.With(
			log.NewStdLogger(io.Discard),
			"module",
			"service.jsonrpc.workflow_source_access_replay.test",
		)),
		adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin(
			[]string{biz.WarehouseRoleKey},
			biz.PermissionWorkflowTaskRead,
			biz.PermissionWorkflowTaskComplete,
		)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params := mustJSONRPCStruct(t, map[string]any{
		"task_id":          float64(task.ID),
		"expected_version": float64(3),
		"idempotency_key":  "workflow-source-access-replay",
		"action_key":       "complete",
		"payload":          map[string]any{},
	})

	_, res, err := j.handleWorkflow(
		workflowJSONRPCAdminContext(),
		"complete_task_action",
		"source-access-replay",
		params,
	)
	if err != nil {
		t.Fatalf("source access exact replay transport error: %v", err)
	}
	if res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("exact replay must survive later source read permission loss, got %#v", res)
	}
	if repo.updateCalls != 0 || repo.updateInput != nil {
		t.Fatalf(
			"exact replay must not rewrite the task after source read permission loss: calls=%d input=%#v",
			repo.updateCalls,
			repo.updateInput,
		)
	}
}
