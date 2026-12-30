package biz

import (
	"context"
	"errors"
	"slices"
)

const (
	BusinessAuditSource     = "business"
	SecurityAuditSource     = "security"
	AuditLoginSuccess       = "auth.login_success"
	AuditLoginFailure       = "auth.login_failure"
	AuditPermissionDenied   = "auth.permission_denied"
	AuditAttachmentDownload = "attachment.download"
	AuditBOMUsageExport     = "bom.export_usage"
	AuditFinanceMonthReview = "finance.month_review"
	AuditProductionCost     = "production_order.cost_review"
	AuditSalesExport        = "sales_order.export"
)

type DocumentAuditAccess struct {
	ConfigCustomer                                string
	Finance                                       FinanceFactAccessScope
	Types                                         []string
	QualitySources                                []string
	Warehouses                                    WarehouseDataScope
	SalesLines, Prices, Inventory, PurchaseOrders bool
}

type auditDocument struct {
	key, label                    string
	permissions, modules, actions []string
}

var auditDocuments = []auditDocument{
	{"sales_order", "销售订单", []string{PermissionSalesOrderRead}, []string{"sales_orders"}, []string{"submit", "activate", "reject", "cancel", "close", "short_close", "request_date", "confirm_date", "end_date"}},
	{"purchase_order", "采购订单", []string{PermissionPurchaseOrderRead}, []string{"purchase_orders"}, []string{"generate", "submit", "approve", "reject", "cancel", "close", "short_close", PurchaseOrderActionCompleteTerms, PurchaseOrderActionUpdateDelivery}},
	{"outsourcing_order", "委外订单", []string{PermissionOutsourcingOrderRead}, []string{"outsourcing_orders"}, []string{"submit", "confirm", "cancel", "close", "short_close"}},
	{"production_order", "生产订单", []string{PermissionPMCPlanRead, PermissionProductionWIPRead}, []string{"production_orders"}, []string{"release", "adjust_plan", "replan_submit", "replan_approve", "replan_reject", "replan_withdraw", "close", "cancel"}},
	{"production_rework", "按量返工", []string{PermissionProductionFactRead}, []string{"production"}, []string{"handover", "post", "cancel"}},
	{"purchase_receipt", "采购收货单", []string{PermissionPurchaseReceiptRead, PermissionWarehouseInboundRead}, []string{"purchase_receipts"}, []string{"post", "receive_more", "cancel"}},
	{"shipment", "出货单", []string{PermissionShipmentRead}, []string{"shipments"}, []string{"finance_release", "finance_reject", "ship", "cancel"}},
	{"finance_payment", "收付款单", []string{PermissionFinancePaymentRead}, []string{"finance", "finance_payments"}, []string{"approve", "reject", "post", "reverse", "cancel"}},
	{"inventory_operation", "人工库存调整单", []string{PermissionWarehouseAdjustmentCreate, PermissionWarehouseAdjustmentApprove}, []string{"inventory"}, []string{"submit", "approve", "reject", "post", "cancel"}},
	{"quality_inspection", "质检单", []string{PermissionQualityInspectionRead}, []string{"quality_inspections"}, []string{"submit", "pass", "concession", "fail", "cancel", "correct"}},
	{"production_exception_decision", "生产异常决定", []string{PermissionPMCRiskRead, PermissionProductionFactRead, PermissionProductionExceptionSubmit, PermissionProductionOverIssueSubmit, PermissionProductionExceptionApprove}, []string{"production", "quality_inspections"}, []string{"submit", "approve", "reject", "execute", "reverse", "cancel"}},
	{"engineering_material_request", "工程用料申请", []string{PermissionEngineeringMaterialRead}, []string{"sales_orders", "material_bom", "purchase_orders"}, []string{"submit", "boss_approve", "finance_approve", "boss_reject", "finance_reject_request"}},
}

