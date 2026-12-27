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

func TestJsonrpcDispatcher_CancelFinanceFactAuthAndPermissions(t *testing.T) {
	params := mustJSONRPCStruct(t, map[string]any{"id": 300, "expected_version": 1, "reason": "客户撤销账款"})
	repo := &financeModuleGateOperationalFactRepo{}
	j := newOperationalFactJSONRPCTestDataWithRepo(t, workflowJSONRPCAdmin([]string{biz.FinanceRoleKey}), repo)
	_, noLogin, _ := j.handleOperationalFact(context.Background(), "cancel_finance_fact", "no-login", params)
	if noLogin.Code != errcode.AuthRequired.Code {
		t.Fatalf("no login=%#v", noLogin)
	}
	nonAdminCtx := biz.NewContextWithClaims(context.Background(), &biz.AuthClaims{UserID: 7, Username: "admin", Role: biz.RoleUser})
	_, nonAdmin, _ := j.handleOperationalFact(nonAdminCtx, "cancel_finance_fact", "non-admin", params)
	if nonAdmin.Code != errcode.AdminRequired.Code {
		t.Fatalf("non admin=%#v", nonAdmin)
	}
	_, denied, _ := j.handleOperationalFact(workflowJSONRPCAdminContext(), "cancel_finance_fact", "denied", params)
	if denied.Code != errcode.PermissionDenied.Code {
		t.Fatalf("permission denied=%#v", denied)
	}
	j.adminReader = stubAdminAccountReader{admin: &biz.AdminUser{ID: 7, Username: "admin", Disabled: true}}
	_, disabled, _ := j.handleOperationalFact(workflowJSONRPCAdminContext(), "cancel_finance_fact", "disabled", params)
	if disabled.Code != errcode.AdminDisabled.Code {
		t.Fatalf("disabled=%#v", disabled)
	}
	j.adminReader = stubAdminAccountReader{admin: &biz.AdminUser{ID: 7, Username: "admin", IsSuperAdmin: true}}
	_, superAdmin, _ := j.handleOperationalFact(workflowJSONRPCAdminContext(), "cancel_finance_fact", "super-admin", params)
	if superAdmin.Code != errcode.OK.Code || repo.cancelFinanceFactCalls != 1 {
		t.Fatalf("super admin cancellation=%#v calls=%d", superAdmin, repo.cancelFinanceFactCalls)
	}
}

func TestJsonrpcDispatcher_FinanceFactSourceCreateRequiresReceivablePermission(t *testing.T) {
	repo := &financeModuleGateOperationalFactRepo{}
	admin := workflowJSONRPCAdmin(
		[]string{biz.FinanceRoleKey},
		biz.PermissionFinancePayableConfirm,
	)
	j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)
	activateOperationalFactTestCustomerConfig(
		t,
		j,
		customerConfigPublishParamsForRevision(t, "2026.07.14.finance-create-scope"),
	)

	_, res, err := j.handleOperationalFact(
		workflowJSONRPCAdminContext(),
		"create_receivable_from_shipment",
		"finance-create-scope",
		financeFactModuleGateParams(t),
	)
	if err != nil {
		t.Fatalf("unexpected transport error: %v", err)
	}
	if res == nil || res.Code != errcode.PermissionDenied.Code {
		t.Fatalf("payable-only admin created receivable fact: %#v", res)
	}
	if repo.createFinanceFactCalls != 0 {
		t.Fatalf("unauthorized create reached repo, calls=%d", repo.createFinanceFactCalls)
	}
}

func TestJsonrpcDispatcher_FinanceFactSourceMethodsRequireExactFamilyPermission(t *testing.T) {
	tests := []struct {
		name       string
		revision   string
		permission string
		method     string
	}{
		{
			name:       "receivable permission cannot create invoice",
			revision:   "2026.07.15.finance-receivable-exact",
			permission: biz.PermissionFinanceReceivableConfirm,
			method:     "create_invoice_from_shipment",
		},
		{
			name:       "invoice permission cannot create receivable",
			revision:   "2026.07.15.finance-invoice-exact",
			permission: biz.PermissionFinanceInvoiceConfirm,
			method:     "create_receivable_from_shipment",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			repo := &financeModuleGateOperationalFactRepo{}
			admin := workflowJSONRPCAdmin([]string{biz.FinanceRoleKey}, tt.permission)
			j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)
			activateOperationalFactTestCustomerConfig(
				t,
				j,
				customerConfigPublishParamsForRevision(t, tt.revision),
			)
			params := financeFactModuleGateParams(t).AsMap()
			if tt.method == "create_invoice_from_shipment" {
				params["invoice_category"] = biz.FinanceInvoiceCategoryVATSpecial13
			}
			_, res, err := j.handleOperationalFact(
				workflowJSONRPCAdminContext(),
				tt.method,
				"finance-exact-source-permission",
				mustJSONRPCStruct(t, params),
			)
			if err != nil {
				t.Fatalf("unexpected transport error: %v", err)
			}
			if res == nil || res.Code != errcode.PermissionDenied.Code {
				t.Fatalf("cross-family source create result=%#v", res)
			}
			if repo.createFinanceFactCalls != 0 {
				t.Fatalf("unauthorized source create reached repo, calls=%d", repo.createFinanceFactCalls)
			}
		})
	}
}

