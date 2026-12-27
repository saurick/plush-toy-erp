package service

import (
	"strings"
	"testing"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/shopspring/decimal"
)

func TestJsonrpcDispatcher_FinanceFactAPIRequiresEnabledModule(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	admin := workflowJSONRPCAdmin(
		[]string{biz.FinanceRoleKey},
		biz.PermissionFinanceReceivableConfirm,
		biz.PermissionFinanceReconciliationConfirm,
		biz.PermissionFinanceReceivableRead,
		biz.PermissionShipmentRead,
	)
	repo := &financeModuleGateOperationalFactRepo{}
	j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)

	readOnlyFinanceConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.06.28.finance-read-only",
		"finance",
		"read_only",
	)
	activateOperationalFactTestCustomerConfig(t, j, readOnlyFinanceConfig)

	_, createRes, err := j.handleOperationalFact(ctx, "create_receivable_from_shipment", "read-only-create", financeFactModuleGateParams(t))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if createRes == nil || createRes.Code != errcode.BusinessRuleViolation.Code {
		t.Fatalf("expected read_only finance create rejected, got %#v", createRes)
	}
	if repo.createFinanceFactCalls != 0 {
		t.Fatalf("read_only finance must not create finance fact, got %d calls", repo.createFinanceFactCalls)
	}
	_, listRes, err := j.handleOperationalFact(ctx, "list_finance_facts", "read-after-read-only", mustJSONRPCStruct(t, map[string]any{"limit": 20}))
	if err != nil {
		t.Fatalf("expected nil err listing historical finance facts, got %v", err)
	}
	if listRes == nil || listRes.Code != errcode.OK.Code {
		t.Fatalf("expected list_finance_facts to remain available for historical read, got %#v", listRes)
	}

	enabledConfig := customerConfigPublishParamsForRevision(t, "2026.06.28.finance-enabled")
	activateOperationalFactTestCustomerConfig(t, j, enabledConfig)
	_, createEnabledRes, err := j.handleOperationalFact(ctx, "create_receivable_from_shipment", "enabled-create", financeFactModuleGateParams(t))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if createEnabledRes == nil || createEnabledRes.Code != errcode.OK.Code {
		t.Fatalf("expected enabled create finance OK, got %#v", createEnabledRes)
	}
	for _, tc := range []struct {
		method string
		id     string
	}{
		{method: "post_finance_fact", id: "enabled-post"},
		{method: "settle_finance_fact", id: "enabled-settle"},
		{method: "cancel_finance_fact", id: "enabled-cancel"},
	} {
		params := map[string]any{"id": 300, "expected_version": 1}
		repo.financeFactType = biz.FinanceFactReceivable
		if tc.method == "settle_finance_fact" {
			repo.financeFactType = biz.FinanceFactReconciliation
		}
		if tc.method == "cancel_finance_fact" {
			params["reason"] = "客户账款已撤销"
		}
		_, res, err := j.handleOperationalFact(ctx, tc.method, tc.id, mustJSONRPCStruct(t, params))
		if err != nil {
			t.Fatalf("%s expected nil err, got %v", tc.method, err)
		}
		if res == nil || res.Code != errcode.OK.Code {
			t.Fatalf("%s expected enabled OK, got %#v", tc.method, res)
		}
	}
	for _, tc := range []struct {
		name   string
		method string
		params map[string]any
	}{
		{name: "missing reason", method: "cancel_finance_fact", params: map[string]any{"id": 300, "expected_version": 1}},
		{name: "blank reason", method: "cancel_finance_fact", params: map[string]any{"id": 300, "expected_version": 1, "reason": "   "}},
		{name: "too long reason", method: "cancel_finance_fact", params: map[string]any{"id": 300, "expected_version": 1, "reason": strings.Repeat("理", 256)}},
		{name: "unknown field", method: "cancel_finance_fact", params: map[string]any{"id": 300, "expected_version": 1, "reason": "客户撤销", "actor_id": 99}},
		{name: "legacy method alias", method: "cancelFinanceFact", params: map[string]any{"id": 300, "expected_version": 1, "reason": "客户撤销"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, res, err := j.handleOperationalFact(ctx, tc.method, "strict-cancel", mustJSONRPCStruct(t, tc.params))
			if err != nil {
				t.Fatalf("unexpected transport error: %v", err)
			}
			if res == nil || res.Code == errcode.OK.Code {
				t.Fatalf("invalid cancellation contract accepted: %#v", res)
			}
		})
	}
	if repo.cancelFinanceFactCalls != 1 {
		t.Fatalf("invalid cancellation requests reached repo, calls=%d", repo.cancelFinanceFactCalls)
	}

	disabledFinanceConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.06.28.finance-disabled",
		"finance",
		"disabled",
	)
	activateOperationalFactTestCustomerConfig(t, j, disabledFinanceConfig)
	for _, tc := range []struct {
		method string
		id     string
	}{
		{method: "post_finance_fact", id: "disabled-post"},
		{method: "settle_finance_fact", id: "disabled-settle"},
		{method: "cancel_finance_fact", id: "disabled-cancel"},
	} {
		params := map[string]any{"id": 300, "expected_version": 1}
		if tc.method == "cancel_finance_fact" {
			params["reason"] = "客户账款已撤销"
		}
		_, res, err := j.handleOperationalFact(ctx, tc.method, tc.id, mustJSONRPCStruct(t, params))
		if err != nil {
			t.Fatalf("%s expected nil err, got %v", tc.method, err)
		}
		if res == nil || res.Code != errcode.BusinessRuleViolation.Code {
			t.Fatalf("%s expected disabled finance rejected, got %#v", tc.method, res)
		}
	}
	if repo.postFinanceFactCalls != 1 || repo.settleFinanceFactCalls != 1 || repo.cancelFinanceFactCalls != 1 {
		t.Fatalf("disabled finance must not call post/settle/cancel again, post=%d settle=%d cancel=%d", repo.postFinanceFactCalls, repo.settleFinanceFactCalls, repo.cancelFinanceFactCalls)
	}
	if repo.cancelFinanceFactActorID != 7 {
		t.Fatalf("expected authenticated finance cancellation actor 7, got %d", repo.cancelFinanceFactActorID)
	}
	if repo.cancelFinanceFactReason != "客户账款已撤销" {
		t.Fatalf("expected trimmed business cancellation reason, got %q", repo.cancelFinanceFactReason)
	}
}

