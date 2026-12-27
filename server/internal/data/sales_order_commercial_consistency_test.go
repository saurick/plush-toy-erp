package data

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"slices"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"

	"github.com/shopspring/decimal"
)

//go:embed testdata/sales-order-commercial.json
var salesOrderCommercialCases []byte

func TestSalesOrderCommercialDecisionConsistency(t *testing.T) {
	var cases []struct {
		Key                                string
		TaxMode, FreightTerms              *string
		TaxRate, QuotedFreightAmount       *decimal.Decimal
		GoodsAmount, TaxAmount, OrderTotal *decimal.Decimal
		Items                              []struct {
			Status            string
			UnitPrice, Amount *decimal.Decimal
		}
		Missing []string
	}
	if err := json.Unmarshal(salesOrderCommercialCases, &cases); err != nil || len(cases) == 0 {
		t.Fatalf("invalid commercial vectors: %v", err)
	}
	for _, row := range cases {
		t.Run(row.Key, func(t *testing.T) {
			ctx := t.Context()
			_, client := openSalesOrderRepoTest(t, "sales_order_commercial_decisions")
			defer mustCloseEntClient(t, client)
			customer := createSalesOrderTestCustomer(t, ctx, client, "C-SO-DECISION", true)
			unit := createSalesOrderTestUnit(t, ctx, client, "PCS-SO-DECISION", true)
			order := client.SalesOrder.Create().SetOrderNo("SO-" + row.Key).SetCustomerID(customer.ID).
				SetOrderDate(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)).
				SetNillableGoodsAmount(row.GoodsAmount).SetNillableTaxAmount(row.TaxAmount).SetNillableOrderTotal(row.OrderTotal).SaveX(ctx)
			for i, item := range row.Items {
				client.SalesOrderItem.Create().SetSalesOrderID(order.ID).SetLineNo(i + 1).SetUnitID(unit.ID).
					SetOrderedQuantity(decimal.NewFromInt(1)).SetLineStatus(item.Status).
					SetNillableUnitPrice(item.UnitPrice).SetNillableAmount(item.Amount).SaveX(ctx)
			}
			// The table checks presence only. Zero rates and incomplete pairs cannot
			// be persisted. Supply these fields on read, keeping the real line query.
			client.SalesOrder.Intercept(ent.InterceptFunc(func(next ent.Querier) ent.Querier {
				return ent.QuerierFunc(func(ctx context.Context, q ent.Query) (ent.Value, error) {
					value, err := next.Query(ctx, q)
					if err != nil {
						return nil, err
					}
					for _, header := range value.([]*ent.SalesOrder) {
						header.TaxMode, header.TaxRate = row.TaxMode, row.TaxRate
						header.FreightTerms, header.QuotedFreightAmount = row.FreightTerms, row.QuotedFreightAmount
					}
					return value, nil
				})
			}))
			err := validateSalesOrderCommercialReadinessWithClient(ctx, client, order.ID)
			var missing *biz.SalesOrderReadinessError
			var got []string
			switch {
			case err == nil:
			case errors.Is(err, biz.ErrSalesOrderItemPriceMissing):
				got = []string{"item_price"}
			case errors.As(err, &missing):
				got = missing.MissingFields
			default:
				t.Fatal(err)
			}
			if row.Missing == nil || (err == nil) != (len(row.Missing) == 0) || !slices.Equal(got, row.Missing) {
				t.Fatalf("expected missing %v, got %v, err=%v", row.Missing, got, err)
			}
		})
	}
}
