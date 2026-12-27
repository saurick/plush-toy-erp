package service

import (
	"context"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/shopspring/decimal"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestStockReservationFromSalesOrderParamsKeepOnlyOperatorOwnedFields(t *testing.T) {
	in, ok := stockReservationFromSalesOrderCreateFromParams(map[string]any{
		"reservation_no":      "RSV-SKU-TRACE",
		"sales_order_id":      float64(8),
		"sales_order_item_id": float64(31),
		"warehouse_id":        float64(3),
		"quantity":            "5",
		"idempotency_key":     "RSV-SKU-TRACE",
	})
	if !ok {
		t.Fatal("expected stock reservation params to parse")
	}
	if in.SalesOrderID != 8 || in.SalesOrderItemID != 31 || in.WarehouseID != 3 {
		t.Fatalf("unexpected sourced reservation params: %#v", in)
	}
	for _, technicalField := range []string{"product_id", "product_sku_id", "unit_id", "source_type", "source_id"} {
		forged := map[string]any{
			"reservation_no":      "RSV-FORGED-" + technicalField,
			"sales_order_id":      float64(8),
			"sales_order_item_id": float64(31),
			"warehouse_id":        float64(3),
			"quantity":            "5",
			"idempotency_key":     "RSV-FORGED-" + technicalField,
			technicalField:        float64(999),
		}
		if _, ok := stockReservationFromSalesOrderCreateFromParams(forged); ok {
			t.Fatalf("technical field %s must be rejected", technicalField)
		}
	}
	productSkuID := 11
	salesOrderID := in.SalesOrderID
	salesOrderItemID := in.SalesOrderItemID
	out := stockReservationToAny(&biz.StockReservation{
		ID:               1,
		ReservationNo:    in.ReservationNo,
		Status:           biz.StockReservationStatusActive,
		SalesOrderID:     &salesOrderID,
		SalesOrderItemID: &salesOrderItemID,
		ProductID:        7,
		ProductSkuID:     &productSkuID,
		WarehouseID:      in.WarehouseID,
		UnitID:           2,
		Quantity:         in.Quantity,
		IdempotencyKey:   in.IdempotencyKey,
		ReservedAt:       time.Now(),
		CreatedAt:        time.Now(),
		UpdatedAt:        time.Now(),
	})
	if out["product_sku_id"] != 11 {
		t.Fatalf("expected reservation response product_sku_id 11, got %#v", out["product_sku_id"])
	}
}

func TestJsonrpcDispatcher_InventoryReadCannotWriteStockReservations(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	repo := &stockReservationModuleGateOperationalFactRepo{}
	admin := workflowJSONRPCAdmin(
		[]string{biz.WarehouseRoleKey},
		biz.PermissionWarehouseInventoryRead,
		biz.PermissionWarehouseOutboundConfirm,
		biz.PermissionSalesOrderUpdate,
	)
	j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)

	_, createRes, err := j.handleOperationalFact(ctx, "create_stock_reservation_from_sales_order", "inventory-read-create", stockReservationModuleGateParams(t))
	if err != nil {
		t.Fatalf("create reservation transport error: %v", err)
	}
	if createRes == nil || createRes.Code != errcode.PermissionDenied.Code || repo.createStockReservationCalls != 0 {
		t.Fatalf("broad read/update permissions wrote a reservation: result=%#v calls=%d", createRes, repo.createStockReservationCalls)
	}

	_, releaseRes, err := j.handleOperationalFact(ctx, "release_stock_reservation", "inventory-read-release", mustJSONRPCStruct(t, map[string]any{"id": 400}))
	if err != nil {
		t.Fatalf("release reservation transport error: %v", err)
	}
	if releaseRes == nil || releaseRes.Code != errcode.PermissionDenied.Code || repo.releaseStockReservationCalls != 0 {
		t.Fatalf("broad read/confirm permissions released a reservation: result=%#v calls=%d", releaseRes, repo.releaseStockReservationCalls)
	}
}

func stockReservationModuleGateParams(t *testing.T) *structpb.Struct {
	t.Helper()
	return mustJSONRPCStruct(t, map[string]any{
		"reservation_no":      "RSV-MODULE-GATE",
		"sales_order_id":      float64(11),
		"sales_order_item_id": float64(12),
		"warehouse_id":        float64(1),
		"quantity":            "8",
		"idempotency_key":     "RSV-MODULE-GATE",
	})
}

type stockReservationModuleGateOperationalFactRepo struct {
	stubBusinessDashboardOperationalFactRepo
	createStockReservationCalls              int
	lastStockReservationFromSalesOrderCreate *biz.StockReservationFromSalesOrderCreate
	releaseStockReservationCalls             int
}

func (r *stockReservationModuleGateOperationalFactRepo) ProductIsActive(context.Context, int) (bool, error) {
	return true, nil
}

func (r *stockReservationModuleGateOperationalFactRepo) UnitIsActive(context.Context, int) (bool, error) {
	return true, nil
}

func (r *stockReservationModuleGateOperationalFactRepo) WarehouseIsActive(context.Context, int) (bool, error) {
	return true, nil
}

func (r *stockReservationModuleGateOperationalFactRepo) CreateStockReservation(_ context.Context, in *biz.StockReservationCreate) (*biz.StockReservation, error) {
	return nil, biz.ErrBadParam
}

func (r *stockReservationModuleGateOperationalFactRepo) CreateStockReservationFromSalesOrder(_ context.Context, in *biz.StockReservationFromSalesOrderCreate) (*biz.StockReservation, error) {
	r.createStockReservationCalls++
	copy := *in
	r.lastStockReservationFromSalesOrderCreate = &copy
	now := time.Now()
	salesOrderID := in.SalesOrderID
	salesOrderItemID := in.SalesOrderItemID
	return &biz.StockReservation{
		ID:               400,
		ReservationNo:    in.ReservationNo,
		Status:           biz.StockReservationStatusActive,
		SalesOrderID:     &salesOrderID,
		SalesOrderItemID: &salesOrderItemID,
		ProductID:        101,
		WarehouseID:      in.WarehouseID,
		UnitID:           102,
		LotID:            in.LotID,
		Quantity:         in.Quantity,
		IdempotencyKey:   in.IdempotencyKey,
		ReservedAt:       in.ReservedAt,
		CreatedAt:        now,
		UpdatedAt:        now,
	}, nil
}

func (r *stockReservationModuleGateOperationalFactRepo) ReleaseStockReservation(_ context.Context, id int) (*biz.StockReservation, error) {
	r.releaseStockReservationCalls++
	now := time.Now()
	return &biz.StockReservation{
		ID:         id,
		Status:     biz.StockReservationStatusReleased,
		Quantity:   decimal.RequireFromString("8"),
		ReservedAt: now,
		ReleasedAt: &now,
		CreatedAt:  now,
		UpdatedAt:  now,
	}, nil
}