func TestJsonrpcDispatcher_FinanceFactSourceMethodsOwnFactFields(t *testing.T) {
	repo := &financeModuleGateOperationalFactRepo{}
	admin := workflowJSONRPCAdmin(
		[]string{biz.FinanceRoleKey},
		biz.PermissionFinanceReceivableConfirm,
		biz.PermissionFinanceInvoiceConfirm,
		biz.PermissionShipmentRead,
	)
	j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)
	activateOperationalFactTestCustomerConfig(
		t,
		j,
		customerConfigPublishParamsForRevision(t, "2026.07.14.finance-source-methods"),
	)
	ctx := workflowJSONRPCAdminContext()

	forged := financeFactModuleGateParams(t).AsMap()
	forged["amount"] = "999999"
	_, forgedRes, err := j.handleOperationalFact(ctx, "create_receivable_from_shipment", "finance-forged", mustJSONRPCStruct(t, forged))
	if err != nil || forgedRes == nil || forgedRes.Code != errcode.InvalidParam.Code {
		t.Fatalf("forged source finance request result=%#v err=%v", forgedRes, err)
	}
	if repo.createFinanceFactCalls != 0 {
		t.Fatalf("forged request reached repo, calls=%d", repo.createFinanceFactCalls)
	}

	_, legacyRes, err := j.handleOperationalFact(ctx, "create_finance_fact", "finance-legacy", financeFactModuleGateParams(t))
	if err != nil || legacyRes == nil || legacyRes.Code != errcode.UnknownMethod.Code {
		t.Fatalf("legacy generic finance method result=%#v err=%v", legacyRes, err)
	}

	invoiceParams := financeFactModuleGateParams(t).AsMap()
	invoiceParams["invoice_category"] = biz.FinanceInvoiceCategoryVATSpecial13
	_, invoiceRes, err := j.handleOperationalFact(ctx, "create_invoice_from_shipment", "finance-invoice", mustJSONRPCStruct(t, invoiceParams))
	if err != nil || invoiceRes == nil || invoiceRes.Code != errcode.OK.Code {
		t.Fatalf("source invoice result=%#v err=%v", invoiceRes, err)
	}
	created := repo.createdFinanceFact
	if created == nil || created.FactType != biz.FinanceFactInvoice || created.CounterpartyType != biz.FinanceCounterpartyCustomer || created.CounterpartyID == nil || *created.CounterpartyID != 501 || !created.Amount.Equal(decimal.RequireFromString("128.50")) || created.Currency != biz.FinanceCurrencyCNY || !created.FeeAmount.IsZero() {
		t.Fatalf("source-derived invoice mutation=%#v", created)
	}
	if created.SourceType == nil || *created.SourceType != biz.ShipmentSourceType || created.SourceID == nil || *created.SourceID != 9001 || created.InvoiceCategory == nil || *created.InvoiceCategory != biz.FinanceInvoiceCategoryVATSpecial13 {
		t.Fatalf("source-derived invoice linkage=%#v", created)
	}
}

