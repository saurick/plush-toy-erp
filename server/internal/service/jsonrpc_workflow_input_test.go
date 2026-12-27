package service

import (
	"context"
	"fmt"
	"io"
	"strings"
	"testing"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/go-kratos/kratos/v2/log"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestJsonrpcDispatcher_WorkflowWriteAPIRequiresEnabledModule(t *testing.T) {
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
	dispatcher := &jsonrpcDispatcher{
		log:         log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.SalesRoleKey, biz.QualityRoleKey}, biz.PermissionWorkflowTaskCreate, biz.PermissionWorkflowTaskRead, biz.PermissionWorkflowTaskComplete, biz.PermissionWorkflowTaskUpdate, biz.PermissionWorkflowTaskReject)},
		workflowUC:  biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(
			t,
			"read_only",
		),
	}
	ctx := workflowJSONRPCAdminContext()
	createParams := mustJSONRPCStruct(t, map[string]any{
		"idempotency_key": "workflow-module-create-001",
		"task_code":       "WF-MODULE-001",
		"task_group":      "generic",
		"task_name":       "模块门禁测试任务",
		"source_type":     "generic-source",
		"source_id":       float64(1),
		"task_status_key": "ready",
		"owner_role_key":  biz.QualityRoleKey,
		"priority":        float64(1),
		"payload":         map[string]any{},
	})
	_, createReadOnlyRes, err := dispatcher.handleWorkflow(ctx, "create_task", "read-only-create", createParams)
	if err != nil {
		t.Fatalf("expected nil err for read_only create gate, got %v", err)
	}
	if createReadOnlyRes == nil || createReadOnlyRes.Code != errcode.BusinessRuleViolation.Code {
		t.Fatalf("expected read_only create rejected, got %#v", createReadOnlyRes)
	}
	if repo.createInput != nil {
		t.Fatalf("read_only workflow_tasks must not call create usecase, got %#v", repo.createInput)
	}
	readOnlyMutations := []struct {
		method string
		params map[string]any
	}{
		{method: "complete_task_action", params: map[string]any{"task_id": float64(42), "expected_version": float64(1), "idempotency_key": "read-only-complete-42", "action_key": "complete", "payload": map[string]any{}}},
		{method: "block_task_action", params: map[string]any{"task_id": float64(42), "expected_version": float64(1), "idempotency_key": "read-only-block-42", "action_key": "block", "reason": "等待资料", "payload": map[string]any{}}},
		{method: "reject_task_action", params: map[string]any{"task_id": float64(42), "expected_version": float64(1), "idempotency_key": "read-only-reject-42", "action_key": "reject", "reason": "资料不完整", "payload": map[string]any{}}},
		{method: "urge_task", params: map[string]any{"task_id": float64(42), "expected_version": float64(1), "idempotency_key": "read-only-urge-42", "action": "urge_task", "reason": "请复核", "payload": map[string]any{}}},
	}
	for _, mutation := range readOnlyMutations {
		_, result, callErr := dispatcher.handleWorkflow(ctx, mutation.method, "read-only-"+mutation.method, mustJSONRPCStruct(t, mutation.params))
		if callErr != nil {
			t.Fatalf("expected nil err for read_only %s gate, got %v", mutation.method, callErr)
		}
		if result == nil || result.Code != errcode.BusinessRuleViolation.Code {
			t.Fatalf("expected read_only %s rejected, got %#v", mutation.method, result)
		}
	}
	if repo.updateCalls != 0 || repo.updateInput != nil || repo.urgeInput != nil {
		t.Fatalf("read_only workflow_tasks must not call mutation usecases, update_calls=%d update=%#v urge=%#v", repo.updateCalls, repo.updateInput, repo.urgeInput)
	}
	explainActionParams := mustJSONRPCStruct(t, map[string]any{
		"task_id":    float64(42),
		"action_key": "complete",
	})
	_, explainReadOnlyRes, err := dispatcher.handleWorkflow(ctx, "explain_action_access", "read-only-explain-action", explainActionParams)
	if err != nil {
		t.Fatalf("expected nil err for read_only explain action, got %v", err)
	}
	if explainReadOnlyRes == nil || explainReadOnlyRes.Code != errcode.OK.Code {
		t.Fatalf("expected read_only explain_action_access allowed, got %#v", explainReadOnlyRes)
	}
	if repo.updateInput != nil {
		t.Fatalf("read_only explain_action_access must not call update usecase, got %#v", repo.updateInput)
	}
	explainAssignmentParams := mustJSONRPCStruct(t, map[string]any{"task_id": float64(42)})
	_, assignmentReadOnlyRes, err := dispatcher.handleWorkflow(ctx, "explain_task_assignment", "read-only-explain-assignment", explainAssignmentParams)
	if err != nil {
		t.Fatalf("expected nil err for read_only explain assignment, got %v", err)
	}
	if assignmentReadOnlyRes == nil || assignmentReadOnlyRes.Code != errcode.OK.Code {
		t.Fatalf("expected read_only explain_task_assignment allowed, got %#v", assignmentReadOnlyRes)
	}
	if repo.updateInput != nil {
		t.Fatalf("read_only explain_task_assignment must not call update usecase, got %#v", repo.updateInput)
	}
	upsertParams := mustJSONRPCStruct(t, map[string]any{
		"source_type":         "generic-source",
		"source_id":           float64(1),
		"business_status_key": "project_approved",
		"payload":             map[string]any{},
	})
	_, upsertReadOnlyRes, err := dispatcher.handleWorkflow(ctx, "upsert_business_state", "removed-upsert", upsertParams)
	if err != nil {
		t.Fatalf("expected nil err for removed upsert method, got %v", err)
	}
	if upsertReadOnlyRes == nil || upsertReadOnlyRes.Code != errcode.UnknownMethod.Code {
		t.Fatalf("public upsert_business_state must stay removed, got %#v", upsertReadOnlyRes)
	}
	if repo.upsertStateInput != nil {
		t.Fatalf("removed public method must not call business state usecase, got %#v", repo.upsertStateInput)
	}
	_, listReadOnlyRes, err := dispatcher.handleWorkflow(ctx, "list_tasks", "read-only-list", mustJSONRPCStruct(t, map[string]any{"limit": float64(10)}))
	if err != nil {
		t.Fatalf("expected nil err for read_only list, got %v", err)
	}
	if listReadOnlyRes == nil || listReadOnlyRes.Code != errcode.OK.Code {
		t.Fatalf("expected read_only list to stay readable, got %#v", listReadOnlyRes)
	}

	dispatcher.customerConfigUC = workflowCustomerConfigUCWithWorkflowTasksState(t, "disabled")
	disabledWrites := append([]struct {
		method string
		params map[string]any
	}{{method: "create_task", params: createParams.AsMap()}}, readOnlyMutations...)
	for _, mutation := range disabledWrites {
		repo.createInput = nil
		repo.updateInput = nil
		repo.updateCalls = 0
		repo.urgeInput = nil
		_, result, callErr := dispatcher.handleWorkflow(ctx, mutation.method, "disabled-"+mutation.method, mustJSONRPCStruct(t, mutation.params))
		if callErr != nil {
			t.Fatalf("expected nil err for disabled %s gate, got %v", mutation.method, callErr)
		}
		if result == nil || result.Code != errcode.BusinessRuleViolation.Code {
			t.Fatalf("expected disabled %s rejected, got %#v", mutation.method, result)
		}
		if repo.createInput != nil || repo.updateCalls != 0 || repo.updateInput != nil || repo.urgeInput != nil {
			t.Fatalf("disabled workflow_tasks must not call write usecases for %s, create=%#v update_calls=%d update=%#v urge=%#v", mutation.method, repo.createInput, repo.updateCalls, repo.updateInput, repo.urgeInput)
		}
	}

	dispatcher.customerConfigUC = workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled")
	_, createEnabledRes, err := dispatcher.handleWorkflow(ctx, "create_task", "enabled-create", createParams)
	if err != nil {
		t.Fatalf("expected nil err for enabled create, got %v", err)
	}
	if createEnabledRes == nil || createEnabledRes.Code != errcode.OK.Code {
		t.Fatalf("expected enabled create OK, got %#v", createEnabledRes)
	}
	if repo.createInput == nil || repo.createInput.TaskCode != "WF-MODULE-001" {
		t.Fatalf("enabled workflow_tasks must call create usecase, got %#v", repo.createInput)
	}
}

