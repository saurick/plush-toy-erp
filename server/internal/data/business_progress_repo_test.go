package data

import (
	"context"
	"github.com/go-kratos/kratos/v2/log"
	"io"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/shopspring/decimal"
	"server/internal/biz"
	"server/internal/data/model/ent"
)

func TestBusinessProgressDeliveryLinesUsePostedFactsAndParentScope(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "progress_delivery_lines")
	now := time.Date(2026, 11, 15, 4, 0, 0, 0, time.UTC)
	so := f.client.SalesOrder.Query().OnlyX(ctx)
	f.client.SalesOrder.UpdateOneID(so.ID).SetLifecycleStatus("active").SetPlannedDeliveryDate(now.AddDate(0, 0, -2)).SaveX(ctx)
	f.client.SalesOrderItem.UpdateOneID(f.salesItemID).SetProductNameSnapshot("交付小熊").SaveX(ctx)
	unit := f.client.Unit.Create().SetCode("SET-DELIVERY").SetName("套").SaveX(ctx)
	rabbit := f.client.SalesOrderItem.Create().SetSalesOrderID(so.ID).SetLineNo(2).SetProductID(f.productID).
		SetProductNameSnapshot("交付挂兔").SetCustomerProductNo("RABBIT-02").SetUnitID(unit.ID).SetOrderedQuantity(decimal.NewFromInt(8)).
		SetPlannedDeliveryDate(now.AddDate(0, 0, 3)).SaveX(ctx)
	closed := f.client.SalesOrder.Create().SetOrderNo("SO-PROGRESS-CLOSED").SetCustomerID(so.CustomerID).SetOrderDate(now).
		SetLifecycleStatus("closed").SetPlannedDeliveryDate(now.AddDate(0, 0, -4)).SaveX(ctx)
	f.client.SalesOrderItem.Create().SetSalesOrderID(closed.ID).SetLineNo(1).SetProductID(f.productID).
		SetUnitID(f.unitID).SetOrderedQuantity(decimal.NewFromInt(8)).SaveX(ctx)
	w := createTestProductWarehouse(t, ctx, f.client, "DELIVERY-LINES-WH")
	for _, ship := range []struct {
		no, status string
		item, unit int
		quantity   int64
	}{
		{"LINE-POSTED", "SHIPPED", f.salesItemID, f.unitID, 6},
		{"LINE-CANCELED", "CANCELLED", f.salesItemID, f.unitID, 19},
		{"LINE-COMPLETE", "SHIPPED", rabbit.ID, unit.ID, 8},
	} {
		header := f.client.Shipment.Create().SetShipmentNo(ship.no).SetSalesOrderID(so.ID).
			SetStatus(ship.status).SetIdempotencyKey(ship.no).SaveX(ctx)
		f.client.ShipmentItem.Create().SetShipmentID(header.ID).SetSalesOrderItemID(ship.item).
			SetProductID(f.productID).SetWarehouseID(w.ID).SetUnitID(ship.unit).SetQuantity(decimal.NewFromInt(ship.quantity)).SaveX(ctx)
	}
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	q := biz.BusinessProgressQuery{View: "orders", Display: "lines", SnapshotAt: now, Limit: 1,
		Access: biz.BusinessProgressAccess{Sales: true}, ID: so.ID, CustomerID: so.CustomerID}
	read := func(query biz.BusinessProgressQuery) *biz.BusinessProgressBoard {
		t.Helper()
		result, err := uc.List(ctx, query)
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	fullOrder := q
	fullOrder.Display = ""
	orderPage := read(fullOrder)
	if len(orderPage.Rows) != 1 || orderPage.Rows[0].DeliveredLineCount == nil || *orderPage.Rows[0].DeliveredLineCount != 1 || orderPage.Rows[0].ProductCount != 2 || orderPage.Rows[0].ShippedQuantity != nil {
		t.Fatalf("mixed units must retain actual line completion: %+v", orderPage.Rows)
	}
	first := read(q)
	if first.Total != 2 || first.Counts.Overdue != 1 || first.Counts.Delivery.Delivered != 1 || len(first.Rows) != 1 {
		t.Fatalf("counts must precede pagination and keep the shipped sibling: %+v", first)
	}
	row := first.Rows[0]
	for _, field := range []string{biz.BusinessProgressSortDueDate, biz.BusinessProgressSortProduct, biz.BusinessProgressSortOrderNo, biz.BusinessProgressSortRemaining} {
		ordered := q
		ordered.SortBy, ordered.SortDirection = field, "desc"
		firstID, secondID := rabbit.ID, f.salesItemID
		if field == biz.BusinessProgressSortOrderNo || field == biz.BusinessProgressSortRemaining {
			firstID, secondID = f.salesItemID, rabbit.ID
		}
		for offset, want := range []int{firstID, secondID} {
			ordered.Offset = offset
			got := read(ordered)
			if got.Total != first.Total || len(got.Rows) != 1 || got.Rows[0].ID != want {
				t.Fatalf("line sort=%s offset=%d want=%d rows=%+v", field, offset, want, got.Rows)
			}
		}
	}
	if row.Line == nil || row.Line.OrderID != so.ID || row.Line.DeliveryStatus != "overdue" ||
		row.DueDate != "2026-11-13" || row.ShippedQuantity == nil || *row.ShippedQuantity != "6" ||
		row.Line.RemainingQuantity == nil || *row.Line.RemainingQuantity != "14" {
		t.Fatalf("unexpected partial shipment: %+v line=%+v", row, row.Line)
	}
	q.Offset = 1
	second := read(q)
	if len(second.Rows) != 1 || second.Rows[0].ID != rabbit.ID || second.Rows[0].Unit != "套" || second.Rows[0].DueDate != "2026-11-18" {
		t.Fatalf("line date and unit must stay independent: %+v", second.Rows)
	}
	q.Offset, q.DateFrom, q.DateTo = 0, "2026-11-17", "2026-11-19"
	dateFiltered := read(q)
	if dateFiltered.Total != 1 || len(dateFiltered.Rows) != 1 || dateFiltered.Rows[0].ID != rabbit.ID {
		t.Fatalf("date range must use the line delivery date: %+v", dateFiltered)
	}
	q.DateFrom, q.DateTo, q.Keyword = "", "", "RABBIT-02"
	found := read(q)
	if found.Total != 1 || len(found.Rows) != 1 || found.Rows[0].ID != rabbit.ID {
		t.Fatalf("search must match the selected line, not sibling lines: %+v", found)
	}
	q.Keyword, q.ID, q.Scope, q.DeliveryStatus = "", 0, "all", "closed"
	history := read(q)
	if history.Total != 1 || len(history.Rows) != 1 || history.Rows[0].Line.OrderID != closed.ID || history.Counts.Overdue != 1 {
		t.Fatalf("closed and unfulfilled is separate from the overdue filter: %+v", history)
	}
	bad := f.client.Shipment.Create().SetShipmentNo("LINE-UNKNOWN").SetSalesOrderID(so.ID).SetStatus("SHIPPED").SetIdempotencyKey("LINE-UNKNOWN").SaveX(ctx)
	f.client.ShipmentItem.Create().SetShipmentID(bad.ID).SetProductID(f.productID).SetWarehouseID(w.ID).
		SetUnitID(f.unitID).SetQuantity(decimal.NewFromInt(1)).SaveX(ctx)
	q.ID, q.DeliveryStatus = so.ID, "unknown"
	unknown := read(q)
	if unknown.Total != 2 || len(unknown.Rows) != 1 || unknown.Rows[0].ShippedQuantity != nil || unknown.Rows[0].Line.RemainingQuantity != nil {
		t.Fatalf("missing shipment linkage must never read as zero: %+v", unknown)
	}
}

