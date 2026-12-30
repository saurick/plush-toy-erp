package data

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/inventorylot"
	"server/internal/data/model/ent/material"
	"server/internal/data/model/ent/outsourcingfact"
	"server/internal/data/model/ent/outsourcingorder"
	"server/internal/data/model/ent/outsourcingorderitem"
	"server/internal/data/model/ent/outsourcingreturndisposition"
	"server/internal/data/model/ent/product"
	"server/internal/data/model/ent/productionwipoutsourcingallocation"
	"server/internal/data/model/ent/productsku"
	"server/internal/data/model/ent/qualityinspection"
	"server/internal/data/model/ent/supplier"
	"server/internal/data/model/ent/unit"
	"server/internal/data/model/ent/warehouse"

	"github.com/shopspring/decimal"
)

func findOutsourcingFactReplay(ctx context.Context, client *ent.Client, in *biz.OperationalFactMutation) (*biz.OutsourcingFact, bool, error) {
	row, err := client.OutsourcingFact.Query().Where(outsourcingfact.IdempotencyKey(in.IdempotencyKey)).Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, false, nil
		}
		return nil, false, err
	}
	if err := validateOutsourcingFactAccess(ctx, row); err != nil {
		return nil, false, err
	}
	if !operationalFactMutationMatchesOutsourcing(row, in) {
		return nil, true, biz.ErrIdempotencyConflict
	}
	return entOutsourcingFactToBiz(row), true, nil
}

func operationalFactMutationMatchesOutsourcing(row *ent.OutsourcingFact, in *biz.OperationalFactMutation) bool {
	if row == nil || in == nil {
		return false
	}
	return row.FactNo == in.FactNo &&
		row.FactType == in.FactType &&
		row.SubjectType == in.SubjectType &&
		row.SubjectID == in.SubjectID &&
		sameOptionalInt(row.ProductSkuID, in.ProductSkuID) &&
		row.WarehouseID == in.WarehouseID &&
		row.UnitID == in.UnitID &&
		sameOptionalInt(row.LotID, in.LotID) &&
		row.Quantity.Cmp(in.Quantity) == 0 &&
		sameOptionalInt(row.SupplierID, in.SupplierID) &&
		sameOptionalString(row.SupplierName, in.SupplierName) &&
		sameOptionalString(row.SourceType, in.SourceType) &&
		sameOptionalInt(row.SourceID, in.SourceID) &&
		sameOptionalInt(row.SourceLineID, in.SourceLineID) &&
		sameIdempotencyIntentTime(row.OccurredAtSpecified, row.OccurredAt, in.OccurredAtSpecified, in.OccurredAt) &&
		sameOptionalString(row.Note, in.Note)
}

func findOutsourcingFactFromOrderIntent(ctx context.Context, client *ent.Client, factType string, in *biz.OutsourcingFactFromOrderCreate) (*ent.OutsourcingFact, bool, error) {
	if client == nil || in == nil {
		return nil, false, biz.ErrBadParam
	}
	row, err := client.OutsourcingFact.Query().Where(outsourcingfact.IdempotencyKey(in.IdempotencyKey)).Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, false, nil
		}
		return nil, false, err
	}
	if in.NewLotNo != nil {
		if err := validateOutsourcingFactAccess(ctx, row); err != nil {
			return nil, false, err
		}
		if row.LotID == nil {
			return nil, true, biz.ErrIdempotencyConflict
		}
		lot, lotErr := client.InventoryLot.Get(ctx, *row.LotID)
		if lotErr != nil {
			return nil, true, lotErr
		}
		if lot.LotNo != *in.NewLotNo {
			return nil, true, biz.ErrIdempotencyConflict
		}
	}
	if row.FactNo != in.FactNo ||
		row.FactType != factType ||
		row.SourceType == nil || *row.SourceType != biz.OutsourcingOrderSourceType ||
		row.SourceID == nil || *row.SourceID != in.OutsourcingOrderID ||
		row.SourceLineID == nil || *row.SourceLineID != in.OutsourcingOrderItemID ||
		row.WarehouseID != in.WarehouseID ||
		(in.NewLotNo == nil && !sameOptionalInt(row.LotID, in.LotID)) ||
		row.Quantity.Cmp(in.Quantity) != 0 ||
		!sameIdempotencyIntentTime(row.OccurredAtSpecified, row.OccurredAt, in.OccurredAtSpecified, in.OccurredAt) ||
		!sameOptionalString(row.Note, in.Note) {
		return nil, true, biz.ErrIdempotencyConflict
	}
	return row, true, nil
}

func (r *operationalFactRepo) CreateOutsourcingMaterialIssueFromOrder(ctx context.Context, in *biz.OutsourcingFactFromOrderCreate) (*biz.OutsourcingFact, error) {
	return r.createOutsourcingFactFromOrder(ctx, biz.OutsourcingFactMaterialIssue, in)
}

func (r *operationalFactRepo) CreateOutsourcingReturnReceiptFromOrder(ctx context.Context, in *biz.OutsourcingFactFromOrderCreate) (*biz.OutsourcingFact, error) {
	return r.createOutsourcingFactFromOrder(ctx, biz.OutsourcingFactReturnReceipt, in)
}

