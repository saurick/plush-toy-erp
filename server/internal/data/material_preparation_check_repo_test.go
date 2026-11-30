package data

import (
	"errors"
	"io"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent/purchaseorder"
	"server/internal/data/model/ent/purchaseorderitem"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

func TestMaterialPreparationCheckKeepsSourceQuantitiesAndWarehouseScope(t *testing.T) {
	ctx := t.Context()
	f := openProductionOrderRepoTest(t, "material_preparation")
	request := f.client.EngineeringMaterialRequest.Query().OnlyX(ctx)
	line := f.client.PurchaseOrderItem.Query().Where(purchaseorderitem.HasPurchaseOrderWith(
		purchaseorder.EngineeringMaterialRequestID(request.ID),
	)).OnlyX(ctx)
	// An order with the same material does not belong to this approval.
	fixtures := inventoryTestFixtures{unitID: f.unitID, materialID: f.materialID}
	createApprovedPurchaseOrderItemForReceiptTest(t, ctx, f.client, fixtures, "PREP-UNLINKED", decimal.NewFromInt(28))
	warehouse := createTestWarehouse(t, ctx, f.client, "PREP-RECEIVING")
	other := createTestWarehouse(t, ctx, f.client, "PREP-OTHER")
	inv := biz.NewInventoryUsecase(NewInventoryRepo(f.data, log.NewStdLogger(io.Discard)))
	register := func(no string, quantity int64) int {
		t.Helper()
		receipt, err := inv.CreatePurchaseReceiptFromPurchaseOrder(ctx, &biz.PurchaseReceiptFromPurchaseOrderCreate{
			PurchaseOrderID: line.PurchaseOrderID, IdempotencyKey: no, ReceiptNo: no,
			Lines: []biz.PurchaseReceiptOrderLine{{PurchaseOrderItemID: line.ID, WarehouseID: warehouse.ID, Quantity: decimal.NewFromInt(quantity)}},
		})
		if err != nil {
			t.Fatal(err)
		}
		return receipt.ID
	}
	postedID := register("PREP-POSTED", 4)
	inspections, _, err := inv.ListQualityInspections(ctx, biz.QualityInspectionFilter{PurchaseReceiptID: postedID, Limit: 20})
	if err != nil || len(inspections) != 1 {
		t.Fatalf("expected one inspection, got %v err=%v", len(inspections), err)
	}
	if _, err := inv.PassQualityInspection(ctx, approximateQualityInspectionDecision(inspections[0].ID, biz.QualityInspectionResultPass)); err != nil {
		t.Fatal(err)
	}
	if _, err := inv.PostPurchaseReceipt(ctx, postedID); err != nil {
		t.Fatal(err)
	}
	register("PREP-PENDING", 6)
	due := time.Date(2026, 12, 1, 0, 0, 0, 0, time.FixedZone("Asia/Shanghai", 8*3600))
	f.client.PurchaseOrderItem.UpdateOneID(line.ID).SetExpectedArrivalDate(due).SaveX(ctx)
	for _, bin := range []struct {
		lot, status string
		quantity    int64
	}{{"PREP-ACTIVE", biz.InventoryLotActive, 3}, {"PREP-HOLD", biz.InventoryLotHold, 9}} {
		lot := f.client.InventoryLot.Create().SetLotNo(bin.lot).SetSubjectType(biz.InventorySubjectMaterial).
			SetSubjectID(f.materialID).SetStatus(bin.status).SaveX(ctx)
		f.client.InventoryBalance.Create().SetSubjectType(biz.InventorySubjectMaterial).SetSubjectID(f.materialID).
			SetWarehouseID(other.ID).SetUnitID(f.unitID).SetLotID(lot.ID).SetQuantity(decimal.NewFromInt(bin.quantity)).SaveX(ctx)
	}
	uc := biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(f.data, log.NewStdLogger(io.Discard)))
	q := biz.MaterialPreparationQuery{RequestID: request.ID, Limit: 5, ReadReceipts: true, ReadInspections: true, ReadInventory: true,
		WarehouseScope: biz.WarehouseDataScope{Mode: biz.DataScopeModeAll}}
	check, err := uc.GetMaterialPreparationCheck(ctx, q)
	if err != nil || check.Total != 1 || len(check.Items) != 1 || check.SalesOrderID != request.SalesOrderID {
		t.Fatalf("check = %#v, error = %v", check, err)
	}
	row := check.Items[0]
	if !row.OrderedQuantity.Equal(line.PurchasedQuantity) || len(row.PurchaseOrders) != 1 || row.PurchaseOrders[0].ID != line.PurchaseOrderID {
		t.Fatalf("unexpected purchase sources: %v", row.PurchaseOrders)
	}
	assertDecimalEqual(t, *row.InboundQuantity, "4")
	assertDecimalEqual(t, *row.PendingInspectionQuantity, "6")
	assertDecimalEqual(t, *row.NotReceivedQuantity, line.PurchasedQuantity.Sub(decimal.NewFromInt(10)).String())
	assertDecimalEqual(t, *row.IssuableQuantity, "7")
	if row.NextExpectedArrivalDate == nil || *row.NextExpectedArrivalDate != "2026-12-01" {
		t.Fatalf("expected arrival date = %v", row.NextExpectedArrivalDate)
	}

	q.WarehouseScope = biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{warehouse.ID}}
	limited, err := uc.GetMaterialPreparationCheck(ctx, q)
	if err != nil || limited.ReceiptsReadable || limited.InspectionReadable || limited.InventoryScope != biz.DataScopeModeAssigned {
		t.Fatalf("limited check = %#v, error = %v", limited, err)
	}
	row = limited.Items[0]
	if row.InboundQuantity != nil || row.PendingInspectionQuantity != nil || row.NotReceivedQuantity != nil || row.NextExpectedArrivalDate != nil {
		t.Fatalf("whole-order receipt facts leaked into assigned warehouse view: %+v", row)
	}
	assertDecimalEqual(t, *row.IssuableQuantity, "4")
	q.RequestID = request.ID + 1
	if _, err := uc.GetMaterialPreparationCheck(ctx, q); !errors.Is(err, biz.ErrMaterialRequestNotFound) {
		t.Fatalf("unknown application should not broaden the read: %v", err)
	}
}
