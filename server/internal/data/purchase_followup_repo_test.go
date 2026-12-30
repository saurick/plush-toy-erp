package data

import (
	"fmt"
	"io"
	"testing"
	"time"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/purchaseorder"
	"server/internal/data/model/ent/purchaseorderitem"
)

func followupQuery() biz.PurchaseFollowupQuery {
	return biz.PurchaseFollowupQuery{SnapshotAt: time.Date(2026, 10, 26, 4, 0, 0, 0, time.UTC), Limit: 25, Access: biz.PurchaseFollowupAccess{Quality: true, Commercial: true, Finance: true}, WarehouseScope: biz.WarehouseDataScope{Mode: biz.DataScopeModeAll}}
}

func TestPurchaseFollowupsStageScopeAndPermissions(t *testing.T) {
	f := newPartialInboundFixture(t, "FOLLOWUP-STAGE")
	uc := biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(f.data, log.NewStdLogger(io.Discard)))
	q := followupQuery()
	q.OrderID, q.Kind, q.Limit = f.orderID, "pr_stage", 1
	check := func(total int, source string) *biz.PurchaseFollowupBoard {
		t.Helper()
		board, err := uc.ListPurchaseFollowups(t.Context(), q)
		if err != nil || board.Total != total || len(board.Rows) != min(total, q.Limit) {
			t.Fatalf("%s: %+v %v", q.Kind, board, err)
		}
		for _, row := range board.Rows {
			if row.SourceType != source {
				t.Fatalf("wrong stage: %+v", row)
			}
		}
		return board
	}
	check(2, "purchase_receipt")
	q.Offset = 1
	q.HideOrder = true
	q.OrderID = 0
	if row := check(2, "purchase_receipt").Rows[0]; row.OrderID != 0 || row.OrderNo != "" || row.PriceStatus != "" {
		t.Fatal("receipt revealed hidden order")
	}
	q.HideOrder = false
	q.OrderID = f.orderID
	check(2, "purchase_receipt")
	q.Offset = 0
	f.decide(t, 4, true)
	f.decide(t, 6, false)
	if board := check(2, "purchase_receipt"); board.Counts["ready_inbound"] != 1 || board.Counts["rejected"] != 1 {
		t.Fatal(board.Counts)
	}
	if _, err := f.inv.PostPurchaseReceipt(t.Context(), f.receipt.ID); err != nil {
		t.Fatal(err)
	}
	f.dispose(t)
	check(0, "")
	q.Kind = "unsettled"
	if board := check(1, "purchase_receipt"); board.Rows[0].Kind != "unsettled" || board.Counts["unscheduled"] != 0 {
		t.Fatal(board.Counts)
	}
	q.Access.Finance = false
	if _, err := uc.ListPurchaseFollowups(t.Context(), q); err != biz.ErrForbidden {
		t.Fatal("payable filter available without finance")
	}
	q.Kind = "pr_stage"
	check(0, "")
	q.Access.Quality = false
	if _, err := uc.ListPurchaseFollowups(t.Context(), q); err != biz.ErrForbidden {
		t.Fatalf("unauthorized receipt stage: %v", err)
	}
	q.Access.Commercial = false
	q.Kind = "po_stage"
	if board := check(1, "purchase_order"); board.Rows[0].Kind != "unscheduled" || board.Counts["po_stage"] != 1 {
		t.Fatal(board.Counts)
	}
}