func TestBusinessProgressBlockedPriorityBeforePaginationRespectsVisibility(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "progress_priority")
	now := time.Date(2026, 10, 16, 4, 0, 0, 0, time.UTC)
	overdue := f.client.SalesOrder.Query().OnlyX(ctx)
	f.client.SalesOrder.UpdateOneID(overdue.ID).SetLifecycleStatus("active").SetPlannedDeliveryDate(now.AddDate(0, 0, -2)).SaveX(ctx)
	future := f.client.SalesOrder.Create().SetOrderNo("SO-PRIORITY-FUTURE").SetCustomerID(overdue.CustomerID).SetOrderDate(now).SetLifecycleStatus("active").SetPlannedDeliveryDate(now.AddDate(0, 0, 3)).SaveX(ctx)
	f.client.SalesOrderItem.Create().SetSalesOrderID(future.ID).SetLineNo(1).SetProductID(f.productID).SetUnitID(f.unitID).SetOrderedQuantity(decimal.NewFromInt(8)).SaveX(ctx)
	f.client.WorkflowTask.Create().SetTaskCode("priority-visible").SetTaskName("面料待确认").SetTaskGroup("test").SetSourceType("sales_order").SetSourceID(future.ID).SetTaskStatusKey("blocked").SetOwnerRoleKey("pmc").SaveX(ctx)
	f.client.WorkflowTask.Create().SetTaskCode("priority-hidden").SetTaskName("隐藏任务").SetTaskGroup("test").SetSourceType("sales_order").SetSourceID(overdue.ID).SetTaskStatusKey("blocked").SetOwnerRoleKey("finance").SaveX(ctx)
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	q := biz.BusinessProgressQuery{View: "orders", Limit: 1, SnapshotAt: now, Access: biz.BusinessProgressAccess{Sales: true, Tasks: true}, TaskVisibility: &biz.WorkflowTaskVisibilityScope{StandaloneVisibleOwnerRoleKeys: []string{"pmc"}}}
	first, err := uc.List(ctx, q)
	if err != nil || len(first.Rows) != 1 || first.Rows[0].ID != future.ID || !first.Rows[0].Blocked {
		t.Fatalf("blocked future order must precede the unblocked overdue order: %+v %v", first, err)
	}
	q.Offset = 1
	second, err := uc.List(ctx, q)
	if err != nil || len(second.Rows) != 1 || second.Rows[0].ID != overdue.ID || second.Rows[0].Blocked {
		t.Fatalf("pagination must keep priority and hide inaccessible tasks: %+v %v", second, err)
	}
	undated := f.client.SalesOrder.Create().SetOrderNo("SO-UNDATED").SetCustomerID(overdue.CustomerID).SetOrderDate(now).SetLifecycleStatus("active").SaveX(ctx)
	for direction, ids := range map[string][]int{"asc": {overdue.ID, future.ID, undated.ID}, "desc": {future.ID, overdue.ID, undated.ID}} {
		sorted := q
		sorted.SortBy, sorted.SortDirection = biz.BusinessProgressSortDueDate, direction
		for offset, want := range ids {
			sorted.Offset = offset
			board, err := uc.List(ctx, sorted)
			if err != nil || board.Total != len(ids) || board.Counts.Blocked != 1 || len(board.Rows) != 1 || board.Rows[0].ID != want {
				t.Fatalf("direction=%s offset=%d want=%d board=%v err=%v", direction, offset, want, board, err)
			}
		}
	}
	q.Offset, q.Access.Tasks, q.TaskVisibility = 0, false, nil
	withoutTasks, err := uc.List(ctx, q)
	if err != nil || len(withoutTasks.Rows) != 1 || withoutTasks.Rows[0].ID != overdue.ID || withoutTasks.Counts.Blocked != 0 {
		t.Fatalf("task-free view must use dates without disclosing task priority: %+v %v", withoutTasks, err)
	}
}

