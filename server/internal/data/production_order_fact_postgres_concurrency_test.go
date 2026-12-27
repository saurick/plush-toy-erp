package data

import (
	"context"
	"errors"
	"fmt"
	"io"
	"sync"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent/inventorytxn"
	"server/internal/data/model/ent/productionfact"
	"server/internal/data/model/ent/productionorder"
	"server/internal/data/model/ent/productionorderevent"
	"server/internal/data/model/ent/productionwipbatch"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

func TestProductionMaterialReturnPostgresSerializesConcurrentRegistrationAndPosting(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)
	order := f.createReleasedOrder(t, ctx, "material-return")
	item, requirement := order.Items[0], order.MaterialRequirements[0]
	handwork := f.client.ProductionWIPBatch.Query().Where(productionwipbatch.ProductionOrderItemID(item.ID), productionwipbatch.Status(biz.ProductionWIPStatusAccepted)).OnlyX(ctx)
	f.client.ProductionWIPBatch.UpdateOneID(handwork.ID).SetCompletedAt(time.Now()).SetStatus(biz.ProductionWIPStatusWaitingQuality).SaveX(ctx)
	repo := NewInventoryRepo(f.data, log.NewStdLogger(io.Discard))
	inventory := biz.NewInventoryUsecase(repo)
	lot := createTestInventoryLot(t, ctx, inventory, biz.InventorySubjectMaterial, f.materialID, "RETURN-"+f.suffix)
	stockKey := biz.InventoryBalanceKey{SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID, WarehouseID: f.materialWarehouseID, LotID: &lot.ID, UnitID: f.unitID}
	if _, err := inventory.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{
		SubjectType: stockKey.SubjectType, SubjectID: stockKey.SubjectID, WarehouseID: stockKey.WarehouseID, LotID: stockKey.LotID, UnitID: stockKey.UnitID,
		TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: decimal.NewFromInt(30), SourceType: "TEST_PRODUCTION_RETURN", IdempotencyKey: "opening-" + f.suffix,
	}); err != nil {
		t.Fatal(err)
	}
	issue, err := f.factUC.CreateProductionMaterialIssueFromOrder(ctx, productionMaterialIssueInput(
		"RETURN-ISSUE-"+f.suffix, "return-issue-"+f.suffix, order.Order.ID, item.ID, requirement.ID, f.materialWarehouseID, lot.ID, decimal.NewFromInt(10),
	))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.factUC.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, "")); err != nil {
		t.Fatal(err)
	}
	type outcome struct {
		fact *biz.ProductionFact
		err  error
	}
	completed := make(chan outcome, 2)
	start := make(chan struct{})
	for _, suffix := range []string{"A", "B"} {
		go func() {
			<-start
			key := "RETURN-" + suffix + "-" + f.suffix
			fact, err := f.factUC.CreateProductionMaterialReturn(ctx, &biz.ProductionMaterialReturnCreate{
				FactNo: key, SourceIssueID: issue.ID, Quantity: decimal.NewFromInt(6), Reason: "模拟确认原领料剩余数量", IdempotencyKey: key,
			})
			completed <- outcome{fact, err}
		}()
	}
	close(start)
	var winner *biz.ProductionFact
	var rejected int
	for range 2 {
		result := <-completed
		switch {
		case result.err == nil && winner == nil:
			winner = result.fact
		case errors.Is(result.err, biz.ErrProductionMaterialReturnQuantity):
			rejected++
		default:
			t.Fatalf("expected one return to win and the other to exceed capacity, got %#v", result)
		}
	}
	if winner == nil || rejected != 1 {
		t.Fatalf("winner=%#v rejected=%d", winner, rejected)
	}
	postAllowed := make(chan struct{})
	for range 2 {
		go func() {
			<-postAllowed
			fact, err := f.factUC.PostProductionFact(ctx, operationalFactStatusMutation(winner.ID, winner.Version, f.actorID, ""))
			completed <- outcome{fact, err}
		}()
	}
	close(postAllowed)
	for range 2 {
		result := <-completed
		if result.err != nil || result.fact.ID != winner.ID || result.fact.Status != biz.OperationalFactStatusPosted {
			t.Fatalf("post and exact replay must resolve the same receipt: %#v", result)
		}
	}
	balance, err := repo.GetInventoryBalance(ctx, stockKey)
	if err != nil || !balance.Quantity.Equal(decimal.NewFromInt(26)) {
		t.Fatalf("one return movement expected in the original lot, balance=%#v err=%v", balance, err)
	}
}

