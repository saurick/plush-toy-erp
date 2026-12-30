package biz

import (
	"strings"
	"testing"
)

func builtinRolePermissionSet(t *testing.T, roleKey string) map[string]struct{} {
	t.Helper()
	for _, role := range BuiltinRoles() {
		if role.Key != roleKey {
			continue
		}
		return PermissionKeySet(role.Permissions)
	}
	t.Fatalf("builtin role %s not found", roleKey)
	return nil
}

func assertPermissionSetContains(t *testing.T, permissionSet map[string]struct{}, keys ...string) {
	t.Helper()
	for _, key := range keys {
		if !PermissionSetHasAll(permissionSet, key) {
			t.Fatalf("expected permission %s", key)
		}
	}
}

func assertPermissionSetOmits(t *testing.T, permissionSet map[string]struct{}, keys ...string) {
	t.Helper()
	for _, key := range keys {
		if PermissionSetHasAny(permissionSet, key) {
			t.Fatalf("unexpected permission %s", key)
		}
	}
}

func TestAdminHasPermissionSuperAdminHasAllPermissions(t *testing.T) {
	admin := &AdminUser{ID: 1, Username: "root", IsSuperAdmin: true}

	if !AdminHasPermission(admin, PermissionDebugBusinessClear) {
		t.Fatalf("expected super admin to have debug clear permission")
	}
}

func TestPaymentMethodDeletionRequiresAnExplicitSeparatePermission(t *testing.T) {
	for _, role := range BuiltinRoles() {
		assertPermissionSetOmits(t, PermissionKeySet(role.Permissions), PermissionPaymentMethodDelete)
	}
	admin := &AdminUser{ID: 1, Username: "root", IsSuperAdmin: true}
	if !AdminHasPermission(admin, PermissionPaymentMethodDelete) {
		t.Fatal("super administrator must have the separate delete permission")
	}
	manager := &AdminUser{ID: 2, Permissions: []string{PermissionPaymentMethodManage}}
	if AdminHasPermission(manager, PermissionPaymentMethodDelete) {
		t.Fatal("maintenance permission must not imply deletion")
	}
	manager.Permissions = append(manager.Permissions, PermissionPaymentMethodDelete)
	if !AdminHasPermission(manager, PermissionPaymentMethodDelete) {
		t.Fatal("explicit RBAC grant must remain supported")
	}
}

func TestAdminHasPermissionDisabledAdminHasNoPermissions(t *testing.T) {
	admin := &AdminUser{ID: 1, Username: "root", IsSuperAdmin: true, Disabled: true}

	if AdminHasPermission(admin, PermissionDebugBusinessClear) {
		t.Fatalf("disabled admin must not have debug clear permission")
	}
}

func TestNormalizeAdminRoleKeysKeepsConfiguredRoleKeys(t *testing.T) {
	got := NormalizeAdminRoleKeys([]string{
		" " + SalesRoleKey + " ",
		"sample_room_manager",
		SalesRoleKey,
		"customer.finance.assistant",
		"",
	})
	want := []string{SalesRoleKey, "sample_room_manager", "customer.finance.assistant"}
	if len(got) != len(want) {
		t.Fatalf("expected %d role keys, got %#v", len(want), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("unexpected role key at %d: got %q want %q", i, got[i], want[i])
		}
	}
}

