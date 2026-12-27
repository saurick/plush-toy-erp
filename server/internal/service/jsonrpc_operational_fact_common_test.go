package service

import (
	"context"
	"io"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
	"google.golang.org/protobuf/types/known/structpb"
)

func newOperationalFactJSONRPCTestData(t *testing.T, admin *biz.AdminUser) *jsonrpcDispatcher {
	t.Helper()
	return newOperationalFactJSONRPCTestDataWithRepo(t, admin, &stubBusinessDashboardOperationalFactRepo{})
}

func newOperationalFactJSONRPCTestDataWithRepo(t *testing.T, admin *biz.AdminUser, repo biz.OperationalFactRepo) *jsonrpcDispatcher {
	t.Helper()
	logger := log.NewStdLogger(io.Discard)
	customerConfigUC := biz.NewCustomerConfigUsecase(newServiceCustomerConfigRepo())
	dispatcher := &jsonrpcDispatcher{
		log:                log.NewHelper(log.With(logger, "module", "service.jsonrpc.operational_fact.test")),
		adminManageUC:      newAllWarehouseScopeAdminUsecase(),
		adminReader:        stubAdminAccountReader{admin: admin},
		productionFactUC:   biz.NewProductionFactUsecase(repo),
		outsourcingFactUC:  biz.NewOutsourcingFactUsecase(repo),
		shipmentUC:         biz.NewShipmentUsecase(repo),
		stockReservationUC: biz.NewStockReservationUsecase(repo),
		financeFactUC:      biz.NewFinanceFactUsecase(repo),
		customerConfigUC:   customerConfigUC,
	}
	activateOperationalFactTestCustomerConfig(t, dispatcher, customerConfigPublishParams(t))
	return dispatcher
}

func activateOperationalFactTestCustomerConfig(t *testing.T, dispatcher *jsonrpcDispatcher, params *structpb.Struct) {
	t.Helper()
	if dispatcher == nil || dispatcher.customerConfigUC == nil {
		t.Fatalf("customerConfigUC missing")
	}
	in, ok := customerConfigPublishInputFromParams(params.AsMap())
	if !ok {
		t.Fatalf("invalid customer config params: %#v", params.AsMap())
	}
	published, err := dispatcher.customerConfigUC.PublishCustomerConfig(context.Background(), in, 1)
	if err != nil {
		t.Fatalf("publish customer config %s err = %v", in.Revision, err)
	}
	activatePublishedCustomerConfigForTest(t, dispatcher.customerConfigUC, in, published, 1)
}

func TestMapOperationalFactError_IdempotencyConflict(t *testing.T) {
	logger := log.NewStdLogger(io.Discard)
	dispatcher := &jsonrpcDispatcher{log: log.NewHelper(logger)}
	result := dispatcher.mapOperationalFactError(context.Background(), biz.ErrIdempotencyConflict)
	if result.Code != errcode.IdempotencyConflict.Code || result.Message != errcode.IdempotencyConflict.Message {
		t.Fatalf("unexpected idempotency conflict result: %#v", result)
	}
}

