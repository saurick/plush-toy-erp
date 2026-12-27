package service

import (
	"encoding/json"
	"io"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/go-kratos/kratos/v2/log"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestJsonrpcDispatcher_WorkflowGetTaskProcessContextUsesTaskVisibility(t *testing.T) {
	processID := 10
	nodeID := 20
	sourceNo := "SO-TRIAL-001"
	configRevision := "2026.06.30.workflow-tasks-enabled"
	startedAt := time.Now().Add(-time.Hour)
	repo := &stubWorkflowJSONRPCRepo{currentTask: &biz.WorkflowTask{
		ID: 42, TaskGroup: "order_approval", SourceType: "sales_order", SourceID: 1001, SourceNo: &sourceNo,
		TaskStatusKey: "ready", OwnerRoleKey: biz.BossRoleKey, ConfigRevision: &configRevision,
		ProcessInstanceID: &processID, ProcessNodeInstanceID: &nodeID, Version: 1,
	}}
	processRepo := &stubProcessRuntimeJSONRPCRepo{
		process: &biz.ProcessInstance{ID: processID, ProcessKey: biz.ProcessKeySalesOrderAcceptance, ProcessVersion: "v1", BusinessRefType: "sales_order", BusinessRefID: 1001, BusinessRefNo: &sourceNo, Status: biz.ProcessStatusActive, StartedAt: startedAt},
		nodes: []*biz.ProcessNodeInstance{
			{ID: 19, ProcessInstanceID: processID, NodeKey: "submit_sales_order", NodeType: biz.ProcessNodeTypeDomainCommand, Attempt: 1, Version: 1, Status: biz.ProcessNodeStatusCompleted},
			{ID: nodeID, ProcessInstanceID: processID, NodeKey: "order_approval", NodeType: biz.ProcessNodeTypeApproval, Attempt: 1, Version: 1, Status: biz.ProcessNodeStatusActive},
		},
	}
	j := &jsonrpcDispatcher{
		log:         log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.BossRoleKey}, biz.PermissionWorkflowTaskRead)},
		workflowUC:  biz.NewWorkflowUsecase(repo), processRuntimeUC: biz.NewProcessRuntimeUsecase(processRepo, repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params, _ := structpb.NewStruct(map[string]any{"task_id": float64(42)})
	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "get_task_process_context", "1", params)
	if err != nil || res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("expected process context OK, res=%#v err=%v", res, err)
	}
	contextMap := res.Data.AsMap()["process_context"].(map[string]any)
	instance := contextMap["process_instance"].(map[string]any)
	if instance["status"] != biz.ProcessStatusActive || len(contextMap["current_nodes"].([]any)) != 1 || len(contextMap["completed_nodes"].([]any)) != 1 {
		t.Fatalf("unexpected process context %#v", contextMap)
	}
	if _, exposed := instance["definition_hash"]; exposed {
		t.Fatalf("business read model must not expose internal definition hash")
	}
	if approvalForm, exists := contextMap["approval_form"]; !exists || approvalForm != nil {
		t.Fatalf("ordinary approval task must serialize approval_form as null, got %#v", approvalForm)
	}
	responsibilities, ok := contextMap["current_responsibilities"].([]any)
	if !ok || len(responsibilities) != 1 {
		t.Fatalf("unexpected current responsibilities %#v", contextMap["current_responsibilities"])
	}
	responsibility := responsibilities[0].(map[string]any)
	if responsibility["node_instance_id"] != float64(nodeID) || responsibility["owner_role_key"] != biz.BossRoleKey {
		t.Fatalf("unexpected responsibility %#v", responsibility)
	}
	if _, exposed := responsibility["assignee_id"]; exposed {
		t.Fatal("process responsibility must not expose a concrete assignee")
	}

	j.adminReader = stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionWorkflowTaskRead)}
	_, denied, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "get_task_process_context", "2", params)
	if err != nil || denied == nil || denied.Code != errcode.PermissionDenied.Code {
		t.Fatalf("out-of-scope task process context must stay hidden, res=%#v err=%v", denied, err)
	}
}

