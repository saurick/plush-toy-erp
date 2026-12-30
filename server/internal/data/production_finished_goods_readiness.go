package data

import (
	"context"

	"github.com/shopspring/decimal"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/inventorytxn"
	"server/internal/data/model/ent/productionfact"
	"server/internal/data/model/ent/productionorderoperation"
	"server/internal/data/model/ent/productionwipbatch"
)

// Historical posted receipts keep their original packaging source. Count that
// evidence against the ancestor handwork capacity without rewriting the fact.
func productionReceiptReservationBatchIDs(ctx context.Context, client *ent.Client, batch *ent.ProductionWIPBatch) ([]int, error) {
	ids := []int{batch.ID}
	operation, err := client.ProductionOrderOperation.Get(ctx, batch.ProductionOrderOperationID)
	if err != nil || operation.OperationCode != biz.ProductionWIPOperationHandwork {
		return ids, err
	}
	rows, err := client.ProductionWIPBatch.Query().Where(productionwipbatch.ProductionOrderItemID(batch.ProductionOrderItemID), productionwipbatch.FinishedGoodsReceiptIDIsNil(), productionwipbatch.HasProductionOrderOperationWith(productionorderoperation.OperationCode(biz.ProductionWIPOperationPackaging))).All(ctx)
	if err != nil {
		return nil, err
	}
	ancestors := map[int]bool{batch.ID: true}
	for changed := true; changed; {
		changed = false
		for _, row := range rows {
			if row.SourceBatchID != nil && ancestors[*row.SourceBatchID] && !ancestors[row.ID] {
				ancestors[row.ID] = true
				ids = append(ids, row.ID)
				changed = true
			}
		}
	}
	return ids, nil
}

func loadVisibleProductionWIP(ctx context.Context, client *ent.Client, orderID int) (*biz.ProductionWIPAggregate, error) {
	aggregate, err := loadProductionWIPAggregate(ctx, client, orderID)
	if err != nil {
		return nil, err
	}
	if err := restrictProductionWIPReceipts(ctx, client, aggregate); err != nil {
		return nil, err
	}
	return aggregate, nil
}

// 生产进度按订单可见，收仓明细按当前仓库授权可见。只处理本次返回值，
// 不把授权结果写入事件快照。旧回执也用原收仓事实核仓，不能靠缺少的仓库字段推断。
func restrictProductionWIPReceipts(ctx context.Context, client *ent.Client, aggregates ...*biz.ProductionWIPAggregate) error {
	scope, scoped := biz.WarehouseDataScopeFromContext(ctx)
	if !scoped || scope.IsAll() {
		return nil
	}
	visible := make(map[int]bool)
	var ids []int
	for _, aggregate := range aggregates {
		for _, receipt := range aggregate.FinishedGoodsReceipts {
			ids = append(ids, receipt.ID)
		}
	}
	if len(scope.WarehouseIDs) > 0 && len(ids) > 0 {
		allowed, err := client.ProductionFact.Query().Where(
			productionfact.IDIn(ids...), productionfact.FactType(biz.ProductionFactFinishedGoodsReceipt),
			productionfact.WarehouseIDIn(scope.WarehouseIDs...),
		).IDs(ctx)
		if err != nil {
			return err
		}
		for _, id := range allowed {
			visible[id] = true
		}
	}
	for _, aggregate := range aggregates {
		if err := filterProductionWIPReceipts(aggregate, visible); err != nil {
			return err
		}
	}
	return nil
}

func filterProductionWIPReceipts(aggregate *biz.ProductionWIPAggregate, visible map[int]bool) error {
	// 受限账号不能用整批数量减去本仓记录推算余额。先按全量快照核算，再隐藏明细。
	batches := make(map[int]*biz.ProductionWIPBatch, len(aggregate.Batches))
	packaging := make(map[int]bool)
	for _, operation := range aggregate.Operations {
		packaging[operation.ID] = operation.OperationCode == biz.ProductionWIPOperationPackaging
	}
	for _, batch := range aggregate.Batches {
		batches[batch.ID] = batch
	}
	reserved := make(map[int]decimal.Decimal)
	receipts := aggregate.FinishedGoodsReceipts[:0]
	for _, receipt := range aggregate.FinishedGoodsReceipts {
		if visible[receipt.ID] {
			receipts = append(receipts, receipt)
		}
		if receipt.Status != biz.OperationalFactStatusDraft && receipt.Status != biz.OperationalFactStatusPosted {
			continue
		}
		// 与 productionReceiptReservationBatchIDs 相同，旧包装收仓占用原手工批容量。
		source := batches[receipt.ProductionWIPBatchID]
		for depth := 0; source != nil && packaging[source.ProductionOrderOperationID] && source.FinishedGoodsReceiptID == nil; depth++ {
			if depth >= len(batches) || source.SourceBatchID == nil {
				return biz.ErrProductionOrderFactSourceInvalid
			}
			source = batches[*source.SourceBatchID]
		}
		if source == nil {
			return biz.ErrProductionOrderFactSourceInvalid
		}
		reserved[source.ID] = reserved[source.ID].Add(receipt.Quantity)
		if !visible[receipt.ID] {
			source.ReceiptScopeLimited = true
		}
	}
	aggregate.FinishedGoodsReceipts = receipts
	for _, batch := range aggregate.Batches {
		if packaging[batch.ProductionOrderOperationID] && (batch.FinishedGoodsReceiptID == nil || !visible[*batch.FinishedGoodsReceiptID]) {
			batch.FinishedGoodsReceiptID = nil
			batch.ReceiptScopeLimited = true
		} else if batch.ReceiptScopeLimited {
			remaining := decimal.Max(decimal.Zero, batch.Quantity.Sub(reserved[batch.ID]))
			batch.ReceiptRemainingQuantity = &remaining
		}
	}
	return nil
}

