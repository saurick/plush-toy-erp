package service

import (
	"encoding/json"
	"strings"
	"testing"

	"server/internal/errcode"
)

func TestAuditCorrelationAudience(t *testing.T) {
	d, repo := documentHistoryFixture(t)
	event := &repo.auditLogs[0]
	event.RequestID, event.TraceID = "request-secret", "trace-secret"
	event.Payload["request_id"], event.Payload["trace_id"] = event.RequestID, event.TraceID
	ctx := workflowJSONRPCAdminContext()
	pm := map[string]any{"document_type": "sales_order", "document_id": 71}
	res := documentedRPCCall(t, d, ctx, "admin.list_document_history", pm)
	raw, _ := json.Marshal(res.Data.AsMap())
	if res.Code != errcode.OK.Code || !strings.Contains(string(raw), "activate") || strings.Contains(string(raw), "secret") || strings.Contains(string(raw), "request_id") || strings.Contains(string(raw), "trace_id") {
		t.Fatal("history must show the operation without diagnostic identifiers")
	}
	for _, key := range []string{"request_id", "trace_id"} {
		pm[key] = "secret"
		if res := documentedRPCCall(t, d, ctx, "admin.list_document_history", pm); res.Code != errcode.InvalidParam.Code {
			t.Fatalf("history accepted %s", key)
		}
		delete(pm, key)
	}
	d, ctx = documentedRPCFixture(t, "admin.audit_logs")
	for _, key := range []string{"request_id", "trace_id"} {
		for _, invalid := range []any{"valid-id", 42, nil, strings.Repeat("x", 257)} {
			if res := documentedRPCCall(t, d, ctx, "admin.audit_logs", map[string]any{key: invalid}); res.Code != errcode.InvalidParam.Code {
				t.Fatalf("invalid %s accepted", key)
			}
		}
	}
	result := documentedRPCCall(t, d, ctx, "admin.audit_logs", nil)
	raw, _ = json.Marshal(result.Data.AsMap())
	if result.Code != errcode.OK.Code || !strings.Contains(string(raw), "password.reset") {
		t.Fatal("missing authorized audit entry")
	}
	for _, field := range []string{"request_id", "trace_id", "req-demo-audit", "0123456789abcdef0123456789abcdef"} {
		if strings.Contains(string(raw), field) {
			t.Fatal("technical identifier escaped audit projection")
		}
	}
}
