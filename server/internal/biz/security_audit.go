package biz

import (
	"context"
	"sync"
	"time"
	"unicode"

	pkglogger "server/pkg/logger"

	"go.opentelemetry.io/otel/trace"
)

// Fixed-size sliding windows bound memory and writes even if the caller
// rotates account names or RPC parameters. Successful logins are never sampled.
type securityAuditLimits struct {
	password, sms, partner, denied securityAuditWindow
}

type securityAuditWindow struct {
	mu         sync.Mutex
	admitted   [10]time.Time
	next       int
	suppressed int
}

func (w *securityAuditWindow) admit(now func() time.Time) (int, bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	at := now()
	if at.Sub(w.admitted[w.next]) < time.Minute {
		w.suppressed++
		return 0, false
	}
	w.admitted[w.next] = at
	w.next = (w.next + 1) % len(w.admitted)
	count := w.suppressed
	w.suppressed = 0
	return count, true
}

func loginAccountHint(account string, sms bool) string {
	// Never echo a malformed phone, a numeric code or an arbitrary login string.
	if len(account) <= 128 {
		if phone, err := NormalizeLoginPhone(account); err == nil {
			return maskPhone(phone)
		}
	}
	if sms {
		return "****"
	}
	var prefix []rune
	for i, r := range account {
		if i >= 32 || len(prefix) == 3 {
			break
		}
		if unicode.IsLetter(r) {
			prefix = append(prefix, r)
		}
	}
	return string(prefix) + "***"
}

func (uc *AdminManageUsecase) RecordLoginAudit(ctx context.Context, method, account string, actorID int, code int32) {
	var window *securityAuditWindow
	switch method {
	case "admin_login":
		window = &uc.securityLimits.password
	case "sms_login":
		window = &uc.securityLimits.sms
	case "partner_login":
		window = &uc.securityLimits.partner
	default:
		return
	}
	action := AuditLoginFailure
	if actorID > 0 {
		action, window = AuditLoginSuccess, nil
	}
	after := map[string]any{"login_method": method, "account_hint": loginAccountHint(account, method == "sms_login"), "result_code": code}
	uc.recordSecurityAudit(ctx, window, action, actorID, "login", method, after)
}

func (uc *AdminManageUsecase) RecordPermissionDenied(ctx context.Context, domain, method string, code int32) {
	claims, ok := GetClaimsFromContext(ctx)
	if !ok || claims == nil || claims.UserID <= 0 {
		return
	}
	// A guard can reject a request before dispatch has validated either name.
	op := PermissionBackendMethod{Domain: domain, Method: method}
	target := "unknown"
	// The export endpoint has a different permission set for each view.
	if domain == "admin" && method == "record_list_export" {
		target = "admin.record_list_export"
	}
	for _, usage := range builtinPermissionUsages {
		if permissionUsageContainsBackendMethod(usage, op) {
			target = domain + "." + method
			break
		}
	}
	uc.recordSecurityAudit(ctx, &uc.securityLimits.denied, AuditPermissionDenied, claims.UserID, "rpc", target,
		map[string]any{"rpc_method": target, "result_code": code})
}

func (uc *AdminManageUsecase) recordSecurityAudit(ctx context.Context, window *securityAuditWindow, action string, actorID int, kind, key string, after map[string]any) {
	var suppressed int
	if window != nil {
		var allowed bool
		suppressed, allowed = window.admit(time.Now)
		if !allowed {
			return
		}
		if suppressed > 0 {
			after["suppressed_count"] = suppressed
		}
	}
	payload := map[string]any{"action": action, "target": map[string]any{"type": kind, "key": key}, "after": after}
	if actorID > 0 {
		payload["actor"] = map[string]any{"id": actorID}
	}
	// A disconnected client must not cancel the audit or pass request credentials
	// into its context. Only correlation identifiers cross this boundary.
	base := pkglogger.WithRequestID(context.Background(), pkglogger.RequestIDFromContext(ctx))
	base = trace.ContextWithSpanContext(base, trace.SpanContextFromContext(ctx))
	writeCtx, cancel := context.WithTimeout(base, time.Second)
	defer cancel()
	err := uc.repo.RecordRuntimeAuditEvent(writeCtx, &RuntimeAuditEventCreate{
		Source: SecurityAuditSource, EventType: "access_control", EventKey: action, Payload: payload,
	})
	if err != nil {
		if suppressed > 0 {
			window.mu.Lock()
			window.suppressed += suppressed
			window.mu.Unlock()
		}
		uc.log.WithContext(writeCtx).Errorf("security audit write failed action=%s err_type=%T", action, err)
	}
}
