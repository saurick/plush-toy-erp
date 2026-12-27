package service

import (
	"context"
	"fmt"
	"io"
	"strings"
	"testing"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"

	"github.com/go-kratos/kratos/v2/log"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestJsonrpcDispatcher_WorkflowCompleteTaskActionUsesDoneAndServerActorRole(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{
		currentTask: &biz.WorkflowTask{
			ID:            42,
			TaskGroup:     "generic",
			SourceType:    "generic-source",
			SourceID:      1,
			TaskStatusKey: "ready",
			OwnerRoleKey:  biz.QualityRoleKey,
			Payload:       map[string]any{},
		},
	}
	j := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, biz.PermissionWorkflowTaskComplete)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params, err := structpb.NewStruct(map[string]any{
		"task_id":          float64(42),
		"expected_version": float64(1),
		"idempotency_key":  "workflow-complete-role-42",
		"action_key":       "complete",
		"payload": map[string]any{
			"entry_path":    " /erp/mobile/tasks ",
			"evidence_refs": []any{" proof-b ", "proof-a", "proof-a"},
			"feedback":      " 已完成复核 ",
			"surface_key":   " mobile_role_tasks ",
		},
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
		t.Fatalf("expected complete_task_action to write done status, got %#v", repo.updateInput)
	}
	if repo.updateInput.BusinessStatusKey != "" {
		t.Fatalf("expected empty business status by default, got %q", repo.updateInput.BusinessStatusKey)
	}
	if repo.updateInput.Payload["feedback"] != "已完成复核" ||
		repo.updateInput.Payload["entry_path"] != "/erp/mobile/tasks" ||
		repo.updateInput.Payload["surface_key"] != "mobile_role_tasks" {
		t.Fatalf("expected normalized completion payload, got %#v", repo.updateInput.Payload)
	}
	refs, ok := repo.updateInput.Payload["evidence_refs"].([]string)
	if !ok || len(refs) != 2 || refs[0] != "proof-a" || refs[1] != "proof-b" {
		t.Fatalf("expected sorted unique completion evidence refs, got %#v", repo.updateInput.Payload["evidence_refs"])
	}
	if repo.updateActorRoleKey != biz.QualityRoleKey {
		t.Fatalf("expected server-derived actor role %q, got %q", biz.QualityRoleKey, repo.updateActorRoleKey)
	}
}

func TestJsonrpcDispatcher_WorkflowTaskActionsRequireExpectedVersion(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{currentTask: &biz.WorkflowTask{
		ID:            42,
		TaskGroup:     "generic",
		SourceType:    "generic-source",
		SourceID:      1,
		TaskStatusKey: "ready",
		OwnerRoleKey:  biz.QualityRoleKey,
		Payload:       map[string]any{},
		Version:       3,
	}}
	j := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, biz.PermissionWorkflowTaskComplete)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params := mustJSONRPCStruct(t, map[string]any{
		"task_id":    float64(42),
		"action_key": "complete",
		"payload":    map[string]any{},
	})

	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "complete_task_action", "missing-version", params)
	if err != nil {
		t.Fatalf("expected nil transport error, got %v", err)
	}
	if res == nil || res.Code != errcode.InvalidParam.Code || res.Message != "任务版本信息缺失或已失效，请刷新后重试" {
		t.Fatalf("missing task version must return refresh guidance, got %#v", res)
	}
	if repo.updateInput != nil {
		t.Fatalf("missing task version must not mutate task, got %#v", repo.updateInput)
	}
}

func TestJsonrpcDispatcher_WorkflowTaskActionsRequireIdempotencyKey(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{currentTask: &biz.WorkflowTask{
		ID:            42,
		TaskGroup:     "generic",
		SourceType:    "generic-source",
		SourceID:      1,
		TaskStatusKey: "ready",
		OwnerRoleKey:  biz.QualityRoleKey,
		Payload:       map[string]any{},
		Version:       3,
	}}
	j := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, biz.PermissionWorkflowTaskComplete)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params := mustJSONRPCStruct(t, map[string]any{
		"task_id":          float64(42),
		"expected_version": float64(3),
		"action_key":       "complete",
		"payload":          map[string]any{},
	})

	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "complete_task_action", "missing-key", params)
	if err != nil {
		t.Fatalf("expected nil transport error, got %v", err)
	}
	if res == nil || res.Code != errcode.InvalidParam.Code || res.Message != "页面已更新，请刷新后重新操作" {
		t.Fatalf("missing idempotency key must return refresh guidance, got %#v", res)
	}
	if repo.updateInput != nil {
		t.Fatalf("missing idempotency key must not mutate task, got %#v", repo.updateInput)
	}
}

