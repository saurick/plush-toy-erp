package data

import (
	"context"
	"entgo.io/ent/dialect"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/inventorytxn"
	"server/internal/data/model/ent/productionexceptiondecision"
	"server/internal/data/model/ent/productionfact"
	"server/internal/data/model/ent/productionwipbatch"

	"github.com/shopspring/decimal"
)

var _ biz.ProductionMaterialReturnRepo = (*operationalFactRepo)(nil)

func (r *operationalFactRepo) CreateProductionMaterialReturn(ctx context.Context, in *biz.ProductionMaterialReturnCreate) (*biz.ProductionFact, error) {
	preview, err := r.data.postgres.ProductionFact.Get(ctx, in.SourceIssueID)
	if ent.IsNotFound(err) {
		return nil, biz.ErrProductionMaterialReturnSource
	}
	if err != nil {
		return nil, err
	}
	tx, err := r.inv.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	issue, requirement, err := lockProductionReturnMaterialIssue(ctx, tx, preview)
	if err != nil {
		return nil, err
	}
	sourceType := biz.ProductionFactSourceType
	mutation := &biz.OperationalFactMutation{
		FactNo: in.FactNo, FactType: biz.ProductionFactMaterialReturn, SubjectType: issue.SubjectType, SubjectID: issue.SubjectID,
		WarehouseID: issue.WarehouseID, UnitID: issue.UnitID, LotID: issue.LotID, Quantity: in.Quantity,
		SourceType: &sourceType, SourceID: &issue.ID, SourceLineID: &requirement.ID,
		IdempotencyKey: in.IdempotencyKey, OccurredAt: in.OccurredAt, OccurredAtSpecified: in.OccurredAtSpecified, Note: &in.Reason,
	}
	if replay, found, err := findProductionFactReplay(ctx, tx.client, mutation); err != nil || found {
		return productionMaterialReturnSourceIdentity(replay, issue, requirement), err
	}
	if err := validateProductionMaterialReturnAvailability(ctx, tx.client, issue, requirement, in.Quantity, 0, true); err != nil {
		return nil, err
	}
	draft := *mutation
	if draft.FactNo == "" {
		// 与同一日期的其他退仓单串行分配，回放先于取号。
		if tx.dialect == dialect.Postgres {
			if _, err := tx.sqlTx.ExecContext(ctx, "SELECT pg_advisory_xact_lock($1)", int64(0x5052544e4f)); err != nil {
				return nil, err
			}
		}
		draft.FactNo, err = nextReturnNumber(ctx, tx.client)
		if err != nil {
			return nil, err
		}
	}
	created, err := createProductionFactDraftWithClient(ctx, tx.client, &draft)
	if err == nil {
		err = tx.sqlTx.Commit()
		if err == nil {
			tx.sqlTx = nil
			return productionMaterialReturnSourceIdentity(created, issue, requirement), nil
		}
	}
	rollbackInventoryDBTx(ctx, tx, r.log)
	if replay, found, replayErr := findProductionFactReplay(ctx, r.data.postgres, mutation); replayErr != nil || found {
		return productionMaterialReturnSourceIdentity(replay, issue, requirement), replayErr
	}
	return nil, err
}