func TestMapOperationalFactError_ShipmentAndReservationGuards(t *testing.T) {
	logger := log.NewStdLogger(io.Discard)
	dispatcher := &jsonrpcDispatcher{log: log.NewHelper(logger)}
	tests := []struct {
		name    string
		err     error
		message string
		code    int32
	}{
		{name: "shipment source", err: biz.ErrShipmentSourceMismatch, code: errcode.InvalidParam.Code, message: "出货来源与销售订单、客户或订单行不一致，请刷新来源后重试"},
		{name: "order inactive", err: biz.ErrShipmentOrderNotActive, code: errcode.BusinessRuleViolation.Code, message: "销售订单尚未生效或已关闭，不能确认出货"},
		{name: "shipment quantity", err: biz.ErrShipmentQuantityExceeded, code: errcode.BusinessRuleViolation.Code, message: "本次出货将超过销售订单行剩余可出货数量"},
		{name: "reservation split", err: biz.ErrShipmentReservationSplit, code: errcode.BusinessRuleViolation.Code, message: "本次出货小于对应的原子预留数量，请先释放并按本次出货数量重建预留"},
		{name: "reservation source", err: biz.ErrStockReservationSourceMismatch, code: errcode.InvalidParam.Code, message: "库存预留与销售订单或订单行不一致，请刷新来源后重试"},
		{name: "reservation quantity", err: biz.ErrStockReservationQuantityExceeded, code: errcode.BusinessRuleViolation.Code, message: "预留数量与已出货数量合计超过销售订单行数量"},
		{name: "shipment quality pending", err: biz.ErrShipmentQualityPending, code: errcode.BusinessRuleViolation.Code, message: "该出货单已有待检或在检的出货前成品检验，请先完成检验判定"},
		{name: "shipment quality rejected", err: biz.ErrShipmentQualityRejected, code: errcode.BusinessRuleViolation.Code, message: "该出货单的出货前成品检验不合格，请先完成质量处置"},
		{name: "shipment release rejected", err: biz.ErrShipmentReleaseRejected, code: errcode.BusinessRuleViolation.Code, message: "出货放行任务已退回，请取消当前出货单后重新登记"},
		{name: "shipment cancellation process active", err: biz.ErrShipmentCancellationProcessActive, code: errcode.BusinessRuleViolation.Code, message: "该出货单仍有进行中的成品出货流程，请先完成流程后再取消"},
		{name: "shipment cancellation task active", err: biz.ErrShipmentCancellationTaskActive, code: errcode.BusinessRuleViolation.Code, message: "出货放行任务尚未结束，请先完成或退回放行待办，再取消出货单"},
		{name: "outsourcing quality pending", err: biz.ErrOutsourcingReturnQualityPending, code: errcode.BusinessRuleViolation.Code, message: "该委外回货尚未完成合格或让步接收判定，不能生成应付"},
		{name: "outsourcing quality rejected", err: biz.ErrOutsourcingReturnQualityRejected, code: errcode.BusinessRuleViolation.Code, message: "该委外回货质检不合格，请先完成返工、退回等质量处置"},
		{name: "production rework execution", err: biz.ErrProductionReworkExecutionDependency, code: errcode.BusinessRuleViolation.Code, message: "返工批次已经开始、拆分、流转、质检或补完工，不能再取消；请按当前返工进度继续办理"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			result := dispatcher.mapOperationalFactError(context.Background(), tt.err)
			if result.Code != tt.code || result.Message != tt.message {
				t.Fatalf("unexpected result: %#v", result)
			}
		})
	}
}

func TestOperationalFactShipmentFilterFromParamsParsesDateRange(t *testing.T) {
	filter, ok := operationalFactShipmentFilterFromParams(mustJSONRPCStruct(t, map[string]any{
		"status":     "shipped",
		"date_field": "shipped_at",
		"date_from":  "2026-06-01",
		"date_to":    "2026-06-30",
		"limit":      float64(20),
	}).AsMap())
	if !ok {
		t.Fatal("expected shipment filter params to parse")
	}
	if filter.Status != "shipped" || filter.DateField != "shipped_at" || filter.Limit != 20 {
		t.Fatalf("unexpected filter %#v", filter)
	}
	expectedFrom := time.Date(2026, 5, 31, 16, 0, 0, 0, time.UTC)
	expectedTo := time.Date(2026, 6, 30, 15, 59, 59, 999999000, time.UTC)
	if filter.DateFrom == nil || !filter.DateFrom.Equal(expectedFrom) {
		t.Fatalf("unexpected date_from %#v", filter.DateFrom)
	}
	if filter.DateTo == nil || !filter.DateTo.Equal(expectedTo) {
		t.Fatalf("unexpected date_to %#v", filter.DateTo)
	}

	if _, ok := operationalFactShipmentFilterFromParams(mustJSONRPCStruct(t, map[string]any{
		"date_from": "not-a-date",
	}).AsMap()); ok {
		t.Fatal("expected invalid shipment date filter to be rejected")
	}
}