func TestJsonrpcDispatcher_WorkflowCreateTaskIndependentSource(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{}
	dispatcher := &jsonrpcDispatcher{
		log:              log.NewHelper(log.NewStdLogger(io.Discard)),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionWorkflowTaskCreate)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	base := map[string]any{"idempotency_key": "independent-create", "task_code": "TASK-INDEPENDENT", "task_group": "generic", "task_name": "核对包装要求", "owner_role_key": biz.SalesRoleKey}
	_, result, err := dispatcher.handleWorkflow(workflowJSONRPCAdminContext(), "create_task", "independent", mustJSONRPCStruct(t, base))
	if err != nil || result.Code != errcode.OK.Code || repo.createInput == nil || repo.createInput.SourceType != "" || repo.createInput.SourceID != 0 {
		t.Fatalf("independent create failed: result=%#v input=%#v err=%v", result, repo.createInput, err)
	}
	for _, extra := range []map[string]any{{"source_type": "sales_order"}, {"source_id": 8}, {"source_id": 1.5}, {"source_type": false}, {"source_id": 0}, {"source_no": "SO-001"}} {
		params := map[string]any{}
		for key, value := range base {
			params[key] = value
		}
		for key, value := range extra {
			params[key] = value
		}
		_, result, err := dispatcher.handleWorkflow(workflowJSONRPCAdminContext(), "create_task", "invalid-source", mustJSONRPCStruct(t, params))
		if err != nil || result.Code != errcode.InvalidParam.Code {
			t.Fatalf("invalid source accepted: params=%#v result=%#v err=%v", extra, result, err)
		}
	}
}

