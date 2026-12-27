package data

import (
	"context"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/outsourcingfact"
	"server/internal/data/model/ent/outsourcingorder"
	"server/internal/data/model/ent/outsourcingorderitem"
	"server/internal/data/model/ent/outsourcingreturndisposition"
	"server/internal/data/model/ent/productionwipoutsourcingallocation"
	"server/internal/data/model/ent/qualityinspection"

	"github.com/shopspring/decimal"
)

// Effective receipts retain the original receipt and deduct only posted returns.
// Draft/cancelled dispositions never release replacement capacity.
func outsourcingFactEffectiveQuantities(ctx context.Context, client *ent.Client, facts []*ent.OutsourcingFact) (map[int]decimal.Decimal, error) {
	totals := map[int]decimal.Decimal{}
	ids := []int{}
	for _, fact := range facts {
		totals[fact.ID] = fact.Quantity
		if fact.FactType == biz.OutsourcingFactReturnReceipt {
			ids = append(ids, fact.ID)
		}
	}
	if len(ids) == 0 {
		return totals, nil
	}
	rows, err := client.OutsourcingReturnDisposition.Query().Where(
		outsourcingreturndisposition.OutsourcingReturnFactIDIn(ids...),
		outsourcingreturndisposition.DispositionType(biz.OutsourcingDispositionReturnToVendor),
		outsourcingreturndisposition.Status(biz.OutsourcingDispositionPosted),
	).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		totals[row.OutsourcingReturnFactID] = totals[row.OutsourcingReturnFactID].Sub(row.Quantity)
	}
	return totals, nil
}

// 普通回货按净量结算。已送检的批次须有结论，拒收数量全部处置后再核对补回量。
// 仅在正常关闭时检查，不改变履约数量、短结或历史冲正的口径。
func requireOutsourcingReturnDecisions(ctx context.Context, client *ent.Client, orderID int) error {
	facts, err := client.OutsourcingFact.Query().Where(
		outsourcingfact.SourceType(biz.OutsourcingOrderSourceType), outsourcingfact.SourceID(orderID),
		outsourcingfact.FactType(biz.OutsourcingFactReturnReceipt), outsourcingfact.Status(biz.OperationalFactStatusPosted),
	).Select(outsourcingfact.FieldID, outsourcingfact.FieldQuantity).All(ctx)
	if err != nil || len(facts) == 0 {
		return err
	}
	ids := make([]int, 0, len(facts))
	quantities := make(map[int]decimal.Decimal, len(facts))
	for _, fact := range facts {
		ids = append(ids, fact.ID)
		quantities[fact.ID] = fact.Quantity
	}
	inspections, err := client.QualityInspection.Query().Where(
		qualityinspection.SourceType(biz.QualityInspectionSourceOutsourcingFact), qualityinspection.SourceIDIn(ids...),
		qualityinspection.SupersededAtIsNil(), qualityinspection.StatusNotIn(biz.QualityInspectionStatusCancelled, biz.QualityInspectionStatusPassed),
	).All(ctx)
	if err != nil || len(inspections) == 0 {
		return err
	}
	remaining := make(map[int]decimal.Decimal, len(inspections))
	for _, inspection := range inspections {
		if inspection.Status != biz.QualityInspectionStatusRejected {
			return biz.ErrOutsourcingOrderFactDependency
		}
		remaining[inspection.ID] = quantities[*inspection.SourceID]
	}
	rows, err := client.OutsourcingReturnDisposition.Query().Where(
		outsourcingreturndisposition.OutsourcingReturnFactIDIn(ids...),
		outsourcingreturndisposition.StatusNEQ(biz.OutsourcingDispositionCancelled),
	).All(ctx)
	if err != nil {
		return err
	}
	for _, row := range rows {
		if row.Status != biz.OutsourcingDispositionPosted {
			return biz.ErrOutsourcingOrderFactDependency
		}
		if value, ok := remaining[row.QualityInspectionID]; ok {
			remaining[row.QualityInspectionID] = value.Sub(row.Quantity)
		}
	}
	for _, value := range remaining {
		if !value.IsZero() {
			return biz.ErrOutsourcingOrderFactDependency
		}
	}
	return nil
}