func (f productionOrderPGFixture) createReleasedOrder(t *testing.T, ctx context.Context, label string) *biz.ProductionOrderAggregate {
	t.Helper()
	created, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{
		Draft: f.draft("MO-PF-" + label + "-" + f.suffix), ActorID: f.actorID,
		IdempotencyKey: "mo-pf-create-" + label + "-" + f.suffix,
	})
	if err != nil {
		t.Fatalf("create production order: %v", err)
	}
	released, err := f.uc.Release(ctx, &biz.ProductionOrderAction{
		ID: created.Order.ID, ExpectedVersion: 1, ActorID: f.actorID,
		IdempotencyKey: "mo-pf-release-" + label + "-" + f.suffix,
	})
	if err != nil {
		t.Fatalf("release production order: %v", err)
	}
	completeProductionSchedulingTaskForTest(t, ctx, f.data, f.client, released.Order.ID, f.actorID)
	for _, item := range released.Items {
		prepareProductionHandworkBatchForFactTest(t, ctx, f.client, item.ID, f.actorID)
	}
	return released
}

func (f productionOrderPGFixture) linkedFactInput(order *biz.ProductionOrderAggregate, label string, quantity int64) biz.OperationalFactMutation {
	return f.linkedFactInputForLine(order, 0, label, quantity)
}

func (f productionOrderPGFixture) linkedFactInputForLine(order *biz.ProductionOrderAggregate, lineIndex int, label string, quantity int64) biz.OperationalFactMutation {
	sourceType, sourceID, sourceLineID := biz.ProductionOrderSourceType, order.Order.ID, order.Items[lineIndex].ID
	skuID := f.skuID
	batchID := f.client.ProductionWIPBatch.Query().Where(productionwipbatch.ProductionOrderItemID(order.Items[lineIndex].ID), productionwipbatch.Status(biz.ProductionWIPStatusAccepted)).OnlyX(context.Background()).ID
	return biz.OperationalFactMutation{
		FactNo: "PF-" + label + "-" + f.suffix, FactType: biz.ProductionFactFinishedGoodsReceipt,
		SubjectType: biz.InventorySubjectProduct, SubjectID: f.productID, ProductSkuID: &skuID,
		WarehouseID: f.warehouseID, UnitID: f.unitID, Quantity: decimal.NewFromInt(quantity),
		SourceType: &sourceType, SourceID: &sourceID, SourceLineID: &sourceLineID,
		ProductionWIPBatchID: &batchID,
		OccurredAt:           time.Now().UTC(), OccurredAtSpecified: true,
		IdempotencyKey: "pf-" + label + "-" + f.suffix,
	}
}

func (f productionOrderPGFixture) createAndPostLinkedFact(t *testing.T, ctx context.Context, order *biz.ProductionOrderAggregate, lineIndex int, label string, quantity int64) *biz.ProductionFact {
	t.Helper()
	input := f.linkedFactInputForLine(order, lineIndex, label, quantity)
	fact, err := f.factUC.CreateProductionFactDraft(ctx, &input)
	if err != nil {
		t.Fatalf("create linked fact: %v", err)
	}
	posted, err := f.factUC.PostProductionFact(ctx, operationalFactStatusMutation(fact.ID, fact.Version, f.actorID, ""))
	if err != nil {
		t.Fatalf("post linked fact: %v", err)
	}
	return posted
}

func (f productionOrderPGFixture) createCorruptPostedFact(
	t *testing.T,
	ctx context.Context,
	order *biz.ProductionOrderAggregate,
	label string,
	sourceLineID int,
	quantity int64,
) {
	t.Helper()
	fact := f.client.ProductionFact.Create().
		SetFactNo("PF-" + label + "-" + f.suffix).
		SetFactType(biz.ProductionFactFinishedGoodsReceipt).
		SetStatus(biz.OperationalFactStatusDraft).
		SetSubjectType(biz.InventorySubjectProduct).
		SetSubjectID(f.productID).
		SetProductSkuID(f.skuID).
		SetWarehouseID(f.warehouseID).
		SetUnitID(f.unitID).
		SetQuantity(decimal.NewFromInt(quantity)).
		SetIdempotencyKey("pf-" + label + "-" + f.suffix).
		SetSourceType(biz.ProductionOrderSourceType).
		SetSourceID(order.Order.ID).
		SetSourceLineID(sourceLineID).
		SetOccurredAt(time.Now().UTC()).
		SetOccurredAtSpecified(true).
		SaveX(ctx)

	// The close path must fail closed for a corrupt historical terminal row,
	// while runtime Ent builders must only create DRAFT facts.
	result, err := f.data.sqldb.ExecContext(
		ctx,
		"UPDATE production_facts SET status = $1, posted_at = CURRENT_TIMESTAMP, posted_by = $2 WHERE id = $3",
		biz.OperationalFactStatusPosted,
		f.actorID,
		fact.ID,
	)
	if err != nil {
		t.Fatalf("prepare corrupt posted production fact: %v", err)
	}
	if affected, err := result.RowsAffected(); err != nil || affected != 1 {
		t.Fatalf("prepare corrupt posted production fact affected=%d err=%v", affected, err)
	}
}

