package service

import (
	"context"
	"fmt"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/shopspring/decimal"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestJsonrpcOperationalFactReceiptRequiresReleasedHandwork(t *testing.T) {
	admin := workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey},
		biz.PermissionProductionCompletionCreate, biz.PermissionProductionWIPRead,
		biz.PermissionWarehouseInboundConfirm, biz.PermissionProductionFactRead)
	repo := &productionModuleGateOperationalFactRepo{receiptError: biz.ErrProductionWIPInvalidTransition}
	d := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)
	activateOperationalFactTestCustomerConfig(t, d, customerConfigPublishParamsWithRevisionAndModuleState(
		t, customerConfigPublishParams(t), "2026.12.29.production-receipt", "production", "enabled",
	))
	for method, params := range map[string]*structpb.Struct{
		"create_production_completion_from_order": productionFactModuleGateParams(t),
		"post_production_fact":                    mustJSONRPCStruct(t, map[string]any{"id": 500, "expected_version": 1}),
	} {
		_, got, err := d.handleOperationalFact(workflowJSONRPCAdminContext(), method, "receipt", params)
		if err != nil || got == nil || got.Code != errcode.BusinessRuleViolation.Code || got.Message != "在制批次尚未检验放行或状态已变化，不能办理成品收仓，请刷新后核对检验结果" {
			t.Errorf("%s rejection = %v, error = %v", method, got, err)
		}
	}
	if repo.createProductionFactCalls != 1 || repo.postProductionFactCalls != 1 {
		t.Fatalf("receipt calls: create=%d post=%d", repo.createProductionFactCalls, repo.postProductionFactCalls)
	}
}

func TestProductionFactReadIdentityDTO(t *testing.T) {
	got := productionFactToAny(&biz.ProductionFact{
		SubjectName: "产品快照名称", SubjectCode: "PRODUCT-A", SKUCodeSnapshot: "SKU-A",
		WarehouseName: "成品仓", WarehouseCode: "FG", UnitName: "个", LotNo: "LOT-A",
	})
	for key, want := range map[string]string{
		"subject_name": "产品快照名称", "subject_code": "PRODUCT-A", "sku_code_snapshot": "SKU-A",
		"warehouse_name": "成品仓", "warehouse_code": "FG", "unit_name": "个", "lot_no": "LOT-A",
	} {
		if got[key] != want {
			t.Fatalf("%s = %v, want %s", key, got[key], want)
		}
	}
}

