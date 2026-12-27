package biz

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

func TestProcessRuntimeUsecaseCreateNormalizesDefaults(t *testing.T) {
	repo := &memProcessRuntimeRepo{}
	uc := NewProcessRuntimeUsecase(repo, &stubWorkflowRepo{})
	ownerPoolKey := "engineering_data"
	requiredCapabilityKey := "workflow.task.complete"

	instance, nodes, err := uc.CreateProcessInstance(context.Background(), &ProcessInstanceCreate{
		ProcessKey:      "engineering_release",
		ProcessVersion:  "v1",
		ConfigRevision:  "yoyoosun-rev-1",
		DefinitionHash:  "sha256:definition",
		BusinessRefType: "sales_order",
		BusinessRefID:   1001,
		IdempotencyKey:  "sales_order:1001:engineering_release:v1",
		Nodes: []ProcessNodeInstanceCreate{
			{
				NodeKey:               "prepare_engineering_data",
				NodeType:              ProcessNodeTypeHumanTask,
				OwnerPoolKey:          &ownerPoolKey,
				RequiredCapabilityKey: &requiredCapabilityKey,
			},
		},
	}, 7)
	if err != nil {
		t.Fatalf("create process failed: %v", err)
	}
	if instance.Status != ProcessStatusActive {
		t.Fatalf("expected active process, got %q", instance.Status)
	}
	if len(nodes) != 1 || nodes[0].Status != ProcessNodeStatusWaiting || nodes[0].Attempt != 1 {
		t.Fatalf("expected normalized node defaults, got %#v", nodes)
	}
	if repo.created.ModuleContractSnapshot == nil || repo.created.Nodes[0].PolicySnapshot == nil {
		t.Fatalf("expected empty JSON snapshots normalized")
	}
}

func TestProcessRuntimeUsecaseCreateRejectsNonInitialStatuses(t *testing.T) {
	validInput := func() *ProcessInstanceCreate {
		return &ProcessInstanceCreate{
			ProcessKey:      "engineering_release",
			ProcessVersion:  "v1",
			ConfigRevision:  "yoyoosun-rev-1",
			DefinitionHash:  "sha256:definition",
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
			IdempotencyKey:  "sales_order:1001:engineering_release:v1",
			Status:          ProcessStatusActive,
			Nodes: []ProcessNodeInstanceCreate{{
				NodeKey: "prepare_engineering_data", NodeType: ProcessNodeTypeHumanTask,
				Status: ProcessNodeStatusWaiting,
			}},
		}
	}

	for _, status := range []string{ProcessStatusCompleted, ProcessStatusBlocked, "cancelled", "unknown"} {
		t.Run("instance_"+status, func(t *testing.T) {
			in := validInput()
			in.Status = status
			uc := NewProcessRuntimeUsecase(&memProcessRuntimeRepo{}, &stubWorkflowRepo{})
			if _, _, err := uc.CreateProcessInstance(context.Background(), in, 7); !errors.Is(err, ErrBadParam) {
				t.Fatalf("expected non-initial process status %q rejected, got %v", status, err)
			}
		})
	}

	for _, status := range []string{
		ProcessNodeStatusActive,
		ProcessNodeStatusCompleted,
		ProcessNodeStatusBlocked,
		"skipped",
		"failed",
		"unknown",
	} {
		t.Run("node_"+status, func(t *testing.T) {
			in := validInput()
			in.Nodes[0].Status = status
			uc := NewProcessRuntimeUsecase(&memProcessRuntimeRepo{}, &stubWorkflowRepo{})
			if _, _, err := uc.CreateProcessInstance(context.Background(), in, 7); !errors.Is(err, ErrBadParam) {
				t.Fatalf("expected non-initial process node status %q rejected, got %v", status, err)
			}
		})
	}
}

func TestProcessRuntimeUsecaseRejectsInvalidNodeType(t *testing.T) {
	uc := NewProcessRuntimeUsecase(&memProcessRuntimeRepo{}, &stubWorkflowRepo{})
	_, _, err := uc.CreateProcessInstance(context.Background(), &ProcessInstanceCreate{
		ProcessKey:      "engineering_release",
		ProcessVersion:  "v1",
		ConfigRevision:  "yoyoosun-rev-1",
		DefinitionHash:  "sha256:definition",
		BusinessRefType: "sales_order",
		BusinessRefID:   1001,
		IdempotencyKey:  "sales_order:1001:engineering_release:v1",
		Nodes: []ProcessNodeInstanceCreate{
			{NodeKey: "bad", NodeType: "script"},
		},
	}, 7)
	if !errors.Is(err, ErrBadParam) {
		t.Fatalf("expected ErrBadParam, got %v", err)
	}
}

