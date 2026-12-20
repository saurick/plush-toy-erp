package data

import (
	"context"
	stdsql "database/sql"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/outsourcingorder"
	"server/internal/data/model/ent/predicate"
	"server/internal/data/model/ent/productionexceptiondecision"
	"server/internal/data/model/ent/productionfact"
	"server/internal/data/model/ent/productionorder"
	"server/internal/data/model/ent/productionorderitem"
	"server/internal/data/model/ent/productionordermaterialrequirement"
	"server/internal/data/model/ent/productionpackagingconfirmation"
	"server/internal/data/model/ent/productionwipbatch"
	"server/internal/data/model/ent/productionwipoutsourcingallocation"

	"github.com/shopspring/decimal"
)

var _ biz.ProductionOrderPlanAdjustRepo = (*productionOrderRepo)(nil)

func effectiveProductionRequirement(row *ent.ProductionOrderMaterialRequirement) *ent.ProductionOrderMaterialRequirement {
	if row == nil || (row.RevisedQuantity == nil && row.ReplacementMaterialID == nil) {
		return row
	}
	effective := *row
	if row.RevisedQuantity != nil {
		effective.PlannedQuantity = *row.RevisedQuantity
	}
	if row.ReplacementMaterialID != nil {
		effective.MaterialID = *row.ReplacementMaterialID
		effective.MaterialCodeSnapshot = *row.ReplacementMaterialCode
		effective.MaterialNameSnapshot = *row.ReplacementMaterialName
	}
	return &effective
}

func (r *productionOrderRepo) AdjustProductionOrderPlan(ctx context.Context, in *biz.ProductionOrderPlanAdjustCommand) (*biz.ProductionOrderAggregate, error) {
	return r.runNonCreateCommand(ctx, in.ID, in.ActorID, biz.ProductionOrderCommandAdjust, in.IdempotencyKey, in.IntentHash, &in.Reason,
		func(client *ent.Client, tx *stdsql.Tx) (*biz.ProductionOrderAggregate, error) {
			before, err := loadProductionOrderAggregate(ctx, client, in.ID)
			if err != nil {
				return nil, err
			}
			if before.Order.Version != in.ExpectedVersion {
				return nil, biz.ErrProductionOrderConflict
			}
			if before.Order.Status != biz.ProductionOrderStatusReleased {
				return nil, biz.ErrProductionOrderInvalidState
			}
			if before.MaterialRequirementsState == biz.ProductionOrderMaterialRequirementsNeedsReview {
				return nil, biz.ErrProductionOrderMaterialRequirementsNeedReview
			}
			if err := r.lockProductionWIPRows(ctx, tx, "production_order_items", []int{in.ItemID}); err != nil {
				return nil, err
			}
			item, err := client.ProductionOrderItem.Query().Where(productionorderitem.ID(in.ItemID), productionorderitem.ProductionOrderID(in.ID)).Only(ctx)
			if ent.IsNotFound(err) {
				return nil, biz.ErrProductionOrderFactSourceInvalid
			}
			if err != nil {
				return nil, err
			}
			update := client.ProductionOrder.UpdateOneID(in.ID).Where(productionorder.Version(in.ExpectedVersion)).AddVersion(1)
			if in.ReviewAction != "" {
				review, err := r.reviewProductionLine(ctx, client, tx, item, before, in)
				if err != nil {
					return nil, err
				}
				update.SetPlanReview(review)
			} else {
				if before.Order.PlanReview != nil && before.Order.PlanReview.Decision == "" {
					return nil, biz.ErrProductionReviewPending
				}
				quantityChanged := in.PlannedQuantity != nil && !in.PlannedQuantity.Equal(item.PlannedQuantity)
				if !quantityChanged && in.RequirementID == 0 {
					return nil, biz.ErrProductionOrderPlanUnchanged
				}
				for _, req := range before.MaterialRequirements {
					if req.ProductionOrderItemID == item.ID && req.IssuedQuantity.IsPositive() {
						return nil, biz.ErrProductionOrderPlanAlreadyCommitted
					}
				}
				root, err := adjustableProductionRoot(ctx, client, item)
				if err != nil {
					return nil, err
				}
				if err := r.lockProductionWIPRows(ctx, tx, "production_wip_batches", []int{root.ID}); err != nil {
					return nil, err
				}
				if quantityChanged {
					if err := r.adjustProductionLineQuantity(ctx, client, tx, item, root, *in.PlannedQuantity); err != nil {
						return nil, err
					}
				}
				if in.RequirementID > 0 {
					if err := replaceProductionLineMaterial(ctx, client, in.ItemID, in.RequirementID, in.ReplacementMaterialID); err != nil {
						return nil, err
					}
					if !quantityChanged {
						if _, err := client.ProductionWIPBatch.UpdateOneID(root.ID).AddVersion(1).Save(ctx); err != nil {
							return nil, err
						}
					}
				}
			}
			if _, err := update.Save(ctx); err != nil {
				return nil, err
			}
			after, err := loadProductionOrderAggregate(ctx, client, in.ID)
			if err != nil {
				return nil, err
			}
			previous := &biz.ProductionOrderPlanSnapshot{}
			for _, line := range before.Items {
				if line.ID == item.ID {
					previous.Item = line
					break
				}
			}
			for _, requirement := range before.MaterialRequirements {
				if requirement.ProductionOrderItemID == item.ID {
					previous.MaterialRequirements = append(previous.MaterialRequirements, requirement)
				}
			}
			after.PreviousPlan = previous
			return after, nil
		})
}

