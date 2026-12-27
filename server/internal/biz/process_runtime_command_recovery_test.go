package biz

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestProcessRuntimeUsecaseExecuteDomainCommandNodePersistsFingerprintWhenBlocked(t *testing.T) {
	commandKey := "quality_inspection.aggregate_gate"
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusActive, BusinessRefType: "purchase_receipt", BusinessRefID: 1001, ConfigRevision: "yoyoosun-rev-1"},
		node: &ProcessNodeInstance{
			ID: 20, ProcessInstanceID: 10, NodeKey: "incoming_quality_gate", NodeType: ProcessNodeTypeDomainCommand,
			Status: ProcessNodeStatusActive, Version: 3, PolicySnapshot: map[string]any{"command_key": commandKey},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})
	handler := &stubProcessDomainCommandHandler{result: &ProcessDomainCommandResult{Outcome: "rejected", BlockReason: "quality_rejected"}}
	if err := uc.RegisterDomainCommandHandler(commandKey, handler); err != nil {
		t.Fatalf("register handler failed: %v", err)
	}
	execution := &ProcessDomainCommandExecution{
		ProcessInstanceID: 10, ProcessNodeInstanceID: 20, ExpectedVersion: 3,
		CommandKey: commandKey, IdempotencyKey: "process:10:node:20:quality_gate", Payload: map[string]any{"receipt_id": 1001},
	}
	blocked, err := uc.ExecuteDomainCommandNode(context.Background(), execution, 7)
	if err != nil {
		t.Fatalf("block domain command failed: %v", err)
	}
	if blocked.Status != ProcessNodeStatusBlocked || blocked.DomainCommandFingerprint == nil || len(*blocked.DomainCommandFingerprint) != 64 {
		t.Fatalf("blocked domain node must persist fingerprint, got %#v", blocked)
	}
	if _, err := uc.ExecuteDomainCommandNode(context.Background(), execution, 7); err != nil {
		t.Fatalf("same blocked command fingerprint should reconcile: %v", err)
	}
	changed := *execution
	changed.Payload = map[string]any{"receipt_id": 1002}
	if _, err := uc.ExecuteDomainCommandNode(context.Background(), &changed, 7); !errors.Is(err, ErrIdempotencyConflict) {
		t.Fatalf("changed blocked command intent must conflict, got %v", err)
	}
	if handler.calls != 1 {
		t.Fatalf("blocked reconciliation must not rerun domain side effect, calls=%d", handler.calls)
	}
}

func TestProcessRuntimeUsecaseExecuteDomainCommandNodeRejectsSettledNodeWithoutFingerprint(t *testing.T) {
	commandKey := "engineering_package.publish"
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusActive, BusinessRefType: "sales_order", BusinessRefID: 1001, ConfigRevision: "yoyoosun-rev-1"},
		node: &ProcessNodeInstance{
			ID: 20, ProcessInstanceID: 10, NodeKey: "publish_engineering_package", NodeType: ProcessNodeTypeDomainCommand,
			Status: ProcessNodeStatusCompleted, Version: 4, PolicySnapshot: map[string]any{"command_key": commandKey},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	_, err := uc.ExecuteDomainCommandNode(context.Background(), &ProcessDomainCommandExecution{
		ProcessInstanceID: 10, ProcessNodeInstanceID: 20, ExpectedVersion: 3,
		CommandKey: commandKey, IdempotencyKey: "process:10:node:20:engineering_package.publish",
	}, 7)
	if !errors.Is(err, ErrIdempotencyConflict) {
		t.Fatalf("settled node without persisted fingerprint must fail closed, got %v", err)
	}
}