func TestPurchaseFollowupsConfirmationOnlyIncludesDatedArrivals(t *testing.T) {
	f := newPartialInboundFixture(t, "FOLLOWUP-PR-DATES")
	uc := biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(f.data, log.NewStdLogger(io.Discard)))
	assertExcluded := func(kind string) {
		t.Helper()
		q := followupQuery()
		q.OrderID = f.orderID
		q.Kind = kind
		if board, err := uc.ListPurchaseFollowups(t.Context(), q); err != nil || board.Total == 0 || board.Rows[0].SourceType != "purchase_receipt" {
			t.Fatalf("missing receipt fixture for %s: %+v %v", kind, board, err)
		}
		for _, confirmation := range []string{"confirmed", "unconfirmed"} {
			q.Confirmation = confirmation
			for _, filter := range []string{"all", kind, "unscheduled", "period"} {
				q.Kind = filter
				board, err := uc.ListPurchaseFollowups(t.Context(), q)
				if err != nil || board.Total != 0 || len(board.Rows)+len(board.Counts)+len(board.Days) != 0 {
					t.Fatalf("%s/%s includes non-arrival: %+v %v", confirmation, filter, board, err)
				}
			}
		}
	}
	assertExcluded("pending_inspection")
	f.decide(t, 4, true)
	f.decide(t, 6, false)
	assertExcluded("ready_inbound")
	assertExcluded("rejected")
	if _, err := f.inv.PostPurchaseReceipt(t.Context(), f.receipt.ID); err != nil {
		t.Fatal(err)
	}
	f.dispose(t)
	assertExcluded("unsettled")
}

func TestPurchaseFollowupsUseReceiptQualityAndDispositionFacts(t *testing.T) {
	f := newPartialInboundFixture(t, "FOLLOWUP-PARTIAL")
	assertPurchaseFollowupReceiptFacts(t, f)
}

func assertPurchaseFollowupReceiptFacts(t *testing.T, f partialInboundFixture) {
	t.Helper()
	uc := biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(f.data, log.NewStdLogger(io.Discard)))
	query := func() biz.PurchaseFollowupQuery {
		q := followupQuery()
		q.OrderID = f.orderID
		q.Kind = "pr_stage"
		return q
	}
	list := func() *biz.PurchaseFollowupBoard {
		t.Helper()
		out, err := uc.ListPurchaseFollowups(t.Context(), query())
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	// 同库还有其他采购单。已定价且已全部登记收货的本单应退出到货队列。
	arrivals := followupQuery()
	arrivals.OrderID = f.orderID
	if out, err := uc.ListPurchaseFollowups(t.Context(), arrivals); err != nil || out.Total != 0 || len(out.Rows) != 0 ||
		out.Counts["overdue"]+out.Counts["due_soon"]+out.Counts["scheduled"]+out.Counts["unscheduled"] != 0 {
		t.Fatalf("registered arrivals must not be overdue: %+v %v", out, err)
	}
	if out := list(); out.Counts["pending_inspection"] != 2 {
		t.Fatalf("pending inspection: %+v", out)
	}
	for _, scope := range []biz.WarehouseDataScope{{Mode: biz.DataScopeModeNone}, {Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{f.fixtures.productWarehouseID}}} {
		q := query()
		q.WarehouseScope = scope
		if out, err := uc.ListPurchaseFollowups(t.Context(), q); err != nil || out.Counts["pending_inspection"] != 0 {
			t.Fatalf("hidden warehouse quality: %+v %v", out, err)
		}
	}
	checkHidden := func(kind string) {
		t.Helper()
		q := query()
		q.Kind = kind
		q.WarehouseScope = biz.WarehouseDataScope{Mode: biz.DataScopeModeNone}
		if out, err := uc.ListPurchaseFollowups(t.Context(), q); err != nil || out.Total != 0 || len(out.Rows) != 0 || out.Counts[kind] != 0 {
			t.Fatalf("hidden %s: %+v %v", kind, out, err)
		}
	}
	qVisible := query()
	qVisible.WarehouseScope = biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{f.fixtures.warehouseID}}
	if out, err := uc.ListPurchaseFollowups(t.Context(), qVisible); err != nil || out.Counts["pending_inspection"] != 2 {
		t.Fatalf("assigned warehouse: %+v %v", out, err)
	}
	f.decide(t, 4, true)
	f.decide(t, 6, false)
	if out := list(); out.Counts["ready_inbound"] != 1 || out.Counts["rejected"] != 1 || out.Counts["unsettled"] != 0 {
		t.Fatalf("mixed quality: %+v", out)
	}
	checkHidden("rejected")
	if _, err := f.inv.PostPurchaseReceipt(t.Context(), f.receipt.ID); err != nil {
		t.Fatal(err)
	}
	if out := list(); out.Counts["ready_inbound"] != 0 || out.Counts["rejected"] != 1 || out.Counts["unsettled"] != 0 {
		t.Fatalf("partial posting is not complete: %+v", out)
	}
	f.dispose(t)
	if out := list(); out.Counts["rejected"] != 0 || out.Counts["unsettled"] != 1 {
		t.Fatalf("disposed source ready for finance review: %+v", out)
	}
	checkHidden("unsettled")
	arrivalQuery := query()
	arrivalQuery.Kind = "unscheduled"
	if out, err := uc.ListPurchaseFollowups(t.Context(), arrivalQuery); err != nil || out.Total != 1 || out.Rows[0].Quantity != "6" {
		t.Fatalf("returned rejection reopens existing remaining receipt capacity: %+v", out)
	}
	payable, err := biz.NewOperationalFactUsecase(NewOperationalFactRepo(f.data, log.NewStdLogger(io.Discard))).CreatePayableFromPurchaseReceipt(t.Context(), &biz.FinanceFactFromPurchaseReceiptCreate{PurchaseReceiptID: f.receipt.ID, FactNo: "AP-" + f.receipt.ReceiptNo, IdempotencyKey: "ap-" + f.receipt.ReceiptNo})
	if err != nil {
		t.Fatal(err)
	}
	if payable == nil {
		t.Fatal("missing payable")
	}
	if out := list(); out.Counts["unsettled"] != 0 {
		t.Fatalf("existing payable must leave queue: %+v", out)
	}
}

