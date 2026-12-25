package biz

import (
	"reflect"
	"testing"
)

func TestBuiltinPermissionUsageRegistryCoversEveryDefinition(t *testing.T) {
	definitions := AllPermissionDefinitions()
	definitionKeys := make(map[string]struct{}, len(definitions))
	for _, definition := range definitions {
		definitionKeys[definition.Key] = struct{}{}
		usage, ok := PermissionUsageFor(definition.Key)
		if !ok {
			t.Errorf("permission %q has no explicit usage", definition.Key)
			continue
		}
		if usage.PermissionKey != definition.Key {
			t.Errorf("permission %q usage key = %q", definition.Key, usage.PermissionKey)
		}
		if len(usage.Surfaces) == 0 {
			t.Errorf("permission %q has no usage surface", definition.Key)
		}
	}
	for permissionKey := range builtinPermissionUsages {
		if _, ok := definitionKeys[permissionKey]; !ok {
			t.Errorf("usage registry contains unknown permission %q", permissionKey)
		}
	}
}

func TestBuiltinPermissionUsageSurfacesAreCompleteAndMenuAligned(t *testing.T) {
	menus := make(map[string]AdminMenu, len(builtinAdminMenus))
	for _, menu := range BuiltinAdminMenus() {
		menus[menu.Key] = menu
	}

	for _, usage := range BuiltinPermissionUsages() {
		seenControls := make(map[string]struct{}, len(usage.Surfaces))
		for _, surface := range usage.Surfaces {
			if surface.ControlKey == "" || surface.ControlLabel == "" || surface.ControlType == "" {
				t.Errorf("permission %q has incomplete control metadata: %#v", usage.PermissionKey, surface)
			}
			controlIdentity := surface.PageKey + "/" + surface.SectionKey + "/" + surface.ControlKey
			if _, exists := seenControls[controlIdentity]; exists {
				t.Errorf("permission %q repeats control %q", usage.PermissionKey, controlIdentity)
			}
			seenControls[controlIdentity] = struct{}{}
			for _, method := range surface.BackendMethods {
				if method.Domain == "" || method.Method == "" {
					t.Errorf("permission %q has incomplete backend method: %#v", usage.PermissionKey, method)
				}
			}

			if usage.BackendOnly || surface.ControlType == permissionControlBackend {
				if surface.ControlType != permissionControlBackend || (!usage.BackendOnly && len(surface.BackendMethods) == 0) ||
					surface.PageKey != "" || surface.PageLabel != "" || surface.PagePath != "" || surface.SectionKey != "" || surface.SectionLabel != "" {
					t.Errorf("permission %q has invalid backend-only control %#v", usage.PermissionKey, surface)
				}
				continue
			}
			if surface.PageKey == "" || surface.PageLabel == "" || surface.PagePath == "" || surface.SectionKey == "" || surface.SectionLabel == "" {
				t.Errorf("permission %q has incomplete page metadata: %#v", usage.PermissionKey, surface)
				continue
			}
			if menu, ok := menus[surface.PageKey]; ok {
				if surface.PageLabel != menu.Label || surface.PagePath != menu.Path {
					t.Errorf("permission %q page %q drifted from menu: surface=%#v menu=%#v", usage.PermissionKey, surface.PageKey, surface, menu)
				}
				if !reflect.DeepEqual(surface.RequiredAny, menu.RequiredAny) || !reflect.DeepEqual(surface.RequiredAll, menu.RequiredAll) {
					t.Errorf("permission %q page %q requirements drifted: any=%v/%v all=%v/%v", usage.PermissionKey, surface.PageKey, surface.RequiredAny, menu.RequiredAny, surface.RequiredAll, menu.RequiredAll)
				}
			}
		}
	}
}

