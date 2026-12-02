package data

import (
	"context"
	"errors"
	"io"
	"sync"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/inventorybalance"
	"server/internal/data/model/ent/inventorylot"
	"server/internal/data/model/ent/productionfact"
	"server/internal/data/model/ent/productionorder"
	"server/internal/data/model/ent/productionorderevent"
	"server/internal/data/model/ent/productionorderitem"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

type productionOrderPGFixture struct {
	materialWarehouseID int
	uc                  *productionOrderTestUsecases
	factUC              *biz.OperationalFactUsecase
	data                *Data
	client              *ent.Client
	actorID             int
	unitID              int
	materialID          int
	productID           int
	skuID               int
	salesOrderID        int
	salesItemID         int
	warehouseID         int
	item                biz.ProductionOrderDraftItem
	suffix              string
}

func openProductionOrderPGFixture(t *testing.T) productionOrderPGFixture {
	t.Helper()
	ctx := context.Background()
	data, client := openPurchaseReceiptPostgresTestData(t)
	suffix := postgresTestSuffix()
	ensureProductionWIPRouteProcessesForPostgresRace(t, ctx, client, suffix)
	actor := client.AdminUser.Create().SetUsername("production-order-pg-" + suffix).SetPasswordHash("test-password-hash").SaveX(ctx)
	unitRow := createTestUnit(t, ctx, client, "POU-"+suffix)
	productRow := createTestProduct(t, ctx, client, unitRow.ID, "POP-"+suffix)
	skuRow := createInventoryTestSKU(t, ctx, client, productRow.ID, unitRow.ID, "POS-"+suffix)
	customer := createSalesOrderTestCustomer(t, ctx, client, "POC-"+suffix, true)
	salesOrder := client.SalesOrder.Create().SetOrderNo("POSO-" + suffix).SetCustomerID(customer.ID).SetOrderDate(time.Now().UTC()).SetLifecycleStatus(biz.SalesOrderStatusActive).SaveX(ctx)
	salesItem := client.SalesOrderItem.Create().SetSalesOrderID(salesOrder.ID).SetLineNo(1).
		SetProductID(productRow.ID).SetProductSkuID(skuRow.ID).SetUnitID(unitRow.ID).
		SetOrderedQuantity(decimal.NewFromInt(100)).SaveX(ctx)
	bom := client.BOMHeader.Create().SetProductID(productRow.ID).SetVersion("PG-ACTIVE").SetStatus("ACTIVE").SaveX(ctx)
	materialRow := createTestMaterial(t, ctx, client, unitRow.ID, "POM-"+suffix)
	client.BOMItem.Create().
		SetBomHeaderID(bom.ID).
		SetMaterialID(materialRow.ID).
		SetQuantity(decimal.NewFromInt(1)).
		SetUnitID(unitRow.ID).
		SetLossRate(decimal.Zero).
		SaveX(ctx)
	prepareProductionEngineeringFixture(t, ctx, data, salesItem.ID, bom.ID)
	warehouse := createTestProductWarehouse(t, ctx, client, "POW-"+suffix)
	materialWarehouse := createTestWarehouse(t, ctx, client, "POMW-"+suffix)
	logger := log.NewStdLogger(io.Discard)
	return productionOrderPGFixture{
		materialWarehouseID: materialWarehouse.ID,
		uc:                  newProductionOrderTestUsecases(NewProductionOrderRepo(data, logger)),
		factUC:              biz.NewOperationalFactUsecase(NewOperationalFactRepo(data, logger)), data: data,
		client: client, actorID: actor.ID, unitID: unitRow.ID, materialID: materialRow.ID, productID: productRow.ID,
		skuID: skuRow.ID, salesOrderID: salesOrder.ID, salesItemID: salesItem.ID, warehouseID: warehouse.ID, suffix: suffix,
		item: biz.ProductionOrderDraftItem{RouteCode: stringPtr(biz.ProductionWIPRoutePlushSewHandV1), LineNo: 1, ProductID: productRow.ID, ProductSKUID: &skuRow.ID, UnitID: unitRow.ID,
			PlannedQuantity: decimal.NewFromInt(10), SalesOrderItemID: &salesItem.ID, BOMHeaderID: &bom.ID},
	}
}

func TestProductionOrderPostgresSalesEligibilityLocksAndRollsBack(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)

	blocker, err := f.data.sqldb.BeginTx(ctx, nil)
	if err != nil {
		t.Fatalf("begin sales parent blocker: %v", err)
	}
	if _, err := blocker.ExecContext(ctx, "SELECT id FROM sales_orders WHERE id = $1 FOR UPDATE", f.salesOrderID); err != nil {
		t.Fatalf("lock sales parent: %v", err)
	}
	result := make(chan productionOrderPGResult, 1)
	go func() {
		aggregate, createErr := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{Draft: f.draft("MO-PG-SOURCE-RACE-" + f.suffix), ActorID: f.actorID, IdempotencyKey: "pg-source-race-" + f.suffix})
		result <- productionOrderPGResult{aggregate: aggregate, err: createErr}
	}()
	if _, err := blocker.ExecContext(ctx, "UPDATE sales_orders SET lifecycle_status = $1 WHERE id = $2", biz.SalesOrderStatusClosed, f.salesOrderID); err != nil {
		t.Fatalf("close sales parent: %v", err)
	}
	if err := blocker.Commit(); err != nil {
		t.Fatalf("commit sales parent transition: %v", err)
	}
	createResult := <-result
	if !errors.Is(createResult.err, biz.ErrProductionOrderReferenceInvalid) {
		t.Fatalf("create after concurrent source transition=%#v", createResult)
	}
	if count := f.client.ProductionOrder.Query().Where(productionorder.OrderNo("MO-PG-SOURCE-RACE-" + f.suffix)).CountX(ctx); count != 0 {
		t.Fatalf("failed concurrent create order count=%d", count)
	}
	if count := f.client.ProductionOrderEvent.Query().Where(productionorderevent.IdempotencyKey("pg-source-race-" + f.suffix)).CountX(ctx); count != 0 {
		t.Fatalf("failed concurrent create receipt count=%d", count)
	}

	f.client.SalesOrder.UpdateOneID(f.salesOrderID).SetLifecycleStatus(biz.SalesOrderStatusActive).SaveX(ctx)
	created, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{Draft: f.draft("MO-PG-LINE-RACE-" + f.suffix), ActorID: f.actorID, IdempotencyKey: "pg-line-race-create-" + f.suffix})
	if err != nil {
		t.Fatalf("create release fixture: %v", err)
	}
	lineBlocker, err := f.data.sqldb.BeginTx(ctx, nil)
	if err != nil {
		t.Fatalf("begin sales line blocker: %v", err)
	}
	if _, err := lineBlocker.ExecContext(ctx, "SELECT id FROM sales_order_items WHERE id = $1 FOR UPDATE", f.salesItemID); err != nil {
		t.Fatalf("lock sales line: %v", err)
	}
	go func() {
		aggregate, releaseErr := f.uc.Release(ctx, &biz.ProductionOrderAction{ID: created.Order.ID, ExpectedVersion: 1, ActorID: f.actorID, IdempotencyKey: "pg-line-race-release-" + f.suffix})
		result <- productionOrderPGResult{aggregate: aggregate, err: releaseErr}
	}()
	if _, err := lineBlocker.ExecContext(ctx, "UPDATE sales_order_items SET line_status = $1 WHERE id = $2", biz.SalesOrderItemStatusClosed, f.salesItemID); err != nil {
		t.Fatalf("close sales line: %v", err)
	}
	if err := lineBlocker.Commit(); err != nil {
		t.Fatalf("commit sales line transition: %v", err)
	}
	releaseResult := <-result
	if !errors.Is(releaseResult.err, biz.ErrProductionOrderReferenceInvalid) {
		t.Fatalf("release after concurrent source transition=%#v", releaseResult)
	}
	order := f.client.ProductionOrder.GetX(ctx, created.Order.ID)
	if order.Status != biz.ProductionOrderStatusDraft || order.Version != 1 {
		t.Fatalf("failed concurrent release changed order=%#v", order)
	}
	assertProductionOrderPGReceiptCount(t, ctx, f.client, created.Order.ID, biz.ProductionOrderCommandRelease, 0)
}