func TestWorkflowProcessInstanceSummaryKeepsPersistedResolution(t *testing.T) {
	for _, kind := range []string{
		biz.ProcessResolutionSucceeded, biz.ProcessResolutionRejected,
		biz.ProcessResolutionCancelled, biz.ProcessResolutionCompensated,
	} {
		t.Run(kind, func(t *testing.T) {
			reason := "按来源单据处理结果结束"
			completedAt := time.Unix(1_800_000_100, 0)
			resolvedAt := completedAt.Add(time.Minute)
			data := newDataStruct(map[string]any{
				"process_instance": workflowProcessInstanceSummaryToMap(&biz.ProcessInstance{
					ID: 10, ProcessKey: biz.ProcessKeySalesOrderAcceptance, ProcessVersion: "v1",
					Status: biz.ProcessStatusCompleted, StartedAt: completedAt.Add(-time.Hour),
					CompletedAt: &completedAt, ResolutionKind: &kind, ResolutionReason: &reason, ResolvedAt: &resolvedAt,
				}),
			})
			instance := data.AsMap()["process_instance"].(map[string]any)
			if instance["resolution_kind"] != kind || instance["resolution_reason"] != reason ||
				instance["resolved_at"] != float64(resolvedAt.Unix()) || instance["completed_at"] != float64(completedAt.Unix()) {
				t.Fatalf("summary must preserve resolution separately from completion: %#v", instance)
			}
		})
	}
	t.Run("unresolved", func(t *testing.T) {
		summary := workflowProcessInstanceSummaryToMap(&biz.ProcessInstance{ID: 10, Status: biz.ProcessStatusActive})
		for _, key := range []string{"resolution_kind", "resolution_reason", "resolved_at"} {
			if value, exists := summary[key]; !exists || value != nil {
				t.Fatalf("missing resolution must remain explicit null: %s = %#v, exists=%v", key, value, exists)
			}
		}
	})
}

func TestJsonrpcDispatcher_WorkflowGetWithdrawnTaskProcessContextUsesTaskVisibility(t *testing.T) {
	for _, kind := range []string{biz.ProcessResolutionCancelled, biz.ProcessResolutionCompensated} {
		t.Run(kind, func(t *testing.T) {
			processID, nodeID := 10, 20
			configRevision := "2026.06.30.workflow-tasks-enabled"
			reason := "终止来源流程并撤回后续任务"
			resolvedAt := time.Unix(1_800_000_100, 0)
			repo := &stubWorkflowJSONRPCRepo{currentTask: &biz.WorkflowTask{
				ID: 42, TaskGroup: "order_approval", SourceType: "sales_order", SourceID: 1001,
				TaskStatusKey: "withdrawn", OwnerRoleKey: biz.BossRoleKey, ConfigRevision: &configRevision,
				ProcessInstanceID: &processID, ProcessNodeInstanceID: &nodeID, Version: 2,
			}}
			processRepo := &stubProcessRuntimeJSONRPCRepo{
				process: &biz.ProcessInstance{
					ID: processID, ProcessKey: biz.ProcessKeySalesOrderAcceptance, ProcessVersion: "v1",
					BusinessRefType: "sales_order", BusinessRefID: 1001, Status: biz.ProcessStatusCompleted,
					StartedAt: resolvedAt.Add(-time.Hour), CompletedAt: &resolvedAt,
					ResolutionKind: &kind, ResolutionReason: &reason, ResolvedAt: &resolvedAt,
				},
				nodes: []*biz.ProcessNodeInstance{
					{ID: 19, ProcessInstanceID: processID, NodeKey: "submit_sales_order", NodeType: biz.ProcessNodeTypeDomainCommand, Attempt: 1, Version: 2, Status: biz.ProcessNodeStatusCompleted},
					{ID: nodeID, ProcessInstanceID: processID, NodeKey: "order_approval", NodeType: biz.ProcessNodeTypeApproval, Attempt: 1, Version: 2, Status: biz.ProcessNodeStatusWithdrawn},
				},
			}
			j := &jsonrpcDispatcher{
				log:         log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
				adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.BossRoleKey}, biz.PermissionWorkflowTaskRead)},
				workflowUC:  biz.NewWorkflowUsecase(repo), processRuntimeUC: biz.NewProcessRuntimeUsecase(processRepo, repo),
				customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
			}
			params, _ := structpb.NewStruct(map[string]any{"task_id": float64(42)})
			_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "get_task_process_context", "1", params)
			if err != nil || res == nil || res.Code != errcode.OK.Code {
				t.Fatalf("withdrawn process context must remain readable: res=%#v err=%v", res, err)
			}
			contextMap := res.Data.AsMap()["process_context"].(map[string]any)
			instance := contextMap["process_instance"].(map[string]any)
			if instance["resolution_kind"] != kind || instance["resolution_reason"] != reason ||
				len(contextMap["current_nodes"].([]any)) != 0 || len(contextMap["completed_nodes"].([]any)) != 1 ||
				contextMap["linked_node"].(map[string]any)["status"] != biz.ProcessNodeStatusWithdrawn {
				t.Fatalf("unexpected withdrawn context: %#v", contextMap)
			}
			j.adminReader = stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionWorkflowTaskRead)}
			_, denied, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "get_task_process_context", "2", params)
			if err != nil || denied == nil || denied.Code != errcode.PermissionDenied.Code {
				t.Fatalf("withdrawal must not expand task visibility: res=%#v err=%v", denied, err)
			}
		})
	}
}