func TestBuiltinRoleWorkflowPermissionMatrix(t *testing.T) {
	tests := []struct {
		roleKey string
		has     []string
		omits   []string
	}{
		{
			roleKey: BossRoleKey,
			has: []string{
				PermissionWorkflowTaskRead,
				PermissionWorkflowTaskUpdate,
				PermissionWorkflowTaskApprove,
				PermissionWorkflowTaskReject,
				PermissionShipmentRead,
				PermissionMobileBossAccess,
			},
			omits: []string{PermissionWorkflowTaskComplete, PermissionDebugBusinessClear},
		},
		{
			roleKey: QualityRoleKey,
			has: []string{
				PermissionWorkflowTaskRead,
				PermissionWorkflowTaskUpdate,
				PermissionWorkflowTaskComplete,
				PermissionWorkflowTaskApprove,
				PermissionWorkflowTaskReject,
				PermissionMobileQualityAccess,
			},
			omits: []string{PermissionDebugBusinessClear},
		},
		{
			roleKey: WarehouseRoleKey,
			has: []string{
				PermissionWorkflowTaskRead,
				PermissionWorkflowTaskUpdate,
				PermissionWorkflowTaskComplete,
				PermissionWorkflowTaskApprove,
				PermissionWorkflowTaskReject,
				PermissionShipmentRead,
				PermissionMobileWarehouseAccess,
			},
			omits: []string{PermissionDebugBusinessClear, PermissionShipmentCreate, PermissionShipmentUpdate, PermissionShipmentShip, PermissionShipmentCancel},
		},
		{
			roleKey: ProductionRoleKey,
			has: []string{
				PermissionERPPrintTemplateRead,
				PermissionOutsourcingOrderRead,
				PermissionWorkflowTaskRead,
				PermissionWorkflowTaskUpdate,
				PermissionWorkflowTaskComplete,
				PermissionWorkflowTaskApprove,
				PermissionWorkflowTaskReject,
				PermissionMobileProductionAccess,
			},
			omits: []string{PermissionDebugBusinessClear, PermissionOutsourcingOrderCreate, PermissionOutsourcingOrderUpdate, PermissionOutsourcingOrderConfirm, PermissionOutsourcingReturnReceiptCreate, PermissionOutsourcingFactPost},
		},
		{
			roleKey: EngineeringRoleKey,
			has: []string{
				PermissionERPPrintTemplateRead,
				PermissionCustomerRead,
				PermissionContactRead,
				PermissionSalesOrderRead,
				PermissionSalesOrderItemRead,
				PermissionMaterialRead,
				PermissionMaterialCreate,
				PermissionMaterialUpdate,
				PermissionMaterialDisable,
				PermissionProcessRead,
				PermissionProductRead,
				PermissionBOMRead,
				PermissionBOMUpdate,
				PermissionWorkflowTaskRead,
				PermissionWorkflowTaskUpdate,
				PermissionWorkflowTaskComplete,
				PermissionWorkflowTaskApprove,
				PermissionWorkflowTaskReject,
				PermissionMobileEngineeringAccess,
			},
			omits: []string{PermissionWorkflowTaskCreate, PermissionDebugBusinessClear, PermissionProcessCreate, PermissionProcessUpdate, PermissionProcessDisable},
		},
		{
			roleKey: PurchaseRoleKey,
			has: []string{
				PermissionWorkflowTaskRead,
				PermissionWorkflowTaskCreate,
				PermissionWorkflowTaskUpdate,
				PermissionWorkflowTaskComplete,
				PermissionWorkflowTaskApprove,
				PermissionWorkflowTaskReject,
				PermissionMaterialRead,
				PermissionMaterialCreate,
				PermissionMaterialUpdate,
				PermissionMobilePurchaseAccess,
			},
			omits: []string{PermissionDebugBusinessClear},
		},
		{
			roleKey: FinanceRoleKey,
			has: []string{
				PermissionWorkflowTaskRead,
				PermissionWorkflowTaskUpdate,
				PermissionWorkflowTaskComplete,
				PermissionWorkflowTaskApprove,
				PermissionWorkflowTaskReject,
				PermissionPurchaseOrderRead,
				PermissionPurchaseReceiptRead,
				PermissionPurchaseReceiptAdjustmentRead,
				PermissionPurchaseReturnRead,
				PermissionShipmentRead,
				PermissionMobileFinanceAccess,
			},
			omits: []string{PermissionPurchaseOrderCreate, PermissionPurchaseOrderUpdate, PermissionPurchaseReceiptCreate, PermissionPurchaseReceiptAdjustmentCreate, PermissionPurchaseReceiptAdjustmentPost, PermissionPurchaseReceiptAdjustmentCancel, PermissionPurchaseReturnCreate, PermissionPurchaseReturnPost, PermissionPurchaseReturnCancel, PermissionWarehouseInboundRead, PermissionWarehouseInboundConfirm, PermissionDebugBusinessClear},
		},
		{
			roleKey: PMCRoleKey,
			has: []string{
				PermissionCustomerRead,
				PermissionContactRead,
				PermissionSalesOrderRead,
				PermissionSalesOrderItemRead,
				PermissionWorkflowTaskRead,
				PermissionWorkflowTaskCreate,
				PermissionWorkflowTaskUpdate,
				PermissionWorkflowTaskComplete,
				PermissionWorkflowTaskApprove,
				PermissionWorkflowTaskReject,
				PermissionShipmentRead,
				PermissionMobilePMCAccess,
			},
			omits: []string{PermissionDebugBusinessClear},
		},
		{
			roleKey: SalesRoleKey,
			has: []string{
				PermissionWorkflowTaskRead,
				PermissionWorkflowTaskCreate,
				PermissionWorkflowTaskUpdate,
				PermissionWorkflowTaskComplete,
				PermissionWorkflowTaskApprove,
				PermissionWorkflowTaskReject,
				PermissionShipmentRead,
				PermissionShipmentCreate,
				PermissionShipmentUpdate,
				PermissionShipmentShip,
				PermissionShipmentCancel,
				PermissionMobileSalesAccess,
			},
			omits: []string{PermissionDebugBusinessClear},
		},
		{
			roleKey: AdminRoleKey,
			has: []string{
				PermissionSystemUserRead,
				PermissionSystemRoleRead,
				PermissionSystemRolePermissionManage,
				PermissionSystemAuditRead,
			},
			omits: []string{PermissionWorkflowTaskComplete, PermissionWorkflowTaskReject, PermissionWorkflowTaskApprove, PermissionDebugBusinessClear},
		},
		{
			roleKey: DebugOperatorRoleKey,
			has: []string{
				PermissionERPBusinessChainDebugRead,
				PermissionDebugBusinessChainRead,
				PermissionDebugBusinessChainRun,
				PermissionDebugSeed,
				PermissionDebugCleanup,
				PermissionDebugBusinessClear,
			},
			omits: []string{PermissionWorkflowTaskRead, PermissionMobileFinanceAccess},
		},
	}

	for _, tt := range tests {
		t.Run(tt.roleKey, func(t *testing.T) {
			permissionSet := builtinRolePermissionSet(t, tt.roleKey)
			assertPermissionSetContains(t, permissionSet, tt.has...)
			assertPermissionSetOmits(t, permissionSet, tt.omits...)
		})
	}
}

