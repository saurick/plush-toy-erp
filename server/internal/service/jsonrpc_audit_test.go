package service

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/go-kratos/kratos/v2/log"
	"io"
	"server/internal/biz"
	"server/internal/errcode"
	"strings"
	"testing"
	"time"
)

type auditWriteFailure struct{ *memAdminManageRepoForData }

func (*auditWriteFailure) RecordRuntimeAuditEvent(context.Context, *biz.RuntimeAuditEventCreate) error {
	return errors.New("test evidence unavailable")
}

func TestSensitiveReadAuditBeforeResponse(t *testing.T) {
	logs := newMemAdminManageRepoForData()
	logger := log.NewStdLogger(io.Discard)
	success := biz.NewAdminManageUsecase(logs, logger, nil)
	failure := biz.NewAdminManageUsecase(&auditWriteFailure{logs}, logger, nil)
	export, _ := salesOrderExportRPCFixture(t, biz.PermissionSalesOrderRead)
	ctx := workflowJSONRPCAdminContext()
	export.adminManageUC = success
	if result := salesOrderExportRPCCall(t, export, ctx, "", nil); result.Code != errcode.OK.Code {
		t.Fatalf("export: %d", result.Code)
	}
	file := &stubAttachmentJSONRPCRepo{current: &biz.BusinessAttachment{ID: 71, OwnerType: biz.BusinessAttachmentOwnerSalesOrder, OwnerID: 7,
		FileName: "sensitive-name.pdf", MimeType: "application/pdf", FileSize: 5, SHA256: testAttachmentProofSHA256, Content: []byte("proof")}}
	download := newAttachmentJSONRPCTestDispatcher(t, file, workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionSalesOrderRead))
	download.adminManageUC = success
	read := func(code int32) {
		t.Helper()
		_, res, err := download.handleBusinessAttachment(ctx, "download_attachment", "read", mustJSONRPCStruct(t, map[string]any{"id": 71}))
		if err != nil || res.Code != code || (code != errcode.OK.Code && res.Data != nil) {
			t.Fatalf("read: %v %d", err, res.Code)
		}
	}
	read(errcode.OK.Code)
	if len(logs.auditLogs) != 2 || logs.auditLogs[0].EventKey != biz.AuditSalesExport || logs.auditLogs[1].EventKey != biz.AuditAttachmentDownload {
		t.Fatal("read audit mismatch")
	}
	raw, _ := json.Marshal(logs.auditLogs)
	for _, word := range []string{"private-fixture", "SO-EXPORT", "sensitive-name", "proof", "base64", "filter", "object_key"} {
		if strings.Contains(string(raw), word) {
			t.Fatalf("unexpected %s", word)
		}
	}
	export.adminManageUC = failure
	if res := salesOrderExportRPCCall(t, export, ctx, "", nil); res.Code != errcode.Internal.Code || res.Data != nil {
		t.Fatal("unrecorded export escaped")
	}
	download.adminManageUC = failure
	read(errcode.Internal.Code)
	if len(logs.auditLogs) != 2 {
		t.Fatal("failed delivery produced success record")
	}
}

func TestAdminAuditDocumentAccessAndPayload(t *testing.T) {
	dispatcher, ctx := documentedRPCFixture(t, "admin.audit_logs")
	for _, tc := range []struct {
		params map[string]any
		code   int32
	}{
		{map[string]any{"source": "business"}, errcode.PermissionDenied.Code},
		{map[string]any{"source": "business", "target_type": "finance_payment", "document_id": 1}, errcode.PermissionDenied.Code},
		{map[string]any{"document_id": 1}, errcode.InvalidParam.Code},
		{map[string]any{"source": "business", "document_id": 0}, errcode.InvalidParam.Code},
		{map[string]any{"risk_level": "unknown"}, errcode.InvalidParam.Code},
		{map[string]any{"risk_level": "warning", "actor_key": "员工甲"}, errcode.OK.Code},
	} {
		_, res, err := dispatcher.handleAdmin(ctx, "audit_logs", "audit", mustJSONRPCStruct(t, tc.params))
		if err != nil || res.Code != tc.code {
			t.Fatalf("%v code %d err %v", tc.params, res.Code, err)
		}
	}
	safe := auditViewPayload(biz.RuntimeAuditEvent{Source: "business", Payload: map[string]any{"target": map[string]any{"id": 42, "key": "SO-01", "account_ref": "secret"}, "request_id": "secret", "line_ids": []int{2}, "from_status": "draft", "to_status": "submitted", "reason": "原因", "raw": "secret"}})
	raw, _ := json.Marshal(safe)
	if strings.Contains(string(raw), "secret") || strings.Contains(string(raw), "line_ids") || safe["to_status"] != "submitted" {
		t.Fatal("wrong exposure")
	}
}

