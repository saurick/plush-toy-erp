package data

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/salesorderdeliverychange"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

func TestSalesOrderDeliveryChangeAffectsOnlyCurrentRemainder(t *testing.T) {
	data, client := openInventoryRepoTestData(t, "sales-delivery-change")
	ctx := t.Context()
	f, order, line, reviewer, warehouse := setUpSalesDeliveryChange(t, ctx, data, client)
	other := f.client.SalesOrderItem.Create().SetSalesOrderID(order.ID).SetLineNo(2).SetProductID(f.productID).
		SetUnitID(f.unitID).SetOrderedQuantity(decimal.NewFromInt(200)).SetPlannedDeliveryDate(time.Date(2026, 12, 12, 0, 0, 0, 0, time.UTC)).SaveX(ctx)
	shipped := addDeliveryChangeShipment(t, ctx, f, order.ID, line.ID, warehouse.ID, "SHIPPED-FIRST", biz.ShipmentStatusShipped, 400)
	addDeliveryChangeShipment(t, ctx, f, order.ID, line.ID, warehouse.ID, "DRAFT-EXCLUDED", biz.ShipmentStatusDraft, 500)
	addDeliveryChangeShipment(t, ctx, f, order.ID, other.ID, warehouse.ID, "SHIPPED-ADJACENT", biz.ShipmentStatusShipped, 200)

	uc := biz.NewSalesOrderUsecase(NewSalesOrderRepo(f.data, log.NewStdLogger(io.Discard)))
	progress := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	readBoard := func() *biz.BusinessProgressRow {
		t.Helper()
		board, err := progress.List(ctx, biz.BusinessProgressQuery{
			View: "orders", ID: order.ID, Access: biz.BusinessProgressAccess{Sales: true},
			SnapshotAt: time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC),
		})
		if err != nil || len(board.Rows) != 1 {
			t.Fatalf("order delivery board: %+v, %v", board, err)
		}
		return board.Rows[0]
	}
	request := biz.SalesDeliveryChangeRequest{
		OrderID: order.ID, LineID: line.ID, ActorID: f.actorID, ExpectedQuantity: decimal.NewFromInt(600),
		ExpectedCurrentDate: "2026-12-15", NewDate: "2026-12-25",
		Reason:           strings.Repeat("调整", biz.SalesDeliveryReasonMaxCharacters/2),
		CustomerEvidence: "确认单 DC-1", RequestKey: "request-1",
	}
	tooLong := request
	tooLong.Reason += "期"
	if _, err := uc.RequestSalesOrderDeliveryChange(ctx, tooLong); !errors.Is(err, biz.ErrBadParam) {
		t.Fatalf("reason above the character limit: %v", err)
	}
	before := request
	before.NewDate = "2026-12-01" // 订单日为北京时间 12 月 2 日。
	if _, err := uc.RequestSalesOrderDeliveryChange(ctx, before); !errors.Is(err, biz.ErrSalesDeliveryChangeBeforeOrder) {
		t.Fatalf("date before order: %v", err)
	}
	pending, err := uc.RequestSalesOrderDeliveryChange(ctx, request)
	if err != nil {
		t.Fatal(err)
	}
	if pending.Change.Status != biz.SalesDeliveryChangePending || pending.Line.CurrentDeliveryDate != "2026-12-15" ||
		!pending.Change.RequestedQuantity.Equal(decimal.NewFromInt(600)) {
		t.Fatalf("pending did not preserve prior promise: %+v", pending)
	}
	if row := readBoard(); row.DueDate != "2026-12-15" || !row.Overdue {
		t.Fatalf("pending changed the board deadline: %+v", row)
	}
	if duplicate, err := uc.RequestSalesOrderDeliveryChange(ctx, request); err != nil || duplicate.Change.ID != pending.Change.ID {
		t.Fatalf("idempotent request: %+v, %v", duplicate, err)
	}
	distinct := request
	distinct.RequestKey += "-other"
	if _, err := uc.RequestSalesOrderDeliveryChange(ctx, distinct); !errors.Is(err, biz.ErrSalesDeliveryChangePending) {
		t.Fatalf("duplicate pending line: %v", err)
	}
	mismatch := request
	mismatch.CustomerEvidence = "确认单 DC-2"
	if _, err := uc.RequestSalesOrderDeliveryChange(ctx, mismatch); !errors.Is(err, biz.ErrIdempotencyConflict) {
		t.Fatalf("idempotency does not accept different evidence: %v", err)
	}
	review := biz.SalesDeliveryChangeReview{
		OrderID: order.ID, LineID: line.ID, ChangeID: pending.Change.ID, ActorID: f.actorID,
		ExpectedQuantity: decimal.NewFromInt(600), ExpectedOutcome: biz.SalesDeliveryChangeConfirmed,
	}
	if _, err := uc.ReviewSalesOrderDeliveryChange(ctx, review); !errors.Is(err, biz.ErrSalesDeliveryChangeSelfReview) {
		t.Fatalf("self-review: %v", err)
	}
	review.ActorID = reviewer.ID
	addDeliveryChangeShipment(t, ctx, f, order.ID, line.ID, warehouse.ID, "SHIPPED-DURING", biz.ShipmentStatusShipped, 50)
	if _, err := uc.ReviewSalesOrderDeliveryChange(ctx, review); !errors.Is(err, biz.ErrSalesDeliveryChangeStale) {
		t.Fatalf("stale review: %v", err)
	}
	items, liveLine, _, err := uc.ListSalesOrderDeliveryChanges(ctx, order.ID, line.ID, 10, 0)
	if err != nil || len(items) != 1 || liveLine.UnshippedQuantity.String() != "550" || liveLine.CurrentDeliveryDate != "2026-12-15" {
		t.Fatalf("live line before review: %+v / %+v, %v", liveLine, items, err)
	}
	review.ExpectedQuantity = *liveLine.UnshippedQuantity
	changes := client.SalesOrderDeliveryChange
	stale := changes.GetX(ctx, pending.Change.ID)
	decision := func() *ent.SalesOrderDeliveryChangeUpdateOne {
		return changes.UpdateOne(stale).SetStatus(review.ExpectedOutcome).SetReviewedBy(reviewer.ID).
			SetReviewedAt(time.Now()).SetReviewedRemainingQuantity(review.ExpectedQuantity)
	}
	tampered := decision()
	tampered.Mutation().SetReason("overwrite original evidence")
	if tampered.Exec(ctx) == nil || changes.UpdateOne(stale).SetReviewedBy(reviewer.ID).Exec(ctx) == nil ||
		changes.UpdateOne(stale).ClearReviewedAt().Exec(ctx) == nil || changes.Update().SetStatus("pending").Exec(ctx) == nil {
		t.Fatal("delivery change allowed a non-review mutation")
	}
	if changes.DeleteOne(stale).Exec(ctx) == nil {
		t.Fatal("delivery change allowed deletion")
	}
	if _, err := changes.Delete().Exec(ctx); err == nil {
		t.Fatal("delivery change allowed bulk deletion")
	}
	confirmed, err := uc.ReviewSalesOrderDeliveryChange(ctx, review)
	if err != nil {
		t.Fatal(err)
	}
	if err := decision().Exec(ctx); !ent.IsNotFound(err) {
		t.Fatalf("stale entity must not replace a completed decision: %v", err)
	}
	if confirmed.Line.CurrentDeliveryDate != "2026-12-25" || confirmed.Line.OriginalDeliveryDate != "2026-12-15" ||
		confirmed.Change.Status != biz.SalesDeliveryChangeConfirmed || confirmed.Change.ReviewedQuantity.String() != "550" ||
		confirmed.Change.ReviewedByName != *reviewer.DisplayName ||
		confirmed.Change.Reason != request.Reason || confirmed.Change.CustomerEvidence != request.CustomerEvidence {
		t.Fatalf("confirmation evidence: %+v / %+v", confirmed.Change, confirmed.Line)
	}
	if again, err := uc.ReviewSalesOrderDeliveryChange(ctx, review); err != nil || !again.Change.ReviewedAt.Equal(*confirmed.Change.ReviewedAt) {
		t.Fatalf("review retry changed the receipt: %+v, %v", again, err)
	}
	for _, canReadLines := range []bool{true, false} {
		access := allAuditAccess()
		access.SalesLines = canReadLines
		rows, err := (&adminManageRepo{data: f.data}).ListRuntimeAuditEvents(ctx, biz.RuntimeAuditEventListFilter{Source: biz.BusinessAuditSource, Access: access, TargetType: "sales_order", DocumentID: order.ID, EventKey: "confirm_date"})
		if err != nil || (canReadLines && (rows.Total != 1 || !strings.Contains(fmt.Sprint(rows.Events[0].Payload["references"]), "550"))) || (!canReadLines && rows.Total != 0) || strings.Contains(fmt.Sprint(rows), request.CustomerEvidence) {
			t.Fatalf("remainder audit visible=%v rows=%+v err=%v", canReadLines, rows, err)
		}
	}
	after := f.client.SalesOrderItem.GetX(ctx, line.ID)
	if after.PlannedDeliveryDate != nil || !after.OrderedQuantity.Equal(line.OrderedQuantity) ||
		!after.UnitPrice.Equal(*line.UnitPrice) || *after.BomID != *line.BomID || !after.UpdatedAt.Equal(line.UpdatedAt) ||
		f.client.Shipment.GetX(ctx, shipped.ID).Status != biz.ShipmentStatusShipped ||
		f.client.SalesOrder.GetX(ctx, order.ID).Version != order.Version {
		t.Fatal("delivery change modified the original order, line, or shipment fact")
	}
	readProgress := func(lineID int) *biz.BusinessProgressRow {
		t.Helper()
		data, err := progress.SalesDelivery(ctx, order.ID, 20, 0, nil)
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range data.Lines {
			if row.ID == lineID {
				return row
			}
		}
		t.Fatalf("missing delivery row %d", lineID)
		return nil
	}
	if adjusted := readProgress(line.ID); adjusted.DueDate != "2026-12-25" || adjusted.Line.OriginalDueDate != "2026-12-15" ||
		adjusted.Line.DeliveryChangePending || *adjusted.Line.RemainingQuantity != "550" {
		t.Fatalf("adjusted delivery projection: %+v / %+v", adjusted, adjusted.Line)
	}
	if row := readBoard(); row.DueDate != "2026-12-25" || row.Overdue {
		t.Fatalf("board must use the new open-line promise: %+v", row)
	}
	if unchanged := readProgress(other.ID); unchanged.DueDate != "2026-12-12" || unchanged.Line.DeliveryStatus != "delivered" {
		t.Fatalf("adjacent fulfilled line changed: %+v", unchanged)
	}

	// A later replacement shipment can keep net remaining flat when an older
	// fact is reversed. The original coverage still needs a fresh affirmation.
	addDeliveryChangeShipment(t, ctx, f, order.ID, line.ID, warehouse.ID, "SHIPPED-LATER", biz.ShipmentStatusShipped, 400)
	// Fixture a completed reversal without introducing inventory setup into the
	// sales commitment projection test. The live writer uses the shipment usecase.
	if _, err := f.data.sqldb.ExecContext(ctx, "UPDATE shipments SET status=$1, updated_at=$2 WHERE id=$3",
		biz.ShipmentStatusCancelled, time.Now().UTC(), shipped.ID); err != nil {
		t.Fatal(err)
	}
	_, liveLine, _, err = uc.ListSalesOrderDeliveryChanges(ctx, order.ID, line.ID, 10, 0)
	if err != nil || liveLine.UnshippedQuantity.String() != "550" || !liveLine.DeliveryDateRequiresReview || liveLine.CurrentDeliveryDate != "" {
		t.Fatalf("reversal must surface review even when net quantities match: %+v, %v", liveLine, err)
	}
	if adjusted := readProgress(line.ID); adjusted.DueDate != "" || !adjusted.Line.DeliveryDateRequiresReview {
		t.Fatalf("progress did not flag the reversed quantity: %+v / %+v", adjusted, adjusted.Line)
	}
	if row := readBoard(); row.DueDate != "" || row.Overdue {
		t.Fatalf("board treated a date that needs review as a deadline: %+v", row)
	}

	request.RequestKey, request.ExpectedCurrentDate, request.ExpectedQuantity = "request-2", "", *liveLine.UnshippedQuantity
	next, err := uc.RequestSalesOrderDeliveryChange(ctx, request)
	if err != nil {
		t.Fatal(err)
	}
	review.ChangeID, review.ExpectedOutcome = next.Change.ID, biz.SalesDeliveryChangeNoRemainder
	review.ExpectedQuantity = decimal.Zero
	addDeliveryChangeShipment(t, ctx, f, order.ID, line.ID, warehouse.ID, "SHIPPED-LAST", biz.ShipmentStatusShipped, 550)
	closed, err := uc.ReviewSalesOrderDeliveryChange(ctx, review)
	if err != nil || closed.Change.Status != biz.SalesDeliveryChangeNoRemainder || closed.Line.PendingDeliveryChangeID != nil ||
		closed.Line.CurrentDeliveryDate != "2026-12-15" {
		t.Fatalf("fully delivered review: %+v, %v", closed, err)
	}
}