func TestWorkflowProcessTaskContextJSONRPCSerializationKeepsApprovalFormContract(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name             string
		nodeType         string
		formProfileKey   string
		expectFormalForm bool
		expectQuantity   bool
	}{
		{name: "ordinary human task", nodeType: biz.ProcessNodeTypeHumanTask},
		{name: "ordinary approval task", nodeType: biz.ProcessNodeTypeApproval},
		{name: "finance payment decision", nodeType: biz.ProcessNodeTypeApproval, formProfileKey: "finance_payment_approval", expectFormalForm: true},
		{name: "inventory adjustment decision", nodeType: biz.ProcessNodeTypeApproval, formProfileKey: "inventory_adjustment_approval", expectFormalForm: true},
		{name: "production exception decision", nodeType: biz.ProcessNodeTypeApproval, formProfileKey: "production_exception_approval", expectFormalForm: true, expectQuantity: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			var profileKey *string
			if tt.formProfileKey != "" {
				value := tt.formProfileKey
				profileKey = &value
			}
			node := &biz.ProcessNodeInstance{
				ID:                20,
				ProcessInstanceID: 10,
				NodeKey:           "current_task",
				NodeType:          tt.nodeType,
				Attempt:           1,
				Status:            biz.ProcessNodeStatusActive,
				FormProfileKey:    profileKey,
				Version:           1,
			}
			data := newDataStruct(map[string]any{
				"process_context": workflowProcessTaskContextToMap(&biz.ProcessTaskContext{
					Task: &biz.WorkflowTask{ID: 42},
					Instance: &biz.ProcessInstance{
						ID:              10,
						ProcessKey:      biz.ProcessKeySalesOrderAcceptance,
						ProcessVersion:  "v1",
						BusinessRefType: "sales_order",
						BusinessRefID:   1001,
						Status:          biz.ProcessStatusActive,
						StartedAt:       time.Unix(1_800_000_000, 0),
					},
					LinkedNode:   node,
					Nodes:        []*biz.ProcessNodeInstance{node},
					CurrentNodes: []*biz.ProcessNodeInstance{node},
				}),
			})
			if data == nil {
				t.Fatal("process context response must remain serializable")
			}
			encoded, err := protojson.Marshal(data)
			if err != nil {
				t.Fatalf("marshal process context response: %v", err)
			}
			var decoded map[string]any
			if err := json.Unmarshal(encoded, &decoded); err != nil {
				t.Fatalf("decode process context response: %v", err)
			}
			contextMap, ok := decoded["process_context"].(map[string]any)
			if !ok {
				t.Fatalf("process_context = %#v", decoded["process_context"])
			}
			approvalForm, exists := contextMap["approval_form"]
			if !exists {
				t.Fatal("approval_form must remain an explicit JSON field")
			}
			if !tt.expectFormalForm {
				if approvalForm != nil {
					t.Fatalf("approval_form = %#v, want null", approvalForm)
				}
				return
			}
			form, ok := approvalForm.(map[string]any)
			if !ok {
				t.Fatalf("approval_form = %#v, want object", approvalForm)
			}
			if form["profile_key"] != tt.formProfileKey || form["reason_required"] != true {
				t.Fatalf("approval_form = %#v", form)
			}
			quantity := form["approved_quantity"]
			if !tt.expectQuantity {
				if quantity != nil {
					t.Fatalf("approved_quantity = %#v, want null", quantity)
				}
				return
			}
			quantityContract, ok := quantity.(map[string]any)
			if !ok || quantityContract["required"] != false || quantityContract["precision"] != float64(20) || quantityContract["scale"] != float64(6) {
				t.Fatalf("approved_quantity = %#v", quantity)
			}
		})
	}
}