func (r *operationalFactRepo) createOutsourcingFactFromOrder(ctx context.Context, factType string, in *biz.OutsourcingFactFromOrderCreate) (*biz.OutsourcingFact, error) {
	if in == nil {
		return nil, biz.ErrBadParam
	}
	preview, found, err := findOutsourcingFactFromOrderIntent(ctx, r.data.postgres, factType, in)
	if err != nil {
		return nil, err
	}
	tx, err := r.inv.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	materialAllocation, err := lockOutsourcingProductionMaterial(ctx, tx, in.OutsourcingOrderItemID)
	if err != nil {
		return nil, err
	}
	if err := lockOperationalFactRow(ctx, tx, "outsourcing_orders", in.OutsourcingOrderID, biz.ErrOutsourcingOrderNotFound); err != nil {
		return nil, err
	}
	if err := lockOperationalFactRow(ctx, tx, "outsourcing_order_items", in.OutsourcingOrderItemID, biz.ErrOutsourcingOrderItemNotFound); err != nil {
		return nil, err
	}
	if err := verifyOutsourcingProductionMaterialLock(ctx, tx.client, in.OutsourcingOrderItemID, materialAllocation); err != nil {
		return nil, err
	}
	resolved, item, err := resolveOutsourcingOrderFactMutation(ctx, tx.client, factType, in, !found)
	if err != nil {
		return nil, err
	}
	if found {
		if in.NewLotNo != nil {
			resolved.LotID = preview.LotID
		}
		if err := lockOperationalFactRow(ctx, tx, "outsourcing_facts", preview.ID, biz.ErrOutsourcingFactNotFound); err != nil {
			return nil, err
		}
		current, err := tx.client.OutsourcingFact.Get(ctx, preview.ID)
		if err != nil {
			return nil, err
		}
		if !operationalFactMutationMatchesOutsourcing(current, resolved) {
			return nil, biz.ErrIdempotencyConflict
		}
		return commitOutsourcingFact(ctx, tx, current)
	}
	if raced, racedFound, replayErr := findOutsourcingFactFromOrderIntent(ctx, tx.client, factType, in); replayErr != nil || racedFound {
		if replayErr != nil {
			return nil, replayErr
		}
		if in.NewLotNo != nil {
			resolved.LotID = raced.LotID
		}
		if err := lockOperationalFactRow(ctx, tx, "outsourcing_facts", raced.ID, biz.ErrOutsourcingFactNotFound); err != nil {
			return nil, err
		}
		current, err := tx.client.OutsourcingFact.Get(ctx, raced.ID)
		if err != nil {
			return nil, err
		}
		if !operationalFactMutationMatchesOutsourcing(current, resolved) {
			return nil, biz.ErrIdempotencyConflict
		}
		return commitOutsourcingFact(ctx, tx, current)
	}
	if err := validateOutsourcingOrderFactQuantity(ctx, tx.client, item, factType, resolved.Quantity); err != nil {
		return nil, err
	}
	if err := resolveOrCreateSourceInboundLot(ctx, tx, resolved); err != nil {
		return nil, err
	}
	if err := validateOperationalFactSKUAndLot(ctx, tx.client, resolved.SubjectType, resolved.SubjectID, resolved.ProductSkuID, resolved.LotID); err != nil {
		return nil, err
	}
	row, err := createOutsourcingFactDraftWithClient(ctx, tx.client, resolved)
	if err != nil {
		if ent.IsConstraintError(err) {
			rollbackInventoryDBTx(ctx, tx, r.log)
			tx = nil
			if replay, replayFound, replayErr := findOutsourcingFactFromOrderIntent(ctx, r.data.postgres, factType, in); replayErr != nil || replayFound {
				if replayErr != nil {
					return nil, replayErr
				}
				if !operationalFactMutationMatchesOutsourcing(replay, resolved) {
					return nil, biz.ErrIdempotencyConflict
				}
				return outsourcingFactWithProjections(ctx, r.data.postgres, replay)
			}
		}
		return nil, err
	}
	return commitOutsourcingFact(ctx, tx, row)
}

func resolveOutsourcingOrderFactMutation(ctx context.Context, client *ent.Client, factType string, in *biz.OutsourcingFactFromOrderCreate, requireActive bool) (*biz.OperationalFactMutation, *ent.OutsourcingOrderItem, error) {
	if in != nil {
		if err := biz.ValidateContextWarehouseAccess(ctx, []int{in.WarehouseID}); err != nil {
			return nil, nil, err
		}
	}

	if client == nil || in == nil {
		return nil, nil, biz.ErrBadParam
	}
	order, err := client.OutsourcingOrder.Query().Where(outsourcingorder.ID(in.OutsourcingOrderID)).Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, nil, biz.ErrOutsourcingOrderNotFound
		}
		return nil, nil, err
	}
	item, err := client.OutsourcingOrderItem.Query().Where(outsourcingorderitem.ID(in.OutsourcingOrderItemID)).Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, nil, biz.ErrOutsourcingOrderItemNotFound
		}
		return nil, nil, err
	}
	if item.OutsourcingOrderID != order.ID {
		return nil, nil, biz.ErrOutsourcingOrderFactSourceInvalid
	}
	if requireActive && (order.LifecycleStatus != biz.OutsourcingOrderStatusConfirmed || item.LineStatus != biz.OutsourcingOrderItemStatusOpen) {
		return nil, nil, biz.ErrOutsourcingOrderFactInvalidState
	}

	var subjectID int
	switch factType {
	case biz.OutsourcingFactMaterialIssue:
		if item.SubjectType != biz.OutsourcingOrderSubjectMaterial || item.MaterialID == nil || item.ProductID != nil {
			return nil, nil, biz.ErrOutsourcingOrderFactSourceInvalid
		}
		subjectID = *item.MaterialID
	case biz.OutsourcingFactReturnReceipt:
		if requireActive {
			linked, err := client.ProductionWIPOutsourcingAllocation.Query().Where(productionwipoutsourcingallocation.OutsourcingOrderItemID(item.ID)).Exist(ctx)
			if err != nil {
				return nil, nil, err
			}
			if linked || order.SourceWipBatchID != nil {
				return nil, nil, biz.ErrOutsourcingStageReturnRequired
			}
		}
		if item.SubjectType != biz.OutsourcingOrderSubjectProduct || item.ProductID == nil || item.MaterialID != nil {
			return nil, nil, biz.ErrOutsourcingOrderFactSourceInvalid
		}
		subjectID = *item.ProductID
	default:
		return nil, nil, biz.ErrBadParam
	}
	if subjectID <= 0 || order.SupplierID <= 0 || item.UnitID <= 0 {
		return nil, nil, biz.ErrOutsourcingOrderFactSourceInvalid
	}
	if requireActive {
		if err := validateOutsourcingOrderFactActiveReferences(ctx, client, factType, subjectID, item.ProductSkuID, order.SupplierID, item.UnitID, in.WarehouseID); err != nil {
			return nil, nil, err
		}
	}
	sourceType := biz.OutsourcingOrderSourceType
	sourceID := order.ID
	sourceLineID := item.ID
	supplierID := order.SupplierID
	var supplierName *string
	if name := strings.TrimSpace(supplierNameFromSnapshot(order.SupplierSnapshot)); name != "" {
		supplierName = &name
	}
	subjectType := item.SubjectType
	return &biz.OperationalFactMutation{
		FactNo:              in.FactNo,
		FactType:            factType,
		SubjectType:         subjectType,
		SubjectID:           subjectID,
		ProductSkuID:        item.ProductSkuID,
		WarehouseID:         in.WarehouseID,
		UnitID:              item.UnitID,
		LotID:               in.LotID,
		NewLotNo:            in.NewLotNo,
		Quantity:            in.Quantity,
		SupplierID:          &supplierID,
		SupplierName:        supplierName,
		SourceType:          &sourceType,
		SourceID:            &sourceID,
		SourceLineID:        &sourceLineID,
		IdempotencyKey:      in.IdempotencyKey,
		OccurredAt:          in.OccurredAt,
		OccurredAtSpecified: in.OccurredAtSpecified,
		Note:                in.Note,
	}, item, nil
}

