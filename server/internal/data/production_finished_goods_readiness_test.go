package data

import (
	"context"
	"errors"
	"fmt"
	"io"
	"sync"
	"testing"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
	"server/internal/biz"
)

func TestProductionReceiptRequiresReleasedHandwork(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "receipt_quality_gate")
	createProductionWIPRouteProcesses(t, ctx, f.client)
	flow := releaseProductionWIPRoute(t, ctx, f, "MO-RECEIPT-QC", 10, false)
	_, handwork := acceptProductionHandworkBatchForReworkTest(t, ctx, f.client, f.uc, f.actorID, flow, "receipt-qc")
	warehouse := createTestProductWarehouse(t, ctx, f.client, "RECEIPT-QC-WH")
	facts := biz.NewOperationalFactUsecase(NewOperationalFactRepo(f.data, log.NewStdLogger(io.Discard)))
	lot := "RECEIPT-QC-LOT"
	input := &biz.ProductionCompletionFromOrderCreate{
		FactNo: "PF-RECEIPT-QC", ProductionOrderID: flow.ProductionOrderID, ProductionOrderItemID: handwork.ProductionOrderItemID,
		ProductionWIPBatchID: handwork.ID, WarehouseID: warehouse.ID, NewLotNo: &lot, Quantity: decimal.NewFromInt(6), IdempotencyKey: "receipt-qc-create",
	}
	setStatus := func(status string) {
		f.client.ProductionWIPBatch.UpdateOneID(handwork.ID).SetStatus(status).AddVersion(1).SaveX(ctx)
	}
	for _, status := range []string{biz.ProductionWIPStatusWaitingQuality, biz.ProductionWIPStatusRejected} {
		setStatus(status)
		if _, err := facts.CreateProductionCompletionFromOrder(ctx, input); !errors.Is(err, biz.ErrProductionWIPInvalidTransition) {
			t.Fatalf("%s draft err = %v", status, err)
		}
	}
	setStatus(biz.ProductionWIPStatusAccepted)
	draft, err := facts.CreateProductionCompletionFromOrder(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	for _, status := range []string{biz.ProductionWIPStatusWaitingQuality, biz.ProductionWIPStatusRejected} {
		setStatus(status)
		if _, err := facts.PostProductionFact(ctx, operationalFactStatusMutation(draft.ID, draft.Version, f.actorID, "")); !errors.Is(err, biz.ErrProductionWIPInvalidTransition) {
			t.Fatalf("%s posting err = %v", status, err)
		}
	}
	if got := f.client.ProductionFact.GetX(ctx, draft.ID); got.Status != biz.OperationalFactStatusDraft || got.PostedAt != nil {
		t.Fatal("blocked receipt was posted")
	}
	setStatus(biz.ProductionWIPStatusAccepted)
	if _, err := facts.PostProductionFact(ctx, operationalFactStatusMutation(draft.ID, draft.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}
}

func TestProductionFinishedGoodsPartialPackingAndShipment(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "partial_packing_shipment")
	createProductionWIPRouteProcesses(t, ctx, f.client)
	testProductionFinishedGoodsPartialPackingAndShipment(t, f)
}

func TestProductionOrderPostgresFinishedGoodsReadiness(t *testing.T) {
	pg := openProductionOrderPGFixture(t)
	ensureProductionWIPRouteProcessesForPostgresRace(t, context.Background(), pg.client, pg.suffix)
	f := productionOrderTestFixture{uc: pg.uc, data: pg.data, client: pg.client, actorID: pg.actorID, unitID: pg.unitID, materialID: pg.materialID, productID: pg.productID, skuID: pg.skuID, salesItemID: pg.salesItemID, bomID: *pg.item.BOMHeaderID}
	testProductionFinishedGoodsPartialPackingAndShipment(t, f)
}

