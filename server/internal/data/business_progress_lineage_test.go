package data

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
	"server/internal/biz"
)

func TestOrderLineageDocumentsAndFieldBoundaries(t *testing.T) {
	ctx := biz.WithWarehouseDataScope(context.Background(), biz.WarehouseDataScope{Mode: biz.DataScopeModeAll})
	f := openProductionOrderRepoTest(t, "order_lineage")
	c := f.client
	now := time.Now().UTC()
	qty := decimal.NewFromInt(3)
	so := c.SalesOrder.Query().OnlyX(ctx)
	po := c.PurchaseOrder.Query().OnlyX(ctx)
	pi := c.PurchaseOrderItem.Query().OnlyX(ctx)
	c.PurchaseOrderItem.UpdateOneID(pi.ID).SetUnitPrice(decimal.NewFromInt(17)).SetAmount(decimal.NewFromInt(739)).SaveX(ctx)
	warehouse := createTestProductWarehouse(t, ctx, c, "TRACE-WH")
	rc := c.PurchaseReceipt.Create().SetReceiptNo("RCV-TEST").SetSupplierName("测试").SetReceivedAt(now).SetStatus("POSTED").SetPostedAt(now).SaveX(ctx)
	ri := c.PurchaseReceiptItem.Create().SetReceiptID(rc.ID).SetMaterialID(f.materialID).SetUnitID(f.unitID).SetWarehouseID(warehouse.ID).SetQuantity(qty).SetPurchaseOrderItemID(pi.ID).SaveX(ctx)
	lot := c.InventoryLot.Create().SetSubjectType(biz.InventorySubjectMaterial).SetSubjectID(f.materialID).SetLotNo("RCV-LOT").SaveX(ctx)
	c.QualityInspection.Create().SetInspectionNo("QI-IN").SetWarehouseID(warehouse.ID).SetInventoryLotID(lot.ID).SetInspectedAt(now).SetPurchaseReceiptID(rc.ID).SetPurchaseReceiptItemID(ri.ID).SetStatus("PASSED").SetResult("PASS").SaveX(ctx)
	flow := releaseProductionWIPRoute(t, ctx, f, "MO-TRACE", 10, false)
	_, batch := acceptProductionHandworkBatchForReworkTest(t, ctx, c, f.uc, f.actorID, flow, "trace")
	c.SalesOrderItem.UpdateOneID(f.salesItemID).SetPreShipmentSampleQuantity(qty).SaveX(ctx)
	c.QualityInspection.Create().SetInspectionNo("QI-FG").SetProductionWipBatchID(batch.ID).SetSourceType("PRODUCTION_WIP").SetSourceID(batch.ID).SetGateCode("FINISHED_GOODS").SetInspectionType("PRODUCTION_STAGE").SetSubjectType("WIP").SetSubjectID(batch.ID).SetInspectedAt(now).SetStatus("PASSED").SetResult("PASS").SaveX(ctx)
	repo := NewOperationalFactRepo(f.data, log.NewStdLogger(io.Discard))
	facts := biz.NewOperationalFactUsecase(repo)
	lotNumber := "TRACE-FINISHED"
	completion, err := facts.CreateProductionCompletionFromOrder(ctx, &biz.ProductionCompletionFromOrderCreate{FactNo: "INB-TRACE", ProductionOrderID: flow.ProductionOrderID, ProductionOrderItemID: flow.ProductionOrderItems[0].ID, ProductionWIPBatchID: batch.ID, WarehouseID: warehouse.ID, NewLotNo: &lotNumber, Quantity: qty, IdempotencyKey: "trace-fg"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(completion.ID, completion.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}
	os := c.OutsourcingOrder.Create().SetOutsourcingOrderNo("OS-TRACE").SetSupplierID(po.SupplierID).SetOrderDate(now).SetSourceWipBatchID(batch.ID).SaveX(ctx)
	oi := c.OutsourcingOrderItem.Create().SetOutsourcingOrderID(os.ID).SetLineNo(1).SetSubjectType("PRODUCT").SetProductID(f.productID).SetProcessID(c.Process.Query().FirstX(ctx).ID).SetUnitID(f.unitID).SetOutsourcingQuantity(qty).SetUnitPrice(decimal.NewFromInt(291)).SetAmount(decimal.NewFromInt(873)).SaveX(ctx)
	c.ProductionWIPOutsourcingAllocation.Create().SetProductionWipBatchID(batch.ID).SetOutsourcingOrderItemID(oi.ID).SetSubjectType("PRODUCT").SetAllocatedQuantity(qty).SetUnitID(f.unitID).SetCreatedBy(f.actorID).SaveX(ctx)
	c.OutsourcingFact.Create().SetFactNo("RETURN-TRACE").SetFactType("RETURN_RECEIPT").SetStatus("DRAFT").SetSourceType("OUTSOURCING_ORDER").SetSourceID(os.ID).SetSourceLineID(oi.ID).SetSubjectType("PRODUCT").SetSubjectID(f.productID).SetWarehouseID(warehouse.ID).SetUnitID(f.unitID).SetQuantity(qty).SetIdempotencyKey("trace-return").SaveX(ctx)
	sh := c.Shipment.Create().SetShipmentNo("SHP-TRACE").SetSalesOrderID(so.ID).SetStatus("SHIPPED").SetIdempotencyKey("trace-sh").SaveX(ctx)
	c.ShipmentItem.Create().SetShipmentID(sh.ID).SetSalesOrderItemID(f.salesItemID).SetProductID(f.productID).SetWarehouseID(warehouse.ID).SetUnitID(f.unitID).SetQuantity(qty).SaveX(ctx)
	c.FinancePayment.Create().SetPaymentNo("PAY-TRACE").SetDirection("RECEIPT").SetKind("ADVANCE").SetSourceType("sales_order").SetSourceID(so.ID).SetCounterpartyID(so.CustomerID).SetCounterpartyType("CUSTOMER").SetCreatedBy(f.actorID).SetAmount(qty).SetCurrency("CNY").SetAccountRef("test").SetEvidenceRef("test").SetStatus("DRAFT").SetIdempotencyKey("trace-pay").SetIdempotencyPayloadHash(strings.Repeat("a", 64)).SaveX(ctx)
	c.Shipment.Create().SetShipmentNo("UNRELATED").SetStatus("DRAFT").SetIdempotencyKey("trace-unknown").SaveX(ctx)
	q := biz.BusinessProgressQuery{View: "orders", ID: so.ID, Access: biz.BusinessProgressAccess{Sales: true, Production: true, WIP: true}, Lineage: biz.BusinessLineageAccess{Engineering: true, Purchase: true, Commercial: true, Receipt: true, Shipment: true, Quality: true, ProductionFact: true, Outsourcing: true, OutsourcingFact: true, Receivable: true, Payment: true, Invoice: true, Settlement: true}}
	read := func() *biz.BusinessProgressDetail {
		t.Helper()
		detail, err := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data)).Detail(ctx, q)
		if err != nil {
			t.Fatal(err)
		}
		return detail
	}
	detail := read()
	if len(detail.Lineage.Stages) != 6 || detail.Sections.Lines[0].ProductionBase != "23" {
		t.Fatal("missing stages or sample quantity")
	}
	found := map[string]biz.BusinessLineageDocument{}
	for _, s := range detail.Lineage.Stages {
		for _, doc := range s.Documents {
			if doc.Number == "UNRELATED" {
				t.Fatal("unlinked shipment")
			}
			if _, ok := found[doc.Type]; ok && doc.Type == "outsourcing_order" {
				t.Fatal("duplicate outsourcing order")
			}
			if doc.Type != "production_inspection" || doc.Number == "QI-FG" {
				found[doc.Type] = doc
			}
		}
	}
	for _, key := range []string{"sales_order", "material_review", "purchase_order", "purchase_receipt", "incoming_inspection", "production_order", "wip_batch", "outsourcing_order", "outsourcing_return", "production_inspection", "finished_goods_receipt", "shipment", "advance"} {
		if found[key].ID <= 0 {
			t.Errorf("missing %s", key)
		}
	}
	if found["purchase_receipt"].Upstream != po.PurchaseOrderNo || found["production_inspection"].Number != "QI-FG" || found["shipment"].Quantity != "3" || found["advance"].Number != "PAY-TRACE" || !strings.HasSuffix(found["purchase_order"].UnitPrice, " 17") || !strings.HasSuffix(found["purchase_order"].Amount, " 739") || !strings.HasSuffix(found["outsourcing_order"].Amount, " 873") || !strings.HasSuffix(found["outsourcing_order"].UnitPrice, " 291") {
		t.Fatalf("lineage: %+v", found)
	}
	// 分摊只覆盖一行时，其他行的金额与回货都不能归入本单。
	mixed := c.OutsourcingOrder.Create().SetOutsourcingOrderNo("OS-MIX").SetSupplierID(po.SupplierID).SetOrderDate(now).SaveX(ctx)
	for i := 1; i <= 2; i++ {
		item := c.OutsourcingOrderItem.Create().SetOutsourcingOrderID(mixed.ID).SetLineNo(i).SetSubjectType("PRODUCT").SetProductID(f.productID).SetProcessID(oi.ProcessID).SetUnitID(f.unitID).SetOutsourcingQuantity(qty).SetAmount(qty).SaveX(ctx)
		if i == 1 {
			c.ProductionWIPOutsourcingAllocation.Create().SetProductionWipBatchID(batch.ID).SetOutsourcingOrderItemID(item.ID).SetSubjectType("PRODUCT").SetAllocatedQuantity(qty).SetUnitID(f.unitID).SetCreatedBy(f.actorID).SaveX(ctx)
		} else {
			c.OutsourcingFact.Create().SetFactNo("OTHER-RETURN").SetFactType("RETURN_RECEIPT").SetStatus("DRAFT").SetSourceType("OUTSOURCING_ORDER").SetSourceID(mixed.ID).SetSourceLineID(item.ID).SetSubjectType("PRODUCT").SetSubjectID(f.productID).SetWarehouseID(warehouse.ID).SetUnitID(f.unitID).SetQuantity(qty).SetIdempotencyKey("other-return").SaveX(ctx)
		}
	}
	linked := false
	for _, doc := range read().Lineage.Stages[2].Documents {
		if doc.Number == "OS-MIX" {
			linked = true
			if doc.Amount != "" {
				t.Fatal("whole order fee on a partially allocated contract")
			}
		}
		if doc.Number == "OTHER-RETURN" {
			t.Fatal("return from unrelated contract line")
		}
	}
	if !linked {
		t.Fatal("allocation-only order missing")
	}
	all := ctx
	for _, scope := range []biz.WarehouseDataScope{
		{Mode: biz.DataScopeModeNone},
		{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{warehouse.ID + 100}},
		{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{warehouse.ID}},
	} {
		ctx = biz.WithWarehouseDataScope(all, scope)
		visible := map[string]bool{}
		for _, stage := range read().Lineage.Stages {
			for _, doc := range stage.Documents {
				visible[doc.Number] = true
			}
		}
		for _, number := range []string{"RCV-TEST", "QI-IN", "INB-TRACE", "RETURN-TRACE"} {
			if visible[number] != scope.Allows(warehouse.ID) {
				t.Fatalf("warehouse scope %v: unexpected visibility for %s", scope, number)
			}
		}
		if !visible["QI-FG"] {
			t.Fatal("in-process inspection without warehouse should remain visible")
		}
	}
	ctx = all
	q.Lineage.Purchase = false
	for _, doc := range read().Lineage.Stages[2].Documents {
		if doc.Type == "outsourcing_order" && (doc.Amount != "" || doc.UnitPrice != "") {
			t.Fatal("commercial permission alone cannot reveal fees")
		}
	}
	q.Lineage.Purchase = true
	q.Lineage.Commercial = false
	q.Lineage.Receivable = false
	q.Lineage.Invoice = false
	q.Lineage.Payment = false
	restricted := read().Lineage
	wire, _ := json.Marshal(restricted)
	if len(restricted.Stages) != 5 || strings.Contains(string(wire), "PAY-TRACE") || strings.Contains(string(wire), "unit_price_text") || strings.Contains(string(wire), "amount_text") || strings.Contains(string(wire), "balance_text") {
		t.Fatal(string(wire))
	}
	for i := 0; i < lineageStageLimit; i++ {
		key := fmt.Sprintf("SHP-%03d", i)
		c.Shipment.Create().SetShipmentNo(key).SetSalesOrderID(so.ID).SetCreatedAt(now).SetStatus("DRAFT").SetIdempotencyKey(key).SaveX(ctx)
	}
	page := read().Lineage.Stages[4]
	if !page.Truncated || page.Count != lineageStageLimit+1 || len(page.Documents) != lineageStageLimit {
		t.Fatal("missing stage bound")
	}
	for i := 2; i < len(page.Documents); i++ {
		if page.Documents[i-1].ID <= page.Documents[i].ID {
			t.Fatal("same timestamp should use descending persistent IDs")
		}
	}
}

