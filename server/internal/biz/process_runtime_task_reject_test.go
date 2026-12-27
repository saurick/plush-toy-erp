package biz

import (
	"context"
	"errors"
	"testing"
)

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskRejectedReconcilesConcurrentDownstreamActivation(t *testing.T) {
	const (
		processID = 10
		nodeID    = 20
		nextID    = 21
	)
	reason := "客户交期依据不足"
	branchPolicyKey := "order_approval.decision"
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
				PolicySnapshot: map[string]any{"branch_policy_key": branchPolicyKey},
			},
			{
				ID: nextID, ProcessInstanceID: processID, NodeKey: "order_revision",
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
			ID: 99, TaskStatusKey: "rejected", BlockedReason: &reason,
			ProcessInstanceID: processTestIntPtr(processID), ProcessNodeInstanceID: processTestIntPtr(nodeID),
		},
	}}
	branchHandler := &stubProcessBranchPolicyHandler{
		result: &ProcessBranchPolicyResult{NextNodeKey: "order_revision"},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision: "yoyoosun-rev-1", OwnerPoolKey: ownerPoolKey,
			RequiredCapabilities: []string{requiredCapabilityKey}, CandidateOwnerRoleKeys: []string{SalesRoleKey},
			Source: "customer_config_revision",
		},
	})
	if err := uc.RegisterBranchPolicyHandler(branchPolicyKey, branchHandler); err != nil {
		t.Fatalf("register branch policy failed: %v", err)
	}

	completed, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if err != nil {
		t.Fatalf("concurrent rejected downstream activation must reconcile: %v", err)
	}
	if processRepo.conflictOnce || completed == nil || completed.Status != ProcessNodeStatusCompleted ||
		completed.Version != 4 || completed.Outcome == nil || *completed.Outcome != "rejected" {
		t.Fatalf("unexpected rejected downstream activation conflict=%v node=%#v", processRepo.conflictOnce, completed)
	}
	if baseRepo.nodes[0].RoutingCompletedAt == nil {
		t.Fatal("concurrently routed rejected node must retain durable routing evidence")
	}
	if baseRepo.nodes[1].Status != ProcessNodeStatusActive || baseRepo.nodes[1].Version != 2 {
		t.Fatalf("rejected downstream activation must converge on one active target, got %#v", baseRepo.nodes[1])
	}
	if len(workflowRepo.createdByCode) != 1 || workflowRepo.createdByCode["PROC-10-NODE-21-A1"] == nil {
		t.Fatalf("rejected downstream activation must create one task, got %#v", workflowRepo.createdByCode)
	}
	if branchHandler.input == nil || branchHandler.input.Reason != reason || branchHandler.input.Outcome != "rejected" {
		t.Fatalf("rejected reconciliation must retain route evidence, got %#v", branchHandler.input)
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskRejectedBlocksProcessWithoutRoute(t *testing.T) {
	processID := 10
	nodeID := 20
	reason := "订单资料不完整"
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: processID, Status: ProcessStatusActive},
		nodes: []*ProcessNodeInstance{
			{
				ID:                nodeID,
				ProcessInstanceID: processID,
				NodeKey:           "order_approval",
				NodeType:          ProcessNodeTypeApproval,
				Status:            ProcessNodeStatusActive,
				Version:           3,
			},
			{
				ID:                21,
				ProcessInstanceID: processID,
				NodeKey:           "order_review",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusWaiting,
				Version:           1,
			},
		},
	}
	workflowRepo := &stubWorkflowRepo{
		currentTask: &WorkflowTask{
			ID:                    99,
			TaskStatusKey:         "rejected",
			BlockedReason:         &reason,
			ProcessInstanceID:     &processID,
			ProcessNodeInstanceID: &nodeID,
			Payload:               map[string]any{"outcome": "APPROVED"},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	node, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if err != nil {
		t.Fatalf("expected rejected linked task settlement, got %v", err)
	}
	if node.Status != ProcessNodeStatusCompleted || node.Outcome == nil || *node.Outcome != "rejected" {
		t.Fatalf("expected completed decision node with rejected outcome, got %#v", node)
	}
	if processRepo.blockedProcess == nil || processRepo.blockedProcess.ID != processID {
		t.Fatalf("rejected node without explicit route must block process, got %#v", processRepo.blockedProcess)
	}
	if processRepo.process.Status != ProcessStatusBlocked {
		t.Fatalf("expected process blocked after unhandled rejection, got %#v", processRepo.process)
	}
	if processRepo.activatedNode != nil || processRepo.nodes[1].Status != ProcessNodeStatusWaiting {
		t.Fatalf("unhandled rejection must not advance along success sequence, next=%#v activation=%#v", processRepo.nodes[1], processRepo.activatedNode)
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskRejectedPassesReasonToExplicitBranch(t *testing.T) {
	processID := 10
	nodeID := 20
	targetNodeID := 21
	reason := "缺少客户确认的交期"
	branchPolicyKey := "order_approval.decision"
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
				NodeKey:           "order_approval",
				NodeType:          ProcessNodeTypeApproval,
				Status:            ProcessNodeStatusActive,
				Version:           3,
				PolicySnapshot: map[string]any{
					"branch_policy_key": branchPolicyKey,
				},
			},
			{
				ID:                    targetNodeID,
				ProcessInstanceID:     processID,
				NodeKey:               "order_revision",
				NodeType:              ProcessNodeTypeHumanTask,
				Status:                ProcessNodeStatusWaiting,
				OwnerPoolKey:          ptrString("order_review"),
				RequiredCapabilityKey: ptrString(PermissionWorkflowTaskComplete),
				Version:               1,
			},
		},
	}
	workflowRepo := &stubWorkflowRepo{
		currentTask: &WorkflowTask{
			ID:                    99,
			TaskStatusKey:         "rejected",
			BlockedReason:         &reason,
			ProcessInstanceID:     &processID,
			ProcessNodeInstanceID: &nodeID,
		},
	}
	branchHandler := &stubProcessBranchPolicyHandler{
		result: &ProcessBranchPolicyResult{NextNodeKey: "order_revision"},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision:         "yoyoosun-rev-1",
			CandidateOwnerRoleKeys: []string{SalesRoleKey},
			Source:                 "active_customer_config",
		},
	})
	if err := uc.RegisterBranchPolicyHandler(branchPolicyKey, branchHandler); err != nil {
		t.Fatalf("register branch policy failed: %v", err)
	}

	if _, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7); err != nil {
		t.Fatalf("expected rejected branch settlement, got %v", err)
	}
	if branchHandler.input == nil || branchHandler.input.Outcome != "rejected" || branchHandler.input.Reason != reason {
		t.Fatalf("expected rejected outcome and reason passed to branch policy, got %#v", branchHandler.input)
	}
	if processRepo.nodes[1].Status != ProcessNodeStatusActive {
		t.Fatalf("expected explicit rejection branch target active, got %#v", processRepo.nodes[1])
	}
	if processRepo.blockedProcess != nil {
		t.Fatalf("explicit rejection branch must not block process, got %#v", processRepo.blockedProcess)
	}
}