func TestJsonrpcDispatcher_ProductionReworkPostAndCancelRequireWorkflowModule(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	admin := workflowJSONRPCAdmin(
		[]string{biz.ProductionRoleKey},
		biz.PermissionProductionFactPost,
		biz.PermissionProductionFactCancel,
		biz.PermissionProductionFactRead,
	)
	repo := &productionModuleGateOperationalFactRepo{
		sourceTaskFactIDs: map[int]bool{501: true, 502: true},
	}
	j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)
	reworkModuleConfig := func(revision, workflowState string) *structpb.Struct {
		t.Helper()
		params := customerConfigPublishParamsWithRevisionAndModuleState(
			t,
			customerConfigPublishParams(t),
			revision,
			"production",
			"enabled",
		)
		return customerConfigPublishParamsWithRevisionAndModuleState(
			t,
			params,
			"",
			workflowModuleKeyTasks,
			workflowState,
		)
	}

	readOnlyWorkflowConfig := reworkModuleConfig(
		"2026.07.17.production-rework-workflow-read-only",
		"read_only",
	)
	activateOperationalFactTestCustomerConfig(t, j, readOnlyWorkflowConfig)
	_, blocked, err := j.handleOperationalFact(
		ctx,
		"post_production_fact",
		"rework-workflow-read-only",
		mustJSONRPCStruct(t, map[string]any{"id": 501, "expected_version": 1}),
	)
	if err != nil {
		t.Fatalf("read_only workflow gate transport error: %v", err)
	}
	if blocked == nil || blocked.Code != errcode.BusinessRuleViolation.Code || repo.postProductionFactCalls != 0 {
		t.Fatalf("rework post bypassed workflow module gate: result=%#v calls=%d", blocked, repo.postProductionFactCalls)
	}
	_, cancelBlocked, err := j.handleOperationalFact(
		ctx,
		"cancel_production_fact",
		"rework-cancel-workflow-read-only",
		mustJSONRPCStruct(t, map[string]any{"id": 502, "expected_version": 1, "reason": "返工登记有误"}),
	)
	if err != nil {
		t.Fatalf("read_only workflow cancel gate transport error: %v", err)
	}
	if cancelBlocked == nil || cancelBlocked.Code != errcode.BusinessRuleViolation.Code || repo.cancelProductionFactCalls != 0 {
		t.Fatalf("rework cancel bypassed workflow module gate: result=%#v calls=%d", cancelBlocked, repo.cancelProductionFactCalls)
	}

	enabledWorkflowConfig := reworkModuleConfig(
		"2026.07.17.production-rework-workflow-enabled",
		"enabled",
	)
	activateOperationalFactTestCustomerConfig(t, j, enabledWorkflowConfig)
	_, posted, err := j.handleOperationalFact(
		ctx,
		"post_production_fact",
		"rework-workflow-enabled",
		mustJSONRPCStruct(t, map[string]any{"id": 501, "expected_version": 1}),
	)
	if err != nil {
		t.Fatalf("enabled workflow gate transport error: %v", err)
	}
	if posted == nil || posted.Code != errcode.OK.Code || repo.postProductionFactCalls != 1 {
		t.Fatalf("enabled rework post result=%#v calls=%d", posted, repo.postProductionFactCalls)
	}
	_, cancelled, err := j.handleOperationalFact(
		ctx,
		"cancel_production_fact",
		"rework-cancel-workflow-enabled",
		mustJSONRPCStruct(t, map[string]any{"id": 502, "expected_version": 1, "reason": "返工登记有误"}),
	)
	if err != nil {
		t.Fatalf("enabled workflow cancel transport error: %v", err)
	}
	if cancelled == nil || cancelled.Code != errcode.OK.Code || repo.cancelProductionFactCalls != 1 {
		t.Fatalf("enabled rework cancel result=%#v calls=%d", cancelled, repo.cancelProductionFactCalls)
	}

	disabledWorkflowConfig := reworkModuleConfig(
		"2026.07.17.production-rework-workflow-disabled",
		"disabled",
	)
	activateOperationalFactTestCustomerConfig(t, j, disabledWorkflowConfig)
	_, disabledCancel, err := j.handleOperationalFact(
		ctx,
		"cancel_production_fact",
		"rework-cancel-workflow-disabled",
		mustJSONRPCStruct(t, map[string]any{"id": 502, "expected_version": 1, "reason": "返工登记有误"}),
	)
	if err != nil {
		t.Fatalf("disabled workflow cancel gate transport error: %v", err)
	}
	if disabledCancel == nil || disabledCancel.Code != errcode.BusinessRuleViolation.Code || repo.cancelProductionFactCalls != 1 {
		t.Fatalf("disabled rework cancel bypassed workflow module gate: result=%#v calls=%d", disabledCancel, repo.cancelProductionFactCalls)
	}
}

