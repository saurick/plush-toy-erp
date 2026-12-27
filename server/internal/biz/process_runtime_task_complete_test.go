package biz

import (
	"context"
	"errors"
	"testing"
)

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskCompletesNode(t *testing.T) {
	processID := 10
	nodeID := 20
	processRepo := &memProcessRuntimeRepo{
		node: &ProcessNodeInstance{
			ID:                nodeID,
			ProcessInstanceID: processID,
			NodeKey:           "prepare_engineering_data",
			NodeType:          ProcessNodeTypeHumanTask,
			Status:            ProcessNodeStatusActive,
			Version:           3,
		},
	}
	workflowRepo := &stubWorkflowRepo{
		currentTask: &WorkflowTask{
			ID:                    99,
			TaskStatusKey:         "done",
			ProcessInstanceID:     &processID,
			ProcessNodeInstanceID: &nodeID,
			Payload: map[string]any{
				"outcome": "CONFIRMED",
			},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	node, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if err != nil {
		t.Fatalf("expected linked workflow task completion, got %v", err)
	}
	if node.Status != ProcessNodeStatusCompleted || node.Outcome == nil || *node.Outcome != "CONFIRMED" {
		t.Fatalf("expected completed node with outcome, got %#v", node)
	}
	if processRepo.completedNode == nil || processRepo.completedNode.ExpectedVersion != 3 {
		t.Fatalf("expected optimistic version passed to repo, got %#v", processRepo.completedNode)
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskReconcilesConcurrentNodeCompletion(t *testing.T) {
	const (
		processID = 10
		nodeID    = 20
		nextID    = 21
	)
	ownerPoolKey := "order_review"
	requiredCapabilityKey := PermissionWorkflowTaskComplete
	baseRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID: processID, Status: ProcessStatusActive, ConfigRevision: "yoyoosun-rev-1",
			BusinessRefType: "sales_order", BusinessRefID: 1001,
		},
		nodes: []*ProcessNodeInstance{
			{
				ID: nodeID, ProcessInstanceID: processID, NodeKey: "order_approval",
				NodeType: ProcessNodeTypeApproval, Attempt: 1, Status: ProcessNodeStatusActive, Version: 3,
			},
			{
				ID: nextID, ProcessInstanceID: processID, NodeKey: "order_review",
				NodeType: ProcessNodeTypeHumanTask, Attempt: 1, Status: ProcessNodeStatusWaiting, Version: 1,
				OwnerPoolKey: &ownerPoolKey, RequiredCapabilityKey: &requiredCapabilityKey,
			},
		},
	}
	processRepo := &concurrentWorkflowNodeCompletionProcessRuntimeRepo{
		memProcessRuntimeRepo: baseRepo,
		targetNodeID:          nodeID,
		conflictOnce:          true,
	}
	workflowRepo := &retryWorkflowRepo{stubWorkflowRepo: stubWorkflowRepo{
		currentTask: &WorkflowTask{
			ID: 99, TaskStatusKey: "done", ProcessInstanceID: processTestIntPtr(processID),
			ProcessNodeInstanceID: processTestIntPtr(nodeID), Payload: map[string]any{"outcome": "approved"},
		},
	}}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision: "yoyoosun-rev-1", OwnerPoolKey: ownerPoolKey,
			RequiredCapabilities: []string{requiredCapabilityKey}, CandidateOwnerRoleKeys: []string{PMCRoleKey},
			Source: "customer_config_revision",
		},
	})

	completed, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if err != nil {
		t.Fatalf("matching concurrent node completion must reconcile: %v", err)
	}
	if processRepo.conflictOnce || completed == nil || completed.Status != ProcessNodeStatusCompleted ||
		completed.Version != 4 || completed.Outcome == nil || *completed.Outcome != "approved" {
		t.Fatalf("unexpected reconciled completion conflict=%v node=%#v", processRepo.conflictOnce, completed)
	}
	if baseRepo.nodes[0].RoutingCompletedAt == nil {
		t.Fatal("concurrently completed workflow node must retain durable routing evidence")
	}
	if baseRepo.nodes[1].Status != ProcessNodeStatusActive || baseRepo.nodes[1].Version != 2 {
		t.Fatalf("concurrent completion must activate the exact next node, got %#v", baseRepo.nodes[1])
	}
	if len(workflowRepo.createdByCode) != 1 || workflowRepo.createdByCode["PROC-10-NODE-21-A1"] == nil {
		t.Fatalf("concurrent completion must create one downstream task, got %#v", workflowRepo.createdByCode)
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskReconcilesConcurrentDownstreamActivation(t *testing.T) {
	const (
		processID = 10
		nodeID    = 20
		nextID    = 21
	)
	ownerPoolKey := "order_review"
	requiredCapabilityKey := PermissionWorkflowTaskComplete
	baseRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID: processID, Status: ProcessStatusActive, ConfigRevision: "yoyoosun-rev-1",
			BusinessRefType: "sales_order", BusinessRefID: 1001,
		},
		nodes: []*ProcessNodeInstance{
			{
				ID: nodeID, ProcessInstanceID: processID, NodeKey: "order_approval",
				NodeType: ProcessNodeTypeApproval, Attempt: 1, Status: ProcessNodeStatusActive, Version: 3,
			},
			{
				ID: nextID, ProcessInstanceID: processID, NodeKey: "order_review",
				NodeType: ProcessNodeTypeHumanTask, Attempt: 1, Status: ProcessNodeStatusWaiting, Version: 1,
				OwnerPoolKey: &ownerPoolKey, RequiredCapabilityKey: &requiredCapabilityKey,
			},
		},
	}
	processRepo := &concurrentActivationProcessRuntimeRepo{
		memProcessRuntimeRepo: baseRepo,
		conflictOnce:          true,
	}
	workflowRepo := &retryWorkflowRepo{stubWorkflowRepo: stubWorkflowRepo{
		currentTask: &WorkflowTask{
			ID: 99, TaskStatusKey: "done", ProcessInstanceID: processTestIntPtr(processID),
			ProcessNodeInstanceID: processTestIntPtr(nodeID), Payload: map[string]any{"outcome": "approved"},
		},
	}}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision: "yoyoosun-rev-1", OwnerPoolKey: ownerPoolKey,
			RequiredCapabilities: []string{requiredCapabilityKey}, CandidateOwnerRoleKeys: []string{PMCRoleKey},
			Source: "customer_config_revision",
		},
	})

	completed, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if err != nil {
		t.Fatalf("concurrent downstream activation must reconcile: %v", err)
	}
	if processRepo.conflictOnce || completed == nil || completed.Status != ProcessNodeStatusCompleted ||
		completed.Version != 4 || completed.Outcome == nil || *completed.Outcome != "approved" {
		t.Fatalf("unexpected reconciled downstream activation conflict=%v node=%#v", processRepo.conflictOnce, completed)
	}
	if baseRepo.nodes[0].RoutingCompletedAt == nil {
		t.Fatal("concurrently routed workflow node must retain durable routing evidence")
	}
	if baseRepo.nodes[1].Status != ProcessNodeStatusActive || baseRepo.nodes[1].Version != 2 {
		t.Fatalf("concurrent downstream activation must converge on one active target, got %#v", baseRepo.nodes[1])
	}
	if len(workflowRepo.createdByCode) != 1 || workflowRepo.createdByCode["PROC-10-NODE-21-A1"] == nil {
		t.Fatalf("concurrent downstream activation must create one task, got %#v", workflowRepo.createdByCode)
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskRejectsNonMatchingConcurrentCompletion(t *testing.T) {
	const (
		processID = 10
		nodeID    = 20
	)
	active := &ProcessNodeInstance{
		ID: nodeID, ProcessInstanceID: processID, NodeKey: "order_approval",
		NodeType: ProcessNodeTypeApproval, Status: ProcessNodeStatusActive, Version: 3,
	}
	tests := []struct {
		name   string
		mutate func(*ProcessNodeInstance)
	}{
		{name: "different process", mutate: func(node *ProcessNodeInstance) { node.ProcessInstanceID++ }},
		{name: "different node type", mutate: func(node *ProcessNodeInstance) { node.NodeType = ProcessNodeTypeDomainCommand }},
		{name: "version advanced twice", mutate: func(node *ProcessNodeInstance) { node.Version++ }},
		{name: "still active", mutate: func(node *ProcessNodeInstance) { node.Status = ProcessNodeStatusActive }},
		{name: "different outcome", mutate: func(node *ProcessNodeInstance) { node.Outcome = processTestStringPtr("rejected") }},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			current := *active
			current.Status = ProcessNodeStatusCompleted
			current.Version = active.Version + 1
			current.Outcome = processTestStringPtr("approved")
			test.mutate(&current)
			processRepo := &memProcessRuntimeRepo{node: &current}
			uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

			_, err := uc.reconcileConcurrentLinkedWorkflowTaskCompletion(
				context.Background(),
				active,
				"done",
				"approved",
				"",
				7,
				nil,
				ErrProcessNodeInstanceConflict,
			)
			if !errors.Is(err, ErrProcessNodeInstanceConflict) {
				t.Fatalf("mismatched concurrent completion must preserve the original conflict, got %v", err)
			}
			if processRepo.activatedNode != nil || processRepo.completedProcess != nil {
				t.Fatalf("mismatched completion must not route, repo=%#v", processRepo)
			}
		})
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskDoneRetryIsIdempotent(t *testing.T) {
	processID := 10
	nodeID := 20
	outcome := "CONFIRMED"
	processRepo := &memProcessRuntimeRepo{node: &ProcessNodeInstance{
		ID:                nodeID,
		ProcessInstanceID: processID,
		NodeType:          ProcessNodeTypeHumanTask,
		Status:            ProcessNodeStatusCompleted,
		Outcome:           &outcome,
		Version:           2,
	}}
	workflowRepo := &stubWorkflowRepo{currentTask: &WorkflowTask{
		ID:                    99,
		TaskStatusKey:         "done",
		ProcessInstanceID:     &processID,
		ProcessNodeInstanceID: &nodeID,
		Payload:               map[string]any{"outcome": outcome},
	}}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	node, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if err != nil {
		t.Fatalf("expected repeated done settlement to succeed, got %v", err)
	}
	if node != processRepo.node || processRepo.completedNode != nil {
		t.Fatalf("repeated done settlement must return existing node without rewriting, node=%#v write=%#v", node, processRepo.completedNode)
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskDoneRetryReconcilesMissingNextTask(t *testing.T) {
	processID := 10
	nodeID := 20
	nextNodeID := 21
	downstreamErr := errors.New("workflow task storage temporarily unavailable")
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              processID,
			Status:          ProcessStatusActive,
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
			ConfigRevision:  "yoyoosun-rev-1",
		},
		nodes: []*ProcessNodeInstance{
			{
				ID:                nodeID,
				ProcessInstanceID: processID,
				NodeKey:           "prepare_engineering_data",
				NodeType:          ProcessNodeTypeHumanTask,
				Attempt:           1,
				Status:            ProcessNodeStatusActive,
				Version:           3,
			},
			{
				ID:                    nextNodeID,
				ProcessInstanceID:     processID,
				NodeKey:               "engineering_release_approval",
				NodeType:              ProcessNodeTypeApproval,
				Attempt:               1,
				Status:                ProcessNodeStatusWaiting,
				OwnerPoolKey:          ptrString("boss_approval"),
				RequiredCapabilityKey: ptrString(PermissionWorkflowTaskApprove),
				Version:               1,
			},
		},
	}
	workflowRepo := &retryWorkflowRepo{
		stubWorkflowRepo: stubWorkflowRepo{currentTask: &WorkflowTask{
			ID:                    99,
			TaskStatusKey:         "done",
			ProcessInstanceID:     &processID,
			ProcessNodeInstanceID: &nodeID,
			Payload:               map[string]any{"outcome": "CONFIRMED"},
		}},
		remainingFailures: 1,
		failureErr:        downstreamErr,
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision:         "yoyoosun-rev-1",
			CandidateOwnerRoleKeys: []string{BossRoleKey},
			Source:                 "active_customer_config",
		},
	})

	_, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{WorkflowTaskID: 99}, 7)
	if !errors.Is(err, downstreamErr) {
		t.Fatalf("expected first completion to fail after node activation, got %v", err)
	}
	if processRepo.nodes[0].Status != ProcessNodeStatusCompleted || processRepo.nodes[1].Status != ProcessNodeStatusActive {
		t.Fatalf("expected completed source and active target after partial failure, got %#v / %#v", processRepo.nodes[0], processRepo.nodes[1])
	}
	if len(workflowRepo.createdByCode) != 0 {
		t.Fatalf("failed target task write must not be treated as persisted, got %#v", workflowRepo.createdByCode)
	}

	if _, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{WorkflowTaskID: 99}, 7); err != nil {
		t.Fatalf("expected retry to reconcile active target task, got %v", err)
	}
	if len(processRepo.completedNodes) != 1 {
		t.Fatalf("retry must not complete source node twice, got %d writes", len(processRepo.completedNodes))
	}
	if processRepo.nodes[1].Version != 2 {
		t.Fatalf("retry must not activate target node twice, got %#v", processRepo.nodes[1])
	}
	if len(workflowRepo.createdByCode) != 1 {
		t.Fatalf("retry must persist exactly one target task, got %#v", workflowRepo.createdByCode)
	}

	if _, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{WorkflowTaskID: 99}, 7); err != nil {
		t.Fatalf("expected repeated reconciliation to reuse target task, got %v", err)
	}
	if len(workflowRepo.createdByCode) != 1 {
		t.Fatalf("repeated reconciliation must not duplicate target task, got %#v", workflowRepo.createdByCode)
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskRejectsUnfinishedTask(t *testing.T) {
	processID := 10
	nodeID := 20
	processRepo := &memProcessRuntimeRepo{
		node: &ProcessNodeInstance{
			ID:                nodeID,
			ProcessInstanceID: processID,
			NodeType:          ProcessNodeTypeApproval,
			Status:            ProcessNodeStatusActive,
			Version:           1,
		},
	}
	workflowRepo := &stubWorkflowRepo{
		currentTask: &WorkflowTask{
			ID:                    99,
			TaskStatusKey:         "ready",
			ProcessInstanceID:     &processID,
			ProcessNodeInstanceID: &nodeID,
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	_, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if !errors.Is(err, ErrBadParam) {
		t.Fatalf("expected bad param for unfinished task, got %v", err)
	}
	if processRepo.completedNode != nil {
		t.Fatalf("unfinished task must not complete process node")
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskRejectsSettledNodeWithDifferentOutcome(t *testing.T) {
	processID := 10
	nodeID := 20
	storedOutcome := "APPROVED"
	processRepo := &memProcessRuntimeRepo{
		node: &ProcessNodeInstance{
			ID:                nodeID,
			ProcessInstanceID: processID,
			NodeType:          ProcessNodeTypeHumanTask,
			Status:            ProcessNodeStatusCompleted,
			Outcome:           &storedOutcome,
			Version:           2,
		},
	}
	workflowRepo := &stubWorkflowRepo{
		currentTask: &WorkflowTask{
			ID:                    99,
			TaskStatusKey:         "done",
			ProcessInstanceID:     &processID,
			ProcessNodeInstanceID: &nodeID,
			Payload:               map[string]any{"outcome": "CONFIRMED"},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	_, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if !errors.Is(err, ErrProcessNodeInstanceSettled) {
		t.Fatalf("expected settled node error, got %v", err)
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskRejectsBlockedNode(t *testing.T) {
	processID := 10
	nodeID := 20
	processRepo := &memProcessRuntimeRepo{
		node: &ProcessNodeInstance{
			ID:                nodeID,
			ProcessInstanceID: processID,
			NodeType:          ProcessNodeTypeHumanTask,
			Status:            ProcessNodeStatusBlocked,
			Version:           2,
		},
	}
	workflowRepo := &stubWorkflowRepo{
		currentTask: &WorkflowTask{
			ID:                    99,
			TaskStatusKey:         "done",
			ProcessInstanceID:     &processID,
			ProcessNodeInstanceID: &nodeID,
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	_, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if !errors.Is(err, ErrProcessNodeInstanceNotActive) {
		t.Fatalf("expected blocked node to reject completion as inactive, got %v", err)
	}
	if processRepo.completedNode != nil {
		t.Fatalf("blocked node must not be completed by linked workflow task")
	}
}