func TestJsonrpcDispatcher_FinanceFactMutationsRequireTargetTypePermission(t *testing.T) {
	for _, method := range []string{"post_finance_fact", "settle_finance_fact", "cancel_finance_fact"} {
		t.Run(method, func(t *testing.T) {
			repo := &financeModuleGateOperationalFactRepo{financeFactType: biz.FinanceFactReceivable}
			admin := workflowJSONRPCAdmin(
				[]string{biz.FinanceRoleKey},
				biz.PermissionFinancePayableConfirm,
			)
			j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)
			activateOperationalFactTestCustomerConfig(
				t,
				j,
				customerConfigPublishParamsForRevision(t, "2026.07.14.finance-mutation-scope-"+method),
			)
			params := map[string]any{"id": 300, "expected_version": 1}
			if method == "cancel_finance_fact" {
				params["reason"] = "客户账款已撤销"
			}

			_, res, err := j.handleOperationalFact(
				workflowJSONRPCAdminContext(),
				method,
				"finance-mutation-scope",
				mustJSONRPCStruct(t, params),
			)
			if err != nil {
				t.Fatalf("unexpected transport error: %v", err)
			}
			if res == nil || res.Code != errcode.PermissionDenied.Code {
				t.Fatalf("payable-only admin mutated receivable fact: %#v", res)
			}
			if repo.getFinanceFactCalls != 1 {
				t.Fatalf("target fact must be read exactly once, calls=%d", repo.getFinanceFactCalls)
			}
			if repo.postFinanceFactCalls != 0 || repo.settleFinanceFactCalls != 0 || repo.cancelFinanceFactCalls != 0 {
				t.Fatalf(
					"unauthorized mutation reached repo: post=%d settle=%d cancel=%d",
					repo.postFinanceFactCalls,
					repo.settleFinanceFactCalls,
					repo.cancelFinanceFactCalls,
				)
			}
		})
	}
}

func TestJsonrpcDispatcher_FinanceFactListUsesReadScope(t *testing.T) {
	repo := &financeModuleGateOperationalFactRepo{}
	admin := workflowJSONRPCAdmin(
		[]string{biz.FinanceRoleKey},
		biz.PermissionFinanceReceivableRead,
	)
	j := newOperationalFactJSONRPCTestDataWithRepo(t, admin, repo)

	_, res, err := j.handleOperationalFact(
		workflowJSONRPCAdminContext(),
		"list_finance_facts",
		"finance-list-scope",
		mustJSONRPCStruct(t, map[string]any{"limit": 20}),
	)
	if err != nil {
		t.Fatalf("unexpected transport error: %v", err)
	}
	if res == nil || res.Code != errcode.OK.Code {
		t.Fatalf("receivable list failed: %#v", res)
	}
	if !repo.listFinanceAccess.AllowsType(biz.FinanceFactReceivable) {
		t.Errorf("receivable read scope must allow receivables: %#v", repo.listFinanceAccess)
	}
	for _, factType := range []string{
		biz.FinanceFactPayable,
		biz.FinanceFactInvoice,
		"PAYMENT",
		biz.FinanceFactReconciliation,
	} {
		if repo.listFinanceAccess.AllowsType(factType) {
			t.Errorf("receivable read scope must reject %s facts: %#v", factType, repo.listFinanceAccess)
		}
	}

	_, denied, err := j.handleOperationalFact(
		workflowJSONRPCAdminContext(),
		"list_finance_facts",
		"finance-list-payable-denied",
		mustJSONRPCStruct(t, map[string]any{"fact_type": biz.FinanceFactPayable}),
	)
	if err != nil {
		t.Fatalf("unexpected transport error: %v", err)
	}
	if denied == nil || denied.Code != errcode.PermissionDenied.Code {
		t.Fatalf("receivable-only admin listed payable facts: %#v", denied)
	}
}

func financeFactModuleGateParams(t *testing.T) *structpb.Struct {
	t.Helper()
	return mustJSONRPCStruct(t, map[string]any{
		"fact_no":         "FIN-MODULE-GATE",
		"shipment_id":     float64(9001),
		"idempotency_key": "FIN-MODULE-GATE",
	})
}

