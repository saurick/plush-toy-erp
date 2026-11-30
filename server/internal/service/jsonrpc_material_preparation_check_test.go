package service

import (
	"context"
	"encoding/json"
	"os"
	"testing"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/shopspring/decimal"
)

type materialPreparationRPCRepo struct {
	*stubPurchaseOrderJSONRPCRepo
	query biz.MaterialPreparationQuery
	calls int
}

func (r *materialPreparationRPCRepo) GetMaterialPreparationCheck(_ context.Context, q biz.MaterialPreparationQuery) (*biz.MaterialPreparationCheck, error) {
	r.query = q
	r.calls++
	item := &biz.MaterialPreparationItem{
		ID: 71, MaterialID: 81, MaterialCode: "MAT-PREP-RPC", MaterialName: "短毛绒面料",
		UnitID: 91, UnitName: "米", RequiredQuantity: decimal.NewFromInt(120), OrderedQuantity: decimal.NewFromInt(120),
		PurchaseOrders: []biz.EngineeringMaterialPurchaseOrder{{ID: 41, PurchaseOrderNo: "PO-PREP-RPC", SupplierID: 42, SupplierName: "模拟材料厂"}},
	}
	result := &biz.MaterialPreparationCheck{
		RequestID: q.RequestID, SalesOrderID: 31, OrderNo: "SO-PREP-RPC", Total: 1, Limit: q.Limit, Offset: q.Offset,
		ReceiptsReadable: q.ReadReceipts, InspectionReadable: q.ReadInspections, InventoryScope: biz.DataScopeModeNone,
		Items: []*biz.MaterialPreparationItem{item},
	}
	if q.ReadReceipts {
		inbound, missing, date := decimal.NewFromInt(80), decimal.NewFromInt(20), "2026-12-01"
		item.InboundQuantity, item.NotReceivedQuantity, item.NextExpectedArrivalDate = &inbound, &missing, &date
	}
	if q.ReadInspections {
		pending := decimal.NewFromInt(20)
		item.PendingInspectionQuantity = &pending
	}
	if q.ReadInventory {
		issuable := decimal.NewFromInt(72)
		item.IssuableQuantity = &issuable
		result.InventoryScope = q.WarehouseScope.Mode
	}
	return result, nil
}

func TestRPCDocumentedMaterialPreparation(t *testing.T) {
	const key = "purchase_order.get_material_preparation_check"
	raw, err := os.ReadFile("../../cmd/public-contracts/testdata/rpc_examples.json")
	if err != nil {
		t.Fatal(err)
	}
	var examples map[string]documentedRPCExample
	if err := json.Unmarshal(raw, &examples); err != nil {
		t.Fatal(err)
	}
	example := examples[key]
	if example.Verify == nil || example.Verify.Test != "TestRPCDocumentedMaterialPreparation" || example.Verify.Case != key {
		t.Fatal("material preparation example is not registered")
	}
	base := []string{biz.PermissionEngineeringMaterialRead, biz.PermissionSalesOrderRead, biz.PermissionPurchaseOrderRead}
	t.Run(key, func(t *testing.T) {
		t.Run("documented", func(t *testing.T) {
			repo := &materialPreparationRPCRepo{stubPurchaseOrderJSONRPCRepo: newStubPurchaseOrderJSONRPCRepo()}
			full := append(append([]string(nil), base...), biz.PermissionPurchaseReceiptRead, biz.PermissionQualityInspectionRead, biz.PermissionWarehouseInventoryRead)
			d := newPurchaseOrderJSONRPCTestData(t, repo.stubPurchaseOrderJSONRPCRepo, workflowJSONRPCAdmin([]string{biz.FinanceRoleKey}, full...))
			d.purchaseOrderUC = biz.NewPurchaseOrderUsecase(repo)
			d.adminManageUC = newAllWarehouseScopeAdminUsecase()
			_, result, err := d.handlePurchaseOrder(workflowJSONRPCAdminContext(), "get_material_preparation_check", "check", mustJSONRPCStruct(t, example.Params))
			if err != nil || result.Code != errcode.OK.Code || result.Message != example.Message {
				t.Fatalf("documented response = %#v, err = %v", result, err)
			}
			if err := documentedRPCProjection(example.Data, result.Data.AsMap(), "result.data"); err != nil {
				t.Fatal(err)
			}
		})
		for _, tc := range []struct {
			name        string
			permissions []string
			params      map[string]any
			code        int32
		}{
			{"missing_engineering", base[1:], example.Params, errcode.PermissionDenied.Code},
			{"missing_sales", []string{base[0], base[2]}, example.Params, errcode.PermissionDenied.Code},
			{"missing_purchase", base[:2], example.Params, errcode.PermissionDenied.Code},
			{"invalid_request", base, map[string]any{"request_id": 0}, errcode.InvalidParam.Code},
			{"limited_data", base, example.Params, errcode.OK.Code},
		} {
			t.Run(tc.name, func(t *testing.T) {
				repo := &materialPreparationRPCRepo{stubPurchaseOrderJSONRPCRepo: newStubPurchaseOrderJSONRPCRepo()}
				d := newPurchaseOrderJSONRPCTestData(t, repo.stubPurchaseOrderJSONRPCRepo, workflowJSONRPCAdmin([]string{biz.FinanceRoleKey}, tc.permissions...))
				d.purchaseOrderUC = biz.NewPurchaseOrderUsecase(repo)
				d.adminManageUC = newAllWarehouseScopeAdminUsecase()
				_, result, err := d.handlePurchaseOrder(workflowJSONRPCAdminContext(), "get_material_preparation_check", "check", mustJSONRPCStruct(t, tc.params))
				if err != nil || result.Code != tc.code {
					t.Fatalf("response = %#v, error = %v", result, err)
				}
				if tc.code == errcode.OK.Code {
					if repo.calls != 1 || repo.query.ReadReceipts || repo.query.ReadInspections || repo.query.ReadInventory {
						t.Fatalf("ungranted scope read: %+v", repo.query)
					}
				} else if repo.calls != 0 {
					t.Fatal("invalid request reached the repository")
				}
			})
		}
	})
}