func TestProcessRuntimeUsecaseStartProcessInstanceActivatesFirstWaitingApprovalNode(t *testing.T) {
	ownerPoolKey := "engineering_data"
	requiredCapabilityKey := PermissionWorkflowTaskComplete
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              10,
			Status:          ProcessStatusActive,
			ConfigRevision:  "yoyoosun-rev-1",
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
		},
		nodes: []*ProcessNodeInstance{
			{
				ID:                    20,
				ProcessInstanceID:     10,
				NodeKey:               "prepare_engineering_data",
				NodeType:              ProcessNodeTypeApproval,
				Attempt:               1,
				Status:                ProcessNodeStatusWaiting,
				Version:               3,
				OwnerPoolKey:          &ownerPoolKey,
				RequiredCapabilityKey: &requiredCapabilityKey,
			},
			{
				ID:                21,
				ProcessInstanceID: 10,
				NodeKey:           "engineering_release_end",
				NodeType:          ProcessNodeTypeEnd,
				Attempt:           1,
				Status:            ProcessNodeStatusWaiting,
				Version:           1,
			},
		},
	}
	workflowRepo := &stubWorkflowRepo{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{})

	activatedNode, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{
		ID: 10,
	}, 7)
	if err != nil {
		t.Fatalf("expected first node activation, got %v", err)
	}
	if activatedNode.ID != 20 || activatedNode.Status != ProcessNodeStatusActive {
		t.Fatalf("unexpected activated node %#v", activatedNode)
	}
	if processRepo.activatedNode == nil || processRepo.activatedNode.ID != 20 || processRepo.activatedNode.ExpectedVersion != 3 {
		t.Fatalf("expected first waiting node activation, got %#v", processRepo.activatedNode)
	}
	if workflowRepo.createTaskInput == nil {
		t.Fatalf("expected linked workflow task for first approval node")
	}
	if workflowRepo.createTaskInput.ProcessNodeInstanceID == nil || *workflowRepo.createTaskInput.ProcessNodeInstanceID != 20 {
		t.Fatalf("expected process node link on first task, got %#v", workflowRepo.createTaskInput.ProcessNodeInstanceID)
	}
	if workflowRepo.createTaskInput.OwnerRoleKey != EngineeringRoleKey {
		t.Fatalf("expected owner role resolved from active config, got %q", workflowRepo.createTaskInput.OwnerRoleKey)
	}
}

func TestProcessRuntimeUsecaseStartProcessInstanceRepairsMissingTaskAfterActivation(t *testing.T) {
	for _, nodeType := range []string{ProcessNodeTypeHumanTask, ProcessNodeTypeApproval} {
		t.Run(nodeType, func(t *testing.T) {
			ownerPoolKey := "engineering_data"
			requiredCapabilityKey := PermissionWorkflowTaskComplete
			processRepo := &memProcessRuntimeRepo{
				process: &ProcessInstance{
					ID:              10,
					Status:          ProcessStatusActive,
					ConfigRevision:  "yoyoosun-rev-1",
					BusinessRefType: "sales_order",
					BusinessRefID:   1001,
				},
				nodes: []*ProcessNodeInstance{
					{
						ID:                    20,
						ProcessInstanceID:     10,
						NodeKey:               "prepare_engineering_data",
						NodeType:              nodeType,
						Attempt:               1,
						Status:                ProcessNodeStatusWaiting,
						Version:               1,
						OwnerPoolKey:          &ownerPoolKey,
						RequiredCapabilityKey: &requiredCapabilityKey,
					},
				},
			}
			createErr := errors.New("create workflow task failed once")
			workflowRepo := &retryWorkflowRepo{remainingFailures: 1, failureErr: createErr}
			uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{})

			if _, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{ID: 10}, 7); !errors.Is(err, createErr) {
				t.Fatalf("expected first task creation failure, got %v", err)
			}
			if processRepo.nodes[0].Status != ProcessNodeStatusActive {
				t.Fatalf("node activation must persist before task creation retry, got %#v", processRepo.nodes[0])
			}
			if len(workflowRepo.createdByCode) != 0 {
				t.Fatalf("failed task creation must not leave a task, got %#v", workflowRepo.createdByCode)
			}

			startedNode, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{ID: 10}, 7)
			if err != nil {
				t.Fatalf("expected retry to repair missing task, got %v", err)
			}
			if startedNode.Status != ProcessNodeStatusActive || len(workflowRepo.createdByCode) != 1 {
				t.Fatalf("expected one repaired task for active node, node=%#v tasks=%#v", startedNode, workflowRepo.createdByCode)
			}
			if _, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{ID: 10}, 7); err != nil {
				t.Fatalf("expected exact task replay on later retry, got %v", err)
			}
			if len(workflowRepo.createdByCode) != 1 || workflowRepo.createCalls != 3 {
				t.Fatalf("retries must retain exactly one task, calls=%d tasks=%#v", workflowRepo.createCalls, workflowRepo.createdByCode)
			}
		})
	}
}

