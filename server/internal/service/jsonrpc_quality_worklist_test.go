package service

import (
	"io"
	"slices"
	"testing"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/go-kratos/kratos/v2/log"
)

func TestQualityWorklistSourceAccess(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	repo := &sourceModuleQualityRepo{}
	d := &jsonrpcDispatcher{
		adminManageUC:    newAllWarehouseScopeAdminUsecase(),
		log:              log.NewHelper(log.NewStdLogger(io.Discard)),
		adminReader:      stubAdminAccountReader{admin: &biz.AdminUser{ID: 1, Username: "root", IsSuperAdmin: true}},
		inventoryUC:      biz.NewInventoryUsecase(repo),
		customerConfigUC: sourceModuleGateCustomerConfig(map[string]string{"shipments": "disabled"}),
	}
	groups, res := d.qualityWorklistGroups(ctx)
	if res != nil || slices.Contains(groups, biz.QualityInspectionTypeFinishedGoods) || !slices.Contains(groups, biz.QualityGroupProcess) {
		t.Fatalf("invalid scope %v %v", groups, res)
	}
	for _, tc := range []struct {
		group string
		code  int32
	}{{biz.QualityInspectionTypeFinishedGoods, errcode.PermissionDenied.Code}, {biz.QualityGroupAll, 0}} {
		_, result, err := d.handleQuality(ctx, "list_quality_worklist", "quality", mustJSONRPCStruct(t, map[string]any{"inspection_group": tc.group}))
		if err != nil || result == nil || result.Code != tc.code {
			t.Fatalf("%s: %v %v", tc.group, result, err)
		}
	}
	if repo.listCalls != 1 {
		t.Fatal(repo.listCalls)
	}
}
