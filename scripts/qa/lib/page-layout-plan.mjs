// 常规变更复用页面测量。共享外观或容器变更另在代表页面切换密度、展开弹层。
export const LAYOUT_SCENARIO = "page-layout-boundaries";
export const DARK_WORKBENCH_SCENARIO = "page-layout-workbench-dark";

export function layoutScenarios(routes) {
  if (!routes.length) return [];
  return routes.some((route) => route.startsWith("/__dev/"))
    ? [LAYOUT_SCENARIO, DARK_WORKBENCH_SCENARIO]
    : [LAYOUT_SCENARIO];
}

export const LAYOUT_WIDTHS = Object.freeze([1440, 1024]);
const permission = "/erp/system/permissions";
const purchase = "/erp/purchase/accessories";
const flow = "/__dev/flow-explorer";
const records = "/__dev/product-core";
const design = "/__dev/ui-design?page=controls&control=workbench-layout";
const progress = "/erp/business-dashboard";
const erpSamples = [permission, purchase, progress, "/erp/dashboard", "/erp/print-center"];
export const DIAGNOSTIC_ROUTE = "/__dev/quality-gates?view=run";
const workbenchSamples = [flow, records, design, DIAGNOSTIC_ROUTE];
export const LAYOUT_SAMPLES = Object.freeze([...erpSamples, ...workbenchSamples].sort());
const owners = [
  [/permission|ApprovalResponsibility/iu, permission],
  [/Print|template/iu, "/erp/print-center"],
  [/Workbench/iu, "/erp/dashboard"],
  [/BusinessDashboard|progress-board/iu, progress],
  [/Dashboard|TaskBoard|task-board/iu, "/erp/task-board"],
  [/master-?data/iu, "/erp/master/materials"],
  [/SalesOrder|sales-order/iu, "/erp/sales/project-orders/sales-orders"],
  [/Outsourcing/iu, "/erp/purchase/processing-contracts"],
  [/BOMVersion/iu, "/erp/purchase/material-bom"],
  [/Purchase/iu, purchase],
  [/ProductionMonthly|MonthlyMaterialReview|ProductionCostPanel|ProductionBOMImpact|CostGrid/iu, "/erp/production/monthly-cost"],
  [/ProductionOrder/iu, "/erp/production/orders"],
  [/ProductionException/iu, "/erp/production/progress?display=exceptions"],
  [/OperationalFact/iu, "/erp/production/progress"],
  [/QualityInspection/iu, "/erp/production/quality-inspections"],
  [/Inventory/iu, "/erp/warehouse/inventory"],
  [/Shipment/iu, "/erp/warehouse/shipments"],
  [/Warehouse/iu, "/erp/warehouse/inbound"],
  [/FinancePayment/iu, "/erp/finance/payments"],
  [/AuditLog/iu, "/erp/system/audit-logs"],
];

const sharedLayout = [
  /^web\/src\/common\/(?:theme|styles|components\/(?:layout|drawer|modal|overlay|select|navigation|table|theme))\//u,
  /^web\/src\/common\/components\/(?:SearchInput|AppTable|Appearance)/u,
  /^web\/src\/erp\/(?:components\/(?:business-list|business-form)\/|styles\/app\/(?:design-tokens|theme-overrides|shell-admin|business-(?:tables|modals|form|responsive|control)|control|table-density))/u,
  /^web\/src\/dev-workbench\/(?:components\/(?:Workbench|DevPageHeader|DevPageNav)|styles\/(?:dev-workbench-|dev-navigation|product-overrides))/u,
  /^web\/scripts\/style-l1\/(?:pageLayout|tableDensity)/u,
  /^scripts\/qa\/(?:lib\/(?:page-layout-plan|browser-evidence)|ci-quality-stage-lane|ci-quality-shard|ci-quality-aggregate)\.mjs$/u,
]