func TestJsonrpcDispatcher_OperationalFactListsRejectInvalidDateFilters(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	admin := workflowJSONRPCAdmin(
		[]string{biz.PMCRoleKey, biz.PurchaseRoleKey, biz.WarehouseRoleKey, biz.FinanceRoleKey},
		biz.PermissionPMCPlanRead,
		biz.PermissionProductionFactRead,
		biz.PermissionOutsourcingFactRead,
		biz.PermissionPurchaseOrderRead,
		biz.PermissionWarehouseInventoryRead,
		biz.PermissionShipmentRead,
		biz.PermissionFinanceReceivableRead,
	)
	j := newOperationalFactJSONRPCTestData(t, admin)

	for _, tc := range []struct {
		method string
		params map[string]any
	}{
		{method: "list_production_facts", params: map[string]any{"date_from": "not-a-date"}},
		{method: "list_production_facts", params: map[string]any{"date_to": ""}},
		{method: "list_production_facts", params: map[string]any{"date_from": "2026-06-30", "date_to": "2026-06-01"}},
		{method: "list_outsourcing_facts", params: map[string]any{"date_to": "not-a-date"}},
		{method: "list_outsourcing_facts", params: map[string]any{"date_from": "2026-06-30", "date_to": "2026-06-01"}},
		{method: "list_shipments", params: map[string]any{"date_from": "not-a-date"}},
		{method: "list_shipments", params: map[string]any{"date_from": "2026-06-30", "date_to": "2026-06-01"}},
		{method: "list_stock_reservations", params: map[string]any{"date_from": "not-a-date"}},
		{method: "list_stock_reservations", params: map[string]any{"date_from": "2026-06-30", "date_to": "2026-06-01"}},
		{method: "list_finance_facts", params: map[string]any{"date_to": "not-a-date"}},
		{method: "list_finance_facts", params: map[string]any{"date_from": "2026-06-30", "date_to": "2026-06-01"}},
	} {
		t.Run(tc.method, func(t *testing.T) {
			_, res, err := j.handleOperationalFact(ctx, tc.method, "invalid-date", mustJSONRPCStruct(t, tc.params))
			if err != nil {
				t.Fatalf("expected nil err, got %v", err)
			}
			if res == nil || res.Code != errcode.InvalidParam.Code {
				t.Fatalf("expected invalid param for bad operational fact date filter, got %#v", res)
			}
		})
	}
}

func TestJsonrpcDispatcher_OperationalFactListsRejectInvalidEnums(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	admin := workflowJSONRPCAdmin(
		[]string{biz.PMCRoleKey, biz.PurchaseRoleKey, biz.WarehouseRoleKey, biz.FinanceRoleKey},
		biz.PermissionPMCPlanRead,
		biz.PermissionProductionFactRead,
		biz.PermissionOutsourcingFactRead,
		biz.PermissionPurchaseOrderRead,
		biz.PermissionWarehouseInventoryRead,
		biz.PermissionShipmentRead,
		biz.PermissionFinanceReceivableRead,
	)
	j := newOperationalFactJSONRPCTestData(t, admin)

	for _, tc := range []struct {
		name                 string
		method               string
		params               map[string]any
		wantPermissionDenied bool
	}{
		{name: "production invalid status", method: "list_production_facts", params: map[string]any{"status": "settled"}},
		{name: "production invalid fact type", method: "list_production_facts", params: map[string]any{"fact_type": "receivable"}},
		{name: "outsourcing invalid status", method: "list_outsourcing_facts", params: map[string]any{"status": "settled"}},
		{name: "outsourcing invalid fact type", method: "list_outsourcing_facts", params: map[string]any{"fact_type": "input"}},
		{name: "shipment invalid status", method: "list_shipments", params: map[string]any{"status": "posted"}},
		{name: "shipment invalid date field", method: "list_shipments", params: map[string]any{"date_field": "occurred_at", "date_from": "2026-06-01"}},
		{name: "stock reservation invalid status", method: "list_stock_reservations", params: map[string]any{"status": "posted"}},
		{name: "stock reservation invalid date field", method: "list_stock_reservations", params: map[string]any{"date_field": "occurred_at", "date_from": "2026-06-01"}},
		{name: "finance invalid status", method: "list_finance_facts", params: map[string]any{"status": "active"}},
		{name: "finance cross-domain fact type does not expose type oracle", method: "list_finance_facts", params: map[string]any{"fact_type": "output"}, wantPermissionDenied: true},
		{name: "finance invalid date field", method: "list_finance_facts", params: map[string]any{"date_field": "reserved_at", "date_from": "2026-06-01"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, res, err := j.handleOperationalFact(ctx, tc.method, "invalid-enum", mustJSONRPCStruct(t, tc.params))
			if err != nil {
				t.Fatalf("expected nil err, got %v", err)
			}
			wantCode := errcode.InvalidParam.Code
			if tc.wantPermissionDenied {
				wantCode = errcode.PermissionDenied.Code
			}
			if res == nil || res.Code != wantCode {
				t.Fatalf("expected code %d for bad operational fact filter, got %#v", wantCode, res)
			}
		})
	}
}