func validateOutsourcingOrderFactActiveReferences(ctx context.Context, client *ent.Client, factType string, subjectID int, productSkuID *int, supplierID, unitID, warehouseID int) error {
	active, err := client.Supplier.Query().Where(supplier.ID(supplierID), supplier.IsActive(true)).Exist(ctx)
	if err != nil {
		return err
	}
	if !active {
		return biz.ErrSupplierInactive
	}
	active, err = client.Unit.Query().Where(unit.ID(unitID), unit.IsActive(true)).Exist(ctx)
	if err != nil {
		return err
	}
	if !active {
		return biz.ErrUnitInactive
	}
	active, err = client.Warehouse.Query().Where(warehouse.ID(warehouseID), warehouse.IsActive(true)).Exist(ctx)
	if err != nil {
		return err
	}
	if !active {
		return biz.ErrWarehouseInactive
	}
	switch factType {
	case biz.OutsourcingFactMaterialIssue:
		if productSkuID != nil {
			return biz.ErrOutsourcingOrderFactSourceInvalid
		}
		active, err = client.Material.Query().Where(material.ID(subjectID), material.IsActive(true)).Exist(ctx)
		if err != nil {
			return err
		}
		if !active {
			return biz.ErrMaterialInactive
		}
	case biz.OutsourcingFactReturnReceipt:
		active, err = client.Product.Query().Where(product.ID(subjectID), product.IsActive(true)).Exist(ctx)
		if err != nil {
			return err
		}
		if !active {
			return biz.ErrProductInactive
		}
		if productSkuID != nil {
			skuRow, skuErr := client.ProductSKU.Query().Where(productsku.ID(*productSkuID)).Only(ctx)
			if skuErr != nil {
				if ent.IsNotFound(skuErr) {
					return biz.ErrProductSKUNotFound
				}
				return skuErr
			}
			if !skuRow.IsActive {
				return biz.ErrProductSKUInactive
			}
			if skuRow.ProductID != subjectID || skuRow.DefaultUnitID == nil || *skuRow.DefaultUnitID != unitID {
				return biz.ErrOutsourcingOrderFactSourceInvalid
			}
		}
	default:
		return biz.ErrBadParam
	}
	return nil
}

func validateOutsourcingOrderFactQuantity(ctx context.Context, client *ent.Client, item *ent.OutsourcingOrderItem, factType string, additional decimal.Decimal) error {
	if client == nil || item == nil || !additional.GreaterThan(decimal.Zero) {
		return biz.ErrOutsourcingOrderFactSourceInvalid
	}
	rows, err := client.OutsourcingFact.Query().Where(
		outsourcingfact.SourceType(biz.OutsourcingOrderSourceType),
		outsourcingfact.SourceID(item.OutsourcingOrderID),
		outsourcingfact.SourceLineID(item.ID),
		outsourcingfact.FactType(factType),
		outsourcingfact.Status(biz.OperationalFactStatusPosted),
	).All(ctx)
	if err != nil {
		return err
	}
	quantities, err := outsourcingFactEffectiveQuantities(ctx, client, rows)
	if err != nil {
		return err
	}
	effective := decimal.Zero
	for _, quantity := range quantities {
		effective = effective.Add(quantity)
	}
	if effective.Add(additional).GreaterThan(item.OutsourcingQuantity) {
		return biz.ErrOutsourcingOrderFactQuantityExceeded
	}
	if factType == biz.OutsourcingFactMaterialIssue {
		return validateOutsourcingProductionMaterialQuantity(ctx, client, item.ID, additional)
	}
	return nil
}

func createOutsourcingFactDraftWithClient(ctx context.Context, client *ent.Client, in *biz.OperationalFactMutation) (*ent.OutsourcingFact, error) {
	if in != nil {
		if err := biz.ValidateContextWarehouseAccess(ctx, []int{in.WarehouseID}); err != nil {
			return nil, err
		}
	}

	return client.OutsourcingFact.Create().
		SetFactNo(in.FactNo).
		SetFactType(in.FactType).
		SetStatus(biz.OperationalFactStatusDraft).
		SetSubjectType(in.SubjectType).
		SetSubjectID(in.SubjectID).
		SetNillableProductSkuID(in.ProductSkuID).
		SetWarehouseID(in.WarehouseID).
		SetUnitID(in.UnitID).
		SetNillableLotID(in.LotID).
		SetQuantity(in.Quantity).
		SetNillableSupplierID(in.SupplierID).
		SetNillableSupplierName(in.SupplierName).
		SetNillableSourceType(in.SourceType).
		SetNillableSourceID(in.SourceID).
		SetNillableSourceLineID(in.SourceLineID).
		SetIdempotencyKey(in.IdempotencyKey).
		SetOccurredAt(in.OccurredAt).
		SetOccurredAtSpecified(in.OccurredAtSpecified).
		SetNillableNote(in.Note).
		Save(ctx)
}

func (r *operationalFactRepo) CreateOutsourcingFactDraft(ctx context.Context, in *biz.OperationalFactMutation) (*biz.OutsourcingFact, error) {
	if err := validateOperationalFactSKUAndLot(ctx, r.data.postgres, in.SubjectType, in.SubjectID, in.ProductSkuID, in.LotID); err != nil {
		return nil, err
	}
	if replay, found, err := findOutsourcingFactReplay(ctx, r.data.postgres, in); err != nil {
		return nil, err
	} else if found {
		if err := hydrateOutsourcingFactProjections(ctx, r.data.postgres, []*biz.OutsourcingFact{replay}); err != nil {
			return nil, err
		}
		return replay, nil
	}
	row, err := createOutsourcingFactDraftWithClient(ctx, r.data.postgres, in)
	if err != nil {
		if ent.IsConstraintError(err) {
			if replay, found, replayErr := findOutsourcingFactReplay(ctx, r.data.postgres, in); replayErr != nil {
				return nil, replayErr
			} else if found {
				if hydrateErr := hydrateOutsourcingFactProjections(ctx, r.data.postgres, []*biz.OutsourcingFact{replay}); hydrateErr != nil {
					return nil, hydrateErr
				}
				return replay, nil
			}
		}
		return nil, err
	}
	return outsourcingFactWithProjections(ctx, r.data.postgres, row)
}