func TestProcessRuntimeUsecaseExecuteDomainCommandNodeReplaysStoredResultAfterNodeCommitFailure(t *testing.T) {
	commandKey := "engineering_package.publish"
	commitErr := errors.New("process node commit unavailable")
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusActive, BusinessRefType: "sales_order", BusinessRefID: 1001, ConfigRevision: "yoyoosun-rev-1"},
		nodes: []*ProcessNodeInstance{
			{ID: 20, ProcessInstanceID: 10, NodeKey: "publish_engineering_package", NodeType: ProcessNodeTypeDomainCommand, Status: ProcessNodeStatusActive, Version: 3, PolicySnapshot: map[string]any{"command_key": commandKey}},
			{ID: 21, ProcessInstanceID: 10, NodeKey: "done", NodeType: ProcessNodeTypeEnd, Attempt: 1, Status: ProcessNodeStatusWaiting, Version: 1},
		},
		completeNodeFailures: 1,
		completeNodeErr:      commitErr,
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})
	handler := &stubProcessDomainCommandHandler{result: &ProcessDomainCommandResult{Outcome: "published"}}
	if err := uc.RegisterDomainCommandHandler(commandKey, handler); err != nil {
		t.Fatalf("register handler failed: %v", err)
	}
	execution := &ProcessDomainCommandExecution{ProcessInstanceID: 10, ProcessNodeInstanceID: 20, ExpectedVersion: 3, CommandKey: commandKey, IdempotencyKey: "process:10:node:20:engineering_package.publish"}
	if _, err := uc.ExecuteDomainCommandNode(context.Background(), execution, 7); !errors.Is(err, commitErr) {
		t.Fatalf("first execution error = %v, want node commit failure", err)
	}
	if processRepo.nodes[0].Status != ProcessNodeStatusActive || processRepo.nodes[0].Version != 3 ||
		processRepo.nodes[0].DomainCommandFingerprint == nil || handler.calls != 1 || processRepo.claimCalls != 1 || processRepo.resultRecordCalls != 1 {
		t.Fatalf("node should remain active after commit failure, node=%#v calls=%d", processRepo.nodes[0], handler.calls)
	}
	changedKey := *execution
	changedKey.IdempotencyKey = execution.IdempotencyKey + ":changed"
	if _, err := uc.ExecuteDomainCommandNode(context.Background(), &changedKey, 7); !errors.Is(err, ErrIdempotencyConflict) {
		t.Fatalf("changed key after side effect/node commit split must conflict before handler, got %v", err)
	}
	changedPayload := *execution
	changedPayload.Payload = map[string]any{"source": "changed"}
	if _, err := uc.ExecuteDomainCommandNode(context.Background(), &changedPayload, 7); !errors.Is(err, ErrIdempotencyConflict) {
		t.Fatalf("changed payload after side effect/node commit split must conflict before handler, got %v", err)
	}
	if handler.calls != 1 {
		t.Fatalf("conflicting active retries must not rerun handler, calls=%d", handler.calls)
	}
	if _, err := uc.ExecuteDomainCommandNode(context.Background(), execution, 7); err != nil {
		t.Fatalf("retry should replay the stored result and finish: %v", err)
	}
	if handler.calls != 1 || handler.validateCalls != 1 || processRepo.resultRecordCalls != 1 || processRepo.nodes[0].Status != ProcessNodeStatusCompleted || processRepo.process.Status != ProcessStatusCompleted {
		t.Fatalf("unexpected recovered process state, calls=%d node=%#v process=%#v", handler.calls, processRepo.nodes[0], processRepo.process)
	}
}