func TestJsonrpcDispatcher_WorkflowListTaskEventsSupportsNonApprovalTasksWithoutActorID(t *testing.T) {
	taskVersion := 3
	fromStatus := "ready"
	toStatus := "blocked"
	actorRole := biz.WarehouseRoleKey
	actorID := 99
	reason := "等待库位确认"
	repo := &stubWorkflowJSONRPCRepo{
		currentTask: &biz.WorkflowTask{
			ID:            42,
			TaskGroup:     "warehouse_inbound",
			SourceType:    "purchase_receipt",
			SourceID:      1001,
			TaskStatusKey: "blocked",
			OwnerRoleKey:  biz.WarehouseRoleKey,
			Version:       taskVersion,
		},
		events: []*biz.WorkflowTaskEvent{
			{
				ID:               7,
				TaskID:           42,
				TaskVersion:      &taskVersion,
				EventType:        "status_changed",
				FromStatusKey:    &fromStatus,
				ToStatusKey:      &toStatus,
				ActorRoleKey:     &actorRole,
				ActorID:          &actorID,
				ActorUsername:    "warehouse01",
				ActorDisplayName: "张仓管",
				Reason:           &reason,
				Payload:          map[string]any{},
				CreatedAt:        time.Unix(1_720_000_000, 0),
			},
		},
	}
	j := &jsonrpcDispatcher{
		log: log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin(
			[]string{biz.WarehouseRoleKey},
			biz.PermissionWorkflowTaskRead,
		)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params, _ := structpb.NewStruct(map[string]any{
		"task_id": float64(42),
		"limit":   float64(100),
	})
	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "list_task_events", "1", params)
	if err != nil || res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("expected non-approval task events OK, res=%#v err=%v", res, err)
	}
	items, ok := res.Data.AsMap()["items"].([]any)
	if !ok || len(items) != 1 {
		t.Fatalf("unexpected task events %#v", res.Data.AsMap())
	}
	if res.Data.AsMap()["truncated"] != false || repo.taskEventLimit != biz.WorkflowTaskEventPageMaxLimit+1 {
		t.Fatalf("task event page must use one-row lookahead without false truncation: data=%#v limit=%d", res.Data.AsMap(), repo.taskEventLimit)
	}
	event, ok := items[0].(map[string]any)
	if !ok || event["event_type"] != "status_changed" || event["actor_role_key"] != biz.WarehouseRoleKey {
		t.Fatalf("unexpected task event %#v", items[0])
	}
	if _, exposed := event["actor_id"]; exposed {
		t.Fatalf("task event read model must not expose actor_id: %#v", event)
	}
	if event["actor_username"] != "warehouse01" || event["actor_display_name"] != "张仓管" {
		t.Fatalf("task event must expose business-readable actor identity: %#v", event)
	}

	j.adminReader = stubAdminAccountReader{admin: workflowJSONRPCAdmin(
		[]string{biz.SalesRoleKey},
		biz.PermissionWorkflowTaskRead,
	)}
	_, denied, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "list_task_events", "2", params)
	if err != nil || denied == nil || denied.Code != errcode.PermissionDenied.Code {
		t.Fatalf("out-of-scope task events must stay hidden, res=%#v err=%v", denied, err)
	}
}

