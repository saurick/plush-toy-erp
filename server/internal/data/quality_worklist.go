package data

import (
	"context"
	"entgo.io/ent/dialect/sql"
	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/adminuser"
	"server/internal/data/model/ent/outsourcingfact"
	"server/internal/data/model/ent/predicate"
	"server/internal/data/model/ent/purchasereceipt"
	qi "server/internal/data/model/ent/qualityinspection"
	"strings"
)

func qualityGroupPredicate(groups []string) predicate.QualityInspection {
	var matches []predicate.QualityInspection
	for _, group := range groups {
		var source, kind, subject string
		switch group {
		case biz.QualityInspectionTypeIncoming:
			source, kind, subject = biz.QualityInspectionSourcePurchaseReceipt, group, biz.QualityInspectionSubjectMaterial
		case biz.QualityInspectionTypeOutsourcingReturn:
			source, kind, subject = biz.QualityInspectionSourceOutsourcingFact, group, biz.QualityInspectionSubjectProduct
		case biz.QualityInspectionTypeFinishedGoods:
			source, kind, subject = biz.QualityInspectionSourceShipment, group, biz.QualityInspectionSubjectProduct
		case biz.QualityGroupProcess, biz.QualityGroupFinal:
			source, kind, subject = biz.QualityInspectionSourceProductionWIP, biz.QualityInspectionTypeProductionStage, biz.QualityInspectionSubjectWIP
		default:
			continue
		}
		match := qi.And(qi.SourceType(source), qi.InspectionType(kind), qi.SubjectType(subject))
		switch group {
		case biz.QualityGroupProcess:
			match = qi.And(match, qi.GateCodeIn(biz.ProductionWIPQualityGateCutPiece, biz.ProductionWIPQualityGateShell))
		case biz.QualityGroupFinal:
			match = qi.And(match, qi.GateCodeIn(biz.ProductionWIPQualityGateFinishedGoods, biz.ProductionWIPQualityGateSampling, biz.ProductionWIPQualityGateCustomerAcceptance, historicalNeedleGate))
		}
		matches = append(matches, match)
	}
	if len(matches) == 0 {
		return qi.IDIn()
	}
	return qi.Or(matches...)
}

func qualityPendingFirst(s *sql.Selector) {
	s.OrderExpr(sql.ExprFunc(func(b *sql.Builder) {
		b.WriteString("CASE WHEN ").Ident(s.C("status")).WriteString(" IN (").Arg(biz.QualityInspectionStatusDraft).Comma().Arg(biz.QualityInspectionStatusSubmitted).WriteString(") THEN 0 ELSE 1 END")
	}))
}

// Badges describe the current queues, independent of filters on a single tab.
func (r *inventoryRepo) QualityWorklistPending(ctx context.Context, groups []string) (map[string]int, error) {
	var rows []struct {
		InspectionType string  `json:"inspection_type"`
		GateCode       *string `json:"gate_code"`
		Count          int     `json:"count"`
	}
	err := r.qualityInspectionListQuery(ctx, biz.QualityInspectionFilter{WorklistGroups: groups}).
		Where(qi.StatusIn(biz.QualityInspectionStatusDraft, biz.QualityInspectionStatusSubmitted)).
		GroupBy(qi.FieldInspectionType, qi.FieldGateCode).Aggregate(ent.Count()).Scan(ctx, &rows)
	if err != nil {
		return nil, err
	}
	counts := map[string]int{biz.QualityGroupAll: 0}
	for _, group := range groups {
		counts[group] = 0
	}
	for _, row := range rows {
		group := biz.QualityWorklistGroup(row.InspectionType, optionalStringValueOrEmpty(row.GateCode))
		counts[group] += row.Count
		counts[biz.QualityGroupAll] += row.Count
	}
	return counts, nil
}

func qualitySupplierPredicate(id int) predicate.QualityInspection {
	return qi.Or(qi.HasPurchaseReceiptWith(purchasereceipt.SupplierID(id)),
		qi.And(qi.SourceType(biz.QualityInspectionSourceOutsourcingFact), func(s *sql.Selector) {
			facts := sql.Table(outsourcingfact.Table)
			s.Where(sql.In(s.C(qi.FieldSourceID), sql.Select(facts.C(outsourcingfact.FieldID)).From(facts).Where(sql.EQ(facts.C(outsourcingfact.FieldSupplierID), id))))
		}))
}

// Search only the inspector text already visible on the inspection.
func qualityInspectorPredicate(keyword string) predicate.QualityInspection {
	return func(s *sql.Selector) {
		a := sql.Table(adminuser.Table)
		names := sql.Select(a.C(adminuser.FieldID)).From(a).Where(sql.P(func(b *sql.Builder) {
			b.WriteString("LOWER(COALESCE(NULLIF(TRIM(").Ident(a.C(adminuser.FieldDisplayName)).WriteString("),''),").Ident(a.C(adminuser.FieldUsername)).WriteString(")) LIKE LOWER(").Arg("%" + strings.NewReplacer("!", "!!", "%", "!%", "_", "!_").Replace(keyword) + "%").WriteString(") ESCAPE '!'")
		}))
		s.Where(sql.In(s.C(qi.FieldInspectorID), names))
	}
}