func TestOrderLineageFinanceBalance(t *testing.T) {
	ctx := t.Context()
	f := openProductionOrderRepoTest(t, "lineage-balance")
	customer := createSalesOrderTestCustomer(t, ctx, f.client, "TRACE-FIN", true)
	repo, sh, actor := createShippedShipmentForFinanceFactFixture(t, ctx, f.data, f.client, customer, "TRACE", 100)
	draft := createReceivableViaProcessCommandForTest(t, ctx, f.data, repo, sh, actor.ID, "TRACE-AR", "TRACE-AR")
	ar, err := repo.PostFinanceFact(ctx, operationalFactStatusMutation(draft.ID, draft.Version, actor.ID, ""))
	if err != nil {
		t.Fatal(err)
	}
	uc := biz.NewOperationalFactUsecase(repo)
	if _, err := uc.CreateInvoiceFromShipment(ctx, &biz.FinanceFactFromShipmentCreate{FactNo: "TRACE-INV", ShipmentID: sh.ID, IdempotencyKey: "trace-invoice", InvoiceCategory: stringPointer(biz.FinanceInvoiceCategoryVATSpecial13)}); err != nil {
		t.Fatal(err)
	}
	pay, err := uc.CreateFinancePayment(ctx, &biz.FinancePaymentCreate{PaymentNo: "TRACE-PAY", Direction: "RECEIPT", CounterpartyType: "CUSTOMER", CounterpartyID: customer.ID, Amount: decimal.NewFromInt(3), Currency: "CNY", AccountRef: "模拟银行", EvidenceRef: "模拟流水", IdempotencyKey: "trace-payment"}, actor.ID)
	if err != nil {
		t.Fatal(err)
	}
	approved := approveFinancePaymentForRepoTest(t, ctx, f.client, pay.ID, f.actorID)
	posted, err := repo.postFinancePayment(ctx, &biz.FinancePaymentPost{ID: pay.ID, ExpectedVersion: approved.Version, Allocations: []biz.FinancePaymentAllocationInput{{FinanceFactID: ar.ID, Amount: pay.Amount}}}, actor.ID, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	q := biz.BusinessProgressQuery{ID: *sh.SalesOrderID, View: "orders", Access: biz.BusinessProgressAccess{Sales: true}, Lineage: biz.BusinessLineageAccess{Payment: true, Receivable: true, Invoice: true, Settlement: true}}
	check := func(balance string) {
		detail, err := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data)).Detail(ctx, q)
		if err != nil {
			t.Fatal(err)
		}
		found := map[string]biz.BusinessLineageDocument{}
		for _, doc := range detail.Lineage.Stages[5].Documents {
			found[doc.Type] = doc
		}
		if found["receivable"].Balance != balance || found["receivable"].Upstream != "" || found["invoice"].Number != "TRACE-INV" || found["allocation"].Number != "TRACE-PAY" {
			t.Fatalf("settlement: %+v", found)
		}
	}
	check("CNY 97")
	if _, err := uc.ReverseFinancePayment(ctx, &biz.FinancePaymentReverse{ID: posted.ID, ExpectedVersion: posted.Version, Reason: "核验冲正"}, f.actorID); err != nil {
		t.Fatal(err)
	}
	check("CNY 100")
}