func TestWorkflowMutationParamsRejectNonContractTypes(t *testing.T) {
	integerCases := []struct {
		name   string
		key    string
		value  any
		parser func(map[string]any) (int, *v1.JsonrpcResult)
	}{
		{name: "task id string", key: "task_id", value: "1", parser: getRequiredWorkflowTaskID},
		{name: "task id fraction", key: "task_id", value: float64(1.5), parser: getRequiredWorkflowTaskID},
		{name: "task id unsafe integer", key: "task_id", value: float64(9007199254740992), parser: getRequiredWorkflowTaskID},
		{name: "version string", key: "expected_version", value: "1", parser: getRequiredWorkflowExpectedVersion},
		{name: "version fraction", key: "expected_version", value: float64(1.5), parser: getRequiredWorkflowExpectedVersion},
	}
	for _, tc := range integerCases {
		t.Run(tc.name, func(t *testing.T) {
			if value, result := tc.parser(map[string]any{tc.key: tc.value}); value != 0 || result == nil || result.Code != errcode.InvalidParam.Code {
				t.Fatalf("non-contract integer must fail closed, value=%d result=%#v", value, result)
			}
		})
	}

	keyCases := []any{float64(1), "   ", strings.Repeat("x", 129)}
	for index, value := range keyCases {
		t.Run(fmt.Sprintf("idempotency key case %d", index), func(t *testing.T) {
			if key, result := getRequiredWorkflowIdempotencyKey(map[string]any{"idempotency_key": value}); key != "" || result == nil || result.Code != errcode.InvalidParam.Code {
				t.Fatalf("non-contract idempotency key must fail closed, key=%q result=%#v", key, result)
			}
		})
	}
}

func TestJsonrpcDispatcher_WorkflowTaskConflictReturnsRefreshGuidance(t *testing.T) {
	dispatcher := &jsonrpcDispatcher{
		log: log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
	}

	res := dispatcher.mapWorkflowError(context.Background(), biz.ErrWorkflowTaskConflict)
	if res == nil || res.Code != errcode.ResourceVersionConflict.Code || res.Message != "任务已被其他人更新，请刷新后重试" {
		t.Fatalf("workflow task conflict must return refresh guidance, got %#v", res)
	}
}

func TestJsonrpcDispatcher_WorkflowIdempotencyConflictUsesRegisteredError(t *testing.T) {
	dispatcher := &jsonrpcDispatcher{
		log: log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
	}
	res := dispatcher.mapWorkflowError(context.Background(), biz.ErrIdempotencyConflict)
	if res == nil || res.Code != errcode.IdempotencyConflict.Code || res.Message != errcode.IdempotencyConflict.Message {
		t.Fatalf("workflow idempotency conflict must use 40920, got %#v", res)
	}
}

func TestJsonrpcDispatcher_SourceGeneratedTaskGroupReturnsSourceGuidance(t *testing.T) {
	dispatcher := &jsonrpcDispatcher{
		log: log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
	}
	res := dispatcher.mapWorkflowError(context.Background(), biz.ErrWorkflowTaskSourceGeneratedOnly)
	if res == nil || res.Code != errcode.BusinessRuleViolation.Code || res.Message != "该任务由业务来源生成，请回到对应业务页面办理" {
		t.Fatalf("source-generated task group must return source guidance, got %#v", res)
	}
}

func TestJsonrpcDispatcher_ProcessTaskOwnerRoleReturnsActionableGuidance(t *testing.T) {
	dispatcher := &jsonrpcDispatcher{
		log: log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
	}
	for _, tc := range []struct {
		name    string
		err     error
		message string
	}{
		{name: "not found", err: biz.ErrProcessTaskOwnerRoleNotFound, message: "当前流程节点没有可办理岗位，请联系管理员指定责任岗位后重试"},
		{name: "ambiguous", err: biz.ErrProcessTaskOwnerRoleAmbiguous, message: "当前流程节点匹配到多个办理岗位，请联系管理员明确唯一责任岗位后重试"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			res := dispatcher.mapWorkflowError(context.Background(), tc.err)
			if res == nil || res.Code != errcode.BusinessRuleViolation.Code || res.Message != tc.message {
				t.Fatalf("owner role mapping must be actionable, got %#v", res)
			}
		})
	}
}