func (f productionOrderPGFixture) draft(no string) biz.ProductionOrderDraft {
	return biz.ProductionOrderDraft{OrderNo: no, Items: []biz.ProductionOrderDraftItem{f.item}}
}

type productionOrderPGResult struct {
	aggregate *biz.ProductionOrderAggregate
	err       error
}

func runConcurrentProductionOrderPG(count int, call func(int) (*biz.ProductionOrderAggregate, error)) []productionOrderPGResult {
	start := make(chan struct{})
	results := make([]productionOrderPGResult, count)
	var wg sync.WaitGroup
	for i := 0; i < count; i++ {
		wg.Add(1)
		go func(index int) {
			defer wg.Done()
			<-start
			results[index].aggregate, results[index].err = call(index)
		}(i)
	}
	close(start)
	wg.Wait()
	return results
}

func TestProductionOrderPostgresConcurrentCreateAndMutationWinners(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)

	sameCreate := biz.ProductionOrderCreate{Draft: f.draft("MO-PG-SAME-" + f.suffix), ActorID: f.actorID, IdempotencyKey: "pg-create-same-" + f.suffix}
	sameResults := runConcurrentProductionOrderPG(2, func(int) (*biz.ProductionOrderAggregate, error) { return f.uc.CreateDraft(ctx, &sameCreate) })
	if sameResults[0].err != nil || sameResults[1].err != nil || sameResults[0].aggregate.Order.ID != sameResults[1].aggregate.Order.ID {
		t.Fatalf("same CREATE results=%#v", sameResults)
	}
	assertProductionOrderPGReceiptCount(t, ctx, f.client, sameResults[0].aggregate.Order.ID, biz.ProductionOrderCommandCreate, 1)

	conflictKey := "pg-create-conflict-" + f.suffix
	conflictOrderNos := []string{"MO-PG-CONFLICT-A-" + f.suffix, "MO-PG-CONFLICT-B-" + f.suffix}
	changedResults := runConcurrentProductionOrderPG(2, func(index int) (*biz.ProductionOrderAggregate, error) {
		return f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{
			Draft: f.draft(conflictOrderNos[index]), ActorID: f.actorID, IdempotencyKey: conflictKey,
		})
	})
	assertOneProductionOrderWinner(t, changedResults, biz.ErrIdempotencyConflict)
	if count := f.client.ProductionOrder.Query().Where(productionorder.OrderNoIn(conflictOrderNos...)).CountX(ctx); count != 1 {
		t.Fatalf("changed CREATE loser must roll back, count=%d", count)
	}

	releaseOrder, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{Draft: f.draft("MO-PG-RELEASE-SAME-" + f.suffix), ActorID: f.actorID, IdempotencyKey: "pg-release-create-" + f.suffix})
	if err != nil {
		t.Fatalf("create release fixture: %v", err)
	}
	sameRelease := biz.ProductionOrderAction{ID: releaseOrder.Order.ID, ExpectedVersion: 1, ActorID: f.actorID, IdempotencyKey: "pg-release-same-" + f.suffix}
	releaseResults := runConcurrentProductionOrderPG(2, func(int) (*biz.ProductionOrderAggregate, error) { return f.uc.Release(ctx, &sameRelease) })
	if releaseResults[0].err != nil || releaseResults[1].err != nil || releaseResults[0].aggregate.Order.Version != 2 || releaseResults[1].aggregate.Order.Version != 2 {
		t.Fatalf("same RELEASE results=%#v", releaseResults)
	}
	assertProductionOrderPGReceiptCount(t, ctx, f.client, releaseOrder.Order.ID, biz.ProductionOrderCommandRelease, 1)

	casOrder, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{Draft: f.draft("MO-PG-CAS-" + f.suffix), ActorID: f.actorID, IdempotencyKey: "pg-cas-create-" + f.suffix})
	if err != nil {
		t.Fatalf("create CAS fixture: %v", err)
	}
	casResults := runConcurrentProductionOrderPG(2, func(index int) (*biz.ProductionOrderAggregate, error) {
		return f.uc.Release(ctx, &biz.ProductionOrderAction{ID: casOrder.Order.ID, ExpectedVersion: 1, ActorID: f.actorID, IdempotencyKey: "pg-cas-" + string(rune('A'+index)) + "-" + f.suffix})
	})
	assertOneProductionOrderWinner(t, casResults, biz.ErrProductionOrderConflict)
	assertProductionOrderPGReceiptCount(t, ctx, f.client, casOrder.Order.ID, biz.ProductionOrderCommandRelease, 1)
}