func TestProcessRuntimeUsecaseStandardApprovalRejectionCompletesTerminalBranch(t *testing.T) {
	tests := []struct {
		name           string
		processKey     string
		approvalKey    string
		policyKey      string
		rejectNodeKey  string
		commandKey     string
		outcome        string
		businessRef    string
		rejectedEndKey string
	}{
		{
			name: "sales order", processKey: ProcessKeySalesOrderAcceptance,
			approvalKey: "order_approval", policyKey: ProcessBranchPolicySalesOrderApproval,
			rejectNodeKey: "reject_sales_order", commandKey: ProcessDomainCommandSalesOrderReject,
			outcome: SalesOrderProcessCommandOutcomeRejected, businessRef: "sales_order",
			rejectedEndKey: "sales_order_rejected_end",
		},
		{
			name: "purchase order", processKey: ProcessKeyMaterialSupply,
			approvalKey: "purchase_order_approval", policyKey: ProcessBranchPolicyPurchaseOrderApproval,
			rejectNodeKey: "reject_purchase_order", commandKey: ProcessDomainCommandPurchaseOrderReject,
			outcome: PurchaseOrderProcessCommandOutcomeRejected, businessRef: "purchase_order",
			rejectedEndKey: "purchase_order_rejected_end",
		},
	}
	for _, testCase := range tests {
		t.Run(testCase.name, func(t *testing.T) {
			processID := 10
			approvalNodeID := 20
			rejectNodeID := 21
			rejectedEndID := 22
			reason := "审批依据不满足"
			processRepo := &memProcessRuntimeRepo{
				process: &ProcessInstance{
					ID: processID, ProcessKey: testCase.processKey, Status: ProcessStatusActive,
					BusinessRefType: testCase.businessRef, BusinessRefID: 88,
				},
				nodes: []*ProcessNodeInstance{
					{
						ID: approvalNodeID, ProcessInstanceID: processID, NodeKey: testCase.approvalKey,
						NodeType: ProcessNodeTypeApproval, Attempt: 1, Status: ProcessNodeStatusActive, Version: 1,
						PolicySnapshot: map[string]any{"branch_policy_key": testCase.policyKey},
					},
					{
						ID: rejectNodeID, ProcessInstanceID: processID, NodeKey: testCase.rejectNodeKey,
						NodeType: ProcessNodeTypeDomainCommand, Attempt: 1, Status: ProcessNodeStatusWaiting, Version: 1,
						PolicySnapshot: map[string]any{
							"command_key": testCase.commandKey, "execute_after_approval": true,
						},
					},
					{
						ID: rejectedEndID, ProcessInstanceID: processID, NodeKey: testCase.rejectedEndKey,
						NodeType: ProcessNodeTypeEnd, Attempt: 1, Status: ProcessNodeStatusWaiting, Version: 1,
					},
				},
			}
			workflowRepo := &stubWorkflowRepo{currentTask: &WorkflowTask{
				ID: 99, TaskStatusKey: "rejected", BlockedReason: &reason,
				ProcessInstanceID: &processID, ProcessNodeInstanceID: &approvalNodeID,
			}}
			uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)
			handler := &stubProcessDomainCommandHandler{result: &ProcessDomainCommandResult{Outcome: testCase.outcome}}
			if err := uc.RegisterDomainCommandHandler(testCase.commandKey, handler); err != nil {
				t.Fatalf("register reject command: %v", err)
			}
			if err := RegisterExceptionApprovalProcessBranchPolicyHandlers(uc); err != nil {
				t.Fatalf("register branch policies: %v", err)
			}

			if _, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
				WorkflowTaskID: 99,
			}, 7); err != nil {
				t.Fatalf("settle rejected approval: %v", err)
			}
			if processRepo.process.Status != ProcessStatusCompleted || processRepo.blockedProcess != nil {
				t.Fatalf("rejection must terminate without blocking process=%#v blocked=%#v", processRepo.process, processRepo.blockedProcess)
			}
			if processRepo.completedProcess == nil || processRepo.completedProcess.ResolutionKind != ProcessResolutionRejected {
				t.Fatalf("rejection must persist rejected resolution, got %#v", processRepo.completedProcess)
			}
			if processRepo.nodes[1].Status != ProcessNodeStatusCompleted || handler.calls != 1 {
				t.Fatalf("rejection command=%#v calls=%d", processRepo.nodes[1], handler.calls)
			}
			if processRepo.nodes[2].Status != ProcessNodeStatusCompleted {
				t.Fatalf("rejected end node=%#v", processRepo.nodes[2])
			}
		})
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskRejectedRetryIsIdempotent(t *testing.T) {
	processID := 10
	nodeID := 20
	reason := "审批资料缺失"
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: processID, Status: ProcessStatusActive},
		node: &ProcessNodeInstance{
			ID:                nodeID,
			ProcessInstanceID: processID,
			NodeType:          ProcessNodeTypeApproval,
			Status:            ProcessNodeStatusActive,
			Version:           1,
		},
	}
	workflowRepo := &stubWorkflowRepo{currentTask: &WorkflowTask{
		ID:                    99,
		TaskStatusKey:         "rejected",
		BlockedReason:         &reason,
		ProcessInstanceID:     &processID,
		ProcessNodeInstanceID: &nodeID,
	}}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	for attempt := 0; attempt < 2; attempt++ {
		node, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
			WorkflowTaskID: 99,
		}, 7)
		if err != nil {
			t.Fatalf("rejected settlement attempt %d failed: %v", attempt+1, err)
		}
		if node.Status != ProcessNodeStatusCompleted || node.Outcome == nil || *node.Outcome != "rejected" {
			t.Fatalf("unexpected settled node on attempt %d: %#v", attempt+1, node)
		}
	}
	if len(processRepo.completedNodes) != 1 {
		t.Fatalf("repeated rejection must complete node once, got %d writes", len(processRepo.completedNodes))
	}
	if processRepo.process.Status != ProcessStatusBlocked {
		t.Fatalf("repeated rejection must keep process blocked, got %#v", processRepo.process)
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskRejectedRequiresReason(t *testing.T) {
	processID := 10
	nodeID := 20
	processRepo := &memProcessRuntimeRepo{node: &ProcessNodeInstance{
		ID:                nodeID,
		ProcessInstanceID: processID,
		NodeType:          ProcessNodeTypeApproval,
		Status:            ProcessNodeStatusActive,
		Version:           1,
	}}
	workflowRepo := &stubWorkflowRepo{currentTask: &WorkflowTask{
		ID:                    99,
		TaskStatusKey:         "rejected",
		ProcessInstanceID:     &processID,
		ProcessNodeInstanceID: &nodeID,
	}}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	_, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{
		WorkflowTaskID: 99,
	}, 7)
	if !errors.Is(err, ErrBadParam) {
		t.Fatalf("expected rejected task without reason to fail, got %v", err)
	}
	if processRepo.completedNode != nil {
		t.Fatalf("rejected task without reason must not settle process node")
	}
}