func TestProcessRuntimeUsecaseStoredCompensationBlocksWithoutReplayingHandler(t *testing.T) {
	commandKey := "shipment.ship"
	commitErr := errors.New("process node commit unavailable")
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusActive, BusinessRefType: "shipment", BusinessRefID: 88, ConfigRevision: "rev-1"},
		nodes: []*ProcessNodeInstance{
			{ID: 20, ProcessInstanceID: 10, NodeKey: "ship", NodeType: ProcessNodeTypeDomainCommand, Status: ProcessNodeStatusActive, Version: 3, PolicySnapshot: map[string]any{"command_key": commandKey}},
			{ID: 21, ProcessInstanceID: 10, NodeKey: "done", NodeType: ProcessNodeTypeEnd, Attempt: 1, Status: ProcessNodeStatusWaiting, Version: 1},
		},
		completeNodeFailures: 1,
		completeNodeErr:      commitErr,
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})
	effectRef := ProcessBusinessRef{RefType: "shipment", RefID: 88}
	handler := &stubProcessDomainCommandHandler{result: &ProcessDomainCommandResult{
		Outcome:     ShipmentProcessCommandOutcomeShipped,
		EffectState: ProcessDomainCommandEffectStateApplied,
		EffectRef:   &effectRef,
	}}
	if err := uc.RegisterDomainCommandHandler(commandKey, handler); err != nil {
		t.Fatalf("register handler: %v", err)
	}
	execution := &ProcessDomainCommandExecution{
		ProcessInstanceID: 10, ProcessNodeInstanceID: 20, ExpectedVersion: 3,
		CommandKey: commandKey, IdempotencyKey: "process:10:node:20:shipment.ship", Payload: map[string]any{"shipment_id": 88},
	}
	if _, err := uc.ExecuteDomainCommandNode(context.Background(), execution, 7); !errors.Is(err, commitErr) {
		t.Fatalf("first execution error = %v, want node commit failure", err)
	}
	stored := processRepo.nodes[0]
	if stored.DomainCommandResultHash == nil || stored.DomainCommandFingerprint == nil {
		t.Fatalf("expected durable result before compensation, got %#v", stored)
	}
	compensation := map[string]any{"reason": "出货单已取消并写入库存冲正", "ref_type": "shipment", "ref_id": 88}
	compensationHash, err := processCanonicalSHA256(compensation)
	if err != nil {
		t.Fatalf("hash compensation: %v", err)
	}
	if _, err := processRepo.MarkProcessNodeDomainCommandCompensated(context.Background(), &ProcessNodeDomainCommandCompensationMark{
		ProcessInstanceID:        10,
		ProcessNodeInstanceID:    20,
		ExpectedVersion:          3,
		DomainCommandFingerprint: *stored.DomainCommandFingerprint,
		ExpectedResultHash:       *stored.DomainCommandResultHash,
		Compensation:             compensation,
		CompensationHash:         compensationHash,
	}, 9); err != nil {
		t.Fatalf("mark compensation: %v", err)
	}
	blocked, err := uc.ExecuteDomainCommandNode(context.Background(), execution, 7)
	if err != nil {
		t.Fatalf("replay compensated result: %v", err)
	}
	if blocked.Status != ProcessNodeStatusBlocked || blocked.Outcome == nil || *blocked.Outcome != "domain_command.compensated" || processRepo.process.Status != ProcessStatusBlocked {
		t.Fatalf("compensated result must block the active process, node=%#v process=%#v", blocked, processRepo.process)
	}
	if handler.calls != 1 || handler.validateCalls != 1 {
		t.Fatalf("compensated recovery must not revalidate or replay handler, validate=%d execute=%d", handler.validateCalls, handler.calls)
	}
}

func TestProcessRuntimeUsecaseCompletedCompensatedCommandFailsClosedWithoutAdvancing(t *testing.T) {
	commandKey := "shipment.ship"
	idempotencyKey := "process:10:node:20:shipment.ship"
	payload := map[string]any{"shipment_id": 88}
	fingerprint, err := processDomainCommandFingerprint(commandKey, idempotencyKey, payload)
	if err != nil {
		t.Fatalf("fingerprint: %v", err)
	}
	protocolVersion := ProcessDomainCommandProtocolVersionCurrent
	effectState := ProcessDomainCommandEffectStateCompensated
	resultHash := strings.Repeat("a", 64)
	compensationHash := strings.Repeat("b", 64)
	outcome := ShipmentProcessCommandOutcomeShipped
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusActive, BusinessRefType: "shipment", BusinessRefID: 88, ConfigRevision: "rev-1"},
		nodes: []*ProcessNodeInstance{
			{
				ID: 20, ProcessInstanceID: 10, NodeKey: "ship", NodeType: ProcessNodeTypeDomainCommand,
				Status: ProcessNodeStatusCompleted, Version: 4, Outcome: &outcome, PolicySnapshot: map[string]any{"command_key": commandKey},
				DomainCommandFingerprint: &fingerprint, DomainCommandProtocolVersion: &protocolVersion,
				DomainCommandResultHash: &resultHash, DomainCommandEffectState: &effectState,
				DomainCommandCompensationHash: &compensationHash,
			},
			{ID: 21, ProcessInstanceID: 10, NodeKey: "downstream", NodeType: ProcessNodeTypeHumanTask, Attempt: 1, Status: ProcessNodeStatusActive, Version: 1},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})
	handler := &stubProcessDomainCommandHandler{}
	if err := uc.RegisterDomainCommandHandler(commandKey, handler); err != nil {
		t.Fatalf("register handler: %v", err)
	}

	_, err = uc.ExecuteDomainCommandNode(context.Background(), &ProcessDomainCommandExecution{
		ProcessInstanceID: 10, ProcessNodeInstanceID: 20, ExpectedVersion: 3,
		CommandKey: commandKey, IdempotencyKey: idempotencyKey, Payload: payload,
	}, 7)
	if !errors.Is(err, ErrProcessDomainCommandRecoveryRequired) {
		t.Fatalf("completed compensated command must fail closed, got %v", err)
	}
	if handler.validateCalls != 0 || handler.calls != 0 || processRepo.completedNode != nil || processRepo.activatedNode != nil {
		t.Fatalf("completed compensated replay must not validate, execute, settle, or advance: handler=%#v completed=%#v activated=%#v", handler, processRepo.completedNode, processRepo.activatedNode)
	}
}