func TestProductionMaterialIssuePostgresConcurrentReplayAndQuantityWinner(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)
	created, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{
		Draft: f.draft("MO-PG-MATERIAL-" + f.suffix), ActorID: f.actorID, IdempotencyKey: "pg-material-create-" + f.suffix,
	})
	if err != nil {
		t.Fatalf("create postgres material issue order: %v", err)
	}
	released, err := f.uc.Release(ctx, &biz.ProductionOrderAction{
		ID: created.Order.ID, ExpectedVersion: 1, ActorID: f.actorID, IdempotencyKey: "pg-material-release-" + f.suffix,
	})
	if err != nil || len(released.MaterialRequirements) != 1 || released.MaterialRequirementsState != biz.ProductionOrderMaterialRequirementsReady {
		t.Fatalf("release postgres material issue order=%#v err=%v", released, err)
	}
	requirement := released.MaterialRequirements[0]
	inventoryRepo := NewInventoryRepo(f.data, log.NewStdLogger(io.Discard))
	if _, err := inventoryRepo.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{
		SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID,
		WarehouseID: f.materialWarehouseID, UnitID: f.unitID,
		TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: decimal.NewFromInt(20),
		SourceType: "PG_PRODUCTION_MATERIAL_ISSUE", IdempotencyKey: "pg-material-opening-" + f.suffix,
	}); err != nil {
		t.Fatalf("seed postgres material issue inventory: %v", err)
	}

	firstInput := &biz.ProductionMaterialIssueFromOrderCreate{
		FactNo:            "PF-PG-MATERIAL-A-" + f.suffix,
		ProductionOrderID: released.Order.ID, ProductionOrderItemID: released.Items[0].ID,
		ProductionOrderMaterialRequirementID: requirement.ID, WarehouseID: f.materialWarehouseID,
		Quantity: decimal.NewFromInt(6), IdempotencyKey: "pg-material-issue-a-" + f.suffix,
	}
	startCreate := make(chan struct{})
	createResults := make(chan *biz.ProductionFact, 2)
	createErrs := make(chan error, 2)
	var createWG sync.WaitGroup
	for range 2 {
		createWG.Add(1)
		go func() {
			defer createWG.Done()
			<-startCreate
			fact, err := f.factUC.CreateProductionMaterialIssueFromOrder(ctx, firstInput)
			createResults <- fact
			createErrs <- err
		}()
	}
	close(startCreate)
	createWG.Wait()
	close(createResults)
	close(createErrs)
	for err := range createErrs {
		if err != nil {
			t.Fatalf("same-key postgres material issue replay error=%v", err)
		}
	}
	var first *biz.ProductionFact
	for fact := range createResults {
		if first == nil {
			first = fact
			continue
		}
		if fact == nil || fact.ID != first.ID {
			t.Fatalf("same-key postgres material issue results first=%#v next=%#v", first, fact)
		}
	}
	if first == nil {
		t.Fatal("same-key postgres material issue returned no fact")
	}
	second, err := f.factUC.CreateProductionMaterialIssueFromOrder(ctx, &biz.ProductionMaterialIssueFromOrderCreate{
		FactNo:            "PF-PG-MATERIAL-B-" + f.suffix,
		ProductionOrderID: released.Order.ID, ProductionOrderItemID: released.Items[0].ID,
		ProductionOrderMaterialRequirementID: requirement.ID, WarehouseID: f.materialWarehouseID,
		Quantity: decimal.NewFromInt(6), IdempotencyKey: "pg-material-issue-b-" + f.suffix,
	})
	if err != nil {
		t.Fatalf("create second postgres material issue: %v", err)
	}

	startPost := make(chan struct{})
	postErrs := make(chan error, 2)
	var postWG sync.WaitGroup
	for _, fact := range []*biz.ProductionFact{first, second} {
		postRequest := operationalFactStatusMutation(fact.ID, fact.Version, f.actorID, "")
		postWG.Add(1)
		go func(in *biz.OperationalFactStatusMutation) {
			defer postWG.Done()
			<-startPost
			_, err := f.factUC.PostProductionFact(ctx, in)
			postErrs <- err
		}(postRequest)
	}
	close(startPost)
	postWG.Wait()
	close(postErrs)
	assertOneProductionMaterialIssuePostWinner(t, postErrs)
	if count := f.client.ProductionFact.Query().Where(
		productionfact.SourceType(biz.ProductionOrderSourceType),
		productionfact.SourceID(released.Order.ID),
		productionfact.SourceLineID(requirement.ID),
		productionfact.FactType(biz.ProductionFactMaterialIssue),
		productionfact.Status(biz.OperationalFactStatusPosted),
	).CountX(ctx); count != 1 {
		t.Fatalf("postgres posted material issue count=%d, want 1", count)
	}
	balance, err := f.client.InventoryBalance.Query().Where(
		inventorybalance.SubjectType(biz.InventorySubjectMaterial),
		inventorybalance.SubjectID(f.materialID),
		inventorybalance.ProductSkuIDIsNil(),
		inventorybalance.WarehouseID(f.materialWarehouseID),
		inventorybalance.LotIDIsNil(),
		inventorybalance.UnitID(f.unitID),
	).Only(ctx)
	if err != nil || !balance.Quantity.Equal(decimal.NewFromInt(14)) {
		t.Fatalf("postgres material issue balance=%#v err=%v", balance, err)
	}
}

