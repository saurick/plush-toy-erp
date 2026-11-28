package data

import (
	"context"
	"errors"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/inventorybalance"
	"server/internal/data/model/ent/inventorylot"
	"server/internal/data/model/ent/productionfact"
	"server/internal/data/model/ent/warehouse"

	entsql "entgo.io/ent/dialect/sql"
	"github.com/shopspring/decimal"
)

var _ biz.ProductionOrderPreparationRepo = (*productionOrderRepo)(nil)

type productionPreparationMaterialKey struct {
	MaterialID int
	UnitID     int
}

func (r *productionOrderRepo) GetProductionOrderPreparation(ctx context.Context, orderID int, scope biz.WarehouseDataScope) (*biz.ProductionOrderPreparation, error) {
	read, err := beginClientReadSnapshot(ctx, r.data)
	if err != nil {
		return nil, err
	}
	defer read.Rollback()
	order, err := read.client.ProductionOrder.Get(ctx, orderID)
	if ent.IsNotFound(err) {
		return nil, biz.ErrProductionOrderNotFound
	}
	if err != nil {
		return nil, err
	}
	if order.Status != biz.ProductionOrderStatusReleased {
		return nil, biz.ErrProductionOrderInvalidState
	}
	result := &biz.ProductionOrderPreparation{
		ProductionOrderID: order.ID, OrderVersion: order.Version, InventoryScope: scope.Mode,
		Items: make([]*biz.ProductionPreparationItem, 0),
	}
	aggregate, err := loadProductionOrderAggregate(ctx, read.client, order.ID)
	switch {
	case errors.Is(err, biz.ErrProductionOrderMaterialRequirementInvalid),
		errors.Is(err, biz.ErrProductionOrderMaterialIssueQuantityExceeded),
		errors.Is(err, biz.ErrProductionWIPOutsourcingAllocationInvalid),
		errors.Is(err, biz.ErrProductionExceptionSourceInvalid),
		err == nil && aggregate.MaterialRequirementsState == biz.ProductionOrderMaterialRequirementsNeedsReview:
		result.State, result.UnknownReason = biz.ProductionPreparationUnknown, "REQUIREMENTS_NEED_REVIEW"
	case err != nil:
		return nil, err
	default:
		if err := projectProductionPreparation(ctx, read.client, aggregate, result, scope); err != nil {
			return nil, err
		}
	}
	if err := read.Commit(); err != nil {
		return nil, err
	}
	return result, nil
}

func projectProductionPreparation(ctx context.Context, client *ent.Client, aggregate *biz.ProductionOrderAggregate, result *biz.ProductionOrderPreparation, scope biz.WarehouseDataScope) error {
	requirementIDs := make([]int, 0, len(aggregate.MaterialRequirements))
	for _, requirement := range aggregate.MaterialRequirements {
		requirementIDs = append(requirementIDs, requirement.ID)
	}
	postedIssues := client.ProductionFact.Query().Where(
		productionfact.FactType(biz.ProductionFactMaterialIssue), productionfact.Status(biz.OperationalFactStatusPosted),
		productionfact.SourceType(biz.ProductionOrderSourceType), productionfact.SourceID(aggregate.Order.ID),
	)
	if len(requirementIDs) > 0 {
		postedIssues.Where(productionfact.Or(productionfact.SourceLineIDIsNil(), productionfact.SourceLineIDNotIn(requirementIDs...)))
	}
	unknownIssue, err := postedIssues.Exist(ctx)
	if err != nil {
		return err
	}
	if unknownIssue {
		result.State, result.UnknownReason = biz.ProductionPreparationUnknown, "REQUIREMENTS_NEED_REVIEW"
		return nil
	}
	if aggregate.MaterialRequirementsState == biz.ProductionOrderMaterialRequirementsNotRequired {
		result.State = biz.ProductionPreparationNotRequired
		return nil
	}
	result.Items = groupProductionPreparation(aggregate.MaterialRequirements)
	return fillProductionPreparationStock(ctx, client, result, scope)
}

