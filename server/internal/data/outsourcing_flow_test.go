package data

import (
	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
	"io"
	"server/internal/biz"
	"testing"
	"time"
)

func TestOutsourcingFlowPostedOnlyAndRestricted(t *testing.T) {
	ctx := t.Context()
	data, c := openInventoryRepoTestData(t, "out-flow")
	f := createInventoryTestFixtures(t, ctx, c)
	actor := c.AdminUser.Create().SetUsername("flow-reader").SetPasswordHash("test").SaveX(ctx)
	s := createOutsourcingFactSourceFixture(t, ctx, c, f, "FLOW", decimal.NewFromInt(8))
	now := time.Now()
	logger := log.NewStdLogger(io.Discard)
	facts := biz.NewOperationalFactUsecase(NewOperationalFactRepo(data, logger))
	if _, err := NewInventoryRepo(data, logger).ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID, WarehouseID: f.warehouseID, UnitID: f.unitID, TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: decimal.NewFromInt(5), SourceType: "TEST_MIXED", IdempotencyKey: "flow-stock"}); err != nil {
		t.Fatal(err)
	}
	draft, err := facts.CreateOutsourcingMaterialIssueFromOrder(ctx, &biz.OutsourcingFactFromOrderCreate{FactNo: "ISSUED", OutsourcingOrderID: s.order.ID, OutsourcingOrderItemID: s.materialLine.ID, WarehouseID: f.warehouseID, Quantity: decimal.NewFromInt(5), IdempotencyKey: "issued"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = facts.PostOutsourcingFact(ctx, operationalFactStatusMutation(draft.ID, draft.Version, actor.ID, "")); err != nil {
		t.Fatal(err)
	}
	lot := c.InventoryLot.Create().SetSubjectType("PRODUCT").SetSubjectID(f.productID).SetLotNo("FLOW-LOT").SaveX(ctx)
	for _, no := range []string{"RETURNED", "DRAFT"} {
		b := c.OutsourcingFact.Create().SetFactNo(no).SetFactType("RETURN_RECEIPT").SetWarehouseID(f.productWarehouseID).SetUnitID(f.unitID).SetSourceType("OUTSOURCING_ORDER").SetSourceID(s.order.ID).SetSourceLineID(s.productLine.ID).SetSubjectType("PRODUCT").SetSubjectID(f.productID).SetQuantity(decimal.NewFromInt(3)).SetIdempotencyKey(no)
		if no == "DRAFT" {
			b.SaveX(ctx)
			continue
		}
		receipt, err := facts.CreateOutsourcingReturnReceiptFromOrder(ctx, &biz.OutsourcingFactFromOrderCreate{FactNo: no, OutsourcingOrderID: s.order.ID, OutsourcingOrderItemID: s.productLine.ID, WarehouseID: f.productWarehouseID, Quantity: decimal.NewFromInt(3), LotID: &lot.ID, IdempotencyKey: no})
		if err != nil {
			t.Fatal(err)
		}
		r, err := facts.PostOutsourcingFact(ctx, operationalFactStatusMutation(receipt.ID, receipt.Version, actor.ID, ""))
		if err != nil {
			t.Fatal(err)
		}
		c.QualityInspection.Create().SetInspectionNo("FLOW-Q").SetWarehouseID(f.productWarehouseID).SetInventoryLotID(lot.ID).SetSourceType("OUTSOURCING_FACT").SetSourceID(r.ID).SetSubjectType("PRODUCT").SetSubjectID(f.productID).SetInspectionType("OUTSOURCING_RETURN").SetInspectedAt(now).SetStatus("PASSED").SetResult("PASS").SaveX(ctx)
	}
	uc := biz.NewOutsourcingOrderUsecase(NewOutsourcingOrderRepo(data, log.NewStdLogger(io.Discard)))
	for _, access := range []biz.OutsourcingFlowAccess{{}, {Full: true}, {Full: true, Quality: true, WIP: true}} {
		rows, n, err := uc.ListOutsourcingOrderSummary(ctx, biz.OutsourcingOrderSummaryFilter{OutsourcingOrderFilter: biz.OutsourcingOrderFilter{Limit: 20}, FlowAccess: access})
		if err != nil || n != 2 {
			t.Fatalf("n=%d err=%v", n, err)
		}
		a, b := rows[0].Item.Flow, rows[1].Item.Flow
		if !access.Full {
			if a != nil || b != nil {
				t.Fatal("unauthorized")
			}
			continue
		}
		if a.Issued != "5" || a.Remaining != "" || b.Returned != "3" || b.Remaining != "5" || b.Hours == nil || *b.Hours != 0 || access.Quality != (b.Good == "3") || !access.Quality && b.Good != "" {
			t.Fatalf("issue=%+v return=%+v", a, b)
		}
	}
}