func TestJsonrpcDispatcher_ProductionCompletionUsesDedicatedPermissionAndServerOwnedSource(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	repo := &productionModuleGateOperationalFactRepo{}
	admin := workflowJSONRPCAdmin(
		[]string{biz.WarehouseRoleKey},
		biz.PermissionProductionCompletionCreate,
		biz.PermissionProductionWIPRead,
	)
	j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)
	enabledProductionConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.07.14.production-completion-source",
		"production",
		"enabled",
	)
	activateOperationalFactTestCustomerConfig(t, j, enabledProductionConfig)

	forged := productionFactModuleGateParams(t).AsMap()
	forged["subject_id"] = float64(999)
	_, forgedRes, err := j.handleOperationalFact(ctx, "create_production_completion_from_order", "forged-source", mustJSONRPCStruct(t, forged))
	if err != nil {
		t.Fatalf("forged source transport error: %v", err)
	}
	if forgedRes == nil || forgedRes.Code != errcode.InvalidParam.Code || repo.createProductionFactCalls != 0 {
		t.Fatalf("dedicated completion must reject technical source fields, result=%#v calls=%d", forgedRes, repo.createProductionFactCalls)
	}

	_, createdRes, err := j.handleOperationalFact(ctx, "create_production_completion_from_order", "dedicated-create", productionFactModuleGateParams(t))
	if err != nil {
		t.Fatalf("dedicated completion transport error: %v", err)
	}
	if createdRes == nil || createdRes.Code != errcode.OK.Code || repo.lastProductionFactCreate == nil {
		t.Fatalf("dedicated completion result=%#v input=%#v", createdRes, repo.lastProductionFactCreate)
	}
	created := repo.lastProductionFactCreate
	if created.FactType != biz.ProductionFactFinishedGoodsReceipt || created.SubjectType != biz.InventorySubjectProduct || created.SubjectID != 11 || created.ProductSkuID == nil || *created.ProductSkuID != 12 || created.UnitID != 13 {
		t.Fatalf("completion did not derive product/SKU/unit from order item: %#v", created)
	}
	createdResultFact := createdRes.Data.AsMap()["production_fact"].(map[string]any)
	if created.ProductionWIPBatchID == nil || *created.ProductionWIPBatchID != 23 ||
		createdResultFact["production_wip_batch_id"] != float64(23) {
		t.Fatalf("completion lost exact WIP batch binding: input=%#v result=%#v", created, createdRes)
	}
	if created.SourceType == nil || *created.SourceType != biz.ProductionOrderSourceType || created.SourceID == nil || *created.SourceID != 21 || created.SourceLineID == nil || *created.SourceLineID != 22 {
		t.Fatalf("completion did not derive stable source: %#v", created)
	}

	retiredGenericParams := map[string]any{
		"fact_no":         "PROD-LEGACY-NO-SOURCE",
		"fact_type":       biz.ProductionFactFinishedGoodsReceipt,
		"subject_type":    biz.InventorySubjectProduct,
		"subject_id":      float64(999),
		"warehouse_id":    float64(1),
		"unit_id":         float64(999),
		"quantity":        "1",
		"idempotency_key": "PROD-LEGACY-NO-SOURCE",
	}
	_, retiredRes, err := j.handleOperationalFact(ctx, "create_production_fact", "retired-generic", mustJSONRPCStruct(t, retiredGenericParams))
	if err != nil {
		t.Fatalf("retired generic transport error: %v", err)
	}
	if retiredRes == nil || retiredRes.Code != errcode.UnknownMethod.Code || repo.createProductionFactCalls != 1 {
		t.Fatalf("generic production create must be retired, result=%#v calls=%d", retiredRes, repo.createProductionFactCalls)
	}

	oldPermissionAdmin := workflowJSONRPCAdmin(
		[]string{biz.WarehouseRoleKey},
		biz.PermissionPMCPlanUpdate,
		biz.PermissionWarehouseAdjustmentCreate,
	)
	deniedDispatcher := newOperationalFactJSONRPCTestDataWithRepo(t, oldPermissionAdmin, &productionModuleGateOperationalFactRepo{})
	_, denied, err := deniedDispatcher.handleOperationalFact(ctx, "create_production_completion_from_order", "old-permission", productionFactModuleGateParams(t))
	if err != nil {
		t.Fatalf("old permission transport error: %v", err)
	}
	if denied == nil || denied.Code != errcode.PermissionDenied.Code {
		t.Fatalf("old broad production permissions must not authorize completion: %#v", denied)
	}
}

func productionFactModuleGateParams(t *testing.T) *structpb.Struct {
	t.Helper()
	return mustJSONRPCStruct(t, map[string]any{
		"fact_no":                  "PROD-MODULE-GATE",
		"production_order_id":      float64(21),
		"production_order_item_id": float64(22),
		"production_wip_batch_id":  float64(23),
		"warehouse_id":             float64(1),
		"new_lot_no":               "PROD-MODULE-GATE-LOT",
		"quantity":                 "12",
		"idempotency_key":          "PROD-MODULE-GATE",
	})
}

func productionMaterialIssueModuleGateParams(t *testing.T) *structpb.Struct {
	t.Helper()
	return mustJSONRPCStruct(t, map[string]any{
		"fact_no":                                  "PROD-MATERIAL-MODULE-GATE",
		"production_order_id":                      float64(21),
		"production_order_item_id":                 float64(22),
		"production_order_material_requirement_id": float64(203),
		"warehouse_id":                             float64(1),
		"quantity":                                 "6",
		"idempotency_key":                          "PROD-MATERIAL-MODULE-GATE",
	})
}