export function selectLayoutPlan(files) {
  if (!Array.isArray(files) || files.some((file) => typeof file !== "string" || !file)) {
    throw new Error("布局检查缺少有效的 CI 变更清单");
  }
  const routes = new Set();
  let layoutDensity = false;
  for (const file of files) {
    if (/\.test\.|\/__tests__\/|^web\/src\/erp\/mobile\//u.test(file)) continue;
    if (sharedLayout.some((pattern) => pattern.test(file))) layoutDensity = true;
    if (/^web\/src\/erp\//u.test(file)) {
      const owner = owners.find(([pattern]) => pattern.test(file));
      if (owner) routes.add(owner[1]);
      else erpSamples.forEach((route) => routes.add(route));
      if (/business-list|styles\/app|router\.jsx/u.test(file)) routes.add(records);
      if (/design-tokens|theme-overrides/u.test(file)) workbenchSamples.forEach((route) => routes.add(route));
    } else if (/^web\/src\/dev-workbench\//u.test(file)) {
      if (/DevProductCore|product-changes/u.test(file)) routes.add(records);
      else if (/BusinessScenarioMap|DevFlowExplorer|flow-explorer/u.test(file)) routes.add(flow);
      else workbenchSamples.forEach((route) => routes.add(route));
    } else if (/^web\/src\/|^web\/scripts\/style-l1\/(globalSurfaceScenarios|pageLayout|buttonSpacingAssertions|businessTableAssertions)|^scripts\/qa\/(lib\/(?:page-layout-plan|browser-evidence)|ci-quality-stage-lane|ci-quality-shard|ci-quality-aggregate)\.mjs$/u.test(file)) {
      LAYOUT_SAMPLES.forEach((route) => routes.add(route));
    }
  }
  if (layoutDensity) {
    routes.add(permission);
    routes.add(records);
  }
  return { layoutRoutes: [...routes].sort(), layoutDensity };
}

export const CONSERVATIVE_LAYOUT_ROUTES = Object.freeze(
  [...new Set([...LAYOUT_SAMPLES, ...owners.map(([, route]) => route)])].sort(),
);
export const LAYOUT_CONSERVATIVE_FULL_SENTINEL = "CONSERVATIVE_FULL";
export const LAYOUT_RANGE_PATTERN = /^(?:[0-9a-f]{40}|HEAD\^)\.\.\.?HEAD$/u;

export function resolvePlanLayout(plan) {
  const changedFiles = plan?.changedFiles;
  if (!Array.isArray(changedFiles) || changedFiles.some((file) => typeof file !== "string" || !file)) {
    throw new Error("布局检查缺少有效的 CI 变更清单");
  }
  const mode = plan?.layoutMode;
  if (mode === "conservative-full") {
    if (
      plan.layoutRange !== null &&
      plan.layoutRange !== undefined &&
      plan.layoutRange !== LAYOUT_CONSERVATIVE_FULL_SENTINEL
    ) {
      throw new Error("保守全量布局模式的 layoutRange 不合法");
    }
    return Object.freeze({
      layoutRoutes: [...CONSERVATIVE_LAYOUT_ROUTES],
      layoutDensity: true,
    });
  }
  if (mode !== "cumulative") {
    throw new Error("布局检查缺少有效的累计布局模式（layoutMode）");
  }
  if (
    typeof plan.layoutRange !== "string" ||
    !LAYOUT_RANGE_PATTERN.test(plan.layoutRange)
  ) {
    throw new Error("布局检查缺少合法的累计布局范围（layoutRange）");
  }
  const layoutFiles = plan.layoutChangedFiles;
  if (!Array.isArray(layoutFiles) || layoutFiles.some((file) => typeof file !== "string" || !file)) {
    throw new Error("布局检查缺少有效的累计布局变更清单");
  }
  const layoutSet = new Set(layoutFiles);
  if (layoutSet.size !== layoutFiles.length) {
    throw new Error("累计布局变更清单包含重复路径");
  }
  if (changedFiles.some((file) => !layoutSet.has(file))) {
    throw new Error("累计布局变更清单未完整覆盖本次推送变更");
  }
  return selectLayoutPlan(layoutFiles);
}

export function selectLayoutRoutes(files) {
  return selectLayoutPlan(files).layoutRoutes;
}

// 仅汇总尺寸，避免把行内容、输入值或客户标识写入回执。
export function validDensityEvidence(evidence) {
  const positive = (value) => Number.isFinite(value) && value > 0;
  const validTable = (samples) => {
    if (!Array.isArray(samples) || samples.length !== 3) return false;
    const [standard, compact, restored] = samples;
    return samples.every((row) => positive(row?.height) && Array.isArray(row.padding) &&
      row.padding.length > 0 && row.padding.every((value) => Number.isFinite(value) && value >= 0)) &&
      standard.height > compact.height && compact.height >= 42 &&
      compact.padding.length === standard.padding.length &&
      compact.padding.some((value, i) => value < standard.padding[i]) &&
      restored.height === standard.height &&
      JSON.stringify(restored.padding) === JSON.stringify(standard.padding);
  };
  const same = (a, b) => Array.isArray(a) && JSON.stringify(a) === JSON.stringify(b);
  const { modal, drawer, split } = evidence || {};
  return validTable(evidence?.erp) && validTable(evidence?.workbench) &&
    positive(evidence.durationMs) && [modal, drawer, split].every((part) => positive(part?.width)) &&
    [modal, drawer].every((part) => Number.isFinite(part.overflow) && part.overflow <= 1 &&
      Number.isFinite(part.overlap) && part.overlap <= 1) &&
    Array.isArray(modal.panel) && modal.panel.length === 4 && modal.panel.every(positive) &&
    same(modal.header, modal.panel) && same(modal.footer, modal.panel) && same(modal.body, [0, 0, 0, 0]) &&
    same(drawer.header, [10, 16, 10, 16]) && same(drawer.body, [16, 16, 16, 16]) &&
    positive(split.inset) && split.inset === split.expected &&
    positive(split.grip) && Number.isFinite(split.gap) && Math.abs(split.gap - split.grip) <= 1 &&
    Number.isFinite(split.offset) && split.offset >= 0 && split.offset <= 1;
}