func TestBuiltinRoleOperationalFactPermissionProjection(t *testing.T) {
	production := builtinRolePermissionSet(t, ProductionRoleKey)
	assertPermissionSetContains(
		t,
		production,
		PermissionProductionFactRead,
		PermissionProductionWIPRead,
		PermissionProductionWIPAssign,
		PermissionProductionWIPExecute,
		PermissionProductionOverIssueSubmit,
		PermissionProductionFactPost,
		PermissionProductionFactCancel,
	)

	assertPermissionSetContains(t, builtinRolePermissionSet(t, WarehouseRoleKey), PermissionProductionCompletionCreate, PermissionWarehousePackagingExecute, PermissionPurchaseReceiptCreate)
	assertPermissionSetOmits(t, production, PermissionProductionCompletionCreate, PermissionWarehousePackagingExecute)
	assertPermissionSetOmits(t, builtinRolePermissionSet(t, QualityRoleKey), PermissionPurchaseReceiptCreate)

	pmc := builtinRolePermissionSet(t, PMCRoleKey)
	assertPermissionSetContains(t, pmc, PermissionProductionFactRead, PermissionProductionWIPRead)
	assertPermissionSetOmits(t, pmc, PermissionProductionWIPAssign, PermissionProductionWIPExecute, PermissionPackagingMaterialConfirm, PermissionProductionCompletionCreate, PermissionProductionMaterialIssueCreate, PermissionProductionFactPost, PermissionProductionFactCancel)

	sales := builtinRolePermissionSet(t, SalesRoleKey)
	assertPermissionSetContains(t, sales, PermissionStockReservationCreate, PermissionStockReservationRelease, PermissionProductionWIPRead, PermissionPackagingMaterialConfirm)
	assertPermissionSetOmits(t, sales, PermissionProductionWIPAssign, PermissionProductionWIPExecute)

	warehouse := builtinRolePermissionSet(t, WarehouseRoleKey)
	assertPermissionSetContains(t, warehouse, PermissionStockReservationCreate, PermissionStockReservationRelease, PermissionProductionFactRead, PermissionProductionWIPRead, PermissionWarehouseInboundConfirm)
	assertPermissionSetContains(t, warehouse, PermissionProductionMaterialIssueCreate, PermissionPMCPlanRead)
	assertPermissionSetOmits(t, warehouse, PermissionProductionFactPost, PermissionProductionFactCancel)
	assertPermissionSetOmits(t, production, PermissionProductionMaterialIssueCreate, PermissionProductionExceptionSubmit)
	assertPermissionSetOmits(t, builtinRolePermissionSet(t, QualityRoleKey), PermissionProductionExceptionSubmit, PermissionProductionOverIssueSubmit)

	quality := builtinRolePermissionSet(t, QualityRoleKey)
	assertPermissionSetContains(t, quality, PermissionCustomerRead, PermissionSalesOrderRead, PermissionSalesOrderItemRead, PermissionOutsourcingOrderRead, PermissionOutsourcingFactRead, PermissionShipmentRead, PermissionProductionWIPRead, PermissionQualityInspectionRead, PermissionQualityInspectionCreate)
	assertPermissionSetOmits(t, quality, PermissionOutsourcingOrderCreate, PermissionOutsourcingOrderUpdate, PermissionShipmentCreate, PermissionShipmentUpdate, PermissionShipmentShip, PermissionShipmentCancel, PermissionFinancePayableConfirm)

	finance := builtinRolePermissionSet(t, FinanceRoleKey)
	assertPermissionSetContains(t, finance, PermissionOutsourcingOrderRead, PermissionOutsourcingFactRead, PermissionPurchaseReceiptRead, PermissionPurchaseReceiptAdjustmentRead, PermissionPurchaseReturnRead, PermissionQualityInspectionRead, PermissionFinancePayableConfirm)
	assertPermissionSetOmits(t, finance, PermissionOutsourcingOrderCreate, PermissionOutsourcingOrderUpdate, PermissionPurchaseReceiptCreate, PermissionPurchaseReceiptAdjustmentCreate, PermissionPurchaseReceiptAdjustmentPost, PermissionPurchaseReceiptAdjustmentCancel, PermissionPurchaseReturnCreate, PermissionPurchaseReturnPost, PermissionPurchaseReturnCancel, PermissionWarehouseInboundRead, PermissionWarehouseInboundConfirm, PermissionQualityInspectionCreate)

	assertPermissionSetContains(t, production, PermissionProductSKURead, PermissionWarehouseInventoryRead, PermissionOutsourcingFactRead)
}