type productionModuleGateOperationalFactRepo struct {
	stubBusinessDashboardOperationalFactRepo
	receiptError                       error
	createProductionFactCalls          int
	createProductionMaterialIssueCalls int
	saveProductionFactDraftCalls       int
	postProductionFactCalls            int
	cancelProductionFactCalls          int
	sourceTaskFactIDs                  map[int]bool
	factTypes                          map[int]string
	factStatuses                       map[int]string
	postedFactIDs                      map[int]bool
	lastProductionFactCreate           *biz.OperationalFactMutation
	lastProductionMaterialIssueCreate  *biz.ProductionMaterialIssueFromOrderCreate
}

func (r *productionModuleGateOperationalFactRepo) GetProductionFactTransitionPolicy(_ context.Context, id int) (*biz.ProductionFactTransitionPolicy, error) {
	factType := biz.ProductionFactFinishedGoodsReceipt
	if r.sourceTaskFactIDs[id] {
		factType = biz.ProductionFactRework
	}
	if value := r.factTypes[id]; value != "" {
		factType = value
	}
	status := biz.OperationalFactStatusDraft
	if value := r.factStatuses[id]; value != "" {
		status = value
	}
	return &biz.ProductionFactTransitionPolicy{
		FactType:           factType,
		Status:             status,
		WasPosted:          r.postedFactIDs[id],
		RequiresSourceTask: r.sourceTaskFactIDs[id],
	}, nil
}

func (r *productionModuleGateOperationalFactRepo) CreateProductionMaterialIssueFromOrder(_ context.Context, in *biz.ProductionMaterialIssueFromOrderCreate) (*biz.ProductionFact, error) {
	r.createProductionMaterialIssueCalls++
	copy := *in
	r.lastProductionMaterialIssueCreate = &copy
	sourceType := biz.ProductionOrderSourceType
	sourceID := in.ProductionOrderID
	sourceLineID := in.ProductionOrderMaterialRequirementID
	now := time.Now()
	return &biz.ProductionFact{
		ID: 501, FactNo: in.FactNo, FactType: biz.ProductionFactMaterialIssue, Status: biz.OperationalFactStatusDraft,
		SubjectType: biz.InventorySubjectMaterial, SubjectID: 201, WarehouseID: in.WarehouseID, UnitID: 202,
		LotID: in.LotID, Quantity: in.Quantity, SourceType: &sourceType, SourceID: &sourceID, SourceLineID: &sourceLineID,
		IdempotencyKey: in.IdempotencyKey, OccurredAt: in.OccurredAt, CreatedAt: now, UpdatedAt: now,
	}, nil
}

func (r *productionModuleGateOperationalFactRepo) ListProductionOrderMaterialRequirements(_ context.Context, productionOrderID int) ([]*biz.ProductionOrderMaterialRequirement, error) {
	now := time.Now()
	return []*biz.ProductionOrderMaterialRequirement{{
		ID: 203, ProductionOrderID: productionOrderID, ProductionOrderItemID: 22,
		BOMHeaderID: 204, BOMItemID: 205, MaterialID: 201, UnitID: 202,
		UnitQuantitySnapshot: decimal.NewFromInt(2), LossRateSnapshot: decimal.RequireFromString("0.1"),
		PlannedQuantity: decimal.NewFromInt(22), IssuedQuantity: decimal.NewFromInt(6), RemainingQuantity: decimal.NewFromInt(16),
		MaterialCodeSnapshot: "MAT-201", MaterialNameSnapshot: "短毛绒", UnitCodeSnapshot: "M", UnitNameSnapshot: "米",
		CreatedAt: now, UpdatedAt: now,
	}}, nil
}

func (r *productionModuleGateOperationalFactRepo) ResolveProductionCompletionSource(_ context.Context, productionOrderID, productionOrderItemID int) (*biz.ProductionOrderItem, error) {
	skuID := 12
	return &biz.ProductionOrderItem{
		ID:                productionOrderItemID,
		ProductionOrderID: productionOrderID,
		ProductID:         11,
		ProductSKUID:      &skuID,
		UnitID:            13,
	}, nil
}

func (r *productionModuleGateOperationalFactRepo) ProductIsActive(context.Context, int) (bool, error) {
	return true, nil
}

func (r *productionModuleGateOperationalFactRepo) UnitIsActive(context.Context, int) (bool, error) {
	return true, nil
}

func (r *productionModuleGateOperationalFactRepo) WarehouseIsActive(context.Context, int) (bool, error) {
	return true, nil
}

