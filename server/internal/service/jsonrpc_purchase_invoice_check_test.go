package service

import (
	"github.com/go-kratos/kratos/v2/log"
	"io"
	"server/internal/biz"
	"server/internal/errcode"
	"testing"
)

func TestPurchaseInvoiceCheckAccess(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	repo := &sourceModuleQualityRepo{}
	d := &jsonrpcDispatcher{adminManageUC: newAllWarehouseScopeAdminUsecase(), log: log.NewHelper(log.NewStdLogger(io.Discard)), inventoryUC: biz.NewInventoryUsecase(repo), customerConfigUC: sourceModuleGateCustomerConfig(nil)}
	all := []string{biz.PermissionFinanceInvoiceRead, biz.PermissionPurchaseOrderRead, biz.PermissionPurchaseReceiptRead, biz.PermissionFinancePayableRead, biz.PermissionFinanceInvoiceConfirm}
	for idx := range all {
		perms := append([]string{}, all[:idx]...)
		perms = append(perms, all[idx+1:]...)
		d.adminReader = stubAdminAccountReader{admin: workflowJSONRPCAdmin([]string{biz.WarehouseRoleKey}, perms...)}
		if denied := d.purchaseInvoiceAccess(ctx, "save_purchase_invoice_check"); denied == nil || denied.Code != errcode.PermissionDenied.Code {
			t.Fatalf("missing %s got %v", all[idx], denied)
		}
	}
	if _, ok := purchaseInvoiceAllocationFromParams(map[string]any{"invoice_no": "A", "receipt_item_id": float64(1), "quantity": "1", "unit_price": "2", "amount": 2}, 0); ok {
		t.Fatal("numeric amount must use a decimal string")
	}
}