func (r *operationalFactRepo) SaveOutsourcingFactDraft(ctx context.Context, in *biz.OutsourcingFactDraftSave) (*biz.OutsourcingFact, error) {
	if in == nil || in.ID <= 0 || in.ExpectedVersion <= 0 {
		return nil, biz.ErrBadParam
	}
	preview, err := r.data.postgres.OutsourcingFact.Get(ctx, in.ID)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrOutsourcingFactNotFound
		}
		return nil, err
	}
	if err := validateOutsourcingFactAccess(ctx, preview); err != nil {
		return nil, err
	}
	orderID, itemID, err := outsourcingOrderSourceIDsFromFact(preview)
	if err != nil {
		return nil, err
	}
	if preview.FactType != in.FactType {
		return nil, biz.ErrOutsourcingOrderFactSourceInvalid
	}
	tx, err := r.inv.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	materialAllocation, err := lockOutsourcingProductionMaterial(ctx, tx, itemID)
	if err != nil {
		return nil, err
	}
	if err := lockOperationalFactRow(ctx, tx, "outsourcing_orders", orderID, biz.ErrOutsourcingOrderNotFound); err != nil {
		return nil, err
	}
	if err := lockOperationalFactRow(ctx, tx, "outsourcing_order_items", itemID, biz.ErrOutsourcingOrderItemNotFound); err != nil {
		return nil, err
	}
	if err := verifyOutsourcingProductionMaterialLock(ctx, tx.client, itemID, materialAllocation); err != nil {
		return nil, err
	}
	if err := lockOperationalFactRow(ctx, tx, "outsourcing_facts", in.ID, biz.ErrOutsourcingFactNotFound); err != nil {
		return nil, err
	}
	current, err := tx.client.OutsourcingFact.Get(ctx, in.ID)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrOutsourcingFactNotFound
		}
		return nil, err
	}
	if current.Version != in.ExpectedVersion {
		return nil, biz.ErrOperationalFactVersionConflict
	}
	if current.Status != biz.OperationalFactStatusDraft || current.FactType != in.FactType {
		return nil, biz.ErrBadParam
	}
	resolved, item, err := resolveOutsourcingOrderFactMutation(ctx, tx.client, in.FactType, &biz.OutsourcingFactFromOrderCreate{
		FactNo: current.FactNo, OutsourcingOrderID: orderID, OutsourcingOrderItemID: itemID,
		WarehouseID: in.WarehouseID, LotID: in.LotID, NewLotNo: in.NewLotNo,
		Quantity: in.Quantity, IdempotencyKey: current.IdempotencyKey,
		OccurredAt: in.OccurredAt, OccurredAtSpecified: true, Note: in.Note,
	}, true)
	if err != nil {
		return nil, err
	}
	if !outsourcingFactImmutableSourceMatches(current, resolved) {
		return nil, biz.ErrOutsourcingOrderFactSourceInvalid
	}
	if err := validateOutsourcingOrderFactQuantity(ctx, tx.client, item, in.FactType, in.Quantity); err != nil {
		return nil, err
	}
	if err := resolveOrCreateSourceInboundLot(ctx, tx, resolved); err != nil {
		return nil, err
	}
	if err := validateOperationalFactSKUAndLot(ctx, tx.client, resolved.SubjectType, resolved.SubjectID, resolved.ProductSkuID, resolved.LotID); err != nil {
		return nil, err
	}
	in.LotID = resolved.LotID
	in.NewLotNo = nil
	if err := updateOutsourcingFactDraft(ctx, tx, current, in); err != nil {
		return nil, err
	}
	updated, err := tx.client.OutsourcingFact.Query().Where(outsourcingfact.ID(in.ID)).WithPoster().WithCanceller().Only(ctx)
	if err != nil {
		return nil, err
	}
	return commitOutsourcingFact(ctx, tx, updated)
}

func outsourcingFactImmutableSourceMatches(row *ent.OutsourcingFact, resolved *biz.OperationalFactMutation) bool {
	if row == nil || resolved == nil {
		return false
	}
	return row.FactNo == resolved.FactNo && row.FactType == resolved.FactType &&
		row.SubjectType == resolved.SubjectType && row.SubjectID == resolved.SubjectID &&
		sameOptionalInt(row.ProductSkuID, resolved.ProductSkuID) && row.UnitID == resolved.UnitID &&
		sameOptionalInt(row.SupplierID, resolved.SupplierID) && sameOptionalString(row.SupplierName, resolved.SupplierName) &&
		sameOptionalString(row.SourceType, resolved.SourceType) && sameOptionalInt(row.SourceID, resolved.SourceID) &&
		sameOptionalInt(row.SourceLineID, resolved.SourceLineID) && row.IdempotencyKey == resolved.IdempotencyKey
}

func updateOutsourcingFactDraft(ctx context.Context, tx *inventoryDBTx, row *ent.OutsourcingFact, in *biz.OutsourcingFactDraftSave) error {
	if tx == nil || tx.sqlTx == nil || row == nil || in == nil {
		return biz.ErrBadParam
	}
	if err := biz.ValidateContextWarehouseAccess(ctx, []int{row.WarehouseID, in.WarehouseID}); err != nil {
		return err
	}
	if err := validateUnitQuantities(ctx, tx.client, row.UnitID, in.Quantity); err != nil {
		return err
	}
	p := inventorySQLPlaceholders(tx.dialect, 9)
	query := fmt.Sprintf(`UPDATE outsourcing_facts SET warehouse_id = %s, lot_id = %s, quantity = %s, occurred_at = %s, occurred_at_specified = %s, note = %s, version = version + 1, updated_at = %s WHERE id = %s AND status = 'DRAFT' AND version = %s`, p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8])
	result, err := tx.sqlTx.ExecContext(
		ctx,
		query,
		in.WarehouseID,
		optionalSQLValue(in.LotID),
		in.Quantity,
		in.OccurredAt,
		true,
		optionalSQLValue(in.Note),
		time.Now(),
		row.ID,
		in.ExpectedVersion,
	)
	if err != nil {
		return err
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if affected != 1 {
		return biz.ErrOperationalFactVersionConflict
	}
	return nil
}

func (r *operationalFactRepo) PostOutsourcingFact(ctx context.Context, in *biz.OperationalFactStatusMutation) (*biz.OutsourcingFact, error) {
	if in == nil || in.ID <= 0 || in.ExpectedVersion <= 0 || in.ActorID <= 0 || in.Reason != "" {
		return nil, biz.ErrBadParam
	}
	return r.postOutsourcingFact(ctx, in, false)
}

