package biz

import (
	"context"
	"errors"
	"testing"
)

func TestProcessRuntimeUsecaseExecuteDomainCommandNodeCompletesAndAdvances(t *testing.T) {
	processID := 10
	nodeID := 20
	nextNodeID := 21
	commandKey := "engineering_package.publish"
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
				NodeKey:           "publish_engineering_package",
				NodeType:          ProcessNodeTypeDomainCommand,
				Status:            ProcessNodeStatusActive,
				Version:           3,
				PolicySnapshot: map[string]any{
					"command_key": commandKey,
				},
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
	workflowRepo := &stubWorkflowRepo{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision:         "yoyoosun-rev-1",
			OwnerPoolKey:           "boss_approval",
			RequiredCapabilities:   []string{PermissionWorkflowTaskApprove},
			CandidateOwnerRoleKeys: []string{BossRoleKey},
			Source:                 "active_customer_config",
		},
	})
	handler := &stubProcessDomainCommandHandler{
		result: &ProcessDomainCommandResult{Outcome: "published"},
	}
	if err := uc.RegisterDomainCommandHandler(commandKey, handler); err != nil {
		t.Fatalf("register domain command handler failed: %v", err)
	}

	node, err := uc.ExecuteDomainCommandNode(context.Background(), &ProcessDomainCommandExecution{
		ProcessInstanceID:     processID,
		ProcessNodeInstanceID: nodeID,
		ExpectedVersion:       3,
		CommandKey:            commandKey,
		IdempotencyKey:        "process:10:node:20:engineering_package.publish",
		Payload: map[string]any{
			"source": "test",
		},
	}, 7)
	if err != nil {
		t.Fatalf("expected domain command execution, got %v", err)
	}
	if handler.calls != 1 || handler.input == nil {
		t.Fatalf("expected handler called once, got calls=%d input=%#v", handler.calls, handler.input)
	}
	if handler.input.ProcessInstance.ID != processID || handler.input.Node.ID != nodeID {
		t.Fatalf("expected handler process and node input, got %#v", handler.input)
	}
	if handler.input.CommandKey != commandKey || handler.input.IdempotencyKey == "" {
		t.Fatalf("expected command key and idempotency input, got %#v", handler.input)
	}
	if node.Status != ProcessNodeStatusCompleted || node.Outcome == nil || *node.Outcome != "published" {
		t.Fatalf("expected completed domain node with outcome, got %#v", node)
	}
	if processRepo.completedNode == nil || processRepo.completedNode.ExpectedVersion != 3 {
		t.Fatalf("expected domain node completed with version guard, got %#v", processRepo.completedNode)
	}
	if node.DomainCommandFingerprint == nil || processRepo.completedNode.DomainCommandFingerprint == nil ||
		*node.DomainCommandFingerprint != *processRepo.completedNode.DomainCommandFingerprint || len(*node.DomainCommandFingerprint) != 64 {
		t.Fatalf("expected atomic domain command fingerprint persistence, node=%#v complete=%#v", node.DomainCommandFingerprint, processRepo.completedNode.DomainCommandFingerprint)
	}
	if processRepo.activatedNode == nil || processRepo.activatedNode.ID != nextNodeID {
		t.Fatalf("expected next waiting node activation, got %#v", processRepo.activatedNode)
	}
	if workflowRepo.createTaskInput == nil {
		t.Fatalf("expected next approval linked workflow task")
	}
	if workflowRepo.createTaskInput.ProcessNodeInstanceID == nil || *workflowRepo.createTaskInput.ProcessNodeInstanceID != nextNodeID {
		t.Fatalf("expected next node linked task, got %#v", workflowRepo.createTaskInput.ProcessNodeInstanceID)
	}
	if workflowRepo.createTaskInput.OwnerRoleKey != BossRoleKey {
		t.Fatalf("expected next linked task owner resolved from active config, got %q", workflowRepo.createTaskInput.OwnerRoleKey)
	}
}