func TestProductionMaterialIssuePostgresConcurrentOverIssueAllowanceHasOneWinnerAndExactReadback(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)
	created, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{
		Draft: f.draft("MO-PG-OVER-ISSUE-" + f.suffix), ActorID: f.actorID, IdempotencyKey: "pg-over-issue-create-" + f.suffix,
	})
	if err != nil {
		t.Fatalf("create postgres over-issue order: %v", err)
	}
	released, err := f.uc.Release(ctx, &biz.ProductionOrderAction{
		ID: created.Order.ID, ExpectedVersion: 1, ActorID: f.actorID, IdempotencyKey: "pg-over-issue-release-" + f.suffix,
	})
	if err != nil || len(released.MaterialRequirements) != 1 {
		t.Fatalf("release postgres over-issue order=%#v err=%v", released, err)
	}
	requirement := released.MaterialRequirements[0]
	inventoryRepo := NewInventoryRepo(f.data, log.NewStdLogger(io.Discard))
	if _, err := inventoryRepo.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{
		SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID,
		WarehouseID: f.materialWarehouseID, UnitID: f.unitID,
		TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: decimal.NewFromInt(20),
		SourceType: "PG_PRODUCTION_OVER_ISSUE", IdempotencyKey: "pg-over-issue-opening-" + f.suffix,
	}); err != nil {
		t.Fatalf("seed postgres over-issue inventory: %v", err)
	}

	base, err := f.factUC.CreateProductionMaterialIssueFromOrder(ctx, &biz.ProductionMaterialIssueFromOrderCreate{
		FactNo:            "PF-PG-OVER-BASE-" + f.suffix,
		ProductionOrderID: released.Order.ID, ProductionOrderItemID: released.Items[0].ID,
		ProductionOrderMaterialRequirementID: requirement.ID, WarehouseID: f.materialWarehouseID,
		Quantity: requirement.PlannedQuantity, IdempotencyKey: "pg-over-issue-base-" + f.suffix,
	})
	if err != nil {
		t.Fatalf("create postgres base material issue: %v", err)
	}
	if _, err := f.factUC.PostProductionFact(ctx, operationalFactStatusMutation(base.ID, base.Version, f.actorID, "")); err != nil {
		t.Fatalf("post postgres base material issue: %v", err)
	}

	decision, err := f.factUC.SubmitProductionException(ctx, &biz.ProductionExceptionSubmit{
		DecisionNo: "EX-PG-OVER-ISSUE-" + f.suffix, DecisionType: biz.ProductionExceptionOverIssue,
		ProductionOrderID: released.Order.ID, ProductionOrderItemID: released.Items[0].ID,
		ProductionMaterialRequirementID: &requirement.ID,
		RequestedQuantity:               decimal.NewFromInt(1),
		Reason:                          "并发超领额度", IdempotencyKey: "pg-over-issue-decision-" + f.suffix, RequestedBy: f.actorID,
	})
	if err != nil {
		t.Fatalf("submit postgres over-issue decision: %v", err)
	}
	approver := f.client.AdminUser.Create().
		SetUsername("production-over-issue-approver-" + f.suffix).
		SetPasswordHash("test-password-hash").
		SaveX(ctx)
	factRepo := NewOperationalFactRepo(f.data, log.NewStdLogger(io.Discard))
	if _, err := factRepo.decideProductionException(ctx, &biz.ProductionExceptionMutation{
		ID: decision.ID, ExpectedVersion: decision.Version, ActorID: approver.ID, Reason: "批准一件",
	}, biz.ProductionExceptionApproved, nil, nil); err != nil {
		t.Fatalf("approve postgres over-issue decision: %v", err)
	}

	overIssueFacts := make([]*biz.ProductionFact, 2)
	for index := range overIssueFacts {
		overIssueFacts[index], err = f.factUC.CreateProductionMaterialIssueFromOrder(ctx, &biz.ProductionMaterialIssueFromOrderCreate{
			FactNo:            "PF-PG-OVER-" + string(rune('A'+index)) + "-" + f.suffix,
			ProductionOrderID: released.Order.ID, ProductionOrderItemID: released.Items[0].ID,
			ProductionOrderMaterialRequirementID: requirement.ID, WarehouseID: f.materialWarehouseID,
			Quantity: decimal.NewFromInt(1), IdempotencyKey: "pg-over-issue-fact-" + string(rune('A'+index)) + "-" + f.suffix,
		})
		if err != nil {
			t.Fatalf("create postgres over-issue fact %d: %v", index, err)
		}
	}
	startPost := make(chan struct{})
	postErrs := make(chan error, len(overIssueFacts))
	var postWG sync.WaitGroup
	for _, fact := range overIssueFacts {
		postRequest := operationalFactStatusMutation(fact.ID, fact.Version, f.actorID, "")
		postWG.Add(1)
		go func(in *biz.OperationalFactStatusMutation) {
			defer postWG.Done()
			<-startPost
			_, postErr := f.factUC.PostProductionFact(ctx, in)
			postErrs <- postErr
		}(postRequest)
	}
	close(startPost)
	postWG.Wait()
	close(postErrs)
	assertOneProductionMaterialIssuePostWinner(t, postErrs)

	requirements, err := f.factUC.ListProductionOrderMaterialRequirements(ctx, released.Order.ID)
	if err != nil || len(requirements) != 1 ||
		!requirements[0].PlannedQuantity.Equal(decimal.NewFromInt(10)) ||
		!requirements[0].ApprovedOverIssueQuantity.Equal(decimal.NewFromInt(1)) ||
		!requirements[0].EffectiveLimitQuantity.Equal(decimal.NewFromInt(11)) ||
		!requirements[0].IssuedQuantity.Equal(decimal.NewFromInt(11)) ||
		!requirements[0].RemainingQuantity.IsZero() {
		t.Fatalf("postgres over-issue exact readback=%#v err=%v", requirements, err)
	}
	if count := f.client.ProductionFact.Query().Where(
		productionfact.SourceType(biz.ProductionOrderSourceType),
		productionfact.SourceID(released.Order.ID),
		productionfact.SourceLineID(requirement.ID),
		productionfact.FactType(biz.ProductionFactMaterialIssue),
		productionfact.Status(biz.OperationalFactStatusPosted),
	).CountX(ctx); count != 2 {
		t.Fatalf("postgres over-issue posted fact count=%d, want 2", count)
	}
	balance, err := f.client.InventoryBalance.Query().Where(
		inventorybalance.SubjectType(biz.InventorySubjectMaterial),
		inventorybalance.SubjectID(f.materialID),
		inventorybalance.ProductSkuIDIsNil(),
		inventorybalance.WarehouseID(f.materialWarehouseID),
		inventorybalance.LotIDIsNil(),
		inventorybalance.UnitID(f.unitID),
	).Only(ctx)
	if err != nil || !balance.Quantity.Equal(decimal.NewFromInt(9)) {
		t.Fatalf("postgres over-issue balance=%#v err=%v", balance, err)
	}
}