func (f productionOrderPGFixture) assertProductionFactReversed(t *testing.T, ctx context.Context, factID int) {
	t.Helper()
	fact := f.client.ProductionFact.GetX(ctx, factID)
	if fact.Status != biz.OperationalFactStatusCancelled {
		t.Fatalf("production fact %d status=%s, want CANCELLED", factID, fact.Status)
	}
	postKey := biz.OperationalFactInventoryIdempotencyKey(biz.ProductionFactSourceType, factID, factID, "POST")
	original := f.client.InventoryTxn.Query().Where(inventorytxn.IdempotencyKey(postKey)).OnlyX(ctx)
	reversalKey := biz.OperationalFactInventoryIdempotencyKey(biz.ProductionFactSourceType, factID, factID, "REVERSAL")
	reversal := f.client.InventoryTxn.Query().Where(inventorytxn.IdempotencyKey(reversalKey)).OnlyX(ctx)
	if reversal.TxnType != biz.InventoryTxnReversal || reversal.ReversalOfTxnID == nil || *reversal.ReversalOfTxnID != original.ID {
		t.Fatalf("production fact %d reversal=%#v original=%#v", factID, reversal, original)
	}
}

func TestProductionOrderPostgresConcurrentFactReplayAndQuantityWinner(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)
	order := f.createReleasedOrder(t, ctx, "quantity")

	input := f.linkedFactInput(order, "same", 6)
	start := make(chan struct{})
	created := make([]*biz.ProductionFact, 2)
	errs := make([]error, 2)
	var wg sync.WaitGroup
	for i := range created {
		wg.Add(1)
		go func(index int) {
			defer wg.Done()
			<-start
			created[index], errs[index] = f.factUC.CreateProductionFactDraft(ctx, &input)
		}(i)
	}
	close(start)
	wg.Wait()
	if errs[0] != nil || errs[1] != nil || created[0].ID != created[1].ID {
		t.Fatalf("exact fact replay mismatch: facts=%#v errs=%#v", created, errs)
	}
	if count := f.client.ProductionFact.Query().Where(productionfact.IdempotencyKey(input.IdempotencyKey)).CountX(ctx); count != 1 {
		t.Fatalf("exact replay created %d facts", count)
	}

	secondInput := f.linkedFactInput(order, "second", 6)
	if _, err := f.factUC.CreateProductionFactDraft(ctx, &secondInput); !errors.Is(err, biz.ErrProductionWIPQuantityExceeded) {
		t.Fatalf("routed completion drafts must reserve WIP capacity: %v", err)
	}

	raceOrder := f.createReleasedOrder(t, ctx, "draft-capacity")
	inputs := []biz.OperationalFactMutation{f.linkedFactInput(raceOrder, "capacity-a", 6), f.linkedFactInput(raceOrder, "capacity-b", 6)}
	start = make(chan struct{})
	for i := range inputs {
		wg.Add(1)
		go func(index int) {
			defer wg.Done()
			<-start
			created[index], errs[index] = f.factUC.CreateProductionFactDraft(ctx, &inputs[index])
		}(i)
	}
	close(start)
	wg.Wait()
	var winner *biz.ProductionFact
	for i, err := range errs {
		if err == nil && winner == nil {
			winner = created[i]
		} else if !errors.Is(err, biz.ErrProductionWIPQuantityExceeded) {
			t.Fatalf("unexpected capacity race outcome: %v", errs)
		}
	}
	if winner == nil {
		t.Fatalf("no legal capacity winner: %v", errs)
	}
	if count := f.client.ProductionFact.Query().Where(productionfact.SourceType(biz.ProductionOrderSourceType), productionfact.SourceID(raceOrder.Order.ID)).CountX(ctx); count != 1 {
		t.Fatalf("quantity loser persisted a draft: %d", count)
	}
	request := operationalFactStatusMutation(winner.ID, winner.Version, f.actorID, "")
	start = make(chan struct{})
	for i := range errs {
		wg.Add(1)
		go func(index int) { defer wg.Done(); <-start; _, errs[index] = f.factUC.PostProductionFact(ctx, request) }(i)
	}
	close(start)
	wg.Wait()
	if errs[0] != nil || errs[1] != nil {
		t.Fatalf("post replay: %v", errs)
	}
	if count := f.client.InventoryTxn.Query().Where(inventorytxn.SourceType(biz.ProductionFactSourceType), inventorytxn.SourceID(winner.ID)).CountX(ctx); count != 1 {
		t.Fatalf("post replay wrote %d stock transactions", count)
	}

}