func TestJsonrpcDispatcher_ProductionFactAPIRequiresEnabledModule(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	admin := workflowJSONRPCAdmin(
		[]string{biz.ProductionRoleKey, biz.WarehouseRoleKey},
		biz.PermissionProductionCompletionCreate,
		biz.PermissionProductionFactPost,
		biz.PermissionProductionFactCancel,
		biz.PermissionProductionFactRead,
		biz.PermissionWarehouseInboundConfirm,
		biz.PermissionPMCPlanRead,
		biz.PermissionProductionWIPRead,
	)
	repo := &productionModuleGateOperationalFactRepo{}
	j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)

	missingProductionConfig := customerConfigPublishParamsForRevision(t, "2026.06.28.production-missing")
	activateOperationalFactTestCustomerConfig(t, j, missingProductionConfig)
	_, missingCreateRes, err := j.handleOperationalFact(ctx, "create_production_completion_from_order", "missing-create", productionFactModuleGateParams(t))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if missingCreateRes == nil || missingCreateRes.Code != errcode.BusinessRuleViolation.Code {
		t.Fatalf("expected missing production module create rejected, got %#v", missingCreateRes)
	}
	if repo.createProductionFactCalls != 0 {
		t.Fatalf("missing production module must not create production fact, got %d calls", repo.createProductionFactCalls)
	}
	_, listRes, err := j.handleOperationalFact(ctx, "list_production_facts", "read-after-missing", mustJSONRPCStruct(t, map[string]any{"limit": 20}))
	if err != nil {
		t.Fatalf("expected nil err listing historical production facts, got %v", err)
	}
	if listRes == nil || listRes.Code != errcode.OK.Code {
		t.Fatalf("expected list_production_facts to remain available for historical read, got %#v", listRes)
	}

	readOnlyProductionConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.06.28.production-read-only",
		"production",
		"read_only",
	)
	activateOperationalFactTestCustomerConfig(t, j, readOnlyProductionConfig)
	_, readOnlyCreateRes, err := j.handleOperationalFact(ctx, "create_production_completion_from_order", "read-only-create", productionFactModuleGateParams(t))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if readOnlyCreateRes == nil || readOnlyCreateRes.Code != errcode.BusinessRuleViolation.Code {
		t.Fatalf("expected read_only production create rejected, got %#v", readOnlyCreateRes)
	}

	enabledProductionConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.06.28.production-enabled",
		"production",
		"enabled",
	)
	activateOperationalFactTestCustomerConfig(t, j, enabledProductionConfig)
	_, createEnabledRes, err := j.handleOperationalFact(ctx, "create_production_completion_from_order", "enabled-create", productionFactModuleGateParams(t))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if createEnabledRes == nil || createEnabledRes.Code != errcode.OK.Code {
		t.Fatalf("expected enabled create production OK, got %#v", createEnabledRes)
	}
	_, postRes, err := j.handleOperationalFact(ctx, "post_production_fact", "enabled-post", mustJSONRPCStruct(t, map[string]any{
		"id": 500, "expected_version": 1,
	}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if postRes == nil || postRes.Code != errcode.OK.Code {
		t.Fatalf("expected enabled post production OK, got %#v", postRes)
	}
	_, cancelRes, err := j.handleOperationalFact(ctx, "cancel_production_fact", "enabled-cancel", mustJSONRPCStruct(t, map[string]any{
		"id": 500, "expected_version": 2, "reason": "完工入库登记有误",
	}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if cancelRes == nil || cancelRes.Code != errcode.OK.Code {
		t.Fatalf("expected enabled cancel production OK, got %#v", cancelRes)
	}

	disabledProductionConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.06.28.production-disabled",
		"production",
		"disabled",
	)
	activateOperationalFactTestCustomerConfig(t, j, disabledProductionConfig)
	for _, tc := range []struct {
		method string
		id     string
	}{
		{method: "post_production_fact", id: "disabled-post"},
		{method: "cancel_production_fact", id: "disabled-cancel"},
	} {
		params := map[string]any{"id": 500, "expected_version": 1}
		if tc.method == "cancel_production_fact" {
			params["reason"] = "完工入库登记有误"
		}
		_, res, err := j.handleOperationalFact(ctx, tc.method, tc.id, mustJSONRPCStruct(t, params))
		if err != nil {
			t.Fatalf("%s expected nil err, got %v", tc.method, err)
		}
		if res == nil || res.Code != errcode.BusinessRuleViolation.Code {
			t.Fatalf("%s expected disabled production rejected, got %#v", tc.method, res)
		}
	}
	if repo.postProductionFactCalls != 1 || repo.cancelProductionFactCalls != 1 {
		t.Fatalf("disabled production must not call post/cancel again, post=%d cancel=%d", repo.postProductionFactCalls, repo.cancelProductionFactCalls)
	}
}

func TestJsonrpcDispatcher_ProductionCompletionSeparatesReportingFromWarehouseInbound(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	activateEnabledProduction := func(dispatcher *jsonrpcDispatcher, revision string) {
		t.Helper()
		activateOperationalFactTestCustomerConfig(t, dispatcher, customerConfigPublishParamsWithRevisionAndModuleState(
			t,
			customerConfigPublishParams(t),
			revision,
			"production",
			"enabled",
		))
	}

	productionRepo := &productionModuleGateOperationalFactRepo{}
	productionDispatcher := newOperationalFactJSONRPCTestDataWithRepo(t, workflowJSONRPCAdmin(
		[]string{biz.ProductionRoleKey},
		biz.PermissionProductionFactRead,
		biz.PermissionProductionFactPost,
		biz.PermissionProductionFactCancel,
	), productionRepo)
	activateEnabledProduction(productionDispatcher, "2026.08.11.production-completion-production")
	_, deniedPost, err := productionDispatcher.handleOperationalFact(ctx, "post_production_fact", "production-cannot-confirm-inbound", mustJSONRPCStruct(t, map[string]any{
		"id": 600, "expected_version": 1,
	}))
	if err != nil {
		t.Fatalf("production completion post transport error: %v", err)
	}
	if deniedPost == nil || deniedPost.Code != errcode.PermissionDenied.Code || productionRepo.postProductionFactCalls != 0 {
		t.Fatalf("production role confirmed finished-goods inbound: result=%#v calls=%d", deniedPost, productionRepo.postProductionFactCalls)
	}
	_, cancelledDraft, err := productionDispatcher.handleOperationalFact(ctx, "cancel_production_fact", "production-withdraws-draft-report", mustJSONRPCStruct(t, map[string]any{
		"id": 600, "expected_version": 1, "reason": "完工数量填错，撤回重报",
	}))
	if err != nil {
		t.Fatalf("production draft cancellation transport error: %v", err)
	}
	if cancelledDraft == nil || cancelledDraft.Code != errcode.OK.Code || productionRepo.cancelProductionFactCalls != 1 {
		t.Fatalf("production role could not withdraw draft completion report: result=%#v calls=%d", cancelledDraft, productionRepo.cancelProductionFactCalls)
	}

	warehouseRepo := &productionModuleGateOperationalFactRepo{}
	warehouseDispatcher := newOperationalFactJSONRPCTestDataWithRepo(t, workflowJSONRPCAdmin(
		[]string{biz.WarehouseRoleKey},
		biz.PermissionProductionFactRead,
		biz.PermissionProductionWIPRead,
		biz.PermissionWarehouseInboundConfirm,
	), warehouseRepo)
	activateEnabledProduction(warehouseDispatcher, "2026.08.11.production-completion-warehouse")
	_, saved, err := warehouseDispatcher.handleOperationalFact(ctx, "save_production_completion_draft", "warehouse-checks-completion", mustJSONRPCStruct(t, map[string]any{
		"id": 601, "expected_version": 1, "warehouse_id": 2, "new_lot_no": "FG-20260811-001",
		"quantity": "8", "occurred_at": "2026-08-11T10:00:00Z", "note": "仓库实收核对",
	}))
	if err != nil {
		t.Fatalf("warehouse completion draft save transport error: %v", err)
	}
	if saved == nil || saved.Code != errcode.OK.Code || warehouseRepo.saveProductionFactDraftCalls != 1 {
		t.Fatalf("warehouse role could not check completion draft: result=%#v calls=%d", saved, warehouseRepo.saveProductionFactDraftCalls)
	}
	_, posted, err := warehouseDispatcher.handleOperationalFact(ctx, "post_production_fact", "warehouse-confirms-inbound", mustJSONRPCStruct(t, map[string]any{
		"id": 601, "expected_version": 2,
	}))
	if err != nil {
		t.Fatalf("warehouse inbound post transport error: %v", err)
	}
	if posted == nil || posted.Code != errcode.OK.Code || warehouseRepo.postProductionFactCalls != 1 {
		t.Fatalf("warehouse role could not confirm finished-goods inbound: result=%#v calls=%d", posted, warehouseRepo.postProductionFactCalls)
	}
	_, reversed, err := warehouseDispatcher.handleOperationalFact(ctx, "cancel_production_fact", "warehouse-reverses-inbound", mustJSONRPCStruct(t, map[string]any{
		"id": 601, "expected_version": 3, "reason": "实收批次核对有误",
	}))
	if err != nil {
		t.Fatalf("warehouse inbound reversal transport error: %v", err)
	}
	if reversed == nil || reversed.Code != errcode.OK.Code || warehouseRepo.cancelProductionFactCalls != 1 {
		t.Fatalf("warehouse role could not reverse finished-goods inbound: result=%#v calls=%d", reversed, warehouseRepo.cancelProductionFactCalls)
	}

	warehouseMaterialRepo := &productionModuleGateOperationalFactRepo{
		factTypes: map[int]string{602: biz.ProductionFactMaterialIssue},
	}
	warehouseMaterialDispatcher := newOperationalFactJSONRPCTestDataWithRepo(t, workflowJSONRPCAdmin(
		[]string{biz.WarehouseRoleKey},
		biz.PermissionProductionFactRead,
		biz.PermissionWarehouseInboundConfirm,
	), warehouseMaterialRepo)
	activateEnabledProduction(warehouseMaterialDispatcher, "2026.08.11.production-completion-warehouse-material")
	_, deniedMaterial, err := warehouseMaterialDispatcher.handleOperationalFact(ctx, "post_production_fact", "warehouse-cannot-post-material-issue", mustJSONRPCStruct(t, map[string]any{
		"id": 602, "expected_version": 1,
	}))
	if err != nil {
		t.Fatalf("warehouse material issue post transport error: %v", err)
	}
	if deniedMaterial == nil || deniedMaterial.Code != errcode.PermissionDenied.Code || warehouseMaterialRepo.postProductionFactCalls != 0 {
		t.Fatalf("warehouse inbound permission posted a material issue: result=%#v calls=%d", deniedMaterial, warehouseMaterialRepo.postProductionFactCalls)
	}

	productionMaterialRepo := &productionModuleGateOperationalFactRepo{
		factTypes: map[int]string{603: biz.ProductionFactMaterialIssue},
	}
	productionMaterialDispatcher := newOperationalFactJSONRPCTestDataWithRepo(t, workflowJSONRPCAdmin(
		[]string{biz.ProductionRoleKey},
		biz.PermissionProductionFactRead,
		biz.PermissionProductionFactPost,
		biz.PermissionProductionFactCancel,
	), productionMaterialRepo)
	activateEnabledProduction(productionMaterialDispatcher, "2026.08.11.production-completion-production-material")
	_, materialPosted, err := productionMaterialDispatcher.handleOperationalFact(ctx, "post_production_fact", "production-cannot-post-material-issue", mustJSONRPCStruct(t, map[string]any{
		"id": 603, "expected_version": 1,
	}))
	if err != nil || materialPosted == nil || materialPosted.Code != errcode.PermissionDenied.Code || productionMaterialRepo.postProductionFactCalls != 0 {
		t.Fatalf("production bypassed warehouse material issue permission: result=%#v err=%v", materialPosted, err)
	}
	_, materialCancelled, err := productionMaterialDispatcher.handleOperationalFact(ctx, "cancel_production_fact", "production-cannot-cancel-material-issue", mustJSONRPCStruct(t, map[string]any{
		"id": 603, "expected_version": 2, "reason": "领料登记有误",
	}))
	if err != nil || materialCancelled == nil || materialCancelled.Code != errcode.PermissionDenied.Code || productionMaterialRepo.cancelProductionFactCalls != 0 {
		t.Fatalf("production bypassed warehouse material issue cancellation permission: result=%#v err=%v", materialCancelled, err)
	}
}

func TestJsonrpcDispatcher_ProductionMaterialIssueUsesExactPermissionAndStrictSourceContract(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	repo := &productionModuleGateOperationalFactRepo{}
	admin := workflowJSONRPCAdmin(
		[]string{biz.WarehouseRoleKey},
		biz.PermissionProductionMaterialIssueCreate,
		biz.PermissionProductionFactRead,
		biz.PermissionPMCPlanRead,
	)
	j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)
	enabledProductionConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.07.14.production-material-source",
		"production",
		"enabled",
	)
	activateOperationalFactTestCustomerConfig(t, j, enabledProductionConfig)

	for _, forbiddenField := range []string{"material_id", "unit_id", "source_type", "source_id", "source_line_id", "subject_type", "subject_id"} {
		forged := productionMaterialIssueModuleGateParams(t).AsMap()
		forged[forbiddenField] = float64(999)
		if forbiddenField == "source_type" || forbiddenField == "subject_type" {
			forged[forbiddenField] = "FORGED"
		}
		_, forgedRes, err := j.handleOperationalFact(ctx, "create_production_material_issue_from_order", "forged-"+forbiddenField, mustJSONRPCStruct(t, forged))
		if err != nil {
			t.Fatalf("forged %s transport error: %v", forbiddenField, err)
		}
		if forgedRes == nil || forgedRes.Code != errcode.InvalidParam.Code {
			t.Fatalf("forged %s result=%#v", forbiddenField, forgedRes)
		}
	}
	if repo.createProductionMaterialIssueCalls != 0 {
		t.Fatalf("forged material issue payloads reached repo %d times", repo.createProductionMaterialIssueCalls)
	}

	_, createdRes, err := j.handleOperationalFact(
		ctx,
		"create_production_material_issue_from_order",
		"material-issue-create",
		productionMaterialIssueModuleGateParams(t),
	)
	if err != nil {
		t.Fatalf("material issue create transport error: %v", err)
	}
	if createdRes == nil || createdRes.Code != errcode.OK.Code || repo.lastProductionMaterialIssueCreate == nil {
		t.Fatalf("material issue create result=%#v input=%#v", createdRes, repo.lastProductionMaterialIssueCreate)
	}
	created := repo.lastProductionMaterialIssueCreate
	if created.ProductionOrderID != 21 || created.ProductionOrderItemID != 22 || created.ProductionOrderMaterialRequirementID != 203 || created.WarehouseID != 1 || !created.Quantity.Equal(decimal.NewFromInt(6)) {
		t.Fatalf("material issue operator-owned input=%#v", created)
	}

	_, listRes, err := j.handleOperationalFact(
		ctx,
		"list_production_order_material_requirements",
		"material-requirements-list",
		mustJSONRPCStruct(t, map[string]any{"production_order_id": float64(21)}),
	)
	if err != nil || listRes == nil || listRes.Code != errcode.OK.Code {
		t.Fatalf("material requirements list result=%#v err=%v", listRes, err)
	}
	listData := listRes.Data.AsMap()
	items, ok := listData["material_requirements"].([]any)
	if !ok || len(items) != 1 {
		t.Fatalf("material requirements payload=%#v", listData)
	}

	legacyAdmin := workflowJSONRPCAdmin(
		[]string{biz.WarehouseRoleKey},
		biz.PermissionPMCPlanUpdate,
		biz.PermissionWarehouseAdjustmentCreate,
		biz.PermissionProductionCompletionCreate,
	)
	deniedDispatcher := newOperationalFactJSONRPCTestDataWithRepo(t, legacyAdmin, &productionModuleGateOperationalFactRepo{})
	_, denied, err := deniedDispatcher.handleOperationalFact(
		ctx,
		"create_production_material_issue_from_order",
		"legacy-material-issue-permission",
		productionMaterialIssueModuleGateParams(t),
	)
	if err != nil {
		t.Fatalf("legacy material issue permission transport error: %v", err)
	}
	if denied == nil || denied.Code != errcode.PermissionDenied.Code {
		t.Fatalf("legacy broad permissions authorized material issue: %#v", denied)
	}
}