func TestProcessRuntimeUsecaseLegacyClaimedDomainCommandFailsClosedBeforeValidation(t *testing.T) {
	commandKey := "shipment.ship"
	fingerprint, err := processDomainCommandFingerprint(commandKey, "legacy-key", map[string]any{"shipment_id": 88})
	if err != nil {
		t.Fatalf("fingerprint: %v", err)
	}
	legacyProtocol := 0
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusActive, BusinessRefType: "shipment", BusinessRefID: 88},
		node: &ProcessNodeInstance{
			ID: 20, ProcessInstanceID: 10, NodeKey: "ship", NodeType: ProcessNodeTypeDomainCommand,
			Status: ProcessNodeStatusActive, Version: 3, PolicySnapshot: map[string]any{"command_key": commandKey},
			DomainCommandFingerprint: &fingerprint, DomainCommandProtocolVersion: &legacyProtocol,
		},
	}
	handler := &stubProcessDomainCommandHandler{result: &ProcessDomainCommandResult{Outcome: ShipmentProcessCommandOutcomeShipped}}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})
	if err := uc.RegisterDomainCommandHandler(commandKey, handler); err != nil {
		t.Fatalf("register handler: %v", err)
	}
	_, err = uc.ExecuteDomainCommandNode(context.Background(), &ProcessDomainCommandExecution{
		ProcessInstanceID: 10, ProcessNodeInstanceID: 20, ExpectedVersion: 3,
		CommandKey: commandKey, IdempotencyKey: "legacy-key", Payload: map[string]any{"shipment_id": 88},
	}, 7)
	if !errors.Is(err, ErrProcessDomainCommandRecoveryRequired) {
		t.Fatalf("legacy claimed node must fail closed, got %v", err)
	}
	if handler.validateCalls != 0 || handler.calls != 0 || processRepo.claimCalls != 0 {
		t.Fatalf("legacy recovery must stop before validation/claim/execute, validate=%d claim=%d execute=%d", handler.validateCalls, processRepo.claimCalls, handler.calls)
	}
}