type financeModuleGateOperationalFactRepo struct {
	stubBusinessDashboardOperationalFactRepo
	createFinanceFactCalls   int
	postFinanceFactCalls     int
	settleFinanceFactCalls   int
	cancelFinanceFactCalls   int
	getFinanceFactCalls      int
	cancelFinanceFactActorID int
	cancelFinanceFactReason  string
	financeFactType          string
	listFinanceAccess        biz.FinanceFactAccessScope
	createdFinanceFact       *biz.FinanceFactCreate
}

func (r *financeModuleGateOperationalFactRepo) GetShipment(_ context.Context, shipmentID int) (*biz.Shipment, error) {
	customerID := 501
	amount := decimal.RequireFromString("128.50")
	currency := biz.FinanceCurrencyCNY
	return &biz.Shipment{
		ID:         shipmentID,
		CustomerID: &customerID,
		Status:     biz.ShipmentStatusShipped,
		Items: []*biz.ShipmentItem{{
			ID:               1,
			ShipmentID:       shipmentID,
			AmountSnapshot:   &amount,
			CurrencySnapshot: &currency,
		}},
	}, nil
}

func (r *financeModuleGateOperationalFactRepo) CreateFinanceFactDraft(_ context.Context, in *biz.FinanceFactCreate) (*biz.FinanceFact, error) {
	r.createFinanceFactCalls++
	copy := *in
	r.createdFinanceFact = &copy
	now := time.Now()
	return &biz.FinanceFact{
		ID:               300,
		FactNo:           in.FactNo,
		FactType:         in.FactType,
		Status:           biz.OperationalFactStatusDraft,
		CounterpartyType: in.CounterpartyType,
		CounterpartyID:   in.CounterpartyID,
		Amount:           in.Amount,
		FeeAmount:        in.FeeAmount,
		Currency:         in.Currency,
		IdempotencyKey:   in.IdempotencyKey,
		OccurredAt:       in.OccurredAt,
		CreatedAt:        now,
		UpdatedAt:        now,
	}, nil
}

func (r *financeModuleGateOperationalFactRepo) CreateFinanceFactDraftFromShipment(ctx context.Context, factType string, in *biz.FinanceFactFromShipmentCreate) (*biz.FinanceFact, error) {
	customerID := 501
	shipmentSourceType := biz.ShipmentSourceType
	shipmentID := in.ShipmentID
	return r.CreateFinanceFactDraft(ctx, &biz.FinanceFactCreate{
		FactNo:              in.FactNo,
		FactType:            factType,
		CounterpartyType:    biz.FinanceCounterpartyCustomer,
		CounterpartyID:      &customerID,
		Amount:              decimal.RequireFromString("128.50"),
		FeeAmount:           decimal.Zero,
		Currency:            biz.FinanceCurrencyCNY,
		InvoiceCategory:     in.InvoiceCategory,
		SourceType:          &shipmentSourceType,
		SourceID:            &shipmentID,
		IdempotencyKey:      in.IdempotencyKey,
		OccurredAt:          in.OccurredAt,
		OccurredAtSpecified: in.OccurredAtSpecified,
		Note:                in.Note,
	})
}

func (r *financeModuleGateOperationalFactRepo) PostFinanceFact(_ context.Context, in *biz.OperationalFactStatusMutation) (*biz.FinanceFact, error) {
	r.postFinanceFactCalls++
	now := time.Now()
	actorID := in.ActorID
	return &biz.FinanceFact{
		ID:               in.ID,
		FactNo:           "FIN-MODULE-GATE",
		FactType:         biz.FinanceFactReceivable,
		Status:           biz.OperationalFactStatusPosted,
		Version:          in.ExpectedVersion + 1,
		CounterpartyType: biz.FinanceCounterpartyCustomer,
		Amount:           decimal.RequireFromString("128.50"),
		Currency:         biz.FinanceCurrencyCNY,
		OccurredAt:       now,
		PostedAt:         &now,
		PostedBy:         &actorID,
		CreatedAt:        now,
		UpdatedAt:        now,
	}, nil
}

func (r *financeModuleGateOperationalFactRepo) SettleFinanceFact(_ context.Context, in *biz.OperationalFactStatusMutation) (*biz.FinanceFact, error) {
	r.settleFinanceFactCalls++
	now := time.Now()
	actorID := in.ActorID
	return &biz.FinanceFact{
		ID:               in.ID,
		FactNo:           "FIN-MODULE-GATE",
		FactType:         biz.FinanceFactReceivable,
		Status:           biz.OperationalFactStatusSettled,
		Version:          in.ExpectedVersion + 1,
		CounterpartyType: biz.FinanceCounterpartyCustomer,
		Amount:           decimal.RequireFromString("128.50"),
		Currency:         biz.FinanceCurrencyCNY,
		OccurredAt:       now,
		SettledAt:        &now,
		SettledBy:        &actorID,
		CreatedAt:        now,
		UpdatedAt:        now,
	}, nil
}