var documentActions = map[string]auditAction{
	"generate": {"审批生成采购订单", "warning"}, "submit": {"提交", "normal"}, "activate": {"订单生效", "warning"}, "approve": {"批准", "warning"}, "reject": {"审批退回", "warning"},
	"cancel": {"取消", "high"}, "close": {"正常关闭", "normal"}, "short_close": {"提前关闭", "high"},
	"request_date": {"申请余量改期", "normal"}, "confirm_date": {"确认余量改期", "warning"}, "end_date": {"结束改期申请", "normal"},
	PurchaseOrderActionCompleteTerms: {"补齐价格与交期", "high"}, PurchaseOrderActionUpdateDelivery: {"维护采购交期", "warning"},
	"replan_submit": {"申请在制变更", "normal"}, "replan_approve": {"批准在制变更", "warning"}, "replan_reject": {"驳回在制变更", "warning"}, "replan_withdraw": {"撤回在制变更", "normal"}, "handover": {"核对返工实物", "normal"},
	"confirm": {"确认", "normal"}, "release": {"发布", "normal"}, "adjust_plan": {"调整计划", "warning"},
	"post": {"过账", "high"}, "receive_more": {"继续入库", "high"}, "reverse": {"冲正或撤销", "high"},
	"finance_release": {"财务放行", "warning"}, "finance_reject": {"财务退回放行", "warning"}, "ship": {"实际出货", "high"},
	"concession": {"让步接收", "warning"}, "pass": {"判定合格", "normal"}, "fail": {"判定不合格", "warning"}, "correct": {"发起重新检验", "warning"},
	"execute": {"执行决定", "high"}, "boss_approve": {"老板审核通过", "warning"}, "finance_approve": {"财务审核通过", "warning"},
	"boss_reject": {"老板退回", "warning"}, "finance_reject_request": {"财务审核退回", "warning"},
}

func DocumentAuditActionAllowed(kind, action string) bool {
	for _, doc := range auditDocuments {
		if doc.key == kind {
			return slices.Contains(doc.actions, action)
		}
	}
	return false
}

func DocumentAuditLabel(kind string) string {
	for _, doc := range auditDocuments {
		if doc.key == kind {
			return doc.label
		}
	}
	return ""
}

func (a DocumentAuditAccess) Options() []any {
	out := []any{}
	for _, doc := range auditDocuments {
		if !slices.Contains(a.Types, doc.key) {
			continue
		}
		options := []any{}
		for _, key := range doc.actions {
			if (!a.SalesLines && (key == "request_date" || key == "confirm_date" || key == "end_date")) || (!a.Prices && key == PurchaseOrderActionCompleteTerms) {
				continue
			}
			options = append(options, map[string]any{"value": key, "label": documentAuditAction(doc.key, key).label})
		}
		out = append(out, map[string]any{"value": doc.key, "label": doc.label, "actions": options})
	}
	return out
}

// Explain a restricted section from the permission and action alone. Do not
// disclose whether any related rows exist, their identifiers or their count.
func (a DocumentAuditAccess) restrictedReferenceLabel(kind, action string) string {
	switch kind {
	case "quality_inspection":
		if !a.Inventory {
			return "库存批次变化"
		}
	case "purchase_receipt", "inventory_operation", "shipment":
		if !a.Inventory && (action == "post" || action == "receive_more" || action == "ship" || action == "cancel") {
			return "关联库存流水"
		}
	case "finance_payment":
		if a.Finance.Empty() && (action == "post" || action == "reverse") {
			return "关联核销"
		}
	case "engineering_material_request":
		if !a.PurchaseOrders && action == "finance_approve" {
			return "关联采购订单"
		}
	}
	return ""
}

// Use one active revision for the entire list, including export and counts.
func (uc *CustomerConfigUsecase) DocumentAuditScope(ctx context.Context, customer string, admin *AdminUser, permissions []string, scope WarehouseDataScope) (DocumentAuditAccess, error) {
	keys := PermissionKeySet(permissions)
	if !PermissionSetHasAny(keys, PermissionSystemAuditRead) {
		return DocumentAuditAccess{}, ErrForbidden
	}
	access, err := uc.documentReadScope(ctx, customer, admin, permissions, scope)
	if err == nil && PermissionSetHasAny(keys, PermissionCustomerConfigRead) {
		access.ConfigCustomer = customer
	}
	return access, err
}

