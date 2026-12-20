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
	"server/internal/data/model/ent/bomitem"
	"server/internal/data/model/ent/engineeringmaterialrequest"
	"server/internal/data/model/ent/purchaseorder"
	"server/internal/data/model/ent/workflowtaskevent"
	"sync"
	"testing"
	"time"
)

type materialRequestFixture struct {
	repo  *salesOrderRepo
	uc    *biz.SalesOrderUsecase
	order *ent.SalesOrder
	line  *ent.SalesOrderItem
	bom   *ent.BOMHeader
}

type materialRequestDemand struct {
	ordered, samples, usage, loss string
	precision                     int
}

func prepareProductionEngineeringFixture(t *testing.T, ctx context.Context, data *Data, itemID, bomID int) {
	t.Helper()
	client := data.postgres
	line := client.SalesOrderItem.GetX(ctx, itemID)
	bom := client.BOMHeader.GetX(ctx, bomID)
	parts := client.BOMItem.Query().Where(bomitem.BomHeaderID(bomID)).AllX(ctx)
	for _, part := range parts {
		m := client.Material.GetX(ctx, part.MaterialID)
		if m.SupplierID == nil {
			s := client.Supplier.Create().SetCode(fmt.Sprintf("PRODUCTION-V-%d", m.ID)).SetName("生产测试材料厂").SaveX(ctx)
			client.Material.UpdateOneID(m.ID).SetSupplierID(s.ID).SaveX(ctx)
		}
	}
	uc := biz.NewSalesOrderUsecase(NewSalesOrderRepo(data, log.NewStdLogger(io.Discard)))
	{
		order := client.SalesOrder.GetX(ctx, line.SalesOrderID)
		_, err := uc.SaveSalesOrderEngineering(ctx, &biz.SalesOrderEngineeringMutation{SalesOrderID: order.ID, ExpectedVersion: order.Version, ActorID: 11, Complete: true, Items: []biz.SalesOrderEngineeringItemMutation{{ID: line.ID, ProductID: line.ProductID, ProductSkuID: line.ProductSkuID, BOMID: &bom.ID, ExpectedBOMVersion: bom.UpdatedAt.UnixMicro()}}})
		if err != nil {
			t.Fatal(err)
		}
	}
	preview, err := uc.GetEngineeringMaterialRequest(ctx, line.SalesOrderID, true)
	if err != nil || len(preview.Issues) > 0 {
		t.Fatalf("production engineering fixture: %v %+v", err, preview)
	}
	request, err := uc.SubmitEngineeringMaterialRequest(ctx, &biz.EngineeringMaterialSubmit{SalesOrderID: line.SalesOrderID, ExpectedVersion: preview.SourceOrderVersion, ExpectedSourceHash: preview.SourceHash, ActorID: 11})
	if err != nil {
		t.Fatal(err)
	}
	request, err = uc.ReviewEngineeringMaterialRequest(ctx, &biz.EngineeringMaterialReview{ID: request.ID, ExpectedVersion: request.Version, ActorID: 22, Action: "BOSS_APPROVE"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := uc.ReviewEngineeringMaterialRequest(ctx, financeMaterialRequestInput(request)); err != nil {
		t.Fatal(err)
	}
}

func prepareMaterialRequestFixture(t *testing.T, ctx context.Context, data *Data, key string) materialRequestFixture {
	t.Helper()
	return prepareMaterialRequestFixtureWithDemand(t, ctx, data, key, materialRequestDemand{
		ordered: "1000", samples: "12", usage: "0.1", loss: "0.1", precision: 6,
	})
}

func prepareMaterialRequestFixtureWithDemand(t *testing.T, ctx context.Context, data *Data, key string, demand materialRequestDemand) materialRequestFixture {
	t.Helper()
	client := data.postgres
	repo := NewSalesOrderRepo(data, log.NewStdLogger(io.Discard))
	uc := biz.NewSalesOrderUsecase(repo)
	customer := createSalesOrderTestCustomer(t, ctx, client, key+"-C", true)
	unit := createSalesOrderTestUnit(t, ctx, client, key+"-U", true)
	materialUnit := client.Unit.Create().SetCode(key + "-LENGTH").SetName("码").SetPrecision(demand.precision).SaveX(ctx)
	product := createSalesOrderTestProduct(t, ctx, client, unit.ID, key+"-P", true)
	order := client.SalesOrder.Create().SetOrderNo(key).SetCustomerID(customer.ID).SetOrderDate(time.Now()).SetCurrency("CNY").SaveX(ctx)
	line := client.SalesOrderItem.Create().SetSalesOrderID(order.ID).SetLineNo(1).SetUnitID(unit.ID).SetCustomerProductNo(key + "-STYLE").SetRequestedProductName("定制玩偶").SetOrderedQuantity(decimal.RequireFromString(demand.ordered)).SetPreShipmentSampleQuantity(decimal.RequireFromString(demand.samples)).SaveX(ctx)
	bom := client.BOMHeader.Create().SetProductID(product.ID).SetVersion("V1").SaveX(ctx)
	createTestPaymentMethodChoice(t, ctx, client, "货到付款")
	for i := 0; i < 2; i++ {
		vendor := client.Supplier.Create().SetCode(fmt.Sprintf("%s-V%d", key, i)).SetName(fmt.Sprintf("材料厂%d", i)).SetDefaultPaymentMethod("货到付款").SetDefaultInvoiceRequired(false).SaveX(ctx)
		material := client.Material.Create().SetCode(fmt.Sprintf("%s-M%d", key, i)).SetName("短绒").SetDefaultUnitID(materialUnit.ID).SetSupplierID(vendor.ID).SetSupplierItemNo("A10").SetColor("01").SaveX(ctx)
		for j := 0; j < 2-i; j++ {
			client.BOMItem.Create().SetBomHeaderID(bom.ID).SetMaterialID(material.ID).SetUnitID(materialUnit.ID).SetPosition(fmt.Sprintf("部位%d", j)).SetNote(fmt.Sprintf("按样核对部位%d", j)).SetPieceCount("2").SetQuantity(decimal.RequireFromString(demand.usage)).SetLossRate(decimal.RequireFromString(demand.loss)).SaveX(ctx)
		}
	}
	{
		order = client.SalesOrder.GetX(ctx, order.ID)
		_, err := uc.SaveSalesOrderEngineering(ctx, &biz.SalesOrderEngineeringMutation{SalesOrderID: order.ID, ExpectedVersion: order.Version, ActorID: 11, Complete: true, Items: []biz.SalesOrderEngineeringItemMutation{{ID: line.ID, ProductID: product.ID, BOMID: &bom.ID, ExpectedBOMVersion: bom.UpdatedAt.UnixMicro()}}})
		if err != nil {
			t.Fatalf("complete engineering: %v", err)
		}
	}
	// Completion prepares the BOM before the commercial order becomes active.
	bom = client.BOMHeader.GetX(ctx, bom.ID)
	order = client.SalesOrder.UpdateOneID(order.ID).SetLifecycleStatus(biz.SalesOrderStatusActive).SaveX(ctx)
	return materialRequestFixture{repo: repo, uc: uc, order: order, line: line, bom: bom}
}
func submitMaterialRequestFixture(t *testing.T, ctx context.Context, f materialRequestFixture) *biz.EngineeringMaterialRequest {
	t.Helper()
	preview, err := f.uc.GetEngineeringMaterialRequest(ctx, f.order.ID, true)
	if err != nil {
		t.Fatal(err)
	}
	if len(preview.Issues) != 0 || len(preview.Items) != 2 || len(preview.Sources) != 3 {
		t.Fatalf("unexpected preview: %+v", preview)
	}
	if preview.Items[0].RequiredQuantity.String() != "222.64" || preview.Items[1].RequiredQuantity.String() != "111.32" {
		t.Fatalf("grouped source quantities: %+v", preview.Items)
	}
	submitted, err := f.uc.SubmitEngineeringMaterialRequest(ctx, &biz.EngineeringMaterialSubmit{SalesOrderID: f.order.ID, ExpectedVersion: preview.SourceOrderVersion, ExpectedSourceHash: preview.SourceHash, ActorID: 11})
	if err != nil {
		t.Fatal(err)
	}
	if submitted.SourceHash != preview.SourceHash {
		t.Fatalf("stored source changed hash: %s %s", submitted.SourceHash, preview.SourceHash)
	}
	return submitted
}
func financeMaterialRequestInput(request *biz.EngineeringMaterialRequest) *biz.EngineeringMaterialReview {
	in := &biz.EngineeringMaterialReview{ID: request.ID, ExpectedVersion: request.Version, ActorID: 33, Action: "FINANCE_APPROVE"}
	return in
}

func TestEngineeringMaterialRequestPaymentMethodDirectoryGuardRollsBackApproval(t *testing.T) {
	ctx := context.Background()
	_, client := openSalesOrderRepoTest(t, "material_request_payment_directory")
	defer mustCloseEntClient(t, client)
	f := prepareMaterialRequestFixture(t, ctx, &Data{postgres: client}, "REQUEST-PAYMENT")
	request := submitMaterialRequestFixture(t, ctx, f)
	boss, err := f.uc.ReviewEngineeringMaterialRequest(ctx, &biz.EngineeringMaterialReview{ID: request.ID, ExpectedVersion: request.Version, ActorID: 22, Action: "BOSS_APPROVE"})
	if err != nil {
		t.Fatal(err)
	}
	client.PaymentMethodPreference.Update().SetIsRecommended(false).SaveX(ctx)
	if _, err := f.uc.ReviewEngineeringMaterialRequest(ctx, financeMaterialRequestInput(boss)); !errors.Is(err, biz.ErrPaymentMethodUnavailable) {
		t.Fatalf("disabled supplier default generated a new purchase order: %v", err)
	}
	stored := client.EngineeringMaterialRequest.GetX(ctx, request.ID)
	if stored.Status != biz.MaterialRequestBossApproved || stored.Version != boss.Version || client.PurchaseOrder.Query().CountX(ctx) != 0 {
		t.Fatal("rejected directory choice left approval or purchase changes")
	}
	client.PaymentMethodPreference.Update().SetIsRecommended(true).SaveX(ctx)
	if _, err := f.uc.ReviewEngineeringMaterialRequest(ctx, financeMaterialRequestInput(boss)); err != nil {
		t.Fatalf("retry after restoring the shared choice: %v", err)
	}
}

func TestEngineeringMaterialRequestApprovalAndPurchaseGeneration(t *testing.T) {
	ctx := context.Background()
	_, client := openSalesOrderRepoTest(t, "material_request_flow")
	defer mustCloseEntClient(t, client)
	f := prepareMaterialRequestFixture(t, ctx, &Data{postgres: client}, "REQUEST-FLOW")
	request := submitMaterialRequestFixture(t, ctx, f)
	if _, err := f.uc.ReviewEngineeringMaterialRequest(ctx, financeMaterialRequestInput(request)); !errors.Is(err, biz.ErrMaterialRequestReviewInvalid) {
		t.Fatalf("finance before boss: %v", err)
	}
	boss, err := f.uc.ReviewEngineeringMaterialRequest(ctx, &biz.EngineeringMaterialReview{ID: request.ID, ExpectedVersion: request.Version, ActorID: 22, Action: "BOSS_APPROVE"})
	if err != nil {
		t.Fatal(err)
	}
	in := financeMaterialRequestInput(boss)
	in.ActorID = 22
	if _, err := f.uc.ReviewEngineeringMaterialRequest(ctx, in); !errors.Is(err, biz.ErrMaterialRequestReviewInvalid) {
		t.Fatalf("same reviewer twice: %v", err)
	}
	in.ActorID = 33
	note := "用料已核对"
	in.Note = &note
	financeTask := materialWorkflowTask(t, ctx, client, biz.WorkflowMaterialFinanceReviewGroup, request.ID, "ready")
	bossTask := materialWorkflowTask(t, ctx, client, biz.WorkflowMaterialBossReviewGroup, request.ID, "done")
	in.WorkflowTaskID = financeTask.ID
	in.ExpectedTaskVersion = financeTask.Version
	beforeEvents := client.WorkflowTaskEvent.Query().Where(workflowtaskevent.TaskID(financeTask.ID)).CountX(ctx)
	approved, err := f.uc.ReviewEngineeringMaterialRequest(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	if approved.Status != biz.MaterialRequestApproved || len(approved.PurchaseOrders) != 2 {
		t.Fatalf("approval result: %+v", approved)
	}
	assertMaterialPurchaseResult(t, ctx, client, request)

	again, err := f.uc.ReviewEngineeringMaterialRequest(ctx, in)
	if err != nil || again.ID != approved.ID || client.PurchaseOrder.Query().CountX(ctx) != 2 {
		t.Fatalf("approval replay duplicated orders: %v", err)
	}
	audit := &adminManageRepo{data: &Data{postgres: client, sqlDialect: "sqlite3"}}
	for kind, count := range map[string]int{"engineering_material_request": 3, "purchase_order": 2} {
		rows, err := audit.ListRuntimeAuditEvents(ctx, biz.RuntimeAuditEventListFilter{Source: biz.BusinessAuditSource, Access: allAuditAccess(), TargetType: kind})
		if err != nil || rows.Total != count {
			t.Fatalf("approval replay %s: got %d events, err=%v", kind, rows.Total, err)
		}
	}
	changedNote := "不同的审核意见"
	for _, test := range []struct {
		name   string
		change func(*biz.EngineeringMaterialReview)
	}{
		{"changed note", func(in *biz.EngineeringMaterialReview) { in.Note = &changedNote }},
		{"wrong source version", func(in *biz.EngineeringMaterialReview) { in.ExpectedVersion = approved.Version }},
		{"wrong task", func(in *biz.EngineeringMaterialReview) { in.WorkflowTaskID = bossTask.ID }},
		{"wrong task version", func(in *biz.EngineeringMaterialReview) { in.ExpectedTaskVersion++ }},
	} {
		t.Run(test.name, func(t *testing.T) {
			changed := *in
			test.change(&changed)
			if _, err := f.uc.ReviewEngineeringMaterialRequest(ctx, &changed); !errors.Is(err, biz.ErrMaterialRequestConflict) {
				t.Fatalf("different approval intent replayed: %v", err)
			}
		})
	}
	if client.PurchaseOrder.Query().Where(purchaseorder.EngineeringMaterialRequestID(request.ID)).CountX(ctx) != 2 ||
		client.WorkflowTaskEvent.Query().Where(workflowtaskevent.TaskID(financeTask.ID)).CountX(ctx) != beforeEvents+1 {
		t.Fatal("approval replay duplicated the purchase result or completion event")
	}

	if client.InventoryTxn.Query().CountX(ctx) != 0 || client.PurchaseReceipt.Query().CountX(ctx) != 0 {
		t.Fatal("approval fabricated warehouse facts")
	}
	before := client.SalesOrder.GetX(ctx, f.order.ID)
	_, err = f.uc.SaveSalesOrderEngineering(ctx, &biz.SalesOrderEngineeringMutation{SalesOrderID: before.ID, ExpectedVersion: before.Version, ActorID: 11, Items: []biz.SalesOrderEngineeringItemMutation{{ID: f.line.ID}}})
	if !errors.Is(err, biz.ErrSalesOrderEngineeringDependency) {
		t.Fatalf("approved source replacement: %v", err)
	}
}
func TestEngineeringMaterialRequestSourceChangeAndRejection(t *testing.T) {
	ctx := context.Background()
	_, client := openSalesOrderRepoTest(t, "material_request_source")
	defer mustCloseEntClient(t, client)
	f := prepareMaterialRequestFixture(t, ctx, &Data{postgres: client}, "REQUEST-SOURCE")
	request := submitMaterialRequestFixture(t, ctx, f)
	original := request.Items[0].SupplierID
	replacement := client.Supplier.Create().SetCode("OTHER-SUPPLIER").SetName("其他厂商").SaveX(ctx)
	client.Material.UpdateOneID(request.Items[0].MaterialID).SetSupplierID(replacement.ID).SaveX(ctx)
	_, err := f.uc.ReviewEngineeringMaterialRequest(ctx, &biz.EngineeringMaterialReview{ID: request.ID, ExpectedVersion: request.Version, ActorID: 22, Action: "BOSS_APPROVE"})
	if !errors.Is(err, biz.ErrMaterialRequestConflict) {
		t.Fatalf("changed source approved: %v", err)
	}
	note := "核对厂商后重新提交"
	rejected, err := f.uc.ReviewEngineeringMaterialRequest(ctx, &biz.EngineeringMaterialReview{ID: request.ID, ExpectedVersion: request.Version, ActorID: 22, Action: "REJECT", ReviewStage: "BOSS", Note: &note})
	if err != nil || rejected.Status != biz.MaterialRequestRejected {
		t.Fatalf("reject source: %v", err)
	}
	client.Material.UpdateOneID(request.Items[0].MaterialID).SetSupplierID(original).SaveX(ctx)
	resubmitted := submitMaterialRequestFixture(t, ctx, f)
	if resubmitted.ID == request.ID {
		t.Fatal("rejection history overwritten")
	}
	if client.EngineeringMaterialRequest.Query().Where(engineeringmaterialrequest.SalesOrderID(f.order.ID)).CountX(ctx) != 2 {
		t.Fatal("review history missing")
	}
}

func TestSourceDocumentPostgresEngineeringMaterialConcurrentApproval(t *testing.T) {
	data, _ := openPurchaseReceiptPostgresTestData(t)
	ctx := context.Background()
	f := prepareMaterialRequestFixture(t, ctx, data, "PG-MATERIAL-"+postgresTestSuffix())
	request := submitMaterialRequestFixture(t, ctx, f)
	boss, err := f.uc.ReviewEngineeringMaterialRequest(ctx, &biz.EngineeringMaterialReview{ID: request.ID, ExpectedVersion: request.Version, ActorID: 22, Action: "BOSS_APPROVE"})
	if err != nil {
		t.Fatal(err)
	}
	in := financeMaterialRequestInput(boss)
	task := materialWorkflowTask(t, ctx, data.postgres, biz.WorkflowMaterialFinanceReviewGroup, request.ID, "ready")
	beforeEvents := data.postgres.WorkflowTaskEvent.Query().Where(workflowtaskevent.TaskID(task.ID)).CountX(ctx)
	results := make([]*biz.EngineeringMaterialRequest, 2)
	start := make(chan struct{})
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range errs {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			<-start
			results[i], errs[i] = f.uc.ReviewEngineeringMaterialRequest(ctx, in)
		}(i)
	}
	close(start)
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	assertMaterialPurchaseResult(t, ctx, data.postgres, request)
	current, err := f.uc.GetEngineeringMaterialRequestByID(ctx, f.order.ID, request.ID)
	if err != nil || current.Status != biz.MaterialRequestApproved || current.Version != boss.Version+1 {
		t.Fatalf("concurrent approval version/status: %+v %v", current, err)
	}
	persisted := data.postgres.PurchaseOrder.Query().Where(purchaseorder.EngineeringMaterialRequestID(request.ID)).AllX(ctx)
	for _, result := range results {
		if result.Status != current.Status || result.Version != current.Version || len(result.PurchaseOrders) != len(current.PurchaseOrders) {
			t.Fatalf("concurrent replay returned a different result: %+v", result)
		}
		wantIDs := make(map[int]int, len(persisted))
		for _, row := range persisted {
			wantIDs[row.ID] = row.SupplierID
		}
		for _, po := range result.PurchaseOrders {
			if supplierID, ok := wantIDs[po.ID]; !ok || supplierID != po.SupplierID {
				t.Fatal("replay returned a duplicate or incorrect supplier purchase")
			}
			delete(wantIDs, po.ID)
		}
		if len(wantIDs) != 0 {
			t.Fatal("replay omitted part of the purchase result set")
		}
	}
	done := materialWorkflowTask(t, ctx, data.postgres, biz.WorkflowMaterialFinanceReviewGroup, request.ID, "done")
	if done.Version != task.Version+1 || data.postgres.WorkflowTaskEvent.Query().Where(workflowtaskevent.TaskID(task.ID)).CountX(ctx) != beforeEvents+1 {
		t.Fatal("concurrent approval duplicated task completion or audit event")
	}

}

func TestProductionReleaseRequiresMaterialApprovalAndCurrentEngineeringBOM(t *testing.T) {
	ctx := context.Background()
	data, client := openInventoryRepoTestData(t, "production_engineering_gate")
	createProductionWIPRouteProcesses(t, ctx, client)
	defer mustCloseEntClient(t, client)
	actor := client.AdminUser.Create().SetUsername("engineering-gate-actor").SetPasswordHash("test-hash").SaveX(ctx)
	f := prepareMaterialRequestFixture(t, ctx, data, "ENGINEERING-GATE")
	line := client.SalesOrderItem.GetX(ctx, f.line.ID)
	production := biz.NewProductionOrderUsecase(NewProductionOrderRepo(data, log.NewStdLogger(io.Discard)))
	created, err := production.CreateDraft(ctx, &biz.ProductionOrderCreate{Draft: biz.ProductionOrderDraft{OrderNo: "MO-ENGINEERING-GATE", Items: []biz.ProductionOrderDraftItem{{RouteCode: stringPtr(biz.ProductionWIPRoutePlushSewHandV1), LineNo: 1, ProductID: line.ProductID, UnitID: line.UnitID, SalesOrderItemID: &line.ID, BOMHeaderID: &f.bom.ID, PlannedQuantity: decimal.NewFromInt(10)}}}, ActorID: actor.ID, IdempotencyKey: "engineering-gate-create"})
	if err != nil {
		t.Fatal(err)
	}
	action := &biz.ProductionOrderAction{ID: created.Order.ID, ExpectedVersion: created.Order.Version, ActorID: actor.ID, IdempotencyKey: "engineering-gate-release"}
	if _, err = production.Release(ctx, action); !errors.Is(err, biz.ErrMaterialRequestNotReady) {
		t.Fatalf("release before material approval: %v", err)
	}
	request := submitMaterialRequestFixture(t, ctx, f)
	request, err = f.uc.ReviewEngineeringMaterialRequest(ctx, &biz.EngineeringMaterialReview{ID: request.ID, ExpectedVersion: request.Version, ActorID: 22, Action: "BOSS_APPROVE"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.uc.ReviewEngineeringMaterialRequest(ctx, financeMaterialRequestInput(request)); err != nil {
		t.Fatal(err)
	}
	part := client.BOMItem.Query().Where(bomitem.BomHeaderID(f.bom.ID)).FirstX(ctx)
	client.BOMItem.UpdateOneID(part.ID).SetQuantity(decimal.NewFromInt(9)).SaveX(ctx)
	if _, err = production.Release(ctx, action); !errors.Is(err, biz.ErrSalesOrderEngineeringNotReady) {
		t.Fatalf("release using changed sampled BOM: %v", err)
	}
	if client.ProductionOrder.GetX(ctx, created.Order.ID).Status != biz.ProductionOrderStatusDraft {
		t.Fatal("failed release changed order")
	}
}