func TestProcessRuntimeUsecaseCompleteLinkedWorkflowTaskRejectedRetryReconcilesExplicitBranchTask(t *testing.T) {
	processID := 10
	nodeID := 20
	targetNodeID := 21
	reason := "客户交期依据不足"
	branchPolicyKey := "order_approval.decision"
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
				NodeKey:           "order_approval",
				NodeType:          ProcessNodeTypeApproval,
				Attempt:           1,
				Status:            ProcessNodeStatusActive,
				Version:           3,
				PolicySnapshot:    map[string]any{"branch_policy_key": branchPolicyKey},
			},
			{
				ID:                    targetNodeID,
				ProcessInstanceID:     processID,
				NodeKey:               "order_revision",
				NodeType:              ProcessNodeTypeHumanTask,
				Attempt:               1,
				Status:                ProcessNodeStatusWaiting,
				OwnerPoolKey:          ptrString("order_review"),
				RequiredCapabilityKey: ptrString(PermissionWorkflowTaskComplete),
				Version:               1,
			},
		},
	}
	workflowRepo := &retryWorkflowRepo{
		stubWorkflowRepo: stubWorkflowRepo{currentTask: &WorkflowTask{
			ID:                    99,
			TaskStatusKey:         "rejected",
			BlockedReason:         &reason,
			ProcessInstanceID:     &processID,
			ProcessNodeInstanceID: &nodeID,
		}},
		remainingFailures: 1,
		failureErr:        downstreamErr,
	}
	branchHandler := &stubProcessBranchPolicyHandler{result: &ProcessBranchPolicyResult{NextNodeKey: "order_revision"}}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision:         "yoyoosun-rev-1",
			CandidateOwnerRoleKeys: []string{SalesRoleKey},
			Source:                 "active_customer_config",
		},
	})
	if err := uc.RegisterBranchPolicyHandler(branchPolicyKey, branchHandler); err != nil {
		t.Fatalf("register branch policy failed: %v", err)
	}

	_, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{WorkflowTaskID: 99}, 7)
	if !errors.Is(err, downstreamErr) {
		t.Fatalf("expected first rejection routing to fail after target activation, got %v", err)
	}
	if processRepo.process.Status != ProcessStatusActive || processRepo.blockedProcess != nil {
		t.Fatalf("explicit rejection route failure must remain retryable, process=%#v block=%#v", processRepo.process, processRepo.blockedProcess)
	}
	if processRepo.nodes[0].Status != ProcessNodeStatusCompleted || processRepo.nodes[1].Status != ProcessNodeStatusActive {
		t.Fatalf("expected completed decision and active revision target, got %#v / %#v", processRepo.nodes[0], processRepo.nodes[1])
	}

	if _, err := uc.CompleteLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCompletion{WorkflowTaskID: 99}, 7); err != nil {
		t.Fatalf("expected rejection retry to reconcile explicit branch task, got %v", err)
	}
	if len(processRepo.completedNodes) != 1 || processRepo.nodes[1].Version != 2 {
		t.Fatalf("rejection retry must not repeat node transitions, completions=%d target=%#v", len(processRepo.completedNodes), processRepo.nodes[1])
	}
	if len(workflowRepo.createdByCode) != 1 {
		t.Fatalf("rejection retry must create exactly one revision task, got %#v", workflowRepo.createdByCode)
	}
	if branchHandler.input == nil || branchHandler.input.Reason != reason || branchHandler.input.Outcome != "rejected" {
		t.Fatalf("reconciliation must retain rejected reason and outcome, got %#v", branchHandler.input)
	}
}