func TestProcessRuntimeUsecaseExecuteDomainCommandNodeReconcilesConcurrentDownstreamActivation(t *testing.T) {
	processID := 10
	nodeID := 20
	nextNodeID := 21
	commandKey := "engineering_package.publish"
	baseRepo := &memProcessRuntimeRepo{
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
				NodeKey:           "publish_engineering_package",
				NodeType:          ProcessNodeTypeDomainCommand,
				Status:            ProcessNodeStatusActive,
				Version:           3,
				PolicySnapshot:    map[string]any{"command_key": commandKey},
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
	processRepo := &concurrentActivationProcessRuntimeRepo{
		memProcessRuntimeRepo: baseRepo,
		conflictOnce:          true,
	}
	workflowRepo := &retryWorkflowRepo{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision:         "yoyoosun-rev-1",
			OwnerPoolKey:           "boss_approval",
			RequiredCapabilities:   []string{PermissionWorkflowTaskApprove},
			CandidateOwnerRoleKeys: []string{BossRoleKey},
			Source:                 "active_customer_config",
		},
	})
	handler := &stubProcessDomainCommandHandler{
		result: &ProcessDomainCommandResult{Outcome: "published"},
	}
	if err := uc.RegisterDomainCommandHandler(commandKey, handler); err != nil {
		t.Fatalf("register domain command handler failed: %v", err)
	}

	completed, err := uc.ExecuteDomainCommandNode(context.Background(), &ProcessDomainCommandExecution{
		ProcessInstanceID:     processID,
		ProcessNodeInstanceID: nodeID,
		ExpectedVersion:       3,
		CommandKey:            commandKey,
		IdempotencyKey:        "process:10:node:20:engineering_package.publish",
		Payload:               map[string]any{"source": "test"},
	}, 7)
	if err != nil {
		t.Fatalf("concurrent downstream activation must reconcile: %v", err)
	}
	if completed.Status != ProcessNodeStatusCompleted || handler.calls != 1 {
		t.Fatalf("domain command must complete exactly once, node=%#v calls=%d", completed, handler.calls)
	}
	if processRepo.conflictOnce || baseRepo.nodes[1].Status != ProcessNodeStatusActive || baseRepo.nodes[1].Version != 2 {
		t.Fatalf("concurrent activation must converge on one active target, conflict=%v node=%#v", processRepo.conflictOnce, baseRepo.nodes[1])
	}
	if len(workflowRepo.createdByCode) != 1 || workflowRepo.createdByCode["PROC-10-NODE-21-A1"] == nil {
		t.Fatalf("concurrent activation must create exactly one downstream task, tasks=%#v", workflowRepo.createdByCode)
	}
	if baseRepo.nodes[0].RoutingCompletedAt == nil {
		t.Fatalf("completed domain node routing must be durably reconciled")
	}
}

func TestProcessRuntimeUsecaseExecuteDomainCommandNodeValidatesBeforeClaim(t *testing.T) {
	commandKey := "engineering_package.publish"
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusActive, BusinessRefType: "sales_order", BusinessRefID: 1001},
		node: &ProcessNodeInstance{
			ID: 20, ProcessInstanceID: 10, NodeKey: "publish_engineering_package", NodeType: ProcessNodeTypeDomainCommand,
			Status: ProcessNodeStatusActive, Version: 3, PolicySnapshot: map[string]any{"command_key": commandKey},
		},
	}
	handler := &stubProcessDomainCommandHandler{validateErr: ErrBadParam, result: &ProcessDomainCommandResult{Outcome: "published"}}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})
	if err := uc.RegisterDomainCommandHandler(commandKey, handler); err != nil {
		t.Fatalf("register handler failed: %v", err)
	}
	execution := &ProcessDomainCommandExecution{
		ProcessInstanceID: 10, ProcessNodeInstanceID: 20, ExpectedVersion: 3,
		CommandKey: commandKey, IdempotencyKey: "process:10:node:20:publish", Payload: map[string]any{"source": "invalid"},
	}
	if _, err := uc.ExecuteDomainCommandNode(context.Background(), execution, 7); !errors.Is(err, ErrBadParam) {
		t.Fatalf("invalid command must fail before claim, got %v", err)
	}
	if processRepo.claimCalls != 0 || processRepo.node.DomainCommandFingerprint != nil || handler.calls != 0 {
		t.Fatalf("validation failure must not bind fingerprint or execute side effect, claims=%d node=%#v calls=%d", processRepo.claimCalls, processRepo.node, handler.calls)
	}

	handler.validateErr = nil
	execution.Payload = map[string]any{"source": "corrected"}
	completed, err := uc.ExecuteDomainCommandNode(context.Background(), execution, 7)
	if err != nil {
		t.Fatalf("corrected command should remain executable: %v", err)
	}
	if completed.Status != ProcessNodeStatusCompleted || processRepo.claimCalls != 1 || handler.calls != 1 {
		t.Fatalf("corrected command did not complete exactly once, node=%#v claims=%d calls=%d", completed, processRepo.claimCalls, handler.calls)
	}
}

