package data

import (
	"context"
	"fmt"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/productionexceptiondecision"
	"server/internal/data/model/ent/productionfact"
)

type costAcceptance struct {
	at     time.Time
	source string
}

// 工序费用归入最后一道有效检验通过或让步实际执行的月份。回货只证明已接收实物。
func costBatchAcceptance(b *ent.ProductionWIPBatch, concessions map[int]*ent.ProductionExceptionDecision) (costAcceptance, bool) {
	op := b.Edges.ProductionOrderOperation
	if b.Status != biz.ProductionWIPStatusAccepted || op == nil || b.CompletedAt == nil || b.CompletedAt.IsZero() {
		return costAcceptance{}, false
	}
	gates := effectiveProductionGates(op)
	evidence := costAcceptance{at: *b.CompletedAt, source: b.BatchNo + " 免检完工"}
	active := map[string]*ent.QualityInspection{}
	for _, q := range b.Edges.QualityInspections {
		if q.Status == biz.QualityInspectionStatusCancelled || q.SupersededAt != nil {
			continue
		}
		if validateProductionWIPQualityInspectionRow(q, b) != nil {
			return costAcceptance{}, false
		}
		gate := *q.GateCode
		if active[gate] != nil || biz.ValidateProductionWIPQualityDecision(biz.ProductionWIPQualityDecision{GateCode: gate, Status: q.Status, Result: q.Result}) != nil {
			return costAcceptance{}, false
		}
		if gate == historicalNeedleGate && q.Status == biz.QualityInspectionStatusPassed {
			continue
		}
		active[gate] = q
	}
	if len(active) != len(gates) {
		return costAcceptance{}, false
	}
	for _, gate := range gates {
		q := active[gate]
		if q == nil || q.InspectedAt == nil || q.InspectedAt.Before(evidence.at) {
			return costAcceptance{}, false
		}
		switch q.Status {
		case biz.QualityInspectionStatusPassed:
			evidence = costAcceptance{at: *q.InspectedAt, source: b.BatchNo + " 检验通过"}
		case biz.QualityInspectionStatusRejected:
			d := concessions[q.ID]
			if d == nil || d.ProductionWipBatchID == nil || *d.ProductionWipBatchID != b.ID || d.ProductionOrderItemID != b.ProductionOrderItemID ||
				d.ApprovedQuantity == nil || !d.ApprovedQuantity.Equal(b.Quantity) || d.ExecutedAt == nil || d.ExecutedAt.Before(*q.InspectedAt) {
				return costAcceptance{}, false
			}
			evidence = costAcceptance{at: *d.ExecutedAt, source: b.BatchNo + " 让步执行 " + d.DecisionNo}
		default:
			return costAcceptance{}, false
		}
	}
	return evidence, true
}

// 异常凭据仅供对照。整批报废和成品返工的数量不能直接当作某种材料的耗用量。
func costExceptionEvidence(ctx context.Context, c *ent.Client, a *biz.ProductionOrderAggregate, from, to time.Time, result *biz.ProductionCost) (map[int]*ent.ProductionExceptionDecision, error) {
	decisions, err := c.ProductionExceptionDecision.Query().Where(
		productionexceptiondecision.ProductionOrderID(a.Order.ID), productionexceptiondecision.Status(biz.ProductionExceptionApproved),
		productionexceptiondecision.ExecutionStatus(biz.ProductionExceptionExecutionApplied),
	).All(ctx)
	if err != nil {
		return nil, err
	}
	labels := map[string]string{biz.ProductionExceptionScrap: "报废", biz.ProductionExceptionWIPConcession: "让步", biz.ProductionExceptionReworkOriginal: "原厂返工", biz.ProductionExceptionReworkSwitch: "换厂返工", biz.ProductionExceptionRemake: "补制"}
	lines := map[int]string{}
	ids := []int{}
	for _, item := range a.Items {
		ids = append(ids, item.ID)
		lines[item.ID] = fmt.Sprintf("第%d行", item.LineNo)
	}
	concessions := map[int]*ent.ProductionExceptionDecision{}
	for _, d := range decisions {
		if d.DecisionType == biz.ProductionExceptionWIPConcession && d.QualityInspectionID != nil {
			concessions[*d.QualityInspectionID] = d
		}
		if d.ExecutedAt == nil || d.ExecutedAt.Before(from) || !d.ExecutedAt.Before(to) || d.ApprovedQuantity == nil || labels[d.DecisionType] == "" {
			continue
		}
		result.Exceptions = append(result.Exceptions, fmt.Sprintf("%s · %s · %s %s · 数量 %s · %s", d.ExecutedAt.In(from.Location()).Format("2006-01-02"), lines[d.ProductionOrderItemID], labels[d.DecisionType], d.DecisionNo, d.ApprovedQuantity.String(), d.Reason))
	}
	if len(ids) == 0 {
		return concessions, nil
	}
	rows, err := c.ProductionFact.Query().Where(productionfact.FactType(biz.ProductionFactRework), productionfact.SourceType(biz.ProductionFactSourceType), productionfact.SourceLineIDIn(ids...), productionfact.Status(biz.OperationalFactStatusPosted), productionfact.OccurredAtGTE(from), productionfact.OccurredAtLT(to)).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		result.Exceptions = append(result.Exceptions, fmt.Sprintf("%s · %s · 成品返工 %s · 数量 %s · %s", r.OccurredAt.In(from.Location()).Format("2006-01-02"), lines[*r.SourceLineID], r.FactNo, r.Quantity.String(), optionalStringValueOrEmpty(r.Note)))
	}
	return concessions, nil
}