func (r *operationalFactRepo) CancelPostedOutsourcingFact(ctx context.Context, in *biz.OperationalFactStatusMutation) (*biz.OutsourcingFact, error) {
	if in == nil || in.ID <= 0 || in.ExpectedVersion <= 0 || in.ActorID <= 0 ||
		in.Reason == "" || len([]rune(in.Reason)) > 255 {
		return nil, biz.ErrBadParam
	}
	return r.postOutsourcingFact(ctx, in, true)
}

func (r *operationalFactRepo) ListOutsourcingFacts(ctx context.Context, filter biz.OperationalFactFilter) ([]*biz.OutsourcingFact, int, error) {
	q := r.data.postgres.OutsourcingFact.Query().Where(outsourcingWarehousePredicate(ctx)...)
	if filter.ID > 0 {
		q.Where(outsourcingfact.ID(filter.ID))
	}
	if filter.Status != "" {
		q = q.Where(outsourcingfact.Status(filter.Status))
	}
	if filter.FactType != "" {
		q = q.Where(outsourcingfact.FactType(filter.FactType))
	}
	if filter.SubjectType != "" {
		q = q.Where(outsourcingfact.SubjectType(filter.SubjectType))
	}
	if filter.SubjectID > 0 {
		q = q.Where(outsourcingfact.SubjectID(filter.SubjectID))
	}
	if filter.ProductSkuID > 0 {
		q = q.Where(outsourcingfact.ProductSkuID(filter.ProductSkuID))
	}
	if filter.WarehouseID > 0 {
		q = q.Where(outsourcingfact.WarehouseID(filter.WarehouseID))
	}
	if filter.LotID > 0 {
		q = q.Where(outsourcingfact.LotID(filter.LotID))
	}
	if filter.SourceType != "" {
		q = q.Where(outsourcingfact.SourceType(filter.SourceType))
	}
	if filter.SourceID > 0 {
		q = q.Where(outsourcingfact.SourceID(filter.SourceID))
	}
	if filter.CounterpartyID > 0 {
		q = q.Where(outsourcingfact.SupplierID(filter.CounterpartyID))
	}
	if filter.Keyword != "" {
		q = q.Where(outsourcingfact.Or(
			businessDocumentKeyword("outsourcing_fact", filter.Keyword),
			outsourcingfact.FactNoContainsFold(filter.Keyword),
			outsourcingfact.FactTypeContainsFold(filter.Keyword),
			outsourcingfact.SubjectTypeContainsFold(filter.Keyword),
			outsourcingfact.SupplierNameContainsFold(filter.Keyword),
			outsourcingfact.SourceTypeContainsFold(filter.Keyword),
			outsourcingfact.IdempotencyKeyContainsFold(filter.Keyword),
			outsourcingfact.NoteContainsFold(filter.Keyword),
			outsourcingfact.IDEQ(parsePositiveIntOrZero(filter.Keyword)),
			outsourcingfact.SubjectIDEQ(parsePositiveIntOrZero(filter.Keyword)),
			outsourcingfact.ProductSkuIDEQ(parsePositiveIntOrZero(filter.Keyword)),
			outsourcingfact.WarehouseIDEQ(parsePositiveIntOrZero(filter.Keyword)),
			outsourcingfact.LotIDEQ(parsePositiveIntOrZero(filter.Keyword)),
			outsourcingfact.SupplierIDEQ(parsePositiveIntOrZero(filter.Keyword)),
			outsourcingfact.SourceIDEQ(parsePositiveIntOrZero(filter.Keyword)),
			outsourcingfact.SourceLineIDEQ(parsePositiveIntOrZero(filter.Keyword)),
		))
	}
	if filter.DateFrom != nil {
		q = q.Where(outsourcingfact.OccurredAtGTE(*filter.DateFrom))
	}
	if filter.DateTo != nil {
		q = q.Where(outsourcingfact.OccurredAtLTE(*filter.DateTo))
	}
	total, err := q.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := q.WithPoster().WithCanceller().Order(ent.Desc(outsourcingfact.FieldID)).Limit(filter.Limit).Offset(filter.Offset).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	out := make([]*biz.OutsourcingFact, 0, len(rows))
	for _, row := range rows {
		out = append(out, entOutsourcingFactToBiz(row))
	}
	if err := hydrateOutsourcingFactProjections(ctx, r.data.postgres, out); err != nil {
		return nil, 0, err
	}
	if err := hydrateOutsourcingFactLotNos(ctx, r.data.postgres, out); err != nil {
		return nil, 0, err
	}
	references := make([]businessSourceReference, 0, len(rows))
	for _, row := range rows {
		references = append(references, businessSourceReference{sourceType: row.SourceType, sourceID: row.SourceID})
	}
	sourceNos, err := resolveBusinessSourceNos(ctx, r.data.postgres, references)
	if err != nil {
		return nil, 0, err
	}
	for index, row := range rows {
		item := out[index]
		item.SourceNo = businessSourceNo(sourceNos, row.SourceType, row.SourceID)
	}
	return out, total, nil
}

func hydrateOutsourcingFactLotNos(ctx context.Context, client *ent.Client, facts []*biz.OutsourcingFact) error {
	lotIDs := make([]int, 0, len(facts))
	for _, fact := range facts {
		if fact.LotID != nil {
			lotIDs = append(lotIDs, *fact.LotID)
		}
	}
	if len(lotIDs) == 0 {
		return nil
	}
	lots, err := client.InventoryLot.Query().Where(inventorylot.IDIn(lotIDs...)).
		Select(inventorylot.FieldID, inventorylot.FieldLotNo).All(ctx)
	if err != nil {
		return err
	}
	names := make(map[int]*string, len(lots))
	for _, lot := range lots {
		names[lot.ID] = &lot.LotNo
	}
	for _, fact := range facts {
		if fact.LotID != nil {
			fact.LotNo = names[*fact.LotID]
		}
	}
	return nil
}

