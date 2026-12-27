package service

import (
	"context"
	"reflect"
	"strings"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/shopspring/decimal"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestShipmentAggregateItemParamsPreserveProductSKUTraceability(t *testing.T) {
	manualTotalNetWeightG := decimal.RequireFromString("12.345600")
	aggregate, ok := shipmentCreateWithItemsFromParams(map[string]any{
		"shipment_no":        "SHP-SKU-TRACE",
		"idempotency_key":    "SHP-SKU-TRACE",
		"total_net_weight_g": manualTotalNetWeightG.StringFixed(6),
		"items": []any{map[string]any{
			"sales_order_item_id": float64(31),
			"product_id":          float64(7),
			"product_sku_id":      float64(11),
			"warehouse_id":        float64(3),
			"unit_id":             float64(2),
			"quantity":            "5",
		}},
	})
	if !ok {
		t.Fatal("expected shipment aggregate params to parse")
	}
	in := aggregate.Items[0]
	if in.ProductSkuID == nil || *in.ProductSkuID != 11 {
		t.Fatalf("expected product sku id 11, got %#v", in.ProductSkuID)
	}
	if aggregate.Shipment.TotalNetWeightG == nil || !aggregate.Shipment.TotalNetWeightG.Equal(manualTotalNetWeightG) {
		t.Fatalf("expected manual shipment total net weight, got %#v", aggregate.Shipment.TotalNetWeightG)
	}
	forgedSnapshotParams := map[string]any{
		"product_id": 1, "warehouse_id": 1, "unit_id": 1, "quantity": "1", "amount_snapshot": "999999",
	}
	if _, ok := shipmentItemCreateFromParams(forgedSnapshotParams); ok {
		t.Fatal("shipment item parser accepted caller-supplied finance snapshot")
	}

	snapshot := decimal.RequireFromString("0.425000")
	unitPriceSnapshot := decimal.RequireFromString("25.100000")
	amountSnapshot := decimal.RequireFromString("125.500000")
	currencySnapshot := biz.FinanceCurrencyCNY
	out := shipmentItemToAny(&biz.ShipmentItem{
		ID:                     1,
		ShipmentID:             9,
		SalesOrderItemID:       in.SalesOrderItemID,
		ProductID:              in.ProductID,
		ProductSkuID:           in.ProductSkuID,
		WarehouseID:            in.WarehouseID,
		UnitID:                 in.UnitID,
		Quantity:               in.Quantity,
		UnitNetWeightGSnapshot: &snapshot,
		UnitPriceSnapshot:      &unitPriceSnapshot,
		AmountSnapshot:         &amountSnapshot,
		CurrencySnapshot:       &currencySnapshot,
	})
	if !reflect.DeepEqual(out["product_sku_id"], 11) {
		t.Fatalf("expected product_sku_id in response, got %#v", out)
	}
	if out["unit_net_weight_g_snapshot"] != "0.425" {
		t.Fatalf("expected shipment item net weight snapshot decimal string, got %#v", out)
	}
	if out["unit_price_snapshot"] != "25.1" || out["amount_snapshot"] != "125.5" || out["currency_snapshot"] != biz.FinanceCurrencyCNY {
		t.Fatalf("expected shipment item finance snapshots, got %#v", out)
	}

	shipmentOut := shipmentToAny(&biz.Shipment{TotalNetWeightG: &manualTotalNetWeightG})
	if shipmentOut["total_net_weight_g"] != "12.3456" {
		t.Fatalf("expected shipment total net weight decimal string, got %#v", shipmentOut)
	}
	if _, exposed := shipmentOut["requested_total_net_weight_g"]; exposed {
		t.Fatalf("internal create-intent weight must not be exposed: %#v", shipmentOut)
	}
	if shipmentToAny(&biz.Shipment{})["total_net_weight_g"] != nil || shipmentItemToAny(&biz.ShipmentItem{})["unit_net_weight_g_snapshot"] != nil || shipmentItemToAny(&biz.ShipmentItem{})["amount_snapshot"] != nil || shipmentItemToAny(&biz.ShipmentItem{})["currency_snapshot"] != nil {
		t.Fatal("expected unknown shipment weights to serialize as null")
	}

	for _, quantity := range []string{"0.0000001", "100000000000000", "1e-2147483648", strings.Repeat("9", 1<<20)} {
		if parsed, ok := shipmentCreateWithItemsFromParams(map[string]any{
			"shipment_no":     "SHP-INVALID-QUANTITY",
			"idempotency_key": "SHP-INVALID-QUANTITY",
			"items": []any{map[string]any{
				"product_id": 1, "warehouse_id": 1, "unit_id": 1, "quantity": quantity,
			}},
		}); ok || parsed != nil {
			t.Fatalf("invalid shipment quantity parsed: ok=%t", ok)
		}
	}
	if parsed, ok := shipmentCreateWithItemsFromParams(map[string]any{
		"shipment_no":     "SHP-NUMBER-QUANTITY",
		"idempotency_key": "SHP-NUMBER-QUANTITY",
		"items": []any{map[string]any{
			"product_id": 1, "warehouse_id": 1, "unit_id": 1, "quantity": float64(1.25),
		}},
	}); ok || parsed != nil {
		t.Fatalf("shipment JSON-number quantity must be rejected: %#v ok=%t", parsed, ok)
	}
}