func TestJsonrpcDispatcher_WorkflowCreateTaskRejectsOversizedTextWithGuidance(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{}
	dispatcher := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionWorkflowTaskCreate)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	base := map[string]any{
		"idempotency_key": "workflow-public-length-001",
		"task_code":       "WF-PUBLIC-LENGTH-001",
		"task_group":      "trial_sales_work",
		"task_name":       "普通协同任务",
		"source_type":     "trial-source",
		"source_id":       float64(1),
		"task_status_key": "ready",
		"owner_role_key":  biz.SalesRoleKey,
		"priority":        float64(1),
		"payload":         map[string]any{},
	}
	tests := []struct {
		key   string
		label string
		limit int
	}{
		{key: "task_code", label: "任务编号", limit: biz.WorkflowTaskCodeMaxLength},
		{key: "task_group", label: "任务分类", limit: biz.WorkflowTaskGroupMaxLength},
		{key: "task_name", label: "任务名称", limit: biz.WorkflowTaskNameMaxLength},
		{key: "source_type", label: "来源类型", limit: biz.WorkflowTaskSourceTypeMaxLength},
		{key: "source_no", label: "来源单号", limit: biz.WorkflowTaskSourceNoMaxLength},
		{key: "owner_role_key", label: "责任岗位", limit: biz.WorkflowTaskOwnerRoleKeyMaxLength},
		{key: "owner_pool_key", label: "责任池", limit: biz.WorkflowTaskOwnerPoolKeyMaxLength},
		{key: "required_capability_key", label: "办理能力", limit: biz.WorkflowTaskRequiredCapabilityMaxLength},
	}
	for _, tt := range tests {
		t.Run(tt.key, func(t *testing.T) {
			params := make(map[string]any, len(base)+1)
			for key, value := range base {
				params[key] = value
			}
			params[tt.key] = strings.Repeat("长", tt.limit+1)
			repo.createInput = nil
			_, res, err := dispatcher.handleWorkflow(workflowJSONRPCAdminContext(), "create_task", "oversized-"+tt.key, mustJSONRPCStruct(t, params))
			if err != nil {
				t.Fatalf("expected nil transport error, got %v", err)
			}
			if res == nil || res.Code != errcode.InvalidParam.Code ||
				!strings.Contains(res.Message, tt.label) ||
				!strings.Contains(res.Message, fmt.Sprintf("%d", tt.limit)) ||
				!strings.Contains(res.Message, "重试") {
				t.Fatalf("expected actionable %s length guidance, got %#v", tt.key, res)
			}
			if repo.createInput != nil {
				t.Fatalf("oversized %s must not reach usecase, got %#v", tt.key, repo.createInput)
			}
		})
	}
}