func TestProcessRuntimeUsecaseExecuteDomainCommandNodeReconcilesNodeSettledDuringClaim(t *testing.T) {
	commandKey := "engineering_package.publish"
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusActive, BusinessRefType: "sales_order", BusinessRefID: 1001},
		node: &ProcessNodeInstance{
			ID: 20, ProcessInstanceID: 10, NodeKey: "publish_engineering_package", NodeType: ProcessNodeTypeDomainCommand,
			Status: ProcessNodeStatusActive, Version: 3, PolicySnapshot: map[string]any{"command_key": commandKey},
		},
		settleDuringClaim: true,
	}
	handler := &stubProcessDomainCommandHandler{result: &ProcessDomainCommandResult{Outcome: "published"}}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})
	if err := uc.RegisterDomainCommandHandler(commandKey, handler); err != nil {
		t.Fatalf("register handler failed: %v", err)
	}

	settled, err := uc.ExecuteDomainCommandNode(context.Background(), &ProcessDomainCommandExecution{
		ProcessInstanceID: 10, ProcessNodeInstanceID: 20, ExpectedVersion: 3,
		CommandKey: commandKey, IdempotencyKey: "process:10:node:20:publish", Payload: map[string]any{"source": "same-intent"},
	}, 7)
	if err != nil {
		t.Fatalf("claim returning the same settled intent should reconcile: %v", err)
	}
	if settled.Status != ProcessNodeStatusCompleted || settled.Version != 4 || handler.calls != 0 {
		t.Fatalf("settled claim must not execute the handler again, node=%#v calls=%d", settled, handler.calls)
	}
	if processRepo.claimCalls != 1 || processRepo.completedNode != nil {
		t.Fatalf("settled claim must reuse the terminal node without a second completion, claims=%d complete=%#v", processRepo.claimCalls, processRepo.completedNode)
	}
}

func TestProcessRuntimeUsecaseExecuteDomainCommandNodeReconcilesClaimConflictAfterConcurrentSettlement(t *testing.T) {
	commandKey := "engineering_package.publish"
	baseRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusActive, BusinessRefType: "sales_order", BusinessRefID: 1001},
		node: &ProcessNodeInstance{
			ID: 20, ProcessInstanceID: 10, NodeKey: "publish_engineering_package", NodeType: ProcessNodeTypeDomainCommand,
			Status: ProcessNodeStatusActive, Version: 3, PolicySnapshot: map[string]any{"command_key": commandKey},
		},
		settleDuringClaim: true,
	}
	processRepo := &concurrentClaimSettlementProcessRuntimeRepo{
		memProcessRuntimeRepo: baseRepo,
		conflictOnce:          true,
	}
	handler := &stubProcessDomainCommandHandler{result: &ProcessDomainCommandResult{Outcome: "published"}}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})
	if err := uc.RegisterDomainCommandHandler(commandKey, handler); err != nil {
		t.Fatalf("register handler failed: %v", err)
	}

	settled, err := uc.ExecuteDomainCommandNode(context.Background(), &ProcessDomainCommandExecution{
		ProcessInstanceID: 10, ProcessNodeInstanceID: 20, ExpectedVersion: 3,
		CommandKey: commandKey, IdempotencyKey: "process:10:node:20:publish", Payload: map[string]any{"source": "same-intent"},
	}, 7)
	if err != nil {
		t.Fatalf("claim conflict after the same intent settled must reconcile: %v", err)
	}
	if settled.Status != ProcessNodeStatusCompleted || settled.Version != 4 || handler.calls != 0 {
		t.Fatalf("concurrent settlement must not repeat the handler, node=%#v calls=%d", settled, handler.calls)
	}
	if processRepo.conflictOnce || baseRepo.claimCalls != 1 || baseRepo.completedNode != nil {
		t.Fatalf("claim conflict must converge without a second completion, conflict=%v claims=%d complete=%#v", processRepo.conflictOnce, baseRepo.claimCalls, baseRepo.completedNode)
	}
	if settled.RoutingCompletedAt == nil {
		t.Fatal("concurrently settled domain node routing must be durably reconciled")
	}
}

