package data

import (
	"context"
	"crypto/sha256"
	stdsql "database/sql"
	"encoding/json"
	"fmt"
	"time"

	"server/internal/biz"
	"server/internal/core/productionplan"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/engineeringmaterialrequest"
	"server/internal/data/model/ent/outsourcingorder"
	"server/internal/data/model/ent/productionfact"
	"server/internal/data/model/ent/productionordermaterialrequirement"
	"server/internal/data/model/ent/productionorderoperation"
	"server/internal/data/model/ent/productionwipbatch"
	"server/internal/data/model/ent/purchaseorder"
	"server/internal/data/model/ent/purchaseorderitem"

	"github.com/shopspring/decimal"
)

// One open review per order. The order lock and version protect the decision.
// Approval rebuilds the basis under the same locks, including changes that did
// not edit the order itself. Previously submitted versions remain in ADJUST_PLAN receipts.
func (r *productionOrderRepo) reviewProductionLine(ctx context.Context, c *ent.Client, tx *stdsql.Tx, item *ent.ProductionOrderItem, before *biz.ProductionOrderAggregate, in *biz.ProductionOrderPlanAdjustCommand) (*productionplan.ProductionPlanReview, error) {
	current := before.Order.PlanReview
	pending := current != nil && current.Decision == ""
	if in.ReviewAction == biz.ProductionPlanSubmit {
		if pending {
			return nil, biz.ErrProductionReviewPending
		}
		quantity := item.PlannedQuantity
		if in.PlannedQuantity != nil {
			quantity = *in.PlannedQuantity
		}
		if quantity.Equal(item.PlannedQuantity) && in.RequirementID == 0 {
			return nil, biz.ErrProductionOrderPlanUnchanged
		}
		review := &productionplan.ProductionPlanReview{ItemID: item.ID, ApplicantID: in.ActorID, SubmittedAt: time.Now().Unix(), Reason: in.Reason, ReviewVersion: in.ExpectedVersion + 1, OldQuantity: item.PlannedQuantity.String(), TargetQuantity: quantity.String(), RequirementID: in.RequirementID, ReplacementID: in.ReplacementMaterialID}
		if err := r.evaluatePlanRemainder(ctx, c, tx, item, before, review, false); err != nil {
			return nil, err
		}
		return review, nil
	}
	if !pending || current.ItemID != item.ID || current.ReviewVersion != in.ExpectedVersion {
		return nil, biz.ErrProductionReviewStale
	}
	if (in.ReviewAction == biz.ProductionPlanWithdraw) != (current.ApplicantID == in.ActorID) {
		return nil, biz.ErrProductionReviewSelf
	}
	decision := *current
	if in.ReviewAction == biz.ProductionPlanApprove {
		if err := r.evaluatePlanRemainder(ctx, c, tx, item, before, &decision, true); err != nil {
			return nil, err
		}
	}
	decision.Decision = in.ReviewAction
	decision.DecisionNote = in.Reason
	decision.DecisionBy = in.ActorID
	decision.DecidedAt = time.Now().Unix()
	return &decision, nil
}

// Procurement belongs to the sales order. It is informative, never available
// stock. Independent orders and unrelated purchase lines cannot cover a need.
func purchasedForPlan(ctx context.Context, c *ent.Client, item *ent.ProductionOrderItem) (map[productionPreparationMaterialKey]decimal.Decimal, error) {
	if item.SalesOrderItemID == nil {
		return nil, nil
	}
	sale, err := c.SalesOrderItem.Get(ctx, *item.SalesOrderItemID)
	if err != nil {
		return nil, err
	}
	rows, err := c.PurchaseOrderItem.Query().Where(purchaseorderitem.LineStatusNEQ("canceled"), purchaseorderitem.HasPurchaseOrderWith(
		purchaseorder.LifecycleStatus(biz.PurchaseOrderStatusApproved),
		purchaseorder.HasEngineeringMaterialRequestWith(engineeringmaterialrequest.SalesOrderID(sale.SalesOrderID)),
	)).All(ctx)
	if err != nil {
		return nil, err
	}
	totals := make(map[productionPreparationMaterialKey]decimal.Decimal)
	for _, line := range rows {
		k := productionPreparationMaterialKey{MaterialID: line.MaterialID, UnitID: line.UnitID}
		totals[k] = totals[k].Add(line.PurchasedQuantity)
	}
	return totals, nil
}

