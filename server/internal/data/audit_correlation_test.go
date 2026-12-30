package data

import (
	"testing"

	"server/internal/biz"
	pkglogger "server/pkg/logger"

	"go.opentelemetry.io/otel/trace"
)

func TestAuditCorrelationAcrossVisibleSources(t *testing.T) {
	f := newAdminManageAtomicFixture(t)
	sc := trace.NewSpanContext(trace.SpanContextConfig{TraceID: trace.TraceID{0xab}, SpanID: trace.SpanID{1}})
	ctx := trace.ContextWithSpanContext(pkglogger.WithRequestID(t.Context(), "Req-42"), sc)
	order := f.client.ProductionOrder.Create().SetOrderNo("MO-TRACE").SetCreatedBy(f.operator.ID).SaveX(ctx)
	if err := recordDocumentTransition(ctx, f.client, "production_order", order.ID, "release", "DRAFT", "RELEASED", f.operator.ID, ""); err != nil {
		t.Fatal(err)
	}
	if err := f.repo.RecordRuntimeAuditEvent(ctx, &biz.RuntimeAuditEventCreate{Source: "admin_manage", EventType: "admin_control_plane", EventKey: "admin_user.disabled.set"}); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		source, keyword, request, trace string
		want                            int
	}{
		{"", "AB000", "", "", 0}, {"business", "req-42", "", "", 0}, {"admin_manage", "req-42", "", "", 0}, {"business", "MO-TRACE", "", "", 1},
		{"", "", "Req-42", sc.TraceID().String(), 2}, {"admin_manage", "", "req-42", "", 1},
		{"", "", "Req-4", "", 0}, {"", "", "req-42", "invalid", 0},
	} {
		got, err := f.repo.ListRuntimeAuditEvents(ctx, biz.RuntimeAuditEventListFilter{
			Access: allAuditAccess(), Source: tc.source, Keyword: tc.keyword, RequestID: tc.request, TraceID: tc.trace,
		})
		if err != nil || got.Total != tc.want || len(got.Events) != tc.want {
			t.Fatalf("%+v: total=%d err=%v", tc, got.Total, err)
		}
		for _, e := range got.Events {
			if e.TraceID != sc.TraceID().String() || e.RequestID != "Req-42" {
				t.Fatal("missing correlation in audit projection")
			}
		}
	}
	denied, err := f.repo.ListRuntimeAuditEvents(ctx, biz.RuntimeAuditEventListFilter{Source: "business", TraceID: sc.TraceID().String()})
	if err != nil || denied.Total != 0 {
		t.Fatal("trace filter must not grant document access")
	}
}
