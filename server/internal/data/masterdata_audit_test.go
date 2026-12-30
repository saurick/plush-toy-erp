package data

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/hook"
	"server/internal/data/model/ent/runtimeauditevent"
	pkglogger "server/pkg/logger"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

func masterAuditContext(t *testing.T) context.Context {
	return biz.WithCurrentAdmin(pkglogger.WithRequestID(t.Context(), "master-request"), &biz.AdminUser{ID: 23, Username: "private-operator"})
}

func masterAuditEvent(t *testing.T, c *ent.Client, key string) (map[string]any, map[string]any) {
	t.Helper()
	rows := c.RuntimeAuditEvent.Query().Where(runtimeauditevent.Source(biz.MasterAuditSource), runtimeauditevent.EventKey(key)).AllX(t.Context())
	if len(rows) != 1 {
		t.Fatalf("%s: expected one event, got %d", key, len(rows))
	}
	raw := rows[0].Payload
	for _, secret := range []string{"private", "13800001234", "13900001234", "source_snapshot", "913301", "password"} {
		if strings.Contains(raw, secret) {
			t.Fatalf("%s leaked private content", key)
		}
	}
	var p map[string]any
	if len(raw) > 32768 || json.Unmarshal([]byte(raw), &p) != nil || p["request_id"] != "master-request" || p["actor"].(map[string]any)["id"] != float64(23) {
		t.Fatalf("invalid audit %s", key)
	}
	return p["before"].(map[string]any), p["after"].(map[string]any)
}

func TestMasterAuditCommercialFields(t *testing.T) {
	ctx := masterAuditContext(t)
	data, c := openInventoryRepoTestData(t, "master_audit")
	uc := biz.NewMasterDataUsecase(NewMasterDataRepo(data, log.NewStdLogger(io.Discard)))
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	customer := &biz.CustomerMutation{Code: "C-A", Name: "客户甲", DefaultDeliveryPhone: new("13800001234"), DefaultDeliveryAddress: new("private-address"), DefaultDeliveryRecipient: new("private-recipient"), DefaultPaymentTermDays: new(0)}
	saved, err := uc.SaveCustomerWithContacts(ctx, 0, customer, nil)
	must(err)
	id := saved.Customer.ID
	_, created := masterAuditEvent(t, c, "customer.created")
	if created["default_payment_term_days"] != float64(0) || created["default_delivery_phone"] != "****1234" {
		t.Fatal("zero or masked phone lost")
	}
	customer.Name = " 客户甲 "
	customer.Note = new("private-note")
	_, err = uc.UpdateCustomer(ctx, id, customer)
	must(err)
	customer.DefaultDeliveryPhone = new("13900001234")
	customer.DefaultDeliveryAddress = nil
	_, err = uc.SaveCustomerWithContacts(ctx, id, customer, nil)
	must(err)
	before, after := masterAuditEvent(t, c, "customer.updated")
	if len(after) != 2 || before["default_delivery_phone"] == after["default_delivery_phone"] || before["default_delivery_address"] == nil || after["default_delivery_address"] != nil {
		t.Fatal("same suffix or explicit clear was lost")
	}
	customer.DefaultPaymentTermDays = new(30)
	_, err = uc.UpdateCustomer(ctx, id, customer)
	must(err)
	before, after = masterAuditEvent(t, c, "customer.terms_changed")
	if before["default_payment_term_days"] != float64(0) || after["default_payment_term_days"] != float64(30) {
		t.Fatal("term change mismatch")
	}
	supplier := &biz.SupplierMutation{Code: "S-A", Name: "供应商甲", Address: new("private-supplier"), TaxNo: new("91330123456789")}
	sup, err := uc.CreateSupplier(ctx, supplier)
	must(err)
	supplier.DefaultInvoiceRequired = new(false)
	supplier.DefaultPaymentTermDays = 45
	_, err = uc.SaveSupplierWithContacts(ctx, sup.ID, supplier, nil)
	must(err)
	_, err = uc.UpdateSupplier(ctx, sup.ID, supplier)
	must(err)
	masterAuditEvent(t, c, "supplier.created")
	before, after = masterAuditEvent(t, c, "supplier.terms_changed")
	if after["default_invoice_required"] != false || before["default_payment_term_days"] != float64(0) || after["default_payment_term_days"] != float64(45) {
		t.Fatal("supplier terms mismatch")
	}
	unit := createTestUnit(t, ctx, c, "UNIT-A")
	material := &biz.MaterialMutation{Code: "M-A", Name: "材料甲", DefaultUnitID: unit.ID, Color: new("蓝")}
	mat, err := uc.CreateMaterial(ctx, material)
	must(err)
	material.Color = new("红")
	material.SupplierID = &sup.ID
	for range 2 {
		_, err = uc.UpdateMaterial(ctx, mat.ID, material)
		must(err)
	}
	masterAuditEvent(t, c, "material.created")
	before, after = masterAuditEvent(t, c, "material.updated")
	if before["color"] != "蓝" || after["color"] != "红" || after["supplier_id"] != float64(sup.ID) {
		t.Fatal("material mismatch")
	}
	product := &biz.ProductMutation{Code: "P-A", Name: "产品甲", DefaultUnitID: unit.ID}
	prod, err := uc.CreateProduct(ctx, product)
	must(err)
	product.UnitNetWeightG = new(decimal.RequireFromString("13.25"))
	product.HSCode = new("950300")
	for range 2 {
		_, err = uc.UpdateProduct(ctx, prod.ID, product)
		must(err)
	}
	masterAuditEvent(t, c, "product.created")
	_, after = masterAuditEvent(t, c, "product.updated")
	if after["unit_net_weight_g"] != "13.25" || after["hs_code"] != "950300" {
		t.Fatal("product weight or customs code lost")
	}
	sku := &biz.ProductSKUMutation{ProductID: prod.ID, SKUCode: "SKU-A"}
	variant, err := uc.CreateProductSKU(ctx, sku)
	must(err)
	sku.Size = new("S")
	_, err = uc.UpdateProductSKU(ctx, variant.ID, sku)
	must(err)
	masterAuditEvent(t, c, "product_sku.created")
	masterAuditEvent(t, c, "product_sku.updated")
	for range 2 {
		_, err = uc.SetCustomerActive(ctx, id, false)
		must(err)
		_, err = uc.SetSupplierActive(ctx, sup.ID, false)
		must(err)
		_, err = uc.SetMaterialActive(ctx, mat.ID, false)
		must(err)
		_, err = uc.SetProductSKUActive(ctx, variant.ID, false)
		must(err)
		_, err = uc.SetProductActive(ctx, prod.ID, false)
		must(err)
	}
	for _, kind := range []string{"customer", "supplier", "material", "product", "product_sku"} {
		before, after = masterAuditEvent(t, c, kind+".status_changed")
		if before["is_active"] != true || after["is_active"] != false || len(after) != 1 {
			t.Fatal("status delta mismatch")
		}
	}
	if c.RuntimeAuditEvent.Query().CountX(ctx) != 16 {
		t.Fatal("redundant audit")
	}
	c.RuntimeAuditEvent.Use(hook.FixedError(errors.New("audit unavailable")))
	if _, err = uc.SetCustomerActive(ctx, id, true); err == nil || c.Customer.GetX(ctx, id).IsActive {
		t.Fatal("missing rollback for status")
	}
	product.Name = "不应保存"
	if _, err = uc.UpdateProduct(ctx, prod.ID, product); err == nil || c.Product.GetX(ctx, prod.ID).Name != prod.Name {
		t.Fatal("missing rollback for product")
	}
}