func TestBusinessProgressMaterialTaskUsesRequirementLine(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "progress_material_task", func(ctx context.Context, client *ent.Client, unitID, bomID int) {
		material := createTestMaterial(t, ctx, client, unitID, "PROGRESS-SECOND-MATERIAL")
		client.BOMItem.Create().SetBomHeaderID(bomID).SetMaterialID(material.ID).SetQuantity(decimal.NewFromInt(1)).SetUnitID(unitID).SetLossRate(decimal.Zero).SaveX(ctx)
	})
	createProductionWIPRouteProcesses(t, ctx, f.client)
	flow := releaseProductionWIPRoute(t, ctx, f, "MO-MATERIAL-TASK", 10, false)
	other := f.client.ProductionOrder.Create().SetOrderNo("MO-UNRELATED").SetCreatedBy(f.actorID).SaveX(ctx)
	otherLine := f.client.ProductionOrderItem.Create().SetRouteCode(biz.ProductionWIPRoutePlushSewHandV1).SetProductionOrderID(other.ID).SetLineNo(1).SetProductID(f.productID).SetUnitID(f.unitID).SetPlannedQuantity(decimal.NewFromInt(10)).SaveX(ctx)
	var requirementID int
	for _, requirement := range flow.MaterialRequirements {
		if requirement.ID == otherLine.ID {
			requirementID = requirement.ID
		}
	}
	if requirementID == 0 {
		t.Fatal("fixture must cover a material requirement ID colliding with another order item ID")
	}
	warehouse := createTestProductWarehouse(t, ctx, f.client, "PROGRESS-MATERIAL-WH")
	fact := f.client.ProductionFact.Create().SetFactNo("PROGRESS-MATERIAL-ISSUE").SetFactType("MATERIAL_ISSUE").SetSubjectType("MATERIAL").SetSubjectID(f.materialID).SetWarehouseID(warehouse.ID).SetUnitID(f.unitID).SetQuantity(decimal.NewFromInt(1)).SetSourceType("PRODUCTION_ORDER").SetSourceID(flow.ProductionOrderID).SetSourceLineID(requirementID).SetIdempotencyKey("progress-material-issue").SaveX(ctx)
	task := f.client.WorkflowTask.Create().SetTaskCode("PROGRESS-MATERIAL-TASK").SetTaskName("核对领料").SetTaskGroup("production_material_issue").SetSourceType("production-progress").SetSourceID(fact.ID).SetOwnerRoleKey("pmc").SetTaskStatusKey("ready").SaveX(ctx)
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	q := biz.BusinessProgressQuery{View: "production", ID: flow.ProductionOrderID, Access: biz.BusinessProgressAccess{Production: true, Tasks: true}, TaskVisibility: &biz.WorkflowTaskVisibilityScope{StandaloneAllowAllOwnerRoles: true}}
	detail, err := uc.Detail(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, record := range detail.Sections.Tasks {
		found = found || record.ID == task.ID
	}
	if !found {
		t.Fatal("material issue task must follow its material requirement to the owning production item")
	}
	q.ID = other.ID
	detail, err = uc.Detail(ctx, q)
	if err != nil || len(detail.Sections.Tasks) != 0 {
		t.Fatalf("unrelated order must not inherit material task: %+v %v", detail, err)
	}
}

