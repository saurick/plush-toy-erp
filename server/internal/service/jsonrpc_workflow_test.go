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

func TestJsonrpcDispatcher_WorkflowCreateTaskRejectsProcessRuntimeAnchors(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{}
	dispatcher := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionWorkflowTaskCreate)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	ctx := workflowJSONRPCAdminContext()
	baseParams := map[string]any{
		"idempotency_key": "workflow-public-create-001",
		"task_code":       "WF-PUBLIC-CREATE-001",
		"task_group":      "generic",
		"task_name":       "普通协同任务",
		"source_type":     "generic-source",
		"source_id":       float64(1),
		"task_status_key": "ready",
		"owner_role_key":  biz.SalesRoleKey,
		"priority":        float64(1),
		"payload":         map[string]any{},
	}

	tests := []struct {
		name  string
		key   string
		value any
	}{
		{name: "config revision", key: "config_revision", value: "customer-rev-1"},
		{name: "process instance", key: "process_instance_id", value: float64(10)},
		{name: "process node instance", key: "process_node_instance_id", value: float64(20)},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			params := make(map[string]any, len(baseParams)+1)
			for key, value := range baseParams {
				params[key] = value
			}
			params[tt.key] = tt.value
			repo.createInput = nil

			_, res, err := dispatcher.handleWorkflow(ctx, "create_task", tt.name, mustJSONRPCStruct(t, params))
			if err != nil {
				t.Fatalf("expected nil err, got %v", err)
			}
			if res == nil || res.Code != errcode.InvalidParam.Code {
				t.Fatalf("expected %s rejected, got %#v", tt.key, res)
			}
			if !strings.Contains(res.Message, tt.key) || !strings.Contains(res.Message, "服务端") {
				t.Fatalf("expected system-owned anchor message for %s, got %q", tt.key, res.Message)
			}
			if repo.createInput != nil {
				t.Fatalf("rejected %s must not call create usecase, got %#v", tt.key, repo.createInput)
			}
		})
	}

	for _, key := range []string{
		"expected_version",
		"command_key",
		"intent_hash",
		"customer_key",
		"unexpected",
	} {
		t.Run("rejects non-contract field "+key, func(t *testing.T) {
			params := make(map[string]any, len(baseParams)+1)
			for field, value := range baseParams {
				params[field] = value
			}
			params[key] = "non-contract-value"
			repo.createInput = nil

			_, res, err := dispatcher.handleWorkflow(ctx, "create_task", key, mustJSONRPCStruct(t, params))
			if err != nil {
				t.Fatalf("expected nil err, got %v", err)
			}
			if res == nil || res.Code != errcode.InvalidParam.Code || !strings.Contains(res.Message, key) {
				t.Fatalf("expected %s rejected as a non-contract field, got %#v", key, res)
			}
			if repo.createInput != nil {
				t.Fatalf("rejected %s must not call create usecase, got %#v", key, repo.createInput)
			}
		})
	}

	missingKeyParams := make(map[string]any, len(baseParams)-1)
	for key, value := range baseParams {
		if key != "idempotency_key" {
			missingKeyParams[key] = value
		}
	}
	repo.createInput = nil
	_, missingKeyRes, err := dispatcher.handleWorkflow(ctx, "create_task", "missing-idempotency-key", mustJSONRPCStruct(t, missingKeyParams))
	if err != nil || missingKeyRes == nil || missingKeyRes.Code != errcode.InvalidParam.Code || repo.createInput != nil {
		t.Fatalf("missing idempotency_key must be rejected before create, result=%#v input=%#v err=%v", missingKeyRes, repo.createInput, err)
	}

	_, res, err := dispatcher.handleWorkflow(ctx, "create_task", "manual-task", mustJSONRPCStruct(t, baseParams))
	if err != nil {
		t.Fatalf("expected nil err for manual task, got %v", err)
	}
	if res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("expected manual task create OK, got %#v", res)
	}
	if repo.createInput == nil || repo.createInput.ProcessInstanceID != nil || repo.createInput.ProcessNodeInstanceID != nil || repo.createInput.ConfigRevision != nil {
		t.Fatalf("expected manual task without process runtime anchors, got %#v", repo.createInput)
	}
}

