package service

import (
	"io"
	"strings"
	"testing"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/go-kratos/kratos/v2/log"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestJsonrpcDispatcher_WorkflowExplainTaskAssignment(t *testing.T) {
	assigneeID := 7
	tests := []struct {
		name           string
		admin          *biz.AdminUser
		currentTask    *biz.WorkflowTask
		wantCanHandle  bool
		wantCanUrge    bool
		wantReasonCode string
	}{
		{
			name:           "owner role can handle",
			admin:          workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskComplete),
			currentTask:    &biz.WorkflowTask{ID: 91, TaskGroup: "warehouse_inbound", SourceType: "accessories-purchase", SourceID: 1, TaskStatusKey: "ready", OwnerRoleKey: biz.WarehouseRoleKey, Payload: map[string]any{}},
			wantCanHandle:  true,
			wantCanUrge:    true,
			wantReasonCode: "owner_role_matched",
		},
		{
			name:           "assigned admin can handle without owner role",
			admin:          workflowJSONRPCAdmin([]string{biz.FinanceRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskComplete),
			currentTask:    &biz.WorkflowTask{ID: 92, TaskGroup: "warehouse_inbound", SourceType: "accessories-purchase", SourceID: 1, TaskStatusKey: "ready", OwnerRoleKey: biz.WarehouseRoleKey, AssigneeID: &assigneeID, Payload: map[string]any{}},
			wantCanHandle:  true,
			wantCanUrge:    true,
			wantReasonCode: "assigned_to_current_admin",
		},
		{
			name:           "pmc can urge only",
			admin:          workflowJSONRPCAdmin([]string{biz.PMCRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskUpdate),
			currentTask:    &biz.WorkflowTask{ID: 93, TaskGroup: "warehouse_inbound", SourceType: "accessories-purchase", SourceID: 1, TaskStatusKey: "ready", OwnerRoleKey: biz.WarehouseRoleKey, Payload: map[string]any{}},
			wantCanHandle:  false,
			wantCanUrge:    true,
			wantReasonCode: "can_urge_only",
		},
		{
			name: "super admin can urge but cannot handle business task without owner role",
			admin: func() *biz.AdminUser {
				admin := workflowJSONRPCAdmin([]string{biz.AdminRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskUpdate, biz.PermissionWorkflowTaskComplete)
				admin.IsSuperAdmin = true
				return admin
			}(),
			currentTask: &biz.WorkflowTask{
				ID:            95,
				TaskCode:      biz.WorkflowSourceTaskCode(biz.WorkflowSourceTaskShipmentReleaseGroup, 1),
				TaskGroup:     biz.WorkflowSourceTaskShipmentReleaseGroup,
				SourceType:    biz.WorkflowSourceTaskShipmentSourceType,
				SourceID:      1,
				TaskStatusKey: "ready",
				OwnerRoleKey:  biz.WarehouseRoleKey,
				Payload: map[string]any{
					"source_task_contract":    biz.WorkflowSourceTaskContractV1,
					"source_task_producer":    biz.WorkflowSourceTaskShipmentSubmitReleaseProducer,
					"source_task_intent_hash": strings.Repeat("a", 64),
					"shipment_id":             float64(1),
					"shipment_release":        true,
				},
			},
			wantCanHandle:  false,
			wantCanUrge:    true,
			wantReasonCode: "can_urge_only",
		},
		{
			name:           "terminal task stays readonly",
			admin:          workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskComplete),
			currentTask:    &biz.WorkflowTask{ID: 94, TaskGroup: "warehouse_inbound", SourceType: "accessories-purchase", SourceID: 1, TaskStatusKey: "done", OwnerRoleKey: biz.WarehouseRoleKey, Payload: map[string]any{}},
			wantCanHandle:  false,
			wantCanUrge:    false,
			wantReasonCode: "terminal_task",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			repo := &stubWorkflowJSONRPCRepo{currentTask: tt.currentTask}
			j := &jsonrpcDispatcher{
				log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
				adminReader:      stubAdminAccountReader{admin: tt.admin},
				workflowUC:       biz.NewWorkflowUsecase(repo),
				customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
			}
			params, err := structpb.NewStruct(map[string]any{"task_id": float64(tt.currentTask.ID)})
			if err != nil {
				t.Fatalf("build params failed: %v", err)
			}

			_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "explain_task_assignment", "1", params)
			if err != nil {
				t.Fatalf("expected nil err, got %v", err)
			}
			if res == nil || res.Code != errcode.OK.Code {
				t.Fatalf("expected OK response, got %#v", res)
			}
			assignment, ok := res.Data.AsMap()["assignment"].(map[string]any)
			if !ok {
				t.Fatalf("expected assignment map, got %#v", res.Data.AsMap())
			}
			if assignment["visible"] != true {
				t.Fatalf("expected visible=true, got %#v", assignment["visible"])
			}
			if assignment["can_handle"] != tt.wantCanHandle {
				t.Fatalf("expected can_handle=%v, got %#v", tt.wantCanHandle, assignment["can_handle"])
			}
			if assignment["can_urge"] != tt.wantCanUrge {
				t.Fatalf("expected can_urge=%v, got %#v", tt.wantCanUrge, assignment["can_urge"])
			}
			if assignment["reason_code"] != tt.wantReasonCode {
				t.Fatalf("expected reason_code %q, got %#v", tt.wantReasonCode, assignment["reason_code"])
			}
			requiredPermissions, ok := assignment["action_required_permissions"].(map[string]any)
			if !ok {
				t.Fatalf("expected action_required_permissions map, got %#v", assignment["action_required_permissions"])
			}
			if requiredPermissions["complete"] != biz.WorkflowStatusActionPermission("done", tt.currentTask) ||
				requiredPermissions["block"] != biz.WorkflowStatusActionPermission("blocked", tt.currentTask) ||
				requiredPermissions["reject"] != biz.WorkflowStatusActionPermission("rejected", tt.currentTask) ||
				requiredPermissions["urge"] != biz.PermissionWorkflowTaskUpdate {
				t.Fatalf("unexpected action_required_permissions %#v", requiredPermissions)
			}
		})
	}
}

