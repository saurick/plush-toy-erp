package data

import (
	"context"
	"errors"
	"fmt"
	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
	"io"
	"server/internal/biz"
	"server/internal/data/model/ent"
	"testing"
	"time"
)

func TestWorkflowHandlingChainUsesSourceRelationsAndVisibility(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "handling_chain")
	createProductionWIPRouteProcesses(t, ctx, f.client)
	testWorkflowHandlingChainRelations(t, f)
}

func TestProductionOrderPostgresHandlingChain(t *testing.T) {
	pg := openProductionOrderPGFixture(t)
	ensureProductionWIPRouteProcessesForPostgresRace(t, context.Background(), pg.client, pg.suffix)
	testWorkflowHandlingChainRelations(t, productionOrderTestFixture{uc: pg.uc, data: pg.data, client: pg.client, actorID: pg.actorID, unitID: pg.unitID, materialID: pg.materialID, productID: pg.productID, skuID: pg.skuID, salesItemID: pg.salesItemID, bomID: *pg.item.BOMHeaderID})
}

func TestWorkflowHandlingChainUsesCompletionTimeForHistory(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "chain_completion")
	repo := NewWorkflowRepo(f.data, log.NewStdLogger(io.Discard))
	create := func(code, status string, completed *time.Time) int {
		return f.client.WorkflowTask.Create().SetTaskCode(code).SetTaskGroup(biz.WorkflowFollowupTaskGroup).
			SetTaskName(code).SetSourceType("sales_order").SetSourceID(78).SetOwnerRoleKey(biz.SalesRoleKey).
			SetTaskStatusKey(status).SetNillableCompletedAt(completed).SaveX(ctx).ID
	}
	earlier := time.Unix(1795838400, 0).UTC()
	later := earlier.Add(time.Hour)
	anchor := create("check", "ready", nil)
	last := create("last", "done", &later)
	first := create("first", "rejected", &earlier)
	missing := create("old", "withdrawn", nil)
	tied := create("tied", "done", &later)
	blocked := create("blocked", "blocked", nil)
	scope := &biz.WorkflowTaskVisibilityScope{StandaloneVisibleOwnerRoleKeys: []string{biz.SalesRoleKey}}
	chain, err := repo.GetWorkflowHandlingChain(ctx, anchor, biz.WorkflowHandlingChainTaskView, scope)
	if err != nil || len(chain.Items) != 6 {
		t.Fatalf("completion chain: %v %v", chain, err)
	}
	for i, id := range []int{anchor, blocked, tied, last, first, missing} {
		if chain.Items[i].ID != id {
			t.Fatalf("unexpected order at %d: %+v", i, chain.Items)
		}
	}
	if chain.Items[0].CompletedAt != nil || chain.Items[5].CompletedAt != nil || !chain.Items[2].CompletedAt.Equal(later) {
		t.Fatalf("wrong completion time: %+v", chain.Items)
	}
}

func TestWorkflowHandlingChainKeepsFollowupPeersOnTheExactVisibleDocument(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "handling_chain_followups")
	repo := NewWorkflowRepo(f.data, log.NewStdLogger(io.Discard))
	create := func(code, group, sourceType string, sourceID int, role string) *ent.WorkflowTask {
		return f.client.WorkflowTask.Create().SetTaskCode(code).SetTaskGroup(group).SetTaskName(code).
			SetSourceType(sourceType).SetSourceID(sourceID).SetOwnerRoleKey(role).SetTaskStatusKey("ready").SaveX(ctx)
	}
	const followup = biz.WorkflowFollowupTaskGroup
	anchor := create("document-task", followup, "sales_order", 78, biz.SalesRoleKey)
	peer := create("document-peer", followup, "sales_order", 78, biz.SalesRoleKey)
	create("other-role", followup, "sales_order", 78, biz.PurchaseRoleKey)
	create("other-source", followup, "sales_order", 79, biz.SalesRoleKey)
	create("other-type", followup, "purchase_order", 78, biz.SalesRoleKey)
	create("other-group", "order_review", "sales_order", 78, biz.SalesRoleKey)
	scope := &biz.WorkflowTaskVisibilityScope{StandaloneVisibleOwnerRoleKeys: []string{biz.SalesRoleKey}}
	chain, err := repo.GetWorkflowHandlingChain(ctx, anchor.ID, biz.WorkflowHandlingChainTaskView, scope)
	if err != nil || len(chain.Items) != 2 || chain.Items[0].ID != anchor.ID || chain.Items[1].ID != peer.ID {
		t.Fatalf("unexpected follow-up task relation: %+v %v", chain, err)
	}
	chain, err = repo.GetWorkflowHandlingChain(ctx, anchor.ID, biz.WorkflowHandlingChainLinkView, scope)
	if err != nil || len(chain.Items) != 1 || chain.Items[0].ID != anchor.ID {
		t.Fatalf("forwarded link expanded the follow-up: %+v %v", chain, err)
	}
	f.client.WorkflowTaskEvent.Create().SetTaskID(anchor.ID).SetEventType("created").SaveX(ctx)
	f.client.WorkflowTaskEvent.Create().SetTaskID(peer.ID).SetEventType("created").SaveX(ctx)
	events, err := repo.ListWorkflowTaskFlowEvents(ctx, anchor.ID, 20, 0, scope)
	if err != nil || len(events) != 1 || events[0].Event.TaskID != anchor.ID {
		t.Fatalf("event history expanded to independent peer tasks: %+v %v", events, err)
	}
}