func TestBuiltinPurchaseChainSourcePermissionsKeepJobBoundaries(t *testing.T) {
	for _, row := range []struct{ role, domain, method, action string }{
		{WarehouseRoleKey, "purchase", "create_purchase_receipt_from_purchase_order", PermissionPurchaseReceiptCreate},
		{QualityRoleKey, "quality", "create_quality_inspection_draft", PermissionQualityInspectionCreate},
		{FinanceRoleKey, "operational_fact", "create_payable_from_purchase_receipt", PermissionFinancePayableConfirm},
	} {
		permissions := builtinRolePermissionSet(t, row.role)
		source, ok := SourceActionReadPermissions(row.domain, row.method)
		if !ok || len(source) == 0 {
			t.Fatalf("missing source contract for %s", row.role)
		}
		assertPermissionSetContains(t, permissions, append(source, row.action)...)
		assertPermissionSetOmits(t, permissions, PermissionPurchaseOrderCreate, PermissionPurchaseOrderUpdate, PermissionPurchaseOrderSubmit, PermissionPurchaseOrderClose, PermissionPurchaseOrderCancel)
	}
	for _, role := range []string{WarehouseRoleKey, QualityRoleKey} {
		assertPermissionSetOmits(t, builtinRolePermissionSet(t, role), PermissionFieldProcurementCommercialRead, PermissionFinancePayableConfirm)
	}
	assertPermissionSetContains(t, builtinRolePermissionSet(t, WarehouseRoleKey), PermissionPurchaseReceiptRead, PermissionWarehouseInboundRead, PermissionWarehouseInventoryRead, PermissionMaterialRead, PermissionWarehouseInboundConfirm)
	assertPermissionSetOmits(t, builtinRolePermissionSet(t, QualityRoleKey), PermissionPurchaseReceiptCreate, PermissionWarehouseInboundConfirm)
	assertPermissionSetContains(t, builtinRolePermissionSet(t, FinanceRoleKey), PermissionFieldProcurementCommercialRead)
}

func TestFinanceCanReadAndPrintPurchaseOrdersWithoutPurchasingMutations(t *testing.T) {
	permissions := builtinRolePermissionSet(t, FinanceRoleKey)
	assertPermissionSetContains(t, permissions, PermissionEngineeringMaterialFinanceApprove, PermissionPurchaseOrderRead, PermissionERPPrintTemplateRead, PermissionFieldProcurementCommercialRead)
	assertPermissionSetOmits(t, permissions, PermissionPurchaseOrderCreate, PermissionPurchaseOrderUpdate, PermissionPurchaseOrderSubmit, PermissionPurchaseOrderClose, PermissionPurchaseOrderCancel)
	admin := &AdminUser{Permissions: make([]string, 0, len(permissions))}
	for permission := range permissions {
		admin.Permissions = append(admin.Permissions, permission)
	}
	menus := AdminVisibleMenus(admin)
	if !adminMenusContainKey(menus, "accessories-purchase") || !adminMenusContainKey(menus, "print-center") {
		t.Fatal("finance must be able to open purchase orders and the print center")
	}
}

func TestMobileRoleAccessPermissionIncludesEngineering(t *testing.T) {
	if got := MobileRoleAccessPermission(EngineeringRoleKey); got != PermissionMobileEngineeringAccess {
		t.Fatalf("expected engineering mobile access permission, got %q", got)
	}
}

func TestAdminVisibleMenusFiltersByPermissionCode(t *testing.T) {
	admin := &AdminUser{
		ID:          2,
		Username:    "manager",
		Permissions: []string{PermissionERPWorkbenchRead, PermissionFinancePaymentRead},
	}

	menus := AdminVisibleMenus(admin)
	if len(menus) == 0 {
		t.Fatalf("expected visible menus")
	}
	for _, menu := range menus {
		permissionSet := PermissionKeySet(admin.Permissions)
		hasAny := len(menu.RequiredAny) == 0 || PermissionSetHasAny(permissionSet, menu.RequiredAny...)
		hasAll := PermissionSetHasAll(permissionSet, menu.RequiredAll...)
		if !hasAny || !hasAll {
			t.Fatalf("menu %s is not guarded by admin permission set", menu.Path)
		}
	}
}

func TestWarehouseMenuReadBoundaries(t *testing.T) {
	for _, tc := range []struct {
		permission string
		menu       string
	}{
		{PermissionWarehouseInboundRead, "inbound"},
		{PermissionPurchaseReceiptRead, "inbound"},
		{PermissionShipmentRead, "shipments"},
		{PermissionWarehouseAdjustmentApprove, "inventory"},
	} {
		menus := AdminVisibleMenus(&AdminUser{Permissions: []string{tc.permission}})
		if len(menus) != 1 || menus[0].Key != tc.menu {
			t.Errorf("%s should only open %s, got %v", tc.permission, tc.menu, menus)
		}
	}
}

