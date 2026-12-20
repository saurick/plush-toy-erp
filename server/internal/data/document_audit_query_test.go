package data

import (
	"context"
	"errors"
	"fmt"
	"server/internal/biz"
	"server/internal/data/model/ent"
	"strings"
	"testing"
	"time"
)

func allAuditAccess() biz.DocumentAuditAccess {
	return biz.DocumentAuditAccess{
		Types:      []string{"sales_order", "purchase_order", "outsourcing_order", "production_order", "production_rework", "purchase_receipt", "shipment", "finance_payment", "inventory_operation", "quality_inspection", "production_exception_decision", "engineering_material_request"},
		Warehouses: biz.WarehouseDataScope{Mode: biz.DataScopeModeAll}, SalesLines: true, Prices: true, Inventory: true, PurchaseOrders: true,
		QualitySources: []string{biz.QualityInspectionSourcePurchaseReceipt, biz.QualityInspectionSourceProductionWIP},
	}
}

func TestDocumentAuditProjection(t *testing.T) {
	ctx := context.Background()
	f := newAdminManageAtomicFixture(t)
	f.client.RuntimeAuditEvent.Create().SetEventKey("admin_user.disabled.set").SetEventType("admin_control_plane").SetSource("admin_manage").SaveX(ctx)
	order := f.client.ProductionOrder.Create().SetOrderNo("MO-AUDIT").SetCreatedBy(f.operator.ID).SetReleasedBy(f.operator.ID).SetReleasedAt(time.Now()).SetVersion(2).SetStatus(biz.ProductionOrderStatusReleased).SaveX(ctx)
	f.client.ProductionOrderEvent.Create().SetActorID(f.operator.ID).SetProductionOrderID(order.ID).SetCommandKey("RELEASE").SetOrderVersion(2).SetFromStatus("DRAFT").SetToStatus("RELEASED").SetIdempotencyKey("release").SetIntentHash("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef").SetResultContract("production.order-mutation-result/v1").SetMutationResult(map[string]any{"private": "hidden"}).SaveX(ctx)
	for _, tc := range []struct {
		source, keyword, risk string
		offset, want          int
	}{
		{"", "", "", 0, 2}, {"business", "MO-AUDIT", "", 0, 1}, {"", "MO-AUDIT", "normal", 0, 1}, {"", "", "high", 0, 1}, {"", "%", "", 0, 0}, {"business", "hidden", "", 0, 0}, {"", "", "", 4, 2},
	} {
		res, err := f.repo.ListRuntimeAuditEvents(ctx, biz.RuntimeAuditEventListFilter{Source: tc.source, Access: allAuditAccess(), Keyword: tc.keyword, RiskLevel: tc.risk, Offset: tc.offset, Limit: 1})
		if err != nil || res.Total != tc.want || len(res.Events) != min(1, max(tc.want-tc.offset, 0)) {
			t.Fatalf("%+v: %+v %v", tc, res, err)
		}
	}
	res, err := f.repo.ListRuntimeAuditEvents(ctx, biz.RuntimeAuditEventListFilter{Source: "business"})
	if err != nil || res.Total != 0 {
		t.Fatalf("audit alone authorized business: %+v %v", res, err)
	}
}

func TestAdminManagePostgresDocumentAuditQuery(t *testing.T) {
	data, client := openInventoryPostgresTestData(t)
	repo := &adminManageRepo{data: data}
	pg := createPurchaseReceiptPostgresFixtures(t, t.Context(), client)
	f := partialInboundFixtureWithData(t, data, client, inventoryTestFixtures{unitID: pg.unitID, materialID: pg.materialID, warehouseID: pg.warehouseID}, "AUD-"+pg.suffix)
	f.decide(t, 4, true)
	user := client.AdminUser.Create().SetUsername("audit-" + pg.suffix).SetPasswordHash("simulated-test-actor").SaveX(t.Context())
	ctx := biz.WithCurrentAdmin(t.Context(), &biz.AdminUser{ID: user.ID, Username: user.Username, DisplayName: "当时经办人"})
	if _, err := f.inv.PostPurchaseReceipt(ctx, f.receipt.ID); err != nil {
		t.Fatal(err)
	}
	for _, source := range []string{"", "business"} {
		filter := biz.RuntimeAuditEventListFilter{Source: source, Access: allAuditAccess(), RiskLevel: "high", Keyword: f.receipt.ReceiptNo, ActorKey: "当时经办人", Limit: 20}
		rows, err := repo.ListRuntimeAuditEvents(ctx, filter)
		if err != nil || rows.Total != 1 || rows.Events[0].EventKey != "post" || rows.Events[0].Payload["from_status"] != "DRAFT" || !strings.Contains(fmt.Sprint(rows.Events[0].Payload["references"]), "+4 ") {
			t.Fatalf("source=%s rows=%+v err=%v", source, rows, err)
		}
		filter.Access.Warehouses = biz.WarehouseDataScope{Mode: biz.DataScopeModeNone}
		denied, err := repo.ListRuntimeAuditEvents(ctx, filter)
		if err != nil || denied.Total != 0 {
			t.Fatalf("warehouse denial: %+v err=%v", denied, err)
		}
	}
}