func TestProcessRuntimeUsecaseExecuteDomainCommandNodeReconcilesResultCommittedWhileHandlerFails(t *testing.T) {
	const (
		processID = 10
		nodeID    = 20
		nextID    = 21
		command   = "engineering_package.publish"
	)
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID: processID, Status: ProcessStatusActive, BusinessRefType: "sales_order",
			BusinessRefID: 1001, ConfigRevision: "yoyoosun-rev-1",
		},
		nodes: []*ProcessNodeInstance{
			{
				ID: nodeID, ProcessInstanceID: processID, NodeKey: "publish_engineering_package",
				NodeType: ProcessNodeTypeDomainCommand, Status: ProcessNodeStatusActive, Version: 3,
				PolicySnapshot: map[string]any{"command_key": command},
			},
			{
				ID: nextID, ProcessInstanceID: processID, NodeKey: "engineering_release_approval",
				NodeType: ProcessNodeTypeApproval, Attempt: 1, Status: ProcessNodeStatusWaiting, Version: 1,
				OwnerPoolKey: ptrString("boss_approval"), RequiredCapabilityKey: ptrString(PermissionWorkflowTaskApprove),
			},
		},
	}
	workflowRepo := &retryWorkflowRepo{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision: "yoyoosun-rev-1", OwnerPoolKey: "boss_approval",
			RequiredCapabilities: []string{PermissionWorkflowTaskApprove}, CandidateOwnerRoleKeys: []string{BossRoleKey},
			Source: "customer_config_revision",
		},
	})
	result := &ProcessDomainCommandResult{Outcome: "published"}
	staleSourceErr := errors.New("source state changed while the handler waited")
	handler := &stubProcessDomainCommandHandler{
		result: result,
		err:    staleSourceErr,
		executeHook: func(in *ProcessDomainCommandInput, actorID int) error {
			record, err := BuildProcessNodeDomainCommandResultRecord(in, result)
			if err != nil {
				return err
			}
			_, err = processRepo.RecordProcessNodeDomainCommandResult(context.Background(), record, actorID)
			return err
		},
	}
	if err := uc.RegisterDomainCommandHandler(command, handler); err != nil {
		t.Fatalf("register domain command handler: %v", err)
	}

	settled, err := uc.ExecuteDomainCommandNode(context.Background(), &ProcessDomainCommandExecution{
		ProcessInstanceID: processID, ProcessNodeInstanceID: nodeID, ExpectedVersion: 3,
		CommandKey: command, IdempotencyKey: "process:10:node:20:publish", Payload: map[string]any{"source": "same-intent"},
	}, 7)
	if err != nil {
		t.Fatalf("matching result committed by the concurrent winner must reconcile: %v", err)
	}
	if settled == nil || settled.Status != ProcessNodeStatusCompleted || settled.Outcome == nil || *settled.Outcome != result.Outcome {
		t.Fatalf("unexpected reconciled node %#v", settled)
	}
	if handler.calls != 1 || processRepo.resultRecordCalls != 1 {
		t.Fatalf("losing handler must reuse one durable result, calls=%d result_records=%d", handler.calls, processRepo.resultRecordCalls)
	}
	if processRepo.nodes[1].Status != ProcessNodeStatusActive || workflowRepo.createdByCode["PROC-10-NODE-21-A1"] == nil {
		t.Fatalf("reconciliation must continue routing exactly once, node=%#v tasks=%#v", processRepo.nodes[1], workflowRepo.createdByCode)
	}
}