func TestProductionOrderPostgresScheduleRejectAndIssueOneWinner(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)
	created, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{Draft: f.draft("MO-RJ-" + f.suffix), ActorID: f.actorID, IdempotencyKey: "schedule-create-" + f.suffix})
	if err != nil {
		t.Fatal(err)
	}
	order, err := f.uc.Release(ctx, &biz.ProductionOrderAction{ID: created.Order.ID, ExpectedVersion: created.Order.Version, ActorID: f.actorID, IdempotencyKey: "schedule-release-" + f.suffix})
	if err != nil {
		t.Fatal(err)
	}
	inventory := biz.NewInventoryUsecase(NewInventoryRepo(f.data, log.NewStdLogger(io.Discard)))
	lot := createTestInventoryLot(t, ctx, inventory, biz.InventorySubjectMaterial, f.materialID, "RJ-"+f.suffix)
	if _, err = inventory.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{
		SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID, WarehouseID: f.materialWarehouseID, LotID: &lot.ID, UnitID: f.unitID,
		TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: decimal.NewFromInt(10), SourceType: "TEST_SCHEDULE", IdempotencyKey: "schedule-opening-" + f.suffix,
	}); err != nil {
		t.Fatal(err)
	}
	issue, err := f.factUC.CreateProductionMaterialIssueFromOrder(ctx, productionMaterialIssueInput("MI-RJ-"+f.suffix, "rj-"+f.suffix, order.Order.ID, order.Items[0].ID, order.MaterialRequirements[0].ID, f.materialWarehouseID, lot.ID, decimal.NewFromInt(1)))
	if err != nil {
		t.Fatal(err)
	}
	start := make(chan struct{})
	post, reject := make(chan error, 1), make(chan error, 1)
	go func() {
		<-start
		_, err := f.factUC.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, ""))
		post <- err
	}()
	go func() {
		<-start
		reject <- changeSchedulingForTest(ctx, f.data, order.Order.ID, f.actorID, "rejected", "reject_task_action")
	}()
	close(start)
	postErr, rejectErr := <-post, <-reject
	posted := postErr == nil && errors.Is(rejectErr, biz.ErrProductionSchedulingCommitted)
	rejected := rejectErr == nil && errors.Is(postErr, biz.ErrProductionSchedulingRejected)
	if !posted && !rejected {
		t.Fatalf("post=%v reject=%v", postErr, rejectErr)
	}
	task, err := getSourceWorkflowTaskWithClient(ctx, f.client, biz.WorkflowSourceTaskProductionSchedulingGroup, order.Order.ID)
	if err != nil {
		t.Fatal(err)
	}
	balance, err := NewInventoryRepo(f.data, log.NewStdLogger(io.Discard)).GetInventoryBalance(ctx, biz.InventoryBalanceKey{
		SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID, WarehouseID: f.materialWarehouseID, LotID: &lot.ID, UnitID: f.unitID,
	})
	if err != nil {
		t.Fatal(err)
	}
	status := f.client.ProductionFact.GetX(ctx, issue.ID).Status
	wantTask, wantFact, wantBalance := "ready", biz.OperationalFactStatusPosted, int64(9)
	if rejectErr == nil {
		wantTask, wantFact, wantBalance = "rejected", biz.OperationalFactStatusDraft, 10
	}
	if task.TaskStatusKey != wantTask || status != wantFact || !balance.Quantity.Equal(decimal.NewFromInt(wantBalance)) {
		t.Fatalf("schedule=%s fact=%s balance=%s", task.TaskStatusKey, status, balance.Quantity)
	}
}

func TestProductionOrderPostgresCancellationAndFactPostingOneWinner(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)
	for iteration := 0; iteration < 8; iteration++ {
		label := fmt.Sprintf("race-%d", iteration)
		order := f.createReleasedOrder(t, ctx, label)
		input := f.linkedFactInput(order, label, 1)
		fact, err := f.factUC.CreateProductionFactDraft(ctx, &input)
		if err != nil {
			t.Fatalf("create linked fact: %v", err)
		}
		postRequest := operationalFactStatusMutation(fact.ID, fact.Version, f.actorID, "")

		start := make(chan struct{})
		var postErr, cancelErr error
		reason := "并发取消验证"
		var wg sync.WaitGroup
		wg.Add(2)
		go func() {
			defer wg.Done()
			<-start
			_, postErr = f.factUC.PostProductionFact(ctx, postRequest)
		}()
		go func() {
			defer wg.Done()
			<-start
			_, cancelErr = f.uc.Cancel(ctx, &biz.ProductionOrderAction{
				ID: order.Order.ID, ExpectedVersion: 2, ActorID: f.actorID,
				IdempotencyKey: "mo-pf-cancel-" + label + "-" + f.suffix,
				Reason:         &reason,
			})
		}()
		close(start)
		wg.Wait()

		orderRow := f.client.ProductionOrder.Query().Where(productionorder.ID(order.Order.ID)).OnlyX(ctx)
		factRow := f.client.ProductionFact.GetX(ctx, fact.ID)
		if postErr != nil || (!errors.Is(cancelErr, biz.ErrProductionOrderInvalidState) &&
			!errors.Is(cancelErr, biz.ErrProductionOrderHasPostedFacts) &&
			!errors.Is(cancelErr, biz.ErrProductionOrderFactDependency)) {
			t.Fatalf("iteration %d must post the existing draft and reject parent cancellation: post=%v cancel=%v", iteration, postErr, cancelErr)
		}
		if orderRow.Status != biz.ProductionOrderStatusReleased || factRow.Status != biz.OperationalFactStatusPosted {
			t.Fatalf("iteration %d invalid final state: order=%s fact=%s", iteration, orderRow.Status, factRow.Status)
		}
	}
}

