package data

import (
	"context"
	"fmt"
	"io"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent/enttest"

	"entgo.io/ent/dialect"
	"github.com/go-kratos/kratos/v2/log"
	_ "github.com/mattn/go-sqlite3"
)

func TestWorkflowTaskRouteParity(t *testing.T) {
	ctx := context.Background()
	client := enttest.Open(t, dialect.SQLite, "file:task_route?mode=memory&cache=shared&_fk=1")
	defer mustCloseEntClient(t, client)
	repo := NewWorkflowRepo(&Data{postgres: client}, log.NewStdLogger(io.Discard))
	now := time.Now()
	for i, group := range []string{"shipment_release", "finished_goods_qc", "order_approval", "engineering_material_revision", "business_followup", "order_approval"} {
		owner := biz.SalesRoleKey
		if i == 5 {
			owner = biz.WarehouseRoleKey
		}
		client.WorkflowTask.Create().SetTaskCode(fmt.Sprintf("ROUTE-%d", i)).SetTaskName("路线核对").SetTaskGroup(group).SetOwnerRoleKey(owner).SetSourceType("sales_order").SetSourceID(i + 1).SetTaskStatusKey("blocked").SetPayload(map[string]any{}).SaveX(ctx)
	}
	scope := &biz.WorkflowTaskVisibilityScope{StandaloneVisibleOwnerRoleKeys: []string{biz.SalesRoleKey}}
	for key, total := range map[string]int{"mainline": 2, "blocking_branch": 1, "exception_route": 1, "non_blocking_branch": 1, "": 5} {
		filter := biz.WorkflowTaskDiscoveryFilter{RouteRole: key}
		if !biz.ValidWorkflowTaskDiscoveryFilter(filter) {
			t.Fatalf("invalid role %s", key)
		}
		board, err := repo.GetWorkflowTaskBoard(ctx, biz.WorkflowTaskBoardQuery{WorkflowTaskDiscoveryFilter: filter, OwnerRoleKey: biz.SalesRoleKey, LaneKey: "all", Limit: 1, SnapshotAt: now})
		if err != nil {
			t.Fatal(err)
		}
		mobile, err := repo.ListWorkflowRoleTaskView(ctx, biz.WorkflowRoleTaskViewQuery{WorkflowTaskDiscoveryFilter: filter, RoleKey: biz.SalesRoleKey, ViewKey: biz.WorkflowRoleTaskViewTodo, Limit: 1, IncludeCounts: true, SnapshotAt: now})
		if err != nil {
			t.Fatal(err)
		}
		risk, err := repo.GetWorkflowWorkbench(ctx, biz.WorkflowWorkbenchQuery{QueueKey: biz.WorkflowWorkbenchQueueRisk, RouteRole: key, RiskVisibilityScope: scope, VisibilityScope: scope, Limit: 1, SnapshotAt: now})
		if err != nil {
			t.Fatal(err)
		}
		if board.Total != total || mobile.Counts.Todo != total || mobile.Counts.Blocked != total || mobile.StatusCounts["blocked"] != total || risk.Total != total || risk.AttentionCounts.Blocked != total || risk.Counts.Risk != 5 || len(mobile.Items) != 1 || len(board.Lanes[0].Tasks) != 1 {
			t.Fatalf("%s board=%d mobile=%+v statuses=%v risk=%d/%d", key, board.Total, mobile.Counts, mobile.StatusCounts, risk.Total, risk.Counts.Risk)
		}
	}
	if biz.ValidWorkflowTaskDiscoveryFilter(biz.WorkflowTaskDiscoveryFilter{RouteRole: "all"}) {
		t.Fatal("all must be omitted")
	}
}