func groupProductionPreparation(requirements []*biz.ProductionOrderMaterialRequirement) []*biz.ProductionPreparationItem {
	items := make([]*biz.ProductionPreparationItem, 0, len(requirements))
	byKey := make(map[productionPreparationMaterialKey]*biz.ProductionPreparationItem, len(requirements))
	for _, requirement := range requirements {
		key := productionPreparationMaterialKey{requirement.MaterialID, requirement.UnitID}
		item := byKey[key]
		if item == nil {
			item = &biz.ProductionPreparationItem{
				MaterialID: key.MaterialID, UnitID: key.UnitID, MaterialCode: requirement.MaterialCodeSnapshot,
				MaterialName: requirement.MaterialNameSnapshot, UnitName: requirement.UnitNameSnapshot,
			}
			byKey[key] = item
			items = append(items, item)
		}
		item.PlannedQuantity = item.PlannedQuantity.Add(requirement.PlannedQuantity)
		item.IssuedQuantity = item.IssuedQuantity.Add(requirement.IssuedQuantity)
		item.RemainingQuantity = item.RemainingQuantity.Add(decimal.Max(decimal.Zero, requirement.PlannedQuantity.Sub(requirement.IssuedQuantity)))
	}
	return items
}

func fillProductionPreparationStock(ctx context.Context, client *ent.Client, result *biz.ProductionOrderPreparation, scope biz.WarehouseDataScope) error {
	materialIDs := make([]int, 0, len(result.Items))
	remaining := decimal.Zero
	for _, item := range result.Items {
		materialIDs = append(materialIDs, item.MaterialID)
		remaining = remaining.Add(item.RemainingQuantity)
	}
	result.State = biz.ProductionPreparationEnough
	if remaining.IsZero() {
		result.State = biz.ProductionPreparationIssued
	}
	if scope.Mode == biz.DataScopeModeNone {
		if remaining.IsPositive() {
			result.State, result.UnknownReason = biz.ProductionPreparationUnknown, "INVENTORY_NOT_VISIBLE"
		}
		return nil
	}
	balance := client.InventoryBalance.Query().Where(
		inventorybalance.SubjectType(biz.InventorySubjectMaterial), inventorybalance.SubjectIDIn(materialIDs...),
		inventorybalance.ProductSkuIDIsNil(), inventorybalance.HasWarehouseWith(warehouse.IsActive(true)),
		func(balance *entsql.Selector) {
			inventorybalance.HasInventoryLotWith(
				inventorylot.SubjectType(biz.InventorySubjectMaterial), inventorylot.ProductSkuIDIsNil(), inventorylot.Status(biz.InventoryLotActive),
				func(lot *entsql.Selector) {
					lot.Where(entsql.ColumnsEQ(lot.C(inventorylot.FieldSubjectID), balance.C(inventorybalance.FieldSubjectID)))
				},
			)(balance)
		},
	)
	if scope.Mode == biz.DataScopeModeAssigned {
		balance.Where(inventorybalance.WarehouseIDIn(scope.WarehouseIDs...))
	}
	var totals []struct {
		MaterialID int             `json:"subject_id"`
		UnitID     int             `json:"unit_id"`
		Sum        decimal.Decimal `json:"sum"`
	}
	if err := balance.GroupBy(inventorybalance.FieldSubjectID, inventorybalance.FieldUnitID).Aggregate(ent.Sum(inventorybalance.FieldQuantity)).Scan(ctx, &totals); err != nil {
		return err
	}
	quantities := make(map[productionPreparationMaterialKey]decimal.Decimal, len(totals))
	for _, total := range totals {
		quantities[productionPreparationMaterialKey{total.MaterialID, total.UnitID}] = total.Sum
	}
	for _, item := range result.Items {
		issuable := quantities[productionPreparationMaterialKey{item.MaterialID, item.UnitID}]
		shortage := decimal.Max(decimal.Zero, item.RemainingQuantity.Sub(issuable))
		item.IssuableQuantity, item.ShortageQuantity = &issuable, &shortage
		if shortage.IsPositive() {
			result.State = biz.ProductionPreparationShort
		}
	}
	return nil
}
