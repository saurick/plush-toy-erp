package data

import (
	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
	"io"
	"server/internal/biz"
	"strings"
	"testing"
	"time"
)

func TestBusinessProgressDeliveryScheduleAndChangeReason(t *testing.T) {
	ctx := t.Context()
	data, c := openInventoryRepoTestData(t, "buffer-change")
	f, o, l, reviewer, _ := setUpSalesDeliveryChange(t, ctx, data, c)
	sales := biz.NewSalesOrderUsecase(NewSalesOrderRepo(data, log.NewStdLogger(io.Discard)))
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(data))
	q := biz.BusinessProgressQuery{View: "orders", ID: o.ID, Access: biz.BusinessProgressAccess{Sales: true}, SnapshotAt: time.Date(2026, 12, 10, 3, 0, 0, 0, time.UTC)}
	read := func(want int) *biz.BusinessProgressRow {
		t.Helper()
		b, err := uc.List(ctx, q)
		if err != nil || b.Total != want || len(b.Rows) != want {
			t.Fatalf("got %+v err=%v", b, err)
		}
		if want == 0 {
			return nil
		}
		return b.Rows[0]
	}
	if read(1).DeliveryHealth != "on_track" {
		t.Fatal("unexpected warning")
	}
	q.DueStatus = "change_pending"
	read(0)
	request := biz.SalesDeliveryChangeRequest{OrderID: o.ID, LineID: l.ID, ActorID: f.actorID, ExpectedQuantity: decimal.NewFromInt(1000), ExpectedCurrentDate: "2026-12-15", NewDate: "2026-12-25", Reason: "船期调整", CustomerEvidence: "确认单", RequestKey: "buffer-change"}
	pending, err := sales.RequestSalesOrderDeliveryChange(ctx, request)
	if err != nil {
		t.Fatal(err)
	}
	for _, display := range []string{"", "lines"} {
		q.Display = display
		if display == "lines" {
			q.DueStatus = "all"
		}
		row := read(1)
		if row.ChangeReason != request.Reason || !row.ChangePending || row.DeliveryHealth != "buffer_warning" || row.DueDate != request.ExpectedCurrentDate || row.ChangeDate != request.NewDate {
			t.Fatalf("pending %+v", row)
		}
	}
	q.Display = ""
	q.DueStatus = "buffer_warning"
	read(1)
	_, err = sales.ReviewSalesOrderDeliveryChange(ctx, biz.SalesDeliveryChangeReview{OrderID: o.ID, LineID: l.ID, ChangeID: pending.Change.ID, ActorID: reviewer.ID, ExpectedQuantity: request.ExpectedQuantity, ExpectedOutcome: biz.SalesDeliveryChangeConfirmed})
	if err != nil {
		t.Fatal(err)
	}
	read(0)
	q.DueStatus = "all"
	if row := read(1); row.ChangePending || row.OriginalDueDate != request.ExpectedCurrentDate || row.DueDate != request.NewDate || row.ChangeStatus != "confirmed" {
		t.Fatal(row)
	}
	q.SnapshotAt = q.SnapshotAt.AddDate(0, 0, 16)
	q.DueStatus = "overdue_blocked"
	read(1)
}