func TestOperationalFactPostgresConcurrentSourceInboundLotCreateReusesOneBatch(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)
	created, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{
		Draft: f.draft("MO-PG-INBOUND-LOT-" + f.suffix), ActorID: f.actorID, IdempotencyKey: "pg-inbound-lot-create-" + f.suffix,
	})
	if err != nil {
		t.Fatalf("create postgres inbound lot order: %v", err)
	}
	released, err := f.uc.Release(ctx, &biz.ProductionOrderAction{
		ID: created.Order.ID, ExpectedVersion: 1, ActorID: f.actorID, IdempotencyKey: "pg-inbound-lot-release-" + f.suffix,
	})
	if err != nil {
		t.Fatalf("release postgres inbound lot order: %v", err)
	}

	lotNo := "PG-INBOUND-LOT-" + f.suffix
	batchID := prepareProductionHandworkBatchForFactTest(t, ctx, f.client, released.Items[0].ID, f.actorID)
	inputs := []*biz.ProductionCompletionFromOrderCreate{
		{
			FactNo: "PF-PG-INBOUND-LOT-A-" + f.suffix, ProductionOrderID: released.Order.ID,
			ProductionOrderItemID: released.Items[0].ID, WarehouseID: f.warehouseID,
			ProductionWIPBatchID: batchID,
			NewLotNo:             &lotNo, Quantity: decimal.NewFromInt(1), IdempotencyKey: "pg-inbound-lot-a-" + f.suffix,
		},
		{
			FactNo: "PF-PG-INBOUND-LOT-B-" + f.suffix, ProductionOrderID: released.Order.ID,
			ProductionOrderItemID: released.Items[0].ID, WarehouseID: f.warehouseID,
			ProductionWIPBatchID: batchID,
			NewLotNo:             &lotNo, Quantity: decimal.NewFromInt(1), IdempotencyKey: "pg-inbound-lot-b-" + f.suffix,
		},
	}
	start := make(chan struct{})
	results := make(chan *biz.ProductionFact, len(inputs))
	errs := make(chan error, len(inputs))
	var wg sync.WaitGroup
	for _, input := range inputs {
		input := input
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			fact, createErr := f.factUC.CreateProductionCompletionFromOrder(ctx, input)
			results <- fact
			errs <- createErr
		}()
	}
	close(start)
	wg.Wait()
	close(results)
	close(errs)
	for createErr := range errs {
		if createErr != nil {
			t.Fatalf("concurrent source batch create: %v", createErr)
		}
	}
	var allocatedLotID int
	var factIDs = map[int]struct{}{}
	for fact := range results {
		if fact == nil || fact.LotID == nil || *fact.LotID <= 0 {
			t.Fatalf("source completion did not return an allocated batch: %#v", fact)
		}
		if allocatedLotID == 0 {
			allocatedLotID = *fact.LotID
		} else if *fact.LotID != allocatedLotID {
			t.Fatalf("same source batch number allocated different batches: first=%d next=%d", allocatedLotID, *fact.LotID)
		}
		factIDs[fact.ID] = struct{}{}
	}
	if len(factIDs) != 2 {
		t.Fatalf("different business intents should create two drafts, got ids=%v", factIDs)
	}
	if count := f.client.InventoryLot.Query().Where(
		inventorylot.SubjectType(biz.InventorySubjectProduct),
		inventorylot.SubjectID(f.productID),
		inventorylot.ProductSkuID(f.skuID),
		inventorylot.LotNo(lotNo),
	).CountX(ctx); count != 1 {
		t.Fatalf("concurrent source batch creation count=%d, want 1", count)
	}
	lot := f.client.InventoryLot.GetX(ctx, allocatedLotID)
	if lot.ProductionLotNo == nil || *lot.ProductionLotNo != lotNo || lot.Status != biz.InventoryLotActive {
		t.Fatalf("unexpected source-created production batch: %#v", lot)
	}
}

