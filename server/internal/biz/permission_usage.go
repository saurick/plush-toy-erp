package biz

// PermissionBackendMethod identifies a protected JSON-RPC operation. The
// registry is explanatory metadata; handlers remain the authorization boundary.
type PermissionBackendMethod struct {
	Domain string
	Method string
}

// PermissionUsageSurface describes one business-facing place affected by a
// permission. Ordinary inputs inherit their form's create/update permission and
// are intentionally not registered one by one.
type PermissionUsageSurface struct {
	PageKey        string
	PageLabel      string
	PagePath       string
	SectionKey     string
	SectionLabel   string
	ControlKey     string
	ControlLabel   string
	ControlType    string
	Effect         string
	BackendMethods []PermissionBackendMethod
	RequiredAny    []string
	RequiredAll    []string
	Conditions     []string
}

// PermissionUsage is a read-only explanation of where one permission is used.
// BackendOnly means the permission has no product page entry.
type PermissionUsage struct {
	PermissionKey string
	Surfaces      []PermissionUsageSurface
	BackendOnly   bool
}

const (
	permissionControlPage        = "page"
	permissionControlButton      = "button"
	permissionControlForm        = "form"
	permissionControlSwitch      = "switch"
	permissionControlSection     = "section"
	permissionControlMobileEntry = "mobile_entry"
	permissionControlBackend     = "backend_action"
)

var (
	businessUsageConditions = []string{"仍受客户模块状态、业务状态和数据归属限制"}
	workflowUsageConditions = []string{"仍受任务状态、责任岗位、当前处理人和责任池限制"}
	systemUsageConditions   = []string{"仍受超级管理员保护和账号生命周期规则限制"}
	mobileUsageConditions   = []string{"进入后仍只显示当前岗位或指派给本人的任务"}
	debugUsageConditions    = []string{"仅限明确开启的本地开发环境，其他环境拒绝"}
)

var builtinPermissionUsages = buildBuiltinPermissionUsages()

// BuiltinPermissionUsages returns a defensive copy in permission-definition
// order. Static tests keep this registry exhaustive.
func BuiltinPermissionUsages() []PermissionUsage {
	out := make([]PermissionUsage, 0, len(builtinPermissions))
	for _, definition := range builtinPermissions {
		if usage, ok := builtinPermissionUsages[definition.Key]; ok {
			out = append(out, clonePermissionUsage(usage))
		}
	}
	return out
}

func PermissionUsageFor(permissionKey string) (PermissionUsage, bool) {
	usage, ok := builtinPermissionUsages[permissionKey]
	if !ok {
		return PermissionUsage{}, false
	}
	return clonePermissionUsage(usage), true
}

func clonePermissionUsage(input PermissionUsage) PermissionUsage {
	out := input
	out.Surfaces = make([]PermissionUsageSurface, len(input.Surfaces))
	for i, surface := range input.Surfaces {
		out.Surfaces[i] = surface
		out.Surfaces[i].BackendMethods = append([]PermissionBackendMethod(nil), surface.BackendMethods...)
		out.Surfaces[i].RequiredAny = append([]string(nil), surface.RequiredAny...)
		out.Surfaces[i].RequiredAll = append([]string(nil), surface.RequiredAll...)
		out.Surfaces[i].Conditions = append([]string(nil), surface.Conditions...)
	}
	return out
}

func permissionMethods(domain string, methods ...string) []PermissionBackendMethod {
	out := make([]PermissionBackendMethod, 0, len(methods))
	for _, method := range methods {
		out = append(out, PermissionBackendMethod{Domain: domain, Method: method})
	}
	return out
}

func menuPermissionSurface(
	menuKey string,
	sectionKey string,
	sectionLabel string,
	controlKey string,
	controlLabel string,
	controlType string,
	effect string,
	backendMethods []PermissionBackendMethod,
	conditions []string,
) PermissionUsageSurface {
	for _, menu := range builtinAdminMenus {
		if menu.Key != menuKey {
			continue
		}
		return PermissionUsageSurface{
			PageKey:        menu.Key,
			PageLabel:      menu.Label,
			PagePath:       menu.Path,
			SectionKey:     sectionKey,
			SectionLabel:   sectionLabel,
			ControlKey:     controlKey,
			ControlLabel:   controlLabel,
			ControlType:    controlType,
			Effect:         effect,
			BackendMethods: append([]PermissionBackendMethod(nil), backendMethods...),
			RequiredAny:    append([]string(nil), menu.RequiredAny...),
			RequiredAll:    append([]string(nil), menu.RequiredAll...),
			Conditions:     append([]string(nil), conditions...),
		}
	}
	panic("permission usage references unknown menu: " + menuKey)
}

func explicitPermissionSurface(
	pageKey string,
	pageLabel string,
	pagePath string,
	sectionKey string,
	sectionLabel string,
	controlKey string,
	controlLabel string,
	controlType string,
	effect string,
	backendMethods []PermissionBackendMethod,
	requiredAny []string,
	requiredAll []string,
	conditions []string,
) PermissionUsageSurface {
	return PermissionUsageSurface{
		PageKey:        pageKey,
		PageLabel:      pageLabel,
		PagePath:       pagePath,
		SectionKey:     sectionKey,
		SectionLabel:   sectionLabel,
		ControlKey:     controlKey,
		ControlLabel:   controlLabel,
		ControlType:    controlType,
		Effect:         effect,
		BackendMethods: append([]PermissionBackendMethod(nil), backendMethods...),
		RequiredAny:    append([]string(nil), requiredAny...),
		RequiredAll:    append([]string(nil), requiredAll...),
		Conditions:     append([]string(nil), conditions...),
	}
}

