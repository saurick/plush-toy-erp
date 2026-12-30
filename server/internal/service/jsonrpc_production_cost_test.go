package service

import (
	"server/internal/biz"
	"server/internal/errcode"
	"testing"
	"time"

	"github.com/shopspring/decimal"
)

func TestProductionCostFinanceAccessAndHistory(t *testing.T) {
	d, product, unit, bom := newProductionOrderJSONRPCTestData(t, biz.PermissionPMCPlanRead, biz.PermissionPMCPlanCreate, biz.PermissionPMCPlanUpdate)
	ctx := workflowJSONRPCAdminContext()
	call := func(method string, params map[string]any, code int32) map[string]any {
		t.Helper()
		_, res, err := d.handleProductionOrder(ctx, method, "cost-readback", mustJSONRPCStruct(t, params))
		if err != nil || res == nil || res.Code != code {
			t.Fatalf("%s got %v %v want %d", method, res, err, code)
		}
		if res.Data == nil {
			return nil
		}
		return res.Data.AsMap()
	}
	params := customerConfigPublishParams(t)
	for _, m := range []string{"production", "outsourcing_orders"} {
		params = customerConfigPublishParamsWithRevisionAndModuleState(t, params, "production-cost-test", m, "enabled")
	}
	activateOperationalFactTestCustomerConfig(t, d, params)
	created := call("create_production_order", productionOrderCreateParams(product, unit, bom, "cost-test-create"), errcode.OK.Code)
	order := created["production_order"].(map[string]any)
	id := order["id"]
	released := call("release_production_order", map[string]any{"production_order_id": id, "expected_version": order["version"], "idempotency_key": "cost-release"}, errcode.OK.Code)
	line := released["production_order_items"].([]any)[0].(map[string]any)
	period := time.Now().In(time.FixedZone("CST", 28800)).Format("2006-01")
	in := map[string]any{"period": period, "production_order_id": id, "input": map[string]any{"closing": "0", "labor": "0", "overhead": "0", "plan": "0"}}
	call("get_production_cost_basis", in, errcode.PermissionDenied.Code)
	call("get_production_bom_impact", map[string]any{"production_order_item_id": line["id"], "from_id": bom, "to_id": bom}, errcode.PermissionDenied.Code)
	var finance, boss, warehouse *biz.AdminUser
	for _, r := range biz.BuiltinRoles() {
		if r.Key == biz.FinanceRoleKey {
			finance = workflowJSONRPCAdmin([]string{r.Key}, r.Permissions...)
		}
		if r.Key == biz.BossRoleKey {
			boss = workflowJSONRPCAdmin([]string{r.Key}, r.Permissions...)
		}
		if r.Key == biz.WarehouseRoleKey {
			warehouse = workflowJSONRPCAdmin([]string{r.Key}, r.Permissions...)
		}
	}
	for role, admin := range map[string]*biz.AdminUser{
		biz.FinanceRoleKey:   finance,
		biz.BossRoleKey:      boss,
		biz.WarehouseRoleKey: warehouse,
	} {
		if admin == nil {
			t.Fatalf("missing built-in role %s", role)
		}
		paths := map[string]string{}
		for _, menu := range biz.AdminVisibleMenus(admin) {
			paths[menu.Key] = menu.Path
		}
		if role == biz.WarehouseRoleKey {
			if paths["production-monthly-cost"] != "" || paths["production-progress"] != "/erp/production/progress" {
				t.Fatal("warehouse should use production records without cost access")
			}
		} else if paths["production-monthly-cost"] != "/erp/production/monthly-cost" {
			t.Fatalf("%s cannot open monthly cost", role)
		}
	}
	d.adminReader = stubAdminAccountReader{admin: finance}
	logs := newMemAdminManageRepoForData()
	d.adminManageUC = biz.NewAdminManageUsecase(&allWarehouseScopeAdminRepo{memAdminManageRepoForData: logs}, nil, nil)
	preview := call("get_production_cost_basis", in, errcode.OK.Code)["reviews"].([]any)[0].(map[string]any)
	if len(logs.auditLogs) != 1 || logs.auditLogs[0].EventKey != biz.AuditProductionCost {
		t.Fatal("sensitive cost access not audited")
	}
	impactInput := map[string]any{"production_order_item_id": line["id"], "from_id": bom, "to_id": bom}
	call("get_production_bom_impact", impactInput, errcode.PermissionDenied.Code)
	readback := map[string]any{"period": period}
	// 分开试算与保存参数，确保越权测试不会被无效请求误判为权限拦截。
	previewInput := map[string]any{"production_order_id": id, "period": period, "input": in["input"]}
	in["expected_revision"] = float64(0)
	in["basis"] = preview["basis"]
	in["idempotency_key"] = "cost-review-1"
	call("save_production_cost_review", in, errcode.OK.Code)
	call("save_production_cost_review", in, errcode.OK.Code)
	d.adminReader = stubAdminAccountReader{admin: boss}
	call("get_production_cost_basis", previewInput, errcode.OK.Code)
	call("save_production_cost_review", in, errcode.PermissionDenied.Code)
	history := call("list_production_cost_reviews", map[string]any{"period": period}, errcode.OK.Code)
	if len(history["reviews"].([]any)) != 1 {
		t.Fatal("expected single immutable revision")
	}
	impact := call("get_production_bom_impact", impactInput, errcode.OK.Code)
	if len(impact["orders"].([]any)) != 1 || len(impact["lines"].([]any)) != 1 {
		t.Fatal("missing work order or BOM parts")
	}
	d.adminManageUC = biz.NewAdminManageUsecase(logs, nil, nil)
	call("list_production_cost_reviews", readback, errcode.PermissionDenied.Code)

	denyCosts := func() {
		t.Helper()
		call("get_production_cost_basis", previewInput, errcode.PermissionDenied.Code)
		call("save_production_cost_review", in, errcode.PermissionDenied.Code)
		call("list_production_cost_reviews", readback, errcode.PermissionDenied.Code)
	}
	// 单仓财务不可读取全仓成本，即使重放本人已保存的请求也须先查权限。
	d.adminReader = stubAdminAccountReader{admin: finance}
	d.adminManageUC = biz.NewAdminManageUsecase(&receiptWarehouseScopeAdminRepo{
		memAdminManageRepoForData: logs,
		scope:                     biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: []int{1}},
	}, nil, nil)
	denyCosts()
	// 即便仓库覆盖全部库位，也只能核对生产原记录，不能访问成本或保存说明。
	d.adminReader = stubAdminAccountReader{admin: warehouse}
	d.adminManageUC = newAllWarehouseScopeAdminUsecase()
	denyCosts()
	call("get_production_order", map[string]any{"production_order_id": id}, errcode.OK.Code)
	call("get_production_order", map[string]any{"production_order_id": id, "include_material_review": true}, errcode.PermissionDenied.Code)
	call("get_production_bom_impact", impactInput, errcode.PermissionDenied.Code)
}

func TestProductionCostCorrectionWireEvidence(t *testing.T) {
	amount := decimal.NewFromInt(20)
	result := okData(map[string]any{"reviews": productionCostMaps([]biz.ProductionCost{{
		RemovedMaterials: []string{"旧材料 · A"},
		Rows:             []biz.CostMaterial{{PriorPeriod: "2026-01", Amount: &amount, Returned: decimal.NewFromInt(-2), Documents: []string{"ISS-1", "RET-2"}}},
	}})})
	if result.Data == nil {
		t.Fatal("cost result not serializable")
	}
	review := result.Data.AsMap()["reviews"].([]any)[0].(map[string]any)
	row := review["rows"].([]any)[0].(map[string]any)
	if row["prior_period"] != "2026-01" || row["amount"] != "20" || row["returned"] != "-2" || row["documents"].([]any)[0] != "ISS-1" || row["documents"].([]any)[1] != "RET-2" || review["removed_materials"].([]any)[0] != "旧材料 · A" {
		t.Fatalf("correction basis lost %+v", review)
	}
}
