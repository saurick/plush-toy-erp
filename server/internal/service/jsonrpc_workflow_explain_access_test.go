package service

import (
	"io"
	"testing"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/go-kratos/kratos/v2/log"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestJsonrpcDispatcher_WorkflowReadOnlyTaskExplainRequiresCanonicalTaskID(t *testing.T) {
	tests := []struct {
		name   string
		method string
		params map[string]any
	}{
		{
			name:   "explain action rejects non-contract id field",
			method: "explain_action_access",
			params: map[string]any{
				"id":         float64(1),
				"action_key": "complete",
			},
		},
		{
			name:   "explain assignment rejects non-contract id field",
			method: "explain_task_assignment",
			params: map[string]any{
				"id": float64(1),
			},
		},
		{
			name:   "explain action requires formal task id",
			method: "explain_action_access",
			params: map[string]any{
				"action_key": "complete",
			},
		},
		{
			name:   "explain assignment requires formal task id",
			method: "explain_task_assignment",
			params: map[string]any{},
		},
		{
			name:   "explain action rejects string task id",
			method: "explain_action_access",
			params: map[string]any{
				"task_id":    "1",
				"action_key": "complete",
			},
		},
		{
			name:   "explain assignment rejects fractional task id",
			method: "explain_task_assignment",
			params: map[string]any{
				"task_id": float64(1.5),
			},
		},
		{
			name:   "explain assignment rejects unknown action key",
			method: "explain_task_assignment",
			params: map[string]any{
				"task_id":    float64(1),
				"action_key": "complete",
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			repo := &stubWorkflowJSONRPCRepo{
				currentTask: &biz.WorkflowTask{ID: 1, TaskGroup: "purchase_iqc", TaskStatusKey: "ready", OwnerRoleKey: biz.QualityRoleKey, Payload: map[string]any{}},
			}
			j := &jsonrpcDispatcher{
				log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
				adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, biz.PermissionWorkflowTaskRead)},
				workflowUC:       biz.NewWorkflowUsecase(repo),
				customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
			}
			params, err := structpb.NewStruct(tt.params)
			if err != nil {
				t.Fatalf("build params failed: %v", err)
			}

			_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), tt.method, "1", params)
			if err != nil {
				t.Fatalf("expected nil err, got %v", err)
			}
			if res == nil || res.Code != errcode.InvalidParam.Code {
				t.Fatalf("expected invalid param, got %#v", res)
			}
		})
	}
}

