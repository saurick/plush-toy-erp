package biz

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestProcessRuntimeUsecaseWakeProcessWaitEventNodeCompletesAndAdvances(t *testing.T) {
	processID := 10
	nodeID := 20
	endNodeID := 21
	eventKey := "engineering.package.published"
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
				NodeKey:           "wait_engineering_package",
				NodeType:          ProcessNodeTypeWaitEvent,
				Status:            ProcessNodeStatusActive,
				Version:           3,
				PolicySnapshot: map[string]any{
					"event_key": eventKey,
				},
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
	workflowRepo := &stubWorkflowRepo{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	node, err := uc.WakeProcessWaitEventNode(context.Background(), &ProcessWaitEventWakeup{
		ProcessInstanceID:     processID,
		ProcessNodeInstanceID: nodeID,
		ExpectedVersion:       3,
		EventKey:              eventKey,
		IdempotencyKey:        "process:10:node:20:engineering.package.published",
	}, 7)
	if err != nil {
		t.Fatalf("expected wait_event wakeup, got %v", err)
	}
	if node.Status != ProcessNodeStatusCompleted || node.Outcome == nil || *node.Outcome != eventKey {
		t.Fatalf("expected completed wait_event with event outcome, got %#v", node)
	}
	if len(processRepo.completedNodes) < 1 || processRepo.completedNodes[0].ID != nodeID || processRepo.completedNodes[0].ExpectedVersion != 3 {
		t.Fatalf("expected wait_event node completed with version guard, got %#v", processRepo.completedNodes)
	}
	if processRepo.activatedNode == nil || processRepo.activatedNode.ID != endNodeID {
		t.Fatalf("expected adjacent end node activation, got %#v", processRepo.activatedNode)
	}
	if len(processRepo.completedNodes) != 2 || processRepo.completedNodes[1].ID != endNodeID {
		t.Fatalf("expected end node completed after wait_event, got %#v", processRepo.completedNodes)
	}
	if processRepo.completedProcess == nil || processRepo.completedProcess.ID != processID {
		t.Fatalf("expected process completed after wait_event end, got %#v", processRepo.completedProcess)
	}
	if workflowRepo.createTaskInput != nil {
		t.Fatalf("wait_event wakeup must not create a workflow task")
	}
}

func TestProcessRuntimeUsecaseWakeProcessWaitEventNodeRejectsEventMismatch(t *testing.T) {
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{ID: 10, BusinessRefType: "sales_order", BusinessRefID: 1001, ConfigRevision: "yoyoosun-rev-1"},
		node: &ProcessNodeInstance{
			ID:                20,
			ProcessInstanceID: 10,
			NodeKey:           "wait_engineering_package",
			NodeType:          ProcessNodeTypeWaitEvent,
			Status:            ProcessNodeStatusActive,
			Version:           3,
			PolicySnapshot: map[string]any{
				"event_key": "engineering.package.published",
			},
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	_, err := uc.WakeProcessWaitEventNode(context.Background(), &ProcessWaitEventWakeup{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       3,
		EventKey:              "inventory.posted",
		IdempotencyKey:        "process:10:node:20:bad-event",
	}, 7)
	if !errors.Is(err, ErrBadParam) {
		t.Fatalf("expected bad param for wait_event mismatch, got %v", err)
	}
	if processRepo.completedNode != nil {
		t.Fatalf("mismatched event must not complete wait_event node")
	}
}

func TestProcessRuntimeUsecaseBlockProcessNodeInstanceBlocksNodeAndProcess(t *testing.T) {
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              10,
			Status:          ProcessStatusActive,
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
			ConfigRevision:  "yoyoosun-rev-1",
		},
		node: &ProcessNodeInstance{
			ID:                20,
			ProcessInstanceID: 10,
			NodeKey:           "prepare_engineering_data",
			NodeType:          ProcessNodeTypeHumanTask,
			Status:            ProcessNodeStatusActive,
			Version:           3,
		},
	}
	workflowRepo := &stubWorkflowRepo{}
	uc := NewProcessRuntimeUsecase(processRepo, workflowRepo)

	blockedNode, err := uc.BlockProcessNodeInstance(context.Background(), &ProcessNodeInstanceBlock{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       3,
		Reason:                " 样衣资料缺失 ",
	}, 7)
	if err != nil {
		t.Fatalf("expected process node block, got %v", err)
	}
	if blockedNode.Status != ProcessNodeStatusBlocked || blockedNode.Outcome == nil || *blockedNode.Outcome != "blocked" {
		t.Fatalf("expected blocked node outcome, got %#v", blockedNode)
	}
	if processRepo.blockedNode == nil || processRepo.blockedNode.BlockKind != ProcessBlockKindManual ||
		processRepo.blockedNode.ReasonCode != "process_node_blocked" || processRepo.blockedNode.Reason != "样衣资料缺失" ||
		processRepo.blockedNode.Outcome != "blocked" {
		t.Fatalf("expected normalized block input, got %#v", processRepo.blockedNode)
	}
	if processRepo.blockedProcess == nil || processRepo.blockedProcess.ID != 10 {
		t.Fatalf("expected process instance blocked, got %#v", processRepo.blockedProcess)
	}
	if processRepo.completedNode != nil || processRepo.activatedNode != nil || workflowRepo.createTaskInput != nil {
		t.Fatalf("blocked path must not complete, advance, or create workflow tasks")
	}
}

