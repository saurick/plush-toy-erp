package data

import (
	"context"
	"database/sql"
	"fmt"
	"io"
	"testing"
	"time"

	"entgo.io/ent/dialect"
	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
	"server/internal/biz"
	"server/internal/data/model/ent/enttest"
)

func TestSalesWorkbookSnapshot(t *testing.T) {
	ctx := context.Background()
	dsn := "file:sales-workbook?mode=memory&cache=shared&_fk=1"
	client := enttest.Open(t, dialect.SQLite, dsn)
	defer mustCloseEntClient(t, client)
	db, err := sql.Open("sqlite3", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer mustCloseDB(t, db)
	repo := NewSalesOrderRepo(&Data{postgres: client, sqldb: db, sqlDialect: dialect.SQLite}, log.NewStdLogger(io.Discard))
	uc := biz.NewSalesOrderUsecase(repo)
	customer := createSalesOrderTestCustomer(t, ctx, client, "CUSTOMER-A", true)
	unit := createSalesOrderTestUnit(t, ctx, client, "EACH", true)
	product := createSalesOrderTestProduct(t, ctx, client, unit.ID, "TOY", true)
	warehouse := createTestProductWarehouse(t, ctx, client, "MAIN")
	now := time.Unix(1700000000, 0)
	var firstID int
	for i := 0; i < 307; i++ {
		no := fmt.Sprintf("SO-XLS-%04d", i)
		order := client.SalesOrder.Create().SetOrderNo(no).SetCustomerID(customer.ID).SetCurrency("CNY").SetOrderDate(now).SetPlannedDeliveryDate(now).SetLifecycleStatus(biz.SalesOrderStatusActive).SaveX(ctx)
		line := client.SalesOrderItem.Create().SetSalesOrderID(order.ID).SetLineNo(1).SetUnitID(unit.ID).SetOrderedQuantity(decimal.NewFromInt(100)).SaveX(ctx)
		if i == 0 {
			firstID = order.ID
		}
		for j, status := range []string{biz.ShipmentStatusShipped, biz.ShipmentStatusShipped, biz.ShipmentStatusCancelled} {
			key := fmt.Sprintf("SH-%d-%d", i, j)
			shipment := client.Shipment.Create().SetShipmentNo(key).SetSalesOrderID(order.ID).SetStatus(status).SetShippedAt(now).SetIdempotencyKey(key).SaveX(ctx)
			client.ShipmentItem.Create().SetShipmentID(shipment.ID).SetSalesOrderItemID(line.ID).SetProductID(product.ID).SetWarehouseID(warehouse.ID).SetUnitID(unit.ID).SetQuantity(decimal.NewFromInt(20)).SaveX(ctx)
		}
	}
	query := biz.SalesOrderExportQuery{Workbook: biz.SalesWorkbookDelivery, Filter: biz.SalesOrderFilter{CustomerID: customer.ID}}
	start := time.Now()
	result, err := uc.ExportSalesOrders(ctx, query)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("snapshot 307 orders, 614 actual shipments: %v", time.Since(start))
	if len(result.Orders) != 307 || len(result.Items) != 307 || len(result.Shipments) != 614 {
		t.Fatalf("unexpected size %d/%d/%d", len(result.Orders), len(result.Items), len(result.Shipments))
	}
	for _, item := range result.Items {
		if item.ShippedQuantity == nil || item.ShippedQuantity.String() != "40" || item.UnshippedQuantity.String() != "60" || item.CurrentDeliveryDate == "" {
			t.Fatalf("wrong quantity or date for line %d", item.ID)
		}
	}
	for _, s := range result.Shipments {
		if s.Status != biz.ShipmentStatusShipped || len(s.Items) != 1 || s.Items[0].ShipmentID != s.ID || s.ShippedAt == nil {
			t.Fatal("invalid shipment grouping")
		}
	}
	query.ID = firstID
	query.Workbook = biz.SalesWorkbookLines
	one, err := uc.ExportSalesOrders(ctx, query)
	if err != nil || len(one.Items) != 1 || one.Items[0].SalesOrderID != firstID || len(one.Shipments) != 0 {
		t.Fatalf("single order: %v", err)
	}
	query.Workbook = ""
	header, err := uc.ExportSalesOrders(ctx, query)
	if err != nil || len(header.Orders) != 1 || len(header.Items) != 0 || len(header.Shipments) != 0 {
		t.Fatalf("headers: %v", err)
	}
}