func TestJsonrpcDispatcher_WorkflowListTaskEventsSignalsTruncation(t *testing.T) {
	events := make([]*biz.WorkflowTaskEvent, 0, biz.WorkflowTaskEventPageMaxLimit+1)
	for id := biz.WorkflowTaskEventPageMaxLimit + 1; id >= 1; id-- {
		events = append(events, &biz.WorkflowTaskEvent{
			ID: id, TaskID: 42, EventType: "status_changed", Payload: map[string]any{},
			CreatedAt: time.Unix(int64(id), 0),
		})
	}
	repo := &stubWorkflowJSONRPCRepo{
		currentTask: &biz.WorkflowTask{
			ID: 42, TaskStatusKey: "ready", OwnerRoleKey: biz.SalesRoleKey, Version: 1,
		},
		events: events,
	}
	j := &jsonrpcDispatcher{
		log: log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader: stubAdminAccountReader{admin: workflowJSONRPCAdmin(
			[]string{biz.SalesRoleKey},
			biz.PermissionWorkflowTaskRead,
		)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	params, _ := structpb.NewStruct(map[string]any{
		"task_id": float64(42),
		"limit":   float64(biz.WorkflowTaskEventPageMaxLimit),
	})
	_, res, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "list_task_events", "truncated", params)
	if err != nil || res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("expected task event page OK, res=%#v err=%v", res, err)
	}
	data := res.Data.AsMap()
	items, ok := data["items"].([]any)
	if !ok || len(items) != biz.WorkflowTaskEventPageMaxLimit || data["truncated"] != true {
		t.Fatalf("bounded task event page must expose truncation, data=%#v", data)
	}
	if repo.taskEventLimit != biz.WorkflowTaskEventPageMaxLimit+1 {
		t.Fatalf("task event page must request one-row lookahead, got %d", repo.taskEventLimit)
	}
	cursor := items[len(items)-1].(map[string]any)["id"]
	olderParams, _ := structpb.NewStruct(map[string]any{"task_id": float64(42), "limit": float64(100), "before_event_id": cursor})
	_, older, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "list_task_events", "older", olderParams)
	if err != nil || older.Code != errcode.OK.Code {
		t.Fatalf("older events: %#v err=%v", older, err)
	}
	olderData := older.Data.AsMap()
	olderItems := olderData["items"].([]any)
	if len(olderItems) != 1 || olderData["truncated"] != false || olderItems[0].(map[string]any)["id"] != float64(1) {
		t.Fatalf("cursor must reach the oldest event: %#v", olderData)
	}
	for _, invalidCursor := range []any{float64(-1), 1.5, "2", true, nil, float64(9007199254740992)} {
		invalidParams, _ := structpb.NewStruct(map[string]any{"task_id": float64(42), "before_event_id": invalidCursor})
		_, invalid, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "list_task_events", "invalid-cursor", invalidParams)
		if err != nil || invalid == nil || invalid.Code != errcode.InvalidParam.Code {
			t.Fatalf("cursor %#v must be rejected: %#v err=%v", invalidCursor, invalid, err)
		}
	}
	j.adminReader = stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, biz.PermissionWorkflowTaskRead)}
	_, denied, err := j.handleWorkflow(workflowJSONRPCAdminContext(), "list_task_events", "older-denied", olderParams)
	if err != nil || denied.Code != errcode.PermissionDenied.Code {
		t.Fatalf("cursor must not bypass task visibility: %#v err=%v", denied, err)
	}
}

