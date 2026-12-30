package biz

import (
	"strings"
	"unicode"
)

const (
	MasterAuditChanged  = "（已变更）"
	MasterAuditSource   = "masterdata"
	AuditFocusSecurity  = "security_anomalies"
	AuditFocusExports   = "sensitive_exports"
	AuditFocusPrivilege = "privilege_control"
	AuditFocusMaster    = "masterdata_changes"
)

// Only business fields that may be projected to system auditors belong here.
// Delivery and tax values are masked before the repository serializes them.
var masterAuditFields = map[string][]string{
	"customer":    {"code", "name", "short_name", "default_payment_method", "default_payment_term_days", "tax_no", "country_region", "default_delivery_recipient", "default_delivery_phone", "default_delivery_address", "is_active"},
	"supplier":    {"code", "name", "short_name", "supplier_type", "address", "tax_no", "default_payment_term_days", "default_payment_method", "default_invoice_required", "default_invoice_category", "is_active"},
	"material":    {"code", "name", "supplier_id", "supplier_item_no", "category", "stock_category", "default_warehouse_id", "spec", "color", "default_unit_id", "is_active"},
	"product":     {"code", "name", "style_no", "customer_style_no", "english_name", "hs_code", "default_unit_id", "unit_net_weight_g", "is_active"},
	"product_sku": {"product_id", "sku_code", "sku_name", "barcode", "customer_sku", "color", "color_no", "size", "packaging_version", "default_unit_id", "unit_net_weight_g", "is_active"},
	"bom":         {"product_id", "version", "status", "quantity_text", "item_count", "item_changes", "copied_from"},
}

func MasterAuditFields(kind string) []string { return masterAuditFields[kind] }

func init() {
	for key, label := range map[string]string{"customer": "客户", "supplier": "供应商", "material": "物料", "product": "产品", "product_sku": "产品规格"} {
		auditActions[key+".created"] = auditAction{"新建" + label, "normal"}
		auditActions[key+".updated"] = auditAction{"修改" + label + "资料", "normal"}
		auditActions[key+".status_changed"] = auditAction{label + "启停", "warning"}
	}
	auditActions["customer.terms_changed"] = auditAction{"客户结算或税号变更", "warning"}
	auditActions["supplier.terms_changed"] = auditAction{"供应商结算或开票资料变更", "warning"}
	auditActions["bom.created"] = auditAction{"新建 BOM 版本", "normal"}
	auditActions["bom.updated"] = auditAction{"修改 BOM 用料", "warning"}
	auditActions["bom.copied"] = auditAction{"复制 BOM 版本", "normal"}
	auditActions["bom.activated"] = auditAction{"启用 BOM 版本", "warning"}
	auditActions["bom.archived"] = auditAction{"归档 BOM 版本", "warning"}
	// Both login failure keys belong to the same risk and focus group.
	auditActions["auth.login_failed"] = auditActions[AuditLoginFailure]
}

func IsAuditFocus(focus string) bool {
	switch focus {
	case "", AuditFocusSecurity, AuditFocusExports, AuditFocusPrivilege, AuditFocusMaster:
		return true
	}
	return false
}

func FocusAuditKeys(focus string) []string {
	switch focus {
	case AuditFocusSecurity:
		return []string{AuditLoginFailure, "auth.login_failed", AuditPermissionDenied}
	case AuditFocusPrivilege:
		return []string{"admin_user.create", "admin_user.roles.set", "admin_user.disabled.set", "admin_user.revoked", "admin_user.password.reset", "role.permissions.set", "role.settings.set", "role.navigation.set", "customer_config.activate", "customer_config.rollback", ApprovalSettingsApplyAuditAction, workflowTaskAssignmentAuditEventKey, workflowBreakGlassEventKey}
	case AuditFocusMaster:
		var keys []string
		for key := range auditActions {
			kind, _, _ := strings.Cut(key, ".")
			if kind == "payment_method" || masterAuditFields[kind] != nil {
				keys = append(keys, key)
			}
		}
		return keys
	}
	return nil
}

// Mask before storing and again on projection. Preserve a change marker when
// two distinct inputs have the same redacted representation.
func MasterAuditValue(field string, value any) any {
	if value == nil {
		return nil
	}
	s, ok := value.(string)
	if !ok {
		switch field {
		case "default_delivery_phone", "tax_no", "default_delivery_recipient", "address", "default_delivery_address", "item_changes":
			return nil
		}
		switch value.(type) {
		case bool, int, float64:
			return value
		}
		return nil
	}
	marker := ""
	if strings.HasSuffix(s, MasterAuditChanged) {
		marker = MasterAuditChanged
	}
	switch field {
	case "default_delivery_phone", "tax_no":
		chars := []rune(strings.TrimSuffix(s, MasterAuditChanged))
		if len(chars) < 7 {
			return "****" + marker
		}
		for _, r := range chars[len(chars)-4:] {
			if !unicode.IsLetter(r) && !unicode.IsDigit(r) {
				return "****" + marker
			}
		}
		return "****" + string(chars[len(chars)-4:]) + marker
	case "default_delivery_recipient", "address", "default_delivery_address":
		return "已填写（已隐藏）" + marker
	case "item_changes":
		return s
	}
	return MasterAuditText(s)
}

func MasterAuditText(s string) string {
	chars := []rune(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, s))
	if len(chars) > 96 {
		marker := ""
		if strings.HasSuffix(s, MasterAuditChanged) {
			marker = MasterAuditChanged
		}
		return string(chars[:96]) + "…" + marker
	}
	return string(chars)
}