func TestBuiltinAdminMenusAlignCurrentRuntimeNavigation(t *testing.T) {
	menusByKey := map[string]AdminMenu{}
	for _, menu := range BuiltinAdminMenus() {
		menusByKey[menu.Key] = menu
	}

	tests := []struct {
		key         string
		label       string
		path        string
		permissions []string
	}{
		{
			key:         "global-dashboard",
			label:       "业务汇总",
			path:        "/erp/dashboard",
			permissions: []string{PermissionERPWorkbenchRead, PermissionERPBusinessDashboardRead},
		},
		{
			key:         "task-board",
			label:       "任务管理",
			path:        "/erp/task-board",
			permissions: []string{PermissionWorkflowTaskRead},
		},
		{
			key:         "business-dashboard",
			label:       "交付进度",
			path:        "/erp/business-dashboard",
			permissions: []string{PermissionSalesOrderRead, PermissionERPBusinessDashboardRead},
		},
		{
			key:         "receivables",
			label:       "应收与对账",
			path:        "/erp/finance/receivables",
			permissions: []string{PermissionFinanceReceivableRead},
		},
		{
			key:         "payables",
			label:       "应付与对账",
			path:        "/erp/finance/payables",
			permissions: []string{PermissionFinancePayableRead},
		},
		{
			key:         "finance-payments",
			label:       "收付款",
			path:        "/erp/finance/payments",
			permissions: []string{PermissionFinancePaymentRead},
		},
		{
			key:         "invoices",
			label:       "发票管理",
			path:        "/erp/finance/invoices",
			permissions: []string{PermissionFinanceInvoiceRead},
		},
		{
			key:         "products",
			label:       "产品档案",
			path:        "/erp/master/products",
			permissions: []string{PermissionProductRead, PermissionProductSKURead},
		},
		{
			key:         "material-bom",
			label:       "物料清单（BOM）",
			path:        "/erp/purchase/material-bom",
			permissions: []string{PermissionBOMRead},
		},
	}

	for _, tt := range tests {
		t.Run(tt.key, func(t *testing.T) {
			menu, ok := menusByKey[tt.key]
			if !ok {
				t.Fatalf("expected builtin menu %s", tt.key)
			}
			if menu.Label != tt.label {
				t.Fatalf("expected %s label %q, got %q", tt.key, tt.label, menu.Label)
			}
			if menu.Path != tt.path {
				t.Fatalf("expected %s path %q, got %q", tt.key, tt.path, menu.Path)
			}
			menuPermissions := append(append([]string(nil), menu.RequiredAny...), menu.RequiredAll...)
			if !PermissionSetHasAll(PermissionKeySet(menuPermissions), tt.permissions...) {
				t.Fatalf("expected %s permissions to contain %#v, got %#v", tt.key, tt.permissions, menuPermissions)
			}
		})
	}
	financeMenuKeys := []string{}
	for _, menu := range BuiltinAdminMenus() {
		if strings.HasPrefix(menu.Path, "/erp/finance/") {
			financeMenuKeys = append(financeMenuKeys, menu.Key)
		}
	}
	expectedFinanceMenuKeys := []string{
		"receivables",
		"payables",
		"finance-payments",
		"invoices",
	}
	if strings.Join(financeMenuKeys, "\x00") != strings.Join(expectedFinanceMenuKeys, "\x00") {
		t.Fatalf("finance menu order = %#v, want %#v", financeMenuKeys, expectedFinanceMenuKeys)
	}
	if _, ok := menusByKey["exception-flow"]; ok {
		t.Fatal("retired exception-flow menu must not remain registered")
	}
}

