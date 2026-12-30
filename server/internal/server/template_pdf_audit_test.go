package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"server/internal/biz"
	"server/internal/errcode"
	pkglogger "server/pkg/logger"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/go-kratos/kratos/v2/middleware"
	httpx "github.com/go-kratos/kratos/v2/transport/http"
)

type pdfAuditStub struct {
	biz.AdminManageRepo
	event     *biz.RuntimeAuditEventCreate
	requestID string
	err       error
	calls     int
}

func (s *pdfAuditStub) RecordRuntimeAuditEvent(ctx context.Context, event *biz.RuntimeAuditEventCreate) error {
	s.calls++
	s.requestID = pkglogger.RequestIDFromContext(ctx)
	s.event = event
	return s.err
}

func (s *pdfAuditStub) RecordSensitiveRead(ctx context.Context, admin *biz.AdminUser, read biz.SensitiveRead) error {
	return biz.NewAdminManageUsecase(s, log.NewStdLogger(io.Discard), nil).RecordSensitiveRead(ctx, admin, read)
}

func TestTemplatePDFAuditBeforeResponse(t *testing.T) {
	t.Setenv("ERP_CUSTOMER_KEY", biz.DefaultCustomerKey)
	const pdf = "%PDF-test-private-bytes"
	for _, tc := range []struct {
		name                    string
		status, renders, writes int
	}{
		{"ok", 200, 1, 1}, {"denied", 403, 0, 0}, {"render failure", 500, 1, 0}, {"audit failure", 500, 1, 1}, {"missing auditor", 500, 1, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			admin := &biz.AdminUser{ID: 8, Username: "private-user", DisplayName: "private-name", Permissions: []string{biz.PermissionERPPrintTemplateRead}}
			guard := &stubTemplatePDFModuleGuard{session: &biz.EffectiveSession{Actions: admin.Permissions, Modules: map[string]string{"purchase_orders": "enabled"}}}
			if tc.name == "denied" {
				guard.session.Actions = nil
			}
			a := &pdfAuditStub{}
			var auditor templatePDFAuditor = a
			if tc.name == "audit failure" {
				a.err = errors.New("private-db-error")
			}
			if tc.name == "missing auditor" {
				auditor = nil
			}
			srv := httpx.NewServer(httpx.Filter(RequestIDFilter()), httpx.Middleware(func(next middleware.Handler) middleware.Handler {
				return func(ctx context.Context, req any) (any, error) { return next(biz.WithCurrentAdmin(ctx, admin), req) }
			}))
			renders := 0
			registerTemplatePDFRenderer(srv, log.NewStdLogger(io.Discard), auditor, guard, func(_ context.Context, html string, _ float64) ([]byte, error) {
				renders++
				if a.calls != 0 || !strings.Contains(html, "private-html") {
					t.Fatal("incorrect render ordering or input")
				}
				if tc.name == "render failure" {
					return nil, errors.New("private-render-error")
				}
				return []byte(pdf), nil
			})
			req := httptest.NewRequest(http.MethodPost, "/templates/render-pdf", strings.NewReader(`{"template_key":"material-purchase-contract","title":"private-title","file_name":"private-file","html":"<html><body>private-html</body></html>"}`))
			req.Header.Set(requestIDHeader, "pdf-test-request")
			res := httptest.NewRecorder()
			srv.ServeHTTP(res, req)
			if res.Code != tc.status || renders != tc.renders || a.calls != tc.writes || guard.strictCalls != 1 {
				t.Fatalf("status=%d renders=%d writes=%d authorization=%d", res.Code, renders, a.calls, guard.strictCalls)
			}
			if tc.writes > 0 {
				raw, _ := json.Marshal(a.event)
				if a.event.Source != "sensitive_access" || a.event.EventKey != biz.AuditTemplatePDF || a.event.Payload["actor"].(map[string]any)["id"] != 8 || strings.Contains(string(raw), "private") || a.requestID != "pdf-test-request" {
					t.Fatal("unsafe or missing audit")
				}
				after := a.event.Payload["after"].(map[string]any)
				if after["template_key"] != "material-purchase-contract" || after["pdf_bytes"] != len(pdf) || len(after) != 2 {
					t.Fatal("wrong audit detail")
				}
			}
			if tc.status == 200 {
				if res.Body.String() != pdf || res.Header().Get("Content-Type") != "application/pdf" {
					t.Fatal("missing PDF")
				}
			} else {
				var failure struct {
					Code int32 `json:"code"`
				}
				if json.Unmarshal(res.Body.Bytes(), &failure) != nil || failure.Code == 0 || strings.Contains(res.Body.String(), "private") || res.Header().Get("Content-Disposition") != "" || !strings.Contains(res.Header().Get("Content-Type"), "application/json") {
					t.Fatal("unsafe error response")
				}
				if renders == 1 && tc.name != "render failure" && failure.Code != errcode.Internal.Code {
					t.Fatal("audit failure must fail closed")
				}
			}
		})
	}
}
