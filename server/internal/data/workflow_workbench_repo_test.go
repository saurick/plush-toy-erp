package data

import (
	"context"
	"io"
	"slices"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent/enttest"

	"entgo.io/ent/dialect"
	"github.com/go-kratos/kratos/v2/log"
	_ "github.com/mattn/go-sqlite3"
)

func TestWorkflowWorkbenchReturnsExactCountsAndOnlyTheRequestedPage(t *testing.T) {
	ctx := context.Background()
	client := enttest.Open(t, dialect.SQLite, "file:workflow_workbench?mode=memory&cache=shared&_fk=1")
	defer mustCloseEntClient(t, client)
	repo := NewWorkflowRepo(&Data{postgres: client}, log.NewStdLogger(io.Discard))
	snapshotAt := time.Date(2026, 8, 9, 10, 0, 0, 0, time.UTC)
	overdue := snapshotAt.Add(-time.Hour)
	recentlyOverdue := snapshotAt.Add(-time.Minute)
	olderOverdue := snapshotAt.Add(-2 * time.Hour)
	soon := snapshotAt.Add(time.Hour)
	later := snapshotAt.Add(4 * time.Hour)

	fixtures := []struct {
		code       string
		name       string
		roleKey    string
		status     string
		sourceNo   string
		dueAt      *time.Time
		capability string
		priority   int16
	}{
		{code: "SALES-ACTION-1", name: "先处理", roleKey: biz.SalesRoleKey, status: "ready", dueAt: &soon},
		{code: "SALES-ACTION-2", name: "后处理", roleKey: biz.SalesRoleKey, status: "ready", dueAt: &later},
		{code: "SALES-APPROVAL", name: "销售审批", roleKey: biz.SalesRoleKey, status: "ready", capability: biz.PermissionWorkflowTaskApprove},
		{code: "SALES-BLOCKED", name: "销售阻塞", roleKey: biz.SalesRoleKey, status: "blocked"},
		{code: "WAREHOUSE-OVERDUE", name: "跨岗逾期", roleKey: biz.WarehouseRoleKey, status: "ready", sourceNo: "SO-FILTER-0", dueAt: &olderOverdue},
		{code: "SALES-OVERDUE", name: "本岗逾期", roleKey: biz.SalesRoleKey, status: "ready", sourceNo: "SO-FILTER-1", dueAt: &recentlyOverdue},
		{code: "SALES-OVERDUE-BLOCKED", name: "本岗逾期受阻", roleKey: biz.SalesRoleKey, status: "blocked", sourceNo: "SO-FILTER-2", dueAt: &overdue},
		{code: "SALES-URGENT", name: "本岗高优先级", roleKey: biz.SalesRoleKey, status: "ready", sourceNo: "SO-FILTER-3", dueAt: &snapshotAt, priority: 3},
		{code: "WAREHOUSE-HIDDEN", name: "跨岗常规", roleKey: biz.WarehouseRoleKey, status: "ready", dueAt: &later},
		{code: "SALES-DONE", name: "已结束", roleKey: biz.SalesRoleKey, status: "done", sourceNo: "SO-FILTER-4", dueAt: &overdue},
	}
	for index, fixture := range fixtures {
		builder := client.WorkflowTask.Create().
			SetTaskCode(fixture.code).
			SetTaskGroup("workbench-test").
			SetTaskName(fixture.name).
			SetSourceType("workbench-test").
			SetSourceID(index + 1).
			SetSourceNo(fixture.sourceNo).
			SetTaskStatusKey(fixture.status).
			SetOwnerRoleKey(fixture.roleKey).
			SetPriority(fixture.priority).
			SetPayload(map[string]any{})
		if fixture.dueAt != nil {
			builder.SetDueAt(*fixture.dueAt)
		}
		if fixture.capability != "" {
			builder.SetRequiredCapabilityKey(fixture.capability)
		}
		if _, err := builder.Save(ctx); err != nil {
			t.Fatalf("create fixture %s: %v", fixture.code, err)
		}
	}

	query := biz.WorkflowWorkbenchQuery{
		QueueKey: biz.WorkflowWorkbenchQueueActionable,
		Limit:    2,
		Offset:   0,
		VisibilityScope: &biz.WorkflowTaskVisibilityScope{
			StandaloneVisibleOwnerRoleKeys: []string{biz.SalesRoleKey},
		},
		RiskVisibilityScope: &biz.WorkflowTaskVisibilityScope{
			StandaloneAllowAllOwnerRoles: true,
		},
		ApprovalVisibilityScopes: []biz.WorkflowApprovalVisibilityScope{{
			CapabilityKey: biz.PermissionWorkflowTaskApprove,
			VisibilityScope: &biz.WorkflowTaskVisibilityScope{
				StandaloneVisibleOwnerRoleKeys: []string{biz.SalesRoleKey},
			},
		}},
		SnapshotAt: snapshotAt,
	}
	page, err := repo.GetWorkflowWorkbench(ctx, query)
	if err != nil {
		t.Fatalf("get actionable workbench: %v", err)
	}
	wantCounts := biz.WorkflowWorkbenchCounts{Actionable: 3, Risk: 5, Approval: 1}
	if page.Counts != wantCounts || page.Total != wantCounts.Actionable || len(page.Items) != 2 {
		t.Fatalf("actionable page=%#v, want counts=%#v total=3 items=2", page, wantCounts)
	}
	if page.Items[0].TaskCode != "SALES-ACTION-1" || page.Items[1].TaskCode != "SALES-ACTION-2" {
		t.Fatalf("actionable order=%v,%v", page.Items[0].TaskCode, page.Items[1].TaskCode)
	}
	sorted := query
	sorted.Sort, sorted.Limit = biz.WorkflowTaskBoardSortTimeDesc, 1
	for offset, code := range []string{"SALES-ACTION-2", "SALES-ACTION-1", "SALES-APPROVAL"} {
		sorted.Offset = offset
		result, err := repo.GetWorkflowWorkbench(ctx, sorted)
		if err != nil || result.Counts != wantCounts || len(result.Items) != 1 || result.Items[0].TaskCode != code {
			t.Fatalf("sorted workbench offset=%d want=%s result=%v err=%v", offset, code, result, err)
		}
	}

	query.QueueKey = biz.WorkflowWorkbenchQueueRisk
	query.Limit = 8
	riskPage, err := repo.GetWorkflowWorkbench(ctx, query)
	if err != nil {
		t.Fatalf("get risk workbench: %v", err)
	}
	if riskPage.Counts != wantCounts || riskPage.Total != wantCounts.Risk || len(riskPage.Items) != wantCounts.Risk || riskPage.Items[0].TaskCode != "WAREHOUSE-OVERDUE" {
		t.Fatalf("risk page=%#v", riskPage)
	}
	if want := (biz.WorkflowWorkbenchAttentionCounts{Overdue: 3, Blocked: 2}); riskPage.AttentionCounts != want {
		t.Fatalf("risk attention counts=%#v, want %#v", riskPage.AttentionCounts, want)
	}

	for _, tc := range []struct {
		name            string
		keyword         string
		attention       string
		offset          int
		restricted      bool
		total           int
		codes           []string
		attentionCounts biz.WorkflowWorkbenchAttentionCounts
	}{
		{name: "keyword alone includes high priority", keyword: "so-filter-3", total: 1, codes: []string{"SALES-URGENT"}},
		{
			name: "blocked alone also includes tasks without a deadline", attention: biz.WorkflowTaskAttentionBlocked,
			offset: 1, total: 2, codes: []string{"SALES-BLOCKED"}, attentionCounts: biz.WorkflowWorkbenchAttentionCounts{Overdue: 3, Blocked: 2},
		},
		{
			name: "overdue at page two after filtering and sorting", keyword: "so-filter", attention: biz.WorkflowTaskAttentionOverdue,
			offset: 1, total: 3, codes: []string{"SALES-OVERDUE-BLOCKED"}, attentionCounts: biz.WorkflowWorkbenchAttentionCounts{Overdue: 3, Blocked: 1},
		},
		{
			name: "blocked in the same keyword range", keyword: "so-filter", attention: biz.WorkflowTaskAttentionBlocked,
			total: 1, codes: []string{"SALES-OVERDUE-BLOCKED"}, attentionCounts: biz.WorkflowWorkbenchAttentionCounts{Overdue: 3, Blocked: 1},
		},
		{
			name: "same query in a restricted role", keyword: "so-filter", attention: biz.WorkflowTaskAttentionOverdue,
			offset: 1, restricted: true, total: 2, codes: []string{"SALES-OVERDUE-BLOCKED"}, attentionCounts: biz.WorkflowWorkbenchAttentionCounts{Overdue: 2, Blocked: 1},
		},
		{
			name: "combined filter excludes a matching but unblocked task", keyword: "so-filter-1", attention: biz.WorkflowTaskAttentionBlocked,
			attentionCounts: biz.WorkflowWorkbenchAttentionCounts{Overdue: 1},
		},
		{name: "no matches return zero totals", keyword: "does-not-match"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			filtered := query
			filtered.Keyword, filtered.Attention, filtered.Offset = tc.keyword, tc.attention, tc.offset
			filtered.Limit, filtered.Sort = 1, biz.WorkflowTaskBoardSortTimeDesc
			expectedCounts := wantCounts
			if tc.restricted {
				filtered.RiskVisibilityScope = query.VisibilityScope
				expectedCounts.Risk--
			}
			page, err := repo.GetWorkflowWorkbench(ctx, filtered)
			if err != nil {
				t.Fatal(err)
			}
			codes := make([]string, 0, len(page.Items))
			for _, item := range page.Items {
				codes = append(codes, item.TaskCode)
			}
			if page.Total != tc.total || page.Counts != expectedCounts || !slices.Equal(codes, tc.codes) {
				t.Fatalf("risk total=%d counts=%#v items=%v, want total=%d counts=%#v items=%v", page.Total, page.Counts, codes, tc.total, expectedCounts, tc.codes)
			}
			if page.AttentionCounts != tc.attentionCounts {
				t.Fatalf("risk attention counts=%#v, want %#v", page.AttentionCounts, tc.attentionCounts)
			}
		})
	}

	query.QueueKey = biz.WorkflowWorkbenchQueueApproval
	approvalPage, err := repo.GetWorkflowWorkbench(ctx, query)
	if err != nil {
		t.Fatalf("get approval workbench: %v", err)
	}
	if approvalPage.Counts != wantCounts || approvalPage.Total != 1 || len(approvalPage.Items) != 1 || approvalPage.Items[0].TaskCode != "SALES-APPROVAL" {
		t.Fatalf("approval page=%#v", approvalPage)
	}
}