func TestProcessRuntimeUsecaseStartProcessInstanceRepairsCompletedEndProcess(t *testing.T) {
	completeErr := errors.New("complete process failed once")
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusActive},
		nodes: []*ProcessNodeInstance{
			{
				ID:                20,
				ProcessInstanceID: 10,
				NodeKey:           "process_end",
				NodeType:          ProcessNodeTypeEnd,
				Attempt:           1,
				Status:            ProcessNodeStatusWaiting,
				Version:           1,
			},
		},
		completeProcessFailures: 1,
		completeProcessErr:      completeErr,
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	if _, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{ID: 10}, 7); !errors.Is(err, completeErr) {
		t.Fatalf("expected first process completion failure, got %v", err)
	}
	if processRepo.nodes[0].Status != ProcessNodeStatusCompleted || processRepo.process.Status != ProcessStatusActive {
		t.Fatalf("expected completed END with active process after partial failure, node=%#v process=%#v", processRepo.nodes[0], processRepo.process)
	}

	replayedNode, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{ID: 10}, 7)
	if err != nil {
		t.Fatalf("expected retry to complete process, got %v", err)
	}
	if replayedNode.Status != ProcessNodeStatusCompleted || processRepo.process.Status != ProcessStatusCompleted {
		t.Fatalf("expected completed process after retry, node=%#v process=%#v", replayedNode, processRepo.process)
	}
	if len(processRepo.completedNodes) != 1 {
		t.Fatalf("END completion must not be repeated, got %d calls", len(processRepo.completedNodes))
	}
	if _, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{ID: 10}, 7); err != nil {
		t.Fatalf("matching completed END must replay after process completion, got %v", err)
	}
}

func TestProcessRuntimeUsecaseStartProcessInstanceReturnsActiveAutonomousNodeWithoutExecuting(t *testing.T) {
	tests := []struct {
		name           string
		nodeType       string
		policySnapshot map[string]any
	}{
		{name: "domain command", nodeType: ProcessNodeTypeDomainCommand, policySnapshot: map[string]any{"command_key": ProcessDomainCommandSalesOrderSubmit}},
		{name: "wait event", nodeType: ProcessNodeTypeWaitEvent, policySnapshot: map[string]any{"event_key": "sales_order.reviewed"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			processRepo := &memProcessRuntimeRepo{
				process: &ProcessInstance{
					ID:              10,
					Status:          ProcessStatusActive,
					ConfigRevision:  "yoyoosun-rev-1",
					BusinessRefType: "sales_order",
					BusinessRefID:   1001,
				},
				nodes: []*ProcessNodeInstance{
					{
						ID:                20,
						ProcessInstanceID: 10,
						NodeKey:           "autonomous_first_node",
						NodeType:          tt.nodeType,
						Attempt:           1,
						Status:            ProcessNodeStatusActive,
						Version:           3,
						PolicySnapshot:    tt.policySnapshot,
					},
					{
						ID:                21,
						ProcessInstanceID: 10,
						NodeKey:           "boss_approval",
						NodeType:          ProcessNodeTypeApproval,
						Attempt:           1,
						Status:            ProcessNodeStatusWaiting,
						Version:           1,
					},
				},
			}
			workflowRepo := &stubWorkflowRepo{}
			uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{})

			startedNode, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{ID: 10}, 7)
			if err != nil {
				t.Fatalf("expected active first node to be returned, got %v", err)
			}
			if startedNode.ID != 20 || startedNode.Status != ProcessNodeStatusActive {
				t.Fatalf("unexpected started node %#v", startedNode)
			}
			if processRepo.activatedNode != nil || processRepo.completedNode != nil || processRepo.completedProcess != nil {
				t.Fatalf("active autonomous node must not be activated or settled by Start: activated=%#v completed_node=%#v completed_process=%#v", processRepo.activatedNode, processRepo.completedNode, processRepo.completedProcess)
			}
			if workflowRepo.createTaskInput != nil {
				t.Fatalf("active autonomous node must not create a linked workflow task")
			}
		})
	}
}