func TestBusinessProgressPaginationFactsAndVisibility(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "progress_board")
	now := time.Date(2026, 9, 23, 4, 0, 0, 0, time.UTC)
	so := f.client.SalesOrder.Query().OnlyX(ctx)
	f.client.SalesOrder.UpdateOneID(so.ID).SetPlannedDeliveryDate(now.AddDate(0, 0, -2)).SetSalesOwner("业务小陈").SaveX(ctx)
	f.client.SalesOrderItem.UpdateOneID(f.salesItemID).SetProductNameSnapshot("进度小熊").SaveX(ctx)
	customer := createSalesOrderTestCustomer(t, ctx, f.client, "ProgressOther", true)
	second := f.client.SalesOrder.Create().SetOrderNo("SO-SECOND").SetCustomerID(customer.ID).SetOrderDate(now).SetLifecycleStatus("active").SetPlannedDeliveryDate(now.AddDate(0, 0, 2)).SaveX(ctx)
	f.client.SalesOrderItem.Create().SetSalesOrderID(second.ID).SetLineNo(1).SetProductID(f.productID).SetUnitID(f.unitID).SetOrderedQuantity(decimal.NewFromInt(8)).SaveX(ctx)
	warehouse := createTestProductWarehouse(t, ctx, f.client, "PROGRESS-WH")
	shipment := f.client.Shipment.Create().SetShipmentNo("SHIP-POSTED").SetSalesOrderID(so.ID).SetStatus("SHIPPED").SetIdempotencyKey("progress-shipment").SaveX(ctx)
	f.client.ShipmentItem.Create().SetShipmentID(shipment.ID).SetSalesOrderItemID(f.salesItemID).SetProductID(f.productID).SetWarehouseID(warehouse.ID).SetUnitID(f.unitID).SetQuantity(decimal.NewFromInt(6)).SaveX(ctx)
	cancelled := f.client.Shipment.Create().SetShipmentNo("SHIP-CANCELLED").SetSalesOrderID(so.ID).SetStatus("CANCELLED").SetIdempotencyKey("progress-cancelled").SaveX(ctx)
	f.client.ShipmentItem.Create().SetShipmentID(cancelled.ID).SetSalesOrderItemID(f.salesItemID).SetProductID(f.productID).SetWarehouseID(warehouse.ID).SetUnitID(f.unitID).SetQuantity(decimal.NewFromInt(9)).SaveX(ctx)
	f.client.WorkflowTask.Create().SetTaskCode("progress-visible").SetTaskName("面料待确认").SetTaskGroup("test").SetSourceType("sales_order").SetSourceID(so.ID).SetTaskStatusKey("blocked").SetOwnerRoleKey("pmc").SetBlockedReason("需确认交期").SaveX(ctx)
	f.client.WorkflowTask.Create().SetTaskCode("progress-hidden").SetTaskName("隐藏任务").SetTaskGroup("test").SetSourceType("sales_order").SetSourceID(second.ID).SetTaskStatusKey("blocked").SetOwnerRoleKey("finance").SaveX(ctx)
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	q := biz.BusinessProgressQuery{View: "orders", Limit: 1, SnapshotAt: now, Access: biz.BusinessProgressAccess{Sales: true, Production: true, Tasks: true}, TaskVisibility: &biz.WorkflowTaskVisibilityScope{StandaloneVisibleOwnerRoleKeys: []string{"pmc"}}}
	board, err := uc.List(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	if board.Total != 2 || board.Counts.Overdue != 1 || board.Counts.DueSoon != 1 || board.Counts.Blocked != 1 || len(board.Rows) != 1 {
		t.Fatalf("counts=%+v rows=%+v", board.Counts, board.Rows)
	}
	row := board.Rows[0]
	if row.ID != so.ID || row.ProductID != f.productID || row.ShippedQuantity == nil || *row.ShippedQuantity != "6" || row.OrderedQuantity == nil || *row.OrderedQuantity != "20" || row.AttentionTask != "面料待确认" || row.UnassignedTasks != 1 {
		t.Fatalf("row=%+v", row)
	}
	q.Offset = 1
	board, err = uc.List(ctx, q)
	if err != nil || board.Rows[0].Blocked || board.Rows[0].OpenTasks != 0 {
		t.Fatalf("second=%+v err=%v", board, err)
	}
	q.Offset = 0
	q.BlockedOnly = true
	board, err = uc.List(ctx, q)
	if err != nil || board.Total != 1 || board.Counts.Total != 1 {
		t.Fatalf("filter=%+v err=%v", board, err)
	}
	q.ID = so.ID
	detail, err := uc.Detail(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	if len(detail.Sections.Lines) != 1 || len(detail.Sections.Tasks) != 1 || detail.Sections.Lines[0].Note != "已出货 6" || detail.Sections.Lines[0].ProductID != f.productID {
		t.Fatalf("detail=%+v", detail)
	}
	q.ID = 0
	q.Keyword = "不存在"
	q.BlockedOnly, q.UnlinkedOnly = false, false
	board, err = uc.List(ctx, q)
	if err != nil || board.Total != 0 || len(board.Rows) != 0 {
		t.Fatalf("empty=%+v err=%v", board, err)
	}
}

func TestBusinessProgressMixedUnitsAndIndependentProduction(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "progress_mixed")
	so := f.client.SalesOrder.Query().OnlyX(ctx)
	unit := createSalesOrderTestUnit(t, ctx, f.client, "BOX", true)
	f.client.SalesOrderItem.Create().SetSalesOrderID(so.ID).SetLineNo(2).SetRequestedProductName("搜索第二产品").SetUnitID(unit.ID).SetOrderedQuantity(decimal.NewFromInt(2)).SaveX(ctx)
	now := time.Now().UTC()
	po := f.client.ProductionOrder.Create().SetOrderNo("MO-INDEPENDENT").SetCreatedBy(f.actorID).SaveX(ctx)
	f.client.ProductionOrderItem.Create().SetRouteCode(biz.ProductionWIPRoutePlushSewHandV1).SetProductionOrderID(po.ID).SetLineNo(1).SetProductID(f.productID).SetUnitID(f.unitID).SetPlannedQuantity(decimal.NewFromInt(10)).SaveX(ctx)
	closed := f.client.ProductionOrder.Create().SetOrderNo("MO-CLOSED").SetStatus("CLOSED").SetCreatedBy(f.actorID).SetReleasedBy(f.actorID).SetReleasedAt(now).SetClosedBy(f.actorID).SetClosedAt(now).SetCloseReason("停止生产").SaveX(ctx)
	f.client.ProductionOrderItem.Create().SetRouteCode(biz.ProductionWIPRoutePlushSewHandV1).SetProductionOrderID(closed.ID).SetLineNo(1).SetProductID(f.productID).SetUnitID(f.unitID).SetPlannedQuantity(decimal.NewFromInt(10)).SetSalesOrderItemID(f.salesItemID).SaveX(ctx)
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	q := biz.BusinessProgressQuery{View: "orders", Keyword: "搜索第二产品", Access: biz.BusinessProgressAccess{Sales: true, Production: true}}
	board, err := uc.List(ctx, q)
	if err != nil || board.Total != 1 {
		t.Fatalf("search=%+v err=%v", board, err)
	}
	row := board.Rows[0]
	if row.OrderedQuantity != nil || row.ShippedQuantity != nil || row.ProductCount != 2 || row.DeliveredLineCount == nil || *row.DeliveredLineCount != 0 || row.ProductionClosed != 1 || !row.Active {
		t.Fatalf("mixed row=%+v", row)
	}
	q.View = "production"
	q.Keyword = ""
	q.UnlinkedOnly = true
	board, err = uc.List(ctx, q)
	if err != nil || board.Total != 1 || board.Rows[0].ID != po.ID || board.Rows[0].ProductID != f.productID {
		t.Fatalf("independent=%+v err=%v", board, err)
	}
	q.BlockedOnly, q.UnlinkedOnly = false, false
	q.Scope = "ended"
	board, err = uc.List(ctx, q)
	if err != nil || board.Total != 1 || board.Rows[0].Status != "CLOSED" || board.Rows[0].Active {
		t.Fatalf("closed=%+v err=%v", board, err)
	}
	q.ID = closed.ID
	q.Access.Sales = false
	detail, err := uc.Detail(ctx, q)
	if err != nil || detail.Row.Customer != "" || detail.Row.SalesOwner != "" {
		t.Fatalf("restricted=%+v err=%v", detail, err)
	}
	otherCustomer := createSalesOrderTestCustomer(t, ctx, f.client, "PROGRESS-MULTI-CUSTOMER", true)
	otherSales := f.client.SalesOrder.Create().SetOrderNo("SO-ANOTHER-CUSTOMER").SetCustomerID(otherCustomer.ID).SetOrderDate(now).SetLifecycleStatus("active").SetSalesOwner("第二位负责人").SaveX(ctx)
	f.client.SalesOrder.UpdateOneID(so.ID).SetSalesOwner("首位负责人").SaveX(ctx)
	otherSalesLine := f.client.SalesOrderItem.Create().SetSalesOrderID(otherSales.ID).SetLineNo(1).SetProductID(f.productID).SetUnitID(f.unitID).SetOrderedQuantity(decimal.NewFromInt(10)).SaveX(ctx)
	f.client.ProductionOrderItem.Create().SetRouteCode(biz.ProductionWIPRoutePlushSewHandV1).SetProductionOrderID(closed.ID).SetLineNo(2).SetProductID(f.productID).SetUnitID(f.unitID).SetPlannedQuantity(decimal.NewFromInt(10)).SetSalesOrderItemID(otherSalesLine.ID).SaveX(ctx)
	q.Access.Sales = true
	detail, err = uc.Detail(ctx, q)
	if err != nil || detail.Row.Customer != "多客户 · 查看明细" || len(detail.Sections.Lines) != 2 || detail.Sections.Lines[0].ProductID != f.productID || !strings.Contains(detail.Sections.Lines[1].Note, otherSales.OrderNo) {
		t.Fatalf("multi-customer=%+v err=%v", detail, err)
	}
	q.ID = 0
	q.Owner = "第二位负责人"
	for _, keyword := range []string{otherSales.OrderNo, otherCustomer.Name} {
		q.Keyword = keyword
		board, err = uc.List(ctx, q)
		if err != nil || board.Total != 1 || board.Rows[0].ID != closed.ID || board.Rows[0].SalesOwner != "多位业务负责人" {
			t.Fatalf("search every source: %+v %v", board, err)
		}
	}
	q.Owner = ""
	q.Keyword = "第二位负责人"
	board, err = uc.List(ctx, q)
	if err != nil || board.Total != 1 || board.Rows[0].ID != closed.ID {
		t.Fatalf("primary owner search: %+v %v", board, err)
	}
	q.Access.Sales = false
	board, err = uc.List(ctx, q)
	if err != nil || board.Total != 0 {
		t.Fatalf("hidden sales identity must not be searchable: %+v %v", board, err)
	}
	q.ID = closed.ID
	detail, err = uc.Detail(ctx, q)
	if err != nil || detail.Row.Customer != "" || detail.Sections.Lines[1].Note != "已关联销售明细" {
		t.Fatalf("restricted source identity=%+v err=%v", detail, err)
	}
}