// Stage work settles against its accepted WIP allocation. Ordinary receipts
// settle against inventory facts, net of returns to the vendor. These paths
// never manufacture one another's facts.
func outsourcingOrderSettledQuantities(ctx context.Context, client *ent.Client, orderID int, items []*ent.OutsourcingOrderItem) (map[int]decimal.Decimal, error) {
	totals := map[int]decimal.Decimal{}
	materialLines := map[int]bool{}
	ids := []int{}
	for _, item := range items {
		if item.SubjectType == biz.OutsourcingOrderSubjectMaterial {
			materialLines[item.ID] = true
		}
		ids = append(ids, item.ID)
	}
	if len(ids) == 0 {
		return totals, nil
	}
	allocations, err := client.ProductionWIPOutsourcingAllocation.Query().Where(productionwipoutsourcingallocation.OutsourcingOrderItemIDIn(ids...)).WithProductionWipBatch().All(ctx)
	if err != nil {
		return nil, err
	}
	stageLines := map[int]*ent.ProductionWIPOutsourcingAllocation{}
	for _, allocation := range allocations {
		stageLines[allocation.OutsourcingOrderItemID] = allocation
		if allocation.SubjectType == biz.OutsourcingOrderSubjectProduct && allocation.Edges.ProductionWipBatch.Status == biz.ProductionWIPStatusAccepted {
			totals[allocation.OutsourcingOrderItemID] = allocation.AllocatedQuantity
		}
	}
	facts, err := client.OutsourcingFact.Query().Where(outsourcingfact.SourceType(biz.OutsourcingOrderSourceType), outsourcingfact.SourceID(orderID), outsourcingfact.SourceLineIDIn(ids...), outsourcingfact.Status(biz.OperationalFactStatusPosted), outsourcingfact.FactTypeIn(biz.OutsourcingFactReturnReceipt, biz.OutsourcingFactMaterialIssue)).All(ctx)
	if err != nil {
		return nil, err
	}
	effective, err := outsourcingFactEffectiveQuantities(ctx, client, facts)
	if err != nil {
		return nil, err
	}
	// 普通混合合同的材料只核对实发；纯材料合同不能单凭发料结清。
	// 工序合同即使还未分配批次，也不能提前用普通发料替代工序验收。
	ordinaryMixed := false
	if len(materialLines) > 0 && len(stageLines) == 0 {
		ordinaryMixed, err = client.OutsourcingOrder.Query().Where(
			outsourcingorder.ID(orderID),
			outsourcingorder.Not(stageOutsourcingOrder()),
			outsourcingorder.HasItemsWith(outsourcingorderitem.SubjectType(biz.OutsourcingOrderSubjectProduct), outsourcingorderitem.LineStatusNEQ(biz.OutsourcingOrderItemStatusCanceled)),
		).Exist(ctx)
		if err != nil {
			return nil, err
		}
	}
	for _, fact := range facts {
		lineID := *fact.SourceLineID
		allocation := stageLines[lineID]
		mixedMaterial := ordinaryMixed && materialLines[lineID]
		switch {
		case allocation == nil && fact.FactType == biz.OutsourcingFactReturnReceipt && !mixedMaterial:
			totals[lineID] = totals[lineID].Add(effective[fact.ID])
		case fact.FactType == biz.OutsourcingFactMaterialIssue:
			if mixedMaterial || (allocation != nil && allocation.SubjectType == biz.OutsourcingOrderSubjectMaterial && allocation.Edges.ProductionWipBatch.Status == biz.ProductionWIPStatusAccepted) {
				totals[lineID] = totals[lineID].Add(fact.Quantity)
			}
		}
	}
	return totals, nil
}