func TestProcessRuntimeUsecaseStartProcessInstanceDoesNotCreateTaskForDomainCommand(t *testing.T) {
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              10,
			Status:          ProcessStatusActive,
			ConfigRevision:  "yoyoosun-rev-1",
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
		},
		nodes: []*ProcessNodeInstance{
			{
				ID:                20,
				ProcessInstanceID: 10,
				NodeKey:           "publish_engineering_data",
				NodeType:          ProcessNodeTypeDomainCommand,
				Attempt:           1,
				Status:            ProcessNodeStatusWaiting,
				Version:           3,
				PolicySnapshot:    map[string]any{"command_key": "engineering_package.publish"},
			},
			{
				ID:                21,
				ProcessInstanceID: 10,
				NodeKey:           "engineering_release_end",
				NodeType:          ProcessNodeTypeEnd,
				Attempt:           1,
				Status:            ProcessNodeStatusWaiting,
				Version:           1,
			},
		},
	}
	workflowRepo := &stubWorkflowRepo{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	activatedNode, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{
		ID: 10,
	}, 7)
	if err != nil {
		t.Fatalf("expected first domain command activation, got %v", err)
	}
	if activatedNode.ID != 20 || activatedNode.Status != ProcessNodeStatusActive {
		t.Fatalf("unexpected activated node %#v", activatedNode)
	}
	if workflowRepo.createTaskInput != nil {
		t.Fatalf("domain command start must not create workflow task")
	}
	if processRepo.completedNode != nil || processRepo.completedProcess != nil {
		t.Fatalf("domain command start must not complete node or process")
	}
}

func TestProcessRuntimeUsecaseStartProcessInstanceReconcilesSettledDomainCommand(t *testing.T) {
	ownerPoolKey := "boss_approval"
	requiredCapabilityKey := PermissionWorkflowTaskApprove
	settled := processTestSettledDomainCommandNode(t, ProcessDomainCommandEffectStateNone, nil)
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              10,
			Status:          ProcessStatusActive,
			ConfigRevision:  "yoyoosun-rev-1",
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
		},
		nodes: []*ProcessNodeInstance{
			settled,
			{
				ID:                    21,
				ProcessInstanceID:     10,
				NodeKey:               "boss_approval",
				NodeType:              ProcessNodeTypeApproval,
				Attempt:               1,
				Status:                ProcessNodeStatusWaiting,
				Version:               1,
				OwnerPoolKey:          &ownerPoolKey,
				RequiredCapabilityKey: &requiredCapabilityKey,
			},
		},
	}
	workflowRepo := &retryWorkflowRepo{}
	ownerResolver := &stubProcessOwnerRoleResolver{explanation: &WorkflowTaskCandidateExplanation{
		ConfigRevision:         "yoyoosun-rev-1",
		OwnerPoolKey:           ownerPoolKey,
		RequiredCapabilities:   []string{requiredCapabilityKey},
		CandidateOwnerRoleKeys: []string{BossRoleKey},
		Source:                 "active_customer_config",
	}}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, ownerResolver)
	handler := &stubProcessDomainCommandHandler{}
	if err := uc.RegisterDomainCommandHandler("engineering_package.publish", handler); err != nil {
		t.Fatalf("register handler: %v", err)
	}

	replayed, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{ID: 10}, 7)
	if err != nil {
		t.Fatalf("settled domain command must reconcile downstream activation: %v", err)
	}
	if replayed != settled || processRepo.nodes[1].Status != ProcessNodeStatusActive || len(workflowRepo.createdByCode) != 1 {
		t.Fatalf("settled command did not repair downstream task: replayed=%#v next=%#v tasks=%#v", replayed, processRepo.nodes[1], workflowRepo.createdByCode)
	}
	if handler.validateCalls != 0 || handler.calls != 0 || processRepo.completedNode != nil {
		t.Fatalf("Start must not validate, execute, or re-complete a settled domain command: handler=%#v completed=%#v", handler, processRepo.completedNode)
	}
	if _, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{ID: 10}, 7); err != nil {
		t.Fatalf("later Start must replay the repaired state: %v", err)
	}
	if len(workflowRepo.createdByCode) != 1 {
		t.Fatalf("repeated Start must retain exactly one downstream task, got %#v", workflowRepo.createdByCode)
	}
}