func TestJsonrpcDispatcher_WorkflowUrgeTaskRecordsEventIntent(t *testing.T) {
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
	params, err := structpb.NewStruct(map[string]any{
		"task_id":          float64(1),
		"expected_version": float64(1),
		"idempotency_key":  "workflow-urge-intent-1",
		"action":           "urge_task",
		"reason":           "请今天确认",
		"payload": map[string]any{
			"entry_path":    " /erp/mobile/tasks ",
			"evidence_refs": []any{" proof-b ", "proof-a", "proof-a", " "},
			"surface_key":   " mobile_role_tasks ",
		},
	})
	if err != nil {
		t.Fatalf("build params failed: %v", err)
	}

	_, res, err := j.handleWorkflow(ctx, "urge_task", "1", params)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("expected OK response, got %#v", res)
	}
	if repo.urgeInput == nil {
		t.Fatalf("expected urge input")
	}
	if repo.urgeInput.ID != 1 || repo.urgeInput.Action != "urge_task" {
		t.Fatalf("unexpected urge input %#v", repo.urgeInput)
	}
	if repo.urgeInput.Reason != "请今天确认" {
		t.Fatalf("expected reason, got %q", repo.urgeInput.Reason)
	}
	if repo.urgeInput.Payload["entry_path"] != "/erp/mobile/tasks" || repo.urgeInput.Payload["surface_key"] != "mobile_role_tasks" {
		t.Fatalf("expected normalized workflow context, got %#v", repo.urgeInput.Payload)
	}
	refs, ok := repo.urgeInput.Payload["evidence_refs"].([]string)
	if !ok || len(refs) != 2 || refs[0] != "proof-a" || refs[1] != "proof-b" {
		t.Fatalf("expected sorted unique evidence refs, got %#v", repo.urgeInput.Payload["evidence_refs"])
	}
	if repo.urgeActorID != 7 || repo.urgeActorRoleKey != "pmc" {
		t.Fatalf("expected actor 7/pmc, got %d/%q", repo.urgeActorID, repo.urgeActorRoleKey)
	}
	data := res.Data.AsMap()
	resultTask, ok := data["task"].(map[string]any)
	if !ok || resultTask["task_status_key"] != "ready" {
		t.Fatalf("expected returned ready task, got %#v", data["task"])
	}
}

func TestJsonrpcDispatcher_LinkedProcessReconciliationFailureKeepsMutationRetryable(t *testing.T) {
	processID := 10
	nodeID := 20
	dispatcher := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		processRuntimeUC: biz.NewProcessRuntimeUsecase(nil, nil),
	}
	res := dispatcher.settleLinkedProcessNodeAfterTask(context.Background(), &biz.WorkflowTask{
		ID:                    99,
		ProcessInstanceID:     &processID,
		ProcessNodeInstanceID: &nodeID,
	}, 7)
	if res == nil || res.Code != errcode.Internal.Code || !strings.Contains(res.Message, "请保留本次操作并重试") {
		t.Fatalf("post-commit process reconciliation failure must remain retryable, got %#v", res)
	}
}

func TestJsonrpcDispatcher_LinkedProcessReconciliationFailsClosedWithoutRuntime(t *testing.T) {
	dispatcher := &jsonrpcDispatcher{
		log: log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
	}
	if res := dispatcher.settleLinkedProcessNodeAfterTask(context.Background(), &biz.WorkflowTask{ID: 100}, 7); res != nil {
		t.Fatalf("ordinary task without process anchors must remain a no-op, got %#v", res)
	}

	processID := 10
	nodeID := 20
	tests := []struct {
		name string
		task *biz.WorkflowTask
	}{
		{
			name: "both anchors",
			task: &biz.WorkflowTask{ID: 101, ProcessInstanceID: &processID, ProcessNodeInstanceID: &nodeID},
		},
		{
			name: "process anchor only",
			task: &biz.WorkflowTask{ID: 102, ProcessInstanceID: &processID},
		},
		{
			name: "process node anchor only",
			task: &biz.WorkflowTask{ID: 103, ProcessNodeInstanceID: &nodeID},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			res := dispatcher.settleLinkedProcessNodeAfterTask(context.Background(), tt.task, 7)
			if res == nil || res.Code != errcode.Internal.Code || !strings.Contains(res.Message, "请保留本次操作并重试") {
				t.Fatalf("anchored task without process runtime must fail closed, got %#v", res)
			}
		})
	}
}

