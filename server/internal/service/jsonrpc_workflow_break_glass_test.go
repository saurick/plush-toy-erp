package service

import (
	"fmt"
	"io"
	"strings"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/go-kratos/kratos/v2/log"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestJsonrpcDispatcher_WorkflowCompleteTaskActionRejectsSuperAdminWithoutBreakGlass(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{
		currentTask: &biz.WorkflowTask{
			ID:            12,
			TaskCode:      "SHIP-REL-12",
			TaskGroup:     "shipment_release",
			SourceType:    "shipping-release",
			SourceID:      12,
			TaskStatusKey: "ready",
			OwnerRoleKey:  biz.WarehouseRoleKey,
			Payload:       map[string]any{"shipment_release": true},
		},
	}
	admin := workflowJSONRPCAdmin([]string{biz.FinanceRoleKey}, biz.PermissionWorkflowTaskComplete)
	admin.IsSuperAdmin = true
	j := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: admin},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params, err := structpb.NewStruct(map[string]any{
		"task_id":          float64(12),
		"expected_version": float64(1),
		"idempotency_key":  "workflow-super-admin-denied-12",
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
		t.Fatalf("super admin without break-glass must not update task, got %#v", repo.updateInput)
	}
}

func TestJsonrpcDispatcher_WorkflowCompleteTaskActionAllowsAuditedSuperAdminBreakGlass(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{
		currentTask: &biz.WorkflowTask{
			ID:            13,
			TaskCode:      biz.WorkflowSourceTaskCode(biz.WorkflowSourceTaskShipmentReleaseGroup, 13),
			TaskGroup:     biz.WorkflowSourceTaskShipmentReleaseGroup,
			SourceType:    biz.WorkflowSourceTaskShipmentSourceType,
			SourceID:      13,
			TaskStatusKey: "ready",
			OwnerRoleKey:  biz.WarehouseRoleKey,
			Payload: map[string]any{
				"source_task_contract":    biz.WorkflowSourceTaskContractV1,
				"source_task_producer":    biz.WorkflowSourceTaskShipmentSubmitReleaseProducer,
				"source_task_intent_hash": strings.Repeat("a", 64),
				"shipment_id":             13,
				"shipment_release":        true,
			},
		},
	}
	admin := workflowJSONRPCAdmin([]string{biz.FinanceRoleKey}, biz.PermissionWorkflowTaskComplete)
	admin.IsSuperAdmin = true
	j := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: admin},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	expiresAt := time.Now().Add(time.Hour).Unix()
	params, err := structpb.NewStruct(map[string]any{
		"task_id":                float64(13),
		"expected_version":       float64(1),
		"idempotency_key":        "workflow-break-glass-13",
		"action_key":             "complete",
		"break_glass":            true,
		"break_glass_reason":     "客户现场紧急放行排障",
		"break_glass_expires_at": float64(expiresAt),
		"payload":                map[string]any{},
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
		t.Fatalf("expected audited break-glass to update done, got %#v", repo.updateInput)
	}
	if repo.updateActorRoleKey != biz.AdminRoleKey {
		t.Fatalf("break-glass actor role must stay admin, got %q", repo.updateActorRoleKey)
	}
	if repo.updateInput.AuditEvent == nil {
		t.Fatalf("expected break-glass audit to be attached to the task transaction")
	}
	event := biz.EnrichRuntimeAuditEvent(biz.RuntimeAuditEvent{
		EventType: repo.updateInput.AuditEvent.EventType,
		EventKey:  repo.updateInput.AuditEvent.EventKey,
		Source:    repo.updateInput.AuditEvent.Source,
		Payload:   repo.updateInput.AuditEvent.Payload,
	})
	if event.EventType != "workflow_break_glass" || event.EventKey != "workflow_task.break_glass" || event.Source != "workflow" {
		t.Fatalf("unexpected audit event %#v", event)
	}
	if event.RiskLevel != "high" {
		t.Fatalf("break-glass audit must be high risk, got %q", event.RiskLevel)
	}
	receiptHash := repo.updateInput.IntentHash
	receiptTask := repo.currentTask
	repo.resolveMutation = func(_ int, key string, intentHash string) (*biz.WorkflowTask, bool, error) {
		if key != "workflow-break-glass-13" {
			return nil, false, nil
		}
		if intentHash != receiptHash {
			return nil, false, biz.ErrIdempotencyConflict
		}
		return receiptTask, true, nil
	}
	_, replayRes, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "complete_task_action", "2", params)
	if err != nil || replayRes == nil || replayRes.Code != errcode.OK.Code {
		t.Fatalf("break-glass exact replay must succeed, response=%#v err=%v", replayRes, err)
	}
	if repo.updateCalls != 1 {
		t.Fatalf("break-glass replay must not rewrite task or duplicate its audit, update calls=%d", repo.updateCalls)
	}
	breakGlass, ok := event.Payload["break_glass"].(map[string]any)
	if !ok {
		t.Fatalf("expected break_glass payload, got %#v", event.Payload)
	}
	if breakGlass["reason"] != "客户现场紧急放行排障" || breakGlass["requested_next_status_key"] != "done" {
		t.Fatalf("unexpected break_glass payload %#v", breakGlass)
	}
	if strings.Contains(event.Summary, "执行了") {
		t.Fatalf("break-glass audit summary must describe a request, got %q", event.Summary)
	}
	target, ok := event.Payload["target"].(map[string]any)
	if !ok ||
		target["type"] != "workflow_task" ||
		target["key"] != biz.WorkflowSourceTaskCode(biz.WorkflowSourceTaskShipmentReleaseGroup, 13) {
		t.Fatalf("unexpected audit target %#v", event.Payload["target"])
	}
}

