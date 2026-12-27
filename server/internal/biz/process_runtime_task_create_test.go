package biz

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskFromHumanNode(t *testing.T) {
	ownerPoolKey := "engineering_data"
	requiredCapabilityKey := PermissionWorkflowTaskComplete
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              10,
			ProcessKey:      "engineering_release",
			ProcessVersion:  "v1",
			ConfigRevision:  "yoyoosun-rev-1",
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
		},
		node: &ProcessNodeInstance{
			ID:                    20,
			ProcessInstanceID:     10,
			NodeKey:               "prepare_engineering_data",
			NodeType:              ProcessNodeTypeHumanTask,
			Attempt:               2,
			Status:                ProcessNodeStatusActive,
			Version:               4,
			OwnerPoolKey:          &ownerPoolKey,
			RequiredCapabilityKey: &requiredCapabilityKey,
		},
	}
	workflowRepo := &stubWorkflowRepo{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	task, err := uc.CreateLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       4,
		TaskName:              "准备工程资料",
		OwnerRoleKey:          EngineeringRoleKey,
	}, 7)
	if err != nil {
		t.Fatalf("expected linked workflow task, got %v", err)
	}
	if task.TaskCode != "PROC-10-NODE-20-A2" {
		t.Fatalf("expected generated task code, got %q", task.TaskCode)
	}
	if workflowRepo.createTaskInput == nil {
		t.Fatalf("expected workflow task create input")
	}
	if workflowRepo.createTaskInput.SourceType != "sales_order" || workflowRepo.createTaskInput.SourceID != 1001 {
		t.Fatalf("expected process business ref copied, got %#v", workflowRepo.createTaskInput)
	}
	if workflowRepo.createTaskInput.ProcessInstanceID == nil || *workflowRepo.createTaskInput.ProcessInstanceID != 10 {
		t.Fatalf("expected process instance link, got %#v", workflowRepo.createTaskInput.ProcessInstanceID)
	}
	if workflowRepo.createTaskInput.ProcessNodeInstanceID == nil || *workflowRepo.createTaskInput.ProcessNodeInstanceID != 20 {
		t.Fatalf("expected process node link, got %#v", workflowRepo.createTaskInput.ProcessNodeInstanceID)
	}
	if workflowRepo.createTaskInput.OwnerPoolKey == nil || *workflowRepo.createTaskInput.OwnerPoolKey != ownerPoolKey {
		t.Fatalf("expected node owner pool copied, got %#v", workflowRepo.createTaskInput.OwnerPoolKey)
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskResolvesOwnerRoleFromCandidate(t *testing.T) {
	ownerPoolKey := "engineering_data"
	requiredCapabilityKey := PermissionWorkflowTaskComplete
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              10,
			ConfigRevision:  "yoyoosun-rev-1",
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
		},
		node: &ProcessNodeInstance{
			ID:                    20,
			ProcessInstanceID:     10,
			NodeKey:               "prepare_engineering_data",
			NodeType:              ProcessNodeTypeHumanTask,
			Attempt:               1,
			Status:                ProcessNodeStatusActive,
			Version:               2,
			OwnerPoolKey:          &ownerPoolKey,
			RequiredCapabilityKey: &requiredCapabilityKey,
		},
	}
	workflowRepo := &stubWorkflowRepo{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{})

	_, err := uc.CreateLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       2,
	}, 7)
	if err != nil {
		t.Fatalf("expected owner role resolved from customer config candidate, got %v", err)
	}
	if workflowRepo.createTaskInput == nil || workflowRepo.createTaskInput.OwnerRoleKey != EngineeringRoleKey {
		t.Fatalf("expected resolved owner role on task create, got %#v", workflowRepo.createTaskInput)
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskUsesInstanceCustomerKeyForOwnerResolution(t *testing.T) {
	ownerPoolKey := "warehouse_execution"
	requiredCapabilityKey := PermissionWorkflowTaskComplete
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:             10,
			ConfigRevision: "customer-a-rev-1",
			ModuleContractSnapshot: map[string]any{
				"customer_key": " customer-a ",
			},
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
		},
		node: &ProcessNodeInstance{
			ID:                    20,
			ProcessInstanceID:     10,
			NodeKey:               "warehouse_release",
			NodeType:              ProcessNodeTypeHumanTask,
			Status:                ProcessNodeStatusActive,
			Version:               2,
			OwnerPoolKey:          &ownerPoolKey,
			RequiredCapabilityKey: &requiredCapabilityKey,
		},
	}
	workflowRepo := &stubWorkflowRepo{}
	resolver := &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision:         "customer-a-rev-1",
			CandidateOwnerRoleKeys: []string{WarehouseRoleKey},
			Source:                 "active_customer_config",
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, resolver)

	_, err := uc.CreateLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       2,
	}, 7)
	if err != nil {
		t.Fatalf("expected owner role resolved from instance customer config, got %v", err)
	}
	if resolver.customerKey != "customer-a" {
		t.Fatalf("expected resolver customer key from process snapshot, got %q", resolver.customerKey)
	}
	if resolver.configRevision != "customer-a-rev-1" {
		t.Fatalf("expected resolver revision from process instance, got %q", resolver.configRevision)
	}
	if resolver.ownerPoolKey != ownerPoolKey {
		t.Fatalf("expected resolver owner pool %q, got %q", ownerPoolKey, resolver.ownerPoolKey)
	}
	if len(resolver.requiredCapabilities) != 1 || resolver.requiredCapabilities[0] != requiredCapabilityKey {
		t.Fatalf("expected resolver capability %q, got %#v", requiredCapabilityKey, resolver.requiredCapabilities)
	}
	if workflowRepo.createTaskInput == nil || workflowRepo.createTaskInput.OwnerRoleKey != WarehouseRoleKey {
		t.Fatalf("expected resolved warehouse owner role, got %#v", workflowRepo.createTaskInput)
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskRejectsMissingConfigRevision(t *testing.T) {
	ownerPoolKey := "engineering_data"
	requiredCapabilityKey := PermissionWorkflowTaskComplete
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, BusinessRefType: "sales_order", BusinessRefID: 1001},
		node: &ProcessNodeInstance{
			ID:                    20,
			ProcessInstanceID:     10,
			NodeKey:               "prepare_engineering_data",
			NodeType:              ProcessNodeTypeHumanTask,
			Status:                ProcessNodeStatusActive,
			Version:               2,
			OwnerPoolKey:          &ownerPoolKey,
			RequiredCapabilityKey: &requiredCapabilityKey,
		},
	}
	workflowRepo := &stubWorkflowRepo{}
	resolver := &stubProcessOwnerRoleResolver{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, resolver)

	_, err := uc.CreateLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       2,
	}, 7)
	if !errors.Is(err, ErrProcessTaskOwnerRoleNotFound) {
		t.Fatalf("expected missing config revision to fail closed, got %v", err)
	}
	if resolver.configRevision != "" || workflowRepo.createTaskInput != nil {
		t.Fatalf("missing revision must not query active config or create a task")
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskRejectsMissingOwnerResolver(t *testing.T) {
	ownerPoolKey := "engineering_data"
	requiredCapabilityKey := PermissionWorkflowTaskComplete
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, ConfigRevision: "yoyoosun-rev-1", BusinessRefType: "sales_order", BusinessRefID: 1001},
		node: &ProcessNodeInstance{
			ID:                    20,
			ProcessInstanceID:     10,
			NodeKey:               "prepare_engineering_data",
			NodeType:              ProcessNodeTypeHumanTask,
			Status:                ProcessNodeStatusActive,
			Version:               2,
			OwnerPoolKey:          &ownerPoolKey,
			RequiredCapabilityKey: &requiredCapabilityKey,
		},
	}
	workflowRepo := &stubWorkflowRepo{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	_, err := uc.CreateLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       2,
	}, 7)
	if !errors.Is(err, ErrProcessTaskOwnerRoleNotFound) {
		t.Fatalf("expected missing owner resolver error, got %v", err)
	}
	if workflowRepo.createTaskInput != nil {
		t.Fatalf("missing owner resolver must not create workflow task")
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskRejectsAmbiguousOwnerCandidates(t *testing.T) {
	ownerPoolKey := "shared_execution"
	requiredCapabilityKey := PermissionWorkflowTaskComplete
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, ConfigRevision: "yoyoosun-rev-1", BusinessRefType: "sales_order", BusinessRefID: 1001},
		node: &ProcessNodeInstance{
			ID:                    20,
			ProcessInstanceID:     10,
			NodeKey:               "shared_execution",
			NodeType:              ProcessNodeTypeHumanTask,
			Status:                ProcessNodeStatusActive,
			Version:               2,
			OwnerPoolKey:          &ownerPoolKey,
			RequiredCapabilityKey: &requiredCapabilityKey,
		},
	}
	workflowRepo := &stubWorkflowRepo{}
	resolver := &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision:         "yoyoosun-rev-1",
			CandidateOwnerRoleKeys: []string{WarehouseRoleKey, EngineeringRoleKey},
			Source:                 "active_customer_config",
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, resolver)

	_, err := uc.CreateLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       2,
	}, 7)
	if !errors.Is(err, ErrProcessTaskOwnerRoleAmbiguous) {
		t.Fatalf("expected ambiguous owner candidates error, got %v", err)
	}
	if workflowRepo.createTaskInput != nil {
		t.Fatalf("ambiguous candidates must not create workflow task")
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskRejectsConfigRevisionMismatch(t *testing.T) {
	ownerPoolKey := "engineering_data"
	requiredCapabilityKey := PermissionWorkflowTaskComplete
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, ConfigRevision: "yoyoosun-rev-1", BusinessRefType: "sales_order", BusinessRefID: 1001},
		node: &ProcessNodeInstance{
			ID:                    20,
			ProcessInstanceID:     10,
			NodeKey:               "prepare_engineering_data",
			NodeType:              ProcessNodeTypeHumanTask,
			Status:                ProcessNodeStatusActive,
			Version:               2,
			OwnerPoolKey:          &ownerPoolKey,
			RequiredCapabilityKey: &requiredCapabilityKey,
		},
	}
	workflowRepo := &stubWorkflowRepo{}
	resolver := &stubProcessOwnerRoleResolver{
		explanation: &WorkflowTaskCandidateExplanation{
			ConfigRevision:         "other-rev",
			CandidateOwnerRoleKeys: []string{EngineeringRoleKey},
			Source:                 "active_customer_config",
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, resolver)

	_, err := uc.CreateLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       2,
	}, 7)
	if !errors.Is(err, ErrProcessTaskOwnerRoleNotFound) {
		t.Fatalf("expected config revision mismatch to reject owner role, got %v", err)
	}
	if workflowRepo.createTaskInput != nil {
		t.Fatalf("config revision mismatch must not create workflow task")
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskRejectsInactiveNode(t *testing.T) {
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, ConfigRevision: "yoyoosun-rev-1", BusinessRefType: "sales_order", BusinessRefID: 1001},
		node: &ProcessNodeInstance{
			ID:                20,
			ProcessInstanceID: 10,
			NodeKey:           "prepare_engineering_data",
			NodeType:          ProcessNodeTypeHumanTask,
			Attempt:           1,
			Status:            ProcessNodeStatusWaiting,
			Version:           2,
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	_, err := uc.CreateLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       2,
		OwnerRoleKey:          EngineeringRoleKey,
	}, 7)
	if !errors.Is(err, ErrProcessNodeInstanceNotActive) {
		t.Fatalf("expected inactive node error, got %v", err)
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskRejectsStaleNodeVersion(t *testing.T) {
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, ConfigRevision: "yoyoosun-rev-1", BusinessRefType: "sales_order", BusinessRefID: 1001},
		node: &ProcessNodeInstance{
			ID:                20,
			ProcessInstanceID: 10,
			NodeKey:           "prepare_engineering_data",
			NodeType:          ProcessNodeTypeHumanTask,
			Attempt:           1,
			Status:            ProcessNodeStatusActive,
			Version:           3,
		},
	}
	workflowRepo := &stubWorkflowRepo{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	_, err := uc.CreateLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       2,
		OwnerRoleKey:          EngineeringRoleKey,
	}, 7)
	if !errors.Is(err, ErrProcessNodeInstanceConflict) {
		t.Fatalf("expected stale node version conflict, got %v", err)
	}
	if workflowRepo.createTaskInput != nil {
		t.Fatalf("stale node version must not create workflow task")
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskReturnsExistingOnRetry(t *testing.T) {
	processInstanceID := 10
	processNodeInstanceID := 20
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: processInstanceID, ConfigRevision: "yoyoosun-rev-1", BusinessRefType: "sales_order", BusinessRefID: 1001},
		node: &ProcessNodeInstance{
			ID:                processNodeInstanceID,
			ProcessInstanceID: processInstanceID,
			NodeKey:           "prepare_engineering_data",
			NodeType:          ProcessNodeTypeHumanTask,
			Attempt:           1,
			Status:            ProcessNodeStatusActive,
			Version:           3,
		},
	}
	workflowRepo := &stubWorkflowRepo{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)
	input := &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     processInstanceID,
		ProcessNodeInstanceID: processNodeInstanceID,
		ExpectedVersion:       3,
		OwnerRoleKey:          EngineeringRoleKey,
	}
	created, err := uc.CreateLinkedWorkflowTask(context.Background(), input, 7)
	if err != nil {
		t.Fatalf("expected initial linked task creation, got %v", err)
	}
	created.ID = 88
	workflowRepo.createTaskErr = ErrWorkflowTaskExists
	workflowRepo.taskByCode = created

	task, err := uc.CreateLinkedWorkflowTask(context.Background(), input, 7)
	if err != nil {
		t.Fatalf("expected existing linked workflow task on retry, got %v", err)
	}
	if task.ID != 88 || task.TaskCode != "PROC-10-NODE-20-A1" {
		t.Fatalf("expected existing task returned, got %#v", task)
	}
	if !workflowRepo.getByCodeCalled {
		t.Fatalf("expected retry path to read existing task by task_code")
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskReturnsLookupError(t *testing.T) {
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, ConfigRevision: "yoyoosun-rev-1", BusinessRefType: "sales_order", BusinessRefID: 1001},
		node: &ProcessNodeInstance{
			ID:                20,
			ProcessInstanceID: 10,
			NodeKey:           "prepare_engineering_data",
			NodeType:          ProcessNodeTypeHumanTask,
			Attempt:           1,
			Status:            ProcessNodeStatusActive,
			Version:           3,
		},
	}
	lookupErr := errors.New("workflow task lookup unavailable")
	workflowRepo := &stubWorkflowRepo{createTaskErr: ErrWorkflowTaskExists, getByCodeErr: lookupErr}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	_, err := uc.CreateLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       3,
		OwnerRoleKey:          EngineeringRoleKey,
	}, 7)
	if !errors.Is(err, lookupErr) {
		t.Fatalf("expected actual task lookup error, got %v", err)
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskRejectsImmutableIntentMismatch(t *testing.T) {
	dueAt := time.Date(2026, 7, 14, 9, 0, 0, 0, time.UTC)
	sourceNo := "SO-1001"
	tests := []struct {
		name   string
		mutate func(*WorkflowTask)
	}{
		{name: "task group", mutate: func(task *WorkflowTask) { task.TaskGroup = "other_group" }},
		{name: "task name", mutate: func(task *WorkflowTask) { task.TaskName = "其他任务" }},
		{name: "source type", mutate: func(task *WorkflowTask) { task.SourceType = "purchase_order" }},
		{name: "source id", mutate: func(task *WorkflowTask) { task.SourceID = 1002 }},
		{name: "source no", mutate: func(task *WorkflowTask) { task.SourceNo = processTestStringPtr("SO-OTHER") }},
		{name: "owner role", mutate: func(task *WorkflowTask) { task.OwnerRoleKey = WarehouseRoleKey }},
		{name: "owner pool", mutate: func(task *WorkflowTask) { task.OwnerPoolKey = processTestStringPtr("warehouse_execution") }},
		{name: "required capability", mutate: func(task *WorkflowTask) {
			task.RequiredCapabilityKey = processTestStringPtr(PermissionWorkflowTaskApprove)
		}},
		{name: "config revision", mutate: func(task *WorkflowTask) { task.ConfigRevision = processTestStringPtr("yoyoosun-rev-2") }},
		{name: "priority", mutate: func(task *WorkflowTask) { task.Priority++ }},
		{name: "critical path", mutate: func(task *WorkflowTask) { task.CriticalPath = !task.CriticalPath }},
		{name: "due at", mutate: func(task *WorkflowTask) { changed := dueAt.Add(time.Hour); task.DueAt = &changed }},
		{name: "creation payload", mutate: func(task *WorkflowTask) {
			task.Payload = map[string]any{"business_context": map[string]any{"source": "purchase_order"}}
		}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ownerPoolKey := "engineering_data"
			requiredCapabilityKey := PermissionWorkflowTaskComplete
			processRepo := &memProcessRuntimeRepo{
				process: &ProcessInstance{
					ID:              10,
					ConfigRevision:  "yoyoosun-rev-1",
					BusinessRefType: "sales_order",
					BusinessRefID:   1001,
					BusinessRefNo:   &sourceNo,
				},
				node: &ProcessNodeInstance{
					ID:                    20,
					ProcessInstanceID:     10,
					NodeKey:               "prepare_engineering_data",
					NodeType:              ProcessNodeTypeHumanTask,
					Attempt:               1,
					Status:                ProcessNodeStatusActive,
					Version:               3,
					OwnerPoolKey:          &ownerPoolKey,
					RequiredCapabilityKey: &requiredCapabilityKey,
					DueAt:                 &dueAt,
				},
			}
			workflowRepo := &stubWorkflowRepo{}
			uc := NewProcessRuntimeUsecase(processRepo, workflowRepo, &stubProcessOwnerRoleResolver{})
			input := &ProcessLinkedWorkflowTaskCreate{
				ProcessInstanceID:     10,
				ProcessNodeInstanceID: 20,
				ExpectedVersion:       3,
				Payload: map[string]any{
					"business_context": map[string]any{"source": "sales_order"},
				},
			}
			created, err := uc.CreateLinkedWorkflowTask(context.Background(), input, 7)
			if err != nil {
				t.Fatalf("create linked task fixture: %v", err)
			}
			tt.mutate(created)
			workflowRepo.createTaskErr = ErrWorkflowTaskExists
			workflowRepo.taskByCode = created

			if _, err := uc.CreateLinkedWorkflowTask(context.Background(), input, 7); !errors.Is(err, ErrWorkflowTaskExists) {
				t.Fatalf("expected immutable task mismatch conflict, got %v", err)
			}
		})
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskAllowsLifecycleChangesOnReplay(t *testing.T) {
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, ConfigRevision: "yoyoosun-rev-1", BusinessRefType: "sales_order", BusinessRefID: 1001},
		node: &ProcessNodeInstance{
			ID:                20,
			ProcessInstanceID: 10,
			NodeKey:           "prepare_engineering_data",
			NodeType:          ProcessNodeTypeHumanTask,
			Attempt:           1,
			Status:            ProcessNodeStatusActive,
			Version:           3,
		},
	}
	workflowRepo := &stubWorkflowRepo{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)
	input := &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       3,
		OwnerRoleKey:          EngineeringRoleKey,
	}
	created, err := uc.CreateLinkedWorkflowTask(context.Background(), input, 7)
	if err != nil {
		t.Fatalf("create linked task fixture: %v", err)
	}
	assigneeID := 99
	created.TaskStatusKey = "blocked"
	created.AssigneeID = &assigneeID
	created.Payload = map[string]any{"runtime": "changed"}
	workflowRepo.createTaskErr = ErrWorkflowTaskExists
	workflowRepo.taskByCode = created

	if _, err := uc.CreateLinkedWorkflowTask(context.Background(), input, 7); err != nil {
		t.Fatalf("lifecycle changes must not invalidate immutable task replay, got %v", err)
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskRejectsTaskCodeCollision(t *testing.T) {
	processInstanceID := 10
	processNodeInstanceID := 20
	otherProcessInstanceID := 11
	otherProcessNodeInstanceID := 21
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: processInstanceID, ConfigRevision: "yoyoosun-rev-1", BusinessRefType: "sales_order", BusinessRefID: 1001},
		node: &ProcessNodeInstance{
			ID:                processNodeInstanceID,
			ProcessInstanceID: processInstanceID,
			NodeKey:           "prepare_engineering_data",
			NodeType:          ProcessNodeTypeHumanTask,
			Attempt:           1,
			Status:            ProcessNodeStatusActive,
			Version:           3,
		},
	}
	workflowRepo := &stubWorkflowRepo{
		createTaskErr: ErrWorkflowTaskExists,
		taskByCode: &WorkflowTask{
			ID:                    88,
			TaskCode:              "PROC-10-NODE-20-A1",
			TaskStatusKey:         "ready",
			OwnerRoleKey:          EngineeringRoleKey,
			ProcessInstanceID:     &otherProcessInstanceID,
			ProcessNodeInstanceID: &otherProcessNodeInstanceID,
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	_, err := uc.CreateLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     processInstanceID,
		ProcessNodeInstanceID: processNodeInstanceID,
		ExpectedVersion:       3,
		OwnerRoleKey:          EngineeringRoleKey,
	}, 7)
	if !errors.Is(err, ErrWorkflowTaskExists) {
		t.Fatalf("expected task_code collision, got %v", err)
	}
	if !workflowRepo.getByCodeCalled {
		t.Fatalf("expected collision path to read existing task by task_code")
	}
}

func TestProcessRuntimeUsecaseCreateLinkedWorkflowTaskRejectsDomainCommandNode(t *testing.T) {
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, ConfigRevision: "yoyoosun-rev-1", BusinessRefType: "sales_order", BusinessRefID: 1001},
		node:    &ProcessNodeInstance{ID: 20, ProcessInstanceID: 10, NodeKey: "post_inventory", NodeType: ProcessNodeTypeDomainCommand, Attempt: 1, Status: ProcessNodeStatusActive, Version: 1},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	_, err := uc.CreateLinkedWorkflowTask(context.Background(), &ProcessLinkedWorkflowTaskCreate{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       1,
		OwnerRoleKey:          WarehouseRoleKey,
	}, 7)
	if !errors.Is(err, ErrBadParam) {
		t.Fatalf("expected bad param for domain command node, got %v", err)
	}
}
