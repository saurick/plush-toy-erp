package biz

import (
	"fmt"
	"io"
	"slices"
	"strings"
	"testing"

	"github.com/go-kratos/kratos/v2/log"
	tracesdk "go.opentelemetry.io/otel/sdk/trace"
)

func TestDocumentAuditRestrictedReferenceDoesNotRevealExistence(t *testing.T) {
	repo := newStubAdminManageRepo()
	repo.adminsByID[1] = &AdminUser{ID: 1, Username: "auditor", Permissions: []string{PermissionSystemAuditRead}}
	uc := NewAdminManageUsecase(repo, log.NewStdLogger(io.Discard), tracesdk.NewTracerProvider())
	ctx := NewContextWithClaims(t.Context(), &AuthClaims{UserID: 1, Username: "auditor", Role: RoleAdmin})
	for _, tc := range []struct{ kind, action, want string }{
		{"quality_inspection", "concession", "库存批次变化"},
		{"finance_payment", "reverse", "关联核销"},
		{"engineering_material_request", "finance_approve", "关联采购订单"},
		{"shipment", "ship", "关联库存流水"},
		{"shipment", "finance_release", ""},
	} {
		event := RuntimeAuditEvent{ID: 1, Source: BusinessAuditSource, EventType: tc.kind, EventKey: tc.action, Payload: map[string]any{}}
		repo.auditEvents = []RuntimeAuditEvent{event}
		result, err := uc.ListRuntimeAuditEvents(ctx, RuntimeAuditEventListFilter{Source: BusinessAuditSource, Access: DocumentAuditAccess{Types: []string{tc.kind}}})
		if err != nil || len(result.Events) != 1 {
			t.Fatalf("restricted event: %+v %v", result, err)
		}
		refs := result.Events[0].Payload["references"]
		if tc.want == "" && refs != nil || tc.want != "" && (!strings.Contains(fmt.Sprint(refs), tc.want) || !strings.Contains(fmt.Sprint(refs), "无权查看")) {
			t.Fatalf("unexpected references for %s/%s: %v", tc.kind, tc.action, refs)
		}
	}
}

func TestDocumentAuditEffectiveScope(t *testing.T) {
	uc, repo, in, _ := activeApprovalSettingsFixture(t)
	admin := &AdminUser{ID: 7, Username: "operator", Permissions: []string{PermissionSystemAuditRead}}
	scope := WarehouseDataScope{Mode: DataScopeModeAll}
	access, err := uc.DocumentAuditScope(t.Context(), in.CustomerKey, admin, admin.Permissions, scope)
	if err != nil || len(access.Types) > 0 {
		t.Fatalf("audit-only %v %v", access, err)
	}
	admin.Roles = []AdminRole{{Key: SalesRoleKey}}
	admin.Permissions = append(admin.Permissions, PermissionSalesOrderRead, PermissionPurchaseOrderRead)
	access, err = uc.DocumentAuditScope(t.Context(), in.CustomerKey, admin, admin.Permissions, scope)
	if err != nil || !slices.Contains(access.Types, "sales_order") || access.Prices || access.SalesLines {
		t.Fatalf("limited scope %v %v", access, err)
	}
	admin.IsSuperAdmin = true
	perms := AllPermissionKeys()
	access, err = uc.DocumentAuditScope(t.Context(), in.CustomerKey, admin, perms, scope)
	if err != nil || !access.Prices || !access.Inventory || !access.SalesLines || slices.Contains(access.Types, "production_exception_decision") {
		t.Fatalf("module scope %v %v", access, err)
	}
	key := customerRevisionKey(in.CustomerKey, in.Revision)
	for i, m := range repo.modules[key] {
		if m.ModuleKey == "sales_orders" {
			repo.modules[key][i].State = "disabled"
		}
	}
	access, err = uc.DocumentAuditScope(t.Context(), in.CustomerKey, admin, perms, WarehouseDataScope{Mode: DataScopeModeNone})
	if err != nil || slices.Contains(access.Types, "sales_order") || slices.Contains(access.Types, "purchase_receipt") {
		t.Fatalf("disabled modules/warehouses: %v %v", access, err)
	}
	for _, doc := range auditDocuments {
		for _, action := range doc.actions {
			meta := documentAuditAction(doc.key, action)
			if meta.label == "" || meta.risk == "" {
				t.Errorf("missing %s/%s", doc.key, action)
			}
		}
	}
}