func TestAdminMenuRequirementsDistinguishAnyAndAll(t *testing.T) {
	t.Run("all requirements must all be present", func(t *testing.T) {
		menu := AdminMenu{
			RequiredAny: []string{PermissionProductRead},
			RequiredAll: []string{PermissionProductSKURead, PermissionMaterialRead},
		}
		if AdminMenuRequirementsSatisfied(PermissionKeySet([]string{PermissionProductRead, PermissionProductSKURead}), menu) {
			t.Fatal("menu must stay hidden when one RequiredAll permission is missing")
		}
		if !AdminMenuRequirementsSatisfied(PermissionKeySet([]string{PermissionProductRead, PermissionProductSKURead, PermissionMaterialRead}), menu) {
			t.Fatal("menu must be visible when RequiredAny and every RequiredAll permission are present")
		}
	})

	t.Run("finance pages require their exact family read permission", func(t *testing.T) {
		menus := AdminVisibleMenus(&AdminUser{Permissions: []string{PermissionFinancePayableRead}})
		if adminMenusContainKey(menus, "invoices") || adminMenusContainKey(menus, "reconciliation") {
			t.Fatal("payable read must not expose invoice or reconciliation pages")
		}

		invoiceMenus := AdminVisibleMenus(&AdminUser{Permissions: []string{PermissionFinanceInvoiceRead}})
		if !adminMenusContainKey(invoiceMenus, "invoices") || adminMenusContainKey(invoiceMenus, "reconciliation") {
			t.Fatal("invoice read must expose only the invoice page among exact finance families")
		}

		reconciliationMenus := AdminVisibleMenus(&AdminUser{Permissions: []string{PermissionFinanceReconciliationRead}})
		if !adminMenusContainKey(reconciliationMenus, "receivables") || !adminMenusContainKey(reconciliationMenus, "payables") || adminMenusContainKey(reconciliationMenus, "invoices") {
			t.Fatal("reconciliation read must expose both account workspaces among exact finance families")
		}
	})

	t.Run("production orders accept plan read or WIP read", func(t *testing.T) {
		for _, permission := range []string{PermissionPMCPlanRead, PermissionProductionWIPRead} {
			menus := AdminVisibleMenus(&AdminUser{Permissions: []string{permission}})
			if !adminMenusContainKey(menus, "production-orders") {
				t.Fatalf("permission %q must expose production orders", permission)
			}
		}
		if adminMenusContainKey(AdminVisibleMenus(&AdminUser{Permissions: []string{PermissionProductionFactRead}}), "production-orders") {
			t.Fatal("production fact read alone must not expose production orders")
		}
	})

	t.Run("monthly cost requires finance reports and production source read", func(t *testing.T) {
		reportOnly := AdminVisibleMenus(&AdminUser{Permissions: []string{PermissionFinanceReportRead}})
		if len(reportOnly) != 0 || adminMenusContainKey(reportOnly, "production-monthly-cost") || adminMenusContainKey(reportOnly, "finance-payments") {
			t.Fatal("report permission alone must not expose costs or payment records")
		}
		for _, sourcePermission := range []string{PermissionPMCPlanRead, PermissionProductionWIPRead} {
			if adminMenusContainKey(AdminVisibleMenus(&AdminUser{Permissions: []string{sourcePermission}}), "production-monthly-cost") {
				t.Fatalf("%s alone must not expose financial costs", sourcePermission)
			}
			menus := AdminVisibleMenus(&AdminUser{Permissions: []string{sourcePermission, PermissionFinanceReportRead}})
			if !adminMenusContainKey(menus, "production-monthly-cost") {
				t.Fatalf("%s with finance reports must expose monthly cost", sourcePermission)
			}
		}
	})

	t.Run("production progress accepts fact but not plan alone", func(t *testing.T) {
		planMenus := AdminVisibleMenus(&AdminUser{Permissions: []string{PermissionPMCPlanRead}})
		if adminMenusContainKey(planMenus, "production-progress") {
			t.Fatal("plan read alone must not expose a page whose initial list requires production fact read")
		}

		factMenus := AdminVisibleMenus(&AdminUser{Permissions: []string{PermissionProductionFactRead}})
		if !adminMenusContainKey(factMenus, "production-progress") {
			t.Fatal("production fact read must expose production progress")
		}
	})

	t.Run("workflow access alone only opens the task board", func(t *testing.T) {
		menus := AdminVisibleMenus(&AdminUser{Permissions: []string{PermissionWorkflowTaskRead}})
		if len(menus) != 1 || menus[0].Key != "task-board" {
			t.Fatal("workflow read cannot open production records")
		}
	})

	t.Run("production workspace accepts each source permission", func(t *testing.T) {
		for _, permission := range []string{
			PermissionProductionWIPRead,
			PermissionProductionOverIssueSubmit,
			PermissionPMCRiskRead,
			PermissionProductionFactRead,
			PermissionProductionExceptionSubmit,
			PermissionProductionExceptionApprove,
		} {
			menus := AdminVisibleMenus(&AdminUser{Permissions: []string{permission}})
			if !adminMenusContainKey(menus, "production-progress") {
				t.Fatalf("permission %q must expose the matching production exception surface", permission)
			}
		}
		if adminMenusContainKey(AdminVisibleMenus(&AdminUser{Permissions: []string{PermissionQualityInspectionRead}}), "production-progress") {
			t.Fatal("quality inspection read alone must not expose a page that has no matching inspection list")
		}
	})

	t.Run("shipment approval uses task management without a separate release menu", func(t *testing.T) {
		menus := AdminVisibleMenus(&AdminUser{IsSuperAdmin: true})
		if adminMenusContainKey(menus, "shipping-release") {
			t.Fatal("removed release page must not remain in menus")
		}
		if !adminMenusContainKey(menus, "task-board") {
			t.Fatal("approval task management must remain available")
		}
	})

}

func adminMenusContainKey(menus []AdminMenu, key string) bool {
	for _, menu := range menus {
		if menu.Key == key {
			return true
		}
	}
	return false
}

