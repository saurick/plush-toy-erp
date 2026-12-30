package data

import (
	"io"
	"strings"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent/qualityinspection"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

func TestProductionCostOutsourcingGateMonth(t *testing.T) {
	f := openProductionWIPQualityTestFixture(t, "cost_stage")
	ctx := f.ctx
	gates := []string{biz.ProductionWIPQualityGateFinishedGoods, biz.ProductionWIPQualityGateSampling}
	v := f.createWaitingBatch(t, "COST", gates)
	f.client.ProductionWIPBatch.UpdateOneID(v.batch.ID).SetExecutionMode(biz.ProductionWIPExecutionOutsourced).SaveX(ctx)
	supplier := f.client.Supplier.Create().SetCode("EX-COST").SetName("成品加工厂").SetSupplierType("outsourcing").SaveX(ctx)
	order := f.client.OutsourcingOrder.Create().SetOutsourcingOrderNo("OUT-COST").SetSupplierID(supplier.ID).SetOrderDate(time.Now()).SetCurrency(biz.FinanceCurrencyCNY).SetLifecycleStatus(biz.OutsourcingOrderStatusConfirmed).SaveX(ctx)
	item := f.client.OutsourcingOrderItem.Create().SetOutsourcingOrderID(order.ID).SetLineNo(1).SetSubjectType(biz.OutsourcingOrderSubjectProduct).SetProductID(f.productID).SetProcessID(v.operation.ProcessID).SetUnitID(f.unitID).SetOutsourcingQuantity(v.batch.Quantity).SetUnitPrice(decimal.NewFromInt(3)).SetAmount(decimal.NewFromInt(36)).SetLineStatus(biz.OutsourcingOrderItemStatusOpen).SaveX(ctx)
	f.client.ProductionWIPOutsourcingAllocation.Create().SetProductionWipBatchID(v.batch.ID).SetOutsourcingOrderItemID(item.ID).SetSubjectType(item.SubjectType).SetAllocatedQuantity(v.batch.Quantity).SetUnitID(f.unitID).SetCreatedBy(f.actorID).SaveX(ctx)
	month, next, _ := biz.CostMonth(v.batch.CompletedAt.In(time.FixedZone("CST", 28800)).Format("2006-01"))
	a := &biz.ProductionOrderAggregate{Order: &biz.ProductionOrder{ID: v.order.ID}, Items: []*biz.ProductionOrderItem{{ID: v.item.ID, LineNo: 1}}}
	preview := func(period time.Time, frozen ...biz.ProductionCost) biz.ProductionCost {
		t.Helper()
		var r biz.ProductionCost
		if err := loadCostMaterials(ctx, f.client, a, period, period.AddDate(0, 1, 0), frozen, &r); err != nil {
			t.Fatal(err)
		}
		if len(r.Problems) > 0 {
			t.Fatal(r.Problems)
		}
		return r
	}
	for i, gate := range gates {
		row := f.client.QualityInspection.Query().Where(qualityinspection.ProductionWipBatchID(v.batch.ID), qualityinspection.GateCode(gate)).OnlyX(ctx)
		if _, err := f.uc.SubmitQualityInspection(ctx, row.ID); err != nil {
			t.Fatal(err)
		}
		d := approximateQualityInspectionDecision(row.ID, biz.QualityInspectionResultPass)
		d.InspectedAt = *v.batch.CompletedAt
		if i == 1 {
			d.InspectedAt = next
		}
		if _, err := f.uc.PassQualityInspection(ctx, d); err != nil {
			t.Fatal(err)
		}
		if p := preview(month); !p.Outsourced.IsZero() || len(p.Contracts) > 0 {
			t.Fatalf("fee counted in return month: %+v", p)
		}
	}
	accepted := preview(next, biz.ProductionCost{Period: month.Format("2006-01")})
	if accepted.Outsourced.String() != "36" || len(accepted.Contracts) != 1 || !strings.Contains(accepted.Contracts[0], next.Format("2006-01-02")) || !strings.Contains(accepted.Contracts[0], "OUT-COST") {
		t.Fatalf("acceptance: %+v", accepted)
	}
	if p := preview(next.AddDate(0, 1, 0), accepted); !p.Outsourced.IsZero() {
		t.Fatalf("fee duplicated: %+v", p)
	}
	// 旧口径已在收回月计费。验收月承接冲减，累计金额保持一次。
	old := biz.ProductionCost{Period: month.Format("2006-01"), Outsourced: decimal.NewFromInt(36)}
	if p := preview(next, old); !p.Outsourced.IsZero() || len(p.Contracts) != 2 {
		t.Fatalf("prior correction: %+v", p)
	}
	batch := f.client.ProductionWIPBatch.Query().WithProductionOrderOperation().WithQualityInspections().OnlyX(ctx)
	batch.Edges.QualityInspections = nil
	if _, ok := costBatchAcceptance(batch, nil); ok {
		t.Fatal("missing inspections treated as accepted")
	}
	batch.Edges.ProductionOrderOperation.RequiredQualityGates = nil
	if e, ok := costBatchAcceptance(batch, nil); !ok || !e.at.Equal(*v.batch.CompletedAt) {
		t.Fatal("no gate completion date")
	}
}

func TestProductionCostExceptionEvidence(t *testing.T) {
	for _, kind := range []string{biz.ProductionExceptionScrap, biz.ProductionExceptionWIPConcession} {
		t.Run(kind, func(t *testing.T) {
			f := openProductionWIPQualityTestFixture(t, "cost_exception_"+kind)
			ctx := f.ctx
			v := f.createWaitingBatch(t, "COST-"+kind, []string{biz.ProductionWIPQualityGateFinishedGoods})
			repo := NewOperationalFactRepo(f.data, log.NewStdLogger(io.Discard))
			uc := biz.NewOperationalFactUsecase(repo)
			if _, err := f.uc.SubmitQualityInspection(ctx, v.inspection.ID); err != nil {
				t.Fatal(err)
			}
			if _, err := f.uc.RejectQualityInspection(ctx, approximateQualityInspectionDecision(v.inspection.ID, biz.QualityInspectionResultReject)); err != nil {
				t.Fatal(err)
			}
			d, err := uc.SubmitProductionException(ctx, &biz.ProductionExceptionSubmit{DecisionNo: "EX-COST", DecisionType: kind, ProductionOrderID: v.order.ID, ProductionOrderItemID: v.item.ID, ProductionWIPBatchID: &v.batch.ID, QualityInspectionID: &v.inspection.ID, RequestedQuantity: v.batch.Quantity, Reason: "复核处置", RequestedBy: f.actorID, IdempotencyKey: "cost-ex"})
			if err != nil {
				t.Fatal(err)
			}
			approver := f.client.AdminUser.Create().SetUsername("cost-approver").SetPasswordHash("test").SaveX(ctx)
			approved, err := repo.decideProductionException(ctx, &biz.ProductionExceptionMutation{ID: d.ID, ExpectedVersion: d.Version, ActorID: approver.ID, Reason: "批准处置"}, biz.ProductionExceptionApproved, nil, nil)
			if err != nil {
				t.Fatal(err)
			}
			from := v.batch.CompletedAt.Add(-time.Hour)
			a := &biz.ProductionOrderAggregate{Order: &biz.ProductionOrder{ID: v.order.ID}, Items: []*biz.ProductionOrderItem{{ID: v.item.ID, LineNo: 1}}}
			var result biz.ProductionCost
			if c, err := costExceptionEvidence(ctx, f.client, a, from, from.AddDate(0, 1, 0), &result); err != nil || len(c) > 0 || len(result.Exceptions) > 0 {
				t.Fatalf("unexecuted approval: %+v %v", result, err)
			}
			if _, err := repo.executeProductionException(ctx, &biz.ProductionExceptionMutation{ID: d.ID, ExpectedVersion: approved.Version, ActorID: f.actorID, Reason: "执行处置"}, nil, nil); err != nil {
				t.Fatal(err)
			}
			c, err := costExceptionEvidence(ctx, f.client, a, from, from.AddDate(0, 1, 0), &result)
			if err != nil || len(result.Exceptions) != 1 || !strings.Contains(result.Exceptions[0], "EX-COST") {
				t.Fatalf("missing execution: %+v %v", result, err)
			}
			if kind == biz.ProductionExceptionWIPConcession {
				b := f.client.ProductionWIPBatch.Query().WithProductionOrderOperation().WithQualityInspections().OnlyX(ctx)
				e, ok := costBatchAcceptance(b, c)
				if !ok || !e.at.Equal(*c[v.inspection.ID].ExecutedAt) {
					t.Fatal("wrong concession date")
				}
				if _, ok := costBatchAcceptance(b, nil); ok {
					t.Fatal("rejection without effective concession")
				}
			}
		})
	}
}

func TestProductionCostReworkEvidence(t *testing.T) {
	ctx := t.Context()
	f := openProductionOrderRepoTest(t, "cost_rework")
	facts := biz.NewOperationalFactUsecase(NewOperationalFactRepo(f.data, log.NewStdLogger(io.Discard)))
	warehouse := createTestProductWarehouse(t, ctx, f.client, "COST-REWORK-WH")
	flow := releaseProductionWIPRoute(t, ctx, f, "MO-COST-REWORK", 10, false)
	flow, batch := acceptProductionHandworkBatchForReworkTest(t, ctx, f.client, f.uc, f.actorID, flow, "cost-rework")
	lot := "COST-RW"
	draft, err := facts.CreateProductionCompletionFromOrder(ctx, &biz.ProductionCompletionFromOrderCreate{
		FactNo: "PF-COST-IN", ProductionOrderID: flow.ProductionOrderID, ProductionOrderItemID: batch.ProductionOrderItemID, ProductionWIPBatchID: batch.ID,
		WarehouseID: warehouse.ID, NewLotNo: &lot, Quantity: decimal.NewFromInt(6), IdempotencyKey: "cost-in",
	})
	if err != nil {
		t.Fatal(err)
	}
	completion, err := facts.PostProductionFact(ctx, operationalFactStatusMutation(draft.ID, draft.Version, f.actorID, ""))
	if err != nil {
		t.Fatal(err)
	}
	rw, err := facts.CreateProductionReworkFromCompletion(ctx, &biz.ProductionReworkFromCompletionCreate{
		FactNo: "PF-COST-RW", SourceCompletionFactID: completion.ID, Quantity: decimal.NewFromInt(3), Reason: "抽检返工", IdempotencyKey: "cost-rw",
	})
	if err != nil {
		t.Fatal(err)
	}
	a, err := f.uc.Get(ctx, flow.ProductionOrderID)
	if err != nil {
		t.Fatal(err)
	}
	read := func(start time.Time) []string {
		t.Helper()
		var c biz.ProductionCost
		if _, err := costExceptionEvidence(ctx, f.client, a, start, start.AddDate(0, 1, 0), &c); err != nil {
			t.Fatal(err)
		}
		return c.Exceptions
	}
	if len(read(rw.OccurredAt)) != 0 {
		t.Fatal("draft rework counted")
	}
	rw = verifyReworkForTest(t, ctx, facts, rw, f.actorID)
	posted, err := facts.PostProductionFact(ctx, operationalFactStatusMutation(rw.ID, rw.Version, f.actorID, ""))
	if err != nil {
		t.Fatal(err)
	}
	if got := read(posted.OccurredAt); len(got) != 1 || !strings.Contains(got[0], "PF-COST-RW") || !strings.Contains(got[0], "抽检返工") {
		t.Fatalf("missing rework: %v", got)
	}
	if len(read(posted.OccurredAt.AddDate(0, 1, 0))) != 0 {
		t.Fatal("prior rework counted twice")
	}
}