func adjustableProductionRoot(ctx context.Context, client *ent.Client, item *ent.ProductionOrderItem) (*ent.ProductionWIPBatch, error) {
	root, err := client.ProductionWIPBatch.Query().Where(productionwipbatch.ProductionOrderItemID(item.ID)).Only(ctx)
	if ent.IsNotFound(err) || ent.IsNotSingular(err) {
		return nil, biz.ErrProductionOrderPlanAlreadyCommitted
	}
	if err != nil {
		return nil, err
	}
	if root.ProductionOrderID != item.ProductionOrderID || root.FlowType != biz.ProductionWIPFlowNormal ||
		root.Status != biz.ProductionWIPStatusPlanned || root.ExecutionMode != nil || root.SourceBatchID != nil ||
		root.StartedAt != nil || root.CompletedAt != nil || !root.Quantity.Equal(item.PlannedQuantity) {
		return nil, biz.ErrProductionOrderPlanAlreadyCommitted
	}
	prepared, err := client.OutsourcingOrder.Query().Where(outsourcingorder.SourceWipBatchID(root.ID), outsourcingorder.LifecycleStatusNEQ(biz.OutsourcingOrderStatusCanceled)).Exist(ctx)
	if err != nil {
		return nil, err
	}
	confirmed, err := client.ProductionPackagingConfirmation.Query().Where(
		productionpackagingconfirmation.ProductionOrderItemID(item.ID), productionpackagingconfirmation.StatusNEQ(biz.ProductionPackagingConfirmationPending),
	).Exist(ctx)
	if err != nil {
		return nil, err
	}
	finished, err := client.ProductionFact.Query().Where(productionfact.SourceType(biz.ProductionOrderSourceType), productionfact.SourceID(item.ProductionOrderID),
		productionfact.SourceLineID(item.ID), productionfact.FactType(biz.ProductionFactFinishedGoodsReceipt)).Exist(ctx)
	if err != nil {
		return nil, err
	}
	if prepared || confirmed || finished {
		return nil, biz.ErrProductionOrderPlanAlreadyCommitted
	}
	return root, nil
}

func (r *productionOrderRepo) adjustProductionLineQuantity(ctx context.Context, client *ent.Client, tx *stdsql.Tx, item *ent.ProductionOrderItem, root *ent.ProductionWIPBatch, quantity decimal.Decimal) error {
	if err := r.checkRevisedProductionQuantity(ctx, client, tx, item, quantity); err != nil {
		return err
	}
	if err := replanProductionMaterialQuantities(ctx, client, item, quantity); err != nil {
		return err
	}
	if _, err := client.ProductionOrderItem.UpdateOneID(item.ID).SetPlannedQuantity(quantity).Save(ctx); err != nil {
		return err
	}
	_, err := client.ProductionWIPBatch.UpdateOneID(root.ID).SetQuantity(quantity).AddVersion(1).Save(ctx)
	return err
}

func (r *productionOrderRepo) checkRevisedProductionQuantity(ctx context.Context, client *ent.Client, tx *stdsql.Tx, item *ent.ProductionOrderItem, quantity decimal.Decimal) error {
	if err := validateUnitQuantities(ctx, client, item.UnitID, quantity); err != nil {
		return err
	}
	items, err := loadProductionOrderDraftItems(ctx, client, item.ProductionOrderID)
	if err != nil {
		return err
	}
	for i := range items {
		if items[i].LineNo == item.LineNo {
			items[i].PlannedQuantity = quantity
		}
	}
	if err := r.lockProductionOrderSalesSources(ctx, tx, items); err != nil {
		return err
	}
	return validateProductionOrderSalesPlanning(ctx, client, item.ProductionOrderID, items)
}