func TestJsonrpcDispatcher_WorkflowCreateTaskReplayContract(t *testing.T) {
	var storedHash string
	created := &biz.WorkflowTask{
		ID: 91, TaskCode: "WF-CREATE-REPLAY-91", TaskGroup: "generic", TaskName: "网络重放任务",
		SourceType: "generic-source", SourceID: 91, TaskStatusKey: "ready", OwnerRoleKey: biz.SalesRoleKey,
		Payload: map[string]any{"note": "first"}, Version: 1,
	}
	repo := &stubWorkflowJSONRPCRepo{}
	repo.createTask = func(in *biz.WorkflowTaskCreate, actorID int) (*biz.WorkflowTask, error) {
		if actorID != 7 || strings.TrimSpace(in.IdempotencyKey) == "" || len(in.IntentHash) != 64 {
			return nil, biz.ErrBadParam
		}
		if storedHash == "" {
			storedHash = in.IntentHash
			return created, nil
		}
		if storedHash != in.IntentHash {
			return nil, biz.ErrIdempotencyConflict
		}
		return created, nil
	}
	dispatcher := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionWorkflowTaskCreate)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params := map[string]any{
		"idempotency_key": "workflow-create-replay-91",
		"task_code":       created.TaskCode,
		"task_group":      created.TaskGroup,
		"task_name":       created.TaskName,
		"source_type":     created.SourceType,
		"source_id":       float64(created.SourceID),
		"task_status_key": created.TaskStatusKey,
		"owner_role_key":  created.OwnerRoleKey,
		"payload":         created.Payload,
	}
	for _, requestID := range []string{"first", "exact-replay"} {
		_, result, err := dispatcher.handleWorkflow(workflowJSONRPCAdminContext(), "create_task", requestID, mustJSONRPCStruct(t, params))
		if err != nil || result == nil || result.Code != errcode.OK.Code {
			t.Fatalf("%s create result=%#v err=%v", requestID, result, err)
		}
		if task := jsonRPCNestedMap(t, result, "task"); jsonRPCInt(t, task, "id") != created.ID {
			t.Fatalf("%s returned task %#v", requestID, task)
		}
	}

	changed := make(map[string]any, len(params))
	for key, value := range params {
		changed[key] = value
	}
	changed["task_name"] = "同 key 的另一创建意图"
	_, conflict, err := dispatcher.handleWorkflow(workflowJSONRPCAdminContext(), "create_task", "changed-intent", mustJSONRPCStruct(t, changed))
	if err != nil || conflict == nil || conflict.Code != errcode.IdempotencyConflict.Code {
		t.Fatalf("changed create intent result=%#v err=%v", conflict, err)
	}
}

func TestWorkflowJSONRPCCreateTaskRejectsTransitionDrivingIdentity(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{}
	dispatcher := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionWorkflowTaskCreate)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	base := map[string]any{
		"idempotency_key":     "workflow-spoof-transition-101",
		"task_code":           "SPOOF-ORDER-APPROVAL-101",
		"task_group":          "order_approval",
		"task_name":           "伪造老板审批",
		"source_type":         "project-orders",
		"source_id":           float64(101),
		"business_status_key": "project_pending",
		"task_status_key":     "ready",
		"owner_role_key":      "boss",
		"priority":            float64(1),
		"payload":             map[string]any{},
	}
	for _, tc := range []struct {
		name   string
		mutate func(map[string]any)
	}{
		{name: "exact matcher", mutate: func(map[string]any) {}},
		{name: "mutable field bypass", mutate: func(params map[string]any) {
			params["business_status_key"] = "closed"
			params["payload"] = map[string]any{"note": "先占用任务组"}
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			params := make(map[string]any, len(base))
			for key, value := range base {
				params[key] = value
			}
			tc.mutate(params)
			_, res, err := dispatcher.handleWorkflow(workflowJSONRPCAdminContext(), "create_task", "spoof-transition", mustJSONRPCStruct(t, params))
			if err != nil {
				t.Fatalf("expected nil transport error, got %v", err)
			}
			if res == nil || res.Code != errcode.BusinessRuleViolation.Code {
				t.Fatalf("expected transition identity rejected, got %#v", res)
			}
			if repo.createInput != nil {
				t.Fatalf("spoofed transition task must not reach repo, got %#v", repo.createInput)
			}
		})
	}
}