func TestProcessRuntimeUsecaseEscalateDueProcessNodeBlocksOverdueNode(t *testing.T) {
	dueAt := time.Date(2026, 6, 30, 9, 0, 0, 0, time.UTC)
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              10,
			Status:          ProcessStatusActive,
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
			ConfigRevision:  "yoyoosun-rev-1",
		},
		node: &ProcessNodeInstance{
			ID:                20,
			ProcessInstanceID: 10,
			NodeKey:           "prepare_engineering_data",
			NodeType:          ProcessNodeTypeHumanTask,
			Status:            ProcessNodeStatusActive,
			Version:           4,
			DueAt:             &dueAt,
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	blockedNode, err := uc.EscalateDueProcessNode(context.Background(), &ProcessNodeDueAtEscalation{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       4,
		Now:                   dueAt.Add(time.Minute),
	}, 7)
	if err != nil {
		t.Fatalf("expected due_at escalation, got %v", err)
	}
	if blockedNode.Status != ProcessNodeStatusBlocked || blockedNode.Outcome == nil || *blockedNode.Outcome != "due_at_overdue" {
		t.Fatalf("expected due_at overdue blocked node, got %#v", blockedNode)
	}
	if processRepo.blockedNode == nil || processRepo.blockedNode.Reason != "due_at reached" || processRepo.blockedNode.Outcome != "due_at_overdue" {
		t.Fatalf("expected due_at block input, got %#v", processRepo.blockedNode)
	}
	if processRepo.blockedProcess == nil || processRepo.blockedProcess.ID != 10 {
		t.Fatalf("expected process blocked by due_at escalation, got %#v", processRepo.blockedProcess)
	}
}

func TestProcessRuntimeUsecaseEscalateDueProcessNodeRejectsBeforeDueAt(t *testing.T) {
	dueAt := time.Date(2026, 6, 30, 9, 0, 0, 0, time.UTC)
	processRepo := &memProcessRuntimeRepo{
		process: &ProcessInstance{
			ID:              10,
			Status:          ProcessStatusActive,
			BusinessRefType: "sales_order",
			BusinessRefID:   1001,
			ConfigRevision:  "yoyoosun-rev-1",
		},
		node: &ProcessNodeInstance{
			ID:                20,
			ProcessInstanceID: 10,
			NodeKey:           "prepare_engineering_data",
			NodeType:          ProcessNodeTypeHumanTask,
			Status:            ProcessNodeStatusActive,
			Version:           4,
			DueAt:             &dueAt,
		},
	}
	uc := NewProcessRuntimeUsecase(processRepo, &stubWorkflowRepo{})

	_, err := uc.EscalateDueProcessNode(context.Background(), &ProcessNodeDueAtEscalation{
		ProcessInstanceID:     10,
		ProcessNodeInstanceID: 20,
		ExpectedVersion:       4,
		Now:                   dueAt.Add(-time.Minute),
	}, 7)
	if !errors.Is(err, ErrProcessNodeDueAtNotReached) {
		t.Fatalf("expected due_at not reached error, got %v", err)
	}
	if processRepo.blockedNode != nil || processRepo.blockedProcess != nil {
		t.Fatalf("not-yet-due node must not be blocked")
	}
}