func TestJsonrpcDispatcher_WorkflowCompleteTaskActionCompletesLinkedProcessNode(t *testing.T) {
	processID := 10
	nodeID := 20
	configRevision := "2026.06.30.workflow-tasks-enabled"
	repo := &stubWorkflowJSONRPCRepo{
		currentTask: &biz.WorkflowTask{
			ID:                    42,
			TaskGroup:             "engineering_data",
			SourceType:            "sales_order",
			SourceID:              1001,
			TaskStatusKey:         "ready",
			OwnerRoleKey:          biz.EngineeringRoleKey,
			ConfigRevision:        &configRevision,
			ProcessInstanceID:     &processID,
			ProcessNodeInstanceID: &nodeID,
			Payload:               map[string]any{},
		},
	}
	processRepo := &stubProcessRuntimeJSONRPCRepo{
		process: &biz.ProcessInstance{
			ID: processID, ProcessKey: biz.ProcessKeySalesOrderAcceptance,
			BusinessRefType: "sales_order", BusinessRefID: 1001,
			Status: biz.ProcessStatusActive,
		},
		node: &biz.ProcessNodeInstance{
			ID:                nodeID,
			ProcessInstanceID: processID,
			NodeType:          biz.ProcessNodeTypeHumanTask,
			Status:            biz.ProcessNodeStatusActive,
			Version:           4,
		},
	}
	j := &jsonrpcDispatcher{
		log: log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin(
			[]string{biz.EngineeringRoleKey, biz.SalesRoleKey},
			biz.PermissionWorkflowTaskComplete,
			biz.PermissionSalesOrderRead,
		)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
		processRuntimeUC: biz.NewProcessRuntimeUsecase(processRepo, repo),
	}
	params, err := structpb.NewStruct(map[string]any{
		"task_id":          float64(42),
		"expected_version": float64(1),
		"idempotency_key":  "workflow-linked-complete-42",
		"action_key":       "complete",
		"payload": map[string]any{
			"feedback": "工程资料已齐套",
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
	if processRepo.completedNode == nil {
		t.Fatalf("expected linked process node completion")
	}
	if processRepo.completedNode.ID != nodeID || processRepo.completedNode.ProcessInstanceID != processID {
		t.Fatalf("unexpected process node completion input %#v", processRepo.completedNode)
	}
	if processRepo.completedNode.ExpectedVersion != 4 {
		t.Fatalf("expected version 4, got %#v", processRepo.completedNode)
	}
	if processRepo.completedNode.Outcome != "" {
		t.Fatalf("client feedback must not control the process outcome, got %q", processRepo.completedNode.Outcome)
	}
}

func TestJsonrpcDispatcher_WorkflowRejectTaskActionSettlesLinkedProcessNode(t *testing.T) {
	processID := 10
	nodeID := 20
	configRevision := "2026.06.30.workflow-tasks-enabled"
	repo := &stubWorkflowJSONRPCRepo{currentTask: &biz.WorkflowTask{
		ID:                    42,
		TaskGroup:             "order_approval",
		SourceType:            "sales_order",
		SourceID:              1001,
		TaskStatusKey:         "ready",
		OwnerRoleKey:          biz.BossRoleKey,
		ConfigRevision:        &configRevision,
		ProcessInstanceID:     &processID,
		ProcessNodeInstanceID: &nodeID,
		Payload:               map[string]any{},
	}}
	processRepo := &stubProcessRuntimeJSONRPCRepo{node: &biz.ProcessNodeInstance{
		ID:                nodeID,
		ProcessInstanceID: processID,
		NodeType:          biz.ProcessNodeTypeApproval,
		Status:            biz.ProcessNodeStatusActive,
		Version:           4,
	}, process: &biz.ProcessInstance{
		ID: processID, ProcessKey: biz.ProcessKeySalesOrderAcceptance,
		BusinessRefType: "sales_order", BusinessRefID: 1001,
		Status: biz.ProcessStatusActive,
	}}
	j := &jsonrpcDispatcher{
		log: log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin(
			[]string{biz.BossRoleKey},
			biz.PermissionWorkflowTaskReject,
			biz.PermissionSalesOrderRead,
		)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
		processRuntimeUC: biz.NewProcessRuntimeUsecase(processRepo, repo),
	}
	params := mustJSONRPCStruct(t, map[string]any{
		"task_id":          float64(42),
		"expected_version": float64(1),
		"idempotency_key":  "workflow-linked-reject-42",
		"action_key":       "reject",
		"reason":           "客户交期尚未确认",
		"payload":          map[string]any{},
	})

	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "reject_task_action", "1", params)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("expected OK response, got %#v", res)
	}
	if processRepo.completedNode == nil || processRepo.completedNode.Outcome != "rejected" {
		t.Fatalf("expected rejected process node settlement, got %#v", processRepo.completedNode)
	}
	if processRepo.blockedProcess == nil || processRepo.blockedProcess.ID != processID {
		t.Fatalf("linked rejection without route must block process, got %#v", processRepo.blockedProcess)
	}
}

func TestJsonrpcDispatcher_WorkflowRejectTaskActionRetryReconcilesWithoutTaskRewrite(t *testing.T) {
	processID := 10
	nodeID := 20
	reason := "客户交期尚未确认"
	configRevision := "2026.06.30.workflow-tasks-enabled"
	repo := &stubWorkflowJSONRPCRepo{currentTask: &biz.WorkflowTask{
		ID:                    42,
		TaskGroup:             "order_approval",
		SourceType:            "sales_order",
		SourceID:              1001,
		TaskStatusKey:         "rejected",
		OwnerRoleKey:          biz.BossRoleKey,
		BlockedReason:         &reason,
		ConfigRevision:        &configRevision,
		ProcessInstanceID:     &processID,
		ProcessNodeInstanceID: &nodeID,
		Payload:               map[string]any{"rejected_reason": reason},
	}}
	var receiptHash string
	repo.resolveMutation = func(_ int, _ string, intentHash string) (*biz.WorkflowTask, bool, error) {
		if receiptHash == "" {
			receiptHash = intentHash
			return repo.currentTask, true, nil
		}
		if receiptHash != intentHash {
			return nil, false, biz.ErrIdempotencyConflict
		}
		return repo.currentTask, true, nil
	}
	processRepo := &stubProcessRuntimeJSONRPCRepo{node: &biz.ProcessNodeInstance{
		ID:                nodeID,
		ProcessInstanceID: processID,
		NodeType:          biz.ProcessNodeTypeApproval,
		Status:            biz.ProcessNodeStatusActive,
		Version:           4,
	}, process: &biz.ProcessInstance{
		ID: processID, ProcessKey: biz.ProcessKeySalesOrderAcceptance,
		BusinessRefType: "sales_order", BusinessRefID: 1001,
		Status: biz.ProcessStatusActive,
	}}
	j := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.BossRoleKey}, biz.PermissionWorkflowTaskReject)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
		processRuntimeUC: biz.NewProcessRuntimeUsecase(processRepo, repo),
	}
	params := mustJSONRPCStruct(t, map[string]any{
		"task_id":          float64(42),
		"expected_version": float64(1),
		"idempotency_key":  "workflow-linked-reject-replay-42",
		"action_key":       "reject",
		"reason":           reason,
		"payload":          map[string]any{},
	})

	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "reject_task_action", "1", params)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("expected retry reconciliation OK, got %#v", res)
	}
	if repo.updateInput != nil {
		t.Fatalf("same terminal retry must not rewrite task or duplicate side effects, got %#v", repo.updateInput)
	}
	if processRepo.completedNode == nil || processRepo.completedNode.Outcome != "rejected" {
		t.Fatalf("expected retry to settle still-active linked node, got %#v", processRepo.completedNode)
	}

	processRepo.completedNode = nil
	mismatchParams := mustJSONRPCStruct(t, map[string]any{
		"task_id":          float64(42),
		"expected_version": float64(1),
		"idempotency_key":  "workflow-linked-reject-replay-42",
		"action_key":       "reject",
		"reason":           "另一个退回原因",
		"payload":          map[string]any{},
	})
	_, mismatchRes, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "reject_task_action", "2", mismatchParams)
	if err != nil {
		t.Fatalf("expected nil err for mismatched retry, got %v", err)
	}
	if mismatchRes == nil || mismatchRes.Code != errcode.IdempotencyConflict.Code {
		t.Fatalf("expected mismatched terminal retry rejected, got %#v", mismatchRes)
	}
	if processRepo.completedNode != nil || repo.updateInput != nil {
		t.Fatalf("mismatched terminal retry must not mutate task or process")
	}
}

