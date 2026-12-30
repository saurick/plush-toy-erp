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
	"time"

	v1 "server/api/jsonrpc/v1"
	"server/internal/errcode"

	"github.com/go-kratos/kratos/v2/log"
	httpx "github.com/go-kratos/kratos/v2/transport/http"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
	oteltrace "go.opentelemetry.io/otel/trace"
)

type observedRPCStub struct {
	tp    *sdktrace.TracerProvider
	reply *v1.PostJsonrpcReply
}

func TestSafeServerTracingAcceptsAbsentProvider(t *testing.T) {
	srv := httpx.NewServer(httpx.Filter(RequestIDFilter()), httpx.Middleware(safeServerTracing(nil)))
	v1.RegisterJsonrpcHTTPServer(srv, &observedRPCService{})
	req := httptest.NewRequest(http.MethodPost, "/rpc/system", strings.NewReader(`{"jsonrpc":"2.0","id":"without-provider","method":"ping","params":{}}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Request-ID", "no-provider-request")
	response := httptest.NewRecorder()
	srv.ServeHTTP(response, req)
	if response.Code != http.StatusOK || response.Header().Get("X-Request-ID") != "no-provider-request" {
		t.Fatal("absent tracing provider interrupted HTTP or request correlation")
	}
}

func (s *observedRPCStub) PostJsonrpc(ctx context.Context, _ *v1.PostJsonrpcRequest) (*v1.PostJsonrpcReply, error) {
	_, span := s.tp.Tracer("test.sql").Start(ctx, "sql.conn.query")
	span.End()
	return s.reply, nil
}

func TestSafeServerTracingClassifiesRPCEnvelopeAndPreservesReply(t *testing.T) {
	for _, tc := range []struct {
		name, outcome string
		code          int32
		replyError    string
		status        codes.Code
	}{
		{name: "success", outcome: "success", code: errcode.OK.Code, status: codes.Ok},
		{name: "permission rejection", outcome: "rejected", code: errcode.PermissionDenied.Code, status: codes.Ok},
		{name: "request canceled", outcome: "canceled", code: errcode.RequestCanceled.Code, status: codes.Ok},
		{name: "system error in HTTP 200", outcome: "error", code: errcode.Internal.Code, status: codes.Error},
		{name: "domain system error", outcome: "error", code: errcode.UserListFailed.Code, status: codes.Error},
		{name: "SMS dependency unavailable", outcome: "error", code: errcode.AuthSMSServiceUnavailable.Code, status: codes.Error},
		{name: "SMS dependency quota", outcome: "error", code: errcode.AuthSMSServiceQuotaExceeded.Code, status: codes.Error},
		{name: "SMS cooldown", outcome: "rejected", code: errcode.AuthSMSCodeTooFrequent.Code, status: codes.Ok},
		{name: "business condition", outcome: "rejected", code: errcode.BusinessRuleViolation.Code, status: codes.Ok},
		{name: "reply error", outcome: "error", replyError: "private-reply-error", status: codes.Error},
	} {
		t.Run(tc.name, func(t *testing.T) {
			recorder := tracetest.NewSpanRecorder()
			tp := sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(recorder))
			defer func() { _ = tp.Shutdown(context.Background()) }()
			reply := &v1.PostJsonrpcReply{Jsonrpc: "2.0", Id: "trace-test", Result: &v1.JsonrpcResult{Code: tc.code, Message: "private-message"}, Error: tc.replyError}
			srv := httpx.NewServer(httpx.Filter(RequestIDFilter()), httpx.Middleware(safeServerTracing(tp)))
			v1.RegisterJsonrpcHTTPServer(srv, &observedRPCStub{tp: tp, reply: reply})
			req := httptest.NewRequest(http.MethodPost, "/rpc/purchase", strings.NewReader(`{"jsonrpc":"2.0","id":"trace-test","method":"post_purchase_receipt","params":{"password":"private-password"}}`))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-Request-Id", "trace-request")
			req.Header.Set("traceparent", "00-11111111111111111111111111111111-2222222222222222-01")
			response := httptest.NewRecorder()
			srv.ServeHTTP(response, req)
			if response.Code != http.StatusOK {
				t.Fatalf("observability changed HTTP status: %d", response.Code)
			}
			var body struct {
				Error  string `json:"error"`
				Result struct {
					Code int32 `json:"code"`
				} `json:"result"`
			}
			if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil || body.Result.Code != tc.code || body.Error != tc.replyError {
				t.Fatalf("observability changed RPC reply: %s", response.Body)
			}
			spans := recorder.Ended()
			if len(spans) != 2 {
				t.Fatalf("expected RPC and SQL spans, got %d", len(spans))
			}
			var root, child sdktrace.ReadOnlySpan
			for _, span := range spans {
				if span.SpanKind() == oteltrace.SpanKindServer {
					root = span
				} else {
					child = span
				}
				if strings.Contains(span.Status().Description, "private-") || len(span.Events()) > 0 && strings.Contains(span.Events()[0].Name, "private-") {
					t.Fatal("trace leaked private error text")
				}
				for _, attr := range span.Attributes() {
					if strings.Contains(attr.Value.String(), "private-") {
						t.Fatal("trace leaked payload")
					}
				}
			}
			if root == nil || child == nil || root.Name() != "rpc.purchase.post_purchase_receipt" || root.Status().Code != tc.status {
				t.Fatalf("RPC span does not describe %s", tc.name)
			}
			if child.Parent().SpanID() != root.SpanContext().SpanID() || root.SpanContext().TraceID().String() != "11111111111111111111111111111111" || root.Parent().SpanID().String() != "2222222222222222" {
				t.Fatal("RPC/SQL parent propagation was lost")
			}
			attrs := make(map[attribute.Key]attribute.Value)
			for _, attr := range root.Attributes() {
				attrs[attr.Key] = attr.Value
			}
			if attrs["outcome"].AsString() != tc.outcome || attrs["rpc.result_code"].AsInt64() != int64(tc.code) || attrs["http.request_id"].AsString() != "trace-request" {
				t.Fatalf("RPC result and request correlation differ from logs")
			}
		})
	}
}

func TestRPCTraceOperationBoundsUnknownInput(t *testing.T) {
	for _, req := range []*v1.PostJsonrpcRequest{nil, {Url: strings.Repeat("x", 200), Method: "private-secret\nvalue"}} {
		route, method := rpcTraceOperation(req, nil)
		if route != "unknown" || method != "unknown" {
			t.Fatal("unbounded input reached trace names")
		}
	}
	if _, method := rpcTraceOperation(&v1.PostJsonrpcRequest{Url: "inventory", Method: "post_purchase_receipt"}, nil); method != "unknown" {
		t.Fatal("method belongs to purchase, not inventory")
	}
	req := &v1.PostJsonrpcRequest{Url: "inventory", Method: "caller_defined_method"}
	if _, name := rpcTraceOperation(req, &v1.PostJsonrpcReply{Result: &v1.JsonrpcResult{Code: errcode.AuthRequired.Code}}); name != "unknown" {
		t.Fatal("unregistered name survived early auth rejection")
	}
	_, method := rpcTraceOperation(req, &v1.PostJsonrpcReply{Result: &v1.JsonrpcResult{Code: errcode.UnknownMethod.Code}})
	if method != "unknown" {
		t.Fatal("unknown RPC name became a trace operation")
	}
}

func TestPDFUsesOneServerSpanIncludingAuthentication(t *testing.T) {
	for _, upstream := range []string{"", "00-11111111111111111111111111111111-2222222222222222-01"} {
		recorder := tracetest.NewSpanRecorder()
		tp := sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(recorder))
		logger := log.NewStdLogger(io.Discard)
		srv := httpx.NewServer(httpx.Filter(RequestIDFilter()), httpx.Middleware(safeServerTracing(tp), safeServerLogging(logger), AuthClaimsMiddleware(nil, logger)))
		registerTemplatePDFHandler(srv, logger, nil, nil)
		req := httptest.NewRequest(http.MethodPost, "/templates/render-pdf", nil)
		req.Header.Set("traceparent", upstream)
		res := httptest.NewRecorder()
		srv.ServeHTTP(res, req)
		spans := recorder.Ended()
		if res.Code != http.StatusUnauthorized || len(spans) != 1 {
			t.Fatalf("http=%d spans=%d", res.Code, len(spans))
		}
		root := spans[0]
		if root.SpanKind() != oteltrace.SpanKindServer || root.Name() != "server.http.template_pdf.render" || root.Status().Code != codes.Ok {
			t.Fatal("unexpected PDF request span")
		}
		if (upstream == "" && root.Parent().IsValid()) || (upstream != "" && root.Parent().SpanID().String() != "2222222222222222") {
			t.Fatal("PDF request lost parent")
		}
		attrs := map[attribute.Key]attribute.Value{}
		for _, a := range root.Attributes() {
			attrs[a.Key] = a.Value
		}
		if attrs["outcome"].AsString() != "rejected" || attrs["http.status_code"].AsInt64() != 401 || attrs["http.request_id"].AsString() != res.Header().Get("X-Request-Id") {
			t.Fatal("PDF observation disagrees with response")
		}
		_ = tp.Shutdown(t.Context())
	}
}

func TestPDFSessionLookupFailureIsNotPermissionDenial(t *testing.T) {
	for _, tc := range []struct {
		err     error
		outcome string
		status  codes.Code
	}{
		{context.Canceled, "canceled", codes.Ok},
		{errors.Join(context.Canceled, errors.New("private-storage")), "error", codes.Error},
	} {
		fixture := newAuthMiddlewareFixture(t, time.Now().Add(-time.Minute), time.Now().Add(time.Hour))
		fixture.repo.sessionErr = tc.err
		recorder := tracetest.NewSpanRecorder()
		tp := sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(recorder))
		logger := log.NewStdLogger(io.Discard)
		srv := httpx.NewServer(httpx.Middleware(safeServerTracing(tp), AuthClaimsMiddleware(fixture.auth, logger)))
		registerTemplatePDFHandler(srv, logger, nil, nil)
		ctx, cancel := context.WithCancel(t.Context())
		cancel()
		req := httptest.NewRequestWithContext(ctx, http.MethodPost, "/templates/render-pdf", nil)
		req.Header.Set("Authorization", "Bearer "+fixture.token)
		res := httptest.NewRecorder()
		srv.ServeHTTP(res, req)
		spans := recorder.Ended()
		if res.Code != http.StatusUnauthorized || len(spans) != 1 || spans[0].Status().Code != tc.status {
			t.Fatalf("lookup failure: http=%d spans=%d", res.Code, len(spans))
		}
		var outcome string
		for _, v := range spans[0].Attributes() {
			if v.Key == "outcome" {
				outcome = v.Value.AsString()
			}
		}
		if outcome != tc.outcome {
			t.Fatalf("got %s want %s", outcome, tc.outcome)
		}
		_ = tp.Shutdown(t.Context())
	}
}