func TestDocumentAuditWarehouseLinesAndReplay(t *testing.T) {
	f := newPartialInboundFixture(t, "audit-partial")
	r := &adminManageRepo{data: f.data}
	ctx := biz.WithCurrentAdmin(t.Context(), &biz.AdminUser{ID: 19, Username: "original", DisplayName: "原经办人"})
	for _, quantity := range []int64{4, 6} {
		f.decide(t, quantity, true)
		if _, err := f.inv.PostPurchaseReceipt(ctx, f.receipt.ID); err != nil {
			t.Fatal(err)
		}
	}
	access := allAuditAccess()
	filter := biz.RuntimeAuditEventListFilter{Source: biz.BusinessAuditSource, TargetType: "purchase_receipt", DocumentID: f.receipt.ID, Access: access}
	list := func(want int) []biz.RuntimeAuditEvent {
		t.Helper()
		result, err := r.ListRuntimeAuditEvents(ctx, filter)
		if err != nil || result.Total != want || len(result.Events) != want {
			t.Fatalf("expected %d, total=%d, rows=%d, error=%v", want, result.Total, len(result.Events), err)
		}
		return result.Events
	}
	filter.ActorKey = "原经办人"
	for _, e := range list(2) {
		refs, ok := e.Payload["references"].([]any)
		if !ok || len(refs) != 1 {
			t.Fatalf("one entry per posting, got %v", refs)
		}
		want := map[string]string{"post": "+4 ", "receive_more": "+6 "}[e.EventKey]
		if want == "" || !strings.Contains(fmt.Sprint(refs), want) {
			t.Fatalf("%s: %v", e.EventKey, refs)
		}
	}
	filter.ActorKey = ""
	filter.Access.Warehouses = biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{f.fixtures.productWarehouseID}}
	list(0)
	filter.Access.Warehouses.WarehouseIDs = []int{f.fixtures.warehouseID}
	filter.Access.Inventory = false
	for _, e := range list(2) {
		if _, ok := e.Payload["references"]; ok {
			t.Fatal("forbidden inventory exposure")
		}
	}
	filter.DocumentID = 0
	filter.TargetType = "quality_inspection"
	filter.EventKey = "submit"
	list(2)
	filter.Access.Inventory = true
	for _, e := range list(2) {
		if !strings.Contains(fmt.Sprint(e.Payload["references"]), "未记录") {
			t.Fatalf("initial hold is not a lot transition: %+v", e)
		}
	}
	filter.Access.QualitySources = []string{biz.QualityInspectionSourceShipment}
	list(0)
	filter.Access = biz.DocumentAuditAccess{}
	filter.Source = ""
	list(0)
}

func TestDocumentAuditWIPInspectionHasNoInventoryLot(t *testing.T) {
	f := openProductionWIPQualityTestFixture(t, "audit_wip_without_inventory_lot")
	batch := f.createWaitingBatch(t, "AUDIT", []string{biz.ProductionWIPQualityGateFinishedGoods})
	if _, err := f.uc.SubmitQualityInspection(f.ctx, batch.inspection.ID); err != nil {
		t.Fatal(err)
	}
	filter := biz.RuntimeAuditEventListFilter{Source: biz.BusinessAuditSource, Access: allAuditAccess(), TargetType: "quality_inspection", DocumentID: batch.inspection.ID}
	rows, err := (&adminManageRepo{data: f.data}).ListRuntimeAuditEvents(f.ctx, filter)
	if err != nil || len(rows.Events) != 1 || !strings.Contains(fmt.Sprint(rows.Events[0].Payload["references"]), "不适用") {
		t.Fatalf("unexpected WIP inventory evidence: %+v err=%v", rows, err)
	}
}