func TestBusinessProgressMissingShipmentLinkIsUnknown(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "progress_bad_link")
	so := f.client.SalesOrder.Query().OnlyX(ctx)
	warehouse := createTestProductWarehouse(t, ctx, f.client, "PROGRESS-BAD-WH")
	shipment := f.client.Shipment.Create().SetShipmentNo("SHIP-NO-LINE").SetSalesOrderID(so.ID).SetStatus("SHIPPED").SetIdempotencyKey("progress-no-line").SaveX(ctx)
	f.client.ShipmentItem.Create().SetShipmentID(shipment.ID).SetProductID(f.productID).SetWarehouseID(warehouse.ID).SetUnitID(f.unitID).SetQuantity(decimal.NewFromInt(20)).SaveX(ctx)
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	board, err := uc.List(ctx, biz.BusinessProgressQuery{Access: biz.BusinessProgressAccess{Sales: true}})
	if err != nil {
		t.Fatal(err)
	}
	if board.Total != 1 || board.Rows[0].DeliveryKnown || board.Rows[0].ShippedQuantity != nil {
		t.Fatalf("row=%+v", board.Rows)
	}
}

func TestBusinessProgressCompletionReworkAndWIPPermission(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "progress_completion")
	createProductionWIPRouteProcesses(t, ctx, f.client)
	warehouse := createTestProductWarehouse(t, ctx, f.client, "PROGRESS-COMPLETION-WH")
	factUC := biz.NewOperationalFactUsecase(NewOperationalFactRepo(f.data, log.NewStdLogger(io.Discard)))
	flow := releaseProductionWIPRoute(t, ctx, f, "MO-PROGRESS-DONE", 10, false)
	flow, packaging := acceptProductionHandworkBatchForReworkTest(t, ctx, f.client, f.uc, f.actorID, flow, "progress-done")
	lot := "PROGRESS-DONE-LOT"
	completion, err := factUC.CreateProductionCompletionFromOrder(ctx, &biz.ProductionCompletionFromOrderCreate{
		FactNo: "PROGRESS-DONE", ProductionOrderID: flow.ProductionOrderID, ProductionOrderItemID: flow.ProductionOrderItems[0].ID,
		ProductionWIPBatchID: packaging.ID, WarehouseID: warehouse.ID, NewLotNo: &lot, Quantity: decimal.NewFromInt(6), IdempotencyKey: "progress-done"})
	if err != nil {
		t.Fatal(err)
	}
	_, err = factUC.PostProductionFact(ctx, operationalFactStatusMutation(completion.ID, completion.Version, f.actorID, ""))
	if err != nil {
		t.Fatal(err)
	}
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	q := biz.BusinessProgressQuery{View: "production", ID: flow.ProductionOrderID, Access: biz.BusinessProgressAccess{Production: true, WIP: true}}
	for _, unlinkedOnly := range []bool{false, true} {
		listQuery := q
		listQuery.ID, listQuery.Limit, listQuery.UnlinkedOnly = 0, 1, unlinkedOnly
		board, err := uc.List(ctx, listQuery)
		if err != nil || board.Counts.Unlinked != 0 {
			t.Fatalf("linked production count=%#v err=%v", board, err)
		}
	}
	f.client.ProductionOrder.Create().SetOrderNo("MO-PROGRESS-UNLINKED").SetCreatedBy(f.actorID).SaveX(ctx)
	listQuery := q
	listQuery.ID, listQuery.Limit, listQuery.Offset, listQuery.UnlinkedOnly, listQuery.Scope = 0, 1, 10, true, "all"
	board, err := uc.List(ctx, listQuery)
	if err != nil || board.Counts.Unlinked != 1 || board.Total != 1 || len(board.Rows) != 0 {
		t.Fatalf("unlinked count must survive pagination: %#v err=%v", board, err)
	}
	detail, err := uc.Detail(ctx, q)
	if err != nil || detail.Row.CompletedQuantity == nil || *detail.Row.CompletedQuantity != "6" || len(detail.Sections.Batches) == 0 {
		t.Fatalf("completion=%+v err=%v", detail, err)
	}
	for _, b := range detail.Sections.Batches {
		if b.StepNo <= 0 || b.StartDate == "" {
			t.Fatalf("batch must expose operation step_no and start_date: %+v", b)
		}
	}
	f.client.InventoryLot.UpdateOneID(*completion.LotID).SetStatus(biz.InventoryLotRejected).SaveX(ctx)
	rework, err := factUC.CreateProductionReworkFromCompletion(ctx, &biz.ProductionReworkFromCompletionCreate{FactNo: "PROGRESS-REWORK", SourceCompletionFactID: completion.ID, Quantity: decimal.NewFromInt(4), Reason: "抽检返工", IdempotencyKey: "progress-rework"})
	if err != nil {
		t.Fatal(err)
	}
	rework = verifyReworkForTest(t, ctx, factUC, rework, f.actorID)
	_, err = factUC.PostProductionFact(ctx, operationalFactStatusMutation(rework.ID, rework.Version, f.actorID, ""))
	if err != nil {
		t.Fatal(err)
	}
	detail, err = uc.Detail(ctx, q)
	if err != nil || detail.Row.CompletedQuantity == nil || *detail.Row.CompletedQuantity != "2" {
		t.Fatalf("rework=%+v err=%v", detail, err)
	}
	q.Access.Tasks = true
	q.TaskVisibility = &biz.WorkflowTaskVisibilityScope{StandaloneAllowAllOwnerRoles: true}
	detail, err = uc.Detail(ctx, q)
	if err != nil || len(detail.Sections.Tasks) == 0 {
		t.Fatalf("formal production tasks absent: %+v %v", detail, err)
	}
	q.Access.WIP = false
	detail, err = uc.Detail(ctx, q)
	if err != nil || detail.Row.CompletedQuantity != nil || detail.Row.CurrentOperation != "" || detail.Row.OperationCount != 0 || detail.Sections.Batches != nil {
		t.Fatalf("restricted=%+v err=%v", detail, err)
	}
}