func documentHistoryFixture(t *testing.T) (*jsonrpcDispatcher, *memAdminManageRepoForData) {
	t.Helper()
	admin := workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionSalesOrderRead)
	d := newSalesOrderJSONRPCTestData(t, &stubSalesOrderJSONRPCRepo{}, admin)
	repo := newMemAdminManageRepoForData()
	repo.admins[admin.ID] = admin
	d.adminManageUC = biz.NewAdminManageUsecase(repo, log.NewStdLogger(io.Discard), nil)
	repo.auditLogs = []biz.RuntimeAuditEvent{
		{ID: 1, EventType: "sales_order", EventKey: "activate", Source: biz.BusinessAuditSource, CreatedAt: time.Unix(1792394182, 0),
			Payload: map[string]any{"actor": map[string]any{"display_name": "模拟业务员", "id": 7, "username": "private-account"}, "target": map[string]any{"type": "sales_order", "id": 71, "key": "SO-DEMO-71"}, "origin": "transition", "from_status": "submitted", "to_status": "active", "reason": "", "line_ids": []int{987}, "private": "private-evidence"}},
		{ID: 2, EventType: "admin_control_plane", EventKey: "admin_user.disabled.set", Source: "admin_manage"},
	}
	return d, repo
}

func TestDocumentHistoryIsSingleDocumentWithoutSystemAccess(t *testing.T) {
	d, repo := documentHistoryFixture(t)
	ctx := workflowJSONRPCAdminContext()
	call := func(method string, pm map[string]any, want int32) map[string]any {
		t.Helper()
		_, res, err := d.handleAdmin(ctx, method, "history", mustJSONRPCStruct(t, pm))
		if err != nil || res.Code != want || want != 0 && res.Data != nil {
			t.Fatalf("method=%s params=%v code=%d err=%v", method, pm, res.Code, err)
		}
		return res.Data.AsMap()
	}
	call("audit_logs", map[string]any{}, errcode.PermissionDenied.Code)
	for _, pm := range []map[string]any{
		{}, {"document_type": "sales_order"}, {"document_type": "role", "document_id": 1},
		{"document_type": "sales_order", "document_id": 0}, {"document_type": "sales_order", "document_id": 1.5},
		{"document_type": "sales_order", "document_id": 71, "source": "admin_manage"},
		{"document_type": "sales_order", "document_id": 71, "offset": -1},
		{"document_type": "sales_order", "document_id": 71, "keyword": "other"},
	} {
		call("list_document_history", pm, errcode.InvalidParam.Code)
	}
	call("list_document_history", map[string]any{"document_type": "finance_payment", "document_id": 71}, errcode.PermissionDenied.Code)
	out := call("list_document_history", map[string]any{"document_type": "sales_order", "document_id": 71}, errcode.OK.Code)
	f := repo.lastAuditFilter
	if f.Source != biz.BusinessAuditSource || f.DocumentID != 71 || f.TargetType != "sales_order" || len(f.Access.Types) != 1 || f.Access.Types[0] != "sales_order" || f.Access.ConfigCustomer != "" || f.Access.SalesLines || f.Limit != 10 {
		t.Fatalf("scope=%+v", f)
	}
	raw, _ := json.Marshal(out)
	for _, secret := range []string{"private", "actor_key", "line_ids", "target_key", "admin_manage", "risk_level"} {
		if strings.Contains(string(raw), secret) {
			t.Fatalf("document history exposed %q", secret)
		}
	}
	call("list_document_history", map[string]any{"document_type": "sales_order", "document_id": 71, "offset": 10}, errcode.OK.Code)
	if repo.lastAuditFilter.Offset != 10 {
		t.Fatal("page offset was ignored")
	}
}