func TestGetWorkflowUnixTimePtrRequiresCanonicalPostgresUnixSecond(t *testing.T) {
	valid, ok := getWorkflowUnixTimePtr(map[string]any{"due_at": float64(1_800_000_000)}, "due_at")
	if !ok || valid == nil || valid.Unix() != 1_800_000_000 {
		t.Fatalf("canonical Unix second must parse, value=%#v ok=%v", valid, ok)
	}
	for _, params := range []map[string]any{
		{},
		{"due_at": nil},
	} {
		value, valueOK := getWorkflowUnixTimePtr(params, "due_at")
		if !valueOK || value != nil {
			t.Fatalf("missing or null due_at must stay empty, params=%#v value=%#v ok=%v", params, value, valueOK)
		}
	}
	for _, invalid := range []any{
		"1800000000",
		"",
		float64(0),
		float64(-1),
		float64(1.5),
		float64(9_224_318_016_000),
		map[string]any{"not": "unix"},
	} {
		if value, valueOK := getWorkflowUnixTimePtr(map[string]any{"due_at": invalid}, "due_at"); valueOK || value != nil {
			t.Fatalf("non-canonical due_at must fail closed, raw=%#v value=%#v ok=%v", invalid, value, valueOK)
		}
	}
}

func TestJsonrpcDispatcher_WorkflowUpdateTaskStatusRemoved(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{}
	dispatcher := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, biz.PermissionWorkflowTaskComplete)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params := mustJSONRPCStruct(t, map[string]any{
		"id":              float64(42),
		"task_status_key": "done",
		"payload":         map[string]any{},
	})

	_, res, err := dispatcher.handleWorkflow(workflowJSONRPCAdminContext(), "update_task_status", "removed", params)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if res == nil || res.Code != errcode.UnknownMethod.Code {
		t.Fatalf("expected update_task_status removed as unknown method, got %#v", res)
	}
	if repo.updateInput != nil {
		t.Fatalf("removed update_task_status must not call workflow usecase, got %#v", repo.updateInput)
	}
}