func TestAdminVisibleMenusUsesFormalEntries(t *testing.T) {
	admin := &AdminUser{
		ID:       2,
		Username: "operator",
		Permissions: []string{
			PermissionCustomerRead,
			PermissionSupplierRead,
			PermissionMaterialRead,
			PermissionProductSKURead,
			PermissionSalesOrderRead,
			PermissionBOMRead,
			PermissionPurchaseOrderRead,
			PermissionPurchaseReceiptRead,
			PermissionWarehouseInventoryRead,
			PermissionWarehouseInboundRead,
			PermissionWarehouseOutboundRead,
			PermissionShipmentRead,
			PermissionQualityInspectionRead,
			PermissionFinancePayableRead,
			PermissionFinanceReceivableRead,
			PermissionFinanceReportRead,
			PermissionPMCPlanRead,
			PermissionPMCRiskRead,
		},
	}

	paths := map[string]struct{}{}
	for _, menu := range AdminVisibleMenus(admin) {
		paths[menu.Path] = struct{}{}
	}
	if _, ok := paths["/erp/master/partners/customers"]; !ok {
		t.Fatalf("expected customers formal master data menu")
	}
	if _, ok := paths["/erp/master/partners/suppliers"]; !ok {
		t.Fatalf("expected suppliers formal master data menu")
	}
	if _, ok := paths["/erp/sales/project-orders/sales-orders"]; !ok {
		t.Fatalf("expected sales orders formal source document menu")
	}
	if _, ok := paths["/erp/master/products"]; !ok {
		t.Fatalf("expected product SKU master data menu")
	}
	if _, ok := paths["/erp/master/materials"]; !ok {
		t.Fatalf("expected materials formal master data menu")
	}
	if _, ok := paths["/erp/purchase/material-bom"]; !ok {
		t.Fatalf("expected BOM Version menu")
	}
	if _, ok := paths["/erp/warehouse/inbound"]; !ok {
		t.Fatalf("expected inbound formal shell menu")
	}
	if _, ok := paths["/erp/production/quality-inspections"]; !ok {
		t.Fatalf("expected quality inspection formal shell menu")
	}
	if _, ok := paths["/erp/finance/receivables"]; !ok {
		t.Fatalf("expected receivables formal shell menu")
	}
	if _, ok := paths["/erp/warehouse/shipments"]; !ok {
		t.Fatalf("expected shipments formal fact menu")
	}
	if _, ok := paths["/erp/master/partners"]; ok {
		t.Fatalf("retired overlapping partners entry must not be a visible formal menu")
	}
	if _, ok := paths["/erp/sales/project-orders"]; ok {
		t.Fatalf("retired overlapping project-orders entry must not be a visible formal menu")
	}
}

func TestAdminMenusOmitRetiredFrontendDocsAndQAPaths(t *testing.T) {
	menus := append(BuiltinAdminMenus(), AdminVisibleMenus(&AdminUser{
		ID:           1,
		Username:     "root",
		IsSuperAdmin: true,
	})...)

	for _, menu := range menus {
		if menu.Path == "/erp/help-center" {
			t.Fatalf("help center menu must not be registered")
		}
		if strings.HasPrefix(menu.Path, "/erp/docs/") {
			t.Fatalf("docs menu must not be registered: %s", menu.Path)
		}
		if strings.HasPrefix(menu.Path, "/erp/qa/") {
			t.Fatalf("QA menu must not be registered: %s", menu.Path)
		}
		if menu.Key == "operational-facts" || menu.Path == "/erp/operations/facts" {
			t.Fatalf("operational fact internal page must not be registered as a menu")
		}
		if menu.Path == "/erp/master/partners" || menu.Path == "/erp/sales/project-orders" {
			t.Fatalf("retired overlap path must not be registered: %s", menu.Path)
		}
	}
}

func TestAdminCanAccessMobileRoleUsesPermissionCode(t *testing.T) {
	admin := &AdminUser{
		ID:          2,
		Username:    "buyer",
		Permissions: []string{PermissionMobilePurchaseAccess},
	}

	if !AdminCanAccessMobileRole(admin, PurchaseRoleKey) {
		t.Fatalf("expected purchase mobile access")
	}
	if AdminCanAccessMobileRole(admin, WarehouseRoleKey) {
		t.Fatalf("warehouse mobile access must require its own permission")
	}
}

func TestAdminCanAccessMobileRoleSuperAdminReviewDoesNotRequireAssignedRoles(t *testing.T) {
	admin := &AdminUser{
		ID:           1,
		Username:     "root",
		IsSuperAdmin: true,
		Roles:        []AdminRole{{Key: AdminRoleKey}},
		Permissions:  AllPermissionKeys(),
	}

	for _, roleKey := range []string{MobileAllRolesKey, BossRoleKey, SalesRoleKey, WarehouseRoleKey} {
		if !AdminCanAccessMobileRole(admin, roleKey) {
			t.Fatalf("super admin should review scope %s", roleKey)
		}
	}
	if len(admin.Roles) != 1 || AdminHasRole(admin, BossRoleKey) || AdminCanAccessMobileRole(admin, "unknown") {
		t.Fatal("review must not assign a business role or authorize an unknown role")
	}
	admin.IsSuperAdmin = false
	if AdminCanAccessMobileRole(admin, MobileAllRolesKey) {
		t.Fatal("ordinary admin role cannot review all roles")
	}
	admin.IsSuperAdmin, admin.Disabled = true, true
	if AdminCanAccessMobileRole(admin, BossRoleKey) || AdminCanAccessMobileRole(admin, MobileAllRolesKey) || AdminCanAccessMobileRole(nil, "") {
		t.Fatal("inactive accounts cannot enter mobile")
	}
}