func TestJsonrpcDispatcher_ShipmentManualTotalNetWeightContract(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	admin := workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionShipmentCreate)
	repo := &shipmentModuleGateOperationalFactRepo{}
	j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)

	params := func(no string, weight any) *structpb.Struct {
		return mustJSONRPCStruct(t, map[string]any{
			"shipment_no":        no,
			"idempotency_key":    no,
			"total_net_weight_g": weight,
			"items": []any{map[string]any{
				"product_id": 1, "warehouse_id": 1, "unit_id": 1, "quantity": "1",
			}},
		})
	}

	_, res, err := j.handleOperationalFact(ctx, "create_shipment_with_items", "valid-total-weight", params("SHP-WEIGHT-VALID", "12.345600"))
	if err != nil || res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("create shipment with manual total: result=%#v err=%v", res, err)
	}
	if repo.lastShipmentCreate == nil || repo.lastShipmentCreate.Shipment.TotalNetWeightG == nil || !repo.lastShipmentCreate.Shipment.TotalNetWeightG.Equal(decimal.RequireFromString("12.3456")) {
		t.Fatalf("manual total not forwarded to usecase repo: %#v", repo.lastShipmentCreate)
	}
	shipmentData := res.Data.AsMap()["shipment"].(map[string]any)
	if shipmentData["total_net_weight_g"] != "12.3456" {
		t.Fatalf("manual total response = %#v, want decimal string", shipmentData["total_net_weight_g"])
	}

	for _, tc := range []struct {
		name   string
		weight any
	}{
		{name: "not-a-number", weight: "not-a-number"},
		{name: "zero", weight: "0"},
		{name: "over-precision", weight: "0.0000001"},
		{name: "overflow", weight: "100000000000000"},
		{name: "json-number", weight: float64(12.3456)},
		{name: "large-json-number", weight: float64(99999999999999.99)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			callsBefore := repo.createShipmentWithItemsCalls
			_, invalidRes, handleErr := j.handleOperationalFact(ctx, "create_shipment_with_items", tc.name, params("SHP-WEIGHT-"+strings.ToUpper(tc.name), tc.weight))
			if handleErr != nil || invalidRes == nil || invalidRes.Code != errcode.InvalidParam.Code {
				t.Fatalf("invalid total result=%#v err=%v", invalidRes, handleErr)
			}
			if repo.createShipmentWithItemsCalls != callsBefore {
				t.Fatalf("invalid total reached repo, calls=%d want %d", repo.createShipmentWithItemsCalls, callsBefore)
			}
		})
	}

	parsed, ok := shipmentCreateWithItemsFromParams(params("SHP-WEIGHT-NULL", nil).AsMap())
	if !ok || parsed.Shipment.TotalNetWeightG != nil {
		t.Fatalf("explicit null total parse = %#v ok=%t, want nil true", parsed, ok)
	}
}