func TestProductionOrderPostgresCreateAndSettleNeverLeavesActiveDraftOnSettledOrder(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)
	for _, target := range []string{biz.ProductionOrderStatusClosed, biz.ProductionOrderStatusCancelled} {
		for iteration := 0; iteration < 8; iteration++ {
			label := fmt.Sprintf("create-settle-%s-%d", target, iteration)
			order := f.createReleasedOrder(t, ctx, label)
			lotNo := "PG-PF-" + label + "-" + f.suffix
			input := &biz.ProductionCompletionFromOrderCreate{
				FactNo: "PF-" + label + "-" + f.suffix, ProductionOrderID: order.Order.ID,
				ProductionOrderItemID: order.Items[0].ID, WarehouseID: f.warehouseID,
				ProductionWIPBatchID: *f.linkedFactInput(order, label, 1).ProductionWIPBatchID,
				NewLotNo:             &lotNo, Quantity: decimal.NewFromInt(1), IdempotencyKey: "pf-" + label + "-" + f.suffix,
			}
			reason := "并发结算验证"
			start := make(chan struct{})
			var fact *biz.ProductionFact
			var createErr, settleErr error
			var wg sync.WaitGroup
			wg.Add(2)
			go func() {
				defer wg.Done()
				<-start
				fact, createErr = f.factUC.CreateProductionCompletionFromOrder(ctx, input)
			}()
			go func() {
				defer wg.Done()
				<-start
				action := &biz.ProductionOrderAction{
					ID: order.Order.ID, ExpectedVersion: 2, ActorID: f.actorID,
					IdempotencyKey: "settle-" + label + "-" + f.suffix, Reason: &reason,
				}
				if target == biz.ProductionOrderStatusClosed {
					_, settleErr = f.uc.Close(ctx, action)
				} else {
					_, settleErr = f.uc.Cancel(ctx, action)
				}
			}()
			close(start)
			wg.Wait()

			orderRow := f.client.ProductionOrder.GetX(ctx, order.Order.ID)
			facts := f.client.ProductionFact.Query().Where(
				productionfact.SourceType(biz.ProductionOrderSourceType),
				productionfact.SourceID(order.Order.ID),
			).AllX(ctx)
			switch {
			case settleErr == nil:
				if !errors.Is(createErr, biz.ErrProductionOrderInvalidState) || orderRow.Status != target || len(facts) != 0 || fact != nil {
					t.Fatalf("%s settle winner escaped invariant: create=%v settle=%v order=%s facts=%#v fact=%#v", target, createErr, settleErr, orderRow.Status, facts, fact)
				}
			case createErr == nil:
				if !errors.Is(settleErr, biz.ErrProductionOrderFactDependency) || orderRow.Status != biz.ProductionOrderStatusReleased || len(facts) != 1 || facts[0].Status != biz.OperationalFactStatusDraft || fact == nil || fact.ID != facts[0].ID {
					t.Fatalf("%s create winner escaped invariant: create=%v settle=%v order=%s facts=%#v fact=%#v", target, createErr, settleErr, orderRow.Status, facts, fact)
				}
			default:
				t.Fatalf("%s race has no legal winner: create=%v settle=%v order=%s facts=%#v", target, createErr, settleErr, orderRow.Status, facts)
			}
		}
	}
}