func TestJsonrpcDispatcher_WorkflowExplainActionAccess(t *testing.T) {
	assigneeID := 7
	tests := []struct {
		name             string
		admin            *biz.AdminUser
		currentTask      *biz.WorkflowTask
		actionKey        string
		wantAllowed      bool
		wantReasonCode   string
		wantPermission   string
		wantActorRoleKey string
		wantSourceCode   string
	}{
		{
			name:             "owner can complete with complete permission",
			admin:            workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskComplete),
			currentTask:      &biz.WorkflowTask{ID: 71, TaskGroup: "purchase_iqc", SourceType: "accessories-purchase", SourceID: 1, TaskStatusKey: "ready", OwnerRoleKey: biz.QualityRoleKey, Payload: map[string]any{}},
			actionKey:        "complete",
			wantAllowed:      true,
			wantReasonCode:   "allowed",
			wantPermission:   biz.PermissionWorkflowTaskComplete,
			wantActorRoleKey: biz.QualityRoleKey,
		},
		{
			name:  "boss owner can approve inventory adjustment with exact specialized permission",
			admin: workflowJSONRPCAdmin([]string{biz.BossRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWarehouseAdjustmentApprove),
			currentTask: func() *biz.WorkflowTask {
				capability := biz.PermissionWarehouseAdjustmentApprove
				return &biz.WorkflowTask{
					ID:                    77,
					TaskGroup:             "inventory_adjustment_approval",
					SourceType:            "inventory-operation",
					SourceID:              1,
					TaskStatusKey:         "ready",
					OwnerRoleKey:          biz.BossRoleKey,
					RequiredCapabilityKey: &capability,
					Payload:               map[string]any{},
				}
			}(),
			actionKey:        "complete",
			wantAllowed:      true,
			wantReasonCode:   "allowed",
			wantPermission:   biz.PermissionWarehouseAdjustmentApprove,
			wantActorRoleKey: biz.BossRoleKey,
		},
		{
			name:             "reject explains missing reject permission",
			admin:            workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskUpdate),
			currentTask:      &biz.WorkflowTask{ID: 72, TaskGroup: "purchase_iqc", SourceType: "accessories-purchase", SourceID: 1, TaskStatusKey: "ready", OwnerRoleKey: biz.QualityRoleKey, Payload: map[string]any{}},
			actionKey:        "reject",
			wantAllowed:      false,
			wantReasonCode:   "missing_permission",
			wantPermission:   biz.PermissionWorkflowTaskReject,
			wantActorRoleKey: biz.QualityRoleKey,
		},
		{
			name:             "owner can block with update permission",
			admin:            workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskUpdate),
			currentTask:      &biz.WorkflowTask{ID: 76, TaskGroup: "purchase_iqc", SourceType: "accessories-purchase", SourceID: 1, TaskStatusKey: "ready", OwnerRoleKey: biz.QualityRoleKey, Payload: map[string]any{}},
			actionKey:        "block",
			wantAllowed:      true,
			wantReasonCode:   "allowed",
			wantPermission:   biz.PermissionWorkflowTaskUpdate,
			wantActorRoleKey: biz.QualityRoleKey,
		},
		{
			name:             "assigned admin can complete without owner role",
			admin:            workflowJSONRPCAdmin([]string{biz.FinanceRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskComplete),
			currentTask:      &biz.WorkflowTask{ID: 73, TaskGroup: "purchase_iqc", SourceType: "accessories-purchase", SourceID: 1, TaskStatusKey: "ready", OwnerRoleKey: biz.QualityRoleKey, AssigneeID: &assigneeID, Payload: map[string]any{}},
			actionKey:        "complete",
			wantAllowed:      true,
			wantReasonCode:   "allowed",
			wantPermission:   biz.PermissionWorkflowTaskComplete,
			wantActorRoleKey: biz.FinanceRoleKey,
		},
		{
			name:             "terminal task explains readonly",
			admin:            workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskComplete),
			currentTask:      &biz.WorkflowTask{ID: 74, TaskGroup: "purchase_iqc", SourceType: "accessories-purchase", SourceID: 1, TaskStatusKey: "done", OwnerRoleKey: biz.QualityRoleKey, Payload: map[string]any{}},
			actionKey:        "complete",
			wantAllowed:      false,
			wantReasonCode:   "terminal_task",
			wantPermission:   biz.PermissionWorkflowTaskComplete,
			wantActorRoleKey: biz.QualityRoleKey,
		},
		{
			name:             "pmc can urge but cannot complete owner task",
			admin:            workflowJSONRPCAdmin([]string{biz.PMCRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskUpdate),
			currentTask:      &biz.WorkflowTask{ID: 75, TaskGroup: "warehouse_inbound", SourceType: "accessories-purchase", SourceID: 1, TaskStatusKey: "ready", OwnerRoleKey: biz.WarehouseRoleKey, Payload: map[string]any{}},
			actionKey:        "urge",
			wantAllowed:      true,
			wantReasonCode:   "allowed",
			wantPermission:   biz.PermissionWorkflowTaskUpdate,
			wantActorRoleKey: biz.PMCRoleKey,
		},
		{
			name:             "owner cannot complete a source task without source read permission",
			admin:            workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskComplete),
			currentTask:      workflowAssignmentShipmentSourceTask(),
			actionKey:        "complete",
			wantAllowed:      false,
			wantReasonCode:   workflowTaskSourceAccessMissingCode,
			wantPermission:   biz.PermissionWorkflowTaskComplete,
			wantActorRoleKey: biz.WarehouseRoleKey,
			wantSourceCode:   workflowTaskSourceAccessMissingCode,
		},
		{
			name:             "owner can complete a source task with source read permission",
			admin:            workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskComplete, biz.PermissionShipmentRead),
			currentTask:      workflowAssignmentShipmentSourceTask(),
			actionKey:        "complete",
			wantAllowed:      true,
			wantReasonCode:   "allowed",
			wantPermission:   biz.PermissionWorkflowTaskComplete,
			wantActorRoleKey: biz.WarehouseRoleKey,
			wantSourceCode:   workflowTaskSourceAccessAllowedCode,
		},
		{
			name:             "urge remains available when source read permission is missing",
			admin:            workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskUpdate),
			currentTask:      workflowAssignmentShipmentSourceTask(),
			actionKey:        "urge",
			wantAllowed:      true,
			wantReasonCode:   "allowed",
			wantPermission:   biz.PermissionWorkflowTaskUpdate,
			wantActorRoleKey: biz.WarehouseRoleKey,
			wantSourceCode:   workflowTaskSourceAccessMissingCode,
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
			params, err := structpb.NewStruct(map[string]any{
				"task_id":    float64(tt.currentTask.ID),
				"action_key": tt.actionKey,
			})
			if err != nil {
				t.Fatalf("build params failed: %v", err)
			}

			_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "explain_action_access", "1", params)
			if err != nil {
				t.Fatalf("expected nil err, got %v", err)
			}
			if res == nil || res.Code != errcode.OK.Code {
				t.Fatalf("expected OK response, got %#v", res)
			}
			action, ok := res.Data.AsMap()["action"].(map[string]any)
			if !ok {
				t.Fatalf("expected action explain map, got %#v", res.Data.AsMap())
			}
			if action["allowed"] != tt.wantAllowed {
				t.Fatalf("expected allowed=%v, got %#v", tt.wantAllowed, action["allowed"])
			}
			if action["reason_code"] != tt.wantReasonCode {
				t.Fatalf("expected reason_code %q, got %#v", tt.wantReasonCode, action["reason_code"])
			}
			if action["required_permission"] != tt.wantPermission {
				t.Fatalf("expected permission %q, got %#v", tt.wantPermission, action["required_permission"])
			}
			if action["actor_role_key"] != tt.wantActorRoleKey {
				t.Fatalf("expected actor_role_key %q, got %#v", tt.wantActorRoleKey, action["actor_role_key"])
			}
			sourceAccess, ok := res.Data.AsMap()["source_access"].(map[string]any)
			if !ok {
				t.Fatalf("expected source_access map, got %#v", res.Data.AsMap()["source_access"])
			}
			wantSourceCode := tt.wantSourceCode
			if wantSourceCode == "" {
				wantSourceCode = workflowTaskSourceAccessNotApplicableCode
			}
			if sourceAccess["reason_code"] != wantSourceCode {
				t.Fatalf("expected source reason_code %q, got %#v", wantSourceCode, sourceAccess["reason_code"])
			}
		})
	}
}

