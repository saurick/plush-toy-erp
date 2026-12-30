package service

import (
	"encoding/json"
	"strings"
	"testing"

	"server/internal/biz"
	"server/internal/errcode"
)

func TestMasterAuditRPCFocus(t *testing.T) {
	d, ctx := documentedRPCFixture(t, "admin.audit_logs")
	repo := d.adminReader.(*memAdminManageRepoForData)
	for _, focus := range []string{"", biz.AuditFocusSecurity, biz.AuditFocusExports, biz.AuditFocusPrivilege, biz.AuditFocusMaster} {
		pm := map[string]any{"focus": " " + focus + " ", "risk_level": "warning", "keyword": "sample", "limit": 10, "offset": 20}
		res := documentedRPCCall(t, d, ctx, "admin.audit_logs", pm)
		f := repo.lastAuditFilter
		if res.Code != 0 || f.Focus != focus || f.RiskLevel != "warning" || f.Keyword != "sample" || f.Limit != 10 || f.Offset != 20 {
			t.Fatalf("focus %q was not forwarded: %d %+v", focus, res.Code, f)
		}
	}
	for _, bad := range []any{"unknown", "masterdata_change", false, 42, nil, []any{"security_anomalies"}} {
		if res := documentedRPCCall(t, d, ctx, "admin.audit_logs", map[string]any{"focus": bad}); res.Code != errcode.InvalidParam.Code {
			t.Fatalf("invalid focus accepted: %v", bad)
		}
	}
}

func TestMasterAuditViewWhitelist(t *testing.T) {
	for _, tc := range []struct {
		kind, field string
		value       any
	}{
		{"customer", "default_payment_term_days", 0}, {"supplier", "default_invoice_required", false}, {"product", "unit_net_weight_g", "12.25"}, {"product_sku", "sku_code", "SKU-A"}, {"material", "default_unit_id", 3}, {"bom", "item_changes", "物料 #3，用量 2"},
	} {
		snapshot := map[string]any{tc.field: tc.value, "source_snapshot": map[string]any{"secret": true}, "password": "private", "note": "private", "default_delivery_phone": "13800001234", "address": "private", "tax_no": "913301-private-1234", "default_delivery_recipient": "private", "default_delivery_address": "private", "primary_menu_paths": []any{"private"}}
		view := auditViewPayload(biz.RuntimeAuditEvent{Source: biz.MasterAuditSource, EventType: tc.kind, Payload: map[string]any{"before": snapshot, "after": snapshot, "request_id": "private", "actor": map[string]any{"id": 5, "username": "private"}}})
		raw, _ := json.Marshal(view)
		if strings.Contains(string(raw), "private") || strings.Contains(string(raw), "13800001234") || strings.Contains(string(raw), "source_snapshot") || strings.Contains(string(raw), "primary_menu_paths") {
			t.Fatal("unsafe projection", tc.kind)
		}
		for _, side := range []string{"before", "after"} {
			field := view[side].(map[string]any)
			if field[tc.field] != tc.value || (tc.kind == "customer" && field["default_delivery_phone"] != "****1234") {
				t.Fatal("lost approved value", tc.kind)
			}
		}
	}
}