// DocumentHistoryFilter keeps a document reader inside one type and one ID.
// No caller-provided source, keyword or audit scope enters this query.
func (uc *CustomerConfigUsecase) DocumentHistoryFilter(ctx context.Context, customer string, admin *AdminUser, permissions []string, scope WarehouseDataScope, kind string, id, offset int) (RuntimeAuditEventListFilter, error) {
	if id <= 0 || offset < 0 || DocumentAuditLabel(kind) == "" {
		return RuntimeAuditEventListFilter{}, ErrBadParam
	}
	if admin == nil || !admin.IsActive() || !admin.IsEmployee() {
		return RuntimeAuditEventListFilter{}, ErrForbidden
	}
	access, err := uc.documentReadScope(ctx, customer, admin, permissions, scope)
	if err != nil {
		return RuntimeAuditEventListFilter{}, err
	}
	if !slices.Contains(access.Types, kind) {
		return RuntimeAuditEventListFilter{}, ErrForbidden
	}
	access.Types = []string{kind}
	return RuntimeAuditEventListFilter{Source: BusinessAuditSource, TargetType: kind, DocumentID: id, Access: access, Limit: 10, Offset: offset}, nil
}

func (uc *CustomerConfigUsecase) documentReadScope(ctx context.Context, customer string, admin *AdminUser, permissions []string, scope WarehouseDataScope) (DocumentAuditAccess, error) {
	var access DocumentAuditAccess
	keys := PermissionKeySet(permissions)
	if !slices.ContainsFunc(auditDocuments, func(doc auditDocument) bool { return PermissionSetHasAny(keys, doc.permissions...) }) {
		return access, nil
	}
	active, err := uc.repo.GetActiveCustomerConfigRevision(ctx, customer)
	if errors.Is(err, ErrCustomerConfigNotFound) {
		return access, nil
	}
	if err != nil {
		return access, err
	}
	if admin == nil || !admin.IsActive() {
		return access, ErrForbidden
	}
	actions, err := uc.actionEntitlementsAtRevision(ctx, customer, admin, active.Revision, PermissionKeySet(effectiveActionKeys(admin)))
	if err != nil {
		return access, err
	}
	allowed := PermissionKeySet(actions)
	for key := range keys {
		definition, ok := PermissionDefinitionByKey(key)
		if (!ok || definition.Class == PermissionClassBusiness) && !PermissionSetHasAny(allowed, key) {
			delete(keys, key)
		}
	}
	modules, err := uc.repo.ListDeploymentModuleStates(ctx, customer, active.Revision)
	if err != nil {
		return access, err
	}
	readable := func(keys ...string) bool {
		return ensureCustomerConfigModuleKeysInStates(keys, modules, []string{"enabled", "read_only"}) == nil
	}
	access.Warehouses = NormalizeWarehouseDataScope(scope)
	if PermissionSetHasAny(keys, PermissionFieldFinanceSettlementRead) {
		access.Finance = FinanceFactReadAccessScope(sortedPermissionKeys(keys))
	}
	access.Inventory = PermissionSetHasAny(keys, PermissionWarehouseInventoryRead) && readable("inventory")
	access.SalesLines = PermissionSetHasAny(keys, PermissionSalesOrderItemRead)
	access.Prices = PermissionSetHasAny(keys, PermissionFieldProcurementCommercialRead)
	for _, doc := range auditDocuments {
		if !PermissionSetHasAny(keys, doc.permissions...) || !readable(doc.modules...) {
			continue
		}
		switch doc.key {
		case "purchase_order":
			access.PurchaseOrders = true
		case "engineering_material_request", "inventory_operation", "production_exception_decision":
			if ensureCustomerConfigModuleKeysInStates(doc.modules, modules, []string{"enabled"}) != nil {
				continue
			}
			if doc.key == "engineering_material_request" && !PermissionSetHasAny(keys, PermissionSalesOrderRead) {
				continue
			}
		case "quality_inspection":
			for _, rule := range []struct{ source, condition, module string }{
				{QualityInspectionSourcePurchaseReceipt, SourceReadConditionQualityPurchase, "purchase_receipts"},
				{QualityInspectionSourceOutsourcingFact, SourceReadConditionQualityOutsourcing, "outsourcing_orders"},
				{QualityInspectionSourceShipment, SourceReadConditionQualityShipment, "shipments"},
				{QualityInspectionSourceProductionWIP, SourceReadConditionQualityWIP, "production_orders"},
			} {
				required, ok := SourceActionReadPermissions("quality", "get_quality_inspection", rule.condition)
				if ok && PermissionSetHasAll(keys, required...) && readable(rule.module) {
					access.QualitySources = append(access.QualitySources, rule.source)
				}
			}
			if len(access.QualitySources) == 0 {
				continue
			}
		}
		if (doc.key == "inventory_operation" || doc.key == "purchase_receipt" || doc.key == "production_rework") && access.Warehouses.Mode == DataScopeModeNone {
			continue
		}
		access.Types = append(access.Types, doc.key)
	}
	return access, nil
}