func TestPurchaseFollowupsLineDatesFilterBeforePaginationAndHideUnavailableCategories(t *testing.T) {
	data, client := openInventoryRepoTestData(t, "FOLLOWUP-DATES")
	f := createInventoryTestFixtures(t, t.Context(), client)
	assertPurchaseFollowupDates(t, data, client, f, "FOLLOWUP")
}

func assertPurchaseFollowupDates(t *testing.T, data *Data, client *ent.Client, f inventoryTestFixtures, key string) {
	t.Helper()
	first := createApprovedPurchaseOrderItemForReceiptTest(t, t.Context(), client, f, key+"-A", decimal.NewFromInt(10))
	second := createApprovedPurchaseOrderItemForReceiptTest(t, t.Context(), client, f, key+"-B", decimal.NewFromInt(20))
	supplierID := client.PurchaseOrder.GetX(t.Context(), first.PurchaseOrderID).SupplierID
	client.PurchaseOrder.UpdateOneID(second.PurchaseOrderID).SetSupplierID(supplierID).SaveX(t.Context())
	overdue := time.Date(2026, 10, 24, 0, 0, 0, 0, time.UTC)
	future := time.Date(2026, 11, 10, 0, 0, 0, 0, time.UTC)
	client.PurchaseOrder.UpdateOneID(first.PurchaseOrderID).SetSupplierConfirmedArrivalDate(future).SaveX(t.Context())
	client.PurchaseOrderItem.UpdateOneID(first.ID).SetExpectedArrivalDate(overdue).ClearUnitPrice().ClearAmount().SaveX(t.Context())
	client.PurchaseOrderItem.UpdateOneID(second.ID).SetExpectedArrivalDate(future).SaveX(t.Context())
	uc := biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(data, log.NewStdLogger(io.Discard)))
	q := followupQuery()
	q.SupplierID = supplierID
	q.Limit = 1
	out, err := uc.ListPurchaseFollowups(t.Context(), q)
	if err != nil || out.Total != 2 || out.Counts["po_stage"] != 2 || out.Rows[0].PriceStatus != "missing" || out.Rows[0].PurchasedQuantity != "10" || out.Counts["overdue"] != 1 || out.Counts["missing_price"] != 2 || out.Counts["scheduled"] != 1 || out.Rows[0].LineID != first.ID || out.Rows[0].DueDate != "2026-10-24" || out.Rows[0].DateSource != "line" {
		t.Fatalf("line override and global counts: %+v %v", out, err)
	}
	for _, stage := range []string{"all", "po_stage"} {
		q.Kind = stage
		q.Offset = 1
		out, err = uc.ListPurchaseFollowups(t.Context(), q)
		if err != nil || len(out.Rows) != 1 || out.Rows[0].LineID != second.ID || out.Rows[0].PriceStatus != "missing" || out.Rows[0].Kind != "scheduled" || out.Total != 2 {
			t.Fatalf("page: %+v %v", out, err)
		}
		q.Offset = 2
		out, err = uc.ListPurchaseFollowups(t.Context(), q)
		if err != nil || len(out.Rows) != 0 || out.Total != 2 {
			t.Fatalf("arrival remains in unified pagination: %+v %v", out, err)
		}
	}
	q.Kind = "missing_price"
	q.Offset = 0
	if board, err := uc.ListPurchaseFollowups(t.Context(), q); err != nil || board.Total != 2 || board.Rows[0].Kind != "overdue" || board.Rows[0].Key != fmt.Sprintf("purchase_order:%d:%d", first.PurchaseOrderID, first.ID) {
		t.Fatalf("overlap identity %v %+v", err, board)
	}
	q.Kind = "overdue"
	q.Offset = 0
	out, err = uc.ListPurchaseFollowups(t.Context(), q)
	if err != nil || out.Total != 1 {
		t.Fatalf("filter before page: %+v %v", out, err)
	}
	client.PurchaseOrderItem.UpdateOneID(first.ID).ClearExpectedArrivalDate().SaveX(t.Context())
	q.Kind = "date"
	q.SelectedDate = "2026-11-10"
	q.StartDate = "2026-11-01"
	out, err = uc.ListPurchaseFollowups(t.Context(), q)
	if err != nil || out.Total != 2 || out.Days["2026-11-10"] != 2 || out.Rows[0].DateSource != "confirmed" {
		t.Fatalf("header fallback and calendar: %+v %v", out, err)
	}
	q.Confirmation = "confirmed"
	out, err = uc.ListPurchaseFollowups(t.Context(), q)
	if err != nil || out.Total != 1 {
		t.Fatalf("date source filter: %+v %v", out, err)
	}
	for _, tc := range []struct{ confirmation, source string }{
		{"confirmed", "confirmed"}, {"unconfirmed", "line"}, {"unconfirmed", "expected"},
	} {
		if tc.source == "expected" {
			client.PurchaseOrderItem.UpdateOneID(second.ID).ClearExpectedArrivalDate().SaveX(t.Context())
			client.PurchaseOrder.UpdateOneID(second.PurchaseOrderID).SetExpectedArrivalDate(future).SaveX(t.Context())
		}
		q.Confirmation = tc.confirmation
		for _, kind := range []string{"all", "po_stage", "period", "date", "scheduled"} {
			q.Kind = kind
			board, err := uc.ListPurchaseFollowups(t.Context(), q)
			if err != nil || board.Total != 1 || len(board.Rows) != 1 || board.Rows[0].SourceType != "purchase_order" || board.Rows[0].DateSource != tc.source || board.Counts["scheduled"] != 1 || board.Counts["po_stage"] != 1 || board.Days[q.SelectedDate] != 1 {
				t.Fatalf("%s/%s includes wrong task: %+v %v", tc.source, kind, board, err)
			}
		}
	}
	q.Kind = "date"
	q.Confirmation = "all"
	q.Keyword = "no%match_"
	out, err = uc.ListPurchaseFollowups(t.Context(), q)
	if err != nil || out.Total != 0 {
		t.Fatalf("literal keyword: %+v %v", out, err)
	}
	q.Keyword = ""
	q.Kind = "all"
	q.Access = biz.PurchaseFollowupAccess{}
	out, err = uc.ListPurchaseFollowups(t.Context(), q)
	if err != nil || out.Counts["missing_price"] != 0 || out.Rows[0].PriceStatus != "" {
		t.Fatalf("hidden price state: %+v %v", out, err)
	}
	client.PurchaseOrder.UpdateOneID(first.PurchaseOrderID).SetLifecycleStatus(biz.PurchaseOrderStatusDraft).SaveX(t.Context())
	client.PurchaseOrderItem.UpdateOneID(second.ID).SetLineStatus(biz.PurchaseOrderItemStatusClosed).SaveX(t.Context())
	out, err = uc.ListPurchaseFollowups(t.Context(), q)
	if err != nil || out.Total != 0 {
		t.Fatalf("draft and closed lines excluded: %+v %v", out, err)
	}
	q.Access.Commercial = true
	out, err = uc.ListPurchaseFollowups(t.Context(), q)
	if err != nil || out.Total != 1 || out.Rows[0].Kind != "not_due" || out.Rows[0].Quantity != "0" || out.Rows[0].PurchasedQuantity != "20" || len(out.Days) != 0 {
		t.Fatalf("closed missing price %v %+v", err, out)
	}
}