func TestProcessRuntimeUsecaseStartProcessInstanceSettledDomainCommandFailsClosedWithoutEvidence(t *testing.T) {
	fingerprint := strings.Repeat("a", 64)
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusActive},
		nodes: []*ProcessNodeInstance{
			{
				ID: 20, ProcessInstanceID: 10, NodeKey: "publish_engineering_package", NodeType: ProcessNodeTypeDomainCommand,
				Status: ProcessNodeStatusCompleted, Version: 4, PolicySnapshot: map[string]any{"command_key": "engineering_package.publish"},
				DomainCommandFingerprint: &fingerprint,
			},
			{ID: 21, ProcessInstanceID: 10, NodeKey: "downstream", NodeType: ProcessNodeTypeApproval, Status: ProcessNodeStatusWaiting, Version: 1},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	if _, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{ID: 10}, 7); !errors.Is(err, ErrProcessDomainCommandRecoveryRequired) {
		t.Fatalf("settled domain command without durable result must fail closed, got %v", err)
	}
	if processRepo.activatedNode != nil || processRepo.completedProcess != nil {
		t.Fatalf("unsafe Start must not advance or complete: activated=%#v completed=%#v", processRepo.activatedNode, processRepo.completedProcess)
	}
}

func TestProcessRuntimeUsecaseStartProcessInstanceCompletedCompensatedDomainCommandFailsClosed(t *testing.T) {
	effectRef := &ProcessBusinessRef{RefType: "shipment", RefID: 88}
	settled := processTestSettledDomainCommandNode(t, ProcessDomainCommandEffectStateApplied, effectRef)
	mark, err := BuildProcessNodeDomainCommandCompensationMark(settled, "出货事实已冲正")
	if err != nil {
		t.Fatalf("build compensation mark: %v", err)
	}
	effectState := ProcessDomainCommandEffectStateCompensated
	now := time.Now()
	settled.DomainCommandEffectState = &effectState
	settled.DomainCommandCompensation = mark.Compensation
	settled.DomainCommandCompensationHash = &mark.CompensationHash
	settled.DomainCommandCompensatedAt = &now
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusActive, BusinessRefType: "shipment", BusinessRefID: 88},
		nodes: []*ProcessNodeInstance{
			settled,
			{ID: 21, ProcessInstanceID: 10, NodeKey: "downstream", NodeType: ProcessNodeTypeHumanTask, Status: ProcessNodeStatusWaiting, Version: 1},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	if _, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{ID: 10}, 7); !errors.Is(err, ErrProcessDomainCommandRecoveryRequired) {
		t.Fatalf("completed compensated domain command must require explicit recovery, got %v", err)
	}
	if processRepo.activatedNode != nil || processRepo.completedProcess != nil {
		t.Fatalf("compensated Start must not advance or complete: activated=%#v completed=%#v", processRepo.activatedNode, processRepo.completedProcess)
	}
}

func TestProcessRuntimeUsecaseStartProcessInstanceCompletedProcessDoesNotReplayCompletedDomainCommand(t *testing.T) {
	settled := processTestSettledDomainCommandNode(t, ProcessDomainCommandEffectStateNone, nil)
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, Status: ProcessStatusCompleted},
		nodes: []*ProcessNodeInstance{
			settled,
			{ID: 21, ProcessInstanceID: 10, NodeKey: "downstream", NodeType: ProcessNodeTypeHumanTask, Status: ProcessNodeStatusWaiting, Version: 1},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	if _, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{ID: 10}, 7); !errors.Is(err, ErrProcessInstanceSettled) {
		t.Fatalf("completed process may only replay its completed END node, got %v", err)
	}
	if processRepo.activatedNode != nil || processRepo.completedProcess != nil {
		t.Fatalf("completed process must not repair a divergent domain-command path: activated=%#v completed=%#v", processRepo.activatedNode, processRepo.completedProcess)
	}
}