func TestJsonrpcDispatcher_WorkflowExplainActionAccessUsesOptionalCanonicalActionKey(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{
		currentTask: &biz.WorkflowTask{
			ID:            81,
			TaskGroup:     "purchase_iqc",
			SourceType:    "accessories-purchase",
			SourceID:      1,
			TaskStatusKey: "ready",
			OwnerRoleKey:  biz.QualityRoleKey,
			Payload:       map[string]any{},
		},
	}
	j := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskComplete, biz.PermissionWorkflowTaskUpdate, biz.PermissionWorkflowTaskReject)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	_, allRes, err := j.handleWorkflow(
		workflowJSONRPCAdminContext(),
		"explain_action_access",
		"all",
		mustJSONRPCStruct(t, map[string]any{"task_id": float64(81)}),
	)
	if err != nil {
		t.Fatalf("expected nil transport error, got %v", err)
	}
	if allRes == nil || allRes.Code != errcode.OK.Code {
		t.Fatalf("missing action_key must return all actions, got %#v", allRes)
	}
	actions, ok := allRes.Data.AsMap()["actions"].([]any)
	if !ok || len(actions) != 5 {
		t.Fatalf("missing action_key must return five actions, got %#v", allRes.Data.AsMap()["actions"])
	}

	tests := []struct {
		name   string
		params map[string]any
	}{
		{
			name:   "non-contract action field",
			params: map[string]any{"task_id": float64(81), "action": "complete"},
		},
		{
			name:   "non-contract action field alongside canonical key",
			params: map[string]any{"task_id": float64(81), "action": "complete", "action_key": "complete"},
		},
		{
			name:   "non string action key",
			params: map[string]any{"task_id": float64(81), "action_key": float64(1)},
		},
		{
			name:   "empty action key",
			params: map[string]any{"task_id": float64(81), "action_key": "   "},
		},
		{
			name:   "padded action key",
			params: map[string]any{"task_id": float64(81), "action_key": " complete "},
		},
		{
			name:   "unknown field",
			params: map[string]any{"task_id": float64(81), "action_key": "complete", "unexpected": true},
		},
	}
	for _, alias := range []string{"done", "blocked", "rejected", "urge_task", "escalate", "escalate_to_pmc"} {
		tests = append(tests, struct {
			name   string
			params map[string]any
		}{
			name:   "action alias " + alias,
			params: map[string]any{"task_id": float64(81), "action_key": alias},
		})
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, res, err := j.handleWorkflow(
				workflowJSONRPCAdminContext(),
				"explain_action_access",
				"1",
				mustJSONRPCStruct(t, tt.params),
			)
			if err != nil {
				t.Fatalf("expected nil transport error, got %v", err)
			}
			if res == nil || res.Code != errcode.InvalidParam.Code {
				t.Fatalf("non-canonical explain action must return InvalidParam, got %#v", res)
			}
		})
	}
}