func TestBusinessProgressCivilDateAndAllProductSearch(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "progress_dates")
	due := time.Date(2026, 9, 24, 0, 0, 0, 0, time.FixedZone("Asia/Shanghai", 8*3600)).UTC()
	f.client.SalesOrderItem.UpdateOneID(f.salesItemID).SetPlannedDeliveryDate(due).SetProductNameSnapshot("快照产品").SetRequestedProductName("原始产品").SetCustomerProductNo("客户款号").SaveX(ctx)
	code := displayString(f.client.SalesOrderItem.GetX(ctx, f.salesItemID).ProductCodeSnapshot)
	if code == "" {
		t.Fatal("engineering fixture must retain the frozen product number")
	}
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	q := biz.BusinessProgressQuery{SnapshotAt: due.Add(time.Hour), Access: biz.BusinessProgressAccess{Sales: true}, DateFrom: "2026-09-24", DateTo: "2026-09-24"}
	for _, keyword := range []string{"原始产品", "客户款号", code} {
		q.Keyword = keyword
		board, err := uc.List(ctx, q)
		if err != nil || board.Total != 1 || board.Rows[0].DueDate != "2026-09-24" || board.Rows[0].Overdue || !board.Rows[0].DueSoon {
			t.Fatalf("%s board=%+v err=%v", keyword, board, err)
		}
	}
}

