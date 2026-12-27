package biz

import (
	"context"
	"errors"
	"testing"
)

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskJoinAllWaitsForSources(t *testing.T) {
	processID := 10
	nodeID := 20
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              processID,
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
			ConfigRevision:  "yoyoosun-rev-1",
		},
		nodes: []*ProcessNodeInstance{
			{
				ID:                nodeID,
				ProcessInstanceID: processID,
				NodeKey:           "warehouse_check",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusActive,
				Version:           3,
				PolicySnapshot: map[string]any{
					"join_node_key":         "release_review",
					"join_policy":           "all",
					"join_source_node_keys": []string{"warehouse_check", "quality_check"},
				},
			},
			{
				ID:                21,
				ProcessInstanceID: processID,
				NodeKey:           "quality_check",
				NodeType:          ProcessNodeTypeApproval,
				Status:            ProcessNodeStatusActive,
				Version:           1,
			},
			{
				ID:                22,
				ProcessInstanceID: processID,
				NodeKey:           "release_review",
				NodeType:          ProcessNodeTypeEnd,
				Status:            ProcessNodeStatusWaiting,
				Version:           1,
			},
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
	if err != nil {
		t.Fatalf("expected first join-all source completion, got %v", err)
	}
	if processRepo.nodes[2].Status != ProcessNodeStatusWaiting {
		t.Fatalf("join-all target must wait for all sources, got %#v", processRepo.nodes[2])
	}
	if processRepo.completedProcess != nil {
		t.Fatalf("join-all target must not complete process before all sources finish")
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskJoinAllActivatesTarget(t *testing.T) {
	processID := 10
	nodeID := 20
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
				NodeKey:           "warehouse_check",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusActive,
				Version:           3,
				PolicySnapshot: map[string]any{
					"join_node_key":         "release_review",
					"join_policy":           "all",
					"join_source_node_keys": []string{"warehouse_check", "quality_check"},
				},
			},
			{
				ID:                21,
				ProcessInstanceID: processID,
				NodeKey:           "quality_check",
				NodeType:          ProcessNodeTypeApproval,
				Status:            ProcessNodeStatusCompleted,
				Version:           2,
			},
			{
				ID:                22,
				ProcessInstanceID: processID,
				NodeKey:           "release_review",
				NodeType:          ProcessNodeTypeEnd,
				Status:            ProcessNodeStatusWaiting,
				Version:           1,
			},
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
	if err != nil {
		t.Fatalf("expected join-all target activation, got %v", err)
	}
	if processRepo.activatedNode == nil || processRepo.activatedNode.ID != 22 {
		t.Fatalf("expected join target activation, got %#v", processRepo.activatedNode)
	}
	if processRepo.completedProcess == nil || processRepo.completedProcess.ID != processID {
		t.Fatalf("expected end join target to complete process, got %#v", processRepo.completedProcess)
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskJoinAnyIsIdempotentAfterTargetActive(t *testing.T) {
	processID := 10
	firstNodeID := 20
	secondNodeID := 21
	targetNodeID := 22
	joinPolicy := map[string]any{
		"join_node_key":         "risk_review",
		"join_policy":           "any",
		"join_source_node_keys": []string{"quality_blocked", "warehouse_blocked"},
	}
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
				ID:                firstNodeID,
				ProcessInstanceID: processID,
				NodeKey:           "quality_blocked",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusActive,
				Version:           3,
				PolicySnapshot:    joinPolicy,
			},
			{
				ID:                secondNodeID,
				ProcessInstanceID: processID,
				NodeKey:           "warehouse_blocked",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusActive,
				Version:           5,
				PolicySnapshot:    joinPolicy,
			},
			{
				ID:                    targetNodeID,
				ProcessInstanceID:     processID,
				NodeKey:               "risk_review",
				NodeType:              ProcessNodeTypeApproval,
				Status:                ProcessNodeStatusWaiting,
				OwnerPoolKey:          ptrString("boss_approval"),
				RequiredCapabilityKey: ptrString(PermissionWorkflowTaskApprove),
				Version:               1,
			},
		},
	}
	firstWorkflowTaskID := 99
	workflowRepo := &recordingWorkflowRepo{
		stubWorkflowRepo: stubWorkflowRepo{
			currentTask: &WorkflowTask{
				ID:                    firstWorkflowTaskID,
				TaskStatusKey:         "done",
				ProcessInstanceID:     &processID,
				ProcessNodeInstanceID: &firstNodeID,
			},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision:         "yoyoosun-rev-1",
			CandidateOwnerRoleKeys: []string{BossRoleKey},
			Source:                 "active_customer_config",
		},
	})

	_, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: firstWorkflowTaskID,
	}, 7)
	if err != nil {
		t.Fatalf("expected first join-any completion, got %v", err)
	}
	if processRepo.nodes[2].Status != ProcessNodeStatusActive {
		t.Fatalf("expected join-any target active after first source, got %#v", processRepo.nodes[2])
	}
	if len(workflowRepo.createTaskInputs) != 1 {
		t.Fatalf("expected one linked task for join target, got %d", len(workflowRepo.createTaskInputs))
	}
	secondWorkflowTaskID := 100
	workflowRepo.currentTask = &WorkflowTask{
		ID:                    secondWorkflowTaskID,
		TaskStatusKey:         "done",
		ProcessInstanceID:     &processID,
		ProcessNodeInstanceID: &secondNodeID,
	}

	_, err = uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: secondWorkflowTaskID,
	}, 7)
	if err != nil {
		t.Fatalf("expected second join-any source to no-op after target active, got %v", err)
	}
	if len(workflowRepo.createTaskInputs) != 1 {
		t.Fatalf("join-any target already active must not create duplicate task, got %d", len(workflowRepo.createTaskInputs))
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskReturnToCreatesNextAttempt(t *testing.T) {
	ownerPoolKey := "engineering_data"
	requiredCapabilityKey := "workflow.task.complete"
	returnOutcomes := []string{"return"}
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              1,
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
			ConfigRevision:  "yoyoosun-rev-1",
			Status:          ProcessStatusActive,
		},
		nodes: []*ProcessNodeInstance{
			{
				ID:                    10,
				ProcessInstanceID:     1,
				NodeKey:               "prepare_engineering_data",
				NodeType:              ProcessNodeTypeHumanTask,
				Attempt:               1,
				Status:                ProcessNodeStatusCompleted,
				OwnerPoolKey:          &ownerPoolKey,
				RequiredCapabilityKey: &requiredCapabilityKey,
				PolicySnapshot:        map[string]any{},
				Version:               2,
			},
			{
				ID:                11,
				ProcessInstanceID: 1,
				NodeKey:           "engineering_release_approval",
				NodeType:          ProcessNodeTypeApproval,
				Attempt:           1,
				Status:            ProcessNodeStatusActive,
				PolicySnapshot: map[string]any{
					"return_to_node_key":  "prepare_engineering_data",
					"return_outcomes":     returnOutcomes,
					"return_max_attempts": 2,
				},
				Version: 1,
			},
		},
	}
	workflowRepo := &recordingWorkflowRepo{
		stubWorkflowRepo: stubWorkflowRepo{
			currentTask: &WorkflowTask{
				ID:                    501,
				TaskCode:              "TASK-501",
				TaskStatusKey:         "done",
				ProcessInstanceID:     processTestIntPtr(1),
				ProcessNodeInstanceID: processTestIntPtr(11),
				Payload:               map[string]any{"outcome": "return"},
			},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{})

	completedNode, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 501,
	}, 7)
	if err != nil {
		t.Fatalf("complete linked task with returnTo failed: %v", err)
	}
	if completedNode.ID != 11 || completedNode.Outcome == nil || *completedNode.Outcome != "return" {
		t.Fatalf("unexpected completed approval node %#v", completedNode)
	}
	if processRepo.createdAttempt == nil {
		t.Fatalf("expected returnTo to create a new node attempt")
	}
	if processRepo.createdAttempt.NodeKey != "prepare_engineering_data" || processRepo.createdAttempt.Attempt != 2 {
		t.Fatalf("unexpected return attempt %#v", processRepo.createdAttempt)
	}
	var returnedNode *ProcessNodeInstance
	for _, node := range processRepo.nodes {
		if node != nil && node.NodeKey == "prepare_engineering_data" && node.Attempt == 2 {
			returnedNode = node
			break
		}
	}
	if returnedNode == nil || returnedNode.Status != ProcessNodeStatusActive {
		t.Fatalf("expected returned node attempt to be active, got %#v", returnedNode)
	}
	if len(workflowRepo.createTaskInputs) != 1 {
		t.Fatalf("expected linked task for returned attempt, got %d", len(workflowRepo.createTaskInputs))
	}
	if workflowRepo.createTaskInputs[0].ProcessNodeInstanceID == nil ||
		*workflowRepo.createTaskInputs[0].ProcessNodeInstanceID != returnedNode.ID {
		t.Fatalf("expected linked task to point at returned attempt, got %#v", workflowRepo.createTaskInputs[0])
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskReturnRetryReusesCreatedAttempt(t *testing.T) {
	ownerPoolKey := "engineering_data"
	requiredCapabilityKey := PermissionWorkflowTaskComplete
	downstreamErr := errors.New("workflow task storage temporarily unavailable")
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              1,
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
			ConfigRevision:  "yoyoosun-rev-1",
			Status:          ProcessStatusActive,
		},
		nodes: []*ProcessNodeInstance{
			{
				ID:                    10,
				ProcessInstanceID:     1,
				NodeKey:               "prepare_engineering_data",
				NodeType:              ProcessNodeTypeHumanTask,
				Attempt:               1,
				Status:                ProcessNodeStatusCompleted,
				OwnerPoolKey:          &ownerPoolKey,
				RequiredCapabilityKey: &requiredCapabilityKey,
				PolicySnapshot:        map[string]any{},
				Version:               2,
			},
			{
				ID:                11,
				ProcessInstanceID: 1,
				NodeKey:           "engineering_release_approval",
				NodeType:          ProcessNodeTypeApproval,
				Attempt:           1,
				Status:            ProcessNodeStatusActive,
				PolicySnapshot: map[string]any{
					"return_to_node_key":  "prepare_engineering_data",
					"return_outcomes":     []string{"return"},
					"return_max_attempts": 2,
				},
				Version: 1,
			},
		},
	}
	workflowRepo := &retryWorkflowRepo{
		stubWorkflowRepo: stubWorkflowRepo{currentTask: &WorkflowTask{
			ID:                    501,
			TaskStatusKey:         "done",
			ProcessInstanceID:     processTestIntPtr(1),
			ProcessNodeInstanceID: processTestIntPtr(11),
			Payload:               map[string]any{"outcome": "return"},
		}},
		remainingFailures: 1,
		failureErr:        downstreamErr,
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{})

	_, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{WorkflowTaskID: 501}, 7)
	if !errors.Is(err, downstreamErr) {
		t.Fatalf("expected first return routing to fail after attempt activation, got %v", err)
	}
	if len(processRepo.nodes) != 3 || processRepo.nodes[2].Attempt != 2 || processRepo.nodes[2].Status != ProcessNodeStatusActive {
		t.Fatalf("expected one active returned attempt after partial failure, got %#v", processRepo.nodes)
	}

	if _, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{WorkflowTaskID: 501}, 7); err != nil {
		t.Fatalf("expected return retry to reconcile created attempt, got %v", err)
	}
	if len(processRepo.nodes) != 3 || processRepo.createdAttempt == nil || processRepo.createdAttempt.Attempt != 2 {
		t.Fatalf("return retry must not create a third attempt, got nodes=%#v create=%#v", processRepo.nodes, processRepo.createdAttempt)
	}
	if len(workflowRepo.createdByCode) != 1 {
		t.Fatalf("return retry must persist exactly one task, got %#v", workflowRepo.createdByCode)
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskReturnToRejectsAttemptLimit(t *testing.T) {
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              1,
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
			ConfigRevision:  "yoyoosun-rev-1",
			Status:          ProcessStatusActive,
		},
		nodes: []*ProcessNodeInstance{
			{
				ID:                10,
				ProcessInstanceID: 1,
				NodeKey:           "prepare_engineering_data",
				NodeType:          ProcessNodeTypeHumanTask,
				Attempt:           1,
				Status:            ProcessNodeStatusCompleted,
				PolicySnapshot:    map[string]any{},
				Version:           2,
			},
			{
				ID:                12,
				ProcessInstanceID: 1,
				NodeKey:           "prepare_engineering_data",
				NodeType:          ProcessNodeTypeHumanTask,
				Attempt:           2,
				Status:            ProcessNodeStatusCompleted,
				PolicySnapshot:    map[string]any{},
				Version:           2,
			},
			{
				ID:                13,
				ProcessInstanceID: 1,
				NodeKey:           "engineering_release_approval",
				NodeType:          ProcessNodeTypeApproval,
				Attempt:           1,
				Status:            ProcessNodeStatusActive,
				PolicySnapshot: map[string]any{
					"return_to_node_key":  "prepare_engineering_data",
					"return_outcomes":     []string{"return"},
					"return_max_attempts": 2,
				},
				Version: 1,
			},
		},
	}
	workflowRepo := &stubWorkflowRepo{
		currentTask: &WorkflowTask{
			ID:                    501,
			TaskCode:              "TASK-501",
			TaskStatusKey:         "done",
			ProcessInstanceID:     processTestIntPtr(1),
			ProcessNodeInstanceID: processTestIntPtr(13),
			Payload:               map[string]any{"outcome": "return"},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	_, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 501,
	}, 7)
	if !errors.Is(err, ErrProcessReturnAttemptLimit) {
		t.Fatalf("expected return attempt limit, got %v", err)
	}
	if processRepo.createdAttempt != nil {
		t.Fatalf("expected no new attempt after limit, got %#v", processRepo.createdAttempt)
	}
}