func TestJsonrpcDispatcher_WorkflowExplainActionAccessExplainsWorkPoolEntitlement(t *testing.T) {
	tests := []struct {
		name                string
		entitlements        []biz.AccessEntitlementInput
		wantAllowed         bool
		wantActorRoleKey    string
		wantWorkPoolMatched bool
		wantVisibleOwner    bool
		wantScopeMatched    bool
	}{
		{
			name: "membership without same-scope action entitlement is visible for read but cannot complete",
			entitlements: []biz.AccessEntitlementInput{
				{RoleKey: biz.WarehouseRoleKey, CapabilityKey: biz.PermissionWorkflowTaskRead, ScopeType: "customer", ScopeValue: biz.DefaultCustomerKey, Enabled: true},
				{RoleKey: biz.WarehouseRoleKey, CapabilityKey: biz.PermissionWorkflowTaskUpdate, ScopeType: "customer", ScopeValue: biz.DefaultCustomerKey, Enabled: true},
				{RoleKey: biz.WarehouseRoleKey, CapabilityKey: biz.PermissionWorkflowTaskComplete, ScopeType: "customer", ScopeValue: "other_customer", Enabled: true},
			},
			wantAllowed:         false,
			wantActorRoleKey:    biz.SalesRoleKey,
			wantWorkPoolMatched: false,
			wantVisibleOwner:    false,
			wantScopeMatched:    false,
		},
		{
			name: "same-role action entitlement explains work pool match",
			entitlements: []biz.AccessEntitlementInput{
				{RoleKey: biz.WarehouseRoleKey, CapabilityKey: biz.PermissionWorkflowTaskRead, ScopeType: "customer", ScopeValue: biz.DefaultCustomerKey, Enabled: true},
				{RoleKey: biz.WarehouseRoleKey, CapabilityKey: biz.PermissionWorkflowTaskUpdate, ScopeType: "customer", ScopeValue: biz.DefaultCustomerKey, Enabled: true},
				{RoleKey: biz.WarehouseRoleKey, CapabilityKey: biz.PermissionWorkflowTaskComplete, ScopeType: "customer", ScopeValue: biz.DefaultCustomerKey, Enabled: true},
			},
			wantAllowed:         true,
			wantActorRoleKey:    biz.WarehouseRoleKey,
			wantWorkPoolMatched: true,
			wantVisibleOwner:    true,
			wantScopeMatched:    true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			repo := &stubWorkflowJSONRPCRepo{
				currentTask: &biz.WorkflowTask{
					ID:            82,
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
					tt.entitlements,
				),
			}
			params, err := structpb.NewStruct(map[string]any{
				"task_id":    float64(82),
				"action_key": "complete",
			})
			if err != nil {
				t.Fatalf("build params failed: %v", err)
			}

			_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "explain_action_access", "1", params)
			if err != nil {
				t.Fatalf("expected nil err, got %v", err)
			}
			if res == nil || res.Code != errcode.OK.Code {
				t.Fatalf("expected OK response, got %#v", res)
			}
			action, ok := res.Data.AsMap()["action"].(map[string]any)
			if !ok {
				t.Fatalf("expected action explain map, got %#v", res.Data.AsMap())
			}
			if action["owner_role_key"] != biz.WarehouseRoleKey {
				t.Fatalf("expected owner_role_key warehouse, got %#v", action["owner_role_key"])
			}
			if action["required_permission"] != biz.PermissionWorkflowTaskComplete {
				t.Fatalf("expected complete permission, got %#v", action["required_permission"])
			}
			if action["allowed"] != tt.wantAllowed {
				t.Fatalf("expected allowed=%v, got %#v", tt.wantAllowed, action["allowed"])
			}
			if action["actor_role_key"] != tt.wantActorRoleKey {
				t.Fatalf("expected actor_role_key %q, got %#v", tt.wantActorRoleKey, action["actor_role_key"])
			}
			if action["work_pool_role_matched"] != tt.wantWorkPoolMatched {
				t.Fatalf("expected work_pool_role_matched=%v, got %#v", tt.wantWorkPoolMatched, action["work_pool_role_matched"])
			}
			if action["work_pool_entitlement_matched"] != tt.wantWorkPoolMatched {
				t.Fatalf("expected work_pool_entitlement_matched=%v, got %#v", tt.wantWorkPoolMatched, action["work_pool_entitlement_matched"])
			}
			if action["work_pool_entitlement_scope_matched"] != tt.wantScopeMatched {
				t.Fatalf("expected work_pool_entitlement_scope_matched=%v, got %#v", tt.wantScopeMatched, action["work_pool_entitlement_scope_matched"])
			}
			visibleOwnerRoleKeys, ok := action["visible_owner_role_keys"].([]any)
			if !ok {
				t.Fatalf("expected visible_owner_role_keys, got %#v", action["visible_owner_role_keys"])
			}
			candidateOwnerRoleKeys, ok := action["candidate_owner_role_keys"].([]any)
			if !ok {
				t.Fatalf("expected candidate_owner_role_keys, got %#v", action["candidate_owner_role_keys"])
			}
			gotVisibleOwner := false
			for _, roleKey := range visibleOwnerRoleKeys {
				if roleKey == biz.WarehouseRoleKey {
					gotVisibleOwner = true
				}
			}
			if gotVisibleOwner != tt.wantVisibleOwner {
				t.Fatalf("expected warehouse visible owner=%v, got %#v", tt.wantVisibleOwner, visibleOwnerRoleKeys)
			}
			gotCandidateOwner := false
			for _, roleKey := range candidateOwnerRoleKeys {
				if roleKey == biz.WarehouseRoleKey {
					gotCandidateOwner = true
				}
			}
			if gotCandidateOwner != tt.wantVisibleOwner {
				t.Fatalf("expected warehouse candidate owner=%v, got %#v", tt.wantVisibleOwner, candidateOwnerRoleKeys)
			}
			if action["configured_candidate_owner_pool_key"] != biz.WarehouseRoleKey {
				t.Fatalf("expected configured_candidate_owner_pool_key warehouse, got %#v", action["configured_candidate_owner_pool_key"])
			}
			if action["configured_required_capability_key"] != biz.PermissionWorkflowTaskComplete {
				t.Fatalf("expected configured_required_capability_key complete, got %#v", action["configured_required_capability_key"])
			}
			if action["configured_candidate_source"] != "active_customer_config" {
				t.Fatalf("expected active customer config source, got %#v", action["configured_candidate_source"])
			}
			configuredCandidateRoleKeys, ok := action["configured_candidate_owner_role_keys"].([]any)
			if !ok {
				t.Fatalf("expected configured_candidate_owner_role_keys, got %#v", action["configured_candidate_owner_role_keys"])
			}
			gotConfiguredCandidate := anyStringSliceContains(configuredCandidateRoleKeys, biz.WarehouseRoleKey)
			if gotConfiguredCandidate != tt.wantVisibleOwner {
				t.Fatalf("expected configured warehouse candidate=%v, got %#v", tt.wantVisibleOwner, configuredCandidateRoleKeys)
			}
			domainCommandEntry, ok := action["domain_command_entry"].(map[string]any)
			if !ok {
				t.Fatalf("expected domain_command_entry map, got %#v", action["domain_command_entry"])
			}
			if domainCommandEntry["enabled"] != false || domainCommandEntry["will_write_fact"] != false {
				t.Fatalf("domain command entry must stay disabled and readonly, got %#v", domainCommandEntry)
			}
			if domainCommandEntry["source"] != "guarded_no_domain_command_contract" {
				t.Fatalf("expected guarded domain command source, got %#v", domainCommandEntry["source"])
			}
			blockedReasons, ok := domainCommandEntry["blocked_reasons"].([]any)
			if !ok || !anyStringSliceContains(blockedReasons, "domain_command_contract_not_configured") {
				t.Fatalf("expected domain command blocked reason, got %#v", domainCommandEntry["blocked_reasons"])
			}
		})
	}
}