func TestProductionOrderPostgresFailedAggregateSaveRollsBack(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)
	first, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{Draft: f.draft("MO-PG-ROLLBACK-A-" + f.suffix), ActorID: f.actorID, IdempotencyKey: "pg-rollback-a-" + f.suffix})
	if err != nil {
		t.Fatalf("create first: %v", err)
	}
	secondNo := "MO-PG-ROLLBACK-B-" + f.suffix
	if _, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{Draft: f.draft(secondNo), ActorID: f.actorID, IdempotencyKey: "pg-rollback-b-" + f.suffix}); err != nil {
		t.Fatalf("create second: %v", err)
	}
	changed := f.draft(secondNo)
	changed.Items[0].PlannedQuantity = decimal.NewFromInt(99)
	if _, err := f.uc.SaveDraft(ctx, &biz.ProductionOrderSave{ID: first.Order.ID, ExpectedVersion: 1, Draft: changed, ActorID: f.actorID, IdempotencyKey: "pg-rollback-save-" + f.suffix}); err == nil {
		t.Fatal("duplicate order number save must fail")
	}
	order := f.client.ProductionOrder.GetX(ctx, first.Order.ID)
	items := f.client.ProductionOrderItem.Query().Where(productionorderitem.ProductionOrderID(first.Order.ID)).AllX(ctx)
	if order.OrderNo != first.Order.OrderNo || order.Version != 1 || len(items) != 1 || !items[0].PlannedQuantity.Equal(decimal.NewFromInt(10)) {
		t.Fatalf("failed save must roll back aggregate: order=%#v items=%#v", order, items)
	}
	assertProductionOrderPGReceiptCount(t, ctx, f.client, first.Order.ID, biz.ProductionOrderCommandSave, 0)
}

