package biz

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestProcessRuntimeUsecaseGetProcessTaskContextUsesRuntimeTruth(t *testing.T) {
	processID := 41
	nodeID := 42
	sourceNo := "SO-TRIAL-001"
	task := &WorkflowTask{
		ID:                    7,
		SourceType:            "sales_order",
		SourceID:              1001,
		SourceNo:              &sourceNo,
		ProcessInstanceID:     &processID,
		ProcessNodeInstanceID: &nodeID,
		TaskStatusKey:         "ready",
		OwnerRoleKey:          BossRoleKey,
	}
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: processID, BusinessRefType: "sales_order", BusinessRefID: 1001, BusinessRefNo: &sourceNo, Status: ProcessStatusActive},
		nodes: []*ProcessNodeInstance{
			{ID: 40, ProcessInstanceID: processID, NodeKey: "submit_sales_order", NodeType: ProcessNodeTypeDomainCommand, Attempt: 1, Status: ProcessNodeStatusCompleted},
			{ID: nodeID, ProcessInstanceID: processID, NodeKey: "order_approval", NodeType: ProcessNodeTypeApproval, Attempt: 1, Status: ProcessNodeStatusActive},
			{ID: 43, ProcessInstanceID: processID, NodeKey: "end", NodeType: ProcessNodeTypeEnd, Attempt: 1, Status: ProcessNodeStatusWaiting},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, nil)

	processContext, err := uc.GetProcessTaskContext(context.Background(), task)
	if err != nil {
		t.Fatalf("GetProcessTaskContext err = %v", err)
	}
	if processContext.Task != task || processContext.Instance.ID != processID || len(processContext.CurrentNodes) != 1 || processContext.CurrentNodes[0].ID != nodeID || len(processContext.CompletedNodes) != 1 {
		t.Fatalf("unexpected process task context: %#v", processContext)
	}
	if len(processContext.CurrentResponsibilities) != 1 ||
		processContext.CurrentResponsibilities[0].NodeInstanceID != nodeID ||
		processContext.CurrentResponsibilities[0].OwnerRoleKey != BossRoleKey {
		t.Fatalf("unexpected current responsibilities: %#v", processContext.CurrentResponsibilities)
	}
}

func TestProcessRuntimeUsecaseGetProcessTaskContextReadsNextRoleFromActualWorkflowTask(t *testing.T) {
	processID := 51
	linkedNodeID := 52
	nextNodeID := 53
	sourceNo := "SO-TRIAL-002"
	task := &WorkflowTask{
		ID:                    8,
		SourceType:            "sales_order",
		SourceID:              1002,
		SourceNo:              &sourceNo,
		ProcessInstanceID:     &processID,
		ProcessNodeInstanceID: &linkedNodeID,
		TaskStatusKey:         "done",
		OwnerRoleKey:          BossRoleKey,
	}
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: processID, BusinessRefType: "sales_order", BusinessRefID: 1002, BusinessRefNo: &sourceNo, Status: ProcessStatusActive},
		nodes: []*ProcessNodeInstance{
			{ID: linkedNodeID, ProcessInstanceID: processID, NodeKey: "order_approval", NodeType: ProcessNodeTypeApproval, Attempt: 1, Status: ProcessNodeStatusCompleted},
			{ID: nextNodeID, ProcessInstanceID: processID, NodeKey: "engineering_data", NodeType: ProcessNodeTypeHumanTask, Attempt: 1, Status: ProcessNodeStatusActive},
		},
	}
	nextTaskCode := defaultProcessLinkedWorkflowTaskCode(processID, nextNodeID, 1)
	workflowRepo := &retryWorkflowRepo{createdByCode: map[string]*WorkflowTask{nextTaskCode: {
		ID:                    9,
		TaskCode:              nextTaskCode,
		SourceType:            "sales_order",
		SourceID:              1002,
		TaskStatusKey:         "ready",
		OwnerRoleKey:          EngineeringRoleKey,
		ProcessInstanceID:     &processID,
		ProcessNodeInstanceID: &nextNodeID,
	}}}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	processContext, err := uc.GetProcessTaskContext(context.Background(), task)
	if err != nil {
		t.Fatalf("GetProcessTaskContext err = %v", err)
	}
	if len(processContext.CurrentResponsibilities) != 1 ||
		processContext.CurrentResponsibilities[0].NodeInstanceID != nextNodeID ||
		processContext.CurrentResponsibilities[0].OwnerRoleKey != EngineeringRoleKey {
		t.Fatalf("unexpected next responsibility: %#v", processContext.CurrentResponsibilities)
	}
	if processContext.CurrentResponsibilities[0].OwnerRoleKey == BossRoleKey {
		t.Fatal("next responsibility must not be copied from the completed task")
	}
}