func TestJsonrpcDispatcher_WorkflowBreakGlassCannotBypassUnresolvedSourceAccess(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{
		currentTask: &biz.WorkflowTask{
			ID:            14,
			TaskCode:      biz.WorkflowSourceTaskCode(biz.WorkflowSourceTaskShipmentReleaseGroup, 14),
			TaskGroup:     biz.WorkflowSourceTaskShipmentReleaseGroup,
			SourceType:    biz.WorkflowSourceTaskShipmentSourceType,
			SourceID:      14,
			TaskStatusKey: "ready",
			OwnerRoleKey:  biz.WarehouseRoleKey,
			Payload:       map[string]any{"shipment_release": true},
		},
	}
	admin := workflowJSONRPCAdmin(
		[]string{biz.FinanceRoleKey},
		biz.PermissionWorkflowTaskComplete,
	)
	admin.IsSuperAdmin = true
	dispatcher := &jsonrpcDispatcher{
		log: log.NewHelper(log.With(
			log.NewStdLogger(io.Discard),
			"module",
			"service.jsonrpc.workflow_source_break_glass.test",
		)),
		adminReader:      stubAdminAccountReader{admin: admin},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params := mustJSONRPCStruct(t, map[string]any{
		"task_id":                float64(14),
		"expected_version":       float64(1),
		"idempotency_key":        "workflow-break-glass-unresolved-source-14",
		"action_key":             "complete",
		"break_glass":            true,
		"break_glass_reason":     "来源规则异常时尝试紧急放行",
		"break_glass_expires_at": float64(time.Now().Add(time.Hour).Unix()),
		"payload":                map[string]any{},
	})

	_, result, err := dispatcher.handleWorkflow(
		workflowJSONRPCAdminContext(),
		"complete_task_action",
		"workflow-break-glass-unresolved-source",
		params,
	)
	if err != nil {
		t.Fatalf("unresolved source break-glass transport error: %v", err)
	}
	if result == nil || result.Code != errcode.PermissionDenied.Code {
		t.Fatalf("unresolved source break-glass result = %#v, want permission denied", result)
	}
	if repo.updateInput != nil {
		t.Fatalf("unresolved source break-glass must not update the task: %#v", repo.updateInput)
	}
}

func TestJsonrpcDispatcher_WorkflowBreakGlassRejectsNonCanonicalParamsBeforeWrite(t *testing.T) {
	futureUnix := float64(time.Now().Add(time.Hour).Unix())
	customerConfigUC := workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled")
	admin := workflowJSONRPCAdmin([]string{biz.AdminRoleKey}, biz.PermissionWorkflowTaskComplete)
	admin.IsSuperAdmin = true
	tests := []struct {
		name   string
		fields map[string]any
	}{
		{
			name: "string true",
			fields: map[string]any{
				"break_glass":            "true",
				"break_glass_reason":     "紧急处理",
				"break_glass_expires_at": futureUnix,
			},
		},
		{
			name: "numeric true",
			fields: map[string]any{
				"break_glass":            float64(1),
				"break_glass_reason":     "紧急处理",
				"break_glass_expires_at": futureUnix,
			},
		},
		{
			name: "null boolean",
			fields: map[string]any{
				"break_glass":            nil,
				"break_glass_reason":     "紧急处理",
				"break_glass_expires_at": futureUnix,
			},
		},
		{
			name:   "orphan reason",
			fields: map[string]any{"break_glass_reason": "紧急处理"},
		},
		{
			name:   "orphan expiry",
			fields: map[string]any{"break_glass_expires_at": futureUnix},
		},
		{
			name: "false with reason",
			fields: map[string]any{
				"break_glass":        false,
				"break_glass_reason": "紧急处理",
			},
		},
		{
			name: "false with expiry",
			fields: map[string]any{
				"break_glass":            false,
				"break_glass_expires_at": futureUnix,
			},
		},
		{
			name: "string expiry",
			fields: map[string]any{
				"break_glass":            true,
				"break_glass_reason":     "紧急处理",
				"break_glass_expires_at": fmt.Sprint(int64(futureUnix)),
			},
		},
		{
			name: "fractional expiry",
			fields: map[string]any{
				"break_glass":            true,
				"break_glass_reason":     "紧急处理",
				"break_glass_expires_at": futureUnix + 0.5,
			},
		},
		{
			name: "unsafe expiry",
			fields: map[string]any{
				"break_glass":            true,
				"break_glass_reason":     "紧急处理",
				"break_glass_expires_at": float64(9007199254740992),
			},
		},
		{
			name: "zero expiry",
			fields: map[string]any{
				"break_glass":            true,
				"break_glass_reason":     "紧急处理",
				"break_glass_expires_at": float64(0),
			},
		},
		{
			name: "negative expiry",
			fields: map[string]any{
				"break_glass":            true,
				"break_glass_reason":     "紧急处理",
				"break_glass_expires_at": float64(-1),
			},
		},
		{
			name: "non string reason",
			fields: map[string]any{
				"break_glass":            true,
				"break_glass_reason":     float64(123),
				"break_glass_expires_at": futureUnix,
			},
		},
		{
			name: "missing expiry",
			fields: map[string]any{
				"break_glass":        true,
				"break_glass_reason": "紧急处理",
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			params := map[string]any{
				"task_id":          float64(15),
				"expected_version": float64(1),
				"idempotency_key":  "workflow-break-glass-strict-" + strings.ReplaceAll(tt.name, " ", "-"),
				"action_key":       "complete",
				"payload":          map[string]any{},
			}
			for key, value := range tt.fields {
				params[key] = value
			}
			repo := &stubWorkflowJSONRPCRepo{}
			dispatcher := &jsonrpcDispatcher{
				log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
				adminReader:      stubAdminAccountReader{admin: admin},
				workflowUC:       biz.NewWorkflowUsecase(repo),
				customerConfigUC: customerConfigUC,
			}

			_, res, err := dispatcher.handleWorkflow(
				workflowJSONRPCAdminContext(),
				"complete_task_action",
				"1",
				mustJSONRPCStruct(t, params),
			)
			if err != nil {
				t.Fatalf("expected nil transport error, got %v", err)
			}
			if res == nil || res.Code != errcode.InvalidParam.Code {
				t.Fatalf("non-canonical break-glass params must return InvalidParam, got %#v", res)
			}
			if repo.updateCalls != 0 || repo.updateInput != nil {
				t.Fatalf("invalid break-glass params must not write, calls=%d input=%#v", repo.updateCalls, repo.updateInput)
			}
		})
	}
}

func TestGetWorkflowBreakGlassGrantAllowsExplicitFalseWithoutAuxiliaryFields(t *testing.T) {
	grant, res := getWorkflowBreakGlassGrant(map[string]any{"break_glass": false})
	if grant != nil || res != nil {
		t.Fatalf("explicit false without auxiliary fields must remain a no-op, grant=%#v result=%#v", grant, res)
	}
}

func TestJsonrpcDispatcher_WorkflowBreakGlassRejectsMissingOrInvalidScope(t *testing.T) {
	tests := []struct {
		name   string
		admin  *biz.AdminUser
		params map[string]any
	}{
		{
			name: "missing reason",
			admin: func() *biz.AdminUser {
				admin := workflowJSONRPCAdmin([]string{biz.AdminRoleKey}, biz.PermissionWorkflowTaskComplete)
				admin.IsSuperAdmin = true
				return admin
			}(),
			params: map[string]any{
				"task_id":                float64(14),
				"expected_version":       float64(1),
				"break_glass":            true,
				"break_glass_expires_at": float64(time.Now().Add(time.Hour).Unix()),
				"payload":                map[string]any{},
			},
		},
		{
			name: "expired",
			admin: func() *biz.AdminUser {
				admin := workflowJSONRPCAdmin([]string{biz.AdminRoleKey}, biz.PermissionWorkflowTaskComplete)
				admin.IsSuperAdmin = true
				return admin
			}(),
			params: map[string]any{
				"task_id":                float64(14),
				"expected_version":       float64(1),
				"break_glass":            true,
				"break_glass_reason":     "过期验证",
				"break_glass_expires_at": float64(time.Now().Add(-time.Minute).Unix()),
				"payload":                map[string]any{},
			},
		},
		{
			name:  "ordinary admin cannot use break glass",
			admin: workflowJSONRPCAdmin([]string{biz.FinanceRoleKey}, biz.PermissionWorkflowTaskComplete),
			params: map[string]any{
				"task_id":                float64(14),
				"expected_version":       float64(1),
				"break_glass":            true,
				"break_glass_reason":     "普通账号不能使用",
				"break_glass_expires_at": float64(time.Now().Add(time.Hour).Unix()),
				"payload":                map[string]any{},
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tt.params["idempotency_key"] = "workflow-break-glass-invalid-14"
			repo := &stubWorkflowJSONRPCRepo{
				currentTask: &biz.WorkflowTask{
					ID:            14,
					TaskCode:      "SHIP-REL-14",
					TaskGroup:     "shipment_release",
					SourceType:    "shipping-release",
					SourceID:      14,
					TaskStatusKey: "ready",
					OwnerRoleKey:  biz.WarehouseRoleKey,
					Payload:       map[string]any{"shipment_release": true},
				},
			}
			auditRepo := newMemAdminManageRepoForData()
			j := &jsonrpcDispatcher{
				log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
				adminReader:      stubAdminAccountReader{admin: tt.admin},
				workflowUC:       biz.NewWorkflowUsecase(repo),
				customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
				adminManageUC:    biz.NewAdminManageUsecase(auditRepo, log.NewStdLogger(io.Discard), nil),
			}
			params, err := structpb.NewStruct(tt.params)
			if err != nil {
				t.Fatalf("build params failed: %v", err)
			}

			_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "complete_task_action", "1", params)
			if err != nil {
				t.Fatalf("expected nil err, got %v", err)
			}
			if res == nil || res.Code == errcode.OK.Code {
				t.Fatalf("expected rejected break-glass response, got %#v", res)
			}
			if repo.updateInput != nil {
				t.Fatalf("rejected break-glass must not update task, got %#v", repo.updateInput)
			}
			if len(auditRepo.auditLogs) != 0 {
				t.Fatalf("rejected break-glass must not write audit, got %#v", auditRepo.auditLogs)
			}
		})
	}
}