func testProductionFinishedGoodsPartialPackingAndShipment(t *testing.T, f productionOrderTestFixture) {
	t.Helper()
	ctx := context.Background()
	suffix := postgresTestSuffix()
	flow := releaseProductionWIPRoute(t, ctx, f, "MO-PACK-PART-"+suffix, 10, false)
	flow, handwork := acceptProductionHandworkBatchForReworkTest(t, ctx, f.client, f.uc, f.actorID, flow, "partial-packing-"+suffix)
	warehouse := createTestProductWarehouse(t, ctx, f.client, "PACK-PART-WH-"+suffix)
	facts := biz.NewOperationalFactUsecase(NewOperationalFactRepo(f.data, log.NewStdLogger(io.Discard)))
	inv := biz.NewInventoryUsecase(NewInventoryRepo(f.data, log.NewStdLogger(io.Discard)))
	createReceipt := func(no string, quantity int64) *biz.ProductionFact {
		t.Helper()
		lot := no + "-LOT"
		receipt, err := facts.CreateProductionCompletionFromOrder(ctx, &biz.ProductionCompletionFromOrderCreate{
			FactNo: no, ProductionOrderID: flow.ProductionOrderID, ProductionOrderItemID: handwork.ProductionOrderItemID,
			ProductionWIPBatchID: handwork.ID, WarehouseID: warehouse.ID, NewLotNo: &lot, Quantity: decimal.NewFromInt(quantity), IdempotencyKey: no,
		})
		if err != nil {
			t.Fatal(err)
		}
		return receipt
	}
	first, second := createReceipt("PF-PACK-FIRST-"+suffix, 6), createReceipt("PF-PACK-SECOND-"+suffix, 4)
	packOperation := productionWIPOperationForCode(t, flow, biz.ProductionWIPOperationPackaging)
	transfer := func(receiptID int, quantity int64, key string) (*biz.ProductionWIPAggregate, error) {
		current := f.client.ProductionWIPBatch.GetX(ctx, handwork.ID)
		return f.uc.TransferProductionWIPToNextOperation(ctx, &biz.ProductionWIPAction{ProductionOrderID: flow.ProductionOrderID, BatchID: handwork.ID, TargetOperationID: packOperation.ID, FinishedGoodsReceiptID: receiptID, ExpectedVersion: current.Version, ActorID: f.actorID, IdempotencyKey: key, Quantity: decimal.NewFromInt(quantity)})
	}
	if _, err := transfer(first.ID, 3, "packing-draft-source"); !errors.Is(err, biz.ErrProductionOrderFactSourceInvalid) {
		t.Fatalf("unposted source allowed: %v", err)
	}
	for _, receipt := range []*biz.ProductionFact{first, second} {
		if _, err := facts.PostProductionFact(ctx, operationalFactStatusMutation(receipt.ID, receipt.Version, f.actorID, "")); err != nil {
			t.Fatal(err)
		}
	}
	readiness := func(receipt *biz.ProductionFact, want string) {
		t.Helper()
		value, err := productionFinishedGoodsReadiness(ctx, f.client, biz.InventoryBalanceKey{SubjectType: receipt.SubjectType, SubjectID: receipt.SubjectID, ProductSkuID: receipt.ProductSkuID, WarehouseID: receipt.WarehouseID, LotID: receipt.LotID, UnitID: receipt.UnitID})
		if err != nil || value.PendingPackaging.String() != want {
			t.Fatalf("readiness %s=%+v err=%v want pending %s", receipt.FactNo, value, err, want)
		}
	}
	readiness(first, "6")
	readiness(second, "4")
	if _, err := transfer(0, 3, "packing-missing-source"); !errors.Is(err, biz.ErrProductionOrderFactSourceInvalid) {
		t.Fatalf("missing source: %v", err)
	}
	if _, err := transfer(first.ID, 7, "packing-over-source"); !errors.Is(err, biz.ErrProductionWIPQuantityExceeded) {
		t.Fatalf("receipt over-allocation: %v", err)
	}
	// 同一命令在撤权后不能读回原回执。恢复权限后可以重放，但不能重复建批。
	allowed := biz.WithWarehouseDataScope(ctx, biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{warehouse.ID}})
	other := biz.WithWarehouseDataScope(ctx, biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{warehouse.ID + 1}})
	none := biz.WithWarehouseDataScope(ctx, biz.WarehouseDataScope{Mode: biz.DataScopeModeNone})
	guard := func(scope context.Context, action *biz.ProductionWIPAction) {
		t.Helper()
		before := f.client.ProductionWIPEvent.Query().CountX(ctx)
		if result, err := f.uc.ApplyProductionWIPAction(scope, action); !errors.Is(err, biz.ErrDataScopeForbidden) || result != nil {
			t.Fatalf("warehouse scope allowed %s: %v", action.Action, err)
		}
		if f.client.ProductionWIPEvent.Query().CountX(ctx) != before {
			t.Fatal("scope denial wrote an event")
		}
	}
	move := &biz.ProductionWIPAction{Action: biz.ProductionWIPActionTransferToNextOperation, ProductionOrderID: flow.ProductionOrderID, BatchID: handwork.ID, TargetOperationID: packOperation.ID, FinishedGoodsReceiptID: first.ID, ExpectedVersion: f.client.ProductionWIPBatch.GetX(ctx, handwork.ID).Version, ActorID: f.actorID, IdempotencyKey: "packing-first-half", Quantity: decimal.NewFromInt(3)}
	guard(other, move)
	flow, err := f.uc.ApplyProductionWIPAction(allowed, move)
	if err != nil {
		t.Fatal(err)
	}
	guard(other, move)
	guard(none, move)
	replay, err := f.uc.ApplyProductionWIPAction(allowed, move)
	if err != nil || len(replay.Batches) != len(flow.Batches) {
		t.Fatalf("restored receipt: %v", err)
	}
	batch := productionWIPBatchForOperation(t, flow, packOperation.ID)
	if batch.FinishedGoodsReceiptID == nil || *batch.FinishedGoodsReceiptID != first.ID {
		t.Fatal("packing lost exact receipt")
	}
	cancelReason := "重新安排查货包装"
	cancel := &biz.ProductionWIPAction{Action: biz.ProductionWIPActionCancelBatch, ProductionOrderID: flow.ProductionOrderID, BatchID: batch.ID, ExpectedVersion: batch.Version, ActorID: f.actorID, IdempotencyKey: "partial-cancel", Reason: &cancelReason}
	guard(other, cancel)
	if _, err = f.uc.ApplyProductionWIPAction(allowed, cancel); err != nil {
		t.Fatal(err)
	}
	guard(none, cancel)
	cancelledID, cancelledNo := batch.ID, batch.BatchNo
	flow, err = transfer(first.ID, 3, "packing-reallocate-cancelled")
	if err != nil {
		t.Fatalf("reallocate after cancellation: %v", err)
	}
	batch = productionWIPBatchForOperation(t, flow, packOperation.ID)
	if batch.ID == cancelledID || batch.BatchNo == cancelledNo {
		t.Fatal("reallocation reused cancelled batch identity")
	}
	confirmation := flow.PackagingConfirmations[0]
	version := "彩盒确认版"
	if _, err = f.uc.ConfirmProductionWIPPackagingMaterial(ctx, &biz.ProductionWIPAction{ProductionOrderID: flow.ProductionOrderID, ProductionOrderItemID: handwork.ProductionOrderItemID, ExpectedVersion: confirmation.Version, ActorID: f.actorID, IdempotencyKey: "partial-confirm", PackagingVersionSnapshot: &version}); err != nil {
		t.Fatal(err)
	}
	for _, action := range []string{biz.ProductionWIPActionAssignExecution, biz.ProductionWIPActionStartOperation, biz.ProductionWIPActionCompleteOperation} {
		current := f.client.ProductionWIPBatch.GetX(ctx, batch.ID)
		input := &biz.ProductionWIPAction{Action: action, ProductionOrderID: flow.ProductionOrderID, BatchID: batch.ID, ExpectedVersion: current.Version, ActorID: f.actorID, IdempotencyKey: "partial-" + action}
		if action == biz.ProductionWIPActionAssignExecution {
			input.ExecutionMode = biz.ProductionWIPExecutionInHouse
		}
		guard(other, input)
		if _, err = f.uc.ApplyProductionWIPAction(allowed, input); err != nil {
			t.Fatal(err)
		}
		guard(none, input)
		if _, err = f.uc.ApplyProductionWIPAction(allowed, input); err != nil {
			t.Fatalf("allowed retry %s: %v", action, err)
		}
	}
	readiness(first, "3")
	readiness(second, "4")
	// This independently available lot has less book stock than the blocked lot.
	standaloneLot := f.client.InventoryLot.Create().SetSubjectType(first.SubjectType).SetSubjectID(first.SubjectID).
		SetNillableProductSkuID(first.ProductSkuID).SetLotNo("FG-AVAILABLE-" + suffix).SaveX(ctx)
	f.client.InventoryBalance.Create().SetSubjectType(first.SubjectType).SetSubjectID(first.SubjectID).
		SetNillableProductSkuID(first.ProductSkuID).SetWarehouseID(warehouse.ID).SetLotID(standaloneLot.ID).
		SetUnitID(first.UnitID).SetQuantity(decimal.NewFromInt(2)).SaveX(ctx)
	for offset, want := range []struct {
		lotID    int
		quantity string
	}{{*first.LotID, "3"}, {standaloneLot.ID, "2"}, {*second.LotID, "0"}} {
		rows, total, err := inv.ListInventoryBalancesForAccess(ctx, biz.InventoryBalanceFilter{
			SubjectID: first.SubjectID, SubjectType: first.SubjectType, SortBy: biz.InventorySortReadyToShip, SortDirection: "desc", Limit: 1, Offset: offset,
		}, biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{warehouse.ID}})
		if err != nil || total != 3 || len(rows) != 1 || rows[0].LotID == nil || *rows[0].LotID != want.lotID || rows[0].ReadyToShipQuantity.String() != want.quantity {
			t.Fatalf("shipment readiness page %d: rows=%v total=%d err=%v want lot=%d quantity=%s", offset, rows, total, err, want.lotID, want.quantity)
		}
	}
	for offset, want := range []int{*second.LotID, *first.LotID, standaloneLot.ID} {
		rows, total, err := inv.ListInventoryBalancesForAccess(ctx, biz.InventoryBalanceFilter{
			SubjectID: first.SubjectID, SubjectType: first.SubjectType, SortBy: biz.InventorySortPendingPackaging,
			SortDirection: "desc", Limit: 1, Offset: offset,
		}, biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{warehouse.ID}})
		if err != nil || total != 3 || len(rows) != 1 || rows[0].LotID == nil || *rows[0].LotID != want {
			t.Fatalf("pending packing page %d: rows=%v total=%d err=%v want lot=%d", offset, rows, total, err, want)
		}
	}
	shipment := func(receipt *biz.ProductionFact, quantity int64) *biz.Shipment {
		t.Helper()
		no := fmt.Sprintf("SHIP-%d-%d", receipt.ID, quantity)
		row, err := facts.CreateShipmentDraftWithItems(ctx, &biz.ShipmentCreateWithItems{Shipment: &biz.ShipmentCreate{ShipmentNo: no, IdempotencyKey: no}, Items: []*biz.ShipmentItemCreate{{ProductID: receipt.SubjectID, ProductSkuID: receipt.ProductSkuID, WarehouseID: receipt.WarehouseID, LotID: receipt.LotID, UnitID: receipt.UnitID, Quantity: decimal.NewFromInt(quantity)}}})
		if err != nil {
			t.Fatal(err)
		}
		submitAndCompleteShipmentReleaseTaskForTest(t, ctx, f.data, f.client, row.ID)
		return row
	}
	tooMuch, wrongLot, ready := shipment(first, 4), shipment(second, 1), shipment(first, 3)
	for _, row := range []*biz.Shipment{tooMuch, wrongLot} {
		if _, err = facts.ShipShipment(ctx, row.ID); !errors.Is(err, biz.ErrShipmentPackingPending) {
			t.Fatalf("unpacked shipment: %v", err)
		}
	}
	if _, err = facts.ShipShipment(ctx, ready.ID); err != nil {
		t.Fatal(err)
	}
	assertFulfillmentTask(t, ctx, f.client, "shipment_execute", ready.ID, "done", biz.SalesRoleKey)
	assertFulfillmentTask(t, ctx, f.client, "shipment_execute", wrongLot.ID, "ready", biz.SalesRoleKey)
	if _, err = facts.ShipShipment(ctx, ready.ID); err != nil {
		t.Fatalf("shipment replay: %v", err)
	}
	readiness(first, "3")
	if _, err = inv.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{SubjectType: first.SubjectType, SubjectID: first.SubjectID, ProductSkuID: first.ProductSkuID, WarehouseID: first.WarehouseID, LotID: first.LotID, UnitID: first.UnitID, Quantity: decimal.NewFromInt(1), Direction: -1, TxnType: biz.InventoryTxnTransferOut, SourceType: "TEST_TRANSFER", IdempotencyKey: "unpacked-transfer"}); !errors.Is(err, biz.ErrShipmentPackingPending) {
		t.Fatalf("generic stock transfer bypassed packing: %v", err)
	}

	// 两张收仓单合计占满手工批 10 件。拆分再取消只能释放对应收仓单的子批数量。
	if _, err = transfer(first.ID, 3, "pack-first-rest"); err != nil {
		t.Fatal(err)
	}
	flow, err = transfer(second.ID, 4, "pack-second")
	if err != nil {
		t.Fatal(err)
	}
	var parent *biz.ProductionWIPBatch
	for _, row := range flow.Batches {
		if row.FinishedGoodsReceiptID != nil && *row.FinishedGoodsReceiptID == second.ID {
			parent = row
		}
	}
	if parent == nil {
		t.Fatal("missing second packaging batch")
	}
	split := &biz.ProductionWIPAction{Action: biz.ProductionWIPActionSplitBatch,
		ProductionOrderID: flow.ProductionOrderID, BatchID: parent.ID, ExpectedVersion: parent.Version,
		ActorID: f.actorID, IdempotencyKey: "split-pack", Splits: []biz.ProductionWIPSplit{{Quantity: decimal.NewFromInt(1)}, {Quantity: decimal.NewFromInt(3)}},
	}
	guard(other, split)
	flow, err = f.uc.ApplyProductionWIPAction(allowed, split)
	if err != nil {
		t.Fatal(err)
	}
	guard(none, split)
	for _, child := range flow.Batches {
		if child.SourceBatchID == nil || *child.SourceBatchID != parent.ID || !child.Quantity.Equal(decimal.NewFromInt(3)) {
			continue
		}
		_, err = f.uc.CancelProductionWIPBatch(ctx, &biz.ProductionWIPAction{
			ProductionOrderID: flow.ProductionOrderID, BatchID: child.ID, ExpectedVersion: child.Version,
			ActorID: f.actorID, IdempotencyKey: "cancel-pack-child", Reason: &cancelReason,
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	if _, err = transfer(first.ID, 1, "pack-wrong-receipt"); !errors.Is(err, biz.ErrProductionWIPQuantityExceeded) {
		t.Fatalf("wrong receipt: %v", err)
	}
	if _, err = transfer(second.ID, 4, "pack-too-many"); !errors.Is(err, biz.ErrProductionWIPQuantityExceeded) {
		t.Fatalf("over capacity: %v", err)
	}
	if _, err = transfer(second.ID, 3, "pack-again"); err != nil {
		t.Fatalf("reassign cancelled child: %v", err)
	}
	if _, err = transfer(second.ID, 1, "pack-extra"); !errors.Is(err, biz.ErrProductionWIPQuantityExceeded) {
		t.Fatalf("double allocation: %v", err)
	}
	readiness(second, "4")
}

func TestProductionOrderPostgresPackingAllocationSerializesReceiptCapacity(t *testing.T) {
	ctx := context.Background()
	pg := openProductionOrderPGFixture(t)
	ensureProductionWIPRouteProcessesForPostgresRace(t, ctx, pg.client, pg.suffix)
	f := productionOrderTestFixture{uc: pg.uc, data: pg.data, client: pg.client, actorID: pg.actorID, unitID: pg.unitID, materialID: pg.materialID, productID: pg.productID, skuID: pg.skuID, salesItemID: pg.salesItemID, bomID: *pg.item.BOMHeaderID}
	flow := releaseProductionWIPRoute(t, ctx, f, "PG-PACK-CAP-"+pg.suffix, 10, false)
	flow, batch := acceptProductionHandworkBatchForReworkTest(t, ctx, f.client, f.uc, f.actorID, flow, "pack-cap-"+pg.suffix)
	lot := "PG-PACK-CAP-LOT-" + pg.suffix
	receipt, err := pg.factUC.CreateProductionCompletionFromOrder(ctx, &biz.ProductionCompletionFromOrderCreate{FactNo: lot, ProductionOrderID: flow.ProductionOrderID, ProductionOrderItemID: batch.ProductionOrderItemID, ProductionWIPBatchID: batch.ID, WarehouseID: pg.warehouseID, NewLotNo: &lot, Quantity: decimal.NewFromInt(10), IdempotencyKey: lot})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = pg.factUC.PostProductionFact(ctx, operationalFactStatusMutation(receipt.ID, receipt.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}
	targetOperationID := productionWIPOperationForCode(t, flow, biz.ProductionWIPOperationPackaging).ID
	start, results := make(chan struct{}), make(chan error, 2)
	var workers sync.WaitGroup
	for index := 0; index < 2; index++ {
		workers.Add(1)
		go func(index int) {
			defer workers.Done()
			<-start
			_, err := f.uc.TransferProductionWIPToNextOperation(ctx, &biz.ProductionWIPAction{ProductionOrderID: flow.ProductionOrderID, BatchID: batch.ID, TargetOperationID: targetOperationID, FinishedGoodsReceiptID: receipt.ID, Quantity: decimal.NewFromInt(6), ExpectedVersion: batch.Version, ActorID: f.actorID, IdempotencyKey: fmt.Sprintf("pack-cap-%s-%d", pg.suffix, index)})
			results <- err
		}(index)
	}
	close(start)
	workers.Wait()
	close(results)
	succeeded := 0
	for err := range results {
		if err == nil {
			succeeded++
		} else if !errors.Is(err, biz.ErrProductionWIPInvalidTransition) && !errors.Is(err, biz.ErrProductionWIPQuantityExceeded) {
			t.Fatalf("unexpected allocation race error: %v", err)
		}
	}
	rows, err := productionReceiptPackagingBatches(ctx, f.client, receipt.ID)
	if err != nil || succeeded != 1 || sumProductionWIPBatchQuantity(rows).String() != "6" {
		t.Fatalf("receipt capacity exceeded: successes=%d rows=%v err=%v", succeeded, rows, err)
	}
}

func TestProductionFinishedGoodsHistoricalPackagingOccupiesHandworkCapacity(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderRepoTest(t, "legacy_packaging_receipt")
	createProductionWIPRouteProcesses(t, ctx, f.client)
	flow := releaseProductionWIPRoute(t, ctx, f, "MO-LEGACY-PACK", 10, false)
	flow, handwork := acceptProductionHandworkBatchForReworkTest(t, ctx, f.client, f.uc, f.actorID, flow, "legacy-pack")
	warehouse := createTestProductWarehouse(t, ctx, f.client, "LEGACY-PACK-WH")
	facts := biz.NewOperationalFactUsecase(NewOperationalFactRepo(f.data, log.NewStdLogger(io.Discard)))
	lot := "LEGACY-PACK-LOT"
	input := &biz.ProductionCompletionFromOrderCreate{FactNo: "LEGACY-RCV", ProductionOrderID: flow.ProductionOrderID, ProductionOrderItemID: handwork.ProductionOrderItemID, ProductionWIPBatchID: handwork.ID, WarehouseID: warehouse.ID, NewLotNo: &lot, Quantity: decimal.NewFromInt(6), IdempotencyKey: "legacy-receipt"}
	receipt, err := facts.CreateProductionCompletionFromOrder(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(receipt.ID, receipt.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}
	operation := productionWIPOperationForCode(t, flow, biz.ProductionWIPOperationPackaging)
	// Synthesize only the historical source link: old versions received after packing.
	legacy := f.client.ProductionWIPBatch.Create().SetProductionOrderID(flow.ProductionOrderID).SetProductionOrderItemID(handwork.ProductionOrderItemID).SetProductionOrderOperationID(operation.ID).SetSourceBatchID(handwork.ID).SetBatchNo("LEGACY-PACKED").SetFlowType(biz.ProductionWIPFlowNormal).SetStatus(biz.ProductionWIPStatusAccepted).SetQuantity(decimal.NewFromInt(6)).SetCreatedBy(f.actorID).SaveX(ctx)
	if _, err = f.data.sqldb.ExecContext(ctx, "UPDATE production_facts SET production_wip_batch_id = ? WHERE id = ?", legacy.ID, receipt.ID); err != nil {
		t.Fatal(err)
	}
	if err = syncProductionHandoffs(ctx, f.client, flow.ProductionOrderID, f.actorID); err != nil {
		t.Fatal(err)
	}
	input.FactNo, input.IdempotencyKey = "NEW-RCV", "new-receipt"
	input.Quantity = decimal.NewFromInt(5)
	if _, err = facts.CreateProductionCompletionFromOrder(ctx, input); !errors.Is(err, biz.ErrProductionWIPQuantityExceeded) {
		t.Fatalf("historical stock duplicated: %v", err)
	}
	restricted, err := f.uc.GetProductionWIP(biz.WithWarehouseDataScope(ctx, biz.WarehouseDataScope{Mode: biz.DataScopeModeNone}), flow.ProductionOrderID)
	if err != nil {
		t.Fatal(err)
	}
	left := productionWIPBatchByID(t, restricted, handwork.ID).ReceiptRemainingQuantity
	if left == nil || !left.Equal(decimal.NewFromInt(4)) || !productionWIPBatchByID(t, restricted, legacy.ID).ReceiptScopeLimited {
		t.Fatal("legacy packing must be read only and reserve handwork quantity")
	}
	input.Quantity = decimal.NewFromInt(4)
	if _, err = facts.CreateProductionCompletionFromOrder(ctx, input); err != nil {
		t.Fatal(err)
	}
	assertFulfillmentTask(t, ctx, f.client, "production_completion", handwork.ID, "done", biz.WarehouseRoleKey)
}

func TestProductionWIPReceiptScope(t *testing.T) {
	f := openProductionOrderRepoTest(t, "receipt_scope")
	createProductionWIPRouteProcesses(t, context.Background(), f.client)
	testProductionWIPReceiptScope(t, f)
}

func TestProductionOrderPostgresWIPReceiptScope(t *testing.T) {
	pg := openProductionOrderPGFixture(t)
	ensureProductionWIPRouteProcessesForPostgresRace(t, context.Background(), pg.client, pg.suffix)
	testProductionWIPReceiptScope(t, productionOrderTestFixture{uc: pg.uc, data: pg.data, client: pg.client, actorID: pg.actorID, unitID: pg.unitID, materialID: pg.materialID, productID: pg.productID, skuID: pg.skuID, salesItemID: pg.salesItemID, bomID: *pg.item.BOMHeaderID})
}

func testProductionWIPReceiptScope(t *testing.T, f productionOrderTestFixture) {
	t.Helper()
	ctx := context.Background()
	suffix := postgresTestSuffix()
	flow := releaseProductionWIPRoute(t, ctx, f, "MO-SCOPE-"+suffix, 10, false)
	flow, handwork := acceptProductionHandworkBatchForReworkTest(t, ctx, f.client, f.uc, f.actorID, flow, "receipt-scope-"+suffix)
	operation := productionWIPOperationForCode(t, flow, biz.ProductionWIPOperationPackaging)
	facts := biz.NewOperationalFactUsecase(NewOperationalFactRepo(f.data, log.NewStdLogger(io.Discard)))
	receipt := func(key string) *biz.ProductionFact {
		t.Helper()
		warehouse := createTestProductWarehouse(t, ctx, f.client, "WH-"+key+suffix)
		no := "RECEIPT-" + key + suffix
		draft, err := facts.CreateProductionCompletionFromOrder(ctx, &biz.ProductionCompletionFromOrderCreate{
			FactNo: no, ProductionOrderID: flow.ProductionOrderID, ProductionOrderItemID: handwork.ProductionOrderItemID,
			ProductionWIPBatchID: handwork.ID, WarehouseID: warehouse.ID, NewLotNo: &no, Quantity: decimal.NewFromInt(5), IdempotencyKey: no,
		})
		if err != nil {
			t.Fatal(err)
		}
		result, err := facts.PostProductionFact(ctx, operationalFactStatusMutation(draft.ID, draft.Version, f.actorID, ""))
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	a, b := receipt("A"), receipt("B")
	scope := func(ids ...int) context.Context {
		return biz.WithWarehouseDataScope(ctx, biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: ids})
	}
	onlyA, onlyB := scope(a.WarehouseID), scope(b.WarehouseID)
	assertOnly := func(want int, value *biz.ProductionWIPAggregate, err error) {
		t.Helper()
		if err != nil || len(value.FinishedGoodsReceipts) != 1 || value.FinishedGoodsReceipts[0].ID != want {
			t.Fatalf("expected only receipt %d, err=%v", want, err)
		}
		hand := productionWIPBatchByID(t, value, handwork.ID)
		if !hand.ReceiptScopeLimited || hand.ReceiptRemainingQuantity == nil || !hand.ReceiptRemainingQuantity.IsZero() {
			t.Fatal("hidden warehouse freed handwork capacity")
		}
		for _, batch := range value.Batches {
			if batch.ProductionOrderOperationID == operation.ID && batch.FinishedGoodsReceiptID == nil && !batch.ReceiptScopeLimited {
				t.Fatal("unbound packaging offered to scoped user")
			}
			if batch.FinishedGoodsReceiptID != nil && *batch.FinishedGoodsReceiptID != want {
				t.Fatal("hidden receipt reference in batch")
			}
		}
	}
	move := func(key string, id int) *biz.ProductionWIPAction {
		return &biz.ProductionWIPAction{Action: biz.ProductionWIPActionTransferToNextOperation, ProductionOrderID: flow.ProductionOrderID, BatchID: handwork.ID, TargetOperationID: operation.ID, FinishedGoodsReceiptID: id, ExpectedVersion: f.client.ProductionWIPBatch.GetX(ctx, handwork.ID).Version, ActorID: f.actorID, IdempotencyKey: "move-" + key + suffix, Quantity: decimal.NewFromInt(5)}
	}
	first, err := f.uc.ApplyProductionWIPAction(onlyB, move("B", b.ID))
	assertOnly(b.ID, first, err)
	parent := productionWIPBatchForOperation(t, first, operation.ID)
	split := &biz.ProductionWIPAction{Action: biz.ProductionWIPActionSplitBatch, ProductionOrderID: flow.ProductionOrderID, BatchID: parent.ID, ExpectedVersion: parent.Version, ActorID: f.actorID, IdempotencyKey: "split-" + suffix, Splits: []biz.ProductionWIPSplit{{Quantity: decimal.NewFromInt(2)}, {Quantity: decimal.NewFromInt(3)}}}
	children, err := f.uc.ApplyProductionWIPAction(onlyB, split)
	assertOnly(b.ID, children, err)
	var child *biz.ProductionWIPBatch
	for _, row := range children.Batches {
		if row.SourceBatchID != nil && *row.SourceBatchID == parent.ID {
			child = row
		}
	}
	if child == nil {
		t.Fatal("missing split child")
	}
	cancelReason := "调整包装"
	cancel := &biz.ProductionWIPAction{Action: biz.ProductionWIPActionCancelBatch, ProductionOrderID: flow.ProductionOrderID, BatchID: child.ID, ExpectedVersion: child.Version, ActorID: f.actorID, IdempotencyKey: "cancel-" + suffix, Reason: &cancelReason}
	current, err := f.uc.ApplyProductionWIPAction(onlyB, cancel)
	assertOnly(b.ID, current, err)
	cmd := move("A", a.ID)
	current, err = f.uc.ApplyProductionWIPAction(onlyA, cmd)
	assertOnly(a.ID, current, err)
	count := f.client.ProductionWIPEvent.Query().CountX(ctx)
	for _, action := range []*biz.ProductionWIPAction{split, cancel} {
		if value, err := f.uc.ApplyProductionWIPAction(onlyA, action); !errors.Is(err, biz.ErrDataScopeForbidden) || value != nil {
			t.Fatalf("other warehouse replay: %v", err)
		}
	}
	current, err = f.uc.GetProductionWIP(onlyA, flow.ProductionOrderID)
	assertOnly(a.ID, current, err)
	// 跨单查询和单单查询必须隐藏同一批收仓引用，并保留被占用的手工量。
	for _, check := range []struct {
		ctx  context.Context
		want int
	}{{onlyA, a.ID}, {onlyB, b.ID}} {
		rows, _, listErr := f.uc.ListProductionWIP(check.ctx, flow.ProductionOrderID+1)
		if listErr != nil || len(rows) == 0 || rows[0].ProductionOrderID != flow.ProductionOrderID {
			t.Fatalf("missing scoped order: %v", listErr)
		}
		assertOnly(check.want, rows[0], nil)
	}
	current, err = f.uc.ApplyProductionWIPAction(onlyA, cmd)
	assertOnly(a.ID, current, err)
	current, err = f.uc.ApplyProductionWIPAction(scope(a.WarehouseID, b.WarehouseID), cmd)
	if err != nil || len(current.FinishedGoodsReceipts) != 2 {
		t.Fatalf("receipt snapshot overwritten: %v", err)
	}
	current, err = f.uc.ApplyProductionWIPAction(onlyB, cancel)
	assertOnly(b.ID, current, err)
	if f.client.ProductionWIPEvent.Query().CountX(ctx) != count {
		t.Fatal("replay wrote an event")
	}
	current, err = f.uc.GetProductionWIP(scope(), flow.ProductionOrderID)
	if err != nil || len(current.FinishedGoodsReceipts) != 0 {
		t.Fatalf("no warehouses: %v", err)
	}
}