func outsourcingFactModuleGateParams(t *testing.T) *structpb.Struct {
	t.Helper()
	return mustJSONRPCStruct(t, map[string]any{
		"fact_no":                   "OUT-MODULE-GATE",
		"outsourcing_order_id":      float64(10),
		"outsourcing_order_item_id": float64(11),
		"warehouse_id":              float64(1),
		"quantity":                  "6",
		"idempotency_key":           "OUT-MODULE-GATE",
	})
}

type outsourcingModuleGateOperationalFactRepo struct {
	stubBusinessDashboardOperationalFactRepo
	createOutsourcingMaterialIssueCalls int
	createOutsourcingReturnReceiptCalls int
	postOutsourcingFactCalls            int
	cancelOutsourcingFactCalls          int
}

func (r *outsourcingModuleGateOperationalFactRepo) MaterialIsActive(context.Context, int) (bool, error) {
	return true, nil
}

func (r *outsourcingModuleGateOperationalFactRepo) UnitIsActive(context.Context, int) (bool, error) {
	return true, nil
}

func (r *outsourcingModuleGateOperationalFactRepo) WarehouseIsActive(context.Context, int) (bool, error) {
	return true, nil
}

func (r *outsourcingModuleGateOperationalFactRepo) SupplierIsActive(context.Context, int) (bool, error) {
	return true, nil
}

func (r *outsourcingModuleGateOperationalFactRepo) CreateOutsourcingFactDraft(_ context.Context, in *biz.OperationalFactMutation) (*biz.OutsourcingFact, error) {
	now := time.Now()
	return &biz.OutsourcingFact{
		ID:             600,
		FactNo:         in.FactNo,
		FactType:       in.FactType,
		Status:         biz.OperationalFactStatusDraft,
		SubjectType:    in.SubjectType,
		SubjectID:      in.SubjectID,
		WarehouseID:    in.WarehouseID,
		UnitID:         in.UnitID,
		LotID:          in.LotID,
		Quantity:       in.Quantity,
		SupplierID:     in.SupplierID,
		SupplierName:   in.SupplierName,
		IdempotencyKey: in.IdempotencyKey,
		OccurredAt:     in.OccurredAt,
		CreatedAt:      now,
		UpdatedAt:      now,
	}, nil
}

func (r *outsourcingModuleGateOperationalFactRepo) CreateOutsourcingMaterialIssueFromOrder(_ context.Context, in *biz.OutsourcingFactFromOrderCreate) (*biz.OutsourcingFact, error) {
	r.createOutsourcingMaterialIssueCalls++
	now := time.Now()
	sourceType := biz.OutsourcingOrderSourceType
	sourceID := in.OutsourcingOrderID
	sourceLineID := in.OutsourcingOrderItemID
	return &biz.OutsourcingFact{
		ID:             600,
		FactNo:         in.FactNo,
		FactType:       biz.OutsourcingFactMaterialIssue,
		Status:         biz.OperationalFactStatusDraft,
		SubjectType:    biz.InventorySubjectMaterial,
		SubjectID:      1,
		WarehouseID:    in.WarehouseID,
		UnitID:         1,
		LotID:          in.LotID,
		Quantity:       in.Quantity,
		SourceType:     &sourceType,
		SourceID:       &sourceID,
		SourceLineID:   &sourceLineID,
		IdempotencyKey: in.IdempotencyKey,
		OccurredAt:     in.OccurredAt,
		CreatedAt:      now,
		UpdatedAt:      now,
	}, nil
}