func TestJsonrpcDispatcher_WorkflowControlledTaskActionsUseServerStatusAndActorRole(t *testing.T) {
	tests := []struct {
		name           string
		method         string
		actionKey      string
		permission     string
		wantStatus     string
		wantBusiness   string
		reason         string
		successMessage string
	}{
		{
			name:           "block action writes blocked with reason",
			method:         "block_task_action",
			actionKey:      "block",
			permission:     biz.PermissionWorkflowTaskUpdate,
			wantStatus:     "blocked",
			wantBusiness:   "blocked",
			reason:         " 等待资料确认 ",
			successMessage: "任务阻塞已记录",
		},
		{
			name:           "reject action writes rejected with reason",
			method:         "reject_task_action",
			actionKey:      "reject",
			permission:     biz.PermissionWorkflowTaskReject,
			wantStatus:     "rejected",
			reason:         " 信息不完整 ",
			successMessage: "任务退回已记录",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			repo := &stubWorkflowJSONRPCRepo{
				currentTask: &biz.WorkflowTask{
					ID:            43,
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
				adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, tt.permission)},
				workflowUC:       biz.NewWorkflowUsecase(repo),
				customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
			}
			params, err := structpb.NewStruct(map[string]any{
				"task_id":          float64(43),
				"expected_version": float64(1),
				"idempotency_key":  "workflow-controlled-" + tt.actionKey,
				"action_key":       tt.actionKey,
				"reason":           tt.reason,
				"payload": map[string]any{
					"entry_path":  "/erp/mobile/tasks",
					"surface_key": "mobile_role_tasks",
				},
			})
			if err != nil {
				t.Fatalf("build params failed: %v", err)
			}

			_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), tt.method, "1", params)
			if err != nil {
				t.Fatalf("expected nil err, got %v", err)
			}
			if res == nil || res.Code != errcode.OK.Code || res.Message != tt.successMessage {
				t.Fatalf("expected OK response %q, got %#v", tt.successMessage, res)
			}
			if repo.updateInput == nil || repo.updateInput.TaskStatusKey != tt.wantStatus {
				t.Fatalf("expected %s to write status %q, got %#v", tt.method, tt.wantStatus, repo.updateInput)
			}
			if repo.updateInput.BusinessStatusKey != tt.wantBusiness {
				t.Fatalf("expected business status %q, got %q", tt.wantBusiness, repo.updateInput.BusinessStatusKey)
			}
			if repo.updateInput.Reason != strings.TrimSpace(tt.reason) {
				t.Fatalf("expected trimmed reason, got %q", repo.updateInput.Reason)
			}
			if repo.updateInput.Payload["entry_path"] != "/erp/mobile/tasks" || repo.updateInput.Payload["surface_key"] != "mobile_role_tasks" {
				t.Fatalf("expected controlled action context to pass through, got %#v", repo.updateInput.Payload)
			}
			if repo.updateActorRoleKey != biz.QualityRoleKey {
				t.Fatalf("expected server-derived actor role %q, got %q", biz.QualityRoleKey, repo.updateActorRoleKey)
			}
		})
	}
}