func TestProcessRuntimeUsecaseGetProcessTaskContextDoesNotGuessMissingNextRole(t *testing.T) {
	processID := 61
	linkedNodeID := 62
	nextNodeID := 63
	ownerPoolKey := "engineering_data"
	requiredCapabilityKey := "engineering.data.prepare"
	task := &WorkflowTask{
		ID:                    10,
		SourceType:            "sales_order",
		SourceID:              1003,
		ProcessInstanceID:     &processID,
		ProcessNodeInstanceID: &linkedNodeID,
		TaskStatusKey:         "done",
		OwnerRoleKey:          BossRoleKey,
	}
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: processID, BusinessRefType: "sales_order", BusinessRefID: 1003, Status: ProcessStatusActive},
		nodes: []*ProcessNodeInstance{
			{ID: linkedNodeID, ProcessInstanceID: processID, NodeKey: "order_approval", NodeType: ProcessNodeTypeApproval, Attempt: 1, Status: ProcessNodeStatusCompleted},
			{ID: nextNodeID, ProcessInstanceID: processID, NodeKey: "engineering_data", NodeType: ProcessNodeTypeHumanTask, Attempt: 1, Status: ProcessNodeStatusActive, OwnerPoolKey: &ownerPoolKey, RequiredCapabilityKey: &requiredCapabilityKey},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	processContext, err := uc.GetProcessTaskContext(context.Background(), task)
	if err != nil {
		t.Fatalf("GetProcessTaskContext err = %v", err)
	}
	if len(processContext.CurrentResponsibilities) != 0 {
		t.Fatalf("missing linked task must not fall back to owner pool: %#v", processContext.CurrentResponsibilities)
	}
}

func TestProcessRuntimeUsecaseGetProcessTaskContextRejectsMismatchedSource(t *testing.T) {
	processID := 41
	nodeID := 42
	task := &WorkflowTask{
		ID: 7, SourceType: "sales_order", SourceID: 1002,
		ProcessInstanceID: &processID, ProcessNodeInstanceID: &nodeID,
	}
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: processID, BusinessRefType: "sales_order", BusinessRefID: 1001, Status: ProcessStatusActive},
		nodes:   []*ProcessNodeInstance{{ID: nodeID, ProcessInstanceID: processID, Status: ProcessNodeStatusActive}},
	}
	uc := NewProcessRuntimeUsecase(processRepo, nil)
	if _, err := uc.GetProcessTaskContext(context.Background(), task); !errors.Is(err, ErrBadParam) {
		t.Fatalf("expected mismatched source to fail closed, got %v", err)
	}
}

func TestProcessRuntimeUsecaseGetProcessTaskContextKeepsWithdrawnNodes(t *testing.T) {
	for _, resolutionKind := range []string{ProcessResolutionCancelled, ProcessResolutionCompensated} {
		t.Run(resolutionKind, func(t *testing.T) {
			processID, nodeID := 41, 42
			reason := "终止来源流程并撤回后续任务"
			resolvedAt := time.Unix(1_800_000_100, 0)
			task := &WorkflowTask{
				ID: 7, SourceType: "sales_order", SourceID: 1001,
				ProcessInstanceID: &processID, ProcessNodeInstanceID: &nodeID,
				TaskStatusKey: "withdrawn", OwnerRoleKey: BossRoleKey,
			}
			processRepo := &memProcessRuntimeRepo{
				process: &ProcessInstance{
					ID: processID, BusinessRefType: "sales_order", BusinessRefID: 1001,
					Status: ProcessStatusCompleted, CompletedAt: &resolvedAt,
					ResolutionKind: &resolutionKind, ResolutionReason: &reason, ResolvedAt: &resolvedAt,
				},
				nodes: []*ProcessNodeInstance{
					{ID: 40, ProcessInstanceID: processID, NodeKey: "submit_sales_order", Status: ProcessNodeStatusCompleted},
					{ID: nodeID, ProcessInstanceID: processID, NodeKey: "order_approval", NodeType: ProcessNodeTypeApproval, Status: ProcessNodeStatusWithdrawn},
					{ID: 43, ProcessInstanceID: processID, NodeKey: "end", Status: ProcessNodeStatusWithdrawn},
				},
			}
			uc := NewProcessRuntimeUsecase(processRepo, nil)
			processContext, err := uc.GetProcessTaskContext(context.Background(), task)
			if err != nil {
				t.Fatalf("GetProcessTaskContext after %s: %v", resolutionKind, err)
			}
			if len(processContext.Nodes) != 3 || processContext.LinkedNode.Status != ProcessNodeStatusWithdrawn {
				t.Fatalf("withdrawn nodes must remain readable: %#v", processContext)
			}
			if len(processContext.CurrentNodes) != 0 || len(processContext.CurrentResponsibilities) != 0 ||
				len(processContext.CompletedNodes) != 1 || processContext.CompletedNodes[0].ID != 40 {
				t.Fatalf("withdrawn nodes must not become current or completed work: %#v", processContext)
			}
			if processContext.Instance.ResolutionKind == nil || *processContext.Instance.ResolutionKind != resolutionKind ||
				processContext.Instance.ResolutionReason == nil || *processContext.Instance.ResolutionReason != reason {
				t.Fatalf("persisted resolution must remain authoritative: %#v", processContext.Instance)
			}
		})
	}
}