func (r *outsourcingModuleGateOperationalFactRepo) CreateOutsourcingReturnReceiptFromOrder(_ context.Context, in *biz.OutsourcingFactFromOrderCreate) (*biz.OutsourcingFact, error) {
	r.createOutsourcingReturnReceiptCalls++
	item, err := r.CreateOutsourcingMaterialIssueFromOrder(context.Background(), in)
	if err != nil {
		return nil, err
	}
	r.createOutsourcingMaterialIssueCalls--
	item.FactType = biz.OutsourcingFactReturnReceipt
	item.SubjectType = biz.InventorySubjectProduct
	return item, nil
}

func (r *outsourcingModuleGateOperationalFactRepo) PostOutsourcingFact(_ context.Context, in *biz.OperationalFactStatusMutation) (*biz.OutsourcingFact, error) {
	r.postOutsourcingFactCalls++
	now := time.Now()
	actorID := in.ActorID
	return &biz.OutsourcingFact{
		ID:          in.ID,
		FactNo:      "OUT-MODULE-GATE",
		FactType:    biz.OutsourcingFactMaterialIssue,
		Status:      biz.OperationalFactStatusPosted,
		Version:     in.ExpectedVersion + 1,
		SubjectType: biz.InventorySubjectMaterial,
		SubjectID:   1,
		WarehouseID: 1,
		UnitID:      1,
		Quantity:    decimal.RequireFromString("6"),
		OccurredAt:  now,
		PostedAt:    &now,
		PostedBy:    &actorID,
		CreatedAt:   now,
		UpdatedAt:   now,
	}, nil
}

func (r *outsourcingModuleGateOperationalFactRepo) CancelPostedOutsourcingFact(_ context.Context, in *biz.OperationalFactStatusMutation) (*biz.OutsourcingFact, error) {
	r.cancelOutsourcingFactCalls++
	now := time.Now()
	actorID := in.ActorID
	reason := in.Reason
	return &biz.OutsourcingFact{
		ID:           in.ID,
		FactNo:       "OUT-MODULE-GATE",
		FactType:     biz.OutsourcingFactMaterialIssue,
		Status:       biz.OperationalFactStatusCancelled,
		Version:      in.ExpectedVersion + 1,
		SubjectType:  biz.InventorySubjectMaterial,
		SubjectID:    1,
		WarehouseID:  1,
		UnitID:       1,
		Quantity:     decimal.RequireFromString("6"),
		OccurredAt:   now,
		CancelledAt:  &now,
		CancelledBy:  &actorID,
		CancelReason: &reason,
		CreatedAt:    now,
		UpdatedAt:    now,
	}, nil
}

func TestOperationalFactFilterFromParamsParsesFactType(t *testing.T) {
	filter, ok := operationalFactFilterFromParams(mustJSONRPCStruct(t, map[string]any{
		"status":          "posted",
		"fact_type":       "receivable",
		"keyword":         "FIN-001",
		"subject_type":    "product",
		"subject_id":      float64(11),
		"warehouse_id":    float64(12),
		"lot_id":          float64(13),
		"source_type":     "shipment",
		"source_id":       float64(14),
		"customer_id":     float64(15),
		"product_id":      float64(16),
		"product_sku_id":  float64(17),
		"counterparty_id": float64(18),
		"limit":           float64(20),
		"offset":          float64(5),
	}).AsMap())
	if !ok {
		t.Fatal("expected operational fact filter params to parse")
	}
	if filter.Status != "posted" ||
		filter.FactType != "receivable" ||
		filter.Keyword != "FIN-001" ||
		filter.SubjectType != "product" ||
		filter.SubjectID != 11 ||
		filter.WarehouseID != 12 ||
		filter.LotID != 13 ||
		filter.SourceType != "shipment" ||
		filter.SourceID != 14 ||
		filter.CustomerID != 15 ||
		filter.ProductID != 16 ||
		filter.ProductSkuID != 17 ||
		filter.CounterpartyID != 18 ||
		filter.Limit != 20 ||
		filter.Offset != 5 {
		t.Fatalf("unexpected filter %#v", filter)
	}
}