func TestDocumentAuditRollbackWithOwningMutation(t *testing.T) {
	data, client := openInventoryRepoTestData(t, "audit_rollback")
	ctx := t.Context()
	f := prepareMaterialRequestFixture(t, ctx, data, "AUDIT-ROLLBACK")
	request := submitMaterialRequestFixture(t, ctx, f)
	injected := errors.New("audit append failed")
	fail := true
	client.RuntimeAuditEvent.Use(func(next ent.Mutator) ent.Mutator {
		return ent.MutateFunc(func(ctx context.Context, m ent.Mutation) (ent.Value, error) {
			if fail {
				fail = false
				return nil, injected
			}
			return next.Mutate(ctx, m)
		})
	})
	input := &biz.EngineeringMaterialReview{ID: request.ID, ExpectedVersion: request.Version, ActorID: 22, Action: "BOSS_APPROVE"}
	if _, err := f.uc.ReviewEngineeringMaterialRequest(ctx, input); !errors.Is(err, injected) {
		t.Fatalf("err=%v", err)
	}
	if row := client.EngineeringMaterialRequest.GetX(ctx, request.ID); row.Status != biz.MaterialRequestSubmitted || row.Version != request.Version {
		t.Fatal("failed audit committed decision")
	}
	if _, err := f.uc.ReviewEngineeringMaterialRequest(ctx, input); err != nil {
		t.Fatal(err)
	}
	repo := &adminManageRepo{data: data}
	result, err := repo.ListRuntimeAuditEvents(ctx, biz.RuntimeAuditEventListFilter{Access: allAuditAccess(), Source: biz.BusinessAuditSource, TargetType: "engineering_material_request", DocumentID: request.ID, EventKey: "boss_approve"})
	if err != nil || result.Total != 1 || result.Events[0].Payload["from_status"] != biz.MaterialRequestSubmitted || result.Events[0].Payload["to_status"] != biz.MaterialRequestBossApproved {
		t.Fatalf("retry %+v %v", result, err)
	}
}

func TestDocumentAuditControlScopeAndApprovalVersions(t *testing.T) {
	f := newAdminManageAtomicFixture(t)
	at := time.Date(2026, 11, 1, 10, 0, 0, 0, time.FixedZone("local", 8*3600))
	f.client.RuntimeAuditEvent.Create().SetEventType("admin_control_plane").SetSource("admin_manage").SetEventKey("role.settings.set").SetPayload(`{"actor":{"id":1},"target":{"type":"role","key":"sales"}}`).SetCreatedAt(at).SaveX(f.ctx)
	for _, access := range []biz.DocumentAuditAccess{{}, allAuditAccess()} {
		query := biz.RuntimeAuditEventListFilter{Access: access, TargetType: "role", CreatedFrom: at.Add(-time.Minute).UTC(), CreatedTo: at.Add(time.Minute).UTC()}
		result, err := f.repo.ListRuntimeAuditEvents(f.ctx, query)
		if err != nil || result.Total != 1 {
			t.Fatalf("named role and zone: %+v %v", result, err)
		}
		query.TargetType = ""
		result, err = f.repo.ListRuntimeAuditEvents(f.ctx, query)
		if err != nil || result.Total != 1 {
			t.Fatalf("all sources and zone: %+v %v", result, err)
		}
	}
	for _, rev := range []string{"old", "active", "later"} {
		settings := map[string]any{"approval_settings": map[string]any{"items": []any{map[string]any{"approval_key": "sales_order", "enabled": rev == "active"}}}}
		f.client.CustomerConfigRevision.Create().SetCustomerKey("demo").SetRevision(rev).SetCompiledSnapshot(settings).SetConfigHash("hash-" + rev).SaveX(f.ctx)
	}
	f.client.RuntimeAuditEvent.Create().SetSource("customer_config").SetEventType("customer_config_control_plane").SetEventKey(biz.ApprovalSettingsApplyAuditAction).SetPayload(`{"target":{"type":"customer_config_revision","key":"demo/active"},"after":{"previous_active_revision":"old"}}`).SaveX(f.ctx)
	for _, customer := range []string{"demo", "", "wrong"} {
		result, err := f.repo.ListRuntimeAuditEvents(f.ctx, biz.RuntimeAuditEventListFilter{Source: "customer_config", Access: biz.DocumentAuditAccess{ConfigCustomer: customer}})
		if err != nil || result.Total != 1 {
			t.Fatalf("result=%+v err=%v", result, err)
		}
		changes, ok := result.Events[0].Payload["approval_changes"]
		if (customer == "demo") != ok || ok && !strings.Contains(fmt.Sprint(changes), "全部审批") {
			t.Fatalf("customer=%s changes=%v", customer, changes)
		}
	}
}