func TestProductionOrderPostgresCloseRequiresCompletionOrReasonAndReplaysExactly(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)

	complete := f.createReleasedOrder(t, ctx, "close-complete")
	f.createAndPostLinkedFact(t, ctx, complete, 0, "close-complete", 10)
	closed, err := f.uc.Close(ctx, &biz.ProductionOrderAction{
		ID: complete.Order.ID, ExpectedVersion: 2, ActorID: f.actorID,
		IdempotencyKey: "close-complete-" + f.suffix,
	})
	if err != nil || closed.Order.Status != biz.ProductionOrderStatusClosed || closed.Order.CloseReason != nil {
		t.Fatalf("complete close without reason = %#v, %v", closed, err)
	}
	replayed, err := f.uc.Close(ctx, &biz.ProductionOrderAction{
		ID: complete.Order.ID, ExpectedVersion: 999, ActorID: f.actorID,
		IdempotencyKey: "close-complete-" + f.suffix,
	})
	if err != nil || replayed.Order.Version != closed.Order.Version {
		t.Fatalf("close exact replay = %#v, %v", replayed, err)
	}
	changedReason := "改变首次关闭意图"
	if _, err := f.uc.Close(ctx, &biz.ProductionOrderAction{
		ID: complete.Order.ID, ExpectedVersion: 999, ActorID: f.actorID,
		IdempotencyKey: "close-complete-" + f.suffix, Reason: &changedReason,
	}); !errors.Is(err, biz.ErrIdempotencyConflict) {
		t.Fatalf("changed close reason error = %v", err)
	}
	if _, err := f.uc.Close(ctx, &biz.ProductionOrderAction{
		ID: complete.Order.ID, ExpectedVersion: 2, ActorID: f.actorID,
		IdempotencyKey: "close-complete-stale-" + f.suffix,
	}); !errors.Is(err, biz.ErrProductionOrderConflict) {
		t.Fatalf("stale close version error = %v", err)
	}
	if count := f.client.ProductionOrderEvent.Query().Where(
		productionorderevent.ProductionOrderID(complete.Order.ID),
		productionorderevent.CommandKey(biz.ProductionOrderCommandClose),
	).CountX(ctx); count != 1 {
		t.Fatalf("close replay/CAS receipt count=%d", count)
	}

	incomplete := f.createReleasedOrder(t, ctx, "close-incomplete")
	if _, err := f.uc.Close(ctx, &biz.ProductionOrderAction{
		ID: incomplete.Order.ID, ExpectedVersion: 2, ActorID: f.actorID,
		IdempotencyKey: "close-incomplete-missing-" + f.suffix,
	}); !errors.Is(err, biz.ErrProductionOrderCloseReasonRequired) {
		t.Fatalf("incomplete close without reason error = %v", err)
	}
	if count := f.client.ProductionOrderEvent.Query().Where(
		productionorderevent.ProductionOrderID(incomplete.Order.ID),
		productionorderevent.CommandKey(biz.ProductionOrderCommandClose),
	).CountX(ctx); count != 0 {
		t.Fatalf("failed close receipt count=%d", count)
	}
	row := f.client.ProductionOrder.GetX(ctx, incomplete.Order.ID)
	if row.Status != biz.ProductionOrderStatusReleased || row.Version != 2 {
		t.Fatalf("failed close must roll back order: %#v", row)
	}
	reason := "计划调整，按当前完成量短关闭"
	shortClosed, err := f.uc.Close(ctx, &biz.ProductionOrderAction{
		ID: incomplete.Order.ID, ExpectedVersion: 2, ActorID: f.actorID,
		IdempotencyKey: "close-incomplete-reason-" + f.suffix, Reason: &reason,
	})
	if err != nil || shortClosed.Order.CloseReason == nil || *shortClosed.Order.CloseReason != reason {
		t.Fatalf("short close with reason = %#v, %v", shortClosed, err)
	}

	reversed := f.createReleasedOrder(t, ctx, "close-reversed")
	fact := f.createAndPostLinkedFact(t, ctx, reversed, 0, "close-reversed", 10)
	if _, err := f.factUC.CancelPostedProductionFact(ctx, operationalFactStatusMutation(fact.ID, fact.Version, f.actorID, "撤销已完成入库以验证短关闭")); err != nil {
		t.Fatalf("reverse completed fact: %v", err)
	}
	f.assertProductionFactReversed(t, ctx, fact.ID)
	if _, err := f.uc.Close(ctx, &biz.ProductionOrderAction{
		ID: reversed.Order.ID, ExpectedVersion: 2, ActorID: f.actorID,
		IdempotencyKey: "close-after-reversal-missing-" + f.suffix,
	}); !errors.Is(err, biz.ErrProductionOrderCloseReasonRequired) {
		t.Fatalf("reversal must make order incomplete: %v", err)
	}
	if _, err := f.uc.Close(ctx, &biz.ProductionOrderAction{
		ID: reversed.Order.ID, ExpectedVersion: 2, ActorID: f.actorID,
		IdempotencyKey: "close-after-reversal-reason-" + f.suffix, Reason: &reason,
	}); err != nil {
		t.Fatalf("short close after reversal: %v", err)
	}

	closedThenReversed := f.createReleasedOrder(t, ctx, "close-then-reversed")
	closedFact := f.createAndPostLinkedFact(t, ctx, closedThenReversed, 0, "close-then-reversed", 10)
	closedOrder, err := f.uc.Close(ctx, &biz.ProductionOrderAction{
		ID: closedThenReversed.Order.ID, ExpectedVersion: 2, ActorID: f.actorID,
		IdempotencyKey: "close-then-reversed-" + f.suffix,
	})
	if err != nil || closedOrder.Order.Status != biz.ProductionOrderStatusClosed || closedOrder.Order.CloseReason != nil {
		t.Fatalf("close before correction = %#v, %v", closedOrder, err)
	}
	if _, err := f.factUC.CancelPostedProductionFact(ctx, operationalFactStatusMutation(closedFact.ID, closedFact.Version, f.actorID, "关闭后纠正完工入库")); err != nil {
		t.Fatalf("closed order fact must remain reversible: %v", err)
	}
	f.assertProductionFactReversed(t, ctx, closedFact.ID)
	closedRow := f.client.ProductionOrder.GetX(ctx, closedThenReversed.Order.ID)
	if closedRow.Status != biz.ProductionOrderStatusClosed || closedRow.Version != 3 || closedRow.CloseReason != nil {
		t.Fatalf("correction must preserve original close decision: %#v", closedRow)
	}
	if count := f.client.ProductionOrderEvent.Query().Where(
		productionorderevent.ProductionOrderID(closedThenReversed.Order.ID),
		productionorderevent.CommandKey(biz.ProductionOrderCommandClose),
	).CountX(ctx); count != 1 {
		t.Fatalf("correction must preserve one close receipt, got %d", count)
	}
}