func TestMasterAuditBOM(t *testing.T) {
	ctx := masterAuditContext(t)
	data, c := openInventoryRepoTestData(t, "bom_audit")
	f := createInventoryTestFixtures(t, ctx, c)
	uc := biz.NewBOMUsecase(NewInventoryRepo(data, log.NewStdLogger(io.Discard)))
	line := biz.BOMItemUpdate{MaterialID: f.materialID, UnitID: f.unitID, Quantity: decimal.NewFromInt(1)}
	draft := saveBOMDraftFixture(t, ctx, uc, f.productID, &biz.BOMItemSaveMutation{BOMItemUpdate: line})
	_, after := masterAuditEvent(t, c, "bom.created")
	if after["item_count"] != float64(1) || after["version"] != "V1" {
		t.Fatal("BOM creation")
	}
	save := func(items ...*biz.BOMItemSaveMutation) {
		t.Helper()
		updated, err := uc.SaveBOMWithItems(ctx, draft.Header.ID, &biz.BOMVersionMutation{ProductID: f.productID, ExpectedVersion: draft.Header.EditVersion}, items)
		if err != nil {
			t.Fatal(err)
		}
		draft = updated
	}
	item := &biz.BOMItemSaveMutation{ID: draft.Items[0].ID, BOMItemUpdate: line}
	save(item)
	item.Quantity = decimal.NewFromInt(2)
	item.LossRate = decimal.RequireFromString("0.1")
	save(item)
	before, after := masterAuditEvent(t, c, "bom.updated")
	if !strings.Contains(before["item_changes"].(string), "用量 1") || !strings.Contains(after["item_changes"].(string), "用量 2，损耗率 0.1") {
		t.Fatal("missing line delta")
	}
	if _, err := uc.ActivateBOMVersion(ctx, draft.Header.ID); err != nil {
		t.Fatal(err)
	}
	before, after = masterAuditEvent(t, c, "bom.activated")
	if before["status"] != "DRAFT" || after["status"] != "ACTIVE" {
		t.Fatal("activation evidence")
	}
	copied, err := uc.CopyBOMVersion(ctx, draft.Header.ID, &biz.BOMHeaderCreate{ProductID: f.productID})
	if err != nil {
		t.Fatal(err)
	}
	_, after = masterAuditEvent(t, c, "bom.copied")
	if after["copied_from"] != "V1" || after["version"] != "V2" {
		t.Fatal("copy source missing")
	}
	if _, err := uc.ActivateBOMVersion(ctx, copied.Header.ID); err != nil {
		t.Fatal(err)
	}
	before, after = masterAuditEvent(t, c, "bom.archived")
	if before["status"] != "ACTIVE" || after["status"] != "ARCHIVED" {
		t.Fatal("implicit archival missing")
	}
	for range 2 {
		if _, err := uc.ArchiveBOMVersion(ctx, copied.Header.ID); err != nil {
			t.Fatal(err)
		}
	}
	if c.RuntimeAuditEvent.Query().Where(runtimeauditevent.EventKey("bom.archived")).CountX(ctx) != 2 {
		t.Fatal("archive replay duplicated")
	}
	large := make([]*ent.BOMItem, 1000)
	snapshot := map[string]any{"private": strings.Repeat("X", 50000)}
	for i := range large {
		large[i] = &ent.BOMItem{ID: i + 1, MaterialID: i + 1, Quantity: decimal.NewFromInt(5), UnitID: 1, SourceSnapshot: snapshot}
	}
	left, right := bomLineChanges(large[:1], large[1:])
	if !strings.Contains(left, "物料 #1，") || !strings.Contains(right, "物料 #2，") || !strings.Contains(right, "另有 992 行变更") || strings.Contains(right, "物料 #9，") {
		t.Fatal("line delta not bounded")
	}
	header := &ent.BOMHeader{ID: 100, ProductID: f.productID, Version: "V100"}
	if err := auditBOMSave(ctx, c, nil, header, nil, large); err != nil {
		t.Fatal(err)
	}
	raw := c.RuntimeAuditEvent.Query().Order(ent.Desc(runtimeauditevent.FieldID)).FirstX(ctx).Payload
	if len(raw) >= 32768 || strings.Contains(raw, "private") || strings.Contains(raw, "source_snapshot") {
		t.Fatal("snapshot leaked or overflow")
	}
	c.RuntimeAuditEvent.Use(hook.FixedError(errors.New("audit unavailable")))
	if _, err := uc.ActivateBOMVersion(ctx, draft.Header.ID); err == nil || c.BOMHeader.GetX(ctx, draft.Header.ID).Status != "ARCHIVED" {
		t.Fatal("activation audit failure must roll back")
	}
}