func TestEveryMenuRequirementHasMatchingPermissionUsage(t *testing.T) {
	for _, menu := range BuiltinAdminMenus() {
		permissionKeys := append(append([]string(nil), menu.RequiredAny...), menu.RequiredAll...)
		for _, permissionKey := range permissionKeys {
			usage, ok := PermissionUsageFor(permissionKey)
			if !ok {
				t.Errorf("menu %q requires unregistered permission %q", menu.Key, permissionKey)
				continue
			}
			found := false
			for _, surface := range usage.Surfaces {
				if surface.PageKey == menu.Key {
					found = true
					break
				}
			}
			if !found {
				t.Errorf("menu %q requirement %q has no matching usage surface", menu.Key, permissionKey)
			}
		}
	}
}

func TestWorkflowBusinessPagesRegisterTheirInitialTaskRead(t *testing.T) {
	usage, ok := PermissionUsageFor(PermissionWorkflowTaskRead)
	if !ok {
		t.Fatal("workflow task read usage missing")
	}
	requiredPages := map[string]bool{
		"production-scheduling": false,
		"production-exceptions": false,
	}
	for _, surface := range usage.Surfaces {
		if _, required := requiredPages[surface.PageKey]; !required {
			continue
		}
		for _, method := range surface.BackendMethods {
			if method.Domain == "workflow" && method.Method == "list_tasks" {
				requiredPages[surface.PageKey] = true
			}
		}
	}
	for pageKey, found := range requiredPages {
		if !found {
			t.Errorf("workflow business page %q has no workflow.task.read list_tasks surface", pageKey)
		}
	}

	qualityUsage, ok := PermissionUsageFor(PermissionQualityInspectionRead)
	if !ok {
		t.Fatal("quality inspection read usage missing")
	}
	for _, surface := range qualityUsage.Surfaces {
		if surface.PageKey == "production-exceptions" {
			t.Fatalf("quality inspection read must not advertise an absent production exception surface: %#v", surface)
		}
	}
}

func TestTaskTrajectorySurfacesRegisterProcessContextAndTaskEvents(t *testing.T) {
	requiredMethods := map[string]bool{
		"get_task_process_context": false,
		"list_task_events":         false,
	}
	assertMethods := func(t *testing.T, usage PermissionUsage, pageKey string) {
		t.Helper()
		found := make(map[string]bool, len(requiredMethods))
		for _, surface := range usage.Surfaces {
			if surface.PageKey != pageKey {
				continue
			}
			for _, method := range surface.BackendMethods {
				if method.Domain != "workflow" {
					continue
				}
				if _, required := requiredMethods[method.Method]; required {
					found[method.Method] = true
				}
			}
		}
		for method := range requiredMethods {
			if !found[method] {
				t.Errorf("page %q has no workflow.%s usage", pageKey, method)
			}
		}
	}

	taskReadUsage, ok := PermissionUsageFor(PermissionWorkflowTaskRead)
	if !ok {
		t.Fatal("workflow task read usage missing")
	}
	for _, surface := range taskReadUsage.Surfaces {
		if surface.PageKey == "global-dashboard" {
			t.Fatal("工作概览汇总不承接任务读取")
		}
	}
	assertMethods(t, taskReadUsage, "task-board")

	mobilePermissions := map[string]string{
		PermissionMobileBossAccess:        "mobile-boss-tasks",
		PermissionMobileSalesAccess:       "mobile-sales-tasks",
		PermissionMobilePurchaseAccess:    "mobile-purchase-tasks",
		PermissionMobileProductionAccess:  "mobile-production-tasks",
		PermissionMobileWarehouseAccess:   "mobile-warehouse-tasks",
		PermissionMobileQualityAccess:     "mobile-quality-tasks",
		PermissionMobileFinanceAccess:     "mobile-finance-tasks",
		PermissionMobilePMCAccess:         "mobile-pmc-tasks",
		PermissionMobileEngineeringAccess: "mobile-engineering-tasks",
	}
	for permissionKey, pageKey := range mobilePermissions {
		usage, exists := PermissionUsageFor(permissionKey)
		if !exists {
			t.Errorf("mobile permission %q usage missing", permissionKey)
			continue
		}
		assertMethods(t, usage, pageKey)
	}
}

