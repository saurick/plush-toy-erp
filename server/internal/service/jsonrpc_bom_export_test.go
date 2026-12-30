package service

import (
	"context"
	"io"
	"strings"
	"testing"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

type bomUsageTestRepo struct {
	biz.BOMRepo
	snapshot biz.BOMUsageExport
	filter   biz.BOMHeaderFilter
	calls    int
}

func (r *bomUsageTestRepo) ExportBOMUsage(_ context.Context, filter biz.BOMHeaderFilter) (*biz.BOMUsageExport, error) {
	r.filter = filter
	r.calls++
	return &r.snapshot, nil
}

func bomUsageFixture(t *testing.T) (*jsonrpcDispatcher, *bomUsageTestRepo) {
	t.Helper()
	one := 1
	r := &bomUsageTestRepo{snapshot: biz.BOMUsageExport{
		Headers:   []*biz.BOMHeader{{ID: 1, ProductID: 1, Version: "V1", EditVersion: 1, Status: biz.BOMStatusDraft, ItemCount: &one}},
		Items:     []*biz.BOMItem{{ID: 1, BOMHeaderID: 1, MaterialID: 1, UnitID: 1, Quantity: decimal.RequireFromString("2.5"), LossRate: decimal.Zero, SourceSnapshot: map[string]any{"raw": "private"}}},
		Products:  []*biz.Product{{ID: 1, Code: "P1", Name: "样品"}},
		Materials: []*biz.Material{{ID: 1, Code: "M1", Name: "面料"}},
		Units:     []*biz.Unit{{ID: 1, Code: "m", Name: "米"}},
	}}
	d := newBOMJSONRPCTestData(t, nil, workflowJSONRPCAdmin([]string{biz.EngineeringRoleKey}, biz.PermissionBOMRead, biz.PermissionProductRead, biz.PermissionMaterialRead))
	d.adminManageUC = newAllWarehouseScopeAdminUsecase()
	d.bomUC = biz.NewBOMUsecase(r)
	return d, r
}

func TestBOMUsageExport(t *testing.T) {
	d, repo := bomUsageFixture(t)
	logger := log.NewStdLogger(io.Discard)
	logs := newMemAdminManageRepoForData()
	d.adminManageUC = biz.NewAdminManageUsecase(logs, logger, nil)
	const key = "bom.export_bom_usage"
	call := func(params map[string]any, code int32) {
		t.Helper()
		result := documentedRPCCall(t, d, workflowJSONRPCAdminContext(), key, params)
		if result.Code != code || (code != 0 && result.Data != nil) {
			t.Fatalf("code %d want %d, data=%v", result.Code, code, result.Data != nil)
		}
		if code == 0 && (result.Data == nil || strings.Contains(result.Data.String(), "source_snapshot")) {
			t.Fatal("unexpected projection")
		}
	}
	admin := d.adminReader
	for _, pair := range [][]string{{biz.PermissionBOMRead, biz.PermissionProductRead}, {biz.PermissionBOMRead, biz.PermissionMaterialRead}, {biz.PermissionProductRead, biz.PermissionMaterialRead}} {
		d.adminReader = stubAdminAccountReader{admin: workflowJSONRPCAdmin(nil, pair...)}
		call(nil, errcode.PermissionDenied.Code)
	}
	if len(logs.auditLogs) != 3 {
		t.Fatalf("expected three denials, got %d events", len(logs.auditLogs))
	}
	for _, event := range logs.auditLogs {
		if event.Source != biz.SecurityAuditSource || event.EventKey != biz.AuditPermissionDenied || event.Payload["record_count"] != nil {
			t.Fatal("denied export must record only a permission denial")
		}
	}
	d.adminReader = admin
	for _, params := range []map[string]any{{"limit": 1}, {"offset": 0}, {"status": "invalid"}, {"product_id": 0}, {"product_id": 1.5}, {"keyword": 42}, {"status": "ARCHIVED", "lifecycle_scope": "current"}} {
		call(params, errcode.InvalidParam.Code)
	}
	if repo.calls != 0 {
		t.Fatal("invalid request reached data layer")
	}
	call(map[string]any{"keyword": " P1 ", "product_id": 1, "status": "draft", "lifecycle_scope": "all"}, 0)
	if repo.filter.ProductID != 1 || repo.filter.Keyword != "P1" || repo.filter.Status != biz.BOMStatusDraft || repo.filter.LifecycleScope != "all" {
		t.Fatalf("filter %+v", repo.filter)
	}
	if len(logs.auditLogs) != 4 || logs.auditLogs[3].EventKey != biz.AuditBOMUsageExport || logs.auditLogs[3].Payload["record_count"] != 1 {
		t.Fatal("missing export audit")
	}
	releases := []func(){}
	for i := 0; i < biz.WorkbookExportConcurrency; i++ {
		_, release, err := d.bomUC.BeginBOMUsageExport(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		releases = append(releases, release)
	}
	call(nil, errcode.SalesOrderExportBusy.Code)
	for _, release := range releases {
		release()
	}
	if repo.calls != 1 {
		t.Fatal("busy export reached data layer")
	}
	headers := repo.snapshot.Headers
	repo.snapshot.Headers = make([]*biz.BOMHeader, biz.WorkbookExportMaxRows+1)
	call(nil, errcode.BOMUsageExportLimit.Code)
	repo.snapshot.Headers = headers
	saved := repo.snapshot.Items
	repo.snapshot.Items = make([]*biz.BOMItem, biz.WorkbookExportMaxRows+1)
	call(nil, errcode.BOMUsageExportLimit.Code)
	repo.snapshot.Items = saved
	note := strings.Repeat("<", biz.WorkbookExportMaxBytes/6+1)
	saved[0].Note = &note
	call(nil, errcode.BOMUsageExportLimit.Code)
	saved[0].Note = nil
	d.adminManageUC = biz.NewAdminManageUsecase(&auditWriteFailure{logs}, logger, nil)
	call(nil, errcode.Internal.Code)
	if len(logs.auditLogs) != 4 {
		t.Fatal("failed export recorded success")
	}
}