func replanProductionMaterialQuantities(ctx context.Context, client *ent.Client, item *ent.ProductionOrderItem, quantity decimal.Decimal) error {
	requirements, err := client.ProductionOrderMaterialRequirement.Query().Where(productionordermaterialrequirement.ProductionOrderItemID(item.ID)).All(ctx)
	if err != nil {
		return err
	}
	issued, err := productionMaterialIssuedQuantities(ctx, client, requirements)
	if err != nil {
		return err
	}
	for _, requirement := range requirements {
		if err := validateProductionAmendmentDependencies(ctx, client, requirement, false); err != nil {
			return err
		}
		unit, err := client.Unit.Get(ctx, requirement.UnitID)
		if err != nil {
			return err
		}
		revised, err := biz.RoundRequiredUnitQuantity(biz.MaterialPartUsage(quantity, requirement.UnitQuantitySnapshot, requirement.LossRateSnapshot), unit.Precision)
		if err != nil {
			return err
		}
		drafts, err := client.ProductionFact.Query().Where(productionMaterialPlanIssuePredicates(requirement)...).
			Where(productionfact.Status(biz.OperationalFactStatusDraft)).All(ctx)
		if err != nil {
			return err
		}
		committed := issued[requirement.ID]
		for _, draft := range drafts {
			committed = committed.Add(draft.Quantity)
		}
		if revised.LessThan(committed) {
			return biz.ErrProductionOrderPlanBelowIssue
		}
		if err := setRevisedDemand(ctx, client, requirement, revised); err != nil {
			return err
		}
	}
	return nil
}

func setRevisedDemand(ctx context.Context, client *ent.Client, requirement *ent.ProductionOrderMaterialRequirement, revised decimal.Decimal) error {
	update := client.ProductionOrderMaterialRequirement.UpdateOneID(requirement.ID)
	if revised.Equal(requirement.PlannedQuantity) {
		update.ClearRevisedQuantity()
	} else {
		update.SetRevisedQuantity(revised)
	}
	_, err := update.Save(ctx)
	return err
}

func validateProductionAmendmentDependencies(ctx context.Context, client *ent.Client, requirement *ent.ProductionOrderMaterialRequirement, replace bool) error {
	allocated, err := client.ProductionWIPOutsourcingAllocation.Query().Where(productionwipoutsourcingallocation.ProductionOrderMaterialRequirementID(requirement.ID)).Exist(ctx)
	if err != nil {
		return err
	}
	decisions := client.ProductionExceptionDecision.Query().Where(productionexceptiondecision.ProductionMaterialRequirementID(requirement.ID))
	if !replace {
		decisions.Where(productionexceptiondecision.Status(biz.ProductionExceptionSubmitted))
	}
	exception, err := decisions.Exist(ctx)
	if err != nil {
		return err
	}
	if allocated || exception {
		return biz.ErrProductionOrderReplacementUsed
	}
	return nil
}

func productionMaterialPlanIssuePredicates(requirement *ent.ProductionOrderMaterialRequirement) []predicate.ProductionFact {
	return []predicate.ProductionFact{
		productionfact.SourceType(biz.ProductionOrderSourceType), productionfact.SourceID(requirement.ProductionOrderID),
		productionfact.SourceLineID(requirement.ID), productionfact.FactType(biz.ProductionFactMaterialIssue),
	}
}

func replaceProductionLineMaterial(ctx context.Context, client *ent.Client, itemID, requirementID, replacementID int) error {
	return checkOrReplaceProductionMaterial(ctx, client, itemID, requirementID, replacementID, true)
}
func checkOrReplaceProductionMaterial(ctx context.Context, client *ent.Client, itemID, requirementID, replacementID int, apply bool) error {
	requirement, err := client.ProductionOrderMaterialRequirement.Query().Where(
		productionordermaterialrequirement.ID(requirementID), productionordermaterialrequirement.ProductionOrderItemID(itemID),
	).Only(ctx)
	if ent.IsNotFound(err) {
		return biz.ErrProductionOrderMaterialRequirementNotFound
	}
	if err != nil {
		return err
	}
	if effectiveProductionRequirement(requirement).MaterialID == replacementID {
		return biz.ErrProductionOrderPlanUnchanged
	}
	if err := validateProductionAmendmentDependencies(ctx, client, requirement, true); err != nil {
		return err
	}
	issued, err := client.ProductionFact.Query().Where(productionMaterialPlanIssuePredicates(requirement)...).Exist(ctx)
	if err != nil {
		return err
	}
	if issued {
		return biz.ErrProductionOrderReplacementUsed
	}
	original, err := client.Material.Get(ctx, requirement.MaterialID)
	if err != nil {
		return err
	}
	replacement, err := client.Material.Get(ctx, replacementID)
	if ent.IsNotFound(err) {
		return biz.ErrProductionOrderReplacementInvalid
	}
	if err != nil {
		return err
	}
	if !replacement.IsActive || replacement.DefaultUnitID != requirement.UnitID || replacement.StockCategory != original.StockCategory {
		return biz.ErrProductionOrderReplacementInvalid
	}
	if !apply {
		return nil
	}
	update := client.ProductionOrderMaterialRequirement.UpdateOneID(requirement.ID)
	if replacementID == original.ID {
		update.ClearReplacementMaterialID().ClearReplacementMaterialCode().ClearReplacementMaterialName()
	} else {
		update.SetReplacementMaterialID(replacement.ID).SetReplacementMaterialCode(replacement.Code).SetReplacementMaterialName(replacement.Name)
	}
	_, err = update.Save(ctx)
	return err
}