func hydrateOutsourcingFactProjections(
	ctx context.Context,
	client *ent.Client,
	items []*biz.OutsourcingFact,
) error {
	lines, err := resolveOutsourcingFactSourceLines(ctx, client, items)
	if err != nil {
		return err
	}
	ids := []int{}
	for _, item := range items {
		if item != nil {
			ids = append(ids, item.ID)
			item.ReturnedToVendorQuantity = decimal.Zero
		}
	}
	if len(ids) > 0 {
		returns, err := client.OutsourcingReturnDisposition.Query().Where(outsourcingreturndisposition.OutsourcingReturnFactIDIn(ids...), outsourcingreturndisposition.DispositionType(biz.OutsourcingDispositionReturnToVendor), outsourcingreturndisposition.Status(biz.OutsourcingDispositionPosted)).All(ctx)
		if err != nil {
			return err
		}
		totals := map[int]decimal.Decimal{}
		for _, row := range returns {
			totals[row.OutsourcingReturnFactID] = totals[row.OutsourcingReturnFactID].Add(row.Quantity)
		}
		for _, item := range items {
			if item != nil {
				item.ReturnedToVendorQuantity = totals[item.ID]
			}
		}
	}
	for _, item := range items {
		if item == nil {
			continue
		}
		item.SubjectName, item.SubjectCode, item.SKUCodeSnapshot = "", "", nil
		line := lines[outsourcingFactSourceLineID(item)]
		if line == nil || line.OutsourcingOrderID != *item.SourceID {
			continue
		}
		switch {
		case item.SubjectType == biz.InventorySubjectProduct && line.SubjectType == biz.OutsourcingOrderSubjectProduct &&
			line.ProductID != nil && *line.ProductID == item.SubjectID:
			item.SubjectName, item.SubjectCode = displayString(line.ProductNameSnapshot), displayString(line.ProductNoSnapshot)
			if line.ProductSkuID != nil && item.ProductSkuID != nil && *line.ProductSkuID == *item.ProductSkuID && displayString(line.SkuCodeSnapshot) != "" {
				item.SKUCodeSnapshot = line.SkuCodeSnapshot
			}
		case item.SubjectType == biz.InventorySubjectMaterial && line.SubjectType == biz.OutsourcingOrderSubjectMaterial &&
			line.MaterialID != nil && *line.MaterialID == item.SubjectID:
			item.SubjectName, item.SubjectCode = displayString(line.MaterialNameSnapshot), displayString(line.MaterialCodeSnapshot)
		}
	}
	return nil
}

func outsourcingFactSourceLineID(item *biz.OutsourcingFact) int {
	if item == nil || item.SourceType == nil || *item.SourceType != biz.OutsourcingOrderSourceType ||
		item.SourceID == nil || *item.SourceID <= 0 || item.SourceLineID == nil || *item.SourceLineID <= 0 {
		return 0
	}
	return *item.SourceLineID
}

func resolveOutsourcingFactSourceLines(
	ctx context.Context,
	client *ent.Client,
	items []*biz.OutsourcingFact,
) (map[int]*ent.OutsourcingOrderItem, error) {
	sourceLineIDs := make(map[int]struct{})
	for _, item := range items {
		if id := outsourcingFactSourceLineID(item); id > 0 {
			sourceLineIDs[id] = struct{}{}
		}
	}
	if len(sourceLineIDs) == 0 {
		return nil, nil
	}

	ids := make([]int, 0, len(sourceLineIDs))
	for id := range sourceLineIDs {
		ids = append(ids, id)
	}
	sort.Ints(ids)
	sourceRows, err := client.OutsourcingOrderItem.Query().
		Where(outsourcingorderitem.IDIn(ids...)).
		Select(
			outsourcingorderitem.FieldID,
			outsourcingorderitem.FieldOutsourcingOrderID,
			outsourcingorderitem.FieldSubjectType,
			outsourcingorderitem.FieldProductID,
			outsourcingorderitem.FieldProductSkuID,
			outsourcingorderitem.FieldProductNameSnapshot,
			outsourcingorderitem.FieldProductNoSnapshot,
			outsourcingorderitem.FieldSkuCodeSnapshot,
			outsourcingorderitem.FieldMaterialID,
			outsourcingorderitem.FieldMaterialNameSnapshot,
			outsourcingorderitem.FieldMaterialCodeSnapshot,
		).
		All(ctx)
	if err != nil {
		return nil, err
	}

	resolved := make(map[int]*ent.OutsourcingOrderItem, len(sourceRows))
	for _, row := range sourceRows {
		resolved[row.ID] = row
	}
	return resolved, nil
}