func TestProcessRuntimeUsecaseExecuteDomainCommandNodeReconcilesAdvanceWithoutRepeatingSideEffect(t *testing.T) {
	processID := 10
	nodeID := 20
	nextNodeID := 21
	commandKey := "engineering_package.publish"
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: processID, Status: ProcessStatusActive, BusinessRefType: "sales_order", BusinessRefID: 1001, ConfigRevision: "yoyoosun-rev-1"},
		nodes: []*ProcessNodeInstance{
			{ID: nodeID, ProcessInstanceID: processID, NodeKey: "publish_engineering_package", NodeType: ProcessNodeTypeDomainCommand, Status: ProcessNodeStatusActive, Version: 3, PolicySnapshot: map[string]any{"command_key": commandKey}},
			{ID: nextNodeID, ProcessInstanceID: processID, NodeKey: "engineering_release_approval", NodeType: ProcessNodeTypeApproval, Attempt: 1, Status: ProcessNodeStatusWaiting, OwnerPoolKey: ptrString("boss_approval"), RequiredCapabilityKey: ptrString(PermissionWorkflowTaskApprove), Version: 1},
		},
	}
	advanceErr := errors.New("workflow task store unavailable")
	workflowRepo := &retryWorkflowRepo{remainingFailures: 1, failureErr: advanceErr}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{explanation: &WorkflowTaskCandidateExplanation{
		ConfigRevision: "yoyoosun-rev-1", OwnerPoolKey: "boss_approval", RequiredCapabilities: []string{PermissionWorkflowTaskApprove}, CandidateOwnerRoleKeys: []string{BossRoleKey}, Source: "active_customer_config",
	}})
	handler := &stubProcessDomainCommandHandler{result: &ProcessDomainCommandResult{Outcome: "published"}}
	if err := uc.RegisterDomainCommandHandler(commandKey, handler); err != nil {
		t.Fatalf("register handler failed: %v", err)
	}
	execution := &ProcessDomainCommandExecution{
		ProcessInstanceID: processID, ProcessNodeInstanceID: nodeID, ExpectedVersion: 3,
		CommandKey: commandKey, IdempotencyKey: "process:10:node:20:engineering_package.publish", Payload: map[string]any{"source": "test"},
	}
	if _, err := uc.ExecuteDomainCommandNode(context.Background(), execution, 7); !errors.Is(err, advanceErr) {
		t.Fatalf("first execution error = %v, want advance failure", err)
	}
	if handler.calls != 1 || processRepo.nodes[0].Status != ProcessNodeStatusCompleted || processRepo.nodes[1].Status != ProcessNodeStatusActive {
		t.Fatalf("expected committed side effect/node and active next node, calls=%d nodes=%#v", handler.calls, processRepo.nodes)
	}
	changedKey := *execution
	changedKey.IdempotencyKey = execution.IdempotencyKey + ":changed"
	if _, err := uc.ExecuteDomainCommandNode(context.Background(), &changedKey, 7); !errors.Is(err, ErrIdempotencyConflict) {
		t.Fatalf("settled recovery with another idempotency key must conflict, got %v", err)
	}
	changedPayload := *execution
	changedPayload.Payload = map[string]any{"source": "changed"}
	if _, err := uc.ExecuteDomainCommandNode(context.Background(), &changedPayload, 7); !errors.Is(err, ErrIdempotencyConflict) {
		t.Fatalf("settled recovery with another payload must conflict, got %v", err)
	}
	changedCommand := *execution
	changedCommand.CommandKey = "inventory.post_inbound"
	if _, err := uc.ExecuteDomainCommandNode(context.Background(), &changedCommand, 7); !errors.Is(err, ErrIdempotencyConflict) {
		t.Fatalf("settled recovery with another command must conflict, got %v", err)
	}
	if handler.calls != 1 || workflowRepo.createCalls != 1 {
		t.Fatalf("conflicting recovery must not rerun the handler or advance, handler=%d advances=%d", handler.calls, workflowRepo.createCalls)
	}
	reconciled, err := uc.ExecuteDomainCommandNode(context.Background(), execution, 7)
	if err != nil {
		t.Fatalf("retry should reconcile process advance: %v", err)
	}
	if reconciled.Status != ProcessNodeStatusCompleted || handler.calls != 1 {
		t.Fatalf("retry must not repeat domain side effect, node=%#v calls=%d", reconciled, handler.calls)
	}
	if workflowRepo.createCalls != 2 || workflowRepo.createdByCode["PROC-10-NODE-21-A1"] == nil {
		t.Fatalf("expected linked task reconciled on retry, calls=%d tasks=%#v", workflowRepo.createCalls, workflowRepo.createdByCode)
	}
}