func TestPermissionDefinitionsSeparateDelegableAndControlPlaneCapabilities(t *testing.T) {
	business, ok := PermissionDefinitionByKey(PermissionWarehouseInventoryRead)
	if !ok || business.Class != PermissionClassBusiness || !business.Assignable || business.NonProductionOnly {
		t.Fatalf("unexpected business permission metadata: %#v ok=%t", business, ok)
	}
	for _, permissionKey := range []string{PermissionSystemUserRead, PermissionProcessRuntimeRecover} {
		controlPlane, found := PermissionDefinitionByKey(permissionKey)
		if !found || controlPlane.Class != PermissionClassControlPlane || controlPlane.Assignable || controlPlane.NonProductionOnly {
			t.Fatalf("unexpected control-plane permission metadata for %s: %#v ok=%t", permissionKey, controlPlane, found)
		}
	}
	debug, ok := PermissionDefinitionByKey(PermissionDebugBusinessClear)
	if !ok || debug.Class != PermissionClassDebug || debug.Assignable || !debug.NonProductionOnly {
		t.Fatalf("unexpected debug permission metadata: %#v ok=%t", debug, ok)
	}
}

func TestBuiltinPermissionModulesHaveBusinessFacingNames(t *testing.T) {
	seen := map[string]string{}
	for _, permission := range AllPermissionDefinitions() {
		moduleName, ok := PermissionModuleName(permission.Module)
		if !ok || strings.TrimSpace(moduleName) == "" {
			t.Errorf("permission %s module %q has no business-facing name", permission.Key, permission.Module)
			continue
		}
		if moduleName == permission.Module {
			t.Errorf("permission %s exposes technical module name %q", permission.Key, moduleName)
		}
		if previousModule, exists := seen[moduleName]; exists && previousModule != permission.Module {
			t.Errorf("modules %q and %q share business-facing name %q", previousModule, permission.Module, moduleName)
		}
		seen[moduleName] = permission.Module
	}
}

func TestNormalizeRoleTypeKeepsReservedRolesSystemManaged(t *testing.T) {
	for _, roleKey := range []string{AdminRoleKey, DebugOperatorRoleKey} {
		if got := NormalizeRoleType(RoleTypeCustom, roleKey, false); got != RoleTypeSystem {
			t.Fatalf("NormalizeRoleType(custom, %q) = %q, want system", roleKey, got)
		}
	}
	if got := NormalizeRoleType("", WarehouseRoleKey, true); got != RoleTypeBusinessDefault {
		t.Fatalf("builtin business role type = %q, want business_default", got)
	}
	if got := NormalizeRoleType("", "sample_room_manager", false); got != RoleTypeCustom {
		t.Fatalf("custom role type = %q, want custom", got)
	}
}

func TestRoleAssignmentEnvironmentAllowsDebugOnlyInExplicitNonProduction(t *testing.T) {
	for _, environment := range []string{"local", "localhost", "dev", "development"} {
		if !RoleAssignmentEnvironmentAllowsDebug(environment) {
			t.Fatalf("expected %q to allow debug role assignment", environment)
		}
	}
	for _, environment := range []string{"", "sql", "qa", "test", "shared", "staging", "prod", "production", "remote"} {
		if RoleAssignmentEnvironmentAllowsDebug(environment) {
			t.Fatalf("expected %q to reject debug role assignment", environment)
		}
	}
}

func TestWorkCenterContentUnion(t *testing.T) {
	for _, tc := range []struct {
		keys                          []string
		summary, progress, statistics bool
	}{
		{[]string{PermissionERPBusinessDashboardRead, PermissionFinanceReceivableRead, PermissionFieldFinanceSettlementRead}, true, false, true},
		{[]string{PermissionERPBusinessDashboardRead, PermissionSalesOrderRead, PermissionSalesOrderItemRead}, true, true, true},
		{[]string{PermissionERPWorkbenchRead, PermissionSalesOrderRead, PermissionSalesOrderItemRead}, true, false, false},
		{[]string{PermissionERPBusinessDashboardRead, PermissionProductionWIPRead}, false, true, false},
		{[]string{PermissionERPWorkbenchRead}, false, false, false},
	} {
		actions := PermissionKeySet(tc.keys)
		for _, menu := range BuiltinAdminMenus() {
			want, check := map[string]bool{"global-dashboard": tc.summary, "business-dashboard": tc.progress}[menu.Key]
			if check && adminMenuVisible(actions, menu, nil) != want {
				t.Errorf("%v: %s", tc.keys, menu.Key)
			}
		}
		if canViewBusinessStatistics(actions) != tc.statistics {
			t.Errorf("statistics: %v", tc.keys)
		}
	}
}
