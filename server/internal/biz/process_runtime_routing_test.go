package biz

import (
	"context"
	"errors"
	"testing"
)

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskActivatesNextWaitingNode(t *testing.T) {
	processID := 10
	nodeID := 20
	nextNodeID := 21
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
				NodeKey:           "prepare_engineering_data",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusActive,
				Version:           3,
			},
			{
				ID:                nextNodeID,
				ProcessInstanceID: processID,
				NodeKey:           "engineering_release_approval",
				NodeType:          ProcessNodeTypeApproval,
				Attempt:           1,
				Status:            ProcessNodeStatusWaiting,
				OwnerPoolKey:      ptrString("boss_approval"),
				RequiredCapabilityKey: ptrString(
					PermissionWorkflowTaskApprove,
				),
				Version: 1,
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
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision:         "yoyoosun-rev-1",
			OwnerPoolKey:           "boss_approval",
			RequiredCapabilities:   []string{PermissionWorkflowTaskApprove},
			CandidateOwnerRoleKeys: []string{BossRoleKey},
			Source:                 "active_customer_config",
		},
	})

	node, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if err != nil {
		t.Fatalf("expected linked workflow task completion, got %v", err)
	}
	if node.Status != ProcessNodeStatusCompleted {
		t.Fatalf("expected current node completed, got %#v", node)
	}
	if processRepo.activatedNode == nil || processRepo.activatedNode.ID != nextNodeID || processRepo.activatedNode.ExpectedVersion != 1 {
		t.Fatalf("expected next waiting node activation, got %#v", processRepo.activatedNode)
	}
	if got := processRepo.nodes[1]; got.Status != ProcessNodeStatusActive || got.Version != 2 {
		t.Fatalf("expected next node active with incremented version, got %#v", got)
	}
	if workflowRepo.createTaskInput == nil {
		t.Fatalf("expected next linked workflow task creation")
	}
	if workflowRepo.createTaskInput.ProcessNodeInstanceID == nil || *workflowRepo.createTaskInput.ProcessNodeInstanceID != nextNodeID {
		t.Fatalf("expected next node linked task, got %#v", workflowRepo.createTaskInput.ProcessNodeInstanceID)
	}
	if workflowRepo.createTaskInput.TaskCode != "PROC-10-NODE-21-A1" {
		t.Fatalf("expected stable next task code, got %q", workflowRepo.createTaskInput.TaskCode)
	}
	if workflowRepo.createTaskInput.OwnerRoleKey != BossRoleKey {
		t.Fatalf("expected resolved next owner role, got %q", workflowRepo.createTaskInput.OwnerRoleKey)
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskUsesNamedBranchPolicy(t *testing.T) {
	processID := 10
	nodeID := 20
	approvalNodeID := 22
	branchPolicyKey := "engineering_release.decision"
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
				NodeKey:           "prepare_engineering_data",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusActive,
				Version:           3,
				PolicySnapshot: map[string]any{
					"branch_policy_key": branchPolicyKey,
				},
			},
			{
				ID:                21,
				ProcessInstanceID: processID,
				NodeKey:           "request_more_engineering_data",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusWaiting,
				Version:           1,
			},
			{
				ID:                approvalNodeID,
				ProcessInstanceID: processID,
				NodeKey:           "engineering_release_approval",
				NodeType:          ProcessNodeTypeApproval,
				Attempt:           1,
				Status:            ProcessNodeStatusWaiting,
				OwnerPoolKey:      ptrString("boss_approval"),
				RequiredCapabilityKey: ptrString(
					PermissionWorkflowTaskApprove,
				),
				Version: 1,
			},
		},
	}
	workflowRepo := &stubWorkflowRepo{
		currentTask: &WorkflowTask{
			ID:                    99,
			TaskStatusKey:         "done",
			ProcessInstanceID:     &processID,
			ProcessNodeInstanceID: &nodeID,
			Payload: map[string]any{
				"outcome": "APPROVED",
			},
		},
	}
	branchHandler := &stubProcessBranchPolicyHandler{
		result: &ProcessBranchPolicyResult{NextNodeKey: "engineering_release_approval"},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision:         "yoyoosun-rev-1",
			OwnerPoolKey:           "boss_approval",
			RequiredCapabilities:   []string{PermissionWorkflowTaskApprove},
			CandidateOwnerRoleKeys: []string{BossRoleKey},
			Source:                 "active_customer_config",
		},
	})
	if err := uc.RegisterBranchPolicyHandler(branchPolicyKey, branchHandler); err != nil {
		t.Fatalf("register branch policy failed: %v", err)
	}

	node, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if err != nil {
		t.Fatalf("expected branch policy completion, got %v", err)
	}
	if node.Status != ProcessNodeStatusCompleted || node.Outcome == nil || *node.Outcome != "APPROVED" {
		t.Fatalf("expected current node completed with payload outcome, got %#v", node)
	}
	if branchHandler.calls != 1 || branchHandler.input == nil {
		t.Fatalf("expected branch handler called once, got %#v", branchHandler)
	}
	if branchHandler.input.PolicyKey != branchPolicyKey || branchHandler.input.Outcome != "APPROVED" {
		t.Fatalf("expected named policy and outcome passed, got %#v", branchHandler.input)
	}
	if processRepo.activatedNode == nil || processRepo.activatedNode.ID != approvalNodeID {
		t.Fatalf("expected named target activation, got %#v", processRepo.activatedNode)
	}
	if processRepo.nodes[1].Status != ProcessNodeStatusWaiting {
		t.Fatalf("branch policy must not automatically skip non-selected node, got %#v", processRepo.nodes[1])
	}
	if workflowRepo.createTaskInput == nil || workflowRepo.createTaskInput.ProcessNodeInstanceID == nil || *workflowRepo.createTaskInput.ProcessNodeInstanceID != approvalNodeID {
		t.Fatalf("expected linked workflow task for named branch target, got %#v", workflowRepo.createTaskInput)
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskRejectsUnregisteredBranchPolicy(t *testing.T) {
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
				NodeKey:           "prepare_engineering_data",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusActive,
				Version:           3,
				PolicySnapshot: map[string]any{
					"branch_policy_key": "engineering_release.decision",
				},
			},
			{
				ID:                21,
				ProcessInstanceID: processID,
				NodeKey:           "engineering_release_approval",
				NodeType:          ProcessNodeTypeApproval,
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
	if !errors.Is(err, ErrProcessBranchPolicyHandlerNotFound) {
		t.Fatalf("expected unregistered branch policy rejection, got %v", err)
	}
	if processRepo.activatedNode != nil {
		t.Fatalf("unregistered branch policy must not activate target, got %#v", processRepo.activatedNode)
	}
	if workflowRepo.createTaskInput != nil {
		t.Fatalf("unregistered branch policy must not create target task")
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskFanOutActivatesNamedBranches(t *testing.T) {
	processID := 10
	nodeID := 20
	warehouseNodeID := 21
	qualityNodeID := 22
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
				NodeKey:           "prepare_order",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusActive,
				Version:           3,
				PolicySnapshot: map[string]any{
					"fan_out_node_keys": []string{"warehouse_check", "quality_check"},
				},
			},
			{
				ID:                    warehouseNodeID,
				ProcessInstanceID:     processID,
				NodeKey:               "warehouse_check",
				NodeType:              ProcessNodeTypeHumanTask,
				Attempt:               1,
				Status:                ProcessNodeStatusWaiting,
				OwnerPoolKey:          ptrString("warehouse_execution"),
				RequiredCapabilityKey: ptrString(PermissionWorkflowTaskComplete),
				Version:               1,
			},
			{
				ID:                    qualityNodeID,
				ProcessInstanceID:     processID,
				NodeKey:               "quality_check",
				NodeType:              ProcessNodeTypeApproval,
				Attempt:               1,
				Status:                ProcessNodeStatusWaiting,
				OwnerPoolKey:          ptrString("quality_approval"),
				RequiredCapabilityKey: ptrString(PermissionWorkflowTaskApprove),
				Version:               1,
			},
		},
	}
	workflowRepo := &recordingWorkflowRepo{
		stubWorkflowRepo: stubWorkflowRepo{
			currentTask: &WorkflowTask{
				ID:                    99,
				TaskStatusKey:         "done",
				ProcessInstanceID:     &processID,
				ProcessNodeInstanceID: &nodeID,
			},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision:         "yoyoosun-rev-1",
			CandidateOwnerRoleKeys: []string{EngineeringRoleKey},
			Source:                 "active_customer_config",
		},
	})

	_, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if err != nil {
		t.Fatalf("expected fan-out completion, got %v", err)
	}
	if processRepo.nodes[1].Status != ProcessNodeStatusActive || processRepo.nodes[2].Status != ProcessNodeStatusActive {
		t.Fatalf("expected both fan-out targets active, got %#v / %#v", processRepo.nodes[1], processRepo.nodes[2])
	}
	if len(workflowRepo.createTaskInputs) != 2 {
		t.Fatalf("expected linked tasks for both human fan-out targets, got %d", len(workflowRepo.createTaskInputs))
	}
	if workflowRepo.createTaskInputs[0].ProcessNodeInstanceID == nil || *workflowRepo.createTaskInputs[0].ProcessNodeInstanceID != warehouseNodeID {
		t.Fatalf("expected first fan-out task for warehouse node, got %#v", workflowRepo.createTaskInputs[0])
	}
	if workflowRepo.createTaskInputs[1].ProcessNodeInstanceID == nil || *workflowRepo.createTaskInputs[1].ProcessNodeInstanceID != qualityNodeID {
		t.Fatalf("expected second fan-out task for quality node, got %#v", workflowRepo.createTaskInputs[1])
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskDoesNotCreateTaskForNonHumanNextNode(t *testing.T) {
	processID := 10
	nodeID := 20
	processRepo := &memProcessRuntimeRepo{
		nodes: []*ProcessNodeInstance{
			{
				ID:                nodeID,
				ProcessInstanceID: processID,
				NodeKey:           "prepare_engineering_data",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusActive,
				Version:           3,
			},
			{
				ID:                21,
				ProcessInstanceID: processID,
				NodeKey:           "sync_engineering_snapshot",
				NodeType:          ProcessNodeTypeDomainCommand,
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
		t.Fatalf("expected linked workflow task completion, got %v", err)
	}
	if processRepo.activatedNode == nil || processRepo.activatedNode.ID != 21 {
		t.Fatalf("expected adjacent domain command node activation, got %#v", processRepo.activatedNode)
	}
	if workflowRepo.createTaskInput != nil {
		t.Fatalf("domain command activation must not create a workflow task")
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskCompletesEndNodeAndProcess(t *testing.T) {
	processID := 10
	nodeID := 20
	endNodeID := 21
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
	workflowRepo := &stubWorkflowRepo{
		currentTask: &WorkflowTask{
			ID:                    99,
			TaskStatusKey:         "done",
			ProcessInstanceID:     &processID,
			ProcessNodeInstanceID: &nodeID,
			Payload: map[string]any{
				"outcome": "APPROVED",
			},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	node, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if err != nil {
		t.Fatalf("expected linked workflow task completion through end node, got %v", err)
	}
	if node.Status != ProcessNodeStatusCompleted {
		t.Fatalf("expected current node completed, got %#v", node)
	}
	if processRepo.activatedNode == nil || processRepo.activatedNode.ID != endNodeID {
		t.Fatalf("expected end node activation, got %#v", processRepo.activatedNode)
	}
	if len(processRepo.completedNodes) != 2 {
		t.Fatalf("expected current and end nodes completed, got %#v", processRepo.completedNodes)
	}
	if processRepo.completedNodes[1].ID != endNodeID || processRepo.completedNodes[1].ExpectedVersion != 2 {
		t.Fatalf("expected activated end node completed with fresh version, got %#v", processRepo.completedNodes[1])
	}
	if got := processRepo.nodes[1]; got.Status != ProcessNodeStatusCompleted || got.Outcome == nil || *got.Outcome != ProcessStatusCompleted {
		t.Fatalf("expected end node completed with outcome, got %#v", got)
	}
	if processRepo.completedProcess == nil || processRepo.completedProcess.ID != processID {
		t.Fatalf("expected process instance completed, got %#v", processRepo.completedProcess)
	}
	if processRepo.process == nil || processRepo.process.Status != ProcessStatusCompleted || processRepo.process.CompletedAt == nil {
		t.Fatalf("expected process completed timestamp, got %#v", processRepo.process)
	}
	if workflowRepo.createTaskInput != nil {
		t.Fatalf("end node must not create a workflow task")
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskDoesNotSkipNonWaitingNextNode(t *testing.T) {
	processID := 10
	nodeID := 20
	processRepo := &memProcessRuntimeRepo{
		nodes: []*ProcessNodeInstance{
			{
				ID:                nodeID,
				ProcessInstanceID: processID,
				NodeKey:           "prepare_engineering_data",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusActive,
				Version:           3,
			},
			{
				ID:                21,
				ProcessInstanceID: processID,
				NodeKey:           "engineering_release_approval",
				NodeType:          ProcessNodeTypeApproval,
				Status:            ProcessNodeStatusActive,
				Version:           1,
			},
			{
				ID:                22,
				ProcessInstanceID: processID,
				NodeKey:           "final_review",
				NodeType:          ProcessNodeTypeApproval,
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
		t.Fatalf("expected linked workflow task completion, got %v", err)
	}
	if processRepo.activatedNode != nil {
		t.Fatalf("must not skip non-waiting next node, got %#v", processRepo.activatedNode)
	}
	if got := processRepo.nodes[2]; got.Status != ProcessNodeStatusWaiting {
		t.Fatalf("later waiting node must remain waiting, got %#v", got)
	}
}