func TestMasterAuditFocusPagination(t *testing.T) {
	f := newAdminManageAtomicFixture(t)
	ctx := f.ctx
	for i, k := range []string{biz.AuditLoginFailure, "auth.login_failed", biz.AuditPermissionDenied, biz.AuditLoginSuccess, biz.AuditTemplatePDF, biz.AuditProductionCost, "role.navigation.set", "workflow_task.break_glass", "customer_config.activate", "customer.updated", "payment_method.update", "bom.activated", "admin_user.profile.set"} {
		source := "admin_manage"
		if k == biz.AuditTemplatePDF || k == biz.AuditProductionCost {
			source = "sensitive_access"
		}
		f.client.RuntimeAuditEvent.Create().SetEventKey(k).SetEventType("focus").SetSource(source).SetCreatedAt(time.Unix(100+int64(i), 0)).SetPayload(`{"target":{"key":"sample"}}`).SaveX(ctx)
	}
	f.client.RuntimeAuditEvent.Create().SetSource("business").SetEventType("sales_order").SetEventKey("customer.updated").SaveX(ctx)
	for _, tc := range []struct {
		focus  string
		total  int
		second string
	}{
		{biz.AuditFocusSecurity, 3, "auth.login_failed"}, {biz.AuditFocusExports, 2, biz.AuditTemplatePDF}, {biz.AuditFocusPrivilege, 3, "workflow_task.break_glass"}, {biz.AuditFocusMaster, 3, "payment_method.update"},
	} {
		res, err := f.repo.ListRuntimeAuditEvents(ctx, biz.RuntimeAuditEventListFilter{Focus: tc.focus, Access: allAuditAccess(), Limit: 1, Offset: 1})
		if err != nil || res.Total != tc.total || len(res.Events) != 1 || res.Events[0].EventKey != tc.second {
			t.Fatalf("%s total %d events %v err %v", tc.focus, res.Total, res.Events, err)
		}
	}
	res, err := f.repo.ListRuntimeAuditEvents(ctx, biz.RuntimeAuditEventListFilter{Focus: biz.AuditFocusMaster, Keyword: "sample", RiskLevel: "warning", CreatedFrom: time.Unix(111, 0), CreatedTo: time.Unix(112, 0)})
	if err != nil || res.Total != 1 || res.Events[0].EventKey != "bom.activated" {
		t.Fatalf("combined filters: %+v %v", res, err)
	}
	if _, err := f.repo.ListRuntimeAuditEvents(ctx, biz.RuntimeAuditEventListFilter{Focus: "unknown"}); !errors.Is(err, biz.ErrBadParam) {
		t.Fatal("unknown focus accepted")
	}
}
