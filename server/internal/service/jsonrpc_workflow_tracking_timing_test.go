package service

import (
	"testing"
	"time"

	"server/internal/biz"
)

func TestWorkflowTrackingActiveNodeTimes(t *testing.T) {
	now := time.Unix(1790384520, 0)
	start := now.Add(-37 * time.Hour)
	entry := &biz.WorkflowTrackingEntry{
		Ref:      biz.WorkflowTrackingRef{Kind: "process", ID: 1},
		Instance: &biz.ProcessInstance{StartedAt: start.Add(-time.Hour), UpdatedAt: now},
		Nodes: []*biz.ProcessNodeInstance{
			{ID: 1, Status: biz.ProcessNodeStatusCompleted, StartedAt: &start},
			{ID: 2, Status: biz.ProcessNodeStatusActive, StartedAt: &start},
			{ID: 3, Status: biz.ProcessNodeStatusBlocked},
		},
	}
	summary := workflowTrackingSummary(entry, now)
	nodes := summary["current_nodes"].([]any)
	if summary["snapshot_at"] != now.Unix() || len(nodes) != 2 || len(summary["current_tasks"].([]any)) != 0 {
		t.Fatal("active nodes without tasks must remain visible")
	}
	active, blocked := nodes[0].(map[string]any), nodes[1].(map[string]any)
	if active["id"] != 2 || active["started_at"] != start.Unix() || blocked["id"] != 3 || blocked["started_at"] != nil {
		t.Fatal("never substitute process creation or last activity for an unknown node start")
	}
}
