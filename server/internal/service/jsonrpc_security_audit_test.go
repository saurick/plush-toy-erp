package service

import (
	"context"
	"encoding/json"
	"io"
	"strings"
	"testing"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	datarepo "server/internal/data"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/runtimeauditevent"
	"server/internal/errcode"
	pkglogger "server/pkg/logger"

	"github.com/go-kratos/kratos/v2/log"
	"go.opentelemetry.io/otel/trace"
)

func TestSecurityAuditRPCPersistenceAndRedaction(t *testing.T) {
	const phone = "13800138000"
	const password = "fixture-private-password"
	data, client := openInventoryRepoTestData(t, "access-audit")
	logger := log.NewStdLogger(io.Discard)
	auth := newMemAdminAuthRepoForData()
	if err := auth.putAdmin("employee", phone, password, false); err != nil {
		t.Fatal(err)
	}
	employee := auth.byUsername["employee"]
	employee.IsSuperAdmin = false
	repo := datarepo.NewAdminManageRepo(data, logger)
	d := &jsonrpcDispatcher{
		log: log.NewHelper(logger), adminReader: auth, adminAuthUC: newAdminAuthUsecaseForTest(auth),
		authSMS: normalizeAuthSMSRuntimeConfig(authSMSModeMock), adminManageUC: biz.NewAdminManageUsecase(repo, logger, nil),
	}
	sc := trace.NewSpanContext(trace.SpanContextConfig{TraceID: trace.TraceID{1}, SpanID: trace.SpanID{2}})
	ctx := pkglogger.WithRequestID(trace.ContextWithSpanContext(t.Context(), sc), "trusted-request")
	call := func(ctx context.Context, domain, method string, params map[string]any, want int32) *v1.JsonrpcResult {
		t.Helper()
		_, res, err := d.Handle(ctx, domain, "2.0", method, "untrusted-id", mustAuthStruct(t, params))
		if err != nil || res == nil || res.Code != want {
			t.Fatalf("%s.%s result code %d err=%v", domain, method, res.GetCode(), err)
		}
		return res
	}
	call(ctx, "auth", "admin_login", map[string]any{"username": "a\n\x00bc" + strings.Repeat("private-input", 100), "password": password, "request_id": "untrusted-input"}, errcode.AuthLoginRejected.Code)
	call(ctx, "auth", "admin_login", map[string]any{"username": "employee", "password": "wrong-password"}, errcode.AuthLoginRejected.Code)
	call(ctx, "auth", "admin_login", map[string]any{"username": "employee", "password": password}, errcode.OK.Code)
	sent := call(ctx, "auth", "send_sms_code", map[string]any{"phone": phone, "scope": "admin"}, errcode.OK.Code)
	code := sent.Data.AsMap()["mock_code"].(string)
	call(ctx, "auth", "sms_login", map[string]any{"phone": phone, "scope": "admin", "code": "invalid-code"}, errcode.AuthLoginRejected.Code)
	call(ctx, "auth", "sms_login", map[string]any{"phone": phone, "scope": "admin", "code": code}, errcode.OK.Code)
	claims := &biz.AuthClaims{UserID: employee.ID, Username: phone, SessionKey: "fixture-session", Role: biz.RoleAdmin}
	userCtx, cancel := context.WithCancel(biz.NewContextWithClaims(ctx, claims))
	cancel()
	call(userCtx, "admin", "audit_logs", map[string]any{"keyword": "private-query"}, errcode.PermissionDenied.Code)
	partner := biz.NewContextWithClaims(ctx, &biz.AuthClaims{UserID: 2, Role: biz.RolePartner})
	call(partner, "private-domain", "private-method", nil, errcode.PermissionDenied.Code)
	call(ctx, "admin", "audit_logs", nil, errcode.AuthRequired.Code)
	rows := client.RuntimeAuditEvent.Query().Order(ent.Asc(runtimeauditevent.FieldID)).AllX(ctx)
	want := []string{biz.AuditLoginFailure, biz.AuditLoginFailure, biz.AuditLoginSuccess, biz.AuditLoginFailure, biz.AuditLoginSuccess, biz.AuditPermissionDenied, biz.AuditPermissionDenied}
	if len(rows) != len(want) {
		t.Fatalf("got %d audit events want %d", len(rows), len(want))
	}
	for i, row := range rows {
		var payload map[string]any
		if err := json.Unmarshal([]byte(row.Payload), &payload); err != nil {
			t.Fatal(err)
		}
		if row.Source != biz.SecurityAuditSource || row.EventKey != want[i] || payload["request_id"] != "trusted-request" || payload["trace_id"] != sc.TraceID().String() {
			t.Fatalf("unexpected event %d: %s", i, row.EventKey)
		}
		actor, _ := payload["actor"].(map[string]any)
		if (row.EventKey == biz.AuditLoginFailure) != (actor == nil) {
			t.Fatalf("unverified identity used as actor or valid identity missing: %d", i)
		}
		event := biz.EnrichRuntimeAuditEvent(biz.RuntimeAuditEvent{Source: row.Source, EventKey: row.EventKey, Payload: payload})
		after := payload["after"].(map[string]any)
		after["password_hash"] = employee.PasswordHash
		after["phone"] = phone
		after["access_token"] = "admin-token"
		after["code"] = code
		after["suppressed_count"] = 17
		if actor != nil {
			actor["account_username"] = phone
		}
		view := auditViewPayload(event)
		fields := view["after"].(map[string]any)
		if fields["suppressed_count"] != 17 || fields["result_code"] == nil || view["request_id"] != nil || view["trace_id"] != nil ||
			event.ActionLabel == row.EventKey || event.Summary == "" {
			t.Fatalf("missing safe audit details for event %d", i)
		}
		if i == 0 && fields["account_hint"] != "abc***" || i < 3 && fields["login_method"] != "admin_login" ||
			(i == 3 || i == 4) && (fields["login_method"] != "sms_login" || fields["account_hint"] != "*******8000") ||
			i == 5 && (fields["rpc_method"] != "admin.audit_logs" || event.RiskLevel != "high") ||
			i == 6 && fields["rpc_method"] != "unknown" {
			t.Fatalf("unexpected sanitized detail for event %d", i)
		}
		raw, err := json.Marshal(view)
		if err != nil {
			t.Fatal(err)
		}
		for _, secret := range []string{phone, password, "wrong-password", employee.PasswordHash, "admin-token", "fixture-session", "invalid-code", code, "private-", "untrusted-", "\\u0000", "\\n"} {
			if strings.Contains(row.Payload, secret) || strings.Contains(string(raw), secret) {
				t.Fatalf("private data in audit event %d", i)
			}
		}
	}
	for range 15 {
		call(ctx, "auth", "admin_login", map[string]any{"username": phone, "password": "wrong-password"}, errcode.AuthLoginRejected.Code)
		call(ctx, "auth", "sms_login", map[string]any{"phone": phone, "scope": "admin", "code": "invalid-code"}, errcode.AuthLoginRejected.Code)
	}
	call(ctx, "auth", "admin_login", map[string]any{"username": "employee", "password": password}, errcode.OK.Code)
	if got := client.RuntimeAuditEvent.Query().Where(runtimeauditevent.EventKey(biz.AuditLoginFailure)).CountX(ctx); got != 20 {
		t.Fatalf("expected ten recorded failures per channel, got %d", got)
	}
	if got := client.RuntimeAuditEvent.Query().Where(runtimeauditevent.EventKey(biz.AuditLoginSuccess)).CountX(ctx); got != 3 {
		t.Fatal("success was suppressed")
	}
}