func TestProcessRuntimeUsecaseGetProcessTaskContextRejectsInvalidNodeStatus(t *testing.T) {
	processID, nodeID := 41, 42
	uc := NewProcessRuntimeUsecase(&memProcessRuntimeRepo{
		process: &ProcessInstance{ID: processID, BusinessRefType: "sales_order", BusinessRefID: 1001},
		nodes: []*ProcessNodeInstance{
			{ID: nodeID, ProcessInstanceID: processID, Status: "unknown"},
		},
	}, nil)
	if _, err := uc.GetProcessTaskContext(context.Background(), &WorkflowTask{
		ID: 7, SourceType: "sales_order", SourceID: 1001,
		ProcessInstanceID: &processID, ProcessNodeInstanceID: &nodeID,
	}); !errors.Is(err, ErrBadParam) {
		t.Fatalf("invalid node status must still fail closed: %v", err)
	}
}

func TestProcessRuntimeUsecaseReconcilePendingLinkedWorkflowTasksUsesOriginalActorAndContinues(t *testing.T) {
	processID := 10
	nodeID := 20
	endNodeID := 21
	actorID := 17
	task := &WorkflowTask{
		ID:                    99,
		TaskStatusKey:         "done",
		ProcessInstanceID:     &processID,
		ProcessNodeInstanceID: &nodeID,
		UpdatedBy:             &actorID,
		Payload:               map[string]any{"outcome": "APPROVED"},
	}
	processRepo := approvalToEndRepo(processID, nodeID, endNodeID)
	workflowRepo := &processSettlementWorkflowRepo{
		stubWorkflowRepo: stubWorkflowRepo{currentTask: task},
		candidates:       []*WorkflowTask{nil, task},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	result, err := uc.ReconcilePendingLinkedWorkflowTasks(context.Background(), 50, 10)
	if err != nil {
		t.Fatalf("reconcile pending linked workflow tasks: %v", err)
	}
	if result.Scanned != 2 || result.Reconciled != 1 || result.LastScannedWorkflowTaskID != task.ID ||
		len(result.Failures) != 1 || !errors.Is(result.Failures[0].Err, ErrBadParam) {
		t.Fatalf("unexpected reconciliation result %#v", result)
	}
	if workflowRepo.afterID != 50 || workflowRepo.limit != 10 {
		t.Fatalf("candidate query after=%d limit=%d, want after=50 limit=10", workflowRepo.afterID, workflowRepo.limit)
	}
	if processRepo.completeNodeActor != actorID || processRepo.completeProcessActor != actorID {
		t.Fatalf("settlement actor node=%d process=%d, want original updater %d", processRepo.completeNodeActor, processRepo.completeProcessActor, actorID)
	}
	if processRepo.process == nil || processRepo.process.Status != ProcessStatusCompleted {
		t.Fatalf("expected reconciled process completion, got %#v", processRepo.process)
	}
}

func TestProcessRuntimeRecoveryContextRequiresAllowlistedBusinessReference(t *testing.T) {
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              10,
			ProcessKey:      ProcessKeyFinancePaymentApproval,
			Status:          ProcessStatusActive,
			BusinessRefType: "shipment",
			BusinessRefID:   1001,
		},
		nodes: []*ProcessNodeInstance{
			{ID: 20, ProcessInstanceID: 10, NodeType: ProcessNodeTypeDomainCommand, Attempt: 1},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, nil)
	_, _, err := uc.GetProcessDomainCommandRecoveryContext(context.Background(), 10)
	if !errors.Is(err, ErrProcessDomainCommandRecoveryRequired) {
		t.Fatalf("expected mismatched business reference to fail closed, got %v", err)
	}
}