func TestProcessDomainCommandFingerprintCanonicalizesPayloadMapOrder(t *testing.T) {
	first, err := processDomainCommandFingerprint("shipment.ship", "ship/42", map[string]any{
		"shipment_id": 42,
		"options": map[string]any{
			"warehouse_id": 3,
			"note":         "ready",
		},
	})
	if err != nil {
		t.Fatalf("first fingerprint failed: %v", err)
	}
	second, err := processDomainCommandFingerprint("shipment.ship", "ship/42", map[string]any{
		"options": map[string]any{
			"note":         "ready",
			"warehouse_id": 3,
		},
		"shipment_id": 42,
	})
	if err != nil {
		t.Fatalf("second fingerprint failed: %v", err)
	}
	if first != second || len(first) != 64 {
		t.Fatalf("canonical payload order must produce one sha256 fingerprint, first=%q second=%q", first, second)
	}
	changed, err := processDomainCommandFingerprint("shipment.ship", "ship/42", map[string]any{"shipment_id": 43})
	if err != nil {
		t.Fatalf("changed fingerprint failed: %v", err)
	}
	if changed == first {
		t.Fatalf("changed business intent must change fingerprint")
	}
}

func TestProcessRuntimeUsecaseExecuteDomainCommandNodeRejectsMissingHandler(t *testing.T) {
	commandKey := "engineering_package.publish"
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, BusinessRefType: "sales_order", BusinessRefID: 1001, ConfigRevision: "yoyoosun-rev-1"},
		node: &ProcessNodeInstance{
			ID:                20,
			ProcessInstanceID: 10,
			NodeKey:           "publish_engineering_package",
			NodeType:          ProcessNodeTypeDomainCommand,
			Status:            ProcessNodeStatusActive,
			Version:           3,
			PolicySnapshot: map[string]any{
				"command_key": commandKey,
			},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	_, err := uc.ExecuteDomainCommandNode(context.Background(), &ProcessDomainCommandExecution{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       3,
		CommandKey:            commandKey,
		IdempotencyKey:        "process:10:node:20:engineering_package.publish",
	}, 7)
	if !errors.Is(err, ErrProcessDomainCommandHandlerNotFound) {
		t.Fatalf("expected missing handler error, got %v", err)
	}
	if processRepo.completedNode != nil {
		t.Fatalf("missing handler must not complete domain command node")
	}
}

func TestProcessRuntimeUsecaseExecuteDomainCommandNodeRejectsCommandMismatch(t *testing.T) {
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, BusinessRefType: "sales_order", BusinessRefID: 1001, ConfigRevision: "yoyoosun-rev-1"},
		node: &ProcessNodeInstance{
			ID:                20,
			ProcessInstanceID: 10,
			NodeKey:           "publish_engineering_package",
			NodeType:          ProcessNodeTypeDomainCommand,
			Status:            ProcessNodeStatusActive,
			Version:           3,
			PolicySnapshot: map[string]any{
				"command_key": "engineering_package.publish",
			},
		},
	}
	handler := &stubProcessDomainCommandHandler{}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})
	if err := uc.RegisterDomainCommandHandler("engineering_package.publish", handler); err != nil {
		t.Fatalf("register domain command handler failed: %v", err)
	}

	_, err := uc.ExecuteDomainCommandNode(context.Background(), &ProcessDomainCommandExecution{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       3,
		CommandKey:            "inventory.post_inbound",
		IdempotencyKey:        "process:10:node:20:bad-command",
	}, 7)
	if !errors.Is(err, ErrBadParam) {
		t.Fatalf("expected bad param for command mismatch, got %v", err)
	}
	if handler.calls != 0 {
		t.Fatalf("mismatched command must not call handler")
	}
	if processRepo.completedNode != nil {
		t.Fatalf("mismatched command must not complete domain command node")
	}
}
