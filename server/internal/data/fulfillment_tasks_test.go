package data

import (
	"context"
	"io"
	"testing"

	"github.com/go-kratos/kratos/v2/log"
	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/qualityinspection"
	"server/internal/data/model/ent/workflowtask"
)

func assertFulfillmentTask(t *testing.T, ctx context.Context, client *ent.Client, kind string, id int, status, role string) *ent.WorkflowTask {
	t.Helper()
	task := client.WorkflowTask.Query().Where(workflowtask.TaskCode(biz.WorkflowSourceTaskCode("handoff_"+kind, id))).OnlyX(ctx)
	if task.TaskStatusKey != status || task.OwnerRoleKey != role {
		t.Fatalf("%s: status=%s owner=%s, expected %s/%s", kind, task.TaskStatusKey, task.OwnerRoleKey, status, role)
	}
	if !biz.IsTrustedFulfillmentTask(entWorkflowTaskToBiz(task)) {
		t.Fatalf("untrusted %s task", kind)
	}
	return task
}

func TestFulfillmentReceiptQualityInboundAndReplay(t *testing.T) {
	ctx := context.Background()
	data, client := openInventoryRepoTestData(t, "fulfillment_receipt")
	f := createInventoryTestFixtures(t, ctx, client)
	item := createApprovedPurchaseOrderItemForReceiptTest(t, ctx, client, f, "HANDOFF", mustDecimal(t, "10"))
	uc := biz.NewInventoryUsecase(NewInventoryRepo(data, log.NewStdLogger(io.Discard)))
	if _, err := NewPurchaseOrderRepo(data, log.NewStdLogger(io.Discard)).UpdatePurchaseOrderLifecycle(ctx, item.PurchaseOrderID, biz.PurchaseOrderStatusApproved); err != nil {
		t.Fatal(err)
	}
	in := &biz.PurchaseReceiptFromPurchaseOrderCreate{AllRemaining: true, PurchaseOrderID: item.PurchaseOrderID, ReceiptNo: "PR-HANDOFF", WarehouseID: f.warehouseID, IdempotencyKey: "handoff-receipt"}
	receipt, err := uc.CreatePurchaseReceiptFromPurchaseOrder(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	assertFulfillmentTask(t, ctx, client, "purchase_arrival", item.PurchaseOrderID, "done", biz.WarehouseRoleKey)
	assertFulfillmentTask(t, ctx, client, "receipt_quality", receipt.QualityInspections[0].ID, "ready", biz.QualityRoleKey)
	assertFulfillmentTask(t, ctx, client, "receipt_inbound", receipt.ID, "blocked", biz.WarehouseRoleKey)
	assertInventoryTxnCount(t, ctx, client, 0)
	count := client.WorkflowTask.Query().CountX(ctx)
	if _, err := uc.CreatePurchaseReceiptFromPurchaseOrder(ctx, in); err != nil {
		t.Fatal(err)
	}
	if client.WorkflowTask.Query().CountX(ctx) != count {
		t.Fatal("retry duplicated tasks")
	}
	passAllPurchaseReceiptQualityInspections(t, ctx, uc, receipt.ID)
	assertFulfillmentTask(t, ctx, client, "receipt_quality", receipt.QualityInspections[0].ID, "done", biz.QualityRoleKey)
	assertFulfillmentTask(t, ctx, client, "receipt_inbound", receipt.ID, "ready", biz.WarehouseRoleKey)
	assertInventoryTxnCount(t, ctx, client, 0)
	if _, err := uc.PostPurchaseReceipt(ctx, receipt.ID); err != nil {
		t.Fatal(err)
	}
	done := assertFulfillmentTask(t, ctx, client, "receipt_inbound", receipt.ID, "done", biz.WarehouseRoleKey)
	assertInventoryTxnCount(t, ctx, client, 1)
	if _, err := uc.PostPurchaseReceipt(ctx, receipt.ID); err != nil {
		t.Fatal(err)
	}
	if again := assertFulfillmentTask(t, ctx, client, "receipt_inbound", receipt.ID, "done", biz.WarehouseRoleKey); again.Version != done.Version {
		t.Fatal("replay changed task history")
	}
}

func TestFulfillmentReceiptRejectCorrectionAndCancellation(t *testing.T) {
	ctx := context.Background()
	data, client := openInventoryRepoTestData(t, "fulfillment_rejection")
	f := createInventoryTestFixtures(t, ctx, client)
	item := createApprovedPurchaseOrderItemForReceiptTest(t, ctx, client, f, "REJECT", mustDecimal(t, "10"))
	uc := biz.NewInventoryUsecase(NewInventoryRepo(data, log.NewStdLogger(io.Discard)))
	receipt, err := uc.CreatePurchaseReceiptFromPurchaseOrder(ctx, &biz.PurchaseReceiptFromPurchaseOrderCreate{AllRemaining: true, PurchaseOrderID: item.PurchaseOrderID, ReceiptNo: "PR-REJECT", WarehouseID: f.warehouseID})
	if err != nil {
		t.Fatal(err)
	}
	qi := receipt.QualityInspections[0]
	if _, err := uc.RejectQualityInspection(ctx, approximateQualityInspectionDecision(qi.ID, biz.QualityInspectionResultReject)); err != nil {
		t.Fatal(err)
	}
	assertFulfillmentTask(t, ctx, client, "receipt_exception", receipt.ID, "ready", biz.PurchaseRoleKey)
	if _, err := uc.PostPurchaseReceipt(ctx, receipt.ID); err == nil {
		t.Fatal("rejected arrival was posted")
	}
	if _, err := uc.CancelPostedPurchaseReceipt(ctx, receipt.ID); err != nil {
		t.Fatal(err)
	}
	assertFulfillmentTask(t, ctx, client, "receipt_inbound", receipt.ID, "withdrawn", biz.WarehouseRoleKey)
	assertFulfillmentTask(t, ctx, client, "receipt_exception", receipt.ID, "withdrawn", biz.PurchaseRoleKey)
	assertFulfillmentTask(t, ctx, client, "purchase_arrival", item.PurchaseOrderID, "ready", biz.WarehouseRoleKey)
	assertInventoryTxnCount(t, ctx, client, 0)
}

func TestFulfillmentTaskConflictRollsBackReceiving(t *testing.T) {
	ctx := context.Background()
	data, client := openInventoryRepoTestData(t, "fulfillment_atomic")
	f := createInventoryTestFixtures(t, ctx, client)
	item := createApprovedPurchaseOrderItemForReceiptTest(t, ctx, client, f, "ATOMIC", mustDecimal(t, "10"))
	uc := biz.NewInventoryUsecase(NewInventoryRepo(data, log.NewStdLogger(io.Discard)))
	client.WorkflowTask.Create().SetTaskCode(biz.WorkflowSourceTaskCode("handoff_receipt_quality", 1)).SetTaskName("冲突任务").SetTaskStatusKey("ready").SetTaskGroup("manual").SetSourceType("manual").SetSourceID(1).SetOwnerRoleKey(biz.QualityRoleKey).SaveX(ctx)

	_, err := uc.CreatePurchaseReceiptFromPurchaseOrder(ctx, &biz.PurchaseReceiptFromPurchaseOrderCreate{AllRemaining: true, PurchaseOrderID: item.PurchaseOrderID, ReceiptNo: "PR-ATOMIC", WarehouseID: f.warehouseID})
	if err == nil {
		t.Fatal("expected source task conflict")
	}
	if client.PurchaseReceipt.Query().CountX(ctx) != 0 || client.QualityInspection.Query().CountX(ctx) != 0 || client.WorkflowTask.Query().CountX(ctx) != 1 {
		t.Fatal("source or task escaped rollback")
	}
}

func TestFulfillmentSequentialQualityHandsOffToProduction(t *testing.T) {
	f := openProductionWIPQualityTestFixture(t, "fulfillment_wip_quality")
	gates := []string{biz.ProductionWIPQualityGateFinishedGoods, biz.ProductionWIPQualityGateSampling}
	b := f.createWaitingBatch(t, "HANDOFF", gates)
	current := b.inspection
	for step, gate := range gates {
		if current.GateCode == nil || *current.GateCode != gate {
			t.Fatalf("expected %s, got %+v", gate, current)
		}
		if _, err := f.uc.SubmitQualityInspection(f.ctx, current.ID); err != nil {
			t.Fatal(err)
		}
		code := biz.WorkflowSourceTaskCode("handoff_production_completion", b.batch.ID)
		if f.client.WorkflowTask.Query().Where(workflowtask.TaskCode(code), workflowtask.TaskStatusKey("ready")).ExistX(f.ctx) {
			t.Fatalf("warehouse received a completion task before %s passed", gate)
		}
		assertFulfillmentTask(t, f.ctx, f.client, "production_quality", current.ID, "ready", biz.QualityRoleKey)
		if _, err := f.uc.PassQualityInspection(f.ctx, approximateQualityInspectionDecision(current.ID, biz.QualityInspectionResultPass)); err != nil {
			t.Fatal(err)
		}
		assertFulfillmentTask(t, f.ctx, f.client, "production_quality", current.ID, "done", biz.QualityRoleKey)
		if step+1 < len(gates) {
			current = f.client.QualityInspection.Query().Where(qualityinspection.ProductionWipBatchID(b.batch.ID), qualityinspection.Status("DRAFT")).OnlyX(f.ctx)
			assertFulfillmentTask(t, f.ctx, f.client, "production_quality", current.ID, "ready", biz.QualityRoleKey)
		}
	}
	assertFulfillmentTask(t, f.ctx, f.client, "production_completion", b.batch.ID, "ready", biz.WarehouseRoleKey)
	assertFulfillmentTask(t, f.ctx, f.client, "production_packaging_transfer", b.batch.ID, "blocked", biz.WarehouseRoleKey)
	assertInventoryTxnCount(t, f.ctx, f.client, 0)
}

func TestFulfillmentOutsourcingQualityRequestTracksSourceAndCancellation(t *testing.T) {
	ctx := t.Context()
	data, client := openInventoryRepoTestData(t, "fulfillment_outsourcing_quality_request")
	f := createInventoryTestFixtures(t, ctx, client)
	logger := log.NewStdLogger(io.Discard)
	inventory := biz.NewInventoryUsecase(NewInventoryRepo(data, logger))
	operational := biz.NewOperationalFactUsecase(NewOperationalFactRepo(data, logger))
	actor := client.AdminUser.Create().SetUsername("quality-request-owner").SetPasswordHash("test-password-hash").SaveX(ctx)
	fact := createPostedOutsourcingReturnForQuality(t, ctx, client, inventory, operational, f, actor.ID, "QUALITY-REQUEST")
	ready := assertFulfillmentTask(t, ctx, client, "outsourcing_quality_request", fact.ID, "ready", biz.QualityRoleKey)
	if *ready.RequiredCapabilityKey != biz.PermissionQualityInspectionCreate || *ready.SourceNo != fact.FactNo {
		t.Fatalf("request must expose the actual return and quality capability: %#v", ready)
	}
	beforeFact := receivingJSON(t, client.OutsourcingFact.GetX(ctx, fact.ID))
	beforeLedger := client.InventoryTxn.Query().CountX(ctx)
	input := &biz.QualityInspectionFromOutsourcingReturnCreate{InspectionNo: "QI-QUALITY-REQUEST", OutsourcingFactID: fact.ID}
	draft, err := inventory.CreateQualityInspectionFromOutsourcingReturn(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	done := assertFulfillmentTask(t, ctx, client, "outsourcing_quality_request", fact.ID, "done", biz.QualityRoleKey)
	assertFulfillmentTask(t, ctx, client, "outsourcing_quality", draft.ID, "ready", biz.QualityRoleKey)
	if _, err := inventory.CreateQualityInspectionFromOutsourcingReturn(ctx, input); err != nil {
		t.Fatal(err)
	}
	if again := assertFulfillmentTask(t, ctx, client, "outsourcing_quality_request", fact.ID, "done", biz.QualityRoleKey); again.Version != done.Version {
		t.Fatal("exact quality-create replay changed the source request task")
	}
	if _, err := inventory.CancelQualityInspection(ctx, draft.ID, stringPtr("模拟撤销待检草稿，重新安排质检")); err != nil {
		t.Fatal(err)
	}
	resumed := assertFulfillmentTask(t, ctx, client, "outsourcing_quality_request", fact.ID, "ready", biz.QualityRoleKey)
	if resumed.ID != ready.ID || resumed.Version <= done.Version || resumed.CompletedAt != nil {
		t.Fatalf("cancelled draft must reopen the same source request: %#v", resumed)
	}
	if receivingJSON(t, client.OutsourcingFact.GetX(ctx, fact.ID)) != beforeFact || client.InventoryTxn.Query().CountX(ctx) != beforeLedger {
		t.Fatal("quality request and draft cancellation changed the return or inventory ledger")
	}
	if _, err := operational.CancelPostedOutsourcingFact(ctx, operationalFactStatusMutation(fact.ID, fact.Version, actor.ID, "模拟撤销回货")); err != nil {
		t.Fatal(err)
	}
	assertFulfillmentTask(t, ctx, client, "outsourcing_quality_request", fact.ID, "withdrawn", biz.QualityRoleKey)
}