func (r *productionOrderRepo) evaluatePlanRemainder(ctx context.Context, c *ent.Client, tx *stdsql.Tx, item *ent.ProductionOrderItem, order *biz.ProductionOrderAggregate, review *productionplan.ProductionPlanReview, apply bool) error {
	target, err := decimal.NewFromString(review.TargetQuantity)
	if err != nil || !target.IsPositive() || review.OldQuantity != item.PlannedQuantity.String() {
		return biz.ErrProductionReviewStale
	}
	delta := target.Sub(item.PlannedQuantity)
	if !delta.IsZero() {
		if err := r.checkRevisedProductionQuantity(ctx, c, tx, item, target); err != nil {
			return err
		}
	}
	if review.RequirementID != 0 {
		if err := checkOrReplaceProductionMaterial(ctx, c, item.ID, review.RequirementID, review.ReplacementID, false); err != nil {
			return err
		}
		material, err := c.Material.Get(ctx, review.ReplacementID)
		if err != nil {
			return err
		}
		review.ReplacementName = material.Name
	}
	batches, err := c.ProductionWIPBatch.Query().Where(productionwipbatch.ProductionOrderItemID(item.ID)).Order(ent.Asc(productionwipbatch.FieldID)).All(ctx)
	if err != nil {
		return err
	}
	ids := make([]int, 0, len(batches))
	for _, batch := range batches {
		ids = append(ids, batch.ID)
	}
	if len(ids) == 0 {
		return biz.ErrProductionOrderFactSourceInvalid
	}
	if err := r.lockProductionWIPRows(ctx, tx, "production_wip_batches", ids); err != nil {
		return err
	}
	references, err := c.OutsourcingOrder.Query().Where(outsourcingorder.SourceWipBatchIDIn(ids...), outsourcingorder.LifecycleStatusNEQ(biz.OutsourcingOrderStatusCanceled)).All(ctx)
	if err != nil {
		return err
	}
	prepared := map[int]bool{}
	for _, v := range references {
		if v.SourceWipBatchID != nil {
			prepared[*v.SourceWipBatchID] = true
		}
	}
	first, err := c.ProductionOrderOperation.Query().Where(productionorderoperation.ProductionOrderItemID(item.ID)).Order(ent.Asc(productionorderoperation.FieldStepNo)).First(ctx)
	if err != nil {
		return err
	}
	// Only untouched leaf batches of the first operation are adjustable. Later
	// operations refer to the same physical pieces and must not be added twice.
	var free []*ent.ProductionWIPBatch
	available := decimal.Zero
	versions := make([][2]int, 0, len(batches))
	for _, v := range batches {
		versions = append(versions, [2]int{v.ID, v.Version})
		if v.ProductionOrderOperationID == first.ID && v.FlowType == biz.ProductionWIPFlowNormal && v.Status == biz.ProductionWIPStatusPlanned && v.ExecutionMode == nil && v.StartedAt == nil && !prepared[v.ID] {
			free = append(free, v)
			available = available.Add(v.Quantity)
		}
	}
	committed := item.PlannedQuantity.Sub(available)
	completed, err := productionOrderEffectiveCompletedQuantity(ctx, c, item)
	if err != nil {
		return err
	}
	if committed.IsNegative() || (!delta.IsZero() && (len(free) == 0 || target.LessThan(committed) || target.LessThan(completed))) {
		return biz.ErrProductionReviewCommitted
	}
	hasIssue := false
	for _, req := range order.MaterialRequirements {
		if req.ProductionOrderItemID == item.ID && req.IssuedQuantity.IsPositive() {
			hasIssue = true
		}
	}
	if len(batches) == 1 && available.Equal(item.PlannedQuantity) && !hasIssue {
		return biz.ErrProductionOrderInvalidState
	}
	review.CommittedQuantity = committed.String()
	review.CompletedQuantity = completed.String()
	review.RemainingQuantity = target.Sub(committed).String()
	purchased, err := purchasedForPlan(ctx, c, item)
	if err != nil {
		return err
	}
	needs, err := c.ProductionOrderMaterialRequirement.Query().Where(productionordermaterialrequirement.ProductionOrderItemID(item.ID)).Order(ent.Asc(productionordermaterialrequirement.FieldID)).All(ctx)
	if err != nil {
		return err
	}
	review.Materials = nil
	issued := map[int]decimal.Decimal{}
	for _, line := range order.MaterialRequirements {
		issued[line.ID] = line.IssuedQuantity
	}
	for _, row := range needs {
		effective := effectiveProductionRequirement(row)
		quantity := effective.PlannedQuantity
		if !delta.IsZero() {
			if err := validateProductionAmendmentDependencies(ctx, c, row, false); err != nil {
				return err
			}
			unit, err := c.Unit.Get(ctx, row.UnitID)
			if err != nil {
				return err
			}
			quantity, err = biz.RoundRequiredUnitQuantity(biz.MaterialPartUsage(target, row.UnitQuantitySnapshot, row.LossRateSnapshot), unit.Precision)
			if err != nil {
				return err
			}
		}
		drafts, err := c.ProductionFact.Query().Where(productionMaterialPlanIssuePredicates(row)...).Where(productionfact.Status(biz.OperationalFactStatusDraft)).All(ctx)
		if err != nil {
			return err
		}
		reserved := decimal.Zero
		for _, draft := range drafts {
			reserved = reserved.Add(draft.Quantity)
		}
		if !delta.IsZero() && quantity.LessThan(issued[row.ID].Add(reserved)) {
			return biz.ErrProductionOrderPlanBelowIssue
		}
		line := productionplan.ReviewedMaterial{RequirementID: row.ID, MaterialID: effective.MaterialID, MaterialName: effective.MaterialNameSnapshot, UnitName: row.UnitNameSnapshot, Issued: issued[row.ID].String(), Reserved: reserved.String(), Required: quantity.String(), Remaining: decimal.Max(decimal.Zero, quantity.Sub(issued[row.ID])).String()}
		if purchased != nil {
			amount := purchased[productionPreparationMaterialKey{MaterialID: effective.MaterialID, UnitID: row.UnitID}].String()
			line.Ordered = &amount
		}
		review.Materials = append(review.Materials, line)
	}
	original := review.Basis
	review.Basis = ""
	snapshot, err := json.Marshal([]any{review, versions})
	if err != nil {
		return err
	}
	review.Basis = fmt.Sprintf("%x", sha256.Sum256(snapshot))
	if !apply {
		return nil
	}
	if original != review.Basis {
		return biz.ErrProductionReviewStale
	}
	if !delta.IsZero() {
		// The newest untouched leaves absorb reductions first. Exhausted leaves
		// remain in the lineage cancelled, never at zero quantity.
		for i := len(free) - 1; i >= 0 && !delta.IsZero(); i-- {
			v := free[i]
			next := v.Quantity.Add(delta)
			u := c.ProductionWIPBatch.UpdateOneID(v.ID).Where(productionwipbatch.Version(v.Version)).AddVersion(1)
			if next.IsPositive() {
				u.SetQuantity(next)
				delta = decimal.Zero
			} else {
				u.SetStatus(biz.ProductionWIPStatusCancelled)
				delta = next
			}
			if _, err := u.Save(ctx); err != nil {
				return err
			}
		}
		if !delta.IsZero() {
			return biz.ErrProductionReviewCommitted
		}
		for i, row := range needs {
			demand, err := decimal.NewFromString(review.Materials[i].Required)
			if err != nil {
				return err
			}
			if err := setRevisedDemand(ctx, c, row, demand); err != nil {
				return err
			}
		}
		if _, err := c.ProductionOrderItem.UpdateOneID(item.ID).SetPlannedQuantity(target).Save(ctx); err != nil {
			return err
		}
	}
	if review.RequirementID > 0 {
		return replaceProductionLineMaterial(ctx, c, item.ID, review.RequirementID, review.ReplacementID)
	}
	return nil
}