func TestBusinessProgressCombinedFiltersAndFacetCounts(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "progress_filter_facets")
	now := time.Date(2026, 10, 15, 4, 0, 0, 0, time.UTC)
	original := f.client.SalesOrder.Query().OnlyX(ctx)
	f.client.SalesOrder.UpdateOneID(original.ID).SetPlannedDeliveryDate(now.AddDate(0, 0, -1)).SetSalesOwner("组合负责人").SaveX(ctx)
	block := func(id int, code, role string) {
		f.client.WorkflowTask.Create().SetTaskCode(code).SetTaskName("核对交期").SetTaskGroup("test").SetSourceType("sales_order").SetSourceID(id).SetTaskStatusKey("blocked").SetOwnerRoleKey(role).SetBlockedReason("等待确认").SaveX(ctx)
	}
	block(original.ID, "facet-overdue", "pmc")
	for _, name := range []string{"soon", "undated", "closed"} {
		create := f.client.SalesOrder.Create().SetOrderNo("FACET-" + name).SetCustomerID(original.CustomerID).SetOrderDate(now).SetLifecycleStatus("active").SetSalesOwner("组合负责人")
		if name != "undated" {
			create.SetPlannedDeliveryDate(now.AddDate(0, 0, 2))
		}
		if name == "closed" {
			create.SetLifecycleStatus("closed")
		}
		order := create.SaveX(ctx)
		f.client.SalesOrderItem.Create().SetSalesOrderID(order.ID).SetLineNo(1).SetProductID(f.productID).SetUnitID(f.unitID).SetOrderedQuantity(decimal.NewFromInt(8)).SaveX(ctx)
		role := "pmc"
		if name == "soon" {
			role = "finance"
		}
		block(order.ID, "facet-"+name, role)
	}
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	base := biz.BusinessProgressQuery{View: "orders", SnapshotAt: now, Access: biz.BusinessProgressAccess{Sales: true, Tasks: true}, TaskVisibility: &biz.WorkflowTaskVisibilityScope{StandaloneVisibleOwnerRoleKeys: []string{"pmc"}}}
	for _, tc := range []struct {
		name   string
		change func(*biz.BusinessProgressQuery)
		total  int
		counts biz.BusinessProgressCounts
	}{
		{"default", func(q *biz.BusinessProgressQuery) {}, 3, biz.BusinessProgressCounts{Total: 3, Overdue: 1, DueSoon: 1, Blocked: 2, Undated: 1}},
		{"blocked", func(q *biz.BusinessProgressQuery) { q.BlockedOnly = true }, 2, biz.BusinessProgressCounts{Total: 2, Overdue: 1, Blocked: 2, Undated: 1}},
		{"overdue-blocked", func(q *biz.BusinessProgressQuery) { q.BlockedOnly = true; q.DueStatus = "overdue" }, 1, biz.BusinessProgressCounts{Total: 2, Overdue: 1, Blocked: 1, Undated: 1}},
		{"soon-hidden-blocker", func(q *biz.BusinessProgressQuery) { q.BlockedOnly = true; q.DueStatus = "due_soon" }, 0, biz.BusinessProgressCounts{Total: 2, Overdue: 1, Undated: 1}},
		{"undated-blocked", func(q *biz.BusinessProgressQuery) { q.BlockedOnly = true; q.DueStatus = "undated" }, 1, biz.BusinessProgressCounts{Total: 2, Overdue: 1, Blocked: 1, Undated: 1}},
		{"date-clears-for-undated-count", func(q *biz.BusinessProgressQuery) { q.DateFrom = "2026-10-16"; q.DateTo = "2026-10-18" }, 1, biz.BusinessProgressCounts{Total: 1, DueSoon: 1, Undated: 1}},
		{"ended", func(q *biz.BusinessProgressQuery) { q.Scope = "ended" }, 1, biz.BusinessProgressCounts{Total: 1}},
		{"all", func(q *biz.BusinessProgressQuery) { q.Scope = "all" }, 4, biz.BusinessProgressCounts{Total: 4, Overdue: 1, DueSoon: 1, Blocked: 2, Undated: 1}},
		{"owner-miss", func(q *biz.BusinessProgressQuery) { q.Owner = "不存在" }, 0, biz.BusinessProgressCounts{}},
		{"search-miss", func(q *biz.BusinessProgressQuery) { q.Keyword = "不存在" }, 0, biz.BusinessProgressCounts{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			q := base
			tc.change(&q)
			board, err := uc.List(ctx, q)
			if err != nil {
				t.Fatal(err)
			}
			if board.Total != tc.total || board.Counts != tc.counts || len(board.Rows) != tc.total {
				t.Fatalf("total=%d counts=%+v rows=%d want total=%d counts=%+v", board.Total, board.Counts, len(board.Rows), tc.total, tc.counts)
			}
			q.Offset = 20
			page, err := uc.List(ctx, q)
			if err != nil || page.Total != board.Total || page.Counts != board.Counts || len(page.Rows) != 0 {
				t.Fatalf("pagination=%+v err=%v", page, err)
			}
		})
	}
}