func TestJsonrpcDispatcher_WorkflowUrgeTaskRejectsClientControlledSystemFields(t *testing.T) {
	tests := []struct {
		name   string
		params map[string]any
	}{
		{
			name: "rejects raw task status",
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action":           "urge_task",
				"reason":           "请今天确认",
				"task_status_key":  "done",
				"payload":          map[string]any{},
			},
		},
		{
			name: "rejects client business status",
			params: map[string]any{
				"task_id":             float64(1),
				"expected_version":    float64(1),
				"action":              "urge_task",
				"reason":              "请今天确认",
				"business_status_key": "project_approved",
				"payload":             map[string]any{},
			},
		},
		{
			name: "rejects client actor role",
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action":           "urge_task",
				"reason":           "请今天确认",
				"actor_role_key":   biz.FinanceRoleKey,
				"payload":          map[string]any{},
			},
		},
		{
			name: "rejects unknown top level field",
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action":           "urge_task",
				"reason":           "请今天确认",
				"payload":          map[string]any{},
				"unexpected":       true,
			},
		},
		{
			name: "rejects client customer key before module lookup",
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action":           "urge_task",
				"reason":           "请今天确认",
				"payload":          map[string]any{},
				"customer_key":     "non-contract-customer",
			},
		},
		{
			name: "rejects padded action",
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action":           " urge_task ",
				"reason":           "请今天确认",
				"payload":          map[string]any{},
			},
		},
		{
			name: "rejects payload source fields",
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action":           "urge_task",
				"reason":           "请今天确认",
				"payload": map[string]any{
					"source_type": "shipment",
				},
			},
		},
		{
			name: "rejects payload domain command fields",
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action":           "urge_task",
				"reason":           "请今天确认",
				"payload": map[string]any{
					"domain_command_key": "shipment.ship",
				},
			},
		},
		{
			name: "rejects payload risk fields",
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action":           "urge_task",
				"reason":           "请今天确认",
				"payload": map[string]any{
					"critical_path": true,
					"urge_count":    float64(999),
				},
			},
		},
		{
			name: "rejects payload notification fields",
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action":           "urge_task",
				"reason":           "请今天确认",
				"payload": map[string]any{
					"notification_type": "urgent_escalation",
				},
			},
		},
		{
			name: "rejects nested evidence objects",
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action":           "urge_task",
				"reason":           "请今天确认",
				"payload": map[string]any{
					"evidence_refs": []any{"proof-a", map[string]any{"ref": "proof-b"}},
				},
			},
		},
		{
			name: "rejects complete feedback on urge",
			params: map[string]any{
				"task_id":          float64(1),
				"expected_version": float64(1),
				"action":           "urge_task",
				"reason":           "请今天确认",
				"payload": map[string]any{
					"feedback": "客户端不能把催办反馈当完成结果",
				},
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tt.params["idempotency_key"] = "workflow-urge-system-" + strings.ReplaceAll(tt.name, " ", "-")
			repo := &stubWorkflowJSONRPCRepo{}
			j := &jsonrpcDispatcher{
				log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
				adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.PMCRoleKey}, biz.PermissionWorkflowTaskUpdate)},
				workflowUC:       biz.NewWorkflowUsecase(repo),
				customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
			}
			ctx := biz.NewContextWithClaims(context.Background(), &biz.AuthClaims{
				UserID:   7,
				Username: "admin",
				Role:     biz.RoleAdmin,
			})
			params, err := structpb.NewStruct(tt.params)
			if err != nil {
				t.Fatalf("build params failed: %v", err)
			}

			_, res, err := j.handleWorkflow(ctx, "urge_task", "1", params)
			if err != nil {
				t.Fatalf("expected nil err, got %v", err)
			}
			if res == nil || res.Code != errcode.InvalidParam.Code {
				t.Fatalf("expected invalid param, got %#v", res)
			}
			if _, exists := tt.params["customer_key"]; exists && !strings.Contains(res.Message, "customer_key") {
				t.Fatalf("expected customer_key rejected by the public contract before module lookup, got %#v", res)
			}
			if repo.urgeInput != nil {
				t.Fatalf("invalid urge request must not call usecase, got %#v", repo.urgeInput)
			}
		})
	}
}

func TestJsonrpcDispatcher_WorkflowUrgeTaskRejectsNonTextReason(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{}
	j := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.PMCRoleKey}, biz.PermissionWorkflowTaskUpdate)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params, err := structpb.NewStruct(map[string]any{
		"task_id":          float64(1),
		"expected_version": float64(1),
		"idempotency_key":  "workflow-unrelated-urge-1",
		"action":           "urge_task",
		"reason":           float64(7),
		"payload": map[string]any{
			"surface_key": "mobile_role_tasks",
		},
	})
	if err != nil {
		t.Fatalf("build params failed: %v", err)
	}

	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "urge_task", "1", params)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if res == nil || res.Code != errcode.InvalidParam.Code {
		t.Fatalf("expected invalid param for non-text urge reason, got %#v", res)
	}
	if repo.urgeInput != nil {
		t.Fatalf("non-text urge reason must not record urge input, got %#v", repo.urgeInput)
	}
}

func TestJsonrpcDispatcher_WorkflowUrgeTaskRejectsUnrelatedOrdinaryRole(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{
		currentTask: &biz.WorkflowTask{
			ID:            1,
			TaskGroup:     "warehouse_inbound",
			SourceType:    "accessories-purchase",
			SourceID:      1,
			TaskStatusKey: "ready",
			OwnerRoleKey:  biz.WarehouseRoleKey,
			Payload:       map[string]any{},
		},
	}
	j := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, biz.PermissionWorkflowTaskUpdate)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params, err := structpb.NewStruct(map[string]any{
		"task_id":          float64(1),
		"expected_version": float64(1),
		"idempotency_key":  "workflow-unrelated-urge-1",
		"action":           "urge_task",
		"reason":           "请今天确认",
		"payload":          map[string]any{},
	})
	if err != nil {
		t.Fatalf("build params failed: %v", err)
	}

	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "urge_task", "1", params)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if res == nil || res.Code != errcode.PermissionDenied.Code {
		t.Fatalf("expected permission denied, got %#v", res)
	}
	if repo.urgeInput != nil {
		t.Fatalf("unrelated ordinary role must not record urge input")
	}
}