func TestProductionOrderPostgresGetAndListReadContract(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)
	created, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{Draft: f.draft("MO-PG-READ-" + f.suffix), ActorID: f.actorID, IdempotencyKey: "pg-read-create-" + f.suffix})
	if err != nil {
		t.Fatalf("create read fixture: %v", err)
	}
	aggregate, err := f.uc.Get(ctx, created.Order.ID)
	if err != nil || aggregate.Order.ID != created.Order.ID || len(aggregate.Items) != 1 || aggregate.Items[0].ProductionOrderID != created.Order.ID {
		t.Fatalf("repeatable-read aggregate=%#v err=%v", aggregate, err)
	}
	items, total, err := f.uc.List(ctx, biz.ProductionOrderFilter{Keyword: "MO-PG-READ-", Status: biz.ProductionOrderStatusDraft, SortBy: "updated_at", SortDirection: "desc", Limit: 20})
	if err != nil || total < 1 || len(items) < 1 {
		t.Fatalf("postgres list items=%#v total=%d err=%v", items, total, err)
	}
	found := false
	for _, item := range items {
		if item.ID == created.Order.ID {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("created order missing from controlled list: %#v", items)
	}
}

func TestProductionOrderPostgresListPlanDatesNullLast(t *testing.T) {
	ctx := context.Background()
	data, client := openPurchaseReceiptPostgresTestData(t)
	prefix := "MO-SORT-" + postgresTestSuffix()
	actor := client.AdminUser.Create().SetUsername(prefix).SetPasswordHash("test-password-hash").SaveX(ctx)
	first := time.Date(2026, time.June, 10, 0, 0, 0, 0, time.UTC)
	last := first.AddDate(0, 0, 2)
	create := func(suffix string, start, end *time.Time) int {
		return client.ProductionOrder.Create().SetOrderNo(prefix + suffix).SetCreatedBy(actor.ID).
			SetNillablePlannedStartAt(start).SetNillablePlannedEndAt(end).SaveX(ctx).ID
	}
	a := create("-A", &first, &last)
	b := create("-B", &last, &last)
	undated := create("-C", nil, nil)
	uc := biz.NewProductionOrderUsecase(NewProductionOrderRepo(data, log.NewStdLogger(io.Discard)))
	for _, tc := range []struct {
		field, direction string
		want             []int
	}{
		{"planned_start_at", "asc", []int{a, b, undated}},
		{"planned_start_at", "desc", []int{b, a, undated}},
		{"planned_end_at", "desc", []int{b, a, undated}},
		{"order_no", "asc", []int{a, b, undated}},
	} {
		t.Run(tc.field+"/"+tc.direction, func(t *testing.T) {
			for offset, want := range tc.want {
				rows, total, err := uc.List(ctx, biz.ProductionOrderFilter{
					Keyword: prefix, SortBy: tc.field, SortDirection: tc.direction, Limit: 1, Offset: offset,
				})
				if err != nil || total != len(tc.want) || len(rows) != 1 {
					t.Fatalf("page at offset %d: %d rows of %d, err=%v", offset, len(rows), total, err)
				}
				if rows[0].ID != want {
					t.Fatalf("page at offset %d: got ID %d want %d", offset, rows[0].ID, want)
				}
			}
		})
	}
}

func assertOneProductionOrderWinner(t *testing.T, results []productionOrderPGResult, loserError error) {
	t.Helper()
	successes, losers := 0, 0
	for _, result := range results {
		if result.err == nil {
			successes++
		} else if errors.Is(result.err, loserError) {
			losers++
		} else {
			t.Fatalf("unexpected concurrent result=%#v", result)
		}
	}
	if successes != 1 || losers != 1 {
		t.Fatalf("winners=%d losers=%d results=%#v", successes, losers, results)
	}
}

func assertProductionOrderPGReceiptCount(t *testing.T, ctx context.Context, client *ent.Client, orderID int, command string, want int) {
	t.Helper()
	count := client.ProductionOrderEvent.Query().Where(productionorderevent.ProductionOrderID(orderID), productionorderevent.CommandKey(command)).CountX(ctx)
	if count != want {
		t.Fatalf("%s receipt count=%d want=%d", command, count, want)
	}
}