func TestBusinessProgressOwnerChoicesRespectSourceAndTaskVisibility(t *testing.T) {
	ctx := t.Context()
	f := openProductionOrderRepoTest(t, "progress_owner_choices")
	first := f.client.SalesOrder.Query().OnlyX(ctx)
	f.client.SalesOrder.UpdateOneID(first.ID).SetSalesOwner("李华").SaveX(ctx)
	other := f.client.SalesOrder.Create().SetOrderNo("SO-OWNER-2").SetCustomerID(first.CustomerID).SetOrderDate(time.Now()).SetSalesOwner("李华明").SaveX(ctx)
	f.client.SalesOrderItem.Create().SetSalesOrderID(other.ID).SetLineNo(1).SetProductID(f.productID).SetUnitID(f.unitID).SetOrderedQuantity(decimal.NewFromInt(1)).SaveX(ctx)
	for _, tr := range []struct{ user, role, status string }{{"可见处理人", "pmc", "ready"}, {"隐藏处理人", "finance", "blocked"}, {"已办处理人", "pmc", "done"}} {
		user := f.client.AdminUser.Create().SetUsername(tr.user).SetPasswordHash("fixture").SaveX(ctx)
		f.client.WorkflowTask.Create().SetTaskCode("owner-" + tr.role + tr.status).SetTaskName("核对").SetTaskGroup("test").SetSourceType("sales_order").SetSourceID(first.ID).SetTaskStatusKey(tr.status).SetOwnerRoleKey(tr.role).SetAssigneeID(user.ID).SaveX(ctx)
	}
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	q := biz.BusinessProgressQuery{View: "orders", Scope: "all", Limit: 1, Access: biz.BusinessProgressAccess{Sales: true, Tasks: true}, TaskVisibility: &biz.WorkflowTaskVisibilityScope{StandaloneVisibleOwnerRoleKeys: []string{"pmc"}}}
	names, err := uc.Owners(ctx, q)
	if err != nil || !slices.Equal(names.Names, []string{"可见处理人", "李华", "李华明"}) {
		t.Fatalf("choices=%+v err=%v", names, err)
	}
	for _, name := range names.Names {
		q.OwnerName = name
		board, err := uc.List(ctx, q)
		want := first.ID
		if name == "李华明" {
			want = other.ID
		}
		if err != nil || board.Total != 1 || len(board.Rows) != 1 || board.Rows[0].ID != want {
			t.Fatalf("owner=%s board=%+v err=%v", name, board, err)
		}
	}
	q.Display, q.OwnerName = "lines", "李华"
	board, err := uc.List(ctx, q)
	if err != nil || board.Total == 0 {
		t.Fatalf("lines=%+v err=%v", board, err)
	}
	for _, line := range board.Rows {
		if line.Line.OrderID != first.ID {
			t.Fatal(line)
		}
	}
	q.Access.Tasks = false
	q.TaskVisibility = nil
	names, err = uc.Owners(ctx, q)
	if err != nil || !slices.Equal(names.Names, []string{"李华", "李华明"}) {
		t.Fatal(names, err)
	}
	q.View, q.Display, q.OwnerName = "production", "", ""
	q.Access = biz.BusinessProgressAccess{Production: true}
	names, err = uc.Owners(ctx, q)
	if err != nil || len(names.Names) != 0 {
		t.Fatalf("production-only names=%+v err=%v", names, err)
	}
}
