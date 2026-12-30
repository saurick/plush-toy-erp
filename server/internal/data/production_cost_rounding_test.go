package data

import (
	"strings"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"

	"github.com/shopspring/decimal"
)

// 两个工单引用同一销售行，实际出货可以晚于单据创建。按出货时序分配人民币尾差，保留六位快照。
func TestProductionCostShipmentRoundingAcrossOrders(t *testing.T) {
	ctx := t.Context()
	f := openProductionOrderRepoTest(t, "cost_shipment_rounding")
	source := f.client.SalesOrderItem.UpdateOneID(f.salesItemID).
		SetUnitPrice(decimal.RequireFromString("1.0005")).SetAmount(decimal.RequireFromString("20.01")).SaveX(ctx)
	sale := f.client.SalesOrder.UpdateOneID(source.SalesOrderID).SetCurrency(biz.FinanceCurrencyCNY).SaveX(ctx)
	source.Edges.SalesOrder = sale
	create := func(no string) *biz.ProductionOrderItem {
		t.Helper()
		flow := releaseProductionWIPRoute(t, ctx, f, no, 10, false)
		a, err := f.uc.Get(ctx, flow.ProductionOrderID)
		if err != nil {
			t.Fatal(err)
		}
		if a.Items[0].SalesOrderItemID == nil || *a.Items[0].SalesOrderItemID != source.ID {
			t.Fatal("wrong sales line")
		}
		return a.Items[0]
	}
	a, b := create("ROUND-A"), create("ROUND-B")
	qty := decimal.NewFromInt(10)
	loc := time.FixedZone("CST", 8*3600)
	start := time.Date(2026, 10, 31, 23, 59, 59, 0, loc)
	row := func(id int, no string, when time.Time) *ent.ShipmentItem {
		t.Helper()
		price, amount, currency, err := shipmentFinanceSnapshotsFromSalesOrderItem(source, qty, sale.Currency)
		if err != nil || amount == nil || amount.String() != "10.005" || currency == nil {
			t.Fatalf("snapshot %v %v", amount, err)
		}
		parent := &ent.Shipment{ID: id + 100, ShipmentNo: no, Status: biz.ShipmentStatusShipped, SalesOrderID: &sale.ID, ShippedAt: &when}
		return &ent.ShipmentItem{ID: id, ShipmentID: parent.ID, SalesOrderItemID: &source.ID,
			ProductID: source.ProductID, ProductSkuID: source.ProductSkuID, UnitID: source.UnitID, Quantity: qty,
			UnitPriceSnapshot: price, AmountSnapshot: amount, CurrencySnapshot: *currency,
			Edges: ent.ShipmentItemEdges{Shipment: parent}}
	}
	for _, tc := range []struct {
		name              string
		firstID, secondID int
		gap               time.Duration
	}{
		{"shipped-before-lower-id", 2, 1, time.Second},
		{"same-time-by-line-id", 1, 2, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			first := row(tc.firstID, "SHIP-FIRST", start)
			second := row(tc.secondID, "SHIP-SECOND", start.Add(tc.gap))
			owners := map[int]int{first.ID: a.ID, second.ID: b.ID}
			check := func(line *biz.ProductionOrderItem, rows []*ent.ShipmentItem, no, want string) decimal.Decimal {
				t.Helper()
				p := biz.CostProduct{Line: line.LineNo, Quantity: qty}
				costShipmentAmounts(&p, line, source, append([]*ent.ShipmentItem(nil), rows...), owners, loc)
				if p.Revenue == nil || !p.Revenue.Equal(decimal.RequireFromString(want)) || !p.Shipped.Equal(qty) || p.Pending != "" {
					t.Fatalf("%s expected %s, got %+v", no, want, p)
				}
				if len(p.Shipments) != 1 || !strings.Contains(p.Shipments[0], no) || !strings.Contains(p.Shipments[0], "10.005") {
					t.Fatalf("original shipment evidence missing: %v", p.Shipments)
				}
				return *p.Revenue
			}
			check(a, []*ent.ShipmentItem{first}, "SHIP-FIRST", "10.01")
			for _, rows := range [][]*ent.ShipmentItem{{first, second}, {second, first}} {
				last := check(b, rows, "SHIP-SECOND", "10.00")
				initial := check(a, rows, "SHIP-FIRST", "10.01")
				if !initial.Add(last).Equal(*source.Amount) || first.AmountSnapshot.String() != "10.005" || second.AmountSnapshot.String() != "10.005" {
					t.Fatal("split receipts must reconcile without changing their frozen amounts")
				}
			}
		})
	}
}
