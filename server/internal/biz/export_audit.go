package biz

import (
	"regexp"
	"strings"
	"time"
	"unicode"
)

const (
	AuditListExport            = "business_list.export"
	AuditOperationalListExport = "business_list.export_operational"
	AuditTemplatePDF           = "print_template.render_pdf"
)

// Export authorization rechecks the source read gate. The data endpoint still
// owns row scope, field masking and any additional permissions for sorting.
type listExportPolicy struct {
	target, label string
	all, any      []string
	operational   bool
}

var listExports = map[string]listExportPolicy{
	"audit-logs-export":                     {target: "audit_log", label: "操作审计日志", all: []string{PermissionSystemAuditRead}},
	"sales-orders-export":                   {target: "sales_order", label: "销售订单", all: []string{PermissionSalesOrderRead}},
	"sales-summary":                         {target: "sales_summary", label: "销售订单汇总", all: []string{PermissionERPWorkbenchRead, PermissionSalesOrderRead, PermissionSalesOrderItemRead}},
	"outsourcing-orders-export":             {target: "outsourcing_order", label: "委外订单", all: []string{PermissionOutsourcingOrderRead}},
	"outsourcing-summary":                   {target: "outsourcing_summary", label: "委外加工明细", all: []string{PermissionOutsourcingOrderRead}},
	"purchase-orders-export":                {target: "purchase_order", label: "采购订单", all: []string{PermissionPurchaseOrderRead}},
	"purchase-receipts-export":              {target: "purchase_receipt", label: "采购入库", any: []string{PermissionPurchaseReceiptRead, PermissionWarehouseInboundRead}},
	"purchase-followups-export":             {target: "purchase_followup", label: "采购明细", all: []string{PermissionPurchaseOrderRead}},
	"receipt-lines-export":                  {target: "purchase_receipt", label: "收货明细核对", all: []string{PermissionQualityInspectionRead}, any: []string{PermissionPurchaseReceiptRead, PermissionWarehouseInboundRead}},
	"receipt-payable-review-export":         {target: "purchase_receipt", label: "整单应付核对", all: []string{PermissionQualityInspectionRead, PermissionFieldProcurementCommercialRead, PermissionFinancePayableRead}, any: []string{PermissionPurchaseReceiptRead, PermissionWarehouseInboundRead}},
	"production-orders-export":              {target: "production_order", label: "生产订单", any: []string{PermissionPMCPlanRead, PermissionProductionWIPRead}},
	"bom-versions-export":                   {target: "bom_version", label: "物料清单", all: []string{PermissionBOMRead}},
	"quality-inspections-export":            {target: "quality_inspection", label: "质量检验", all: []string{PermissionQualityInspectionRead}, operational: true},
	"shipments-export":                      {target: "shipment", label: "出货单", all: []string{PermissionShipmentRead}, operational: true},
	"inventory-export:balances":             {target: "inventory_balance", label: "库存余额", all: []string{PermissionWarehouseInventoryRead}, operational: true},
	"inventory-export:lots":                 {target: "inventory_lot", label: "库存批次", all: []string{PermissionWarehouseInventoryRead}, operational: true},
	"inventory-export:txns":                 {target: "inventory_txn", label: "库存流水", all: []string{PermissionWarehouseInventoryRead}, operational: true},
	"master-data-export:customers":          {target: "customer", label: "客户", all: []string{PermissionCustomerRead}},
	"master-data-export:suppliers":          {target: "supplier", label: "供应商", all: []string{PermissionSupplierRead}},
	"master-data-export:materials":          {target: "material", label: "材料", all: []string{PermissionMaterialRead}},
	"master-data-export:processes":          {target: "process", label: "工序", all: []string{PermissionProcessRead}},
	"master-data-export:products":           {target: "product", label: "产品", all: []string{PermissionProductRead}},
	"master-data-export:product_skus":       {target: "product_sku", label: "产品规格", all: []string{PermissionProductSKURead}},
	"operational-facts-export:production":   {target: "production_fact", label: "生产记录", all: []string{PermissionProductionFactRead}, operational: true},
	"operational-facts-export:outsourcing":  {target: "outsourcing_fact", label: "委外记录", all: []string{PermissionOutsourcingFactRead}},
	"operational-facts-export:shipments":    {target: "shipment", label: "出货记录", all: []string{PermissionShipmentRead}, operational: true},
	"operational-facts-export:reservations": {target: "stock_reservation", label: "库存预留", any: []string{PermissionWarehouseInventoryRead, PermissionSalesOrderRead}, operational: true},
	"operational-facts-export:finance":      {target: "finance_fact", label: "财务记录"},
}