func TestSalesOrderDeliveryChangePostgresSerializesConfirmers(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	data, client := openPurchaseReceiptPostgresTestData(t)
	f, order, line, reviewer, warehouse := setUpSalesDeliveryChange(t, ctx, data, client)
	addDeliveryChangeShipment(t, ctx, f, order.ID, line.ID, warehouse.ID, "SHIPPED-"+order.OrderNo, biz.ShipmentStatusShipped, 400)
	another := client.AdminUser.Create().SetUsername("other-" + order.OrderNo).SetPasswordHash("fixture").SaveX(ctx)
	uc := biz.NewSalesOrderUsecase(NewSalesOrderRepo(data, log.NewStdLogger(io.Discard)))
	pending, err := uc.RequestSalesOrderDeliveryChange(ctx, biz.SalesDeliveryChangeRequest{
		OrderID: order.ID, LineID: line.ID, ActorID: f.actorID, ExpectedQuantity: decimal.NewFromInt(600),
		ExpectedCurrentDate: "2026-12-15", NewDate: "2026-12-25", Reason: "客户改期", CustomerEvidence: "确认单", RequestKey: "request-" + order.OrderNo,
	})
	if err != nil {
		t.Fatal(err)
	}
	review := func(actorID int) func() error {
		return func() error {
			_, err := uc.ReviewSalesOrderDeliveryChange(ctx, biz.SalesDeliveryChangeReview{
				OrderID: order.ID, LineID: line.ID, ChangeID: pending.Change.ID, ActorID: actorID,
				ExpectedQuantity: decimal.NewFromInt(600), ExpectedOutcome: biz.SalesDeliveryChangeConfirmed,
			})
			return err
		}
	}
	first, second := runPostgresSourceLockRace(t, ctx, data, "sales_orders", order.ID, review(reviewer.ID), review(another.ID))
	if first != nil || !errors.Is(second, biz.ErrSalesDeliveryChangeStale) {
		t.Fatalf("concurrent confirmation first=%v second=%v", first, second)
	}
	record := client.SalesOrderDeliveryChange.Query().Where(salesorderdeliverychange.SalesOrderItemID(line.ID)).OnlyX(ctx)
	if record.Status != biz.SalesDeliveryChangeConfirmed || record.ReviewedBy == nil || *record.ReviewedBy != reviewer.ID {
		t.Fatalf("unexpected confirmed record: %+v", record)
	}
}