func buildBuiltinPermissionUsages() map[string]PermissionUsage {
	out := make(map[string]PermissionUsage, len(builtinPermissions))
	add := func(permissionKey string, surfaces ...PermissionUsageSurface) {
		if _, exists := out[permissionKey]; exists {
			panic("duplicate permission usage: " + permissionKey)
		}
		out[permissionKey] = PermissionUsage{PermissionKey: permissionKey, Surfaces: surfaces}
	}
	addBackend := func(permissionKey string, methods []PermissionBackendMethod, conditions []string) {
		add(permissionKey, PermissionUsageSurface{
			ControlKey:     permissionKey,
			ControlLabel:   "后端受控动作",
			ControlType:    permissionControlBackend,
			Effect:         "允许调用受保护的后端动作",
			BackendMethods: append([]PermissionBackendMethod(nil), methods...),
			Conditions:     append([]string(nil), conditions...),
		})
		usage := out[permissionKey]
		usage.BackendOnly = true
		out[permissionKey] = usage
	}
	addMenu := func(
		permissionKey string,
		menuKey string,
		sectionKey string,
		sectionLabel string,
		controlKey string,
		controlLabel string,
		controlType string,
		effect string,
		methods []PermissionBackendMethod,
		conditions []string,
	) {
		add(permissionKey, menuPermissionSurface(menuKey, sectionKey, sectionLabel, controlKey, controlLabel, controlType, effect, methods, conditions))
	}
	addCRUD := func(
		readKey string,
		createKey string,
		updateKey string,
		disableKey string,
		menuKey string,
		sectionKey string,
		sectionLabel string,
		subject string,
		domain string,
		readMethods []string,
		createMethods []string,
		updateMethods []string,
		disableMethods []string,
	) {
		addMenu(readKey, menuKey, sectionKey, sectionLabel, sectionKey+"-content", subject+"页面和内容", permissionControlPage, "允许进入并查看", permissionMethods(domain, readMethods...), businessUsageConditions)
		addMenu(createKey, menuKey, sectionKey, sectionLabel, sectionKey+"-create", "新建"+subject, permissionControlButton, "显示并允许创建", permissionMethods(domain, createMethods...), businessUsageConditions)
		addMenu(updateKey, menuKey, sectionKey, sectionLabel, sectionKey+"-update", "编辑"+subject+"及表单", permissionControlForm, "显示并允许编辑", permissionMethods(domain, updateMethods...), businessUsageConditions)
		addMenu(disableKey, menuKey, sectionKey, sectionLabel, sectionKey+"-status", "启用或停用"+subject, permissionControlSwitch, "显示并允许切换状态", permissionMethods(domain, disableMethods...), businessUsageConditions)
	}

	// System control plane.
	add(PermissionSystemUserRead,
		menuPermissionSurface("permission-center", "admin-accounts", "管理员账号", "admin-account-list", "管理员账号列表", permissionControlPage, "允许进入并查看", permissionMethods("admin", "list", "list_partners"), systemUsageConditions),
		menuPermissionSurface("permission-center", "approval-responsibility", "审批责任", "approval-member-users", "可选具名员工", permissionControlSection, "允许读取可配置的员工候选", permissionMethods("admin", "list"), systemUsageConditions),
	)
	addMenu(PermissionSystemUserCreate, "permission-center", "admin-accounts", "管理员账号", "create-admin", "创建管理员", permissionControlButton, "显示并允许创建", permissionMethods("admin", "create", "create_partner"), systemUsageConditions)
	addMenu(PermissionSystemUserUpdate, "permission-center", "admin-accounts", "管理员账号", "edit-admin-profile", "修改员工姓名、登录手机号和重置密码", permissionControlForm, "显示并允许修改", permissionMethods("admin", "set_profile", "reset_password"), systemUsageConditions)
	addMenu(PermissionSystemUserRoleAssign, "permission-center", "admin-accounts", "管理员账号", "assign-admin-roles", "分配业务角色", permissionControlForm, "显示并允许分配可委派角色", permissionMethods("admin", "set_roles"), systemUsageConditions)
	addMenu(PermissionSystemUserDisable, "permission-center", "admin-accounts", "管理员账号", "set-admin-disabled", "临时停用或恢复账号", permissionControlSwitch, "显示并允许切换账号状态", permissionMethods("admin", "set_disabled"), systemUsageConditions)
	addMenu(PermissionSystemUserRevoke, "permission-center", "admin-accounts", "管理员账号", "revoke-admin", "离职注销账号", permissionControlButton, "显示并允许正式注销", permissionMethods("admin", "revoke"), systemUsageConditions)
	add(PermissionSystemRoleRead,
		menuPermissionSurface("permission-center", "role-templates", "角色模板", "role-list", "岗位角色列表", permissionControlPage, "允许进入并查看", permissionMethods("admin", "rbac_options"), systemUsageConditions),
		menuPermissionSurface("permission-center", "approval-responsibility", "审批责任", "approval-member-roles", "可选业务岗位", permissionControlSection, "允许读取可配置的岗位候选", permissionMethods("admin", "rbac_options"), systemUsageConditions),
	)
	add(PermissionSystemRolePermissionManage,
		menuPermissionSurface("permission-center", "role-templates", "角色模板", "save-role-settings", "保存岗位设置", permissionControlButton, "一次保存可委派业务权限、数据范围和菜单布局", permissionMethods("admin", "set_role_settings"), systemUsageConditions),
	)
	add(PermissionSystemPermissionRead,
		menuPermissionSurface("permission-center", "role-templates", "角色模板", "permission-list", "功能权限和权限地图", permissionControlPage, "允许进入并查看", permissionMethods("admin", "rbac_options"), systemUsageConditions),
		menuPermissionSurface("permission-center", "approval-responsibility", "审批责任", "approval-member-permissions", "岗位能力边界", permissionControlSection, "允许核对岗位权限上限", permissionMethods("admin", "rbac_options"), systemUsageConditions),
	)
	addMenu(PermissionSystemAuditRead, "system-audit-logs", "audit-events", "审计事件", "audit-event-list", "审计日志列表", permissionControlPage, "允许进入并查看", permissionMethods("admin", "audit_logs"), systemUsageConditions)

	// Customer configuration control plane.
	addMenu(PermissionCustomerConfigRead, "permission-center", "approval-responsibility", "审批责任", "approval-settings-page", "审批责任与有效资格预览", permissionControlPage, "允许进入并查看", permissionMethods("customer_config", "get_approval_settings", "preview_approval_settings", "validate_customer_config", "get_effective_session", "explain_module_status", "explain_process_definition"), []string{"仍受部署固定客户和 active revision 边界限制"})
	addBackend(PermissionCustomerConfigPublish, permissionMethods("customer_config", "publish_customer_config", "publish_approval_settings", "apply_approval_settings"), []string{"仍受配置校验、发布版本状态和禁止自我扩权限制"})
	addBackend(PermissionCustomerConfigActivate, permissionMethods("customer_config", "activate_customer_config", "apply_approval_settings"), []string{"仍受发布版本状态和部署客户边界限制"})
	addBackend(PermissionCustomerConfigRollback, permissionMethods("customer_config", "rollback_customer_config"), []string{"仍受可回滚 revision 和部署客户边界限制"})
	addBackend(PermissionProcessRuntimeRecover, permissionMethods("customer_config", "recover_compensated_process_domain_command", "resume_blocked_process_node"), []string{"允许恢复已补偿异常命令，或在排除阻塞后恢复非领域命令节点；领域命令不得直接重放"})

	// Shared ERP entries.
	riskTasks := menuPermissionSurface("task-board", "task-actions", "协同任务", "risk-tasks", "风险任务", permissionControlSection, "允许查看岗位和监督范围内的风险任务", permissionMethods("workflow", "get_workbench"), workflowUsageConditions)
	add(PermissionERPWorkbenchRead,
		riskTasks,
		menuPermissionSurface("global-dashboard", "role-workbench", "业务汇总", "dashboard-content", "业务汇总内容", permissionControlPage, "允许进入并查看", nil, businessUsageConditions),
		menuPermissionSurface("global-dashboard", "workbench-summary", "业务汇总", "workbench-summary-list", "按来源权限查看汇总", permissionControlSection, "允许查看", permissionMethods("sales_order", "list_sales_order_summary", "list_sales_order_summary_filter_options", "list_engineering_material_requests"), businessUsageConditions),
	)
	add(PermissionERPBusinessDashboardRead,
		menuPermissionSurface("business-dashboard", "business-overview", "交付进度", "business-dashboard-content", "交付进度内容", permissionControlPage, "允许进入并查看", permissionMethods("business", "list_progress", "list_progress_owner_options", "get_progress", "list_progress_tasks"), businessUsageConditions),
		menuPermissionSurface("global-dashboard", "business-statistics", "经营统计", "business-statistics-content", "交付汇总与应收账龄", permissionControlSection, "按来源与字段权限查看", permissionMethods("business", "get_delivery_statistics", "list_delivery_statistics_sources", "get_receivable_statistics", "list_receivable_statistics_sources"), businessUsageConditions),
	)
	addMenu(PermissionERPPrintTemplateRead, "print-center", "print-templates", "打印模板", "print-template-list", "模板打印中心", permissionControlPage, "允许进入并查看", nil, businessUsageConditions)
	addBackend(PermissionERPBusinessChainDebugRead, permissionMethods("debug", "capabilities", "config"), debugUsageConditions)
	addBackend(PermissionFieldPartyPrivateRead, nil, []string{"服务端返回客户、供应商和联系人资料时保留电话、地址、税号及账户等隐私字段；缺失时统一脱敏"})
	addBackend(PermissionFieldSalesCommercialRead, nil, []string{"服务端返回销售单据、出货来源和打印数据时保留销售价格与金额；缺失时统一脱敏"})
	addBackend(PermissionFieldProcurementCommercialRead, nil, []string{"服务端返回采购、委外、入库来源和打印数据时保留采购价格与金额；缺失时统一脱敏"})
	addBackend(PermissionFieldFinanceSettlementRead, nil, []string{"服务端返回应收、应付、发票、对账和收付款数据时保留结算金额及账户字段；缺失时统一脱敏"})

	// Master data. Method names are explicit; no permission suffix inference is used.
	paymentMethodSurfaces := make([]PermissionUsageSurface, 0, 4)
	paymentMethodDeleteSurfaces := make([]PermissionUsageSurface, 0, 4)
	for _, menuKey := range []string{"customers", "suppliers", "sales-orders", "accessories-purchase"} {
		paymentMethodSurfaces = append(paymentMethodSurfaces, menuPermissionSurface(menuKey, "payment-conditions", "付款条件", "manage-payment-methods", "维护付款方式", permissionControlButton, "允许新增、改名和启停", permissionMethods("masterdata", "list_payment_method_options", "create_payment_method", "update_payment_method"), []string{"公司共用选项；不修改档案、订单快照或付款周期"}))
		paymentMethodDeleteSurfaces = append(paymentMethodDeleteSurfaces, menuPermissionSurface(menuKey, "payment-conditions", "付款条件", "delete-payment-method", "删除未使用付款方式", permissionControlButton, "允许删除未使用项", permissionMethods("masterdata", "delete_payment_method"), []string{"同时需要维护付款方式权限；默认岗位不授予；已使用或存在业务引用的选项不可删除"}))
	}
	add(PermissionPaymentMethodManage, paymentMethodSurfaces...)
	add(PermissionPaymentMethodDelete, paymentMethodDeleteSurfaces...)
	addCRUD(PermissionCustomerRead, PermissionCustomerCreate, PermissionCustomerUpdate, PermissionCustomerDisable, "customers", "customers", "客户档案", "客户", "masterdata", []string{"get_customer", "list_customers"}, []string{"create_customer", "save_customer_with_contacts"}, []string{"update_customer", "save_customer_with_contacts"}, []string{"set_customer_active"})
	addCRUD(PermissionSupplierRead, PermissionSupplierCreate, PermissionSupplierUpdate, PermissionSupplierDisable, "suppliers", "suppliers", "供应商与加工厂", "供应商", "masterdata", []string{"get_supplier", "list_suppliers"}, []string{"create_supplier", "save_supplier_with_contacts"}, []string{"update_supplier", "save_supplier_with_contacts"}, []string{"set_supplier_active"})
	materialMediaReads := permissionMethods("attachment", "list_material_image_references", "list_attachments", "download_attachment")
	add(PermissionMaterialRead,
		menuPermissionSurface("materials", "materials", "材料档案", "materials-content", "材料页面和内容", permissionControlPage, "允许进入并查看", permissionMethods("masterdata", "get_material", "list_materials", "list_material_warehouses"), businessUsageConditions),
		menuPermissionSurface("materials", "material-media", "图片与附件", "view-material-media", "查看材料参考图和附件", permissionControlSection, "允许查看当前材料的资料", materialMediaReads, businessUsageConditions),
		menuPermissionSurface("inventory", "material-media", "材料资料", "view-inventory-material-media", "查看材料参考图和附件", permissionControlSection, "允许在存货列查看材料资料", materialMediaReads, []string{"同时需要库存查询权限"}),
	)
	addMenu(PermissionMaterialCreate, "materials", "materials", "材料档案", "materials-create", "新建材料", permissionControlButton, "显示并允许创建", permissionMethods("masterdata", "create_material"), businessUsageConditions)
	add(PermissionMaterialUpdate,
		menuPermissionSurface("materials", "materials", "材料档案", "materials-update", "编辑材料及表单", permissionControlForm, "显示并允许编辑", permissionMethods("masterdata", "update_material"), businessUsageConditions),
		menuPermissionSurface("materials", "material-media", "图片与附件", "edit-material-media", "维护材料参考图和附件", permissionControlForm, "允许上传、替换或移除参考图，上传或撤销附件", permissionMethods("attachment", "upload_attachment", "clear_material_image", "withdraw_attachment"), []string{"需能查看材料档案；文件归属材料，不属于库存批次"}),
	)
	addMenu(PermissionMaterialDisable, "materials", "materials", "材料档案", "materials-status", "启用或停用材料", permissionControlSwitch, "显示并允许切换状态", permissionMethods("masterdata", "set_material_active"), businessUsageConditions)
	addCRUD(PermissionProcessRead, PermissionProcessCreate, PermissionProcessUpdate, PermissionProcessDisable, "processes", "processes", "工序档案", "工序", "masterdata", []string{"get_process", "list_processes"}, []string{"create_process"}, []string{"update_process"}, []string{"set_process_active"})
	addCRUD(PermissionProductRead, PermissionProductCreate, PermissionProductUpdate, PermissionProductDisable, "products", "products", "产品档案", "产品", "masterdata", []string{"get_product", "list_products"}, []string{"create_product"}, []string{"update_product"}, []string{"set_product_active"})
	add(PermissionProductSKURead,
		menuPermissionSurface("products", "product-skus", "产品规格", "product-skus-content", "产品规格页面和内容", permissionControlPage, "允许进入并查看", permissionMethods("masterdata", "get_product_sku", "list_product_skus"), businessUsageConditions),
		menuPermissionSurface("inventory", "inventory-ledger", "库存台账", "inventory-sort-product-sku", "按产品规格排序", permissionControlSection, "允许按规格编号排列库存余额", permissionMethods("inventory", "list_inventory_balances"), []string{"同时需要库存查询权限；仅在按产品规格排序时校验"}),
	)
	addMenu(PermissionProductSKUCreate, "products", "product-skus", "产品规格", "product-skus-create", "新建产品规格", permissionControlButton, "显示并允许创建", permissionMethods("masterdata", "create_product_sku"), businessUsageConditions)
	addMenu(PermissionProductSKUUpdate, "products", "product-skus", "产品规格", "product-skus-update", "编辑产品规格及表单", permissionControlForm, "显示并允许编辑", permissionMethods("masterdata", "update_product_sku"), businessUsageConditions)
	addMenu(PermissionProductSKUDisable, "products", "product-skus", "产品规格", "product-skus-status", "启用或停用产品规格", permissionControlSwitch, "显示并允许切换状态", permissionMethods("masterdata", "set_product_sku_active"), businessUsageConditions)

	addMenu(PermissionBOMRead, "material-bom", "bom-versions", "BOM 版本", "bom-version-list", "BOM 版本和明细", permissionControlPage, "允许进入并查看", permissionMethods("bom", "list_bom_versions", "get_bom_version"), businessUsageConditions)
	addMenu(PermissionBOMCreate, "material-bom", "bom-versions", "BOM 版本", "create-bom", "新建或复制 BOM 版本", permissionControlButton, "显示并允许创建", permissionMethods("bom", "save_bom_with_items", "copy_bom_version"), businessUsageConditions)
	addMenu(PermissionBOMUpdate, "material-bom", "bom-versions", "BOM 版本", "edit-bom", "维护 BOM 草稿和明细", permissionControlForm, "显示并允许编辑", permissionMethods("bom", "save_bom_with_items", "archive_bom_version"), businessUsageConditions)
	addMenu(PermissionBOMActivate, "material-bom", "bom-versions", "BOM 版本", "activate-bom", "激活 BOM 版本", permissionControlButton, "显示并允许激活", permissionMethods("bom", "activate_bom_version"), businessUsageConditions)

	contactSurface := func(menuKey string, controlKey string, controlLabel string, controlType string, effect string, methods []PermissionBackendMethod) PermissionUsageSurface {
		return menuPermissionSurface(menuKey, "contacts", "联系人", controlKey, controlLabel, controlType, effect, methods, businessUsageConditions)
	}
	add(PermissionContactRead,
		contactSurface("customers", "customer-contacts", "客户联系人", permissionControlSection, "允许查看", permissionMethods("masterdata", "get_contact", "list_contacts_by_owner")),
		contactSurface("suppliers", "supplier-contacts", "供应商联系人", permissionControlSection, "允许查看", permissionMethods("masterdata", "get_contact", "list_contacts_by_owner")),
	)
	add(PermissionContactCreate,
		contactSurface("customers", "create-customer-contact", "新增客户联系人", permissionControlButton, "显示并允许创建", permissionMethods("masterdata", "create_contact")),
		contactSurface("suppliers", "create-supplier-contact", "新增供应商联系人", permissionControlButton, "显示并允许创建", permissionMethods("masterdata", "create_contact")),
	)
	add(PermissionContactUpdate,
		contactSurface("customers", "edit-customer-contact", "编辑客户联系人", permissionControlForm, "显示并允许编辑", permissionMethods("masterdata", "update_contact")),
		contactSurface("suppliers", "edit-supplier-contact", "编辑供应商联系人", permissionControlForm, "显示并允许编辑", permissionMethods("masterdata", "update_contact")),
	)
	add(PermissionContactDisable,
		contactSurface("customers", "disable-customer-contact", "停用客户联系人", permissionControlButton, "显示并允许停用", permissionMethods("masterdata", "disable_contact")),
		contactSurface("suppliers", "disable-supplier-contact", "停用供应商联系人", permissionControlButton, "显示并允许停用", permissionMethods("masterdata", "disable_contact")),
	)
	add(PermissionContactSetPrimary,
		contactSurface("customers", "primary-customer-contact", "设置客户主联系人", permissionControlButton, "显示并允许设置", permissionMethods("masterdata", "set_primary_contact")),
		contactSurface("suppliers", "primary-supplier-contact", "设置供应商主联系人", permissionControlButton, "显示并允许设置", permissionMethods("masterdata", "set_primary_contact")),
	)

	// Sales orders.
	salesOrderReadMethods := append(permissionMethods("sales_order", "get_sales_order", "list_sales_orders", "export_sales_orders"), permissionMethods("customer_config", "get_sales_order_acceptance_process", "start_sales_order_acceptance_process")...)
	salesDeliverySurface := menuPermissionSurface("sales-orders", "sales-order-actions", "销售订单", "sales-delivery-progress", "查看交付进度", permissionControlSection, "核对本单实际出货、待交和办理记录", permissionMethods("sales_order", "get_delivery_progress"), []string{"销售订单模块可读，同时具备销售订单与明细读取权限"})
	salesDeliveryChangeHistory := menuPermissionSurface("sales-orders", "sales-order-actions", "销售订单", "sales-delivery-change-history", "查看余量改期记录", permissionControlSection, "查看本单明细的申请、结果和确认依据", permissionMethods("sales_order", "list_delivery_changes"), []string{"销售订单模块可读，同时具备销售订单与明细读取权限"})
	add(PermissionSalesOrderRead,
		salesDeliverySurface,
		salesDeliveryChangeHistory,
		menuPermissionSurface("global-dashboard", "workbench-summary", "业务汇总", "sales-order-summary", "销售订单产品明细汇总", permissionControlSection, "允许查看", permissionMethods("sales_order", "list_sales_order_summary", "list_sales_order_summary_filter_options"), businessUsageConditions),
		menuPermissionSurface("sales-orders", "sales-orders", "销售订单", "sales-order-list", "销售订单列表和详情", permissionControlPage, "允许进入并查看", salesOrderReadMethods, businessUsageConditions),
		menuPermissionSurface("shipments", "shipment-source", "销售订单来源", "shipment-source-order-reference", "出货单可导入的销售订单", permissionControlSection, "允许查看", permissionMethods("operational_fact", "list_shipment_source_candidates", "create_shipment_with_items"), businessUsageConditions),
	)
	add(PermissionEngineeringMaterialRead,
		menuPermissionSurface("sales-orders", "sales-order-actions", "销售订单", "engineering-material-read", "查看工程用料汇总", permissionControlForm, "查看工程用料汇总", permissionMethods("sales_order", "get_engineering_material_request"), businessUsageConditions),
		menuPermissionSurface("global-dashboard", "workbench-summary", "业务汇总", "material-summary-list", "材料汇总清单与详情", permissionControlSection, "允许查看", permissionMethods("sales_order", "list_engineering_material_requests", "get_engineering_material_request"), businessUsageConditions),
	)
	addMenu(PermissionEngineeringMaterialSubmit, "sales-orders", "sales-order-actions", "销售订单", "engineering-material-submit", "提交工程用料审批", permissionControlForm, "提交工程用料审批", permissionMethods("sales_order", "submit_engineering_material_request"), businessUsageConditions)
	addMenu(PermissionEngineeringMaterialBossApprove, "sales-orders", "sales-order-actions", "销售订单", "engineering-material-boss_approve", "审核工程用料", permissionControlForm, "审核工程用料", permissionMethods("sales_order", "boss_review_engineering_material_request"), businessUsageConditions)
	addMenu(PermissionEngineeringMaterialFinanceApprove, "sales-orders", "sales-order-actions", "销售订单", "engineering-material-finance_approve", "审核批准工程采购", permissionControlForm, "审核批准工程采购", permissionMethods("sales_order", "finance_review_engineering_material_request"), businessUsageConditions)
	addMenu(PermissionSalesOrderEngineeringUpdate, "sales-orders", "sales-order-actions", "销售订单", "sales-order-engineering", "工程资料", permissionControlForm, "显示并允许维护工程资料并完成 BOM", permissionMethods("sales_order", "save_sales_order_engineering"), businessUsageConditions)
	addMenu(PermissionSalesOrderCreate, "sales-orders", "sales-orders", "销售订单", "create-sales-order", "新建销售订单和表单", permissionControlButton, "显示并允许创建", permissionMethods("sales_order", "save_sales_order_with_items"), businessUsageConditions)
	add(PermissionSalesOrderUpdate,
		menuPermissionSurface("sales-orders", "sales-orders", "销售订单", "edit-sales-order", "编辑销售订单和表单", permissionControlForm, "显示并允许编辑", permissionMethods("sales_order", "save_sales_order_with_items"), businessUsageConditions),
		menuPermissionSurface("sales-orders", "sales-order-actions", "销售订单", "sales-delivery-change-request", "申请余量改期", permissionControlForm, "为已生效明细的待交余量提交改期申请", permissionMethods("sales_order", "request_delivery_change"), []string{"销售订单模块启用，同时具备订单与明细读取权限"}),
	)
	addMenu(PermissionSalesDeliveryChangeConfirm, "sales-orders", "sales-order-actions", "销售订单", "sales-delivery-change-confirm", "确认余量改期", permissionControlButton, "由与申请人不同的经办人核对待交余量并确认", permissionMethods("sales_order", "confirm_delivery_change"), []string{"销售订单模块启用，同时具备订单与明细读取权限"})
	salesOrderSubmitMethods := append(permissionMethods("sales_order", "submit_sales_order"), permissionMethods("customer_config", "start_sales_order_acceptance_process", "execute_sales_order_acceptance_submit")...)
	addMenu(PermissionSalesOrderSubmit, "sales-orders", "sales-order-actions", "订单动作", "submit-sales-order", "提交销售订单", permissionControlButton, "显示并允许提交", salesOrderSubmitMethods, businessUsageConditions)
	addMenu(PermissionSalesOrderActivate, "sales-orders", "sales-order-actions", "订单动作", "activate-sales-order", "生效销售订单", permissionControlButton, "显示并允许生效", permissionMethods("sales_order", "activate_sales_order"), businessUsageConditions)
	addMenu(PermissionSalesOrderClose, "sales-orders", "sales-order-actions", "订单动作", "close-sales-order", "关闭销售订单", permissionControlButton, "显示并允许关闭", permissionMethods("sales_order", "close_sales_order"), businessUsageConditions)
	addMenu(PermissionSalesOrderCancel, "sales-orders", "sales-order-actions", "订单动作", "cancel-sales-order", "取消销售订单", permissionControlButton, "显示并允许取消", permissionMethods("sales_order", "cancel_sales_order"), businessUsageConditions)
	add(PermissionSalesOrderItemRead,
		menuPermissionSurface("sales-orders", "sales-order-items", "订单明细", "sales-order-export-lines", "订单明细与交付对账", permissionControlButton, "允许导出订单行", permissionMethods("sales_order", "export_sales_orders"), businessUsageConditions),
		salesDeliverySurface,
		salesDeliveryChangeHistory,
		menuPermissionSurface("global-dashboard", "workbench-summary", "业务汇总", "sales-order-summary-items", "销售订单产品明细汇总", permissionControlSection, "允许查看", permissionMethods("sales_order", "list_sales_order_summary", "list_sales_order_summary_filter_options"), businessUsageConditions),
		menuPermissionSurface("sales-orders", "sales-order-items", "订单明细", "sales-order-item-list", "销售订单明细", permissionControlSection, "允许查看", permissionMethods("sales_order", "list_sales_order_items"), businessUsageConditions),
		menuPermissionSurface("shipments", "shipment-source", "销售订单来源", "shipment-source-item-reference", "出货单可导入的销售订单行", permissionControlSection, "允许查看", permissionMethods("operational_fact", "list_shipment_source_candidates", "create_shipment_with_items"), businessUsageConditions),
	)

	// Workflow tasks.
	taskSurface := func(controlKey string, controlLabel string, controlType string, effect string, methods []PermissionBackendMethod) PermissionUsageSurface {
		return menuPermissionSurface("task-board", "task-actions", "协同任务", controlKey, controlLabel, controlType, effect, methods, workflowUsageConditions)
	}
	workflowTaskReadSurfaces := []PermissionUsageSurface{riskTasks, taskSurface("task-list", "任务列表、看板和详情", permissionControlPage, "允许进入并查看", permissionMethods("workflow", "get_task", "list_tasks", "get_task_board", "metadata", "list_business_states", "explain_action_access", "explain_task_assignment", "get_task_process_context", "get_task_handling_chain", "get_task_link", "list_exceptions", "list_task_events"))}
	workflowTaskReadSurfaces = append(
		workflowTaskReadSurfaces,
		menuPermissionSurface("shipments", "shipment-approval", "财务审批", "shipment-approval", "查看审批", permissionControlButton, "允许查看当前出货单的审批流程", permissionMethods("workflow", "list_tracking", "get_tracking"), workflowUsageConditions),
	)
	workflowTaskCreateSurfaces := []PermissionUsageSurface{}
	for _, pageKey := range []string{"sales-orders", "accessories-purchase", "processing-contracts", "production-orders", "shipments"} {
		workflowTaskCreateSurfaces = append(workflowTaskCreateSurfaces, menuPermissionSurface(pageKey, "record-tasks", "单据任务", "create-followup", "新建跟进任务", permissionControlButton, "显示并允许从当前单据新建跟进任务", permissionMethods("workflow", "get_task_create_options", "create_followup_task"), workflowUsageConditions))
		workflowTaskReadSurfaces = append(workflowTaskReadSurfaces, menuPermissionSurface(pageKey, "record-tasks", "单据任务", "related-tasks", "相关任务", permissionControlButton, "允许查看当前单据的可见任务", permissionMethods("workflow", "get_task_create_options", "list_tasks", "get_task", "list_task_events"), workflowUsageConditions))
	}
	add(PermissionWorkflowTaskCreate, workflowTaskCreateSurfaces...)
	workflowTaskReadSurfaces = append(workflowTaskReadSurfaces,
		menuPermissionSurface("task-board", "document-tasks", "任务列表工具", "document-task-read", "按单据汇总", permissionControlButton, "汇总当前筛选的单据，展开权限范围内的待处理事项和处理记录", permissionMethods("workflow", "get_task_board", "list_role_tasks", "get_task", "list_task_events"), workflowUsageConditions))
	add(PermissionWorkflowTaskRead, workflowTaskReadSurfaces...)
	add(PermissionWorkflowTaskSupervise,
		menuPermissionSurface("task-board", "task-supervision", "协同任务", "cross-role-task-list", "跨岗位任务监督", permissionControlSection, "允许只读查看其他责任岗位任务", permissionMethods("workflow", "list_tasks", "get_task_board", "get_workbench"), workflowUsageConditions),
	)

	add(PermissionWorkflowTaskUpdate, taskSurface("update-task", "更新、阻塞和恢复任务", permissionControlForm, "显示并允许更新", permissionMethods("workflow", "block_task_action", "resume_task_action", "urge_task")))
	add(PermissionWorkflowTaskAssign, taskSurface("assign-task", "转交协同任务", permissionControlButton, "显示并允许转交", permissionMethods("workflow", "get_task_assignment_options", "reassign_task")))
	add(PermissionWorkflowTaskApprove, taskSurface("approve-task", "审批协同任务", permissionControlButton, "显示并允许审批", permissionMethods("workflow", "complete_task_action")))
	add(PermissionWorkflowTaskReject, taskSurface("reject-task", "驳回协同任务", permissionControlButton, "显示并允许驳回", permissionMethods("workflow", "reject_task_action")))
	add(PermissionWorkflowTaskComplete, taskSurface("complete-task", "完成协同任务", permissionControlButton, "显示并允许完成", permissionMethods("workflow", "complete_task_action")))

	// Purchase, outsourcing and inbound.
	purchaseOrderReceiptProgressMethods := permissionMethods("purchase_order", "get_purchase_order_receipt_progress")
	add(PermissionPurchaseOrderRead,
		menuPermissionSurface("accessories-purchase", "purchase-orders", "采购订单", "purchase-followups", "采购明细", permissionControlPage, "按采购明细核对交期，商业字段另验权限", permissionMethods("purchase_order", "list_purchase_followups"), businessUsageConditions),
		menuPermissionSurface("accessories-purchase", "purchase-orders", "采购订单", "purchase-order-list", "采购订单列表和详情", permissionControlPage, "允许进入并查看", append(permissionMethods("purchase_order", "get_purchase_order", "list_purchase_orders", "list_purchase_order_items"), purchaseOrderReceiptProgressMethods...), businessUsageConditions),
		menuPermissionSurface("inbound", "purchase-order-source", "采购订单来源", "purchase-receipt-source-reference", "采购入库可读取的采购订单与明细", permissionControlSection, "允许查看", append(permissionMethods("purchase", "create_purchase_receipt_from_purchase_order", "add_purchase_receipt_item", "post_purchase_rejection_disposition"), permissionMethods("customer_config", "start_material_supply_purchase_order_process")...), businessUsageConditions),
	)
	addMenu(PermissionPurchaseOrderCreate, "accessories-purchase", "purchase-orders", "采购订单", "create-purchase-order", "新建采购订单和表单", permissionControlButton, "显示并允许创建", permissionMethods("purchase_order", "save_purchase_order_with_items"), businessUsageConditions)
	add(PermissionPurchaseOrderUpdate,
		menuPermissionSurface("accessories-purchase", "purchase-orders", "采购订单", "purchase-update-delivery", "维护交期", permissionControlButton, "已审核单独立维护交期，无需读取价格", permissionMethods("purchase_order", "update_purchase_order_delivery"), businessUsageConditions),
		menuPermissionSurface("accessories-purchase", "purchase-orders", "采购订单", "edit-purchase-order", "编辑采购订单", permissionControlForm, "显示并允许编辑草稿", permissionMethods("purchase_order", "save_purchase_order_with_items"), businessUsageConditions),
		menuPermissionSurface("accessories-purchase", "purchase-orders", "采购订单", "purchase-complete-terms", "补齐价格与交期", permissionControlButton, "已批准单补缺价并维护交期，已关闭单只补缺价；另需商业字段读取权限", permissionMethods("purchase_order", "complete_purchase_order_terms"), businessUsageConditions),
	)
	addMenu(PermissionPurchaseOrderSubmit, "accessories-purchase", "purchase-order-actions", "订单动作", "submit-purchase-order", "提交采购审批", permissionControlButton, "显示并允许提交", append(permissionMethods("customer_config", "start_material_supply_purchase_order_process", "execute_material_supply_purchase_order_submit"), permissionMethods("purchase_order", "submit_purchase_order")...), businessUsageConditions)
	addMenu(PermissionPurchaseOrderClose, "accessories-purchase", "purchase-order-actions", "订单动作", "close-purchase-order", "关闭采购订单", permissionControlButton, "显示并允许关闭", permissionMethods("purchase_order", "close_purchase_order"), businessUsageConditions)
	addMenu(PermissionPurchaseOrderCancel, "accessories-purchase", "purchase-order-actions", "订单动作", "cancel-purchase-order", "取消采购订单", permissionControlButton, "显示并允许取消", permissionMethods("purchase_order", "cancel_purchase_order"), businessUsageConditions)

	addMenu(PermissionOutsourcingOrderRead, "processing-contracts", "outsourcing-orders", "委外订单", "outsourcing-order-list", "委外订单列表和详情", permissionControlPage, "允许进入并查看", permissionMethods("outsourcing_order", "get_outsourcing_order", "list_outsourcing_orders", "list_outsourcing_order_items"), businessUsageConditions)
	addMenu(PermissionOutsourcingOrderCreate, "processing-contracts", "outsourcing-orders", "委外订单", "create-outsourcing-order", "新建委外订单和表单", permissionControlButton, "显示并允许创建", permissionMethods("outsourcing_order", "save_outsourcing_order_with_items"), businessUsageConditions)
	addMenu(PermissionOutsourcingOrderUpdate, "processing-contracts", "outsourcing-orders", "委外订单", "edit-outsourcing-order", "编辑委外订单和表单", permissionControlForm, "显示并允许编辑", permissionMethods("outsourcing_order", "save_outsourcing_order_with_items"), businessUsageConditions)
	addMenu(PermissionOutsourcingOrderSubmit, "processing-contracts", "outsourcing-order-actions", "订单动作", "submit-outsourcing-order", "提交委外合同", permissionControlButton, "显示并允许提交", permissionMethods("outsourcing_order", "submit_outsourcing_order"), businessUsageConditions)
	addMenu(PermissionOutsourcingOrderConfirm, "processing-contracts", "outsourcing-order-actions", "订单动作", "confirm-outsourcing-order", "确认委外下单", permissionControlButton, "显示并允许确认", permissionMethods("outsourcing_order", "confirm_outsourcing_order"), businessUsageConditions)
	addMenu(PermissionOutsourcingOrderClose, "processing-contracts", "outsourcing-order-actions", "订单动作", "close-outsourcing-order", "关闭委外合同", permissionControlButton, "显示并允许关闭", permissionMethods("outsourcing_order", "close_outsourcing_order"), businessUsageConditions)
	addMenu(PermissionOutsourcingOrderCancel, "processing-contracts", "outsourcing-order-actions", "订单动作", "cancel-outsourcing-order", "取消委外合同", permissionControlButton, "显示并允许取消", permissionMethods("outsourcing_order", "cancel_outsourcing_order"), businessUsageConditions)
	add(PermissionOutsourcingFactRead,
		menuPermissionSurface("processing-contracts", "outsourcing-related-records", "关联委外记录", "outsourcing-fact-list", "委外发料和回货记录", permissionControlSection, "允许查看", permissionMethods("operational_fact", "list_outsourcing_facts", "get_outsourcing_return_disposition", "list_outsourcing_return_dispositions"), businessUsageConditions),
		menuPermissionSurface("inbound", "outsourcing-return", "委外回货", "outsourcing-return-list", "委外回货记录", permissionControlSection, "允许查看", permissionMethods("operational_fact", "list_outsourcing_facts"), businessUsageConditions),
		menuPermissionSurface("outbound", "outsourcing-issue", "委外发料", "outsourcing-issue-list", "委外发料记录", permissionControlSection, "允许查看", permissionMethods("operational_fact", "list_outsourcing_facts"), businessUsageConditions),
	)
	addMenu(PermissionOutsourcingMaterialIssueCreate, "processing-contracts", "outsourcing-fact-actions", "委外动作", "create-outsourcing-material-issue", "登记委外发料", permissionControlButton, "显示并允许登记", permissionMethods("operational_fact", "create_outsourcing_material_issue_from_order", "save_outsourcing_material_issue_draft"), businessUsageConditions)
	addMenu(PermissionOutsourcingReturnReceiptCreate, "processing-contracts", "outsourcing-fact-actions", "委外动作", "create-outsourcing-return-receipt", "登记委外回货", permissionControlButton, "显示并允许登记", permissionMethods("operational_fact", "create_outsourcing_return_receipt_from_order", "save_outsourcing_return_receipt_draft"), businessUsageConditions)
	addMenu(PermissionOutsourcingFactPost, "processing-contracts", "outsourcing-fact-actions", "委外动作", "post-outsourcing-fact", "确认委外记录", permissionControlButton, "显示并允许确认", permissionMethods("operational_fact", "post_outsourcing_fact", "post_outsourcing_return_disposition"), businessUsageConditions)
	addMenu(PermissionOutsourcingFactCancel, "processing-contracts", "outsourcing-fact-actions", "委外动作", "cancel-outsourcing-fact", "取消委外记录", permissionControlButton, "显示并允许取消", permissionMethods("operational_fact", "cancel_outsourcing_fact", "cancel_outsourcing_return_disposition"), businessUsageConditions)

	addMenu(PermissionPurchaseReceiptRead, "inbound", "purchase-receipts", "采购入库", "purchase-receipt-list", "采购入库列表和详情", permissionControlPage, "允许进入并查看", append(permissionMethods("purchase", "get_purchase_receipt", "list_purchase_receipts"), purchaseOrderReceiptProgressMethods...), businessUsageConditions)
	purchaseReceiptCreateMethods := append(permissionMethods("purchase", "create_purchase_receipt_from_purchase_order", "add_purchase_receipt_item", "post_purchase_rejection_disposition"), permissionMethods("customer_config", "execute_material_supply_purchase_receipt_create")...)
	addMenu(PermissionPurchaseReceiptCreate, "accessories-purchase", "purchase-order-actions", "采购到货", "create-purchase-receipt", "登记来料实点数量", permissionControlForm, "显示并允许登记", purchaseReceiptCreateMethods, businessUsageConditions)
	addMenu(PermissionPurchaseReceiptCancelDraft, "inbound", "purchase-receipt-actions", "采购到货", "cancel-purchase-receipt-draft", "取消未入库到货登记", permissionControlButton, "显示并允许取消未入库记录", permissionMethods("purchase", "cancel_purchase_receipt_draft"), businessUsageConditions)
	addBackend(PermissionPurchaseReceiptAdjustmentRead, permissionMethods("purchase", "get_purchase_receipt_adjustment", "list_purchase_receipt_adjustments"), businessUsageConditions)
	addMenu(PermissionPurchaseReceiptAdjustmentCreate, "inbound", "purchase-receipt-adjustments", "采购入库调整", "create-purchase-receipt-adjustment", "登记入库调整", permissionControlButton, "显示并允许登记", permissionMethods("purchase", "create_purchase_receipt_adjustment_from_receipt"), businessUsageConditions)
	addMenu(PermissionPurchaseReceiptAdjustmentPost, "inbound", "purchase-receipt-adjustments", "采购入库调整", "post-purchase-receipt-adjustment", "确认入库调整", permissionControlButton, "显示并允许确认", permissionMethods("purchase", "post_purchase_receipt_adjustment"), businessUsageConditions)
	addMenu(PermissionPurchaseReceiptAdjustmentCancel, "inbound", "purchase-receipt-adjustments", "采购入库调整", "cancel-purchase-receipt-adjustment", "取消入库调整", permissionControlButton, "显示并允许取消", permissionMethods("purchase", "cancel_purchase_receipt_adjustment"), businessUsageConditions)
	addBackend(PermissionPurchaseReturnRead, permissionMethods("purchase", "get_purchase_return", "list_purchase_returns", "get_purchase_rejection_disposition", "list_purchase_rejection_dispositions"), businessUsageConditions)
	add(PermissionPurchaseReturnCreate,
		menuPermissionSurface("inbound", "purchase-returns", "采购退货", "create-purchase-return", "从采购入库生成退货", permissionControlButton, "显示并允许生成", permissionMethods("purchase", "create_purchase_return_from_receipt"), businessUsageConditions),
		menuPermissionSurface("quality-inspections", "quality-actions", "质检动作", "create-purchase-return-from-quality-inspection", "退供应商", permissionControlButton, "显示并允许生成采购退货", permissionMethods("purchase", "create_purchase_return_from_quality_inspection", "create_purchase_rejection_disposition"), businessUsageConditions),
	)
	addMenu(PermissionPurchaseReturnPost, "inbound", "purchase-returns", "采购退货", "post-purchase-return", "确认采购退货", permissionControlButton, "显示并允许确认", permissionMethods("purchase", "post_purchase_return", "post_purchase_rejection_disposition"), businessUsageConditions)
	addMenu(PermissionPurchaseReturnCancel, "inbound", "purchase-returns", "采购退货", "cancel-purchase-return", "取消采购退货", permissionControlButton, "显示并允许取消", permissionMethods("purchase", "cancel_purchase_return", "cancel_purchase_rejection_disposition"), businessUsageConditions)

	// Warehouse and shipment.
	addMenu(PermissionWarehouseManage, "inventory", "warehouse-settings", "仓库设置", "warehouse-settings", "仓库名称、类型和启停", permissionControlButton, "显示并允许维护", permissionMethods("masterdata", "create_warehouse", "update_warehouse"), businessUsageConditions)
	inventoryReadMethods := append(permissionMethods("inventory", "get_inventory_distribution", "list_inventory_balances", "list_inventory_lots", "list_inventory_txns"), permissionMethods("operational_fact", "list_stock_reservations")...)
	inventoryReadMethods = append(inventoryReadMethods, permissionMethods("customer_config", "start_inventory_adjustment_approval_process", "get_inventory_adjustment_approval_process", "execute_inventory_adjustment_submit", "execute_inventory_adjustment_post")...)
	addMenu(PermissionWarehouseInventoryRead, "inventory", "inventory-ledger", "库存台账", "inventory-ledger-content", "库存余额、批次和流水", permissionControlPage, "允许进入并查看", inventoryReadMethods, businessUsageConditions)
	addMenu(PermissionWarehouseInboundRead, "inbound", "purchase-receipts", "采购入库", "warehouse-inbound-list", "入库列表和详情", permissionControlPage, "允许进入并查看", append(permissionMethods("purchase", "get_purchase_receipt", "list_purchase_receipts"), purchaseOrderReceiptProgressMethods...), businessUsageConditions)
	inboundConfirmMethods := append(permissionMethods("purchase", "post_purchase_receipt", "cancel_purchase_receipt"), permissionMethods("customer_config", "execute_material_supply_post_inbound")...)
	add(PermissionWarehouseInboundConfirm,
		menuPermissionSurface("inbound", "purchase-receipt-actions", "采购入库", "confirm-inbound", "确认或取消采购入库", permissionControlButton, "显示并允许确认", inboundConfirmMethods, businessUsageConditions),
		menuPermissionSurface("production-progress", "production-fact-actions", "生产记录与成品入库", "confirm-finished-goods-inbound", "核对并确认成品入库", permissionControlButton, "显示并允许核对、确认或撤销", permissionMethods("operational_fact", "save_production_completion_draft", "post_production_fact", "cancel_production_fact"), businessUsageConditions),
	)
	add(PermissionWarehouseOutboundRead,
		menuPermissionSurface("inventory", "warehouse-outbound", "库存预留", "outbound-content", "库存预留内容", permissionControlSection, "允许查阅预留", permissionMethods("operational_fact", "list_stock_reservations"), []string{"还须具备库存台账或销售订单读取权限"}),
	)
	addMenu(PermissionWarehouseOutboundConfirm, "outbound", "warehouse-outbound", "发料领用", "confirm-outbound", "确认生产领料出库或纠错", permissionControlButton, "显示并允许确认或取消领料", permissionMethods("operational_fact", "post_production_fact", "cancel_production_fact"), businessUsageConditions)
	warehouseAdjustmentCreateMethods := append(
		permissionMethods("inventory", "create_inventory_operation", "save_inventory_operation_draft", "post_inventory_operation", "cancel_inventory_operation", "get_inventory_operation", "list_inventory_operations"),
		permissionMethods("customer_config", "start_inventory_adjustment_approval_process", "get_inventory_adjustment_approval_process", "execute_inventory_adjustment_submit", "execute_inventory_adjustment_post")...,
	)
	addMenu(PermissionWarehouseAdjustmentCreate, "inventory", "inventory-operations", "库存作业", "manage-inventory-operation", "盘点、调拨与受控人工调整", permissionControlButton, "显示并允许办理", warehouseAdjustmentCreateMethods, businessUsageConditions)
	addMenu(PermissionWarehouseAdjustmentApprove, "inventory", "inventory-adjustment-approval", "库存作业", "approve-inventory-adjustment", "审批库存盘点与调整", permissionControlButton, "显示并允许审批", append(permissionMethods("inventory", "get_inventory_operation", "list_inventory_operations"), permissionMethods("workflow", "complete_task_action")...), businessUsageConditions)
	add(PermissionStockReservationCreate,
		menuPermissionSurface("sales-orders", "inventory-reservations", "库存预留", "create-stock-reservation", "为销售订单预留库存", permissionControlButton, "显示并允许创建", permissionMethods("operational_fact", "create_stock_reservation_from_sales_order"), businessUsageConditions),
	)
	add(PermissionStockReservationRelease,
		menuPermissionSurface("sales-orders", "inventory-reservations", "库存预留", "release-sales-order-reservation", "释放销售订单库存预留", permissionControlButton, "显示并允许释放", permissionMethods("operational_fact", "release_stock_reservation"), businessUsageConditions),
		menuPermissionSurface("inventory", "warehouse-outbound", "库存预留", "release-stock-reservation", "释放库存预留", permissionControlButton, "显示并允许释放", permissionMethods("operational_fact", "release_stock_reservation"), businessUsageConditions),
	)

	shipmentReadMethods := append(permissionMethods("operational_fact", "get_shipment", "list_shipments"), permissionMethods("customer_config", "start_finished_goods_delivery_process")...)
	shipmentCreateMethods := append(permissionMethods("operational_fact", "list_shipment_source_candidates", "create_shipment_with_items"), permissionMethods("customer_config", "start_finished_goods_delivery_process")...)
	add(PermissionShipmentRead,
		menuPermissionSurface("sales-orders", "sales-order-items", "订单明细", "sales-order-export-delivery", "交付对账表", permissionControlButton, "允许核对实际出货批次", permissionMethods("sales_order", "export_sales_orders"), businessUsageConditions),
		menuPermissionSurface("shipments", "shipments", "出货单", "shipment-list", "出货单列表", permissionControlPage, "允许进入并查看", shipmentReadMethods, businessUsageConditions),
	)
	addMenu(PermissionShipmentCreate, "shipments", "shipments", "出货单", "create-shipment", "创建出货单或提交出货审批", permissionControlButton, "显示并允许办理", shipmentCreateMethods, businessUsageConditions)
	addMenu(PermissionShipmentUpdate, "shipments", "shipments", "出货单", "update-shipment", "编辑尚未进入质检或审批的出货草稿", permissionControlButton, "显示并允许编辑", permissionMethods("operational_fact", "list_shipment_source_candidates", "save_shipment_draft"), businessUsageConditions)
	addMenu(PermissionShipmentShip, "shipments", "shipment-actions", "出货动作", "ship-shipment", "确认出货", permissionControlButton, "显示并允许确认出货", permissionMethods("operational_fact", "ship_shipment"), businessUsageConditions)
	addMenu(PermissionShipmentCancel, "shipments", "shipment-actions", "出货动作", "cancel-shipment", "取消出货单", permissionControlButton, "显示并允许取消", permissionMethods("operational_fact", "cancel_shipment"), businessUsageConditions)
	// Quality.
	qualityInspectionReadMethods := append(
		permissionMethods("quality", "get_quality_inspection", "list_quality_inspections", "list_finished_goods_quality_inspections"),
		permissionMethods("customer_config", "start_production_exception_approval_process", "get_production_exception_approval_process")...,
	)
	add(PermissionQualityInspectionRead,
		menuPermissionSurface("quality-inspections", "quality-inspections", "质量检验", "quality-inspection-list", "质检列表和详情", permissionControlPage, "允许进入并查看", qualityInspectionReadMethods, businessUsageConditions),
		menuPermissionSurface("processing-contracts", "outsourcing-related-records", "委外订单", "outsourcing-return-quality-list", "查看委外回货质检", permissionControlSection, "允许查看", permissionMethods("quality", "list_outsourcing_return_quality_inspections"), businessUsageConditions),
	)
	add(PermissionQualityInspectionCreate,
		menuPermissionSurface("quality-inspections", "quality-inspections", "质量检验", "create-quality-inspection", "创建质检单", permissionControlButton, "显示并允许创建", permissionMethods("quality", "create_quality_inspection_draft"), businessUsageConditions),
		menuPermissionSurface("shipments", "shipment-actions", "出货单", "create-shipment-finished-goods-quality-inspection", "发起出货前成品检验", permissionControlButton, "显示并允许创建", permissionMethods("quality", "create_finished_goods_quality_inspection_draft"), businessUsageConditions),
		menuPermissionSurface("processing-contracts", "outsourcing-related-records", "委外订单", "create-outsourcing-return-quality-inspection", "发起委外回货质检", permissionControlButton, "显示并允许创建", permissionMethods("quality", "create_quality_inspection_from_outsourcing_return"), businessUsageConditions),
	)
	addMenu(PermissionQualityInspectionUpdate, "quality-inspections", "quality-actions", "质检动作", "decide-quality-inspection", "提交、判定或取消质检", permissionControlButton, "显示并允许处理", permissionMethods("quality", "submit_quality_inspection", "pass_quality_inspection", "reject_quality_inspection", "cancel_quality_inspection"), businessUsageConditions)
	add(PermissionQualityExceptionHandle,
		menuPermissionSurface("quality-inspections", "quality-actions", "质量检验", "correct-quality-inspection-result", "发起纠正复检", permissionControlButton, "显示并允许处理", permissionMethods("quality", "correct_quality_inspection_result"), append(append([]string{}, businessUsageConditions...), "保留原判定证据，无生效下游事实时生成独立复检单")),
		menuPermissionSurface("production-progress", "quality-exceptions", "品质异常", "handle-quality-exception", "处理品质异常", permissionControlButton, "显示并允许处理", permissionMethods("quality", "correct_quality_inspection_result"), append(append([]string{}, businessUsageConditions...), "仅允许撤销无已生效下游事实的判定，并生成新的待检单")),
		menuPermissionSurface("processing-contracts", "outsourcing-related-records", "委外订单", "create-outsourcing-return-disposition", "登记委外不合格返厂处置", permissionControlButton, "显示并允许处理", permissionMethods("operational_fact", "create_outsourcing_return_disposition"), businessUsageConditions),
	)
	addMenu(PermissionProductionExceptionExecute, "production-progress", "production-risks", "异常处理", "execute-production-exception", "执行或冲正已批准的异常方案", permissionControlButton, "显示并允许办理", append(permissionMethods("operational_fact", "reverse_production_exception"), permissionMethods("customer_config", "execute_production_exception_process")...), businessUsageConditions)
	addMenu(PermissionProductionExceptionSubmit, "production-progress", "production-risks", "异常处理", "submit-production-exception", "提出或撤回质量异常处置方案", permissionControlButton, "显示并允许处理", append(permissionMethods("operational_fact", "get_production_exception", "list_production_exceptions", "get_production_exception_context", "submit_production_exception", "cancel_production_exception"), permissionMethods("customer_config", "start_production_exception_approval_process")...), businessUsageConditions)
	addMenu(PermissionProductionOverIssueSubmit, "production-progress", "production-risks", "异常处理", "submit-production-over-issue", "申请或撤回生产超领", permissionControlButton, "显示并允许处理", append(permissionMethods("operational_fact", "get_production_exception", "list_production_exceptions", "submit_production_exception", "cancel_production_exception"), permissionMethods("customer_config", "start_production_exception_approval_process")...), businessUsageConditions)
	addMenu(PermissionProductionExceptionApprove, "production-progress", "production-risks", "异常处理", "approve-production-exception", "审批或驳回生产异常方案", permissionControlButton, "显示并允许处理", append(permissionMethods("operational_fact", "get_production_exception", "list_production_exceptions"), permissionMethods("workflow", "complete_task_action")...), businessUsageConditions)

	// Finance.
	addMenu(PermissionFinancePayableRead, "payables", "payables", "应付管理", "payable-list", "应付列表和详情", permissionControlPage, "允许进入并查看", append(permissionMethods("operational_fact", "list_finance_facts", "get_finance_fact"), permissionMethods("customer_config", "execute_finance_payment_post")...), businessUsageConditions)
	add(PermissionFinancePayableConfirm,
		menuPermissionSurface("payables", "payable-actions", "应付动作", "confirm-payable", "确认或取消应付", permissionControlButton, "显示并允许处理", permissionMethods("operational_fact", "post_finance_fact", "cancel_finance_fact"), businessUsageConditions),
		menuPermissionSurface("inbound", "purchase-receipts", "采购入库", "create-purchase-receipt-payable", "从采购入库生成应付", permissionControlButton, "显示并允许创建", permissionMethods("operational_fact", "create_payable_from_purchase_receipt"), businessUsageConditions),
		menuPermissionSurface("processing-contracts", "outsourcing-related-records", "委外订单", "create-outsourcing-return-payable", "从委外回货生成应付", permissionControlButton, "显示并允许创建", permissionMethods("operational_fact", "create_payable_from_outsourcing_return"), businessUsageConditions),
		menuPermissionSurface("processing-contracts", "outsourcing-related-records", "委外订单", "create-outsourcing-order-payable", "从工序委外合同生成应付", permissionControlButton, "显示并允许创建", permissionMethods("operational_fact", "create_payable_from_outsourcing_order"), businessUsageConditions),
	)
	addMenu(PermissionFinanceInvoiceRead, "invoices", "invoices", "发票管理", "invoice-list", "发票列表和详情", permissionControlPage, "允许进入并查看", permissionMethods("operational_fact", "list_finance_facts", "get_finance_fact"), businessUsageConditions)
	addMenu(PermissionFinanceInvoiceConfirm, "invoices", "invoice-actions", "发票动作", "confirm-invoice", "生成、确认或取消发票业务记录", permissionControlButton, "显示并允许处理", permissionMethods("operational_fact", "create_invoice_from_shipment", "post_finance_fact", "cancel_finance_fact"), businessUsageConditions)
	add(PermissionFinanceReceivableRead,
		menuPermissionSurface("receivables", "receivables", "应收管理", "receivable-list", "应收列表和详情", permissionControlPage, "允许进入并查看", append(permissionMethods("operational_fact", "list_finance_facts", "get_finance_fact"), permissionMethods("customer_config", "execute_finance_payment_post")...), businessUsageConditions),
	)
	addMenu(PermissionFinanceReceivableConfirm, "receivables", "receivable-actions", "应收动作", "confirm-receivable", "生成、确认或取消应收", permissionControlButton, "显示并允许处理", permissionMethods("operational_fact", "create_receivable_from_shipment", "post_finance_fact", "cancel_finance_fact"), businessUsageConditions)
	add(PermissionFinanceReconciliationRead,
		menuPermissionSurface("receivables", "reconciliation", "应收与对账", "reconciliation-list", "对账列表和详情", permissionControlPage, "允许进入并查看", permissionMethods("operational_fact", "list_finance_facts", "get_finance_fact"), businessUsageConditions),
		menuPermissionSurface("payables", "reconciliation", "应付与对账", "reconciliation-list", "对账列表和详情", permissionControlPage, "允许进入并查看", permissionMethods("operational_fact", "list_finance_facts", "get_finance_fact"), businessUsageConditions),
	)
	add(PermissionFinanceReconciliationConfirm,
		PermissionUsageSurface{ControlKey: "finance-month-save", ControlLabel: "月末对账复核接口", ControlType: permissionControlBackend, Effect: "按权限复核对账", BackendMethods: permissionMethods("operational_fact", "save_finance_month_review"), Conditions: businessUsageConditions},
		menuPermissionSurface("receivables", "reconciliation-actions", "对账动作", "confirm-reconciliation", "从已过账财务记录生成、确认、完成或取消单笔核对", permissionControlButton, "显示并允许处理", permissionMethods("operational_fact", "create_reconciliation_from_finance_fact", "post_finance_fact", "settle_finance_fact", "cancel_finance_fact"), businessUsageConditions),
		menuPermissionSurface("payables", "reconciliation-actions", "对账动作", "confirm-reconciliation", "从已过账财务记录生成、确认、完成或取消单笔核对", permissionControlButton, "显示并允许处理", permissionMethods("operational_fact", "create_reconciliation_from_finance_fact", "post_finance_fact", "settle_finance_fact", "cancel_finance_fact"), businessUsageConditions),
	)
	add(PermissionFinanceCostConfirm,
		PermissionUsageSurface{ControlKey: "finance-cost-review", ControlLabel: "月末成本复核接口", ControlType: permissionControlBackend, Effect: "按权限复核成本", BackendMethods: permissionMethods("operational_fact", "save_finance_month_review"), Conditions: businessUsageConditions},
		menuPermissionSurface("production-monthly-cost", "production-monthly-cost", "月度成本", "save-cost-review", "保存工单成本核对", permissionControlButton, "按月保存核对版本，不生成财务过账", permissionMethods("production_order", "save_production_cost_review"), businessUsageConditions),
	)
	add(PermissionFinanceReportRead,
		PermissionUsageSurface{ControlKey: "finance-month-review", ControlLabel: "月末复核接口", ControlType: permissionControlBackend, Effect: "按权限读取复核记录", BackendMethods: permissionMethods("operational_fact", "get_finance_month_review"), Conditions: businessUsageConditions},
		menuPermissionSurface("production-monthly-cost", "production-monthly-cost", "月度成本", "monthly-cost-trial", "选择工单并试算月度成本", permissionControlPage, "允许试算及核对工单用料", permissionMethods("production_order", "get_production_order"), append(append([]string{}, businessUsageConditions...), "还须具备生产计划或在制读取权限")),
	)
	financePaymentReadMethods := append(
		permissionMethods("operational_fact", "list_finance_payments", "get_finance_payment", "list_finance_payment_allocation_candidates"),
		permissionMethods("customer_config", "start_finance_payment_approval_process", "get_finance_payment_approval_process", "execute_finance_payment_post")...,
	)
	accountReadMethods := permissionMethods("operational_fact", "get_finance_statement", "list_finance_credit_notes", "get_finance_credit_note")
	add(PermissionFinancePaymentRead,
		menuPermissionSurface("finance-payments", "finance-payments", "收付款核销", "finance-payment-list", "收付款单与核销明细", permissionControlPage, "允许进入并查看", financePaymentReadMethods, businessUsageConditions),
		menuPermissionSurface("receivables", "customer-accounts", "客户账款", "customer-statement", "客户期间对账与账款调整", permissionControlSection, "按应收和来源权限查阅", accountReadMethods, businessUsageConditions),
		menuPermissionSurface("payables", "supplier-accounts", "供应账款", "supplier-statement", "供应期间对账、采购待调整与账款调整", permissionControlSection, "按应付和来源权限查阅", append(accountReadMethods, permissionMethods("operational_fact", "list_finance_source_adjustments")...), businessUsageConditions),
	)
	addMenu(PermissionFinancePaymentCreate, "finance-payments", "finance-payment-actions", "收付款动作", "create-finance-payment", "创建真实收付款单、启动审批或按生命周期约束取消", permissionControlButton, "显示并允许创建或取消", append(permissionMethods("operational_fact", "create_finance_payment", "cancel_finance_payment"), permissionMethods("customer_config", "start_finance_payment_approval_process")...), businessUsageConditions)
	addMenu(PermissionFinancePaymentApprove, "finance-payments", "finance-payment-actions", "收付款动作", "approve-finance-payment", "审批或驳回收付款", permissionControlButton, "显示并允许审批", permissionMethods("workflow", "complete_task_action"), businessUsageConditions)
	addMenu(PermissionFinancePaymentPost, "finance-payments", "finance-payment-actions", "收付款动作", "post-finance-payment", "审批后确认实收实付，并抵扣应收应付", permissionControlButton, "显示并允许处理", append(permissionMethods("customer_config", "execute_finance_payment_post"), permissionMethods("operational_fact", "allocate_finance_payment")...), businessUsageConditions)
	addMenu(PermissionFinancePaymentReverse, "finance-payments", "finance-payment-actions", "收付款动作", "reverse-finance-payment", "冲正已过账收付款", permissionControlButton, "显示并允许处理", permissionMethods("operational_fact", "reverse_finance_payment", "reverse_finance_allocation"), businessUsageConditions)
	add(PermissionFinanceCreditNoteCreate,
		menuPermissionSurface("receivables", "finance-credit-note-actions", "财务红冲", "create-finance-credit-note", "创建应收应付红冲单", permissionControlButton, "显示并允许创建", permissionMethods("operational_fact", "create_finance_credit_note"), businessUsageConditions),
		menuPermissionSurface("payables", "finance-credit-note-actions", "财务红冲", "create-finance-credit-note", "创建应收应付红冲单", permissionControlButton, "显示并允许创建", permissionMethods("operational_fact", "create_finance_credit_note", "create_finance_source_adjustment"), businessUsageConditions),
	)
	add(PermissionFinanceCreditNoteReverse,
		menuPermissionSurface("receivables", "finance-credit-note-actions", "财务红冲", "reverse-finance-credit-note", "反向红冲错误红冲单", permissionControlButton, "显示并允许处理", permissionMethods("operational_fact", "reverse_finance_credit_note"), businessUsageConditions),
		menuPermissionSurface("payables", "finance-credit-note-actions", "财务红冲", "reverse-finance-credit-note", "反向红冲错误红冲单", permissionControlButton, "显示并允许处理", permissionMethods("operational_fact", "reverse_finance_credit_note"), businessUsageConditions),
	)

	// PMC and production.
	add(PermissionPMCPlanRead,
		menuPermissionSurface("production-orders", "production-orders", "生产订单", "production-order-list", "生产订单列表和详情", permissionControlPage, "允许进入并查看", append(permissionMethods("production_order", "get_production_order", "list_production_orders", "list_production_order_reference_options"), permissionMethods("customer_config", "start_production_exception_approval_process", "get_production_exception_approval_process")...), businessUsageConditions),
	)
	addMenu(PermissionPMCPlanCreate, "production-orders", "production-orders", "生产订单", "create-production-order", "新建生产订单", permissionControlButton, "显示并允许创建", permissionMethods("production_order", "create_production_order"), businessUsageConditions)
	addMenu(PermissionPMCPlanUpdate, "production-orders", "production-order-actions", "生产动作", "update-production-order", "编辑、发布、调整计划、关闭或取消生产订单", permissionControlForm, "显示并允许处理", permissionMethods("production_order", "save_production_order", "release_production_order", "adjust_production_order_plan", "close_production_order", "cancel_production_order"), businessUsageConditions)
	materialRead := out[PermissionMaterialRead]
	materialRead.Surfaces = append(materialRead.Surfaces, menuPermissionSurface("production-orders", "production-order-actions", "生产动作", "replace-production-material", "替换材料", permissionControlForm, "按权限查询和选择替换材料", permissionMethods("production_order", "adjust_production_order_plan"), businessUsageConditions))
	out[PermissionMaterialRead] = materialRead
	add(PermissionProductionFactRead,
		menuPermissionSurface("inbound", "warehouse-production-work", "成品入库与查货包装", "warehouse-receipt-work", "按成品收仓记录查询检验与包装进度", permissionControlSection, "允许查看", permissionMethods("production_wip", "list_warehouse_production_work"), businessUsageConditions),
		menuPermissionSurface("inbound", "completion", "成品入库", "completion-list", "成品入库记录", permissionControlSection, "允许查看", permissionMethods("operational_fact", "list_production_facts"), businessUsageConditions),
		menuPermissionSurface("outbound", "material-issue", "生产领料", "material-issue-list", "生产领料记录", permissionControlSection, "允许查看", permissionMethods("operational_fact", "list_production_facts"), businessUsageConditions),
		menuPermissionSurface("production-orders", "production-related-records", "关联生产记录", "production-fact-reference", "查看订单关联生产记录", permissionControlSection, "允许查看", append(permissionMethods("operational_fact", "list_production_facts"), permissionMethods("customer_config", "execute_production_exception_process")...), businessUsageConditions),
		menuPermissionSurface("production-progress", "production-progress", "生产记录", "production-fact-list", "生产记录列表", permissionControlPage, "允许进入并查看", permissionMethods("operational_fact", "list_production_facts"), businessUsageConditions),
		menuPermissionSurface("production-progress", "production-risks", "异常处理", "production-exception-decision-list", "异常处理申请", permissionControlSection, "允许查看", permissionMethods("operational_fact", "get_production_exception", "list_production_exceptions"), businessUsageConditions),
	)
	productionWIPReadMethods := append(
		permissionMethods("production_order", "get_production_order", "list_production_orders"),
		permissionMethods("production_wip", "get_production_wip")...,
	)
	productionWIPReadMethods = append(productionWIPReadMethods, permissionMethods("customer_config", "start_production_exception_approval_process", "get_production_exception_approval_process", "execute_production_exception_process")...)
	add(PermissionProductionWIPRead,
		menuPermissionSurface("production-progress", "production-execution", "生产执行", "production-wip-list", "跨单查看生产中订单的产品工序和当前事项", permissionControlSection, "允许查看", permissionMethods("production_wip", "list_production_wip", "get_production_wip"), businessUsageConditions),
		menuPermissionSurface("production-orders", "production-wip", "工序办理", "view-production-wip", "查看生产订单、路线、在制批次和质量关口", permissionControlSection, "允许查看", productionWIPReadMethods, businessUsageConditions),
		menuPermissionSurface("production-progress", "warehouse-production-work", "工序回货", "warehouse-return-work", "按在制批次查询工序回货及检验去向", permissionControlSection, "允许查看", permissionMethods("production_wip", "list_warehouse_production_work"), businessUsageConditions),
	)
	for _, permission := range []string{PermissionPMCPlanRead, PermissionProductionWIPRead} {
		usage := out[permission]
		usage.Surfaces = append(usage.Surfaces, menuPermissionSurface("production-monthly-cost", "production-monthly-cost", "月度成本", "monthly-cost-order-source", "读取试算工单及其产品来源", permissionControlPage, "允许查询工单", permissionMethods("production_order", "get_production_order", "list_production_orders"), append(append([]string{}, businessUsageConditions...), "还须具备财务报表读取权限")))
		out[permission] = usage
	}
	for _, permission := range []string{PermissionPMCPlanRead, PermissionProductionWIPRead, PermissionWarehouseInventoryRead} {
		usage := out[permission]
		usage.Surfaces = append(usage.Surfaces, menuPermissionSurface("production-orders", "production-order-actions", "物料需求与领料", "check-production-materials", "物料齐套", permissionControlButton, "读取订单用料；可领库存另受仓库权限约束", permissionMethods("production_order", "get_production_order_preparation"), businessUsageConditions))
		out[permission] = usage
	}
	addMenu(PermissionProductionWIPAssign, "production-orders", "production-wip", "工序办理", "assign-production-wip", "拆分、取消批次并安排本厂或外发", permissionControlButton, "显示并允许安排", permissionMethods("production_wip", "execute_production_wip_action", "prepare_production_outsourcing_order"), businessUsageConditions)
	addMenu(PermissionProductionWIPExecute, "production-orders", "production-wip", "工序办理", "execute-production-wip", "开始、完工、外发回仓和车间移交", permissionControlButton, "显示并允许办理", permissionMethods("production_wip", "execute_production_wip_action"), businessUsageConditions)
	addMenu(PermissionWarehousePackagingExecute, "production-orders", "production-wip", "成品查货包装", "execute-warehouse-packaging", "选择已入库成品、查货并完成包装", permissionControlButton, "显示并允许办理", permissionMethods("production_wip", "execute_production_wip_action"), businessUsageConditions)
	addMenu(PermissionPackagingMaterialConfirm, "production-orders", "production-wip", "工序办理", "confirm-packaging-material", "确认包材版面与包装版本", permissionControlButton, "显示并允许业务确认", permissionMethods("production_wip", "execute_production_wip_action"), businessUsageConditions)
	addMenu(PermissionProductionCompletionCreate, "production-orders", "production-order-actions", "生产动作", "create-production-completion", "登记生产完工", permissionControlButton, "显示并允许登记", permissionMethods("operational_fact", "create_production_completion_from_order", "save_production_completion_draft"), businessUsageConditions)
	add(PermissionProductionMaterialIssueCreate,
		menuPermissionSurface("production-orders", "production-order-actions", "生产动作", "create-production-material-issue", "登记生产领料", permissionControlButton, "显示并允许登记", permissionMethods("operational_fact", "create_production_material_issue_from_order", "save_production_material_issue_draft"), businessUsageConditions),
		menuPermissionSurface("production-progress", "production-fact-actions", "生产记录动作", "register-production-material-return", "登记余料退仓", permissionControlButton, "按原出库记录登记实退数量", permissionMethods("operational_fact", "create_production_material_return"), businessUsageConditions),
	)
	inboundConfirm := out[PermissionWarehouseInboundConfirm]
	inboundConfirm.Surfaces = append(inboundConfirm.Surfaces, menuPermissionSurface("production-progress", "production-fact-actions", "生产记录动作", "post-production-material-return", "确认余料入库", permissionControlButton, "确认或冲正原仓原批次余料入库", permissionMethods("operational_fact", "post_production_fact", "cancel_production_fact"), businessUsageConditions))
	out[PermissionWarehouseInboundConfirm] = inboundConfirm
	addMenu(PermissionProductionReplanSubmit, "production-orders", "production-order-actions", "生产动作", "replan-submit", "提交在制变更", permissionControlButton, "显示并允许处理", permissionMethods("production_order", "adjust_production_order_plan"), businessUsageConditions)
	addMenu(PermissionProductionReplanApprove, "production-orders", "production-order-actions", "生产动作", "replan-approve", "审批在制变更", permissionControlButton, "显示并允许处理", permissionMethods("production_order", "adjust_production_order_plan"), businessUsageConditions)
	addMenu(PermissionProductionReworkHandover, "production-progress", "production-fact-actions", "生产记录动作", "rework-handover", "核对返工退库实物", permissionControlButton, "显示并允许处理", permissionMethods("operational_fact", "confirm_production_rework_handover"), businessUsageConditions)
	addMenu(PermissionProductionReworkCreate, "production-progress", "production-fact-actions", "生产记录动作", "create-production-rework", "发起返工", permissionControlButton, "显示并允许发起", permissionMethods("operational_fact", "create_production_rework_from_completion", "save_production_rework_from_completion_draft"), businessUsageConditions)
	addMenu(PermissionProductionFactPost, "production-progress", "production-fact-actions", "生产记录动作", "post-production-fact", "确认返工记录", permissionControlButton, "显示并允许确认", permissionMethods("operational_fact", "post_production_fact"), businessUsageConditions)
	addMenu(PermissionProductionFactCancel, "production-progress", "production-fact-actions", "生产记录动作", "cancel-production-fact", "取消返工或待入库完工报告", permissionControlButton, "显示并允许取消", permissionMethods("operational_fact", "cancel_production_fact"), businessUsageConditions)
	addMenu(PermissionPMCRiskRead, "production-progress", "production-risks", "异常处理", "production-risk-list", "查看异常处理申请", permissionControlPage, "允许进入并查看", permissionMethods("operational_fact", "get_production_exception", "list_production_exceptions"), businessUsageConditions)
	addMenu(PermissionPMCRiskHandle, "production-progress", "production-risks", "异常处理", "handle-production-risk", "跟进异常处理", permissionControlButton, "显示并允许处理", nil, businessUsageConditions)

	// Mobile role entry permissions use explicit routes, not string-derived paths.
	addMobile := func(permissionKey string, roleKey string, pageLabel string, path string) {
		add(permissionKey, explicitPermissionSurface("mobile-"+roleKey+"-tasks", pageLabel, path, "mobile-tasks", "岗位任务", "mobile-task-entry", pageLabel, permissionControlMobileEntry, "允许进入岗位任务端", permissionMethods("workflow", "list_tasks", "get_task_board", "explain_action_access", "get_task_process_context", "get_task_handling_chain", "get_task_link", "list_exceptions", "list_task_events"), []string{permissionKey}, nil, mobileUsageConditions))
	}
	addMobile(PermissionMobileBossAccess, BossRoleKey, "老板岗位任务端", "/m/boss/tasks")
	addMobile(PermissionMobileSalesAccess, SalesRoleKey, "业务岗位任务端", "/m/sales/tasks")
	addMobile(PermissionMobilePurchaseAccess, PurchaseRoleKey, "采购岗位任务端", "/m/purchase/tasks")
	addMobile(PermissionMobileProductionAccess, ProductionRoleKey, "生产岗位任务端", "/m/production/tasks")
	addMobile(PermissionMobileWarehouseAccess, WarehouseRoleKey, "仓库岗位任务端", "/m/warehouse/tasks")
	addMobile(PermissionMobileQualityAccess, QualityRoleKey, "品质岗位任务端", "/m/quality/tasks")
	addMobile(PermissionMobileFinanceAccess, FinanceRoleKey, "财务岗位任务端", "/m/finance/tasks")
	addMobile(PermissionMobilePMCAccess, PMCRoleKey, "PMC 岗位任务端", "/m/pmc/tasks")
	addMobile(PermissionMobileEngineeringAccess, EngineeringRoleKey, "工程岗位任务端", "/m/engineering/tasks")

	for _, permission := range []string{PermissionFinanceInvoiceRead, PermissionFinanceInvoiceConfirm, PermissionFinancePayableRead, PermissionPurchaseReceiptRead, PermissionPurchaseOrderRead} {
		usage := out[permission]
		methods := permissionMethods("purchase", "get_purchase_invoice_check", "save_purchase_invoice_check")
		if permission == PermissionFinanceInvoiceConfirm {
			methods = permissionMethods("purchase", "save_purchase_invoice_check")
		}
		usage.Surfaces = append(usage.Surfaces, menuPermissionSurface("payables", "invoice-checks", "应付与对账", "invoice-check", "采购三单核对", permissionControlSection, "按发票权限查看或保存核对结果", methods, []string{"须同时具备对账、应付、发票、采购和收货读取权限，保存另需发票确认权限"}))
		usage.Surfaces = append(usage.Surfaces, menuPermissionSurface("inbound", "purchase-receipts", "采购入库", "invoice-check", "三单核对", permissionControlButton, "按发票权限查看或保存核对结果", methods, []string{"须同时可读采购订单、采购入库、应付和发票，保存另需发票确认权限。差异不阻止付款。"}))
		out[permission] = usage
	}

	for _, permission := range []string{PermissionPurchaseReceiptRead, PermissionWarehouseInboundRead, PermissionQualityInspectionRead, PermissionFinancePayableRead} {
		usage := out[permission]
		usage.Surfaces = append(usage.Surfaces, menuPermissionSurface("inbound", "purchase-receipts", "采购入库", "receipt-review", "收货核对", permissionControlSection, "收货或入库读取且可读质检，整单核对应付另验商业字段与应付读取", permissionMethods("purchase_order", "list_purchase_followups"), businessUsageConditions))
		out[permission] = usage
	}

	// Debug permissions never advertise a production product entry.
	addBackend(PermissionDebugSeed, permissionMethods("debug", "rebuild_business_chain_scenario", "seed_business_chain_scenario"), debugUsageConditions)
	addBackend(PermissionDebugCleanup, permissionMethods("debug", "clear_business_chain_scenario", "cleanup_business_chain_scenario"), debugUsageConditions)
	addBackend(PermissionDebugBusinessClear, permissionMethods("debug", "clear_business_data"), debugUsageConditions)
	addBackend(PermissionDebugBusinessChainRun, permissionMethods("debug", "rebuild_business_chain_scenario", "seed_business_chain_scenario", "clear_business_chain_scenario", "cleanup_business_chain_scenario"), debugUsageConditions)
	addBackend(PermissionDebugBusinessChainRead, permissionMethods("debug", "capabilities", "config"), debugUsageConditions)

	for _, permission := range []string{PermissionSalesOrderRead, PermissionSalesOrderItemRead, PermissionPMCPlanRead, PermissionProductionWIPRead, PermissionWorkflowTaskRead} {
		usage := out[permission]
		usage.Surfaces = append(usage.Surfaces, menuPermissionSurface("business-dashboard", "progress-sources", "来源进度", "progress-source-read", "按来源权限查看进度", permissionControlSection, "允许查看对应来源环节", permissionMethods("business", "list_progress", "list_progress_owner_options", "get_progress", "list_progress_tasks"), []string{"订单交付明细同时要求销售订单与明细读取；整单、生产与关联任务聚合另需全局看板权限"}))
		out[permission] = usage
	}
	for _, permission := range []string{PermissionEngineeringMaterialRead, PermissionSalesOrderRead, PermissionPurchaseOrderRead,
		PermissionPurchaseReceiptRead, PermissionWarehouseInboundRead, PermissionQualityInspectionRead, PermissionWarehouseInventoryRead} {
		usage := out[permission]
		usage.Surfaces = append(usage.Surfaces, PermissionUsageSurface{
			ControlKey: "material-preparation-check", ControlLabel: "物料齐套", ControlType: permissionControlBackend,
			Effect:         "按来源权限查看需求、采购、来料和可领量",
			BackendMethods: permissionMethods("purchase_order", "get_material_preparation_check"),
			Conditions:     []string{"按批准用料申请查询，收货与质检量要求全仓读取范围，可领量按可见仓库统计"},
		})
		out[permission] = usage
	}
	for _, doc := range auditDocuments {
		for _, permission := range doc.permissions {
			usage := out[permission]
			usage.Surfaces = append(usage.Surfaces, PermissionUsageSurface{
				ControlKey: "document-history-" + doc.key, ControlLabel: doc.label + "状态记录", ControlType: permissionControlBackend,
				Effect: "按单据读取权限查看这一张单据的关键变化", BackendMethods: permissionMethods("admin", "list_document_history"),
				Conditions: []string{"限单据类型和内部编号，另校验模块、来源、仓库范围和敏感字段权限"},
			})
			out[permission] = usage
		}
	}
	applySourceActionReadPermissionUsages(out)
	return out
}

func applySourceActionReadPermissionUsages(usages map[string]PermissionUsage) {
	for _, contract := range PublicSourceActionReadPermissionContracts() {
		method := PermissionBackendMethod{Domain: contract.Domain, Method: contract.Method}
		for _, rule := range contract.Rules {
			usage, ok := usages[rule.PermissionKey]
			if !ok || len(usage.Surfaces) == 0 {
				panic("source action references permission without usage: " + rule.PermissionKey)
			}
			if permissionUsageContainsBackendMethod(usage, method) {
				continue
			}
			usage.Surfaces[0].BackendMethods = append(usage.Surfaces[0].BackendMethods, method)
			usages[rule.PermissionKey] = usage
		}
	}
}

func permissionUsageContainsBackendMethod(usage PermissionUsage, method PermissionBackendMethod) bool {
	for _, surface := range usage.Surfaces {
		for _, candidate := range surface.BackendMethods {
			if candidate == method {
				return true
			}
		}
	}
	return false
}