// 转包装取被选收仓单，后续作业取批次原有绑定。仓库只从已保存的收仓事实取得。
func validatePackagingWarehouse(ctx context.Context, client *ent.Client, in *biz.ProductionWIPCommand) error {
	scope, scoped := biz.WarehouseDataScopeFromContext(ctx)
	if !scoped || scope.IsAll() {
		return nil
	}
	batch, err := client.ProductionWIPBatch.Query().Where(productionwipbatch.ID(in.BatchID), productionwipbatch.ProductionOrderID(in.ProductionOrderID)).Only(ctx)
	if ent.IsNotFound(err) {
		return biz.ErrProductionWIPInvalidTransition
	}
	if err != nil {
		return err
	}
	receiptID := in.FinishedGoodsReceiptID
	if batch.FinishedGoodsReceiptID != nil {
		receiptID = *batch.FinishedGoodsReceiptID
	} else if receiptID == 0 {
		// 历史包装批无收仓关联时无法证明归仓，不向受限账号开放办理。
		packaging, err := client.ProductionOrderOperation.Query().Where(productionorderoperation.ID(batch.ProductionOrderOperationID), productionorderoperation.OperationCode(biz.ProductionWIPOperationPackaging)).Exist(ctx)
		if err != nil || !packaging {
			return err
		}
		return biz.ErrDataScopeForbidden
	}
	receipt, err := client.ProductionFact.Query().Where(productionfact.ID(receiptID), productionfact.FactType(biz.ProductionFactFinishedGoodsReceipt)).Select(productionfact.FieldWarehouseID).Only(ctx)
	if ent.IsNotFound(err) {
		return biz.ErrProductionOrderFactSourceInvalid
	}
	if err != nil {
		return err
	}
	return biz.ValidateContextWarehouseAccess(ctx, []int{receipt.WarehouseID})
}

// The production order lock serializes receipt allocation with WIP changes.
// Packing must name the posted receipt: a batch alone cannot identify its lot
// and warehouse when the same handwork batch is received in multiple portions.
func validateProductionPackagingReceipt(ctx context.Context, client *ent.Client, source *ent.ProductionWIPBatch, target *ent.ProductionOrderOperation, receiptID int, quantity decimal.Decimal) error {
	if target.OperationCode != biz.ProductionWIPOperationPackaging {
		if receiptID != 0 {
			return biz.ErrProductionOrderFactSourceInvalid
		}
		return nil
	}
	if receiptID <= 0 {
		return biz.ErrProductionOrderFactSourceInvalid
	}
	receipt, err := client.ProductionFact.Get(ctx, receiptID)
	if err != nil {
		if ent.IsNotFound(err) {
			return biz.ErrProductionOrderFactSourceInvalid
		}
		return err
	}
	if receipt.Status != biz.OperationalFactStatusPosted || receipt.FactType != biz.ProductionFactFinishedGoodsReceipt || receipt.ProductionWipBatchID == nil || *receipt.ProductionWipBatchID != source.ID {
		return biz.ErrProductionOrderFactSourceInvalid
	}
	allocated, err := productionReceiptPackagingBatches(ctx, client, receiptID)
	if err != nil {
		return err
	}
	reworked, err := productionReceiptReworkedQuantity(ctx, client, receiptID)
	if err != nil {
		return err
	}
	if sumProductionWIPBatchQuantity(allocated).Add(reworked).Add(quantity).GreaterThan(receipt.Quantity) {
		return biz.ErrProductionWIPQuantityExceeded
	}
	return nil
}

func productionReceiptPackagingBatches(ctx context.Context, client *ent.Client, receiptIDs ...int) ([]*ent.ProductionWIPBatch, error) {
	return client.ProductionWIPBatch.Query().Where(
		productionwipbatch.FinishedGoodsReceiptIDIn(receiptIDs...),
		productionwipbatch.StatusNotIn(biz.ProductionWIPStatusCancelled, biz.ProductionWIPStatusSplit),
		productionwipbatch.HasProductionOrderOperationWith(productionorderoperation.OperationCode(biz.ProductionWIPOperationPackaging)),
	).All(ctx)
}