func TestJsonrpcDispatcher_WorkflowListTasksPassesTaskGroupFilter(t *testing.T) {
	repo := &stubWorkflowJSONRPCRepo{}
	j := &jsonrpcDispatcher{
		log:              log.NewHelper(log.With(log.NewStdLogger(io.Discard), "module", "service.jsonrpc.test")),
		adminReader:      stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, biz.PermissionWorkflowTaskRead)},
		workflowUC:       biz.NewWorkflowUsecase(repo),
		customerConfigUC: workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"),
	}
	dueFrom := time.Date(2026, time.July, 18, 0, 0, 0, 0, time.UTC)
	dueTo := dueFrom.Add(24*time.Hour - time.Second)
	params, err := structpb.NewStruct(map[string]any{
		"keyword":         " SHIP- ",
		"source_type":     "shipping-release",
		"task_group":      "shipment_release",
		"task_status_key": "ready",
		"owner_role_key":  biz.WarehouseRoleKey,
		"due_from":        float64(dueFrom.Unix()),
		"due_to":          float64(dueTo.Unix()),
		"limit":           float64(25),
		"offset":          float64(50),
	})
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
	if repo.listTaskFilter.SourceType != "shipping-release" {
		t.Fatalf("expected source_type filter, got %q", repo.listTaskFilter.SourceType)
	}
	if repo.listTaskFilter.TaskGroup != "shipment_release" {
		t.Fatalf("expected task_group filter, got %q", repo.listTaskFilter.TaskGroup)
	}
	if repo.listTaskFilter.Limit != 25 {
		t.Fatalf("expected limit 25, got %d", repo.listTaskFilter.Limit)
	}
	if repo.listTaskFilter.Offset != 50 || repo.listTaskFilter.Keyword != "SHIP-" {
		t.Fatalf("expected server page/keyword filters, got %#v", repo.listTaskFilter)
	}
	if repo.listTaskFilter.TaskStatusKey != "ready" || repo.listTaskFilter.OwnerRoleKey != biz.WarehouseRoleKey {
		t.Fatalf("expected status/owner filters, got %#v", repo.listTaskFilter)
	}
	if repo.listTaskFilter.DueFrom == nil || !repo.listTaskFilter.DueFrom.Equal(dueFrom) ||
		repo.listTaskFilter.DueTo == nil || !repo.listTaskFilter.DueTo.Equal(dueTo) {
		t.Fatalf("expected due range filters, got %#v", repo.listTaskFilter)
	}
	visibilityScope := repo.listTaskFilter.VisibilityScope
	if visibilityScope == nil || len(visibilityScope.StandaloneVisibleOwnerRoleKeys) != 1 || visibilityScope.StandaloneVisibleOwnerRoleKeys[0] != biz.WarehouseRoleKey {
		t.Fatalf("expected warehouse visibility scope, got %#v", visibilityScope)
	}
	if visibilityScope.VisibleAssigneeID == nil || *visibilityScope.VisibleAssigneeID != 7 {
		t.Fatalf("expected assignee visibility scope for admin 7, got %#v", visibilityScope.VisibleAssigneeID)
	}
}

func TestWorkflowTaskToMapIncludesInternalConcurrencyVersion(t *testing.T) {
	mapped := workflowTaskToMap(&biz.WorkflowTask{ID: 1, Version: 7})
	if mapped["version"] != 7 {
		t.Fatalf("workflow task response must include version 7, got %#v", mapped["version"])
	}
}

func TestWorkflowTaskToMapIncludesReadOnlyDisplayContext(t *testing.T) {
	lineCount := 2
	task := &biz.WorkflowTask{ID: 1, DisplayContext: &biz.WorkflowTaskDisplayContext{
		Available: true, SourceNo: "SO-TEST", SourceLineCount: &lineCount, Items: []biz.WorkflowTaskDisplayItem{{Kind: "product", Name: "长耳兔", Code: "PRODUCT-1", StyleNo: "RB-018", ProductID: 42, ImageAttachmentID: 8, HasProductImages: true}},
	}}
	encoded, err := structpb.NewStruct(workflowTaskToMap(task))
	if err != nil {
		t.Fatal(err)
	}
	context := encoded.AsMap()["display_context"].(map[string]any)
	item := context["items"].([]any)[0].(map[string]any)
	expectedItem := map[string]any{
		"kind": "product", "name": "长耳兔", "code": "PRODUCT-1", "style_no": "RB-018",
		"supplier_item_no": "", "order_no": "", "product_id": float64(42), "image_attachment_id": float64(8),
		"has_product_images": true,
	}
	if context["available"] != true || context["source_no"] != "SO-TEST" || context["source_line_count"] != float64(2) || len(item) != len(expectedItem) {
		t.Fatalf("display identity contract=%#v", context)
	}
	for key, expected := range expectedItem {
		if item[key] != expected {
			t.Fatalf("display identity %s=%#v, want %#v", key, item[key], expected)
		}
	}
	task.DisplayContext = nil
	if workflowTaskToMap(task)["display_context"] != nil {
		t.Fatal("absent projection must serialize as null")
	}
}