func (r *operationalFactRepo) postOutsourcingFact(ctx context.Context, in *biz.OperationalFactStatusMutation, cancel bool) (*biz.OutsourcingFact, error) {
	preview, err := r.data.postgres.OutsourcingFact.Get(ctx, in.ID)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrOutsourcingFactNotFound
		}
		return nil, err
	}
	if err := validateOutsourcingFactAccess(ctx, preview); err != nil {
		return nil, err
	}
	if preview.SourceType == nil || *preview.SourceType != biz.OutsourcingOrderSourceType {
		if !cancel {
			return nil, biz.ErrOutsourcingOrderFactSourceInvalid
		}
		return r.cancelSourceLessOutsourcingFact(ctx, in)
	}
	orderID, itemID, err := outsourcingOrderSourceIDsFromFact(preview)
	if err != nil {
		return nil, err
	}
	tx, err := r.inv.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	materialAllocation, err := lockOutsourcingProductionMaterial(ctx, tx, itemID)
	if err != nil {
		return nil, err
	}
	dependencyBatchID := 0
	if materialAllocation != nil {
		dependencyBatchID = materialAllocation.ProductionWipBatchID
	}
	if err := lockOperationalFactRow(ctx, tx, "outsourcing_orders", orderID, biz.ErrOutsourcingOrderNotFound); err != nil {
		return nil, err
	}
	if err := lockOperationalFactRow(ctx, tx, "outsourcing_order_items", itemID, biz.ErrOutsourcingOrderItemNotFound); err != nil {
		return nil, err
	}
	if err := verifyOutsourcingProductionMaterialLock(ctx, tx.client, itemID, materialAllocation); err != nil {
		return nil, err
	}
	if err := lockOperationalFactRow(ctx, tx, "outsourcing_facts", in.ID, biz.ErrOutsourcingFactNotFound); err != nil {
		return nil, err
	}
	row, err := tx.client.OutsourcingFact.Get(ctx, in.ID)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrOutsourcingFactNotFound
		}
		return nil, err
	}
	if err := validateOutsourcingFactAccess(ctx, row); err != nil {
		return nil, err
	}
	if row.SourceID == nil || *row.SourceID != orderID || row.SourceLineID == nil || *row.SourceLineID != itemID {
		return nil, biz.ErrOutsourcingOrderFactSourceInvalid
	}
	requireActive := !cancel && row.Status == biz.OperationalFactStatusDraft
	resolved, item, err := resolveOutsourcingOrderFactMutation(ctx, tx.client, row.FactType, outsourcingOrderFactCreateFromRow(row, orderID, itemID), requireActive)
	if err != nil {
		return nil, err
	}
	if !operationalFactMutationMatchesOutsourcing(row, resolved) {
		return nil, biz.ErrOutsourcingOrderFactSourceInvalid
	}
	if cancel {
		replay, err := versionedOperationalFactCancellationReplay(
			row.Status,
			row.Version,
			row.CancelledBy,
			row.CancelReason,
			in,
		)
		if err != nil {
			return nil, err
		}
		if replay {
			return commitOutsourcingFact(ctx, tx, row)
		}
		if row.Status != biz.OperationalFactStatusDraft && row.Status != biz.OperationalFactStatusPosted {
			return nil, biz.ErrBadParam
		}
		if row.FactType == biz.OutsourcingFactMaterialIssue && row.Status == biz.OperationalFactStatusPosted && dependencyBatchID > 0 {
			allocation, err := tx.client.ProductionWIPOutsourcingAllocation.Query().Where(
				productionwipoutsourcingallocation.OutsourcingOrderItemID(itemID),
				productionwipoutsourcingallocation.ProductionWipBatchID(dependencyBatchID),
				productionwipoutsourcingallocation.SubjectType(biz.OutsourcingOrderSubjectMaterial),
			).Only(ctx)
			if err != nil {
				if ent.IsNotFound(err) {
					return nil, biz.ErrProductionWIPOutsourcingSourceDependency
				}
				return nil, err
			}
			batch, err := tx.client.ProductionWIPBatch.Get(ctx, dependencyBatchID)
			if err != nil {
				return nil, err
			}
			if batch.Status != biz.ProductionWIPStatusPlanned {
				remainingFacts, err := tx.client.OutsourcingFact.Query().Where(
					outsourcingfact.SourceType(biz.OutsourcingOrderSourceType),
					outsourcingfact.SourceID(orderID),
					outsourcingfact.SourceLineID(itemID),
					outsourcingfact.FactType(biz.OutsourcingFactMaterialIssue),
					outsourcingfact.Status(biz.OperationalFactStatusPosted),
					outsourcingfact.IDNEQ(row.ID),
				).All(ctx)
				if err != nil {
					return nil, err
				}
				remaining := decimal.Zero
				for _, fact := range remainingFacts {
					remaining = remaining.Add(fact.Quantity)
				}
				if remaining.LessThan(allocation.AllocatedQuantity) {
					return nil, biz.ErrProductionWIPOutsourcingSourceDependency
				}
			}
		}
		if row.FactType == biz.OutsourcingFactReturnReceipt {
			activeInspection, err := tx.client.QualityInspection.Query().Where(
				qualityinspection.SupersededAtIsNil(),
				qualityinspection.SourceType(biz.QualityInspectionSourceOutsourcingFact),
				qualityinspection.SourceID(row.ID),
				qualityinspection.StatusNEQ(biz.QualityInspectionStatusCancelled),
			).Exist(ctx)
			if err != nil {
				return nil, err
			}
			if activeInspection {
				return nil, biz.ErrOutsourcingReturnQualityDependency
			}
			activePayable, err := hasActiveFinanceFactForSource(ctx, tx.client, biz.FinanceFactPayable, biz.OutsourcingFactSourceType, row.ID)
			if err != nil {
				return nil, err
			}
			if activePayable {
				return nil, biz.ErrOutsourcingReturnFinanceDependency
			}
		}
		if row.Status == biz.OperationalFactStatusPosted {
			if err := r.applyOutsourcingFactInventory(ctx, tx, row, in, true); err != nil {
				return nil, err
			}
		}
		if err := updateVersionedOperationalFactCancellation(
			ctx, tx, "outsourcing_facts", in.ID, in.ExpectedVersion,
			row.Status, in.ActorID, in.Reason, time.Now(),
		); err != nil {
			return nil, err
		}
	} else {
		replay, err := versionedOperationalFactTransitionReplay(
			row.Status,
			row.Version,
			in.ExpectedVersion,
			biz.OperationalFactStatusPosted,
			row.PostedBy,
			in.ActorID,
		)
		if err != nil {
			return nil, err
		}
		if replay {
			return commitOutsourcingFact(ctx, tx, row)
		}
		if row.Status != biz.OperationalFactStatusDraft {
			return nil, biz.ErrBadParam
		}
		// 旧单可能在绑定材料分配前已从批次生成合同，发料仍须核对来源排产。
		if dependencyBatchID == 0 && row.FactType == biz.OutsourcingFactMaterialIssue {
			source, err := tx.client.OutsourcingOrder.Query().Where(outsourcingorder.ID(orderID)).Select(outsourcingorder.FieldSourceWipBatchID).Only(ctx)
			if err != nil {
				return nil, err
			}
			dependencyBatchID = optionalIntValue(source.SourceWipBatchID)
		}
		if dependencyBatchID != 0 {
			batch, err := tx.client.ProductionWIPBatch.Get(ctx, dependencyBatchID)
			if err != nil {
				return nil, err
			}
			if err := requireProductionSchedulingNotRejected(ctx, tx.client, batch.ProductionOrderID); err != nil {
				return nil, err
			}
		}
		if err := validateOutsourcingOrderFactQuantity(ctx, tx.client, item, row.FactType, row.Quantity); err != nil {
			return nil, err
		}
		if err := r.applyOutsourcingFactInventory(ctx, tx, row, in, false); err != nil {
			return nil, err
		}
		now := time.Now()
		if err := updateVersionedOperationalFactStatus(
			ctx, tx, "outsourcing_facts", in.ID, in.ExpectedVersion,
			biz.OperationalFactStatusDraft, biz.OperationalFactStatusPosted, "posted_at", now,
			"posted_by", in.ActorID,
		); err != nil {
			return nil, err
		}
	}
	row, err = tx.client.OutsourcingFact.Query().Where(outsourcingfact.ID(in.ID)).WithPoster().WithCanceller().Only(ctx)
	if err != nil {
		return nil, err
	}
	return commitOutsourcingFact(ctx, tx, row)
}