// 拆分子批沿用收仓单。只重算发生拆分的收仓单，保留历史无收仓单批次的原占用。
func packagingTransferQuantity(ctx context.Context, client *ent.Client, children []*ent.ProductionWIPBatch, allocated decimal.Decimal) (decimal.Decimal, error) {
	split := make(map[int]bool)
	ids := []int{}
	for _, child := range children {
		if child.Status == biz.ProductionWIPStatusSplit && child.FinishedGoodsReceiptID != nil {
			id := *child.FinishedGoodsReceiptID
			if !split[id] {
				split[id] = true
				ids = append(ids, id)
			}
		}
	}
	if len(ids) == 0 {
		return allocated, nil
	}
	active, err := productionReceiptPackagingBatches(ctx, client, ids...)
	if err != nil {
		return decimal.Zero, err
	}
	total := sumProductionWIPBatchQuantity(active)
	for _, child := range children {
		if child.Status != biz.ProductionWIPStatusCancelled && (child.FinishedGoodsReceiptID == nil || !split[*child.FinishedGoodsReceiptID]) {
			total = total.Add(child.Quantity)
		}
	}
	return total, nil
}

func productionReceiptReworkedQuantity(ctx context.Context, client *ent.Client, receiptID int) (decimal.Decimal, error) {
	quantities, err := productionReceiptReworkedQuantities(ctx, client, []int{receiptID})
	return quantities[receiptID], err
}

// Lists and single-receipt checks share the posted rework and signed
// disposition ledger rules. Read each relation once for the requested receipts.
func productionReceiptReworkedQuantities(ctx context.Context, client *ent.Client, receiptIDs []int) (map[int]decimal.Decimal, error) {
	quantities := map[int]decimal.Decimal{}
	if len(receiptIDs) == 0 {
		return quantities, nil
	}
	rows, err := client.ProductionFact.Query().Where(productionfact.FactType(biz.ProductionFactRework), productionfact.SourceType(biz.ProductionFactSourceType), productionfact.SourceIDIn(receiptIDs...), productionfact.Status(biz.OperationalFactStatusPosted)).
		Select(productionfact.FieldSourceID, productionfact.FieldQuantity).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		quantities[*row.SourceID] = quantities[*row.SourceID].Add(row.Quantity)
	}
	txns, err := client.InventoryTxn.Query().Where(inventorytxn.SourceType(biz.ProductionExceptionSourceType), inventorytxn.SourceLineIDIn(receiptIDs...)).
		Select(inventorytxn.FieldSourceLineID, inventorytxn.FieldQuantity, inventorytxn.FieldDirection).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, row := range txns {
		quantities[*row.SourceLineID] = quantities[*row.SourceLineID].Sub(row.Quantity.Mul(decimal.NewFromInt(int64(row.Direction))))
	}
	return quantities, nil
}

type finishedGoodsReadiness struct {
	PendingInspection decimal.Decimal
	PendingPackaging  decimal.Decimal
}

func (r finishedGoodsReadiness) blocked() decimal.Decimal {
	return r.PendingInspection.Add(r.PendingPackaging)
}

// Readiness is a projection of posted receipts and actual packing results.
// Completing a workflow task never adds stock or releases goods for shipment.
func productionFinishedGoodsReadiness(ctx context.Context, client *ent.Client, key biz.InventoryBalanceKey) (finishedGoodsReadiness, error) {
	if key.SubjectType != biz.InventorySubjectProduct {
		return finishedGoodsReadiness{}, nil
	}
	rows, err := client.QueryContext(ctx, `WITH receipts AS (
 SELECT f.* FROM production_facts f WHERE f.fact_type='FINISHED_GOODS_RECEIPT' AND f.status='POSTED'
 AND f.production_wip_batch_id IS NOT NULL AND f.subject_id=$1 AND f.warehouse_id=$2 AND f.unit_id=$3
 AND f.product_sku_id IS NOT DISTINCT FROM CAST($4 AS INTEGER) AND f.lot_id IS NOT DISTINCT FROM CAST($5 AS INTEGER)
 )`+productionReceiptReadinessCTEs+`
 SELECT COALESCE(SUM(inspection_quantity),0),COALESCE(SUM(packaging_quantity),0),COALESCE(MAX(invalid_source),0)
 FROM receipt_readiness`, key.SubjectID, key.WarehouseID, key.UnitID, key.ProductSkuID, key.LotID)
	if err != nil {
		return finishedGoodsReadiness{}, err
	}
	defer func() { _ = rows.Close() }()
	if !rows.Next() {
		if err := rows.Err(); err != nil {
			return finishedGoodsReadiness{}, err
		}
		return finishedGoodsReadiness{}, biz.ErrProductionOrderFactSourceInvalid
	}
	var result finishedGoodsReadiness
	var invalid int
	if err := rows.Scan(&result.PendingInspection, &result.PendingPackaging, &invalid); err != nil {
		return finishedGoodsReadiness{}, err
	}
	if invalid != 0 {
		return finishedGoodsReadiness{}, biz.ErrProductionOrderFactSourceInvalid
	}
	return result, nil
}