func TestApplyProcessLinkedBusinessRefRejectsMetadataDrift(t *testing.T) {
	refNo := "FIN-001"
	base := &ProcessInstanceLinkedBusinessRefRecord{
		ProcessInstanceID: 10,
		RefType:           "finance_fact",
		RefID:             3001,
		RefNo:             &refNo,
		SourceNodeKey:     "receivable_lead",
		SourceCommandKey:  ProcessDomainCommandFinanceReceivableLead,
	}
	snapshot, err := ApplyProcessLinkedBusinessRefToSnapshot(nil, base)
	if err != nil {
		t.Fatalf("record base linked ref: %v", err)
	}
	if _, err := ApplyProcessLinkedBusinessRefToSnapshot(snapshot, base); err != nil {
		t.Fatalf("exact linked ref replay must remain idempotent: %v", err)
	}
	changed := *base
	changedRefNo := "FIN-CHANGED"
	changed.RefNo = &changedRefNo
	if _, err := ApplyProcessLinkedBusinessRefToSnapshot(snapshot, &changed); !errors.Is(err, ErrIdempotencyConflict) {
		t.Fatalf("same linked ref identity with changed metadata must conflict, got %v", err)
	}
	changed = *base
	changed.SourceNodeKey = "another_node"
	if _, err := ApplyProcessLinkedBusinessRefToSnapshot(snapshot, &changed); !errors.Is(err, ErrIdempotencyConflict) {
		t.Fatalf("same linked ref identity with changed source must conflict, got %v", err)
	}
	for _, malformed := range []any{
		nil,
		"not an array",
		[]any{"not a reference"},
		[]any{map[string]any{"ref_type": "finance_fact", "ref_id": 3.5}},
		[]any{map[string]any{"ref_type": "", "ref_id": 3}},
		[]any{map[string]any{"ref_type": "finance_fact", "ref_id": 3}},
		[]any{map[string]any{"ref_type": "finance_fact", "ref_id": 3, "ref_no": 9, "source_node_key": "node", "source_command_key": "command"}},
	} {
		snapshot := map[string]any{"linked_business_refs": malformed}
		out, err := ApplyProcessLinkedBusinessRefToSnapshot(snapshot, base)
		if out != nil || !errors.Is(err, ErrProcessDomainCommandRecoveryRequired) {
			t.Fatalf("malformed prior link must not be replaced: type=%T out=%v err=%v", malformed, out, err)
		}
	}
}

func activeSalesOrderProcess(processID int) *ProcessInstance {
	return &ProcessInstance{
		ID:              processID,
		Status:          ProcessStatusActive,
		BusinessRefType: "sales_order",
		BusinessRefID:   1001,
		ConfigRevision:  "yoyoosun-rev-1",
	}
}

func approvalToEndRepo(processID, nodeID, endNodeID int) *memProcessRuntimeRepo {
	return &memProcessRuntimeRepo{
		process: activeSalesOrderProcess(processID),
		nodes: []*ProcessNodeInstance{
			{
				ID:                nodeID,
				ProcessInstanceID: processID,
				NodeKey:           "engineering_release_approval",
				NodeType:          ProcessNodeTypeApproval,
				Status:            ProcessNodeStatusActive,
				Version:           3,
			},
			{
				ID:                endNodeID,
				ProcessInstanceID: processID,
				NodeKey:           "engineering_release_end",
				NodeType:          ProcessNodeTypeEnd,
				Status:            ProcessNodeStatusWaiting,
				Version:           1,
			},
		},
	}
}

func completedWorkflowTaskRepo(processID, nodeID *int) *stubWorkflowRepo {
	return &stubWorkflowRepo{
		currentTask: &WorkflowTask{
			ID:                    99,
			TaskStatusKey:         "done",
			ProcessInstanceID:     processID,
			ProcessNodeInstanceID: nodeID,
		},
	}
}