func TestLineageGraphManyToManyReworkAndVisibility(t *testing.T) {
	ctx := biz.WithWarehouseDataScope(t.Context(), biz.WarehouseDataScope{Mode: biz.DataScopeModeAll})
	f := openProductionOrderRepoTest(t, "graph")
	c := f.client
	so := c.SalesOrder.Query().OnlyX(ctx)
	po := c.PurchaseOrder.Query().OnlyX(ctx)
	line := c.PurchaseOrderItem.Query().OnlyX(ctx)
	now := time.Now().UTC()
	qty := decimal.NewFromInt(2)
	supplier := createPurchaseOrderTestSupplier(t, ctx, c, "GRAPH-B", true)
	second := c.PurchaseOrder.Create().SetSupplierID(supplier.ID).SetPurchaseOrderNo("PO-SECOND").SetPurchaseDate(now).SetEngineeringMaterialRequestID(*po.EngineeringMaterialRequestID).SaveX(ctx)
	other := c.PurchaseOrderItem.Create().SetPurchaseOrderID(second.ID).SetLineNo(1).SetMaterialID(f.materialID).SetUnitID(f.unitID).SetPurchasedQuantity(qty).SaveX(ctx)
	wh := createTestProductWarehouse(t, ctx, c, "GRAPH-WH")
	for _, no := range []string{"RC-1", "RC-2"} {
		receipt := c.PurchaseReceipt.Create().SetReceiptNo(no).SetReceivedAt(now).SetSupplierName("模拟供应商").SaveX(ctx)
		if no == "RC-1" {
			c.PurchaseInvoiceCheck.Create().SetReceiptID(receipt.ID).SetRevision(1).SetCreatedBy(f.actorID).SetIdempotencyKey("graph-difference").SetPayloadHash(strings.Repeat("a", 64)).SetSnapshot(map[string]any{"differences": []string{"差异"}}).SaveX(ctx)
		}
		for _, id := range []int{line.ID, other.ID} {
			c.PurchaseReceiptItem.Create().SetReceiptID(receipt.ID).SetMaterialID(f.materialID).SetUnitID(f.unitID).SetQuantity(qty).SetPurchaseOrderItemID(id).SetWarehouseID(wh.ID).SaveX(ctx)
		}
	}
	flow := releaseProductionWIPRoute(t, ctx, f, "MO-GRAPH", 10, false)
	b := flow.Batches[0]
	c.ProductionWIPBatch.UpdateOneID(b.ID).SetStatus("REJECTED").SaveX(ctx)
	inspection := c.QualityInspection.Create().SetInspectionNo("GRAPH-QI").SetSourceType("PRODUCTION_WIP").SetSourceID(b.ID).SetProductionWipBatchID(b.ID).SetSubjectType("WIP").SetSubjectID(b.ID).SetGateCode("CUT_PIECE").SetInspectionType("PRODUCTION_STAGE").SetStatus("REJECTED").SetResult("REJECT").SetInspectedAt(now).SaveX(ctx)
	d := c.ProductionExceptionDecision.Create().SetDecisionNo("DEC-GRAPH").SetDecisionType("REWORK_ORIGINAL").SetProductionOrderID(b.ProductionOrderID).SetProductionOrderItemID(b.ProductionOrderItemID).SetProductionWipBatchID(b.ID).SetQualityInspectionID(inspection.ID).SetTargetOperationID(b.ProductionOrderOperationID).SetReason("返工").SetRequestedQuantity(qty).SetRequestedBy(f.actorID).SetIdempotencyKey("decision").SetIdempotencyPayloadHash(strings.Repeat("a", 64)).SaveX(ctx)
	c.ProductionWIPBatch.Create().SetProductionOrderID(b.ProductionOrderID).SetProductionOrderItemID(b.ProductionOrderItemID).SetProductionOrderOperationID(b.ProductionOrderOperationID).SetSourceBatchID(b.ID).SetOriginExceptionDecisionID(d.ID).SetFlowType("REWORK").SetReworkReason("返工").SetBatchNo("REWORK-GRAPH").SetCreatedBy(f.actorID).SetQuantity(qty).SaveX(ctx)
	q := biz.BusinessProgressQuery{View: "orders", ID: so.ID, SnapshotAt: now.Add(80 * time.Hour), Access: biz.BusinessProgressAccess{Sales: true, Production: true, WIP: true}, Lineage: biz.BusinessLineageAccess{Purchase: true, Receipt: true, Returns: true, Adjustments: true, InvoiceCheck: true, Quality: true, Exception: true, ProductionFact: true}, FullWarehouse: true, PurchaseEvidence: true, ProductionEvidence: true}
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	res, err := uc.Detail(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	edges, loop, blocked, difference := 0, false, false, false
	for _, e := range res.Lineage.Edges {
		if e.Relation == "receives" && e.Quantity == "2" {
			edges++
		}
		if e.Loop && e.From == nodeKey("production_exception", d.ID) {
			loop = true
		}
	}
	for _, n := range res.Lineage.Nodes {
		if n.Number == "RC-1" && n.InvoiceDifference {
			difference = true
		}
		if n.Number == b.BatchNo && n.Level == "blocked" {
			blocked = true
		}
	}
	if edges != 4 || !loop || !blocked || !difference {
		t.Fatalf("edges=%+v blocked=%t", res.Lineage.Edges, blocked)
	}
	q.Lineage = biz.BusinessLineageAccess{}
	q.Access.Production = false
	q.Access.WIP = false
	q.ProductionEvidence = false
	q.PurchaseEvidence = false
	res, err = uc.Detail(ctx, q)
	if err != nil || len(res.Lineage.Nodes) != 1 || len(res.Lineage.Edges) != 0 || !res.Lineage.Restricted {
		t.Fatalf("permission leak: %+v %v", res, err)
	}
}

func TestBusinessProgressWIPOutsourcingFlow(t *testing.T) {
	ctx := t.Context()
	f := openProductionOrderRepoTest(t, "progress-out")
	c := f.client
	flow := releaseProductionWIPRoute(t, ctx, f, "MO-OUT", 10, false)
	b := flow.Batches[0]
	now := time.Now().UTC()
	c.ProductionWIPBatch.UpdateOneID(b.ID).SetStatus("OUTSOURCED").SetStartedAt(now.Add(-80 * time.Hour)).SaveX(ctx)
	order := c.OutsourcingOrder.Create().SetSupplierID(c.PurchaseOrder.Query().OnlyX(ctx).SupplierID).SetOutsourcingOrderNo("OS-10").SetOrderDate(now).SetLifecycleStatus("confirmed").SaveX(ctx)
	item := c.OutsourcingOrderItem.Create().SetOutsourcingOrderID(order.ID).SetLineNo(1).SetSubjectType("PRODUCT").SetProductID(f.productID).SetProcessID(c.Process.Query().FirstX(ctx).ID).SetUnitID(f.unitID).SetOutsourcingQuantity(b.Quantity).SaveX(ctx)
	c.ProductionWIPOutsourcingAllocation.Create().SetProductionWipBatchID(b.ID).SetOutsourcingOrderItemID(item.ID).SetSubjectType("PRODUCT").SetUnitID(f.unitID).SetAllocatedQuantity(b.Quantity).SetCreatedBy(f.actorID).SaveX(ctx)
	q := biz.BusinessProgressQuery{SnapshotAt: now, ID: b.ProductionOrderID, View: "production", FullWarehouse: true, Access: biz.BusinessProgressAccess{Production: true, WIP: true}, Lineage: biz.BusinessLineageAccess{Outsourcing: true, OutsourcingFact: true}}
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	x, err := uc.Detail(ctx, q)
	if err != nil || len(x.Outsourcing) != 1 || x.Outsourcing[0].Transit != b.Quantity.String() || x.Outsourcing[0].Level != "blocked" || x.Outsourcing[0].Good != "" {
		t.Fatalf("out=%+v err=%v", x, err)
	}
	q.FlowAccess = biz.OutsourcingFlowAccess{Full: true, WIP: true}
	board, err := uc.List(ctx, q)
	if err != nil || len(board.Rows) != 1 || len(board.Rows[0].Outsourcing) != 1 || board.Rows[0].Outsourcing[0].Transit != x.Outsourcing[0].Transit {
		t.Fatalf("board flow: %+v %v", board, err)
	}
	q.FullWarehouse = false
	if x, err := uc.Detail(ctx, q); err != nil || len(x.Outsourcing) > 0 {
		t.Fatal("restricted transit")
	}
}

func TestDeliveryScheduleLeadDaysBeforePagination(t *testing.T) {
	ctx := t.Context()
	f := openProductionOrderRepoTest(t, "lead-days")
	now := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	f.client.SalesOrderItem.UpdateOneID(f.salesItemID).SetPlannedDeliveryDate(now.AddDate(0, 0, 7)).SaveX(ctx)
	releaseProductionWIPRoute(t, ctx, f, "MO-LEAD", 10, false)
	q := biz.BusinessProgressQuery{SnapshotAt: now, View: "orders", DueStatus: "buffer_warning", Limit: 1, ProductionEvidence: true, Access: biz.BusinessProgressAccess{Sales: true, Production: true, WIP: true}}
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	if x, err := uc.List(ctx, q); err != nil || x.Total != 0 {
		t.Fatalf("early %+v %v", x, err)
	}
	q.Schedule, _ = biz.DeliveryScheduleFromSnapshot(map[string]any{"deliveryMilestones": map[string]int{"production": 7}})
	x, err := uc.List(ctx, q)
	if err != nil || x.Total != 1 || len(x.Rows) != 1 || x.Rows[0].DeliveryHealth != "buffer_warning" {
		t.Fatalf("late %+v %v", x, err)
	}
	q.ID = x.Rows[0].ID
	d, err := uc.Detail(ctx, q)
	if err != nil || d.Lineage.Stages[2].PlannedDate != "2026-12-01" || d.Lineage.Stages[2].Actual == "posted" {
		t.Fatalf("milestone %+v %v", d, err)
	}
}
