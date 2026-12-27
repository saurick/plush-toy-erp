// 预览页和配置检查共用执行边界。未声明开关不能证明已明确关闭。
export function inspectExtensionExecution(item) {
  return {
    previewOnly: item?.status === "preview_only",
    disabled: item?.runtimeEnabled === false,
    unbound: item?.handler == null && item?.module == null,
  };
}

// 只返回首个违规字段的位置，前端不需要读取或展示该字段的内容。
export function forbiddenCustomerPayloadPath(value, currentPath = "customerPackage") {
  if (!value || typeof value !== "object") return null;
  for (const key of Object.keys(value)) {
    const path = `${currentPath}.${key}`;
    if (customerPackageSchema.forbiddenPayloadKeys.includes(key)) return path;
    const nested = forbiddenCustomerPayloadPath(value[key], path);
    if (nested) return nested;
  }
  return null;
}

export const customerPackageSchema = Object.freeze({
  schemaKey: "customer-package-schema-v1",
  status: "draft_schema",
  runtimeEnabled: false,
  // Leave space for the manifest's -config suffix and content hash.
  draftCustomerKeyMaxLength: 32,
  draftCustomerNameMaxLength: 160,
  moduleStates: Object.freeze({
    enabled: "启用",
    read_only: "只读",
    disabled: "关闭",
  }),
  defaultModuleState: "enabled",
  defaultFieldVisible: true,
  requiredTopLevelKeys: Object.freeze([
    "customerKey",
    "packageKey",
    "status",
    "runtimeEnabled",
    "sourcePolicy",
    "boundaries",
    "workflows",
    "businessFlows",
    "stateMachines",
    "processPolicies",
    "extensionPoints",
  ]),
  allowedStatuses: Object.freeze(["draft", "preview_only", "release_ready"]),
  allowedRuntimeProcessSelectionKeys: Object.freeze([
    "processKey",
    "processVersion",
    "variantKey",
    "businessRefType",
  ]),
  allowedRuntimeProcessSelections: Object.freeze([
    Object.freeze({
      processKey: "sales_order_acceptance",
      processVersion: "v1",
      variantKeys: Object.freeze([
        "approval_pmc",
        "approval_engineering_pmc",
      ]),
      businessRefType: "sales_order",
    }),
    Object.freeze({
      processKey: "material_supply",
      processVersion: "v1",
      variantKeys: Object.freeze(["purchase_order_approval"]),
      businessRefType: "purchase_order",
    }),
    Object.freeze({
      processKey: "finished_goods_delivery",
      processVersion: "v1",
      variantKeys: Object.freeze(["shipment_finance_approval"]),
      businessRefType: "shipment",
    }),
    Object.freeze({
      processKey: "finance_payment_approval",
      processVersion: "v1",
      variantKeys: Object.freeze(["approval_post"]),
      businessRefType: "finance_payment",
    }),
    Object.freeze({
      processKey: "inventory_adjustment_approval",
      processVersion: "v1",
      variantKeys: Object.freeze(["manual_adjustment_approval"]),
      businessRefType: "inventory_operation",
    }),
    Object.freeze({
      processKey: "production_exception_approval",
      processVersion: "v1",
      variantKeys: Object.freeze(["exception_decision_approval"]),
      businessRefType: "production_exception_decision",
    }),
  ]),
  allowedWorkflowNodeTypes: Object.freeze([
    "human_task",
    "approval",
    "domain_command_preview",
    "wait_event",
    "end",
  ]),
  allowedPolicyKinds: Object.freeze([
    "skip_policy",
    "auto_generate_policy",
    "close_policy",
  ]),
  allowedProcessPolicyRuleKeys: Object.freeze([
    "key",
    "when",
    "decision",
    "action",
    "note",
  ]),
  requiredProcessPolicyRuleTriggerKeys: Object.freeze(["key", "when"]),
  requiredProcessPolicyRuleResultKeys: Object.freeze(["decision", "action"]),
  forbiddenProcessPolicyRuleKeys: Object.freeze([
    "handler",
    "module",
    "runtimeEnabled",
    "runtime_enabled",
    "writesFact",
    "writes_fact",
    "writesInventoryFacts",
    "writesShipmentFacts",
    "writesFinanceFacts",
  ]),
  allowedPrintTemplateKeys: Object.freeze([
    "material-purchase-contract",
    "processing-contract",
  ]),
  allowedPrintPartyDefaultKeys: Object.freeze([
    "buyerCompany",
    "buyerContact",
    "buyerPhone",
    "buyerAddress",
    "buyerSigner",
  ]),
  requiredPrintPartyDefaultKeys: Object.freeze([
    "buyerCompany",
    "buyerContact",
    "buyerAddress",
  ]),
  allowedFieldPolicyOverrideKeys: Object.freeze([
    "surfaceKey",
    "fieldKey",
    "visible",
    "reason",
  ]),
  requiredFieldPolicyOverrideKeys: Object.freeze([
    "surfaceKey",
    "fieldKey",
    "visible",
  ]),
  requiredBoundaryFalseKeys: Object.freeze([
    "createsTenant",
    "changesSchema",
    "changesMigration",
    "changesBackendRbac",
    "changesWorkflowFactRules",
    "changesRuntimeLoader",
    "executesImport",
    "executesRealImport",
    "writesFacts",
    "writesInventoryFacts",
    "writesShipmentFacts",
    "writesFinanceFacts",
  ]),
  forbiddenPayloadKeys: Object.freeze([
    "rows",
    "rawRows",
    "rawValues",
    "records",
    "secrets",
    "secret",
    "sql",
    "go",
    "js",
  ]),
  forbiddenTargets: Object.freeze([
    "tenant_id",
    "schema",
    "migration",
    "rbac",
    "inventory_txns",
    "inventory_balances",
    "shipments",
    "shipment_items",
    "finance_facts",
    "workflow_done_to_fact_posted",
    "shipping_released_to_shipped",
  ]),
  previewSections: Object.freeze([
    "identity",
    "runtimeProcessSelections",
    "workflows",
    "businessFlows",
    "stateMachines",
    "processPolicies",
    "extensionPoints",
    "printTemplateDefaults",
    "guardrails",
  ]),
});