func TestProductionOrderPostgresCloseChecksEveryLineIndependently(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)
	draft := f.draft("MO-PF-CLOSE-MULTI-" + f.suffix)
	draft.Items[0].PlannedQuantity = decimal.NewFromInt(3)
	second := draft.Items[0]
	second.LineNo = 2
	second.PlannedQuantity = decimal.NewFromInt(4)
	draft.Items = append(draft.Items, second)
	created, err := f.uc.CreateDraft(ctx, &biz.ProductionOrderCreate{Draft: draft, ActorID: f.actorID, IdempotencyKey: "close-multi-create-" + f.suffix})
	if err != nil {
		t.Fatalf("create multi-line order: %v", err)
	}
	order, err := f.uc.Release(ctx, &biz.ProductionOrderAction{ID: created.Order.ID, ExpectedVersion: 1, ActorID: f.actorID, IdempotencyKey: "close-multi-release-" + f.suffix})
	if err != nil {
		t.Fatalf("release multi-line order: %v", err)
	}
	completeProductionSchedulingTaskForTest(t, ctx, f.data, f.client, order.Order.ID, f.actorID)
	for _, item := range order.Items {
		prepareProductionHandworkBatchForFactTest(t, ctx, f.client, item.ID, f.actorID)
	}
	f.createAndPostLinkedFact(t, ctx, order, 0, "close-multi-line-1", 3)
	f.createAndPostLinkedFact(t, ctx, order, 1, "close-multi-line-2-part", 3)
	if _, err := f.uc.Close(ctx, &biz.ProductionOrderAction{ID: order.Order.ID, ExpectedVersion: 2, ActorID: f.actorID, IdempotencyKey: "close-multi-incomplete-" + f.suffix}); !errors.Is(err, biz.ErrProductionOrderCloseReasonRequired) {
		t.Fatalf("one incomplete line must reject normal close: %v", err)
	}
	f.createAndPostLinkedFact(t, ctx, order, 1, "close-multi-line-2-rest", 1)
	closed, err := f.uc.Close(ctx, &biz.ProductionOrderAction{ID: order.Order.ID, ExpectedVersion: 2, ActorID: f.actorID, IdempotencyKey: "close-multi-complete-" + f.suffix})
	if err != nil || closed.Order.Status != biz.ProductionOrderStatusClosed {
		t.Fatalf("multi-line completed close = %#v, %v", closed, err)
	}
}

func TestProductionOrderPostgresCloseFailsClosedForCorruptOrExcessFacts(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)
	reason := "异常数据人工核对"

	wrong := f.createReleasedOrder(t, ctx, "close-wrong-source")
	wrongLineID := wrong.Items[0].ID + 999999
	f.createCorruptPostedFact(t, ctx, wrong, "close-wrong", wrongLineID, 1)
	if _, err := f.uc.Close(ctx, &biz.ProductionOrderAction{
		ID: wrong.Order.ID, ExpectedVersion: 2, ActorID: f.actorID,
		IdempotencyKey: "close-wrong-source-" + f.suffix, Reason: &reason,
	}); !errors.Is(err, biz.ErrProductionOrderFactSourceInvalid) {
		t.Fatalf("wrong source close error = %v", err)
	}

	excess := f.createReleasedOrder(t, ctx, "close-excess")
	f.createCorruptPostedFact(t, ctx, excess, "close-excess", excess.Items[0].ID, 11)
	if _, err := f.uc.Close(ctx, &biz.ProductionOrderAction{
		ID: excess.Order.ID, ExpectedVersion: 2, ActorID: f.actorID,
		IdempotencyKey: "close-excess-" + f.suffix, Reason: &reason,
	}); !errors.Is(err, biz.ErrProductionOrderQuantityExceeded) {
		t.Fatalf("excess quantity close error = %v", err)
	}
	for _, orderID := range []int{wrong.Order.ID, excess.Order.ID} {
		row := f.client.ProductionOrder.GetX(ctx, orderID)
		if row.Status != biz.ProductionOrderStatusReleased || row.Version != 2 {
			t.Fatalf("failed close must preserve order %d: %#v", orderID, row)
		}
		if count := f.client.ProductionOrderEvent.Query().Where(
			productionorderevent.ProductionOrderID(orderID),
			productionorderevent.CommandKey(biz.ProductionOrderCommandClose),
		).CountX(ctx); count != 0 {
			t.Fatalf("failed close order %d receipt count=%d", orderID, count)
		}
	}
}

