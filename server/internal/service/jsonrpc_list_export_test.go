package service

import (
	"encoding/json"
	"io"
	"maps"
	"strings"
	"testing"

	"server/internal/biz"
	datarepo "server/internal/data"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/runtimeauditevent"
	"server/internal/errcode"
	pkglogger "server/pkg/logger"

	"github.com/go-kratos/kratos/v2/log"
)

func TestRecordListExport(t *testing.T) {
	data, client := openInventoryRepoTestData(t, "list-export-audit")
	logger := log.NewStdLogger(io.Discard)
	actor := workflowJSONRPCAdmin(nil, biz.PermissionPurchaseOrderRead)
	d := &jsonrpcDispatcher{log: log.NewHelper(logger), adminReader: stubAdminAccountReader{admin: actor}, adminManageUC: biz.NewAdminManageUsecase(datarepo.NewAdminManageRepo(data, logger), logger, nil)}
	ctx := pkglogger.WithRequestID(workflowJSONRPCAdminContext(), "server-export-id")
	call := func(pm map[string]any, want int32) {
		t.Helper()
		_, res, err := d.Handle(ctx, "admin", "2.0", "record_list_export", "client-id", mustJSONRPCStruct(t, pm))
		if err != nil || res == nil || res.Code != want {
			t.Fatalf("code=%d want=%d err=%v", res.GetCode(), want, err)
		}
		if want == 0 && res.Data.AsMap()["recorded"] != true || want != 0 && res.Data != nil {
			t.Fatal("invalid export approval")
		}
	}
	pm := map[string]any{"export_key": "history-records-export", "scope": "purchase_orders", "filename": "private\n\x00客户-13800138000-2026-12-29", "row_count": 12, "column_count": 5}
	call(pm, errcode.OK.Code)
	for _, change := range []map[string]any{
		{"export_key": "purchase-orders-export:x", "scope": ""}, {"scope": "audit_logs"}, {"scope": ""}, {"scope": 123},
		{"row_count": 0}, {"row_count": 1.5}, {"column_count": -1}, {"column_count": 16385}, {"filename": strings.Repeat("x", 513)},
		{"rows": []any{"private"}}, {"request_id": "forged"},
	} {
		bad := maps.Clone(pm)
		maps.Copy(bad, change)
		call(bad, errcode.InvalidParam.Code)
	}
	pm["scope"] = "sales_orders"
	call(pm, errcode.PermissionDenied.Code)
	delete(pm, "scope")
	pm["export_key"] = "purchase-orders-export"
	d.adminManageUC = biz.NewAdminManageUsecase(&auditWriteFailure{newMemAdminManageRepoForData()}, logger, nil)
	call(pm, errcode.Internal.Code)
	rows := client.RuntimeAuditEvent.Query().Order(ent.Asc(runtimeauditevent.FieldID)).AllX(ctx)
	if len(rows) != 2 || rows[0].EventKey != biz.AuditListExport || rows[0].Source != "sensitive_access" || rows[1].EventKey != biz.AuditPermissionDenied || !strings.Contains(rows[1].Payload, "admin.record_list_export") {
		t.Fatal("expected exactly one export and one access denial")
	}
	var payload map[string]any
	if err := json.Unmarshal([]byte(rows[0].Payload), &payload); err != nil {
		t.Fatal(err)
	}
	if payload["request_id"] != "server-export-id" || strings.Contains(rows[0].Payload, "private") || strings.Contains(rows[0].Payload, "13800138000") || payload["actor"].(map[string]any)["id"] != float64(actor.ID) {
		t.Fatal("wrong identity, correlation or redaction")
	}
	after := payload["after"].(map[string]any)
	after["rows"] = "private"
	after["phone"] = "private"
	after["template_key"] = "private"
	view := auditViewPayload(biz.RuntimeAuditEvent{Source: rows[0].Source, EventKey: rows[0].EventKey, Payload: payload})
	fields := view["after"].(map[string]any)
	if len(fields) != 6 || fields["scope"] != "purchase_orders" || fields["export_key"] != "history-records-export" || fields["filename"] != "采购订单历史记录-2026-12-29.xlsx" || fields["row_count"] != float64(12) || fields["column_count"] != float64(5) || fields["record_label"] != "采购订单历史记录" || view["request_id"] != nil {
		t.Fatal("unexpected export audit fields")
	}
}

func TestPDFAuditProjection(t *testing.T) {
	view := auditViewPayload(biz.RuntimeAuditEvent{Source: "sensitive_access", EventKey: biz.AuditTemplatePDF, Payload: map[string]any{
		"html": "private", "after": map[string]any{"pdf_bytes": 999, "template_key": "processing-contract", "html": "private", "filename": "private", "title": "private"},
	}})
	raw, _ := json.Marshal(view)
	after := view["after"].(map[string]any)
	if len(after) != 2 || after["pdf_bytes"] != 999 || after["template_key"] != "processing-contract" || strings.Contains(string(raw), "private") {
		t.Fatal("unsafe PDF audit view")
	}
}