func TestJsonrpcDispatcher_WorkflowExplainActionAccessIgnoresPayloadDomainCommandKey(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{
		currentTask: &biz.WorkflowTask{
			ID:            96,
			TaskGroup:     "warehouse_inbound",
			SourceType:    "inbound",
			SourceID:      1,
			TaskStatusKey: "ready",
			OwnerRoleKey:  biz.WarehouseRoleKey,
			Payload:       map[string]any{"command_key": "post_purchase_receipt"},
		},
	}
	j := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskComplete)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params, err := structpb.NewStruct(map[string]any{
		"task_id":    float64(96),
		"action_key": "complete",
	})
	if err != nil {
		t.Fatalf("build params failed: %v", err)
	}

	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "explain_action_access", "1", params)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("expected OK response, got %#v", res)
	}
	action, ok := res.Data.AsMap()["action"].(map[string]any)
	if !ok {
		t.Fatalf("expected action explain map, got %#v", res.Data.AsMap())
	}
	domainCommandEntry, ok := action["domain_command_entry"].(map[string]any)
	if !ok {
		t.Fatalf("expected domain_command_entry map, got %#v", action["domain_command_entry"])
	}
	if domainCommandEntry["enabled"] != false || domainCommandEntry["will_write_fact"] != false || domainCommandEntry["command_key"] != nil {
		t.Fatalf("payload command key must not enable domain command entry, got %#v", domainCommandEntry)
	}
	blockedReasons, ok := domainCommandEntry["blocked_reasons"].([]any)
	if !ok || !anyStringSliceContains(blockedReasons, "workflow_payload_command_key_ignored") {
		t.Fatalf("expected payload command key ignored reason, got %#v", domainCommandEntry["blocked_reasons"])
	}
}

func anyStringSliceContains(values []any, expected string) bool {
	for _, value := range values {
		if value == expected {
			return true
		}
	}
	return false
}