func TestProductionOrderPostgresCloseSerializesWithFactPostAndReversal(t *testing.T) {
	ctx := context.Background()
	f := openProductionOrderPGFixture(t)
	const iterations = 8
	// Each post/reversal race owns a ten-unit plan against this shared sales source.
	f.client.SalesOrderItem.UpdateOneID(f.salesItemID).SetOrderedQuantity(decimal.NewFromInt(2 * iterations * 10)).SaveX(ctx)
	for iteration := 0; iteration < iterations; iteration++ {
		label := fmt.Sprintf("close-post-race-%d", iteration)
		order := f.createReleasedOrder(t, ctx, label)
		input := f.linkedFactInput(order, label, 10)
		fact, err := f.factUC.CreateProductionFactDraft(ctx, &input)
		if err != nil {
			t.Fatalf("create post-race fact: %v", err)
		}
		postRequest := operationalFactStatusMutation(fact.ID, fact.Version, f.actorID, "")
		start := make(chan struct{})
		var postErr, closeErr error
		var wg sync.WaitGroup
		wg.Add(2)
		go func() { defer wg.Done(); <-start; _, postErr = f.factUC.PostProductionFact(ctx, postRequest) }()
		go func() {
			defer wg.Done()
			<-start
			_, closeErr = f.uc.Close(ctx, &biz.ProductionOrderAction{ID: order.Order.ID, ExpectedVersion: 2, ActorID: f.actorID, IdempotencyKey: "close-post-race-" + label + "-" + f.suffix})
		}()
		close(start)
		wg.Wait()
		orderRow := f.client.ProductionOrder.GetX(ctx, order.Order.ID)
		factRow := f.client.ProductionFact.GetX(ctx, fact.ID)
		if postErr != nil {
			t.Fatalf("fact post must remain legal while order is released: %v", postErr)
		}
		switch {
		case closeErr == nil:
			if orderRow.Status != biz.ProductionOrderStatusClosed || factRow.Status != biz.OperationalFactStatusPosted {
				t.Fatalf("serialized post then close mismatch: order=%s fact=%s", orderRow.Status, factRow.Status)
			}
		case errors.Is(closeErr, biz.ErrProductionOrderFactDependency):
			if orderRow.Status != biz.ProductionOrderStatusReleased || factRow.Status != biz.OperationalFactStatusPosted {
				t.Fatalf("close-before-post failure mismatch: order=%s fact=%s", orderRow.Status, factRow.Status)
			}
		default:
			t.Fatalf("unexpected close/post race result: close=%v post=%v", closeErr, postErr)
		}
	}

	for iteration := 0; iteration < iterations; iteration++ {
		label := fmt.Sprintf("close-reverse-race-%d", iteration)
		order := f.createReleasedOrder(t, ctx, label)
		fact := f.createAndPostLinkedFact(t, ctx, order, 0, label, 10)
		cancelRequest := operationalFactStatusMutation(fact.ID, fact.Version, f.actorID, "并发撤销完工入库")
		start := make(chan struct{})
		var reverseErr, closeErr error
		var wg sync.WaitGroup
		wg.Add(2)
		go func() {
			defer wg.Done()
			<-start
			_, reverseErr = f.factUC.CancelPostedProductionFact(ctx, cancelRequest)
		}()
		go func() {
			defer wg.Done()
			<-start
			_, closeErr = f.uc.Close(ctx, &biz.ProductionOrderAction{ID: order.Order.ID, ExpectedVersion: 2, ActorID: f.actorID, IdempotencyKey: "close-reverse-race-" + label + "-" + f.suffix})
		}()
		close(start)
		wg.Wait()
		orderRow := f.client.ProductionOrder.GetX(ctx, order.Order.ID)
		factRow := f.client.ProductionFact.GetX(ctx, fact.ID)
		switch {
		case closeErr == nil && reverseErr == nil:
			if orderRow.Status != biz.ProductionOrderStatusClosed || factRow.Status != biz.OperationalFactStatusCancelled {
				t.Fatalf("close then reversal mismatch: order=%s fact=%s", orderRow.Status, factRow.Status)
			}
		case reverseErr == nil && errors.Is(closeErr, biz.ErrProductionOrderCloseReasonRequired):
			if orderRow.Status != biz.ProductionOrderStatusReleased || factRow.Status != biz.OperationalFactStatusCancelled {
				t.Fatalf("reversal winner mismatch: order=%s fact=%s", orderRow.Status, factRow.Status)
			}
		default:
			t.Fatalf("close/reversal race must have one legal winner: close=%v reverse=%v", closeErr, reverseErr)
		}
		f.assertProductionFactReversed(t, ctx, fact.ID)
		closeReceiptCount := f.client.ProductionOrderEvent.Query().Where(
			productionorderevent.ProductionOrderID(order.Order.ID),
			productionorderevent.CommandKey(biz.ProductionOrderCommandClose),
		).CountX(ctx)
		if closeErr == nil && closeReceiptCount != 1 {
			t.Fatalf("successful concurrent close receipt count=%d", closeReceiptCount)
		}
		if errors.Is(closeErr, biz.ErrProductionOrderInvalidState) && closeReceiptCount != 0 {
			t.Fatalf("failed concurrent close receipt count=%d", closeReceiptCount)
		}
	}
}
