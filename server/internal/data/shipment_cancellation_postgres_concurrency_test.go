package data

import (
	"context"
	"errors"
	"fmt"
	"io"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent/inventorytxn"
	"server/internal/data/model/ent/processinstance"
	"server/internal/data/model/ent/qualityinspection"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

func TestOperationalFactPostgresShipmentCancelVsFinishedGoodsProcessStartUsesOneSourceLock(t *testing.T) {
	ctx, cancelContext := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancelContext()
	data, client := openPurchaseReceiptPostgresTestData(t)
	logger := log.NewStdLogger(io.Discard)
	fixtures := createInventoryPostgresFixtures(t, ctx, client)
	actor := client.AdminUser.Create().SetUsername("shipment-process-race-" + fixtures.suffix).SetPasswordHash("test-password-hash").SaveX(ctx)
	factUC := biz.NewOperationalFactUsecase(NewOperationalFactRepo(data, logger))
	processRepo := NewProcessRuntimeRepo(data, logger)

	for _, cancelFirst := range []bool{true, false} {
		name := "process_first"
		if cancelFirst {
			name = "cancel_first"
		}
		t.Run(name, func(t *testing.T) {
			created := createPostgresShipmentCancellationRaceDraft(t, ctx, factUC, fixtures, "PROCESS-"+name, nil)
			start := func() error {
				_, _, err := processRepo.CreateProcessInstanceFromSource(ctx, sourceBoundProcessCreate(
					biz.ProcessKeyFinishedGoodsDelivery,
					"shipment",
					created.ID,
					"shipment-process-race/"+name+"/"+fixtures.suffix,
				), actor.ID)
				return err
			}
			cancel := func() error {
				_, err := factUC.CancelShippedShipmentWithActor(ctx, created.ID, actor.ID)
				return err
			}
			first, second := start, cancel
			if cancelFirst {
				first, second = cancel, start
			}
			firstErr, secondErr := runPostgresSourceLockRace(t, ctx, data, "shipments", created.ID, first, second)
			current := client.Shipment.GetX(ctx, created.ID)
			processCount := client.ProcessInstance.Query().Where(
				processinstance.ProcessKey(biz.ProcessKeyFinishedGoodsDelivery),
				processinstance.BusinessRefType("shipment"),
				processinstance.BusinessRefID(created.ID),
			).CountX(ctx)
			if cancelFirst {
				if firstErr != nil || !errors.Is(secondErr, biz.ErrBadParam) || current.Status != biz.ShipmentStatusCancelled || processCount != 0 {
					t.Fatalf("cancel-first first=%v second=%v status=%s processes=%d", firstErr, secondErr, current.Status, processCount)
				}
				return
			}
			if firstErr != nil || !errors.Is(secondErr, biz.ErrShipmentCancellationProcessActive) || current.Status != biz.ShipmentStatusDraft || processCount != 1 {
				t.Fatalf("process-first first=%v second=%v status=%s processes=%d", firstErr, secondErr, current.Status, processCount)
			}
		})
	}
}

func TestOperationalFactPostgresShipmentCancelVsFinishedGoodsQualityCreateUsesOneSourceLock(t *testing.T) {
	ctx, cancelContext := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancelContext()
	data, client := openPurchaseReceiptPostgresTestData(t)
	logger := log.NewStdLogger(io.Discard)
	fixtures := createInventoryPostgresFixtures(t, ctx, client)
	actor := client.AdminUser.Create().SetUsername("shipment-quality-race-" + fixtures.suffix).SetPasswordHash("test-password-hash").SaveX(ctx)
	factUC := biz.NewOperationalFactUsecase(NewOperationalFactRepo(data, logger))
	inventoryUC := biz.NewInventoryUsecase(NewInventoryRepo(data, logger))
	lot := client.InventoryLot.Create().
		SetSubjectType(biz.InventorySubjectProduct).
		SetSubjectID(fixtures.productID).
		SetLotNo("SHIP-QUALITY-RACE-" + fixtures.suffix).
		SetStatus(biz.InventoryLotActive).
		SaveX(ctx)

	for _, cancelFirst := range []bool{true, false} {
		name := "quality_first"
		if cancelFirst {
			name = "cancel_first"
		}
		t.Run(name, func(t *testing.T) {
			created := createPostgresShipmentCancellationRaceDraft(t, ctx, factUC, fixtures, "QUALITY-"+name, &lot.ID)
			createQuality := func() error {
				_, err := inventoryUC.CreateFinishedGoodsQualityInspectionDraft(ctx, &biz.QualityInspectionCreate{
					InspectionNo:   "SHIP-QUALITY-RACE-" + name + "-" + fixtures.suffix,
					SourceID:       created.ID,
					InventoryLotID: lot.ID,
					WarehouseID:    fixtures.productWarehouseID,
					SubjectID:      fixtures.productID,
				})
				return err
			}
			cancel := func() error {
				_, err := factUC.CancelShippedShipmentWithActor(ctx, created.ID, actor.ID)
				return err
			}
			first, second := createQuality, cancel
			if cancelFirst {
				first, second = cancel, createQuality
			}
			firstErr, secondErr := runPostgresSourceLockRace(t, ctx, data, "shipments", created.ID, first, second)
			current := client.Shipment.GetX(ctx, created.ID)
			qualityCount := client.QualityInspection.Query().Where(
				qualityinspection.SourceType(biz.QualityInspectionSourceShipment),
				qualityinspection.SourceID(created.ID),
				qualityinspection.InspectionType(biz.QualityInspectionTypeFinishedGoods),
			).CountX(ctx)
			if cancelFirst {
				if firstErr != nil || !errors.Is(secondErr, biz.ErrBadParam) || current.Status != biz.ShipmentStatusCancelled || qualityCount != 0 {
					t.Fatalf("cancel-first first=%v second=%v status=%s inspections=%d", firstErr, secondErr, current.Status, qualityCount)
				}
				return
			}
			if firstErr != nil || !errors.Is(secondErr, biz.ErrShipmentQualityPending) || current.Status != biz.ShipmentStatusDraft || qualityCount != 1 {
				t.Fatalf("quality-first first=%v second=%v status=%s inspections=%d", firstErr, secondErr, current.Status, qualityCount)
			}
		})
	}
}

func createPostgresShipmentCancellationRaceDraft(
	t *testing.T,
	ctx context.Context,
	uc *biz.OperationalFactUsecase,
	fixtures inventoryPostgresFixtures,
	label string,
	lotID *int,
) *biz.Shipment {
	t.Helper()
	created, err := uc.CreateShipmentDraftWithItems(ctx, &biz.ShipmentCreateWithItems{
		Shipment: &biz.ShipmentCreate{
			ShipmentNo:     fmt.Sprintf("SHIP-CANCEL-RACE-%s-%s", label, fixtures.suffix),
			IdempotencyKey: fmt.Sprintf("shipment-cancel-race/%s/%s", label, fixtures.suffix),
		},
		Items: []*biz.ShipmentItemCreate{{
			ProductID: fixtures.productID, WarehouseID: fixtures.productWarehouseID, UnitID: fixtures.unitID,
			LotID: lotID, Quantity: decimal.NewFromInt(1),
		}},
	})
	if err != nil {
		t.Fatalf("create postgres shipment race fixture %s: %v", label, err)
	}
	return created
}

func TestOperationalFactPostgresCancelOppositeShipmentLines(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	data, client := openInventoryPostgresTestData(t)
	f := createInventoryPostgresFixtures(t, ctx, client)
	logger := log.NewStdLogger(io.Discard)
	repo, inv := NewOperationalFactRepo(data, logger), NewInventoryRepo(data, logger)
	products := []int{f.productID, createTestProduct(t, ctx, client, f.unitID, "REV-"+f.suffix).ID}
	for _, id := range products {
		_, err := inv.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{
			SubjectType: biz.InventorySubjectProduct, SubjectID: id, WarehouseID: f.productWarehouseID, UnitID: f.unitID,
			Direction: 1, TxnType: biz.InventoryTxnIn, Quantity: decimal.NewFromInt(3), SourceType: "SHIP_CANCEL_TEST", IdempotencyKey: fmt.Sprintf("rev-%s-%d", f.suffix, id),
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	customer := createSalesOrderTestCustomer(t, ctx, client, "C-REV-"+f.suffix, true)
	var ids []int
	for i := 0; i < 2; i++ {
		no := fmt.Sprintf("REV-%s-%d", f.suffix, i)
		sales := biz.NewSalesOrderUsecase(NewSalesOrderRepo(data, logger))
		order, err := sales.CreateSalesOrder(ctx, &biz.SalesOrderMutation{OrderNo: no, CustomerID: customer.ID, OrderDate: time.Now(), Currency: biz.FinanceCurrencyCNY, TaxMode: stringPtr(biz.SalesOrderTaxModeNone), FreightTerms: stringPtr(biz.SalesOrderFreightTermsExcluded), QuotedFreightAmount: &decimal.Zero})
		if err != nil {
			t.Fatal(err)
		}
		var items []*biz.ShipmentItemCreate
		price := decimal.NewFromInt(1)
		for j := 0; j < 2; j++ {
			product := products[(i+j)%2]
			line, err := sales.AddSalesOrderItem(ctx, &biz.SalesOrderItemMutation{SalesOrderID: order.ID, LineNo: j + 1, ProductID: product, UnitID: f.unitID, UnitPrice: &price, OrderedQuantity: decimal.NewFromInt(3)})
			if err != nil {
				t.Fatal(err)
			}
			items = append(items, &biz.ShipmentItemCreate{ProductID: product, SalesOrderItemID: &line.ID, WarehouseID: f.productWarehouseID, UnitID: f.unitID, Quantity: decimal.NewFromInt(1)})
		}
		if _, err = sales.SubmitSalesOrder(ctx, order.ID); err != nil {
			t.Fatal(err)
		}
		if _, err = sales.ActivateSalesOrder(ctx, order.ID); err != nil {
			t.Fatal(err)
		}
		doc, err := repo.CreateShipmentDraftWithItems(ctx, &biz.ShipmentCreateWithItems{Shipment: &biz.ShipmentCreate{ShipmentNo: no, SalesOrderID: &order.ID, CustomerID: &customer.ID, IdempotencyKey: no}, Items: items})
		if err != nil {
			t.Fatal(err)
		}
		submitAndCompleteShipmentReleaseTaskForTest(t, ctx, data, client, doc.ID)
		if _, err = repo.ShipShipment(ctx, doc.ID); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, doc.ID)
	}
	// 先挡住 A。反序事务若先占 B，再释放 A 时就会相互等待。
	blocker, err := data.sqldb.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = blocker.Rollback() }()
	var row int
	if err = blocker.QueryRowContext(ctx, "SELECT id FROM inventory_balances WHERE subject_type=$1 AND subject_id=$2 AND warehouse_id=$3 FOR UPDATE", biz.InventorySubjectProduct, products[0], f.productWarehouseID).Scan(&row); err != nil {
		t.Fatal(err)
	}
	results := make(chan error, 2)
	for i, id := range ids {
		go func(id int) { _, e := repo.CancelShippedShipment(ctx, id); results <- e }(id)
		waitForPostgresBlockedQueryCount(t, ctx, data.sqldb, "inventory_balances", i+1)
	}
	if err = blocker.Rollback(); err != nil {
		t.Fatal(err)
	}
	for range ids {
		if e := <-results; e != nil {
			t.Error(e)
		}
	}
	for _, id := range ids {
		if client.Shipment.GetX(ctx, id).Status != biz.ShipmentStatusCancelled {
			t.Fatalf("shipment %d not cancelled", id)
		}
		if _, err = repo.CancelShippedShipment(ctx, id); err != nil {
			t.Fatal(err)
		}
		original := client.InventoryTxn.Query().Where(inventorytxn.SourceType(biz.ShipmentSourceType), inventorytxn.SourceID(id), inventorytxn.TxnType(biz.InventoryTxnOut)).AllX(ctx)
		if len(original) != 2 {
			t.Fatalf("outbound count %d", len(original))
		}
		for _, txn := range original {
			reversal := client.InventoryTxn.Query().Where(inventorytxn.ReversalOfTxnID(txn.ID)).OnlyX(ctx)
			if reversal.Direction != 1 || !reversal.Quantity.Equal(txn.Quantity) {
				t.Fatalf("invalid reversal %d", txn.ID)
			}
		}
	}
	for _, id := range products {
		balance, err := inv.GetInventoryBalance(ctx, biz.InventoryBalanceKey{SubjectType: biz.InventorySubjectProduct, SubjectID: id, UnitID: f.unitID, WarehouseID: f.productWarehouseID})
		if err != nil || !balance.Quantity.Equal(decimal.NewFromInt(3)) {
			t.Fatalf("restored balance: %v %v", balance, err)
		}
	}
}