func TestProcessRuntimeUsecaseSettledDomainCommandWithoutCurrentDurableResultFailsClosedBeforeReconcile(t *testing.T) {
	commandKey := "shipment.ship"
	idempotencyKey := "process:10:node:20:shipment.ship"
	payload := map[string]any{"shipment_id": 88}
	fingerprint, err := processDomainCommandFingerprint(commandKey, idempotencyKey, payload)
	if err != nil {
		t.Fatalf("fingerprint: %v", err)
	}

	for _, tt := range []struct {
		name            string
		protocolVersion int
	}{
		{name: "legacy protocol", protocolVersion: 0},
		{name: "current protocol missing result", protocolVersion: ProcessDomainCommandProtocolVersionCurrent},
	} {
		t.Run(tt.name, func(t *testing.T) {
			outcome := ShipmentProcessCommandOutcomeShipped
			processRepo := &memProcessRuntimeRepo{
				process: &ProcessInstance{ID: 10, Status: ProcessStatusActive, BusinessRefType: "shipment", BusinessRefID: 88},
				nodes: []*ProcessNodeInstance{
					{
						ID: 20, ProcessInstanceID: 10, NodeKey: "ship", NodeType: ProcessNodeTypeDomainCommand,
						Status: ProcessNodeStatusCompleted, Version: 4, Outcome: &outcome,
						PolicySnapshot:           map[string]any{"command_key": commandKey},
						DomainCommandFingerprint: &fingerprint, DomainCommandProtocolVersion: &tt.protocolVersion,
					},
					{ID: 21, ProcessInstanceID: 10, NodeKey: "done", NodeType: ProcessNodeTypeEnd, Attempt: 1, Status: ProcessNodeStatusWaiting, Version: 1},
				},
			}
			handler := &stubProcessDomainCommandHandler{}
			uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})
			if err := uc.RegisterDomainCommandHandler(commandKey, handler); err != nil {
				t.Fatalf("register handler: %v", err)
			}

			_, err := uc.ExecuteDomainCommandNode(context.Background(), &ProcessDomainCommandExecution{
				ProcessInstanceID: 10, ProcessNodeInstanceID: 20, ExpectedVersion: 3,
				CommandKey: commandKey, IdempotencyKey: idempotencyKey, Payload: payload,
			}, 7)
			if !errors.Is(err, ErrProcessDomainCommandRecoveryRequired) {
				t.Fatalf("settled command without current durable result must fail closed, got %v", err)
			}
			if handler.validateCalls != 0 || handler.calls != 0 || processRepo.activatedNode != nil || processRepo.completedProcess != nil {
				t.Fatalf("unsafe settled replay must not validate, execute, activate downstream, or complete process: handler=%#v activated=%#v completed=%#v", handler, processRepo.activatedNode, processRepo.completedProcess)
			}
		})
	}
}

type processRuntimeRepoWithoutDurableResultProtocol struct {
	ProcessRuntimeRepo
}

func TestProcessRuntimeUsecaseSettledDomainCommandWithoutDurableResultProtocolFailsClosed(t *testing.T) {
	commandKey := "shipment.ship"
	idempotencyKey := "process:10:node:20:shipment.ship"
	payload := map[string]any{"shipment_id": 88}
	fingerprint, err := processDomainCommandFingerprint(commandKey, idempotencyKey, payload)
	if err != nil {
		t.Fatalf("fingerprint: %v", err)
	}
	outcome := ShipmentProcessCommandOutcomeShipped
	baseRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusActive, BusinessRefType: "shipment", BusinessRefID: 88},
		nodes: []*ProcessNodeInstance{
			{
				ID: 20, ProcessInstanceID: 10, NodeKey: "ship", NodeType: ProcessNodeTypeDomainCommand,
				Status: ProcessNodeStatusCompleted, Version: 4, Outcome: &outcome,
				PolicySnapshot:           map[string]any{"command_key": commandKey},
				DomainCommandFingerprint: &fingerprint,
			},
			{ID: 21, ProcessInstanceID: 10, NodeKey: "done", NodeType: ProcessNodeTypeEnd, Attempt: 1, Status: ProcessNodeStatusWaiting, Version: 1},
		},
	}
	repo := &processRuntimeRepoWithoutDurableResultProtocol{ProcessRuntimeRepo: baseRepo}
	handler := &stubProcessDomainCommandHandler{}
	uc := NewProcessRuntimeUsecase(repo, &stubWorkflowRepo{})
	if err := uc.RegisterDomainCommandHandler(commandKey, handler); err != nil {
		t.Fatalf("register handler: %v", err)
	}

	_, err = uc.ExecuteDomainCommandNode(context.Background(), &ProcessDomainCommandExecution{
		ProcessInstanceID: 10, ProcessNodeInstanceID: 20, ExpectedVersion: 3,
		CommandKey: commandKey, IdempotencyKey: idempotencyKey, Payload: payload,
	}, 7)
	if !errors.Is(err, ErrProcessDomainCommandRecoveryRequired) {
		t.Fatalf("settled command without durable result protocol must fail closed, got %v", err)
	}
	if handler.validateCalls != 0 || handler.calls != 0 || baseRepo.activatedNode != nil || baseRepo.completedProcess != nil {
		t.Fatalf("adapter without durable evidence must not validate, execute, activate downstream, or complete process: handler=%#v activated=%#v completed=%#v", handler, baseRepo.activatedNode, baseRepo.completedProcess)
	}
}
