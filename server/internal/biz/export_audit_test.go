package biz

import (
	"errors"
	"slices"
	"testing"
)

func TestListExportAuthorization(t *testing.T) {
	for _, action := range []string{AuditListExport, AuditOperationalListExport, AuditTemplatePDF} {
		level := "warning"
		if action == AuditListExport {
			level = "high"
		}
		if !slices.Contains(AuditRiskKeys(level), action) || EnrichRuntimeAuditEvent(RuntimeAuditEvent{EventKey: action}).RiskLevel != level {
			t.Fatalf("risk mismatch %s", action)
		}
	}
	if len(listExports) != 28 || len(historyExportSources) != 11 {
		t.Fatal("check list and history coverage")
	}
	check := func(key, scope string, permissions []string, want error) {
		t.Helper()
		read, err := ListExportRead(key, scope, "导出", 3, 4, permissions)
		if !errors.Is(err, want) || err == nil && (read.label == "" || read.targetType == "" || read.after["export_key"] != key) {
			t.Fatalf("%s %s %v: got %v want %v", key, scope, permissions, err, want)
		}
	}
	for key := range listExports {
		check(key, "", AllPermissionKeys(), nil)
		check(key, "", nil, ErrForbidden)
		check(key+":extra", "", AllPermissionKeys(), ErrBadParam)
		check(key, "products", AllPermissionKeys(), ErrBadParam)
	}
	for scope := range historyExportSources {
		check("history-records-export", scope, AllPermissionKeys(), nil)
		check("history-records-export", scope, nil, ErrForbidden)
	}
	check("inventory-export:txns", "", []string{PermissionSalesOrderRead}, ErrForbidden)
	check("sales-summary", "", []string{PermissionSalesOrderRead, PermissionSalesOrderItemRead}, ErrForbidden)
	check("purchase-followups-export", "", []string{PermissionPurchaseOrderRead}, nil)
	check("receipt-lines-export", "", []string{PermissionPurchaseReceiptRead}, ErrForbidden)
	check("receipt-lines-export", "", []string{PermissionWarehouseInboundRead, PermissionQualityInspectionRead}, nil)
	check("receipt-payable-review-export", "", []string{PermissionPurchaseReceiptRead, PermissionQualityInspectionRead, PermissionFinancePayableRead}, ErrForbidden)
	check("purchase-followups-export", "", []string{PermissionWarehouseInboundRead}, ErrForbidden)
	check("purchase-followups-export", "", []string{PermissionPurchaseOrderRead, PermissionWarehouseInboundRead}, nil)
	check("quality-inspections-export", "", []string{PermissionQualityInspectionRead}, ErrForbidden)
	check("quality-inspections-export", "", []string{PermissionQualityInspectionRead, PermissionPurchaseReceiptRead}, nil)
	check("production-orders-export", "", []string{PermissionProductionWIPRead}, nil)
	check("history-records-export", "production_orders", []string{PermissionPMCPlanRead}, nil)
	check("history-records-export", "customers", []string{PermissionSupplierRead}, ErrForbidden)
	for _, permission := range []string{PermissionWarehouseInventoryRead, PermissionSalesOrderRead} {
		check("operational-facts-export:reservations", "", []string{permission}, nil)
	}
	for _, permission := range []string{PermissionFinanceInvoiceRead, PermissionFinanceReconciliationRead, PermissionFinanceReceivableRead, PermissionFinancePayableRead} {
		check("operational-facts-export:finance", "", []string{permission}, nil)
	}
	check("operational-facts-export:finance", "", []string{PermissionFinancePaymentRead}, ErrForbidden)
}