func TestOrderLineageMaterialReturnUsesOriginalIssue(t *testing.T) {
	f, warehouseID, lotID, facts := openProductionMaterialIssueFixture(t, "lineage-return")
	ctx := biz.WithWarehouseDataScope(t.Context(), biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{warehouseID}})
	order := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-LINEAGE", "lineage")
	item := order.Items[0]
	issue, err := facts.CreateProductionMaterialIssueFromOrder(ctx, productionMaterialIssueInput(
		"ISSUE-TRACE", "issue-trace", order.Order.ID, item.ID, order.MaterialRequirements[0].ID,
		warehouseID, lotID, decimal.NewFromInt(10),
	))
	if err != nil {
		t.Fatal(err)
	}
	issue, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, ""))
	if err != nil {
		t.Fatal(err)
	}
	batch := prepareProductionHandworkBatchForFactTest(t, ctx, f.client, item.ID, f.actorID)
	f.client.ProductionWIPBatch.UpdateOneID(batch).SetCompletedAt(time.Now()).SetStatus(biz.ProductionWIPStatusWaitingQuality).SaveX(ctx)
	_, err = facts.CreateProductionMaterialReturn(ctx, &biz.ProductionMaterialReturnCreate{
		FactNo: "RET-TRACE", SourceIssueID: issue.ID, Quantity: decimal.NewFromInt(5),
		Reason: "退回余料", IdempotencyKey: "ret-trace",
	})
	if err != nil {
		t.Fatal(err)
	}
	q := biz.BusinessProgressQuery{ID: f.client.SalesOrder.Query().OnlyIDX(ctx), View: "orders",
		Access: biz.BusinessProgressAccess{Sales: true, Production: true}, Lineage: biz.BusinessLineageAccess{ProductionFact: true}}
	detail, err := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data)).Detail(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	for _, doc := range detail.Lineage.Stages[2].Documents {
		if doc.Number == "RET-TRACE" && doc.Upstream == "ISSUE-TRACE" && doc.Quantity == "5" && doc.Detail == biz.ProductionFactMaterialReturn {
			return
		}
	}
	t.Fatal("missing material return or original issue link")
}