func TestPurchaseFollowupsScopeByEngineeringOrder(t *testing.T) {
	f := openProductionOrderRepoTest(t, "followup_engineering_scope")
	ctx := t.Context()
	sales := f.client.SalesOrder.Query().OnlyX(ctx)
	request := f.client.EngineeringMaterialRequest.Query().OnlyX(ctx)
	fixtures := inventoryTestFixtures{unitID: f.unitID, materialID: f.materialID}
	linked := f.client.PurchaseOrderItem.Query().Where(purchaseorderitem.HasPurchaseOrderWith(purchaseorder.EngineeringMaterialRequestID(request.ID))).OnlyX(ctx)
	unlinked := createApprovedPurchaseOrderItemForReceiptTest(t, ctx, f.client, fixtures, "FOLLOWUP-OTHER", decimal.NewFromInt(1))
	for _, id := range []int{linked.ID, unlinked.ID} {
		f.client.PurchaseOrderItem.UpdateOneID(id).ClearUnitPrice().ClearAmount().SaveX(ctx)
	}
	q := followupQuery()
	q.SalesOrderID, q.Kind = sales.ID, "missing_price"
	uc := biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(f.data, log.NewStdLogger(io.Discard)))
	out, err := uc.ListPurchaseFollowups(ctx, q)
	if err != nil || out.Total != 1 || out.Counts["missing_price"] != 1 || out.Rows[0].OrderID != linked.PurchaseOrderID {
		t.Fatalf("scoped purchase followup=%+v err=%v", out, err)
	}
	q.SalesOrderID, q.Keyword, q.SearchSales = 0, sales.OrderNo, true
	out, err = uc.ListPurchaseFollowups(ctx, q)
	if err != nil || out.Total != 1 || out.Rows[0].OrderID != linked.PurchaseOrderID {
		t.Fatalf("sales number scope %v %+v", err, out)
	}
	q.SearchSales = false
	out, err = uc.ListPurchaseFollowups(ctx, q)
	if err != nil || out.Total != 0 {
		t.Fatalf("sales search must require access %v %+v", err, out)
	}
	q.Keyword = ""
	q.SalesOrderID = sales.ID + 1
	out, err = uc.ListPurchaseFollowups(ctx, q)
	if err != nil || out.Total != 0 || len(out.Counts) != 0 || len(out.Days) != 0 {
		t.Fatalf("unlinked scope broadened: %+v %v", out, err)
	}
}

func TestPurchaseFollowupsPostgresDatesAndReceiptFacts(t *testing.T) {
	data, client := openInventoryPostgresTestData(t)
	pg := createInventoryPostgresFixtures(t, t.Context(), client)
	f := inventoryTestFixtures{unitID: pg.unitID, materialID: pg.materialID, warehouseID: pg.warehouseID, productWarehouseID: pg.productWarehouseID, productID: pg.productID}
	assertPurchaseFollowupDates(t, data, client, f, "PG-FU-"+pg.suffix)
	assertPurchaseFollowupReceiptFacts(t, partialInboundFixtureWithData(t, data, client, f, "PG-FUR-"+pg.suffix))
}