func processTestSettledDomainCommandNode(t *testing.T, effectState string, effectRef *ProcessBusinessRef) *ProcessNodeInstance {
	t.Helper()
	fingerprint := strings.Repeat("a", 64)
	outcome := "published"
	node := &ProcessNodeInstance{
		ID: 20, ProcessInstanceID: 10, NodeKey: "publish_engineering_package", NodeType: ProcessNodeTypeDomainCommand,
		Status: ProcessNodeStatusCompleted, Version: 4, Outcome: &outcome,
		PolicySnapshot:           map[string]any{"command_key": "engineering_package.publish"},
		DomainCommandFingerprint: &fingerprint,
	}
	record, err := processDomainCommandResultRecord(node, "engineering_package.publish", fingerprint, &ProcessDomainCommandResult{
		Outcome:     outcome,
		EffectState: effectState,
		EffectRef:   effectRef,
	})
	if err != nil {
		t.Fatalf("build durable result record: %v", err)
	}
	now := time.Now()
	node.DomainCommandProtocolVersion = &record.ProtocolVersion
	node.DomainCommandResultState = &record.ResultState
	node.DomainCommandResult = record.Result
	node.DomainCommandResultHash = &record.ResultHash
	node.DomainCommandEffectState = &record.EffectState
	node.DomainCommandEffectRefType = record.EffectRefType
	node.DomainCommandEffectRefID = record.EffectRefID
	node.DomainCommandResultRecordedAt = &now
	return node
}

func TestProcessRuntimeUsecaseStartProcessInstanceRejectsSettledProcess(t *testing.T) {
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:     10,
			Status: ProcessStatusCompleted,
		},
		nodes: []*ProcessNodeInstance{
			{
				ID:                20,
				ProcessInstanceID: 10,
				NodeKey:           "prepare_engineering_data",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusWaiting,
				Version:           1,
			},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	_, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{
		ID: 10,
	}, 7)
	if !errors.Is(err, ErrProcessInstanceSettled) {
		t.Fatalf("expected settled process rejection, got %v", err)
	}
	if processRepo.activatedNode != nil {
		t.Fatalf("settled process must not activate node")
	}
}

func TestProcessRuntimeUsecaseStartProcessInstanceRejectsBlockedFirstNode(t *testing.T) {
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:     10,
			Status: ProcessStatusActive,
		},
		nodes: []*ProcessNodeInstance{
			{
				ID:                20,
				ProcessInstanceID: 10,
				NodeKey:           "prepare_engineering_data",
				NodeType:          ProcessNodeTypeHumanTask,
				Status:            ProcessNodeStatusBlocked,
				Version:           1,
			},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	_, err := uc.StartProcessInstance(context.Background(), &ProcessInstanceStart{
		ID: 10,
	}, 7)
	if !errors.Is(err, ErrProcessNodeInstanceConflict) {
		t.Fatalf("expected blocked first node conflict, got %v", err)
	}
	if processRepo.activatedNode != nil {
		t.Fatalf("blocked first node must not be re-activated")
	}
}

func TestNormalizeProcessNodeInstanceCreateCanonicalizesDueAtToPostgresPrecision(t *testing.T) {
	dueAt := time.Date(2026, 7, 10, 12, 34, 56, 123456789, time.FixedZone("UTC+8", 8*60*60))
	requiredCapability := PermissionWorkflowTaskApprove
	normalized, err := normalizeProcessNodeInstanceCreate(ProcessNodeInstanceCreate{
		NodeKey: "approval", NodeType: ProcessNodeTypeApproval, Attempt: 1,
		Status: ProcessNodeStatusWaiting, DueAt: &dueAt, RequiredCapabilityKey: &requiredCapability,
	})
	if err != nil {
		t.Fatalf("normalize process node failed: %v", err)
	}
	expected := dueAt.UTC().Truncate(time.Microsecond)
	if normalized.DueAt == nil || normalized.DueAt.Location() != time.UTC || !normalized.DueAt.Equal(expected) || normalized.DueAt.Nanosecond()%1000 != 0 {
		t.Fatalf("due_at must canonicalize to UTC microseconds, got %#v want %v", normalized.DueAt, expected)
	}
}

func TestNormalizeProcessNodeInstanceCreateRejectsApprovalWithoutApproveCapability(t *testing.T) {
	wrongCapability := PermissionWorkflowTaskComplete
	for _, capability := range []*string{nil, &wrongCapability} {
		_, err := normalizeProcessNodeInstanceCreate(ProcessNodeInstanceCreate{
			NodeKey: "approval", NodeType: ProcessNodeTypeApproval,
			Status: ProcessNodeStatusWaiting, RequiredCapabilityKey: capability,
		})
		if !errors.Is(err, ErrBadParam) {
			t.Fatalf("approval capability %#v must fail closed, got %v", capability, err)
		}
	}
}
