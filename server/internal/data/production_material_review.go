package data

import (
	"context"
	"errors"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/productionexceptiondecision"
	"server/internal/data/model/ent/productionfact"
	"server/internal/data/model/ent/productionwipbatch"

	"github.com/shopspring/decimal"
)

var _ biz.ProductionMaterialReviewRepo = (*productionOrderRepo)(nil)

func (r *productionOrderRepo) GetProductionMaterialReview(ctx context.Context, id int, scope biz.WarehouseDataScope) (*biz.ProductionOrderAggregate, []biz.ProductionMaterialReview, error) {
	read, err := beginClientReadSnapshot(ctx, r.data)
	if err != nil {
		return nil, nil, err
	}
	defer read.Rollback()
	order, err := loadProductionOrderAggregate(ctx, read.client, id)
	if err != nil {
		return nil, nil, err
	}
	if order.Order.Status != biz.ProductionOrderStatusReleased && order.Order.Status != biz.ProductionOrderStatusClosed {
		return nil, nil, biz.ErrProductionOrderInvalidState
	}
	rows := []biz.ProductionMaterialReview{}
	if order.MaterialRequirementsState == biz.ProductionOrderMaterialRequirementsReady {
		rows, err = readProductionMaterialReview(ctx, read.client, order, scope)
		if err != nil {
			return nil, nil, err
		}
	}
	if err := read.Commit(); err != nil {
		return nil, nil, err
	}
	return order, rows, nil
}

// 用料与退仓必须来自同一快照。已领含正常委外发料，退仓只扣确切原领料的有效退量，不改变可领额度。
func readProductionMaterialReview(ctx context.Context, c *ent.Client, a *biz.ProductionOrderAggregate, scope biz.WarehouseDataScope) ([]biz.ProductionMaterialReview, error) {
	id := a.Order.ID
	batches, err := c.ProductionWIPBatch.Query().Where(productionwipbatch.ProductionOrderID(id)).WithProductionOrderOperation().All(ctx)
	if err != nil {
		return nil, err
	}
	byItem := map[int][]*ent.ProductionWIPBatch{}
	for _, b := range batches {
		byItem[b.ProductionOrderItemID] = append(byItem[b.ProductionOrderItemID], b)
	}
	pending, err := c.ProductionExceptionDecision.Query().Where(
		productionexceptiondecision.ProductionOrderID(id), productionexceptiondecision.DecisionType(biz.ProductionExceptionRemake),
		productionexceptiondecision.StatusIn(biz.ProductionExceptionSubmitted, biz.ProductionExceptionApproved),
		productionexceptiondecision.ExecutionStatus(biz.ProductionExceptionExecutionPending)).All(ctx)
	if err != nil {
		return nil, err
	}
	ready := map[int]bool{}
	for _, item := range a.Items {
		err := checkProductionHandworkOutput(id, item.ID, item.PlannedQuantity, byItem[item.ID])
		if err != nil && !errors.Is(err, biz.ErrProductionMaterialReturnNotReady) {
			return nil, err
		}
		ready[item.ID] = err == nil
	}
	for _, p := range pending {
		ready[p.ProductionOrderItemID] = false
	}
	issues, err := c.ProductionFact.Query().Where(productionfact.SourceType(biz.ProductionOrderSourceType), productionfact.SourceID(id),
		productionfact.FactType(biz.ProductionFactMaterialIssue), productionfact.Status(biz.OperationalFactStatusPosted)).Order(ent.Asc(productionfact.FieldID)).All(ctx)
	if err != nil {
		return nil, err
	}
	rows := make([]biz.ProductionMaterialReview, len(a.MaterialRequirements))
	byReq := map[int]*biz.ProductionMaterialReview{}
	for i, r := range a.MaterialRequirements {
		rows[i].RequirementID = r.ID
		byReq[r.ID] = &rows[i]
	}
	addEntry := func(row *biz.ProductionMaterialReview, f *ent.ProductionFact) {
		if scope.Allows(f.WarehouseID) {
			row.Entries = append(row.Entries, biz.MaterialReviewEntry{FactNo: f.FactNo, FactType: f.FactType, Quantity: f.Quantity, OccurredAt: f.OccurredAt.Unix()})
		}
	}
	ids := make([]int, 0, len(issues))
	byID := map[int]*ent.ProductionFact{}
	for _, f := range issues {
		if f.SourceLineID == nil || byReq[*f.SourceLineID] == nil {
			return nil, biz.ErrProductionOrderMaterialRequirementInvalid
		}
		ids = append(ids, f.ID)
		byID[f.ID] = f
		addEntry(byReq[*f.SourceLineID], f)
	}
	if len(ids) > 0 {
		returns, err := c.ProductionFact.Query().Where(productionfact.FactType(biz.ProductionFactMaterialReturn), productionfact.SourceType(biz.ProductionFactSourceType), productionfact.SourceIDIn(ids...), productionfact.Status(biz.OperationalFactStatusPosted)).Order(ent.Asc(productionfact.FieldID)).All(ctx)
		if err != nil {
			return nil, err
		}
		perIssue := map[int]decimal.Decimal{}
		for _, f := range returns {
			issue := byID[*f.SourceID]
			if issue == nil || !matchesProductionMaterialReturnIssue(f, issue) || f.SourceLineID == nil || *f.SourceLineID != *issue.SourceLineID {
				return nil, biz.ErrProductionMaterialReturnSource
			}
			perIssue[issue.ID] = perIssue[issue.ID].Add(f.Quantity)
			if perIssue[issue.ID].GreaterThan(issue.Quantity) {
				return nil, biz.ErrProductionMaterialReturnQuantity
			}
			row := byReq[*f.SourceLineID]
			row.Returned = row.Returned.Add(f.Quantity)
			addEntry(row, f)
		}
	}
	for i, r := range a.MaterialRequirements {
		row := &rows[i]
		row.Net = r.IssuedQuantity.Sub(row.Returned)
		if ready[r.ProductionOrderItemID] {
			diff := row.Net.Sub(r.PlannedQuantity)
			row.Difference = &diff
		}
	}
	return rows, nil
}