func TestJsonrpcDispatcher_OutsourcingFactAPIRequiresEnabledModule(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	admin := workflowJSONRPCAdmin(
		[]string{biz.PurchaseRoleKey, biz.WarehouseRoleKey},
		biz.PermissionOutsourcingFactRead,
		biz.PermissionOutsourcingOrderRead,
		biz.PermissionOutsourcingMaterialIssueCreate,
		biz.PermissionOutsourcingReturnReceiptCreate,
		biz.PermissionOutsourcingFactPost,
		biz.PermissionOutsourcingFactCancel,
	)
	repo := &outsourcingModuleGateOperationalFactRepo{}
	j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)

	missingOutsourcingConfig := customerConfigPublishParamsForRevision(t, "2026.06.28.outsourcing-missing")
	activateOperationalFactTestCustomerConfig(t, j, missingOutsourcingConfig)
	_, missingCreateRes, err := j.handleOperationalFact(ctx, "create_outsourcing_material_issue_from_order", "missing-create", outsourcingFactModuleGateParams(t))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if missingCreateRes == nil || missingCreateRes.Code != errcode.BusinessRuleViolation.Code {
		t.Fatalf("expected missing outsourcing module create rejected, got %#v", missingCreateRes)
	}
	if repo.createOutsourcingMaterialIssueCalls != 0 {
		t.Fatalf("missing outsourcing module must not create outsourcing fact, got %d calls", repo.createOutsourcingMaterialIssueCalls)
	}
	_, listRes, err := j.handleOperationalFact(ctx, "list_outsourcing_facts", "read-after-missing", mustJSONRPCStruct(t, map[string]any{"limit": 20}))
	if err != nil {
		t.Fatalf("expected nil err listing historical outsourcing facts, got %v", err)
	}
	if listRes == nil || listRes.Code != errcode.OK.Code {
		t.Fatalf("expected list_outsourcing_facts to remain available for historical read, got %#v", listRes)
	}
	if scope, denied := j.currentWarehouseDataScope(ctx); denied != nil || listRes.Data.AsMap()["full_warehouse_scope"] != scope.IsAll() {
		t.Fatalf("outsourcing list must report if the warehouse scope is complete: %v", listRes.Data.AsMap()["full_warehouse_scope"])
	}

	readOnlyOutsourcingConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.06.28.outsourcing-read-only",
		"outsourcing_orders",
		"read_only",
	)
	activateOperationalFactTestCustomerConfig(t, j, readOnlyOutsourcingConfig)
	_, readOnlyCreateRes, err := j.handleOperationalFact(ctx, "create_outsourcing_material_issue_from_order", "read-only-create", outsourcingFactModuleGateParams(t))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if readOnlyCreateRes == nil || readOnlyCreateRes.Code != errcode.BusinessRuleViolation.Code {
		t.Fatalf("expected read_only outsourcing create rejected, got %#v", readOnlyCreateRes)
	}

	enabledOutsourcingConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.06.28.outsourcing-enabled",
		"outsourcing_orders",
		"enabled",
	)
	activateOperationalFactTestCustomerConfig(t, j, enabledOutsourcingConfig)
	_, createEnabledRes, err := j.handleOperationalFact(ctx, "create_outsourcing_material_issue_from_order", "enabled-create", outsourcingFactModuleGateParams(t))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if createEnabledRes == nil || createEnabledRes.Code != errcode.OK.Code {
		t.Fatalf("expected enabled create outsourcing OK, got %#v", createEnabledRes)
	}
	_, retiredCreateRes, err := j.handleOperationalFact(ctx, "create_outsourcing_fact", "retired-create", outsourcingFactModuleGateParams(t))
	if err != nil {
		t.Fatalf("expected nil err for retired create, got %v", err)
	}
	if retiredCreateRes == nil || retiredCreateRes.Code != errcode.UnknownMethod.Code {
		t.Fatalf("expected generic outsourcing create to be retired, got %#v", retiredCreateRes)
	}
	_, postRes, err := j.handleOperationalFact(ctx, "post_outsourcing_fact", "enabled-post", mustJSONRPCStruct(t, map[string]any{
		"id": 600, "expected_version": 1,
	}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if postRes == nil || postRes.Code != errcode.OK.Code {
		t.Fatalf("expected enabled post outsourcing OK, got %#v", postRes)
	}
	_, cancelRes, err := j.handleOperationalFact(ctx, "cancel_outsourcing_fact", "enabled-cancel", mustJSONRPCStruct(t, map[string]any{
		"id": 600, "expected_version": 2, "reason": "委外事实登记有误",
	}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if cancelRes == nil || cancelRes.Code != errcode.OK.Code {
		t.Fatalf("expected enabled cancel outsourcing OK, got %#v", cancelRes)
	}

	disabledOutsourcingConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.06.28.outsourcing-disabled",
		"outsourcing_orders",
		"disabled",
	)
	activateOperationalFactTestCustomerConfig(t, j, disabledOutsourcingConfig)
	for _, tc := range []struct {
		method string
		id     string
	}{
		{method: "post_outsourcing_fact", id: "disabled-post"},
		{method: "cancel_outsourcing_fact", id: "disabled-cancel"},
	} {
		params := map[string]any{"id": 600, "expected_version": 1}
		if tc.method == "cancel_outsourcing_fact" {
			params["reason"] = "委外事实登记有误"
		}
		_, res, err := j.handleOperationalFact(ctx, tc.method, tc.id, mustJSONRPCStruct(t, params))
		if err != nil {
			t.Fatalf("%s expected nil err, got %v", tc.method, err)
		}
		if res == nil || res.Code != errcode.BusinessRuleViolation.Code {
			t.Fatalf("%s expected disabled outsourcing rejected, got %#v", tc.method, res)
		}
	}
	if repo.postOutsourcingFactCalls != 1 || repo.cancelOutsourcingFactCalls != 1 {
		t.Fatalf("disabled outsourcing must not call post/cancel again, post=%d cancel=%d", repo.postOutsourcingFactCalls, repo.cancelOutsourcingFactCalls)
	}
}

func TestJsonrpcDispatcher_StockReservationAPIRequiresEnabledInventoryModule(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	admin := workflowJSONRPCAdmin(
		[]string{biz.SalesRoleKey, biz.WarehouseRoleKey},
		biz.PermissionWarehouseInventoryRead,
		biz.PermissionSalesOrderRead,
		biz.PermissionSalesOrderItemRead,
		biz.PermissionStockReservationCreate,
		biz.PermissionStockReservationRelease,
	)
	repo := &stockReservationModuleGateOperationalFactRepo{}
	j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)

	readOnlyInventoryConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.06.28.stock-reservation-inventory-read-only",
		"inventory",
		"read_only",
	)
	activateOperationalFactTestCustomerConfig(t, j, readOnlyInventoryConfig)

	_, createRes, err := j.handleOperationalFact(ctx, "create_stock_reservation_from_sales_order", "read-only-create", stockReservationModuleGateParams(t))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if createRes == nil || createRes.Code != errcode.BusinessRuleViolation.Code {
		t.Fatalf("expected read_only inventory create reservation rejected, got %#v", createRes)
	}
	if repo.createStockReservationCalls != 0 {
		t.Fatalf("read_only inventory must not create stock reservation, got %d calls", repo.createStockReservationCalls)
	}
	_, listRes, err := j.handleOperationalFact(ctx, "list_stock_reservations", "read-after-read-only", mustJSONRPCStruct(t, map[string]any{"limit": 20}))
	if err != nil {
		t.Fatalf("expected nil err listing historical stock reservations, got %v", err)
	}
	if listRes == nil || listRes.Code != errcode.OK.Code {
		t.Fatalf("expected list_stock_reservations to remain available for historical read, got %#v", listRes)
	}

	enabledConfig := customerConfigPublishParamsForRevision(t, "2026.06.28.stock-reservation-inventory-enabled")
	activateOperationalFactTestCustomerConfig(t, j, enabledConfig)
	_, retiredRes, err := j.handleOperationalFact(ctx, "create_stock_reservation", "retired-generic-create", stockReservationModuleGateParams(t))
	if err != nil {
		t.Fatalf("retired generic reservation transport error: %v", err)
	}
	if retiredRes == nil || retiredRes.Code != errcode.UnknownMethod.Code || repo.createStockReservationCalls != 0 {
		t.Fatalf("generic reservation method must remain retired, result=%#v calls=%d", retiredRes, repo.createStockReservationCalls)
	}
	forged := stockReservationModuleGateParams(t).AsMap()
	forged["product_id"] = float64(999)
	_, forgedRes, err := j.handleOperationalFact(ctx, "create_stock_reservation_from_sales_order", "forged-derived-field", mustJSONRPCStruct(t, forged))
	if err != nil {
		t.Fatalf("forged reservation transport error: %v", err)
	}
	if forgedRes == nil || forgedRes.Code != errcode.InvalidParam.Code || repo.createStockReservationCalls != 0 {
		t.Fatalf("derived reservation fields must be rejected, result=%#v calls=%d", forgedRes, repo.createStockReservationCalls)
	}
	missingSource := stockReservationModuleGateParams(t).AsMap()
	delete(missingSource, "sales_order_item_id")
	_, missingSourceRes, err := j.handleOperationalFact(ctx, "create_stock_reservation_from_sales_order", "missing-source", mustJSONRPCStruct(t, missingSource))
	if err != nil {
		t.Fatalf("missing reservation source transport error: %v", err)
	}
	if missingSourceRes == nil || missingSourceRes.Code != errcode.InvalidParam.Code || repo.createStockReservationCalls != 0 {
		t.Fatalf("missing reservation source must be rejected, result=%#v calls=%d", missingSourceRes, repo.createStockReservationCalls)
	}
	_, createEnabledRes, err := j.handleOperationalFact(ctx, "create_stock_reservation_from_sales_order", "enabled-create", stockReservationModuleGateParams(t))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if createEnabledRes == nil || createEnabledRes.Code != errcode.OK.Code {
		t.Fatalf("expected enabled create stock reservation OK, got %#v", createEnabledRes)
	}
	if repo.lastStockReservationFromSalesOrderCreate == nil || repo.lastStockReservationFromSalesOrderCreate.SalesOrderID != 11 || repo.lastStockReservationFromSalesOrderCreate.SalesOrderItemID != 12 {
		t.Fatalf("sourced reservation input was not preserved: %#v", repo.lastStockReservationFromSalesOrderCreate)
	}
	_, releaseRes, err := j.handleOperationalFact(ctx, "release_stock_reservation", "enabled-release", mustJSONRPCStruct(t, map[string]any{"id": 400}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if releaseRes == nil || releaseRes.Code != errcode.OK.Code {
		t.Fatalf("expected enabled release stock reservation OK, got %#v", releaseRes)
	}
	_, consumeRes, err := j.handleOperationalFact(ctx, "consume_stock_reservation", "enabled-consume", mustJSONRPCStruct(t, map[string]any{"id": 400}))
	if err != nil {
		t.Fatalf("expected nil err, got %v", err)
	}
	if consumeRes == nil || consumeRes.Code != errcode.UnknownMethod.Code {
		t.Fatalf("expected independent reservation consume API removed, got %#v", consumeRes)
	}

	disabledInventoryConfig := customerConfigPublishParamsWithRevisionAndModuleState(
		t,
		customerConfigPublishParams(t),
		"2026.06.28.stock-reservation-inventory-disabled",
		"inventory",
		"disabled",
	)
	activateOperationalFactTestCustomerConfig(t, j, disabledInventoryConfig)
	_, disabledReleaseRes, err := j.handleOperationalFact(ctx, "release_stock_reservation", "disabled-release", mustJSONRPCStruct(t, map[string]any{"id": 400}))
	if err != nil {
		t.Fatalf("release_stock_reservation expected nil err, got %v", err)
	}
	if disabledReleaseRes == nil || disabledReleaseRes.Code != errcode.BusinessRuleViolation.Code {
		t.Fatalf("release_stock_reservation expected disabled inventory rejected, got %#v", disabledReleaseRes)
	}
	if repo.releaseStockReservationCalls != 1 {
		t.Fatalf("disabled inventory must not call release again, release=%d", repo.releaseStockReservationCalls)
	}
}