func testWorkflowHandlingChainRelations(t *testing.T, f productionOrderTestFixture) {
	t.Helper()
	ctx := context.Background()
	suffix := postgresTestSuffix()
	flow := releaseProductionWIPRoute(t, ctx, f, "MO-HANDLING-CHAIN-"+suffix, 10, false)
	line := f.client.SalesOrderItem.GetX(ctx, f.salesItemID)
	so := f.client.SalesOrder.GetX(ctx, line.SalesOrderID)
	anchor := f.client.WorkflowTask.Create().SetTaskCode("chain-sales-" + suffix).SetTaskGroup("sales_followup").SetTaskName("销售跟进").SetSourceType("sales_order").SetSourceID(so.ID).SetOwnerRoleKey("sales").SetTaskStatusKey("ready").SaveX(ctx)
	other := f.client.WorkflowTask.Create().SetTaskCode("chain-other-" + suffix).SetTaskGroup("sales_followup").SetTaskName("不相关订单").SetSourceType("sales_order").SetSourceID(so.ID + 1000).SetOwnerRoleKey("sales").SetTaskStatusKey("ready").SaveX(ctx)
	root := flow.Batches[0]
	warehouse := f.client.WorkflowTask.Create().SetTaskCode("chain-warehouse-" + suffix).SetTaskGroup("handoff_production_return").SetTaskName("仓库回货").SetSourceType("production_wip_batch").SetSourceID(root.ID).SetOwnerRoleKey("warehouse").SetTaskStatusKey("done").SaveX(ctx)
	for _, keyword := range []string{"销售跟进", "生产", "missing' OR 1=1 --"} {
		rows, err := f.client.WorkflowTask.Query().Where(workflowTaskKeywordPredicate(keyword)).All(ctx)
		if err != nil {
			t.Fatalf("task keyword %q failed: %v", keyword, err)
		}
		if keyword == "销售跟进" && (len(rows) != 1 || rows[0].ID != anchor.ID) {
			t.Fatal("task keyword failed to retain exact task identity")
		}
		if keyword == "missing' OR 1=1 --" && len(rows) != 0 {
			t.Fatal("keyword must remain a bound value")
		}
	}
	if _, err := f.client.WorkflowTask.Query().Where(workflowTaskDiscoveryPredicate(biz.WorkflowTaskDiscoveryFilter{StageKey: biz.WorkflowTaskStages()[0].Key})).All(ctx); err != nil {
		t.Fatalf("task stage filter failed: %v", err)
	}
	repo := NewWorkflowRepo(f.data, log.NewStdLogger(io.Discard))
	scope := &biz.WorkflowTaskVisibilityScope{StandaloneVisibleOwnerRoleKeys: []string{"sales"}}
	chain, err := repo.GetWorkflowHandlingChain(ctx, anchor.ID, biz.WorkflowHandlingChainOrderView, scope)
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range chain.Items {
		if item.ID == other.ID || item.ID == warehouse.ID {
			t.Fatalf("unrelated or hidden task exposed: %+v", item)
		}
	}
	if _, err = repo.GetWorkflowHandlingChain(ctx, warehouse.ID, biz.WorkflowHandlingChainTaskView, scope); !errors.Is(err, biz.ErrWorkflowTaskNotFound) {
		t.Fatalf("hidden anchor=%v", err)
	}
	if _, err = repo.GetWorkflowHandlingChain(ctx, warehouse.ID, biz.WorkflowHandlingChainOrderView, scope); !errors.Is(err, biz.ErrWorkflowTaskNotFound) {
		t.Fatalf("hidden order anchor exposed another view: %v", err)
	}
	for _, view := range []biz.WorkflowHandlingChainView{biz.WorkflowHandlingChainTaskView, biz.WorkflowHandlingChainOrderView} {
		if _, err = repo.GetWorkflowHandlingChainPage(ctx, warehouse.ID, view, scope, 100, ""); !errors.Is(err, biz.ErrWorkflowTaskNotFound) {
			t.Fatalf("%s continuation treated a hidden anchor as an empty page: %v", view, err)
		}
	}
	visibleTail, err := repo.GetWorkflowHandlingChainPage(ctx, anchor.ID, biz.WorkflowHandlingChainTaskView, scope, 100, "")
	if err != nil || len(visibleTail.Items) != 0 || visibleTail.Truncated {
		t.Fatalf("an authorized empty continuation should still succeed: %+v %v", visibleTail, err)
	}
	// A forwarded link can follow the same batch after handoff without exposing
	// the hidden original task or other work on the same order.
	quality := f.client.WorkflowTask.Create().SetTaskCode("chain-link-quality-" + suffix).SetTaskGroup("quality_followup").SetTaskName("裁片检查").SetSourceType("production_wip_batch").SetSourceID(root.ID).SetOwnerRoleKey("engineering").SetTaskStatusKey("ready").SaveX(ctx)
	engineeringScope := &biz.WorkflowTaskVisibilityScope{StandaloneVisibleOwnerRoleKeys: []string{"engineering"}}
	shared, err := repo.GetWorkflowHandlingChain(ctx, warehouse.ID, biz.WorkflowHandlingChainLinkView, engineeringScope)
	if err != nil || len(shared.Items) != 1 || shared.Items[0].ID != quality.ID {
		t.Fatalf("link must follow authorized batch task only: %+v %v", shared, err)
	}
	f.client.WorkflowTask.UpdateOneID(quality.ID).SetTaskStatusKey("done").SaveX(ctx)
	next := f.client.WorkflowTask.Create().SetTaskCode("chain-link-next-" + suffix).SetTaskGroup("quality_followup").SetTaskName("复核裁片").SetSourceType("production_wip_batch").SetSourceID(root.ID).SetOwnerRoleKey("engineering").SetTaskStatusKey("ready").SaveX(ctx)
	shared, err = repo.GetWorkflowHandlingChain(ctx, warehouse.ID, biz.WorkflowHandlingChainLinkView, engineeringScope)
	if err != nil || len(shared.Items) != 2 || shared.Items[0].ID != next.ID || shared.Items[1].Status != "done" {
		t.Fatalf("old link must reflect current task state: %+v %v", shared, err)
	}
	f.client.WorkflowTask.UpdateOneID(next.ID).SetTaskStatusKey("done").SaveX(ctx)
	qualityCurrent := f.client.WorkflowTask.Create().SetTaskCode("chain-link-handoff-" + suffix).SetTaskGroup("quality_followup").SetTaskName("品质接收裁片").SetSourceType("production_wip_batch").SetSourceID(root.ID).SetOwnerRoleKey(biz.QualityRoleKey).SetTaskStatusKey("ready").SaveX(ctx)
	shared, err = repo.GetWorkflowHandlingChain(ctx, warehouse.ID, biz.WorkflowHandlingChainLinkView, engineeringScope)
	if err != nil || len(shared.Items) != 2 || shared.Items[0].Status != "done" || shared.Items[1].Status != "done" {
		t.Fatalf("previous role must see its completed history after cross-role handoff: %+v %v", shared, err)
	}
	qualityScope := &biz.WorkflowTaskVisibilityScope{StandaloneVisibleOwnerRoleKeys: []string{biz.QualityRoleKey}}
	shared, err = repo.GetWorkflowHandlingChain(ctx, warehouse.ID, biz.WorkflowHandlingChainLinkView, qualityScope)
	if err != nil || len(shared.Items) != 1 || shared.Items[0].ID != qualityCurrent.ID || shared.Items[0].Status != "ready" {
		t.Fatalf("next role must receive its current task through the same old link: %+v %v", shared, err)
	}
	for _, hiddenID := range []int{other.ID, anchor.ID, warehouse.ID + 1000000} {
		if _, err = repo.GetWorkflowHandlingChain(ctx, hiddenID, biz.WorkflowHandlingChainLinkView, engineeringScope); !errors.Is(err, biz.ErrWorkflowTaskNotFound) {
			t.Fatalf("link must not expose unrelated or missing anchor %d: %v", hiddenID, err)
		}
	}
	privateFollowup := f.client.WorkflowTask.Create().SetTaskCode("chain-link-private-" + suffix).SetTaskGroup(biz.WorkflowFollowupTaskGroup).SetTaskName("独立跟进").SetSourceType("production_wip_batch").SetSourceID(root.ID).SetOwnerRoleKey("sales").SetTaskStatusKey("ready").SaveX(ctx)
	if _, err = repo.GetWorkflowHandlingChain(ctx, privateFollowup.ID, biz.WorkflowHandlingChainLinkView, engineeringScope); !errors.Is(err, biz.ErrWorkflowTaskNotFound) {
		t.Fatalf("independent followup must not jump to another task: %v", err)
	}
	scope.StandaloneAllowAllOwnerRoles = true
	chain, err = repo.GetWorkflowHandlingChain(ctx, anchor.ID, biz.WorkflowHandlingChainOrderView, scope)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, item := range chain.Items {
		if item.ID == warehouse.ID {
			found = true
			if item.OperationCode != biz.ProductionWIPOperationFabricProcessing || item.BatchNo != root.BatchNo {
				t.Fatalf("lost source detail: %+v", item)
			}
		}
	}
	if !found {
		t.Fatal("WIP source must link through the production line to the sales order")
	}
	focused, err := repo.GetWorkflowHandlingChain(ctx, anchor.ID, biz.WorkflowHandlingChainTaskView, scope)
	if err != nil || len(focused.Items) != 1 || focused.Items[0].ID != anchor.ID {
		t.Fatalf("task detail must not expand to the sales order: %+v %v", focused, err)
	}
	for i := 0; i < 105; i++ {
		f.client.WorkflowTask.Create().SetTaskCode(fmt.Sprintf("chain-parallel-%s-%d", suffix, i)).SetTaskGroup("sales_followup").SetTaskName("同订单其他跟进").SetSourceType("sales_order").SetSourceID(so.ID).SetOwnerRoleKey("sales").SetTaskStatusKey("ready").SaveX(ctx)
	}
	focused, err = repo.GetWorkflowHandlingChain(ctx, warehouse.ID, biz.WorkflowHandlingChainTaskView, scope)
	if err != nil || focused.Truncated || len(focused.Items) == 0 || focused.Items[0].ID != warehouse.ID {
		t.Fatalf("parallel order work must not crowd out task detail: %+v %v", focused, err)
	}
	for _, item := range focused.Items {
		if item.ID == privateFollowup.ID {
			t.Fatalf("standalone followup must not become another task's handling target: %+v", item)
		}
		if item.BatchNo != root.BatchNo {
			t.Fatalf("task detail contains unrelated work: %+v", item)
		}
	}
	order, err := repo.GetWorkflowHandlingChain(ctx, warehouse.ID, biz.WorkflowHandlingChainOrderView, scope)
	if err != nil || !order.Truncated || len(order.Items) != 100 || order.Items[0].ID != warehouse.ID {
		t.Fatalf("explicit order overview must remain bounded and retain anchor: %+v %v", order, err)
	}
	orderNext, err := repo.GetWorkflowHandlingChainPage(ctx, warehouse.ID, biz.WorkflowHandlingChainOrderView, scope, 100, order.SourceKey)
	if err != nil || orderNext.Truncated || len(orderNext.Items) < 7 {
		t.Fatalf("order overview must continue beyond the first page: %+v %v", orderNext, err)
	}
	seenOrderTasks := map[int]bool{}
	for _, page := range []*biz.WorkflowHandlingChain{order, orderNext} {
		for _, item := range page.Items {
			if seenOrderTasks[item.ID] || item.ID == other.ID {
				t.Fatalf("order paging duplicated or crossed scope: %+v", item)
			}
			seenOrderTasks[item.ID] = true
		}
	}
	uc := biz.NewWorkflowUsecase(repo)
	linkFirst, err := uc.GetHandlingChainPage(ctx, anchor.ID, biz.WorkflowHandlingChainLinkView, scope, 0, "")
	if err != nil || len(linkFirst.Items) != 100 || !linkFirst.Truncated {
		t.Fatalf("link page must remain bounded: %+v %v", linkFirst, err)
	}
	linkNext, err := uc.GetHandlingChainPage(ctx, anchor.ID, biz.WorkflowHandlingChainLinkView, scope, 100, "")
	if err != nil || len(linkNext.Items) != 6 || linkNext.Truncated {
		t.Fatalf("link must continue the same source: %+v %v", linkNext, err)
	}
	seen := map[int]bool{}
	for _, page := range []*biz.WorkflowHandlingChain{linkFirst, linkNext} {
		for _, item := range page.Items {
			if seen[item.ID] || item.ID == other.ID || item.ID == warehouse.ID {
				t.Fatalf("link paging duplicated or crossed scope: %+v", item)
			}
			seen[item.ID] = true
		}
	}

	// Every recipient opens the same link. The SQL projection must contain only
	// that recipient's current scope, even when the shared anchor is hidden.
	roleTasks := map[string]int{}
	for _, role := range []string{biz.SalesRoleKey, biz.EngineeringRoleKey, biz.PurchaseRoleKey, biz.ProductionRoleKey, biz.WarehouseRoleKey, biz.QualityRoleKey, biz.FinanceRoleKey, biz.PMCRoleKey, biz.BossRoleKey} {
		task := f.client.WorkflowTask.Create().SetTaskCode("chain-role-" + role + "-" + suffix).SetTaskGroup("role_followup").SetTaskName("岗位待办").SetSourceType(other.SourceType).SetSourceID(other.SourceID).SetOwnerRoleKey(role).SetTaskStatusKey("ready").SaveX(ctx)
		roleTasks[role] = task.ID
	}
	assertRoleScope := func(t *testing.T, roles []string, all bool) {
		t.Helper()
		result, err := repo.GetWorkflowHandlingChain(ctx, other.ID, biz.WorkflowHandlingChainLinkView, &biz.WorkflowTaskVisibilityScope{StandaloneVisibleOwnerRoleKeys: roles, StandaloneAllowAllOwnerRoles: all})
		if len(roles) == 0 && !all {
			if !errors.Is(err, biz.ErrWorkflowTaskNotFound) {
				t.Fatalf("unrelated recipient must not discover the chain: %+v %v", result, err)
			}
			return
		}
		want := map[int]bool{}
		for role, id := range roleTasks {
			allowed := all
			for _, visibleRole := range roles {
				allowed = allowed || visibleRole == role
			}
			if allowed {
				want[id] = true
				if role == biz.SalesRoleKey {
					want[other.ID] = true
				}
			}
		}
		if err != nil || len(result.Items) != len(want) {
			t.Fatalf("recipient roles=%v all=%v chain=%+v err=%v", roles, all, result, err)
		}
		for _, item := range result.Items {
			if !want[item.ID] {
				t.Fatalf("recipient received another role's task: %+v", item)
			}
			delete(want, item.ID)
		}
	}
	for role := range roleTasks {
		t.Run("shared_link_"+role, func(t *testing.T) { assertRoleScope(t, []string{role}, false) })
	}
	t.Run("shared_link_multiple_roles", func(t *testing.T) { assertRoleScope(t, []string{biz.PurchaseRoleKey, biz.FinanceRoleKey}, false) })
	t.Run("shared_link_supervision", func(t *testing.T) { assertRoleScope(t, nil, true) })
	t.Run("shared_link_no_visible_role", func(t *testing.T) { assertRoleScope(t, nil, false) })

	t.Run("failed reinspection belongs to the new decision", func(t *testing.T) {
		inspection := func(batch *ent.ProductionWIPBatch, key string) *ent.QualityInspection {
			return f.client.QualityInspection.Create().SetInspectionNo(key).SetProductionWipBatchID(batch.ID).
				SetGateCode(biz.ProductionWIPQualityGateCutPiece).SetSourceType("PRODUCTION_WIP").SetSourceID(batch.ID).
				SetInspectionType("PRODUCTION_STAGE").SetSubjectType("WIP").SetSubjectID(batch.ID).
				SetStatus("REJECTED").SetResult("REJECT").SetInspectedAt(time.Now()).SaveX(ctx)
		}
		decision := func(batch *ent.ProductionWIPBatch, inspectionID int, key, kind string) *ent.ProductionExceptionDecision {
			create := f.client.ProductionExceptionDecision.Create().SetDecisionNo(key).SetDecisionType(kind).
				SetProductionOrderID(batch.ProductionOrderID).SetProductionOrderItemID(batch.ProductionOrderItemID).
				SetProductionWipBatchID(batch.ID).SetQualityInspectionID(inspectionID).SetRequestedQuantity(batch.Quantity).
				SetReason("复核后不合格").SetIdempotencyKey(key).SetIdempotencyPayloadHash(fmt.Sprintf("%064d", inspectionID)).
				SetRequestedBy(f.actorID)
			if kind == biz.ProductionExceptionReworkOriginal {
				create.SetTargetOperationID(batch.ProductionOrderOperationID)
			}
			return create.SaveX(ctx)
		}
		newTask := func(key, group, source string, id int, role, state string) *ent.WorkflowTask {
			return f.client.WorkflowTask.Create().SetTaskCode(key).SetTaskGroup(group).SetTaskName("复核工序批次").
				SetSourceType(source).SetSourceID(id).SetOwnerRoleKey(role).SetTaskStatusKey(state).SaveX(ctx)
		}
		persistedRoot := f.client.ProductionWIPBatch.GetX(ctx, root.ID)
		firstInspection := inspection(persistedRoot, "IQC-FIRST-"+suffix)
		firstDecision := decision(persistedRoot, firstInspection.ID, "EX-FIRST-"+suffix, biz.ProductionExceptionReworkOriginal)
		reworked := f.client.ProductionWIPBatch.Create().SetBatchNo("RW-CHAIN-" + suffix).SetProductionOrderID(root.ProductionOrderID).
			SetProductionOrderItemID(root.ProductionOrderItemID).SetProductionOrderOperationID(root.ProductionOrderOperationID).
			SetSourceBatchID(root.ID).SetOriginExceptionDecisionID(firstDecision.ID).SetFlowType("REWORK").SetReworkReason("复检").
			SetQuantity(root.Quantity).SetCreatedBy(f.actorID).SetStatus(biz.ProductionWIPStatusRejected).SaveX(ctx)
		failed := inspection(reworked, "IQC-FAILED-"+suffix)
		failedTask := newTask("TASK-FAILED-"+suffix, "handoff_production_quality", "quality_inspection", failed.ID, biz.QualityRoleKey, "done")
		newDecision := decision(reworked, failed.ID, "EX-SECOND-"+suffix, biz.ProductionExceptionScrap)
		anchor := newTask("TASK-FOLLOW-"+suffix, "production_exception_execution", "production_exception_decision", newDecision.ID, biz.ProductionRoleKey, "ready")
		newTask("TASK-OLD-EX-"+suffix, "production_exception_execution", "production_exception_decision", firstDecision.ID, biz.ProductionRoleKey, "done")
		newTask("TASK-OLD-IQC-"+suffix, "handoff_production_quality", "quality_inspection", firstInspection.ID, biz.QualityRoleKey, "done")
		newTask("TASK-OTHER-IQC-"+suffix, "handoff_production_quality", "quality_inspection", failed.ID, biz.QualityRoleKey, "ready")
		roles := &biz.WorkflowTaskVisibilityScope{StandaloneVisibleOwnerRoleKeys: []string{biz.ProductionRoleKey, biz.QualityRoleKey}}
		focused, err := repo.GetWorkflowHandlingChain(ctx, anchor.ID, biz.WorkflowHandlingChainTaskView, roles)
		if err != nil || len(focused.Items) != 2 || focused.Items[0].ID != anchor.ID || focused.Items[1].ID != failedTask.ID {
			t.Fatalf("expected only the exact trigger beside the new decision: %+v %v", focused, err)
		}
		roles.StandaloneVisibleOwnerRoleKeys = []string{biz.ProductionRoleKey}
		focused, err = repo.GetWorkflowHandlingChain(ctx, anchor.ID, biz.WorkflowHandlingChainTaskView, roles)
		if err != nil || len(focused.Items) != 1 || focused.Items[0].ID != anchor.ID {
			t.Fatalf("a hidden trigger must stay outside the visible decision: %+v %v", focused, err)
		}
	})

	t.Run("order_source_selection", func(t *testing.T) {
		second := f.client.SalesOrder.Create().SetOrderNo("SO-CHAIN-SECOND-" + suffix).SetCustomerID(so.CustomerID).
			SetOrderDate(time.Now().UTC()).SetLifecycleStatus(biz.SalesOrderStatusActive).SaveX(ctx)
		line := f.client.SalesOrderItem.Create().SetSalesOrderID(second.ID).SetLineNo(1).
			SetProductID(f.productID).SetUnitID(f.unitID).SetOrderedQuantity(decimal.NewFromInt(5)).SaveX(ctx)
		f.client.ProductionOrderItem.Create().SetProductionOrderID(flow.ProductionOrderID).SetLineNo(2).
			SetProductID(f.productID).SetUnitID(f.unitID).SetPlannedQuantity(decimal.NewFromInt(5)).
			SetRouteCode(biz.ProductionWIPRoutePlushSewHandV1).SetSalesOrderItemID(line.ID).SaveX(ctx)
		shared := f.client.WorkflowTask.Create().SetTaskCode("chain-shared-order-" + suffix).SetTaskGroup("production_followup").
			SetTaskName("统筹生产").SetSourceType("production_order").SetSourceID(flow.ProductionOrderID).SetOwnerRoleKey("sales").SetTaskStatusKey("ready").SaveX(ctx)
		secondTask := f.client.WorkflowTask.Create().SetTaskCode("chain-second-order-" + suffix).SetTaskGroup("sales_followup").
			SetTaskName("第二张订单任务").SetSourceType("sales_order").SetSourceID(second.ID).SetOwnerRoleKey("sales").SetTaskStatusKey("ready").SaveX(ctx)

		choices, err := repo.GetWorkflowHandlingChain(ctx, shared.ID, biz.WorkflowHandlingChainOrderView, scope)
		if err != nil || len(choices.Sources) != 2 || choices.SourceKey != "" || len(choices.Items) != 0 || choices.Truncated {
			t.Fatalf("shared task must require one real order: %+v %v", choices, err)
		}
		orderKey := fmt.Sprintf("orders:%d", second.ID)
		selected, err := repo.GetWorkflowHandlingChainPage(ctx, shared.ID, biz.WorkflowHandlingChainOrderView, scope, 0, orderKey)
		if err != nil || selected.SourceKey != orderKey || len(selected.Items) == 0 || selected.Items[0].ID != shared.ID || len(selected.Sources) != 2 || selected.Sources[1].No != second.OrderNo {
			t.Fatalf("selection must show the actual order and retain the shared anchor: %+v %v", selected, err)
		}
		foundSecond := false
		for _, item := range selected.Items {
			if item.ID == anchor.ID || item.ID == warehouse.ID {
				t.Fatalf("selection contains a task exclusive to the other order: %+v", item)
			}
			foundSecond = foundSecond || item.ID == secondTask.ID
		}
		if !foundSecond {
			t.Fatalf("selected order task missing: %+v", selected)
		}
		if _, err := repo.GetWorkflowHandlingChainPage(ctx, shared.ID, biz.WorkflowHandlingChainOrderView, scope, 0, "orders:2147483647"); !errors.Is(err, biz.ErrWorkflowTaskNotFound) {
			t.Fatalf("unrelated order scope was accepted: %v", err)
		}

		manual := f.client.ProductionOrder.Create().SetOrderNo("MO-CHAIN-MANUAL-" + suffix).SetCreatedBy(f.actorID).SaveX(ctx)
		manualTask := f.client.WorkflowTask.Create().SetTaskCode("chain-manual-order-" + suffix).SetTaskGroup("production_followup").
			SetTaskName("手工生产单任务").SetSourceType("production_order").SetSourceID(manual.ID).SetOwnerRoleKey("sales").SetTaskStatusKey("ready").SaveX(ctx)
		manualChain, err := repo.GetWorkflowHandlingChain(ctx, manualTask.ID, biz.WorkflowHandlingChainOrderView, scope)
		if err != nil || len(manualChain.Sources) != 1 || manualChain.Sources[0].Kind != "production_order" || manualChain.Sources[0].No != manual.OrderNo ||
			len(manualChain.Items) != 1 || manualChain.Items[0].ID != manualTask.ID {
			t.Fatalf("manual production order must have its own identity and tasks: %+v %v", manualChain, err)
		}
	})
}