func TestPrimaryBackendReadPagePermissionsGuardTheirMenuEntries(t *testing.T) {
	definitions := make(map[string]PermissionDefinition, len(AllPermissionDefinitions()))
	for _, definition := range AllPermissionDefinitions() {
		definitions[definition.Key] = definition
	}
	menus := make(map[string]AdminMenu, len(BuiltinAdminMenus()))
	for _, menu := range BuiltinAdminMenus() {
		menus[menu.Key] = menu
	}

	for _, usage := range BuiltinPermissionUsages() {
		definition, ok := definitions[usage.PermissionKey]
		if !ok || definition.Action != "read" {
			continue
		}
		for _, surface := range usage.Surfaces {
			if surface.ControlType != permissionControlPage ||
				surface.SectionKey != surface.PageKey ||
				len(surface.BackendMethods) == 0 {
				continue
			}
			menu, ok := menus[surface.PageKey]
			if !ok {
				continue
			}
			requirements := append(append([]string(nil), menu.RequiredAny...), menu.RequiredAll...)
			if !PermissionSetHasAll(PermissionKeySet(requirements), usage.PermissionKey) {
				t.Errorf(
					"page %q calls backend read methods under %q but its menu is guarded by any=%v all=%v",
					menu.Key,
					usage.PermissionKey,
					menu.RequiredAny,
					menu.RequiredAll,
				)
			}
		}
	}
}

func TestDebugPermissionsAreBackendOnly(t *testing.T) {
	for _, definition := range AllPermissionDefinitions() {
		if definition.Class != PermissionClassDebug {
			continue
		}
		usage, ok := PermissionUsageFor(definition.Key)
		if !ok || !usage.BackendOnly {
			t.Errorf("debug permission %q must be backend-only, usage=%#v", definition.Key, usage)
			continue
		}
		for _, surface := range usage.Surfaces {
			if surface.PagePath != "" {
				t.Errorf("debug permission %q exposes product path %q", definition.Key, surface.PagePath)
			}
		}
	}
}

func TestPermissionUsageForReturnsDefensiveCopy(t *testing.T) {
	first, ok := PermissionUsageFor(PermissionCustomerRead)
	if !ok || len(first.Surfaces) == 0 {
		t.Fatal("customer read usage missing")
	}
	first.Surfaces[0].PagePath = "/mutated"
	first.Surfaces[0].RequiredAny[0] = "mutated.permission"

	second, ok := PermissionUsageFor(PermissionCustomerRead)
	if !ok {
		t.Fatal("customer read usage missing after mutation")
	}
	if second.Surfaces[0].PagePath == "/mutated" || second.Surfaces[0].RequiredAny[0] == "mutated.permission" {
		t.Fatalf("registry leaked mutable slices: %#v", second)
	}
}

func TestProductionMaterialIssuePermissionUsageNamesExactSourceDrivenMethods(t *testing.T) {
	usage, ok := PermissionUsageFor(PermissionProductionMaterialIssueCreate)
	if !ok || usage.BackendOnly || len(usage.Surfaces) != 2 {
		t.Fatalf("production material issue usage=%#v ok=%v", usage, ok)
	}
	surface := usage.Surfaces[0]
	if surface.ControlKey != "create-production-material-issue" || len(surface.BackendMethods) != 2 ||
		surface.BackendMethods[0].Domain != "operational_fact" ||
		surface.BackendMethods[0].Method != "create_production_material_issue_from_order" ||
		surface.BackendMethods[1].Domain != "operational_fact" ||
		surface.BackendMethods[1].Method != "save_production_material_issue_draft" {
		t.Fatalf("production material issue usage surface=%#v", surface)
	}
	materialReturn := usage.Surfaces[1]
	if materialReturn.PageKey != "production-progress" || materialReturn.ControlKey != "register-production-material-return" ||
		!reflect.DeepEqual(materialReturn.BackendMethods, permissionMethods("operational_fact", "create_production_material_return")) {
		t.Fatalf("production material return usage surface=%#v", materialReturn)
	}
}