func AuditRiskKeys(risk string) []string {
	var keys []string
	for _, catalog := range []map[string]auditAction{auditActions, documentActions} {
		for k, v := range catalog {
			if v.risk == risk {
				keys = append(keys, k)
			}
		}
	}
	slices.Sort(keys)
	return keys
}

func documentAuditAction(kind, key string) auditAction {
	action := documentActions[key]
	switch {
	case key == "cancel" && (kind == "sales_order" || kind == "purchase_order"):
		action.label = "手工取消"
	case key == "post" && kind == "production_rework":
		action.label = "确认返工扣回"
	case key == "close" && kind == "production_order":
		action.label = "关闭"
	case key == "reject" && kind == "production_exception_decision":
		action.label = "拒绝"
	case key == "reverse" && kind == "production_exception_decision":
		action.label = "撤销执行或额度"
	case key == "reverse" && kind == "finance_payment":
		action.label = "冲正收付款"
	}
	return action
}

// RecordSensitiveRead runs after authorization, content validation and size
// limits. It records the server result, not delivery to the user's device.
func (uc *AdminManageUsecase) RecordSensitiveRead(ctx context.Context, admin *AdminUser, read SensitiveRead) error {
	action, id, count := read.Action, read.ID, read.Count
	if uc == nil || uc.repo == nil || admin == nil || !admin.IsActive() || !admin.IsEmployee() || admin.ID <= 0 {
		return ErrForbidden
	}
	target := map[string]any{}
	actor := map[string]any{"id": admin.ID}
	after := read.after
	switch action {
	case AuditListExport, AuditOperationalListExport:
		if after == nil || read.targetType == "" || after["row_count"] != count {
			return ErrBadParam
		}
		target["type"], target["name"] = read.targetType, read.label
	case AuditTemplatePDF:
		if read.PDFBytes <= 0 || count != 1 || !AdminHasPermission(admin, PermissionERPPrintTemplateRead) {
			return ErrForbidden
		}
		if _, known := TemplatePDFModule(read.TemplateKey); !known {
			return ErrBadParam
		}
		target["type"], target["name"] = "print_template", "模板 PDF"
		after = map[string]any{"template_key": read.TemplateKey, "pdf_bytes": read.PDFBytes}
	case AuditAttachmentDownload:
		if id <= 0 || count != 1 {
			return ErrBadParam
		}
		target["type"] = "attachment"
		target["name"] = "附件原件"
	case AuditBOMUsageExport:
		if id != 0 || count < 0 {
			return ErrBadParam
		}
		target["type"] = "bom_usage_export"
		target["name"] = "BOM 用料明细"
	case AuditFinanceMonthReview:
		if id != 0 || count < 0 {
			return ErrBadParam
		}
		target["type"] = "finance_month_review"
		target["name"] = "月末核对记录"
	case AuditProductionCost:
		if id < 0 || count < 0 {
			return ErrBadParam
		}
		target["type"] = "production_order"
		target["name"] = "工单成本与毛利"
	case AuditSalesExport:
		if id < 0 || count < 0 {
			return ErrBadParam
		}
		target["type"] = "sales_order_export"
		target["name"] = "销售订单导出"
	default:
		return ErrBadParam
	}
	if id > 0 {
		target["id"] = id
	}
	payload := map[string]any{"actor": actor, "target": target, "record_count": count}
	if after != nil {
		payload["after"] = after
	} else {
		actor["username"], actor["display_name"] = admin.Username, admin.DisplayName
	}
	return uc.repo.RecordRuntimeAuditEvent(ctx, &RuntimeAuditEventCreate{Source: "sensitive_access", EventType: "sensitive_read", EventKey: action, Payload: payload})
}