func (r *financeModuleGateOperationalFactRepo) CancelPostedFinanceFact(_ context.Context, in *biz.OperationalFactStatusMutation) (*biz.FinanceFact, error) {
	r.cancelFinanceFactCalls++
	r.cancelFinanceFactActorID = in.ActorID
	r.cancelFinanceFactReason = in.Reason
	now := time.Now()
	actorID := in.ActorID
	reason := in.Reason
	return &biz.FinanceFact{
		ID:               in.ID,
		FactNo:           "FIN-MODULE-GATE",
		FactType:         biz.FinanceFactReceivable,
		Status:           biz.OperationalFactStatusCancelled,
		Version:          in.ExpectedVersion + 1,
		CounterpartyType: biz.FinanceCounterpartyCustomer,
		Amount:           decimal.RequireFromString("128.50"),
		Currency:         biz.FinanceCurrencyCNY,
		OccurredAt:       now,
		CancelledAt:      &now,
		CancelledBy:      &actorID,
		CancelReason:     &reason,
		CreatedAt:        now,
		UpdatedAt:        now,
	}, nil
}

func (r *financeModuleGateOperationalFactRepo) GetFinanceFact(_ context.Context, id int) (*biz.FinanceFact, error) {
	r.getFinanceFactCalls++
	factType := r.financeFactType
	if factType == "" {
		factType = biz.FinanceFactReceivable
	}
	now := time.Now()
	return &biz.FinanceFact{
		ID:               id,
		FactNo:           "FIN-MODULE-GATE",
		FactType:         factType,
		Status:           biz.OperationalFactStatusPosted,
		CounterpartyType: biz.FinanceCounterpartyCustomer,
		Amount:           decimal.RequireFromString("128.50"),
		Currency:         biz.FinanceCurrencyCNY,
		OccurredAt:       now,
		CreatedAt:        now,
		UpdatedAt:        now,
	}, nil
}

func (r *financeModuleGateOperationalFactRepo) ListFinanceFactsForAccess(
	_ context.Context,
	_ biz.OperationalFactFilter,
	scope biz.FinanceFactAccessScope,
) ([]*biz.FinanceFact, int, error) {
	r.listFinanceAccess = scope
	return []*biz.FinanceFact{}, 0, nil
}

func TestFinanceInvoiceFromShipmentParamsRejectForgedFactsAndRequireInvoiceCategory(t *testing.T) {
	input, ok := financeInvoiceFromShipmentCreateFromParams(mustJSONRPCStruct(t, map[string]any{
		"fact_no":          "INV-JSONRPC-001",
		"shipment_id":      float64(91),
		"invoice_category": "VAT_SPECIAL_13",
		"idempotency_key":  "INV-JSONRPC-001",
	}).AsMap())
	if !ok {
		t.Fatal("expected source-driven invoice params to parse")
	}
	if input.ShipmentID != 91 || input.InvoiceCategory == nil || *input.InvoiceCategory != biz.FinanceInvoiceCategoryVATSpecial13 {
		t.Fatalf("unexpected invoice category %#v", input.InvoiceCategory)
	}
	if _, ok := financeInvoiceFromShipmentCreateFromParams(map[string]any{
		"fact_no": "INV-MISSING-CATEGORY", "shipment_id": float64(91), "idempotency_key": "INV-MISSING-CATEGORY",
	}); ok {
		t.Fatal("source-driven invoice parser accepted missing invoice category")
	}
	if _, ok := financeInvoiceFromShipmentCreateFromParams(map[string]any{
		"fact_no": "INV-FORGED", "shipment_id": float64(91), "idempotency_key": "INV-FORGED",
		"invoice_category": "VAT_SPECIAL_13", "amount": "999999",
	}); ok {
		t.Fatal("source-driven invoice parser accepted caller-supplied amount")
	}
	if _, ok := financeInvoiceFromShipmentCreateFromParams(map[string]any{
		"fact_no": "INV-FORGED-TERM", "shipment_id": float64(91), "idempotency_key": "INV-FORGED-TERM",
		"invoice_category": "VAT_SPECIAL_13", "payment_term_days": float64(30),
	}); ok {
		t.Fatal("source-driven invoice parser accepted caller-supplied payment term")
	}
}