// cancelSourceLessOutsourcingFact only reverses already-posted facts without
// source links. It cannot create or post a source-less fact.
func (r *operationalFactRepo) cancelSourceLessOutsourcingFact(ctx context.Context, in *biz.OperationalFactStatusMutation) (*biz.OutsourcingFact, error) {
	tx, err := r.inv.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	if err := lockOperationalFactRow(ctx, tx, "outsourcing_facts", in.ID, biz.ErrOutsourcingFactNotFound); err != nil {
		return nil, err
	}
	row, err := tx.client.OutsourcingFact.Get(ctx, in.ID)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrOutsourcingFactNotFound
		}
		return nil, err
	}
	if err := validateOutsourcingFactAccess(ctx, row); err != nil {
		return nil, err
	}
	replay, err := versionedOperationalFactCancellationReplay(
		row.Status,
		row.Version,
		row.CancelledBy,
		row.CancelReason,
		in,
	)
	if err != nil {
		return nil, err
	}
	if replay {
		return commitOutsourcingFact(ctx, tx, row)
	}
	if row.Status != biz.OperationalFactStatusPosted {
		return nil, biz.ErrBadParam
	}
	if err := r.applyOutsourcingFactInventory(ctx, tx, row, in, true); err != nil {
		return nil, err
	}
	if err := updateVersionedOperationalFactCancellation(
		ctx, tx, "outsourcing_facts", in.ID, in.ExpectedVersion,
		row.Status, in.ActorID, in.Reason, time.Now(),
	); err != nil {
		return nil, err
	}
	row, err = tx.client.OutsourcingFact.Query().Where(outsourcingfact.ID(in.ID)).WithPoster().WithCanceller().Only(ctx)
	if err != nil {
		return nil, err
	}
	return commitOutsourcingFact(ctx, tx, row)
}

func outsourcingOrderSourceIDsFromFact(row *ent.OutsourcingFact) (int, int, error) {
	if row == nil || row.SourceType == nil || *row.SourceType != biz.OutsourcingOrderSourceType ||
		row.SourceID == nil || *row.SourceID <= 0 || row.SourceLineID == nil || *row.SourceLineID <= 0 {
		return 0, 0, biz.ErrOutsourcingOrderFactSourceInvalid
	}
	if row.FactType != biz.OutsourcingFactMaterialIssue && row.FactType != biz.OutsourcingFactReturnReceipt {
		return 0, 0, biz.ErrOutsourcingOrderFactSourceInvalid
	}
	return *row.SourceID, *row.SourceLineID, nil
}

func outsourcingOrderFactCreateFromRow(row *ent.OutsourcingFact, orderID, itemID int) *biz.OutsourcingFactFromOrderCreate {
	if row == nil {
		return nil
	}
	return &biz.OutsourcingFactFromOrderCreate{
		FactNo:                 row.FactNo,
		OutsourcingOrderID:     orderID,
		OutsourcingOrderItemID: itemID,
		WarehouseID:            row.WarehouseID,
		LotID:                  row.LotID,
		Quantity:               row.Quantity,
		IdempotencyKey:         row.IdempotencyKey,
		OccurredAt:             row.OccurredAt,
		OccurredAtSpecified:    row.OccurredAtSpecified,
		Note:                   row.Note,
	}
}

func (r *operationalFactRepo) applyOutsourcingFactInventory(ctx context.Context, tx *inventoryDBTx, row *ent.OutsourcingFact, in *biz.OperationalFactStatusMutation, cancel bool) error {
	direction, txnType := outsourcingFactInventoryDirection(row.FactType)
	return r.applyOperationalFactInventory(ctx, tx, operationalFactInventoryArgs{
		sourceType:   biz.OutsourcingFactSourceType,
		sourceID:     row.ID,
		sourceLineID: row.ID,
		subjectType:  row.SubjectType,
		subjectID:    row.SubjectID,
		productSkuID: row.ProductSkuID,
		warehouseID:  row.WarehouseID,
		lotID:        row.LotID,
		unitID:       row.UnitID,
		quantity:     row.Quantity,
		direction:    direction,
		txnType:      txnType,
		occurredAt:   row.OccurredAt,
		actorID:      in.ActorID,
		reason:       in.Reason,
		cancel:       cancel,
	})
}

func outsourcingFactInventoryDirection(factType string) (int, string) {
	if factType == biz.OutsourcingFactReturnReceipt {
		return 1, biz.InventoryTxnIn
	}
	return -1, biz.InventoryTxnOut
}

func commitOutsourcingFact(ctx context.Context, tx *inventoryDBTx, row *ent.OutsourcingFact) (*biz.OutsourcingFact, error) {
	item, err := outsourcingFactWithProjections(ctx, tx.client, row)
	if err != nil {
		return nil, err
	}
	if err := syncOutsourcingFactHandoffs(ctx, tx.client, row.ID); err != nil {
		return nil, err
	}
	if err := tx.sqlTx.Commit(); err != nil {
		return nil, err
	}
	tx.sqlTx = nil
	return item, nil
}

func outsourcingFactWithProjections(ctx context.Context, client *ent.Client, row *ent.OutsourcingFact) (*biz.OutsourcingFact, error) {
	item := entOutsourcingFactToBiz(row)
	if item == nil {
		return nil, nil
	}
	if err := hydrateOutsourcingFactProjections(ctx, client, []*biz.OutsourcingFact{item}); err != nil {
		return nil, err
	}
	return item, nil
}

func entOutsourcingFactToBiz(row *ent.OutsourcingFact) *biz.OutsourcingFact {
	if row == nil {
		return nil
	}
	var cancellerName *string
	var posterName *string
	if poster, err := row.Edges.PosterOrErr(); err == nil && poster != nil {
		name := biz.AdminDisplayName(mapEntAdminUser(poster))
		posterName = &name
	}
	if canceller, err := row.Edges.CancellerOrErr(); err == nil && canceller != nil {
		name := biz.AdminDisplayName(mapEntAdminUser(canceller))
		cancellerName = &name
	}
	return &biz.OutsourcingFact{ID: row.ID, FactNo: row.FactNo, FactType: row.FactType, Status: row.Status, Version: row.Version, SubjectType: row.SubjectType, SubjectID: row.SubjectID, ProductSkuID: row.ProductSkuID, WarehouseID: row.WarehouseID, UnitID: row.UnitID, LotID: row.LotID, Quantity: row.Quantity, SupplierID: row.SupplierID, SupplierName: row.SupplierName, SourceType: row.SourceType, SourceID: row.SourceID, SourceLineID: row.SourceLineID, IdempotencyKey: row.IdempotencyKey, OccurredAt: row.OccurredAt, PostedAt: row.PostedAt, PostedBy: row.PostedBy, PostedByName: posterName, CancelledAt: row.CancelledAt, CancelledBy: row.CancelledBy, CancelledByName: cancellerName, CancelReason: row.CancelReason, Note: row.Note, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt}
}