func (r *productionModuleGateOperationalFactRepo) CreateProductionFactDraft(_ context.Context, in *biz.OperationalFactMutation) (*biz.ProductionFact, error) {
	r.createProductionFactCalls++
	if r.receiptError != nil {
		return nil, r.receiptError
	}
	copy := *in
	r.lastProductionFactCreate = &copy
	now := time.Now()
	return &biz.ProductionFact{
		ID:                   500,
		FactNo:               in.FactNo,
		FactType:             in.FactType,
		Status:               biz.OperationalFactStatusDraft,
		SubjectType:          in.SubjectType,
		SubjectID:            in.SubjectID,
		ProductSkuID:         in.ProductSkuID,
		WarehouseID:          in.WarehouseID,
		UnitID:               in.UnitID,
		LotID:                in.LotID,
		Quantity:             in.Quantity,
		SourceType:           in.SourceType,
		SourceID:             in.SourceID,
		SourceLineID:         in.SourceLineID,
		ProductionWIPBatchID: in.ProductionWIPBatchID,
		IdempotencyKey:       in.IdempotencyKey,
		OccurredAt:           in.OccurredAt,
		CreatedAt:            now,
		UpdatedAt:            now,
	}, nil
}

func (r *productionModuleGateOperationalFactRepo) SaveProductionFactDraft(_ context.Context, in *biz.ProductionFactDraftSave) (*biz.ProductionFact, error) {
	r.saveProductionFactDraftCalls++
	now := time.Now()
	return &biz.ProductionFact{
		ID:          in.ID,
		FactNo:      "PROD-MODULE-GATE",
		FactType:    in.FactType,
		Status:      biz.OperationalFactStatusDraft,
		Version:     in.ExpectedVersion + 1,
		SubjectType: biz.InventorySubjectProduct,
		SubjectID:   1,
		WarehouseID: in.WarehouseID,
		UnitID:      1,
		LotID:       in.LotID,
		Quantity:    in.Quantity,
		OccurredAt:  in.OccurredAt,
		CreatedAt:   now,
		UpdatedAt:   now,
	}, nil
}

func (r *productionModuleGateOperationalFactRepo) PostProductionFact(_ context.Context, in *biz.OperationalFactStatusMutation) (*biz.ProductionFact, error) {
	r.postProductionFactCalls++
	if r.receiptError != nil {
		return nil, fmt.Errorf("post_production_fact: %w", r.receiptError)
	}
	if r.factStatuses == nil {
		r.factStatuses = map[int]string{}
	}
	if r.postedFactIDs == nil {
		r.postedFactIDs = map[int]bool{}
	}
	r.factStatuses[in.ID] = biz.OperationalFactStatusPosted
	r.postedFactIDs[in.ID] = true
	now := time.Now()
	actorID := in.ActorID
	return &biz.ProductionFact{
		ID:          in.ID,
		FactNo:      "PROD-MODULE-GATE",
		FactType:    biz.ProductionFactFinishedGoodsReceipt,
		Status:      biz.OperationalFactStatusPosted,
		Version:     in.ExpectedVersion + 1,
		SubjectType: biz.InventorySubjectProduct,
		SubjectID:   1,
		WarehouseID: 1,
		UnitID:      1,
		Quantity:    decimal.RequireFromString("12"),
		OccurredAt:  now,
		PostedAt:    &now,
		PostedBy:    &actorID,
		CreatedAt:   now,
		UpdatedAt:   now,
	}, nil
}

func (r *productionModuleGateOperationalFactRepo) CancelPostedProductionFact(_ context.Context, in *biz.OperationalFactStatusMutation) (*biz.ProductionFact, error) {
	r.cancelProductionFactCalls++
	if r.factStatuses == nil {
		r.factStatuses = map[int]string{}
	}
	r.factStatuses[in.ID] = biz.OperationalFactStatusCancelled
	now := time.Now()
	actorID := in.ActorID
	reason := in.Reason
	return &biz.ProductionFact{
		ID:           in.ID,
		FactNo:       "PROD-MODULE-GATE",
		FactType:     biz.ProductionFactFinishedGoodsReceipt,
		Status:       biz.OperationalFactStatusCancelled,
		Version:      in.ExpectedVersion + 1,
		SubjectType:  biz.InventorySubjectProduct,
		SubjectID:    1,
		WarehouseID:  1,
		UnitID:       1,
		Quantity:     decimal.RequireFromString("12"),
		OccurredAt:   now,
		CancelledAt:  &now,
		CancelledBy:  &actorID,
		CancelReason: &reason,
		CreatedAt:    now,
		UpdatedAt:    now,
	}, nil
}