func TestJsonrpcDispatcher_WorkflowOptionalExplanationContracts(t *testing.T) {
	for _, method := range []string{"resume_task_action", "urge_task"} {
		for _, value := range []any{nil, "", "  ", "  已核对  ", float64(12), true} {
			t.Run(fmt.Sprintf("%s/%v", method, value), func(t *testing.T) {
				repo := &stubWorkflowJSONRPCRepo{currentTask: &biz.WorkflowTask{ID: 43, TaskGroup: "generic", SourceType: "generic-source", SourceID: 1, TaskStatusKey: "blocked", OwnerRoleKey: biz.QualityRoleKey, Version: 1, Payload: map[string]any{"blocked_reason": "旧原因"}}}
				j := &jsonrpcDispatcher{log: log.NewHelper(log.NewStdLogger(io.Discard)), adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, biz.PermissionWorkflowTaskUpdate)}, workflowUC: biz.NewWorkflowUsecase(repo), customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled")}
				params := map[string]any{"task_id": float64(43), "expected_version": float64(1), "idempotency_key": "optional-explanation", "payload": map[string]any{}}
				if method == "resume_task_action" {
					params["action_key"] = "resume"
				} else {
					params["action"] = "urge_task"
				}
				if value != nil {
					params["reason"] = value
				}
				_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), method, "1", mustJSONRPCStruct(t, params))
				_, isText := value.(string)
				if value != nil && !isText {
					if err != nil || res == nil || res.Code != errcode.InvalidParam.Code || repo.updateInput != nil || repo.urgeInput != nil {
						t.Fatalf("non-text explanation must fail before mutation: result=%#v err=%v", res, err)
					}
					return
				}
				if err != nil || res == nil || res.Code != errcode.OK.Code {
					t.Fatalf("optional explanation must succeed: result=%#v err=%v", res, err)
				}
				want := ""
				if text, ok := value.(string); ok {
					want = strings.TrimSpace(text)
				}
				if method == "resume_task_action" && (repo.updateInput == nil || repo.updateInput.Reason != want) {
					t.Fatalf("resume explanation mismatch: %#v", repo.updateInput)
				}
				if method == "urge_task" && (repo.urgeInput == nil || repo.urgeInput.Reason != want) {
					t.Fatalf("urge explanation mismatch: %#v", repo.urgeInput)
				}
			})
		}
	}
}