func TestJsonrpcDispatcher_WorkflowExplainTaskAssignmentReportsActionScopeMatches(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{
		currentTask: &biz.WorkflowTask{
			ID:            95,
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
	params, err := structpb.NewStruct(map[string]any{"task_id": float64(95)})
	if err != nil {
		t.Fatalf("build params failed: %v", err)
	}

	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "explain_task_assignment", "1", params)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("expected OK response, got %#v", res)
	}
	assignment, ok := res.Data.AsMap()["assignment"].(map[string]any)
	if !ok {
		t.Fatalf("expected assignment map, got %#v", res.Data.AsMap())
	}
	if assignment["work_pool_role_matched"] != true ||
		assignment["work_pool_entitlement_scope_matched"] != true {
		t.Fatalf("expected read-scope work pool match in assignment, got %#v", assignment)
	}
	readCandidateRoleKeys, ok := assignment["read_candidate_owner_role_keys"].([]any)
	if !ok {
		t.Fatalf("expected read_candidate_owner_role_keys, got %#v", assignment["read_candidate_owner_role_keys"])
	}
	if !anyStringSliceContains(readCandidateRoleKeys, biz.WarehouseRoleKey) {
		t.Fatalf("read candidate roles should include same-scope warehouse, got %#v", readCandidateRoleKeys)
	}
	configuredReadCandidateRoleKeys, ok := assignment["configured_read_candidate_owner_role_keys"].([]any)
	if !ok {
		t.Fatalf("expected configured_read_candidate_owner_role_keys, got %#v", assignment["configured_read_candidate_owner_role_keys"])
	}
	if !anyStringSliceContains(configuredReadCandidateRoleKeys, biz.WarehouseRoleKey) {
		t.Fatalf("configured read candidates should include same-scope warehouse, got %#v", configuredReadCandidateRoleKeys)
	}
	if assignment["configured_candidate_owner_pool_key"] != biz.WarehouseRoleKey {
		t.Fatalf("expected configured_candidate_owner_pool_key warehouse, got %#v", assignment["configured_candidate_owner_pool_key"])
	}
	actionCandidateRoleKeys, ok := assignment["action_candidate_owner_role_keys"].(map[string]any)
	if !ok {
		t.Fatalf("expected action_candidate_owner_role_keys map, got %#v", assignment["action_candidate_owner_role_keys"])
	}
	configuredActionCandidateRoleKeys, ok := assignment["action_configured_candidate_owner_role_keys"].(map[string]any)
	if !ok {
		t.Fatalf("expected action_configured_candidate_owner_role_keys map, got %#v", assignment["action_configured_candidate_owner_role_keys"])
	}
	completeCandidates, ok := actionCandidateRoleKeys["complete"].([]any)
	if !ok {
		t.Fatalf("expected complete candidate role list, got %#v", actionCandidateRoleKeys["complete"])
	}
	urgeCandidates, ok := actionCandidateRoleKeys["urge"].([]any)
	if !ok {
		t.Fatalf("expected urge candidate role list, got %#v", actionCandidateRoleKeys["urge"])
	}
	configuredCompleteCandidates, ok := configuredActionCandidateRoleKeys["complete"].([]any)
	if !ok {
		t.Fatalf("expected configured complete candidate role list, got %#v", configuredActionCandidateRoleKeys["complete"])
	}
	configuredUrgeCandidates, ok := configuredActionCandidateRoleKeys["urge"].([]any)
	if !ok {
		t.Fatalf("expected configured urge candidate role list, got %#v", configuredActionCandidateRoleKeys["urge"])
	}
	if anyStringSliceContains(completeCandidates, biz.WarehouseRoleKey) {
		t.Fatalf("complete candidates must not include another customer scope, got %#v", completeCandidates)
	}
	if !anyStringSliceContains(urgeCandidates, biz.WarehouseRoleKey) {
		t.Fatalf("urge candidates should include same-scope workflow.task.update entitlement, got %#v", urgeCandidates)
	}
	if anyStringSliceContains(configuredCompleteCandidates, biz.WarehouseRoleKey) {
		t.Fatalf("configured complete candidates must not include another customer scope, got %#v", configuredCompleteCandidates)
	}
	if !anyStringSliceContains(configuredUrgeCandidates, biz.WarehouseRoleKey) {
		t.Fatalf("configured urge candidates should include same-scope workflow.task.update entitlement, got %#v", configuredUrgeCandidates)
	}
	configuredSources, ok := assignment["action_configured_candidate_sources"].(map[string]any)
	if !ok {
		t.Fatalf("expected action_configured_candidate_sources map, got %#v", assignment["action_configured_candidate_sources"])
	}
	if configuredSources["complete"] != "active_customer_config" || configuredSources["urge"] != "active_customer_config" {
		t.Fatalf("unexpected configured candidate sources %#v", configuredSources)
	}
	domainCommandEntries, ok := assignment["action_domain_command_entries"].(map[string]any)
	if !ok {
		t.Fatalf("expected action_domain_command_entries map, got %#v", assignment["action_domain_command_entries"])
	}
	completeDomainEntry, ok := domainCommandEntries["complete"].(map[string]any)
	if !ok {
		t.Fatalf("expected complete domain command entry, got %#v", domainCommandEntries["complete"])
	}
	if completeDomainEntry["enabled"] != false || completeDomainEntry["will_write_fact"] != false {
		t.Fatalf("complete domain command entry must stay disabled, got %#v", completeDomainEntry)
	}
	if completeDomainEntry["source"] != "guarded_no_domain_command_contract" {
		t.Fatalf("expected guarded complete domain command source, got %#v", completeDomainEntry["source"])
	}
	urgeDomainEntry, ok := domainCommandEntries["urge"].(map[string]any)
	if !ok {
		t.Fatalf("expected urge domain command entry, got %#v", domainCommandEntries["urge"])
	}
	urgeBlockedReasons, ok := urgeDomainEntry["blocked_reasons"].([]any)
	if !ok || !anyStringSliceContains(urgeBlockedReasons, "urge_action_never_posts_domain_fact") {
		t.Fatalf("expected urge action never posts fact, got %#v", urgeDomainEntry)
	}
	scopeMatches, ok := assignment["action_work_pool_scope_matches"].(map[string]any)
	if !ok {
		t.Fatalf("expected action_work_pool_scope_matches map, got %#v", assignment["action_work_pool_scope_matches"])
	}
	if scopeMatches["complete"] != false {
		t.Fatalf("complete must not match another customer scope, got %#v", scopeMatches)
	}
	if scopeMatches["urge"] != true {
		t.Fatalf("urge should match same-scope workflow.task.update entitlement, got %#v", scopeMatches)
	}
}