func (r *operationalFactRepo) postProductionMaterialReturn(ctx context.Context, preview *ent.ProductionFact, in *biz.OperationalFactStatusMutation, cancel bool) (*biz.ProductionFact, error) {
	if preview.SourceType == nil || *preview.SourceType != biz.ProductionFactSourceType || preview.SourceID == nil {
		return nil, biz.ErrProductionMaterialReturnSource
	}
	issuePreview, err := r.data.postgres.ProductionFact.Get(ctx, *preview.SourceID)
	if ent.IsNotFound(err) {
		return nil, biz.ErrProductionMaterialReturnSource
	}
	if err != nil {
		return nil, err
	}
	tx, err := r.inv.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	issue, requirement, err := lockProductionReturnMaterialIssue(ctx, tx, issuePreview)
	if err != nil {
		return nil, err
	}
	if err := lockOperationalFactRow(ctx, tx, "production_facts", in.ID, biz.ErrProductionFactNotFound); err != nil {
		return nil, err
	}
	row, err := tx.client.ProductionFact.Get(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	if !matchesProductionMaterialReturnIssue(row, issue) || row.SourceLineID == nil || *row.SourceLineID != requirement.ID {
		return nil, biz.ErrProductionMaterialReturnSource
	}
	finish := func(row *ent.ProductionFact) (*biz.ProductionFact, error) {
		fact, err := commitProductionFact(ctx, tx, row)
		return productionMaterialReturnSourceIdentity(fact, issue, requirement), err
	}
	if cancel {
		replay, err := versionedOperationalFactCancellationReplay(row.Status, row.Version, row.CancelledBy, row.CancelReason, in)
		if err != nil {
			return nil, err
		}
		if replay {
			return finish(row)
		}
		if row.Status != biz.OperationalFactStatusDraft && row.Status != biz.OperationalFactStatusPosted {
			return nil, biz.ErrBadParam
		}
		if row.Status == biz.OperationalFactStatusPosted {
			if err := r.applyProductionFactInventory(ctx, tx, row, in, true); err != nil {
				return nil, err
			}
		}
		if err := updateVersionedOperationalFactCancellation(ctx, tx, "production_facts", row.ID, in.ExpectedVersion, row.Status, in.ActorID, in.Reason, time.Now()); err != nil {
			return nil, err
		}
	} else {
		replay, err := versionedOperationalFactTransitionReplay(row.Status, row.Version, in.ExpectedVersion, biz.OperationalFactStatusPosted, row.PostedBy, in.ActorID)
		if err != nil {
			return nil, err
		}
		if replay {
			return finish(row)
		}
		if row.Status != biz.OperationalFactStatusDraft {
			return nil, biz.ErrBadParam
		}
		if err := validateProductionMaterialReturnAvailability(ctx, tx.client, issue, requirement, row.Quantity, row.ID, false); err != nil {
			return nil, err
		}
		if err := r.applyProductionFactInventory(ctx, tx, row, in, false); err != nil {
			return nil, err
		}
		if err := updateVersionedOperationalFactStatus(ctx, tx, "production_facts", row.ID, in.ExpectedVersion,
			biz.OperationalFactStatusDraft, biz.OperationalFactStatusPosted, "posted_at", time.Now(), "posted_by", in.ActorID); err != nil {
			return nil, err
		}
	}
	row, err = tx.client.ProductionFact.Query().Where(productionfact.ID(row.ID)).WithPoster().WithCanceller().Only(ctx)
	if err != nil {
		return nil, err
	}
	return finish(row)
}

func lockProductionReturnMaterialIssue(ctx context.Context, tx *inventoryDBTx, preview *ent.ProductionFact) (*ent.ProductionFact, *ent.ProductionOrderMaterialRequirement, error) {
	if preview.FactType != biz.ProductionFactMaterialIssue || preview.LotID == nil {
		return nil, nil, biz.ErrProductionMaterialReturnSource
	}
	if err := biz.ValidateContextWarehouseAccess(ctx, []int{preview.WarehouseID}); err != nil {
		return nil, nil, err
	}
	orderID, err := productionOrderSourceIDFromRow(preview)
	if err != nil {
		return nil, nil, biz.ErrProductionMaterialReturnSource
	}
	if err := lockOperationalFactRow(ctx, tx, "production_orders", orderID, biz.ErrProductionOrderNotFound); err != nil {
		return nil, nil, err
	}
	if err := lockProductionOrderMaterialIssueSource(ctx, tx, preview, orderID); err != nil {
		return nil, nil, err
	}
	if err := lockOperationalFactRow(ctx, tx, "production_facts", preview.ID, biz.ErrProductionMaterialReturnSource); err != nil {
		return nil, nil, err
	}
	issue, err := tx.client.ProductionFact.Get(ctx, preview.ID)
	if err != nil {
		return nil, nil, err
	}
	if issue.WarehouseID != preview.WarehouseID || !sameOptionalInt(issue.LotID, preview.LotID) || !sameOptionalInt(issue.SourceID, preview.SourceID) || !sameOptionalInt(issue.SourceLineID, preview.SourceLineID) {
		return nil, nil, biz.ErrProductionMaterialReturnSource
	}
	requirement, err := validateProductionOrderMaterialIssueFactRowSource(ctx, tx.client, issue, false)
	return issue, requirement, err
}

func matchesProductionMaterialReturnIssue(row, issue *ent.ProductionFact) bool {
	return row.FactType == biz.ProductionFactMaterialReturn && row.SourceType != nil && *row.SourceType == biz.ProductionFactSourceType &&
		row.SourceID != nil && *row.SourceID == issue.ID && row.SubjectType == issue.SubjectType && row.SubjectID == issue.SubjectID &&
		row.ProductSkuID == nil && row.WarehouseID == issue.WarehouseID && row.UnitID == issue.UnitID && sameOptionalInt(row.LotID, issue.LotID)
}

func productionMaterialReturnSourceIdentity(fact *biz.ProductionFact, issue *ent.ProductionFact, requirement *ent.ProductionOrderMaterialRequirement) *biz.ProductionFact {
	if fact != nil {
		fact.SourceNo = &issue.FactNo
		fact.ProductionOrderID = &requirement.ProductionOrderID
		fact.ProductionOrderItemID = &requirement.ProductionOrderItemID
	}
	return fact
}

func activeProductionMaterialReturns(client *ent.Client, sourceIssueID int) *ent.ProductionFactQuery {
	return client.ProductionFact.Query().Where(productionfact.FactType(biz.ProductionFactMaterialReturn),
		productionfact.SourceType(biz.ProductionFactSourceType), productionfact.SourceID(sourceIssueID),
		productionfact.StatusIn(biz.OperationalFactStatusDraft, biz.OperationalFactStatusPosted))
}

func validateProductionMaterialReturnAvailability(ctx context.Context, client *ent.Client, issue *ent.ProductionFact, requirement *ent.ProductionOrderMaterialRequirement, quantity decimal.Decimal, excludeID int, includeDrafts bool) error {
	if issue.Status != biz.OperationalFactStatusPosted || issue.PostedAt == nil {
		return biz.ErrProductionMaterialReturnSource
	}
	key := biz.OperationalFactInventoryIdempotencyKey(biz.ProductionFactSourceType, issue.ID, issue.ID, "POST")
	movement, err := client.InventoryTxn.Query().Where(inventorytxn.IdempotencyKey(key)).Only(ctx)
	if ent.IsNotFound(err) {
		return biz.ErrProductionMaterialReturnSource
	}
	if err != nil {
		return err
	}
	if movement.SourceType != biz.ProductionFactSourceType || movement.SourceID == nil || *movement.SourceID != issue.ID ||
		movement.SourceLineID == nil || *movement.SourceLineID != issue.ID || movement.TxnType != biz.InventoryTxnOut || movement.Direction != -1 ||
		movement.SubjectType != issue.SubjectType || movement.SubjectID != issue.SubjectID || movement.ProductSkuID != nil || movement.WarehouseID != issue.WarehouseID ||
		movement.UnitID != issue.UnitID || !sameOptionalInt(movement.LotID, issue.LotID) || !movement.Quantity.Equal(issue.Quantity) {
		return biz.ErrProductionMaterialReturnSource
	}
	reversed, err := client.InventoryTxn.Query().Where(inventorytxn.ReversalOfTxnID(movement.ID)).Exist(ctx)
	if err != nil {
		return err
	}
	if reversed {
		return biz.ErrProductionMaterialReturnSource
	}
	if err := requireProductionMaterialReturnCompletedLine(ctx, client, requirement); err != nil {
		return err
	}
	query := activeProductionMaterialReturns(client, issue.ID).Where(productionfact.IDNEQ(excludeID))
	if !includeDrafts {
		query.Where(productionfact.Status(biz.OperationalFactStatusPosted))
	}
	returns, err := query.All(ctx)
	if err != nil {
		return err
	}
	for _, returned := range returns {
		if !matchesProductionMaterialReturnIssue(returned, issue) || returned.SourceLineID == nil || *returned.SourceLineID != requirement.ID {
			return biz.ErrProductionMaterialReturnSource
		}
		quantity = quantity.Add(returned.Quantity)
	}
	if quantity.GreaterThan(movement.Quantity) {
		return biz.ErrProductionMaterialReturnQuantity
	}
	return nil
}

func requireProductionMaterialReturnCompletedLine(ctx context.Context, client *ent.Client, requirement *ent.ProductionOrderMaterialRequirement) error {
	order, err := client.ProductionOrder.Get(ctx, requirement.ProductionOrderID)
	if err != nil {
		return err
	}
	if order.Status != biz.ProductionOrderStatusReleased && order.Status != biz.ProductionOrderStatusClosed {
		return biz.ErrProductionMaterialReturnNotReady
	}
	item, err := client.ProductionOrderItem.Get(ctx, requirement.ProductionOrderItemID)
	if err != nil {
		return err
	}
	pendingRemake, err := client.ProductionExceptionDecision.Query().Where(
		productionexceptiondecision.ProductionOrderItemID(item.ID), productionexceptiondecision.DecisionType(biz.ProductionExceptionRemake),
		productionexceptiondecision.StatusIn(biz.ProductionExceptionSubmitted, biz.ProductionExceptionApproved),
		productionexceptiondecision.ExecutionStatus(biz.ProductionExceptionExecutionPending),
	).Exist(ctx)
	if err != nil {
		return err
	}
	if pendingRemake {
		return biz.ErrProductionMaterialReturnNotReady
	}
	batches, err := client.ProductionWIPBatch.Query().Where(productionwipbatch.ProductionOrderItemID(item.ID)).WithProductionOrderOperation().All(ctx)
	if err != nil {
		return err
	}
	return checkProductionHandworkOutput(order.ID, item.ID, item.PlannedQuantity, batches)
}

func checkProductionHandworkOutput(orderID, itemID int, planned decimal.Decimal, batches []*ent.ProductionWIPBatch) error {
	byID := make(map[int]*ent.ProductionWIPBatch, len(batches))
	handwork := make(map[int]*ent.ProductionWIPBatch, len(batches))
	for _, batch := range batches {
		operation := batch.Edges.ProductionOrderOperation
		if operation == nil || batch.ProductionOrderID != orderID || operation.ProductionOrderID != orderID || operation.ProductionOrderItemID != itemID {
			return biz.ErrProductionWIPInvalidRoute
		}
		byID[batch.ID] = batch
		if operation.OperationCode == biz.ProductionWIPOperationPackaging {
			continue
		}
		if productionHandworkOutput(operation.OperationCode, batch.Status) && batch.CompletedAt != nil {
			handwork[batch.ID] = batch
			continue
		}
		active, err := biz.ProductionWIPStatusBlocksOrderClose(batch.Status)
		if err != nil {
			return err
		}
		if active {
			return biz.ErrProductionMaterialReturnNotReady
		}
	}
	completed := decimal.Zero
	for _, batch := range handwork {
		if batch.OriginReworkFactID != nil || batch.FlowType == biz.ProductionWIPFlowRework {
			continue
		}
		replacesCountedOutput := false
		for parentID, depth := batch.SourceBatchID, 0; parentID != nil; depth++ {
			parent := byID[*parentID]
			if parent == nil || depth >= len(batches) {
				return biz.ErrProductionWIPInvalidRoute
			}
			if previous := handwork[parent.ID]; previous != nil && previous.FlowType != biz.ProductionWIPFlowRework && previous.OriginReworkFactID == nil {
				replacesCountedOutput = true
				break
			}
			parentID = parent.SourceBatchID
		}
		if !replacesCountedOutput {
			completed = completed.Add(batch.Quantity)
		}
	}
	if !completed.Equal(planned) {
		return biz.ErrProductionMaterialReturnNotReady
	}
	return nil
}