type salesDeliveryChangeFixture struct {
	data                       *Data
	client                     *ent.Client
	actorID, productID, unitID int
}

func setUpSalesDeliveryChange(t *testing.T, ctx context.Context, data *Data, client *ent.Client) (salesDeliveryChangeFixture, *ent.SalesOrder, *ent.SalesOrderItem, *ent.AdminUser, *ent.Warehouse) {
	t.Helper()
	suffix := postgresTestSuffix()
	unit := createSalesOrderTestUnit(t, ctx, client, "SDC-U-"+suffix, true)
	product := createSalesOrderTestProduct(t, ctx, client, unit.ID, "SDC-P-"+suffix, true)
	sku := createSalesOrderTestProductSKU(t, ctx, client, product.ID, unit.ID, "SDC-SKU-"+suffix)
	bom := client.BOMHeader.Create().SetProductID(product.ID).SetVersion("ACTIVE-V1").SetStatus("ACTIVE").SaveX(ctx)
	customer := createSalesOrderTestCustomer(t, ctx, client, "SDC-C-"+suffix, true)
	actor := client.AdminUser.Create().SetUsername("delivery-request-" + suffix).SetPasswordHash("fixture").SaveX(ctx)
	order := client.SalesOrder.Create().SetOrderNo("SDC-" + suffix).SetCustomerID(customer.ID).
		SetLifecycleStatus(biz.SalesOrderStatusActive).
		SetOrderDate(time.Date(2026, 12, 1, 16, 0, 0, 0, time.UTC)).
		SetPlannedDeliveryDate(time.Date(2026, 12, 15, 0, 0, 0, 0, time.UTC)).SaveX(ctx)
	item := client.SalesOrderItem.Create().SetSalesOrderID(order.ID).SetLineNo(1).
		SetProductID(product.ID).SetProductSkuID(sku.ID).SetUnitID(unit.ID).SetBomID(bom.ID).
		SetOrderedQuantity(decimal.NewFromInt(1000)).SetUnitPrice(decimal.RequireFromString("0.60")).SaveX(ctx)
	reviewer := client.AdminUser.Create().SetUsername("delivery-review-" + suffix).
		SetDisplayName("交付负责人").SetPasswordHash("fixture").SaveX(ctx)
	warehouse := createTestProductWarehouse(t, ctx, client, "SDC-W-"+suffix)
	fixture := salesDeliveryChangeFixture{data: data, client: client, actorID: actor.ID, unitID: unit.ID, productID: product.ID}
	return fixture, order, item, reviewer, warehouse
}

func addDeliveryChangeShipment(t *testing.T, ctx context.Context, f salesDeliveryChangeFixture, orderID, lineID, warehouseID int, key, status string, quantity int64) *ent.Shipment {
	t.Helper()
	builder := f.client.Shipment.Create().SetShipmentNo(key).SetSalesOrderID(orderID).SetStatus(status).SetIdempotencyKey(key)
	if status == biz.ShipmentStatusShipped {
		builder.SetShippedAt(time.Now().UTC())
	}
	shipment := builder.SaveX(ctx)
	f.client.ShipmentItem.Create().SetShipmentID(shipment.ID).SetSalesOrderItemID(lineID).
		SetProductID(f.productID).SetWarehouseID(warehouseID).SetUnitID(f.unitID).SetQuantity(decimal.NewFromInt(quantity)).SaveX(ctx)
	return shipment
}