func TestJsonrpcDispatcher_WorkflowControlledTaskActionsRejectRawStatusActorRoleAndInvalidAction(t *testing.T) {
	tests := []struct {
		name       string
		method     string
		permission string
		params     map[string]any
	}{
		{
			name:       "complete rejects raw task status",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"task_status_key":  "done",
				"payload":          map[string]any{},
			},
		},
		{
			name:       "complete rejects non-contract id field",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"id":         float64(1),
				"action_key": "complete",
				"payload":    map[string]any{},
			},
		},
		{
			name:       "complete requires formal task id",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"action_key": "complete",
				"payload":    map[string]any{},
			},
		},
		{
			name:       "complete rejects client business status",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":             float64(1),
				"expected_version":    float64(1),
				"action_key":          "complete",
				"business_status_key": "project_approved",
				"payload":             map[string]any{},
			},
		},
		{
			name:       "complete rejects client actor role",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action_key":       "complete",
				"actor_role_key":   biz.FinanceRoleKey,
				"payload":          map[string]any{},
			},
		},
		{
			name:       "complete rejects unknown top level field",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action_key":       "complete",
				"payload":          map[string]any{},
				"unexpected":       true,
			},
		},
		{
			name:       "complete rejects client customer key before module lookup",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action_key":       "complete",
				"payload":          map[string]any{},
				"customer_key":     "non-contract-customer",
			},
		},
		{
			name:       "complete rejects unsupported action",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action_key":       "block",
				"payload":          map[string]any{},
			},
		},
		{
			name:       "complete rejects padded action key",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action_key":       " complete ",
				"payload":          map[string]any{},
			},
		},
		{
			name:       "complete rejects action alias",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action":           "complete",
				"payload":          map[string]any{},
			},
		},
		{
			name:       "complete rejects task status alias",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action_key":       "done",
				"payload":          map[string]any{},
			},
		},
		{
			name:       "complete rejects payload source fields",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action_key":       "complete",
				"payload": map[string]any{
					"source_type": "purchase_receipt",
				},
			},
		},
		{
			name:       "complete rejects payload domain command fields",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action_key":       "complete",
				"payload": map[string]any{
					"command_key": "inventory.post_inbound",
				},
			},
		},
		{
			name:       "complete rejects payload domain result",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action_key":       "complete",
				"payload": map[string]any{
					"outcome": "ENGINEERING_DATA_READY",
				},
			},
		},
		{
			name:       "complete rejects non string context",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action_key":       "complete",
				"payload": map[string]any{
					"surface_key": map[string]any{"value": "mobile_role_tasks"},
				},
			},
		},
		{
			name:       "reject rejects completion feedback",
			method:     "reject_task_action",
			permission: biz.PermissionWorkflowTaskReject,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action_key":       "reject",
				"reason":           "资料不全",
				"payload": map[string]any{
					"feedback": "伪造完成结果",
				},
			},
		},
		{
			name:       "complete rejects nested idempotency key",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"idempotency_key":  "workflow-top-level-key",
				"action_key":       "complete",
				"payload": map[string]any{
					"idempotency_key": "nested-key",
				},
			},
		},
		{
			name:       "complete rejects client intent hash",
			method:     "complete_task_action",
			permission: biz.PermissionWorkflowTaskComplete,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"idempotency_key":  "workflow-client-hash",
				"intent_hash":      strings.Repeat("a", 64),
				"action_key":       "complete",
				"payload":          map[string]any{},
			},
		},
		{
			name:       "reject rejects payload owner role",
			method:     "reject_task_action",
			permission: biz.PermissionWorkflowTaskReject,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action_key":       "reject",
				"reason":           "资料不全",
				"payload": map[string]any{
					"owner_role_key": biz.FinanceRoleKey,
				},
			},
		},
		{
			name:       "block requires reason",
			method:     "block_task_action",
			permission: biz.PermissionWorkflowTaskUpdate,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action_key":       "block",
				"reason":           " \t ",
				"payload":          map[string]any{},
			},
		},
		{
			name:       "reject rejects raw done status",
			method:     "reject_task_action",
			permission: biz.PermissionWorkflowTaskReject,
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"task_status_key":  "done",
				"action_key":       "reject",
				"reason":           "资料不全",
				"payload":          map[string]any{},
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if _, exists := tt.params["idempotency_key"]; !exists {
				tt.params["idempotency_key"] = "workflow-controlled-" + strings.ReplaceAll(tt.name, " ", "-")
			}
			repo := &stubWorkflowJSONRPCRepo{
				currentTask: &biz.WorkflowTask{ID: 1, TaskGroup: "purchase_iqc", TaskStatusKey: "ready", OwnerRoleKey: biz.QualityRoleKey, Payload: map[string]any{}},
			}
			j := &jsonrpcDispatcher{
				log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
				adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, tt.permission)},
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
			if _, exists := tt.params["customer_key"]; exists && !strings.Contains(res.Message, "customer_key") {
				t.Fatalf("expected customer_key rejected by the public contract before module lookup, got %#v", res)
			}
			if repo.updateInput != nil {
				t.Fatalf("expected no status update, got %#v", repo.updateInput)
			}
		})
	}
}