var historyExportSources = map[string]string{
	"customers": "master-data-export:customers", "suppliers": "master-data-export:suppliers",
	"products": "master-data-export:products", "product_skus": "master-data-export:product_skus",
	"materials": "master-data-export:materials", "processes": "master-data-export:processes",
	"sales_orders": "sales-orders-export", "purchase_orders": "purchase-orders-export",
	"production_orders": "production-orders-export", "outsourcing_orders": "outsourcing-orders-export",
	"bom_versions": "bom-versions-export",
}

// Only retain the server label and a valid date suffix. An arbitrary filename
// may contain a search term, account, phone number or customer name.
var exportDateSuffix = regexp.MustCompile(`[\-_](\d{4}-\d{2}-\d{2})(?:\.xlsx)?$`)

func exportAuditFilename(label, name string) string {
	name = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, name)
	if parts := exportDateSuffix.FindStringSubmatch(name); len(parts) > 0 {
		if _, err := time.Parse(time.DateOnly, parts[1]); err == nil {
			label += "-" + parts[1]
		}
	}
	return label + ".xlsx"
}

// SensitiveRead only carries approved metadata. Private fields can only be set
// after the corresponding export policy has been resolved.
type SensitiveRead struct {
	Action            string
	ID, Count         int
	TemplateKey       string
	PDFBytes          int
	targetType, label string
	after             map[string]any
}

func ListExportRead(key, scope, filename string, rows, columns int, permissions []string) (SensitiveRead, error) {
	var read SensitiveRead
	source := key
	if key == "history-records-export" {
		source = historyExportSources[scope]
	} else if scope != "" {
		return read, ErrBadParam
	}
	p, ok := listExports[source]
	if !ok || rows <= 0 || rows > 1048575 || columns <= 0 || columns > 16384 || len(filename) > 512 || strings.TrimSpace(filename) == "" {
		return read, ErrBadParam
	}
	set := PermissionKeySet(permissions)
	if !PermissionSetHasAll(set, p.all...) || len(p.any) > 0 && !PermissionSetHasAny(set, p.any...) {
		return read, ErrForbidden
	}
	switch source {
	case "quality-inspections-export":
		required, registered := SourceActionReadPermissions("quality", "list_quality_inspections")
		if !registered || !PermissionSetHasAll(set, required...) {
			return read, ErrForbidden
		}
	case "operational-facts-export:finance":
		if FinanceFactReadAccessScope(permissions).Empty() {
			return read, ErrForbidden
		}
	default:
		if len(p.all)+len(p.any) == 0 {
			return read, ErrForbidden
		}
	}
	if scope != "" {
		p.label += "历史记录"
	}
	action := AuditListExport
	if p.operational {
		action = AuditOperationalListExport
	}
	after := map[string]any{"export_key": key, "record_label": p.label, "row_count": rows, "column_count": columns, "filename": exportAuditFilename(p.label, filename)}
	if scope != "" {
		after["scope"] = scope
	}
	return SensitiveRead{Action: action, Count: rows, targetType: p.target, label: p.label, after: after}, nil
}

// TemplatePDFModule is shared by the authorization guard and the audit writer.
func TemplatePDFModule(key string) (string, bool) {
	switch key {
	case "material-purchase-contract":
		return "purchase_orders", true
	case "processing-contract":
		return "outsourcing_orders", true
	case "engineering-material-detail", "engineering-color-card", "engineering-work-instruction":
		return "material_bom", true
	default:
		return "", false
	}
}
