package data

import (
	"io"
	"strings"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent/shipmentitem"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

// 同一销售行由两张工单生产，分批出货。逐笔核对库存过账和货款快照，不按数量摊收入。
func TestProductionCostShipmentAttribution(t *testing.T) {
	t.Run("split", func(t *testing.T) { testCostShipmentAttribution(t, false) })
	t.Run("old-stock", func(t *testing.T) { testCostShipmentAttribution(t, true) })
}

func testCostShipmentAttribution(t *testing.T, oldStock bool) {
	ctx := t.Context()
	f := openProductionOrderRepoTest(t, "cost_shipment")
	logg := log.NewStdLogger(io.Discard)
	facts := biz.NewOperationalFactUsecase(NewOperationalFactRepo(f.data, logg))
	inv := biz.NewInventoryUsecase(NewInventoryRepo(f.data, logg))
	warehouse := createTestProductWarehouse(t, ctx, f.client, "COST-SHIP-WH")
	source := f.client.SalesOrderItem.UpdateOneID(f.salesItemID).SetUnitPrice(decimal.NewFromInt(20)).SetAmount(decimal.NewFromInt(400)).SaveX(ctx)
	sale := f.client.SalesOrder.UpdateOneID(source.SalesOrderID).SetCurrency(biz.FinanceCurrencyCNY).SetPaymentTermDays(30).SetTaxMode(biz.SalesOrderTaxModeNone).SetFreightTerms(biz.SalesOrderFreightTermsExcluded).SetQuotedFreightAmount(decimal.Zero).SaveX(ctx)
	qty := decimal.NewFromInt(10)
	produce := func(no, lot string) (*biz.ProductionOrderAggregate, int) {
		t.Helper()
		flow := releaseProductionWIPRoute(t, ctx, f, no, 10, false)
		flow, b := acceptProductionHandworkBatchForReworkTest(t, ctx, f.client, f.uc, f.actorID, flow, no)
		draft, err := facts.CreateProductionCompletionFromOrder(ctx, &biz.ProductionCompletionFromOrderCreate{
			FactNo: "IN-" + no, ProductionOrderID: flow.ProductionOrderID, ProductionOrderItemID: b.ProductionOrderItemID, ProductionWIPBatchID: b.ID, WarehouseID: warehouse.ID, NewLotNo: &lot, Quantity: qty, IdempotencyKey: no + "-in",
		})
		if err != nil {
			t.Fatal(err)
		}
		receipt, err := facts.PostProductionFact(ctx, operationalFactStatusMutation(draft.ID, draft.Version, f.actorID, ""))
		if err != nil {
			t.Fatal(err)
		}
		pack := productionWIPOperationForCode(t, flow, biz.ProductionWIPOperationPackaging)
		flow, err = f.uc.TransferProductionWIPToNextOperation(ctx, &biz.ProductionWIPAction{ProductionOrderID: flow.ProductionOrderID, BatchID: b.ID, TargetOperationID: pack.ID, FinishedGoodsReceiptID: receipt.ID, ExpectedVersion: f.client.ProductionWIPBatch.GetX(ctx, b.ID).Version, ActorID: f.actorID, IdempotencyKey: no + "-pack", Quantity: qty})
		if err != nil {
			t.Fatal(err)
		}
		batch := productionWIPBatchForOperation(t, flow, pack.ID)
		version := "包装确认"
		_, err = f.uc.ConfirmProductionWIPPackagingMaterial(ctx, &biz.ProductionWIPAction{ProductionOrderID: flow.ProductionOrderID, ProductionOrderItemID: b.ProductionOrderItemID, ExpectedVersion: flow.PackagingConfirmations[0].Version, ActorID: f.actorID, IdempotencyKey: no + "-confirm", PackagingVersionSnapshot: &version})
		if err != nil {
			t.Fatal(err)
		}
		for _, action := range []string{biz.ProductionWIPActionAssignExecution, biz.ProductionWIPActionStartOperation, biz.ProductionWIPActionCompleteOperation} {
			cmd := &biz.ProductionWIPAction{Action: action, ProductionOrderID: flow.ProductionOrderID, BatchID: batch.ID, ExpectedVersion: f.client.ProductionWIPBatch.GetX(ctx, batch.ID).Version, ActorID: f.actorID, IdempotencyKey: no + "-" + action}
			if action == biz.ProductionWIPActionAssignExecution {
				cmd.ExecutionMode = biz.ProductionWIPExecutionInHouse
			}
			if _, err = f.uc.ApplyProductionWIPAction(ctx, cmd); err != nil {
				t.Fatal(err)
			}
		}
		order, err := f.uc.Get(ctx, flow.ProductionOrderID)
		if err != nil {
			t.Fatal(err)
		}
		return order, *receipt.LotID
	}
	ship := func(no string, lot int, n int64) *biz.Shipment {
		t.Helper()
		d, err := facts.CreateShipmentDraftWithItems(ctx, &biz.ShipmentCreateWithItems{
			Shipment: &biz.ShipmentCreate{ShipmentNo: no, SalesOrderID: &sale.ID, CustomerID: &sale.CustomerID, IdempotencyKey: no},
			Items:    []*biz.ShipmentItemCreate{{SalesOrderItemID: &source.ID, ProductID: f.productID, ProductSkuID: &f.skuID, WarehouseID: warehouse.ID, LotID: &lot, UnitID: f.unitID, Quantity: decimal.NewFromInt(n)}},
		})
		if err != nil {
			t.Fatal(err)
		}
		submitAndCompleteShipmentReleaseTaskForTest(t, ctx, f.data, f.client, d.ID)
		out, err := facts.ShipShipment(ctx, d.ID)
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	_, end, _ := biz.CostMonth(time.Now().In(time.FixedZone("CST", 28800)).Format("2006-01"))
	read := func(order *biz.ProductionOrderAggregate, to time.Time) biz.CostProduct {
		t.Helper()
		c := biz.ProductionCost{}
		if err := loadCostProducts(ctx, f.client, order, to, &c); err != nil {
			t.Fatal(err)
		}
		return c.Products[0]
	}
	stockIn := func(lot int, quantity int64) {
		t.Helper()
		_, err := inv.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{SubjectType: biz.InventorySubjectProduct, SubjectID: f.productID, ProductSkuID: &f.skuID, WarehouseID: warehouse.ID, LotID: &lot, UnitID: f.unitID, TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: decimal.NewFromInt(quantity), SourceType: "TEST_OPENING", IdempotencyKey: "opening"})
		if err != nil {
			t.Fatal(err)
		}
	}
	if oldStock {
		lot := f.client.InventoryLot.Create().SetSubjectType(biz.InventorySubjectProduct).SetSubjectID(f.productID).SetProductSkuID(f.skuID).SetLotNo("OLD-01").SaveX(ctx)
		stockIn(lot.ID, 10)
		ship("SHIP-OLD", lot.ID, 10)
		a, used := produce("MO-LATE", "OLD-01")
		if used != lot.ID {
			t.Fatal("expected matching lot to be reused")
		}
		if p := read(a, end); p.Quantity.String() != "10" || p.Revenue != nil || p.Pending == "" || !p.Shipped.IsZero() || len(p.Shipments) != 1 || !strings.Contains(p.Shipments[0], "SHIP-OLD") {
			t.Fatalf("prior stock used as current production: %+v", p)
		}
		return
	}
	a, aLot := produce("MO-SHIP-A", "A-01")
	b, bLot := produce("MO-SHIP-B", "B-01")
	first := ship("SHIP-A1", aLot, 4)
	ship("SHIP-B", bLot, 5)
	ship("SHIP-A2", aLot, 2)
	// 已产出且已发货仍不能把漏领当作零成本。
	query := biz.CostQuery{OrderID: a.Order.ID, Actor: f.actorID, Period: end.AddDate(0, -1, 0).Format("2006-01"), Input: &biz.CostInput{Labor: "100", LaborSource: "班组结算", Overhead: "0", Closing: "0"}}
	pending, err := f.uc.Costs(ctx, query)
	if err != nil || len(pending[0].Missing) == 0 || pending[0].Products[0].Margin != nil {
		t.Fatalf("missing issue %v %+v", err, pending)
	}
	query.Input.Exemptions = map[string]string{}
	for _, r := range pending[0].Missing {
		query.Input.Exemptions[r.Key] = "客户自备部件，免料凭证"
	}
	query.Save, query.Key, query.Basis = true, "cost-ship", pending[0].Basis
	actual, err := f.uc.Costs(ctx, query)
	if err != nil || len(actual[0].Problems) > 0 || actual[0].Products[0].Margin == nil || actual[0].Products[0].Margin.String() != "60" {
		t.Fatalf("six units 120 less 60 %v %+v", err, actual)
	}
	p := read(a, end)
	if p.MonthQuantity.String() != "10" || p.Quantity.String() != "10" || p.Shipped.String() != "6" || p.Revenue == nil || p.Revenue.String() != "120" || len(p.Shipments) != 2 || !strings.Contains(p.Shipments[0], "SHIP-A1") || !strings.Contains(p.Shipments[0], "A-01") || p.Pending != "" {
		t.Fatalf("split shipments A: %+v", p)
	}
	if q := read(b, end); q.Shipped.String() != "5" || q.Revenue == nil || q.Revenue.String() != "100" || len(q.Shipments) != 1 {
		t.Fatalf("split shipments B: %+v", q)
	}
	if q := read(a, end.AddDate(0, 1, 0)); !q.MonthQuantity.IsZero() || q.Quantity.String() != "10" {
		t.Fatalf("month/cumulative: %+v", q)
	}
	// 历史缺值、外币和早于入库的发货日期只模拟读回投影，保留真实已过账单据。
	rows := f.client.ShipmentItem.Query().Where(shipmentitem.ShipmentID(first.ID)).WithShipment().WithInventoryLot().AllX(ctx)
	source.Edges.SalesOrder = sale
	simulate := func() biz.CostProduct {
		owners, err := costShipmentOwners(ctx, f.client, rows, end)
		if err != nil {
			t.Fatal(err)
		}
		p := biz.CostProduct{Quantity: qty}
		costShipmentAmounts(&p, a.Items[0], source, rows, owners, end.Location())
		return p
	}
	row := rows[0]
	row.AmountSnapshot = nil
	if q := simulate(); q.Shipped.String() != "4" || q.Revenue != nil || q.Pending == "" {
		t.Fatalf("missing money: %+v", q)
	}
	row.AmountSnapshot = first.Items[0].AmountSnapshot
	row.CurrencySnapshot = biz.FinanceCurrencyUSD
	if q := simulate(); q.Shipped.String() != "4" || q.Revenue != nil || q.Pending == "" {
		t.Fatalf("foreign: %+v", q)
	}
	row.CurrencySnapshot = biz.FinanceCurrencyCNY
	early := a.Order.ReleasedAt.Add(-time.Minute)
	row.Edges.Shipment.ShippedAt = &early
	if q := simulate(); q.Revenue != nil || q.Pending == "" || !q.Shipped.IsZero() {
		t.Fatalf("early shipment: %+v", q)
	}
	row.Edges.Shipment.ShippedAt = first.ShippedAt
	row.WarehouseID = createTestProductWarehouse(t, ctx, f.client, "OTHER-SHIP-WH").ID
	if q := simulate(); q.Revenue != nil || q.Pending == "" || !q.Shipped.IsZero() {
		t.Fatalf("other warehouse: %+v", q)
	}
	// 同批混入其他来源，仅影响其后的出货。
	stockIn(aLot, 2)
	if q := read(a, end); q.Revenue == nil || q.Revenue.String() != "120" {
		t.Fatalf("later receipt changed past attribution: %+v", q)
	}
	ship("SHIP-MIX", aLot, 2)
	if q := read(a, end); q.Revenue != nil || q.Pending == "" || q.Shipped.String() != "6" || len(q.Shipments) != 3 {
		t.Fatalf("mixed origin: %+v", q)
	}
}