func TestQualityPermissionUsageCoversOutsourcingReturnSourceCommands(t *testing.T) {
	readUsage, ok := PermissionUsageFor(PermissionQualityInspectionRead)
	if !ok {
		t.Fatal("quality inspection read usage missing")
	}
	createUsage, ok := PermissionUsageFor(PermissionQualityInspectionCreate)
	if !ok {
		t.Fatal("quality inspection create usage missing")
	}

	hasMethod := func(usage PermissionUsage, pageKey, method string) bool {
		for _, surface := range usage.Surfaces {
			if surface.PageKey != pageKey {
				continue
			}
			for _, backendMethod := range surface.BackendMethods {
				if backendMethod.Domain == "quality" && backendMethod.Method == method {
					return true
				}
			}
		}
		return false
	}

	if !hasMethod(readUsage, "processing-contracts", "list_outsourcing_return_quality_inspections") {
		t.Fatalf("quality read usage missing outsourcing return list: %#v", readUsage)
	}
	if !hasMethod(createUsage, "processing-contracts", "create_quality_inspection_from_outsourcing_return") {
		t.Fatalf("quality create usage missing outsourcing return command: %#v", createUsage)
	}
	if !hasMethod(createUsage, "shipments", "create_finished_goods_quality_inspection_draft") {
		t.Fatalf("quality create usage missing shipment finished goods command: %#v", createUsage)
	}
}

func TestPurchaseReturnCreatePermissionUsageCoversReceiptAndQualitySources(t *testing.T) {
	usage, ok := PermissionUsageFor(PermissionPurchaseReturnCreate)
	if !ok || usage.BackendOnly {
		t.Fatalf("purchase return create usage=%#v ok=%v", usage, ok)
	}

	hasMethod := func(pageKey, method string) bool {
		for _, surface := range usage.Surfaces {
			if surface.PageKey != pageKey {
				continue
			}
			for _, backendMethod := range surface.BackendMethods {
				if backendMethod.Domain == "purchase" && backendMethod.Method == method {
					return true
				}
			}
		}
		return false
	}

	if !hasMethod("inbound", "create_purchase_return_from_receipt") {
		t.Fatalf("purchase return create usage missing receipt source: %#v", usage)
	}
	if !hasMethod("quality-inspections", "create_purchase_return_from_quality_inspection") {
		t.Fatalf("purchase return create usage missing quality source: %#v", usage)
	}
}

func TestFinancePayablePermissionUsageCoversSourcePages(t *testing.T) {
	usage, ok := PermissionUsageFor(PermissionFinancePayableConfirm)
	if !ok {
		t.Fatal("finance payable confirm usage missing")
	}
	hasMethod := func(pageKey, method string) bool {
		for _, surface := range usage.Surfaces {
			if surface.PageKey != pageKey {
				continue
			}
			for _, backendMethod := range surface.BackendMethods {
				if backendMethod.Domain == "operational_fact" && backendMethod.Method == method {
					return true
				}
			}
		}
		return false
	}
	if !hasMethod("inbound", "create_payable_from_purchase_receipt") {
		t.Fatalf("finance payable usage missing purchase receipt source: %#v", usage)
	}
	if !hasMethod("processing-contracts", "create_payable_from_outsourcing_return") {
		t.Fatalf("finance payable usage missing outsourcing return source: %#v", usage)
	}
	if !hasMethod("payables", "post_finance_fact") {
		t.Fatalf("finance payable usage missing payable status action: %#v", usage)
	}
}