func TestJsonrpcDispatcher_WorkflowResumeTaskActionReplaysReceiptAndRejectsNewAttempt(t *testing.T) {
	receiptKey := "workflow-resume-receipt-44"
	businessStatusKey := "blocked"
	resumedTask := &biz.WorkflowTask{
		ID:                44,
		TaskGroup:         "generic",
		SourceType:        "generic-source",
		SourceID:          1,
		TaskStatusKey:     "ready",
		OwnerRoleKey:      biz.QualityRoleKey,
		BusinessStatusKey: &businessStatusKey,
		Payload:           map[string]any{"surface_key": "mobile_role_tasks"},
		Version:           2,
	}
	var storedIntentHash string
	repo := &stubWorkflowJSONRPCRepo{currentTask: resumedTask}
	repo.resolveMutation = func(_ int, idempotencyKey string, intentHash string) (*biz.WorkflowTask, bool, error) {
		if idempotencyKey != receiptKey {
			return nil, false, nil
		}
		if storedIntentHash == "" {
			storedIntentHash = intentHash
		}
		if intentHash != storedIntentHash {
			return nil, false, biz.ErrIdempotencyConflict
		}
		return resumedTask, true, nil
	}
	j := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.QualityRoleKey}, biz.PermissionWorkflowTaskUpdate)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params := map[string]any{
		"task_id":          float64(44),
		"expected_version": float64(1),
		"idempotency_key":  receiptKey,
		"action_key":       "resume",
		"reason":           "阻塞资料已补齐",
		"payload":          map[string]any{"surface_key": "mobile_role_tasks"},
	}

	for attempt := 1; attempt <= 2; attempt++ {
		_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "resume_task_action", "resume-replay", mustJSONRPCStruct(t, params))
		if err != nil {
			t.Fatalf("resume receipt replay %d transport error: %v", attempt, err)
		}
		if res == nil || res.Code != errcode.OK.Code {
			t.Fatalf("resume receipt replay %d must succeed, got %#v", attempt, res)
		}
	}

	changedIntent := map[string]any{}
	for key, value := range params {
		changedIntent[key] = value
	}
	changedIntent["reason"] = "另一个解除阻塞原因"
	_, conflictRes, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "resume_task_action", "resume-conflict", mustJSONRPCStruct(t, changedIntent))
	if err != nil {
		t.Fatalf("resume receipt conflict transport error: %v", err)
	}
	if conflictRes == nil || conflictRes.Code != errcode.IdempotencyConflict.Code {
		t.Fatalf("same resume receipt with changed intent must conflict, got %#v", conflictRes)
	}

	newReceipt := map[string]any{}
	for key, value := range params {
		newReceipt[key] = value
	}
	newReceipt["idempotency_key"] = "workflow-resume-new-receipt-44"
	newReceipt["expected_version"] = float64(2)
	_, settledRes, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "resume_task_action", "resume-new-receipt", mustJSONRPCStruct(t, newReceipt))
	if err != nil {
		t.Fatalf("new resume receipt transport error: %v", err)
	}
	if settledRes == nil || settledRes.Code != errcode.InvalidParam.Code {
		t.Fatalf("new receipt must not resume an already ready task, got %#v", settledRes)
	}
	if repo.updateCalls != 0 {
		t.Fatalf("receipt replay and invalid new attempt must not rewrite the task, got %d writes", repo.updateCalls)
	}
}