func TestJsonrpcDispatcher_ShipmentAPIRequiresDedicatedShipmentPermissions(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()

	oldOutboundAdmin := workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, biz.PermissionWarehouseOutboundRead, biz.PermissionWarehouseOutboundConfirm)
	j := newOperationalFactJSONRPCTestData(t, oldOutboundAdmin)
	_, listRes, err := j.handleOperationalFact(ctx, "list_shipments", "1", mustJSONRPCStruct(t, map[string]any{"limit": 20}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if listRes == nil || listRes.Code != errcode.PermissionDenied.Code {
		t.Fatalf("expected shipment read permission denied, got %#v", listRes)
	}

	readAdmin := workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, biz.PermissionShipmentRead)
	j = newOperationalFactJSONRPCTestData(t, readAdmin)
	_, listRes, err = j.handleOperationalFact(ctx, "list_shipments", "2", mustJSONRPCStruct(t, map[string]any{"limit": 20}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if listRes == nil || listRes.Code != errcode.OK.Code {
		t.Fatalf("expected shipment read OK, got %#v", listRes)
	}

	createAdmin := workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionShipmentCreate)
	withItemsParams := mustJSONRPCStruct(t, map[string]any{
		"shipment_no":     "SHP-JSONRPC-WITH-ITEMS-001",
		"idempotency_key": "SHP-JSONRPC-WITH-ITEMS-001",
		"items": []any{
			map[string]any{
				"product_id":   1,
				"warehouse_id": 1,
				"unit_id":      1,
				"quantity":     "1",
			},
		},
	})
	j = newOperationalFactJSONRPCTestData(t, oldOutboundAdmin)
	_, createWithItemsRes, err := j.handleOperationalFact(ctx, "create_shipment_with_items", "4a", withItemsParams)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if createWithItemsRes == nil || createWithItemsRes.Code != errcode.PermissionDenied.Code {
		t.Fatalf("expected shipment create-with-items permission denied, got %#v", createWithItemsRes)
	}
	j = newOperationalFactJSONRPCTestData(t, createAdmin)
	_, createWithItemsRes, err = j.handleOperationalFact(ctx, "create_shipment_with_items", "4b", withItemsParams)
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if createWithItemsRes == nil || createWithItemsRes.Code != errcode.ResourceNotFound.Code {
		t.Fatalf("expected usecase to run after shipment create-with-items permission, got %#v", createWithItemsRes)
	}

	shipAdmin := workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionShipmentShip)
	j = newOperationalFactJSONRPCTestData(t, shipAdmin)
	_, shipRes, err := j.handleOperationalFact(ctx, "ship_shipment", "5", mustJSONRPCStruct(t, map[string]any{"id": 99}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if shipRes == nil || shipRes.Code != errcode.InvalidParam.Code {
		t.Fatalf("expected usecase to run after shipment ship permission, got %#v", shipRes)
	}

	cancelAdmin := workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionShipmentCancel)
	j = newOperationalFactJSONRPCTestData(t, cancelAdmin)
	_, cancelRes, err := j.handleOperationalFact(ctx, "cancel_shipment", "6", mustJSONRPCStruct(t, map[string]any{"id": 99}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if cancelRes == nil || cancelRes.Code != errcode.InvalidParam.Code {
		t.Fatalf("expected usecase to run after shipment cancel permission, got %#v", cancelRes)
	}
}

func TestJsonrpcDispatcher_ShipmentSplitWriteMethodsAreRemoved(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	admin := workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionShipmentCreate)
	j := newOperationalFactJSONRPCTestData(t, admin)

	for _, method := range []string{"create_shipment", "createShipment", "add_shipment_item", "addShipmentItem"} {
		t.Run(method, func(t *testing.T) {
			_, res, err := j.handleOperationalFact(ctx, method, "removed-shipment-split-write", mustJSONRPCStruct(t, map[string]any{}))
			if err != nil {
				t.Fatalf("expected nil err, got %v", err)
			}
			if res == nil || res.Code != errcode.UnknownMethod.Code || res.Code != 40020 {
				t.Fatalf("expected removed method %s to return UnknownMethod 40020, got %#v", method, res)
			}
		})
	}
}

func TestJsonrpcDispatcher_ShipmentAPIRequiresEnabledModules(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	admin := workflowJSONRPCAdmin(
		[]string{biz.SalesRoleKey, biz.WarehouseRoleKey},
		biz.PermissionShipmentCreate,
		biz.PermissionShipmentRead,
		biz.PermissionShipmentShip,
		biz.PermissionShipmentCancel,
	)
	repo := &shipmentModuleGateOperationalFactRepo{}
	j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)

	readOnlyShipmentConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.06.28.shipments-read-only",
		"shipments",
		"read_only",
	)
	activateOperationalFactTestCustomerConfig(t, j, readOnlyShipmentConfig)

	_, createRes, err := j.handleOperationalFact(ctx, "create_shipment_with_items", "read-only-create", mustJSONRPCStruct(t, map[string]any{
		"shipment_no":     "SHIP-MODULE-READONLY",
		"idempotency_key": "SHIP-MODULE-READONLY",
		"items": []any{map[string]any{
			"product_id": 1, "warehouse_id": 1, "unit_id": 1, "quantity": "1",
		}},
	}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if createRes == nil || createRes.Code != errcode.BusinessRuleViolation.Code {
		t.Fatalf("expected read_only shipments create rejected, got %#v", createRes)
	}
	if repo.createShipmentWithItemsCalls != 0 {
		t.Fatalf("read_only shipments must not create shipment aggregate, got %d calls", repo.createShipmentWithItemsCalls)
	}
	_, listRes, err := j.handleOperationalFact(ctx, "list_shipments", "read-after-read-only", mustJSONRPCStruct(t, map[string]any{"limit": 20}))
	if err != nil {
		t.Fatalf("expected nil err listing historical shipments, got %v", err)
	}
	if listRes == nil || listRes.Code != errcode.OK.Code {
		t.Fatalf("expected list_shipments to remain available for historical read, got %#v", listRes)
	}

	enabledConfig := customerConfigPublishParamsForRevision(t, "2026.06.28.shipments-enabled")
	activateOperationalFactTestCustomerConfig(t, j, enabledConfig)
	_, createWithItemsRes, err := j.handleOperationalFact(ctx, "create_shipment_with_items", "enabled-create-with-items", mustJSONRPCStruct(t, map[string]any{
		"shipment_no":     "SHIP-MODULE-WITH-ITEMS",
		"idempotency_key": "SHIP-MODULE-WITH-ITEMS",
		"items": []any{
			map[string]any{
				"product_id":   1,
				"warehouse_id": 1,
				"unit_id":      1,
				"quantity":     "1",
			},
		},
	}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if createWithItemsRes == nil || createWithItemsRes.Code != errcode.OK.Code {
		t.Fatalf("expected enabled create-with-items OK, got %#v", createWithItemsRes)
	}
	_, shipRes, err := j.handleOperationalFact(ctx, "ship_shipment", "enabled-ship", mustJSONRPCStruct(t, map[string]any{"id": 100}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if shipRes == nil || shipRes.Code != errcode.OK.Code {
		t.Fatalf("expected enabled ship OK, got %#v", shipRes)
	}
	if repo.shipShipmentActorID != 7 {
		t.Fatalf("expected authenticated direct shipment actor 7, got %d", repo.shipShipmentActorID)
	}
	_, invalidCancel, err := j.handleOperationalFact(ctx, "cancel_shipment", "fractional-cancel", mustJSONRPCStruct(t, map[string]any{"id": 100.5}))
	if err != nil || invalidCancel == nil || invalidCancel.Code != errcode.InvalidParam.Code || repo.cancelShipmentActorID != 0 {
		t.Fatalf("fractional cancellation must fail before the repository: %#v, actor=%d, err=%v", invalidCancel, repo.cancelShipmentActorID, err)
	}
	_, cancelRes, err := j.handleOperationalFact(ctx, "cancel_shipment", "enabled-cancel", mustJSONRPCStruct(t, map[string]any{"id": 100}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if cancelRes == nil || cancelRes.Code != errcode.OK.Code {
		t.Fatalf("expected enabled cancel OK, got %#v", cancelRes)
	}
	if repo.cancelShipmentActorID != 7 {
		t.Fatalf("expected authenticated shipment cancellation actor 7, got %d", repo.cancelShipmentActorID)
	}

	readOnlyInventoryConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.06.28.shipment-inventory-read-only",
		"inventory",
		"read_only",
	)
	activateOperationalFactTestCustomerConfig(t, j, readOnlyInventoryConfig)

	_, shipReadOnlyRes, err := j.handleOperationalFact(ctx, "ship_shipment", "inventory-read-only-ship", mustJSONRPCStruct(t, map[string]any{"id": 100}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if shipReadOnlyRes == nil || shipReadOnlyRes.Code != errcode.BusinessRuleViolation.Code {
		t.Fatalf("expected inventory read_only ship rejected, got %#v", shipReadOnlyRes)
	}
	_, cancelReadOnlyRes, err := j.handleOperationalFact(ctx, "cancel_shipment", "inventory-read-only-cancel", mustJSONRPCStruct(t, map[string]any{"id": 100}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if cancelReadOnlyRes == nil || cancelReadOnlyRes.Code != errcode.BusinessRuleViolation.Code {
		t.Fatalf("expected inventory read_only cancel rejected, got %#v", cancelReadOnlyRes)
	}
	if repo.shipShipmentCalls != 1 || repo.cancelShipmentCalls != 1 {
		t.Fatalf("inventory read_only must not call ship/cancel again, ship=%d cancel=%d", repo.shipShipmentCalls, repo.cancelShipmentCalls)
	}

	for _, workflowState := range []string{"read_only", "disabled"} {
		workflowConfig := customerConfigPublishParamsWithRevisionAndModuleState(
			t,
			customerConfigPublishParams(t),
			"2026.07.17.shipment-cancel-workflow-"+workflowState,
			workflowModuleKeyTasks,
			workflowState,
		)
		activateOperationalFactTestCustomerConfig(t, j, workflowConfig)
		_, result, err := j.handleOperationalFact(ctx, "cancel_shipment", "workflow-"+workflowState+"-cancel", mustJSONRPCStruct(t, map[string]any{"id": 100}))
		if err != nil {
			t.Fatalf("workflow %s cancel transport error: %v", workflowState, err)
		}
		if result == nil || result.Code != errcode.BusinessRuleViolation.Code {
			t.Fatalf("workflow %s must reject shipment cancel, got %#v", workflowState, result)
		}
		if repo.cancelShipmentCalls != 1 {
			t.Fatalf("workflow %s must stop shipment cancel before usecase, calls=%d", workflowState, repo.cancelShipmentCalls)
		}
	}
}

type shipmentModuleGateOperationalFactRepo struct {
	stubBusinessDashboardOperationalFactRepo
	createShipmentWithItemsCalls int
	lastShipmentCreate           *biz.ShipmentCreateWithItems
	shipShipmentCalls            int
	shipShipmentActorID          int
	cancelShipmentCalls          int
	cancelShipmentActorID        int
}

func (r *shipmentModuleGateOperationalFactRepo) ProductIsActive(context.Context, int) (bool, error) {
	return true, nil
}

func (r *shipmentModuleGateOperationalFactRepo) UnitIsActive(context.Context, int) (bool, error) {
	return true, nil
}

func (r *shipmentModuleGateOperationalFactRepo) WarehouseIsActive(context.Context, int) (bool, error) {
	return true, nil
}

func (r *shipmentModuleGateOperationalFactRepo) CreateShipmentDraftWithItems(_ context.Context, in *biz.ShipmentCreateWithItems) (*biz.Shipment, error) {
	r.createShipmentWithItemsCalls++
	r.lastShipmentCreate = in
	now := time.Now()
	out := &biz.Shipment{
		ID:              101,
		ShipmentNo:      in.Shipment.ShipmentNo,
		Status:          biz.ShipmentStatusDraft,
		IdempotencyKey:  in.Shipment.IdempotencyKey,
		TotalNetWeightG: in.Shipment.TotalNetWeightG,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	for idx, item := range in.Items {
		out.Items = append(out.Items, &biz.ShipmentItem{
			ID:               idx + 1,
			ShipmentID:       out.ID,
			SalesOrderItemID: item.SalesOrderItemID,
			ProductID:        item.ProductID,
			ProductSkuID:     item.ProductSkuID,
			WarehouseID:      item.WarehouseID,
			UnitID:           item.UnitID,
			LotID:            item.LotID,
			Quantity:         item.Quantity,
			Note:             item.Note,
			CreatedAt:        now,
			UpdatedAt:        now,
		})
	}
	return out, nil
}

func (r *shipmentModuleGateOperationalFactRepo) ShipShipment(_ context.Context, shipmentID int) (*biz.Shipment, error) {
	r.shipShipmentCalls++
	now := time.Now()
	return &biz.Shipment{
		ID:        shipmentID,
		Status:    biz.ShipmentStatusShipped,
		ShippedAt: &now,
		CreatedAt: now,
		UpdatedAt: now,
	}, nil
}

func (r *shipmentModuleGateOperationalFactRepo) ShipShipmentWithActor(ctx context.Context, shipmentID int, actorID int) (*biz.Shipment, error) {
	r.shipShipmentActorID = actorID
	return r.ShipShipment(ctx, shipmentID)
}

func (r *shipmentModuleGateOperationalFactRepo) CancelShippedShipment(_ context.Context, shipmentID int) (*biz.Shipment, error) {
	r.cancelShipmentCalls++
	now := time.Now()
	return &biz.Shipment{
		ID:        shipmentID,
		Status:    biz.ShipmentStatusCancelled,
		CreatedAt: now,
		UpdatedAt: now,
	}, nil
}

func (r *shipmentModuleGateOperationalFactRepo) CancelShippedShipmentWithActor(ctx context.Context, shipmentID int, actorID int) (*biz.Shipment, error) {
	r.cancelShipmentActorID = actorID
	return r.CancelShippedShipment(ctx, shipmentID)
}
