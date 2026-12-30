import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { discoverWebUnitTests } from "../../web/scripts/runUnitTests.mjs";

import {
  buildAffectedPlan,
  collectChangedFiles,
  formatPlan,
  selectPrePushProfile,
} from "./affected.mjs";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);


const webSuite = new Set(discoverWebUnitTests().map((file) => "web/" + file));
function executionCount(plan, file) {
  return plan.commands.filter(({ id, args }) =>
    id === "web-test" ? webSuite.has(file) : id.startsWith("node-tests:") && args.includes(file),
  ).length;
}

function ids(plan) {
  return plan.commands.map((item) => item.id);
}

test("affected: 页面与共享组件变更检查正文直显，完整 Web 测试复用同一检查", () => {
  for (const file of [
    "web/src/common/components/navigation/Directory.jsx",
    "web/src/erp/components/bom/BOMMaterialGroupsForm.jsx",
    "web/src/dev-workbench/components/DevIntegrationCallDetails.jsx",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const count = selectedTests(plan).filter((suite) => suite.endsWith("/contentVisibility.test.mjs")).length;
    assert.equal(count + Number(ids(plan).includes("web-test")), 1, file);
  }
});

test("新绘图调用所在的前端页面必须进入图源检查", () => {
  for (const file of ["web/src/common/components/navigation/Directory.jsx", "web/src/dev-workbench/components/DevIntegrationCallDetails.jsx"]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(selectedTests(plan).includes("web/scripts/style-l1/diagramGeometry.test.mjs") || ids(plan).includes("web-test"), file);
  }
});

test("图形源码、样式、场景和门禁本身都不能被推送短检查过滤", () => {
  const testFile = "web/scripts/style-l1/diagramGeometry.test.mjs";
  for (const file of [
    "web/src/dev-workbench/styles/dev-infrastructure.css",
    "web/src/dev-workbench/config/devWorkbenchTopology.mjs",
    "web/src/dev-workbench/pages/delivery/DeliveryWorkspace.jsx",
    "web/src/common/components/diagram/wireGeometry.mjs",
    "web/scripts/style-l1/diagramGeometryChecks.mjs",
    "scripts/qa/lib/diagram-gate.mjs",
    "scripts/git-hooks/pre-commit.sh",
    testFile,
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(plan.prePushNodeTests.includes(testFile), file);
    assert(selectedTests(plan).includes(testFile) || ids(plan).includes("web-test") || plan.localGate === "full", file);
  }
});

test("routing changes select geometry tests and all three rendered graph checks", () => {
  for (const file of [
    "web/src/common/components/diagram/diagramRouting.mjs",
    "web/src/common/components/diagram/mermaidFlowRouting.mjs",
    "web/src/dev-workbench/config/devBusinessChainDesignView.mjs",
    "web/src/dev-workbench/components/flow-state/businessScenarioMapLayout.mjs",
    "web/scripts/style-l1/diagramRoutingAssertions.mjs",
    "web/scripts/style-l1/diagramGeometryChecks.mjs",
    "web/scripts/style-l1/diagramGeometrySources.mjs",
    "web/src/dev-workbench/config/devWorkbenchTopology.mjs",
    "web/src/dev-workbench/pages/delivery/DeliveryWorkspace.jsx",
    "web/src/dev-workbench/components/DevTestingOverview.jsx",
    "web/src/dev-workbench/components/WorkbenchTopology.jsx",
    "web/scripts/style-l1/diagramFitMeasurements.mjs",
    "web/scripts/style-l1/diagramNativeViewers.mjs",
    "web/src/dev-workbench/components/flow-state/BusinessChainDesignViewport.jsx",
    "web/src/dev-workbench/config/devIntegrationArchitectureSvg.mjs",
    "web/src/dev-workbench/config/devIntegrationDiagramLayout.mjs",
    "web/src/dev-workbench/config/devProjectGraphLayout.mjs",
    "web/scripts/style-l1/mermaidGraphAssertions.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const browser = plan.followUps.find(({ id }) => id === "diagram-routing-browser");
    for (const scenario of ["dev-diagram-geometry", "dev-ui-component-directory-search", "dev-flow-explorer-scenes", "dev-flow-explorer-production-routing", "dev-mermaid-state-rule-coverage", "dev-mermaid-definition-coverage", "dev-mermaid-business-interaction"]) {
      assert.ok(browser?.text.includes(scenario), file);
    }
    for (const suite of ["web/scripts/style-l1/diagramGeometry.test.mjs", "web/src/common/components/diagram/mermaidFlowLayout.test.mjs", "web/src/dev-workbench/config/devDiagramRouting.test.mjs"]) {
      assert.ok(plan.commands.some(({ args }) => args?.includes(suite)), file);
    }
  }
});

test("shared diagram semantics select workbench and ERP consumer verification", () => {
  for (const file of [
    "web/src/common/components/diagram/diagramSemantics.mjs",
    "web/src/common/components/diagram/DiagramViewControls.jsx",
    "web/src/common/components/diagram/diagramViewControls.css",
    "web/src/common/components/diagram/mermaidIcons.jsx",
    "web/src/common/components/diagram/DiagramViewer.jsx",
    "web/src/common/components/diagram/MermaidRenderer.jsx",
    "web/src/common/components/markdown/index.jsx",
    "web/src/common/theme/erpThemePalette.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const followUp = plan.followUps.find(({ id }) => id === "shared-visual-semantics-browser");
    assert.ok(followUp, file);
    for (const scenario of [
      "dev-page-docs-desktop-light",
      "dev-flow-explorer-overview-lanes-desktop",
      "dev-business-chain-design-viewport-desktop",
      "dev-business-chain-reading",
      "finance-visual-status-semantics",
    ]) assert.ok(followUp.text.includes(scenario), `${file}: ${scenario}`);
    for (const testFile of [
      "web/src/common/components/diagram/mermaid.test.mjs",
      "web/src/common/components/diagram/mermaidSemantics.test.mjs",
      "web/src/common/components/markdown/markdown.test.mjs",
    ]) {
      assert.equal(executionCount(plan, testFile), 1, file);
    }
  }
});

test("详情布局按实际入口选择单区、多区和仓库关闭回归", () => {
  const checks = (file) => buildAffectedPlan([file], { root: ROOT }).followUps.map(({ text }) => text).join(" ");
  const shared = checks("web/src/erp/components/business-list/BusinessDetailsReading.jsx");
  for (const scenario of ["business-details-receivable", "business-document-history-quality", "warehouse-finished-goods-receipt-desktop", "warehouse-draft-page-manual_adjustment"]) {
    assert.ok(shared.includes(scenario), scenario);
  }
  assert.match(checks("web/src/erp/components/quality-inspections/IncomingCheckItems.jsx"), /business-document-history-quality/u);
  assert.match(checks("web/src/erp/pages/WarehouseProductionWorkPage.jsx"), /warehouse-production-return-and-packing-desktop/u);
  assert.match(checks("web/src/erp/components/inventory/InventoryOperationDetails.jsx"), /warehouse-draft-page-cycle_count/u);
});

test("warehouse draft page consumers select source and recovery regression", () => {
  for (const file of ["web/src/erp/components/purchase-receipts/PurchaseReceiptExceptionModal.jsx", "web/src/erp/components/inventory/InventoryOperationModal.jsx", "web/src/erp/components/outsourcing-orders/OutsourcingOrderSourceFactModal.jsx"]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const followUp = plan.followUps.find(({ id }) => id === "warehouse-draft-form-pages-browser");
    assert.ok(followUp, file);
    for (const scenario of ["warehouse-draft-page-cycle_count", "warehouse-draft-page-transfer", "warehouse-draft-page-manual_adjustment", "outsourcing-material-draft-form-page", "outsourcing-return-draft-form-page", "purchase-receipt-return-rapid-add", "WebKit", "Chromium"]) assert.ok(followUp.text.includes(scenario), `${file}: ${scenario}`);
    assert.ok(plan.commands.some(({ args }) => args?.includes("web/src/erp/components/inventory/InventoryOperationModal.behavior.test.mjs")), file);
  }
});

test("只改采购跟进 Hook 也应选中分页刷新和恢复回归", () => {
  const { followUps } = buildAffectedPlan(["web/src/erp/hooks/usePurchaseFollowups.js"], { root: ROOT });
  assert.ok(followUps.some(({ text }) => text.includes("purchase-followup-server-pagination")));
});

test("共享操作区组件或样式单独变化时同时选中 ERP 和控制台回归", () => {
  for (const name of ["ToolbarGroups.jsx", "toolbarGroups.css"]) {
    const plan = buildAffectedPlan([`web/src/common/components/layout/${name}`], { root: ROOT });
    const checks = plan.followUps.map(({ text }) => text).join(" ");
    for (const scenario of ["dev-workbench-action-placement-desktop-light", "business-list-surface-spacing-light", "dev-ui-toolbar-composition", "business-toolbar-composition-sales"]) {
      assert.ok(checks.includes(scenario), scenario);
    }
    for (const testFile of ["web/src/common/components/layout/ToolbarGroups.test.mjs", "web/scripts/style-l1/businessTableAssertions.test.mjs"]) {
      assert.equal(executionCount(plan, testFile), 1, testFile);
    }
  }
});

test("工具栏组件、样式及委外视图单改均触发静态约束和实页检查", () => {
  for (const file of [
    "web/src/common/components/layout/toolbarGroups.css",
    "web/src/erp/components/business-list/BusinessListLayout.jsx",
    "web/src/erp/styles/app/business-tables.css",
    "web/src/erp/pages/OutsourcingOrdersPage.jsx",
    "web/src/erp/components/outsourcing-orders/OutsourcingOrderSummaryPanel.jsx",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    for (const suite of ["web/scripts/style-l1/pageLayout.test.mjs", "web/scripts/stylelint/styleBoundaries.test.mjs", "web/src/erp/components/business-list/BusinessToolbarWorkspace.test.mjs"]) {
      assert.equal(executionCount(plan, suite), 1, file + " " + suite);
    }
    assert.ok(plan.followUps.some(({ text }) => text.includes("business-list-surface-spacing-light")), file);
  }
});

test("主列表分区校验覆盖业务页面、控制台和共享组件", () => {
  for (const file of ["web/src/erp/pages/BusinessDashboardPage.jsx", "web/src/dev-workbench/components/WorkbenchRecordList.jsx", "web/src/erp/components/business-list/BusinessListLayout.jsx"]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert.equal(executionCount(plan, "web/scripts/style-l1/pageLayout.test.mjs"), 1, file);
    if (file.includes("/erp/")) assert.ok(plan.followUps.some(({ id }) => id === "table-surface-browser"), file);
  }
});

test("仅修改 JSX 的搜索宽度与样式绑定也会触发 CSS 和行内约束", () => {
  for (const file of ["web/src/dev-workbench/components/DevControlStandards.jsx", "web/src/erp/pages/BusinessDashboardPage.jsx", "web/src/common/components/SearchInput.jsx"]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(ids(plan).includes("web-css"), file);
    assert.equal(executionCount(plan, "web/scripts/stylelint/styleBoundaries.test.mjs"), 1, file);
  }
});

test("composed business toolbars select shared tests and both-engine consumer regression", () => {
  for (const file of ["web/src/erp/components/business-list/BusinessListLayout.jsx", "web/src/erp/components/business-list/useBusinessListStickyHeader.js", "web/src/erp/pages/WarehouseHandlingPage.jsx", "web/src/erp/pages/PurchaseOrdersPage.jsx", "web/src/erp/pages/InventoryLedgerPage.jsx", "web/scripts/style-l1/businessToolbarCompositionScenarios.mjs"]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const followUp = plan.followUps.find(({ id }) => id === "business-toolbar-composition-browser");
    assert.ok(followUp, file);
    for (const expected of ["business-toolbar-composition-purchase", "business-toolbar-composition-sales", "business-toolbar-dynamic-options-growth", "warehouse-layout-dark-split", "WebKit", "Chromium"]) assert.ok(followUp.text.includes(expected), `${file}: ${expected}`);
    assert.ok(plan.commands.some(({ args }) => args?.includes("web/src/erp/components/business-list/BusinessToolbarWorkspace.test.mjs")), file);
  }
});

test("business tab placement selects content, independent-entry and spacing regression", () => {
  for (const file of ["web/src/erp/pages/MasterDataPage.jsx", "web/src/erp/pages/OutsourcingOrdersPage.jsx", "web/src/erp/pages/OperationalFactsPage.jsx", "web/src/erp/components/outsourcing-orders/OutsourcingOrderSummaryPanel.jsx", "web/src/erp/styles/app/business-tables.css", "web/scripts/style-l1/pageHeaderScenarios.mjs"]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const followUp = plan.followUps.find(({ id }) => id === "business-tab-levels-browser");
    assert.ok(followUp, file);
    for (const expected of ["page-tabs-content-products", "page-tabs-content-outsourcing", "page-tabs-content-receivables", "page-tabs-content-payables", "page-tabs-independent-entries", "page-header-business-spacing", "outsourcing-summary-readonly-tablet", "WebKit", "Chromium"]) {
      assert.ok(followUp.text.includes(expected), `${file}: ${expected}`);
    }
  }
});

test("shared list spacing owners retain geometry and recovery browser coverage", () => {
  for (const file of ["web/src/erp/components/business-list/BusinessListLayout.jsx", "web/src/erp/components/BusinessSwitchContent.jsx", "web/src/erp/components/businessSwitchContent.css", "web/src/erp/components/business-visualizations/BusinessVisualizationFrame.jsx", "web/src/erp/styles/app/business-tables.css", "web/src/erp/styles/app/business-visualizations.css", "web/scripts/style-l1/businessTableAssertions.mjs", "web/scripts/style-l1/businessToolbarCompositionScenarios.mjs"]) {
    const followUp = buildAffectedPlan([file], { root: ROOT }).followUps.find(({ id }) => id === "business-list-surface-spacing-browser");
    assert.ok(followUp, file);
    for (const expected of ["business-list-surface-spacing-light", "business-list-surface-spacing-dark-narrow", "business-list-surface-spacing-phone-width", "business-list-surface-spacing-recovery", "business-toolbar-form-entry", "warehouse-outbound-cold-entry-stability", "WebKit", "Chromium"]) assert.ok(followUp.text.includes(expected), `${file}: ${expected}`);
  }
  assert.equal(buildAffectedPlan(["web/src/erp/utils/paymentConditions.mjs"], { root: ROOT }).followUps.some(({ id }) => id === "business-list-surface-spacing-browser"), false);
});

test("component contracts retain the presentation graph and independent consumer regression", () => {
  for (const file of ["scripts/qa/dev-workbench-boundary.test.mjs", "web/src/dev-workbench/components/DevSharedComponentGuide.jsx", "web/src/erp/components/business-list/BusinessLineTable.jsx", "web/src/erp/components/master-data/ContactFormList.jsx", "web/scripts/style-l1/devSharedComponentScenarios.mjs"]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const followUp = plan.followUps.find(({ id }) => id === "workbench-component-contracts-browser");
    assert.ok(followUp, file);
    for (const expected of ["dev-ui-shared-component-catalog", "dev-ui-shared-business-form", "dev-ui-shared-source-picker", "dev-ui-shared-consumer-entry", "WebKit", "Chromium", "test:workbench"]) assert.ok(followUp.text.includes(expected), `${file}: ${expected}`);
    assert.ok(plan.commands.some(({ args }) => args?.includes("scripts/qa/dev-workbench-boundary.test.mjs")), file);
  }
});

test("toolbar design samples retain focused both-engine growth and isolation checks", () => {
  for (const file of ["web/src/dev-workbench/components/DevUIBusinessToolbarExample.jsx", "web/src/dev-workbench/components/DevUIBusinessTabComparison.jsx", "web/src/dev-workbench/styles/dev-ui-toolbar-example.css", "web/src/dev-workbench/config/devToolbarExample.mjs", "web/scripts/style-l1/devToolbarExampleScenarios.mjs", "web/src/erp/components/business-list/ColumnOrderModal.jsx"]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const followUp = plan.followUps.find(({ id }) => id === "dev-toolbar-composition-browser");
    assert.ok(followUp, file);
    for (const expected of ["dev-ui-purchase-production-tabs", "dev-ui-toolbar-composition", "dev-ui-toolbar-category-growth", "dev-ui-toolbar-data-growth", "WebKit", "Chromium", "零业务请求"]) assert.ok(followUp.text.includes(expected), `${file}: ${expected}`);
    assert.ok(plan.commands.some(({ args }) => args?.includes("web/src/dev-workbench/components/DevUIBusinessToolbarExample.test.mjs")), file);
    assert(!ids(plan).includes("full"), file);
  }
  assert.equal(buildAffectedPlan(["web/src/erp/utils/paymentConditions.mjs"], { root: ROOT }).followUps.some(({ id }) => id === "dev-toolbar-composition-browser"), false);
});

test("warehouse and shared navigation changes retain both-engine category regression", () => {
  for (const file of ["web/src/erp/components/BusinessModuleTabs.jsx", "web/src/erp/components/businessModuleTabs.css", "web/src/common/components/navigation/SlidingTabList.jsx", "web/src/common/components/navigation/useSlidingIndicator.js", "web/src/erp/styles/app/control-affordance.css", "web/scripts/style-l1/warehouseNavigationActions.mjs"]) {
    const text = buildAffectedPlan([file], { root: ROOT }).followUps.find(({ id }) => id === "warehouse-navigation-browser")?.text || "";
    for (const expected of ["warehouse-category-navigation", "warehouse-workbench-control-parity", "inventory-visible-copy-desktop", "WebKit", "Chromium"]) assert.ok(text.includes(expected), `${file}: ${expected}`);
  }
  assert.equal(buildAffectedPlan(["web/src/erp/utils/paymentConditions.mjs"], { root: ROOT }).followUps.some(({ id }) => id === "warehouse-navigation-browser"), false);
});

test("business column changes retain empty-state, default-field and output browser coverage", () => {
  for (const file of ["web/src/common/components/table/tableColumns.mjs", "web/src/erp/components/inventory/inventoryLedgerPresentation.jsx", "web/src/erp/pages/InventoryLedgerPage.jsx", "web/src/erp/components/master-data/productIdentity.css", "web/scripts/style-l1/businessColumnWidthScenarios.mjs"]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const followUp = plan.followUps.find((entry) => entry.id === "business-column-width-browser");
    assert.ok(followUp, file);
    for (const name of ["business-column-width-empty-recovery", "business-column-width-shipment-defaults", "business-column-width-inventory-defaults"]) assert.ok(followUp.text.includes(name), `${file}: ${name}`);
    assert.equal(executionCount(plan, "web/src/erp/utils/businessDefaultColumns.test.mjs"), 1, file);
  }
  assert.equal(buildAffectedPlan(["web/src/erp/utils/paymentConditions.mjs"], { root: ROOT }).followUps.some((entry) => entry.id === "business-column-width-browser"), false);
});

test("grouped select changes retain hierarchy and actual consumer browser checks", () => {
  for (const file of [
    "web/src/common/components/select/AppSelect.jsx",
    "web/src/erp/styles/app/control-foundation.css",
    "web/src/dev-workbench/components/DevUIInputExamples.jsx",
    "web/scripts/style-l1/groupedSelectAssertions.mjs",
    "web/scripts/style-l1/groupedSelectScenarios.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const text = plan.followUps.find((item) => item.id === "browser-regression")?.text || "";
    for (const scenario of ["shared-grouped-select-light-desktop", "shared-grouped-select-dark-desktop", "shared-grouped-select-light-mobile", "shared-grouped-select-dark-mobile", "grouped-select-business-rules", "workflow-assignment-selector-classification-readonly"]) assert(text.includes(scenario), `${file}: ${scenario}`);
    assert(!ids(plan).includes("full"), file);
  }
});

test("material lifecycle references retain document, test and selection recovery follow-ups", () => {
  for (const file of [
    "web/src/dev-workbench/config/devFlowActionRules.mjs",
    "web/src/dev-workbench/components/flow-state/FlowRuleTables.jsx",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const text = plan.followUps.find((item) => item.id === "browser-regression")?.text || "";
    assert.match(text, /dev-material-lifecycle-bom-references-desktop/u, file);
    assert.match(text, /dev-business-rules-selection-recovery-desktop/u, file);
    assert(!ids(plan).includes("full"), file);
  }
});

test("业务状态演示的页面、样式和状态决定同时选中模型与浏览器检查", () => {
  for (const file of [
    "web/src/dev-workbench/components/DevUIStateExamples.jsx",
    "web/src/dev-workbench/components/DevUIDirectoryExample.jsx",
    "web/src/dev-workbench/components/DevSupplementalHelpExample.jsx",
    "web/src/dev-workbench/components/DevSimulationControls.jsx",
    "web/src/dev-workbench/config/devControlSimulation.mjs",
    "web/src/dev-workbench/styles/dev-control-simulation.css",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(plan.followUps.some(({ text }) => text.includes("dev-ui-control-simulation") && text.includes("dev-ui-simulation-modes")), file);
    assert(ids(plan).includes("web-test") || selectedTests(plan).some((item) => item.endsWith("devControlSimulation.test.mjs")), file);
  }
});

test("组件索引、演示与正式附件面板共用检索和上传隔离检查", () => {
  for (const file of [
    "web/scripts/controlSearchLabels.mjs",
    "web/src/dev-workbench/config/devControlSearch.mjs",
    "web/src/dev-workbench/components/DevAttachmentUploadExample.jsx",
    "web/src/erp/components/business-list/BusinessAttachmentPanelView.jsx",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(plan.followUps.some(({ text }) => text.includes("dev-ui-attachment-upload")), file);
    for (const suite of ["componentConsumers.test.mjs", "devControlSearch.test.mjs"]) {
      assert(ids(plan).includes("web-test") || selectedTests(plan).some((item) => item.endsWith(suite)), file);
    }
  }
});

test("preview themes select development and built-entry isolation checks", () => {
  for (const file of [
    "web/src/dev-workbench/components/DevControlStandards.jsx",
    "web/src/common/theme/erpAntdTheme.mjs",
    "web/src/common/theme/erpThemePalette.mjs",
    "web/scripts/style-l1/controlThemeAssertions.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const text = plan.followUps.find((item) => item.id === "browser-regression")?.text || "";
    assert.match(text, /dev-ui-local-theme-isolation/u, file);
    assert.match(text, /build:workbench/u, file);
    assert.match(text, /test:workbench/u, file);
    assert(!ids(plan).includes("full"), file);
  }
});

test("select overflow changes retain the shared sample and real form follow-ups", () => {
  for (const file of [
    "web/src/common/components/select/AppSelect.jsx",
    "web/src/common/components/select/useSelectPopupWidth.mjs",
    "web/src/common/components/select/SelectPresentationContext.jsx",
    "web/src/erp/utils/referenceSelectOptions.mjs",
    "web/src/erp/components/business-list/BusinessLineItemsTable.jsx",
    "web/src/erp/components/business-list/BusinessCompactFieldTable.jsx",
    "web/src/common/components/select/app-select.css",
    "web/src/dev-workbench/components/DevSelectValueExample.jsx",
    "web/src/dev-workbench/components/devSelectValueExample.css",
    "web/src/dev-workbench/components/DevControlStandards.jsx",
    "web/scripts/style-l1/selectOverflowScenarios.mjs",
    "web/scripts/style-l1/shipmentBatchDropdownScenarios.mjs",
    "web/src/erp/components/shipments/ShipmentEditor.jsx",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const text = plan.followUps.find((item) => item.id === "browser-regression")?.text || "";
    for (const scenario of ["shipment-batch-dropdown-stability", "dev-ui-select-overflow", "business-select-values-sales", "business-select-values-purchase", "business-select-values-outsourcing", "business-select-values-bom", "business-select-values-shipment", "business-select-values-arrival"]) assert(text.includes(scenario), `${file}: ${scenario}`);
    assert(!ids(plan).includes("full"), file);
  }
});

test("business data consistency changes select the registered specialist and focused browser follow-up", () => {
  for (const file of [
    "web/src/erp/utils/xlsxWorkbook.mjs",
    "web/src/erp/utils/sourceOrderAmounts.mjs",
    "web/src/erp/components/print/MaterialPurchaseContractPaper.jsx",
    "web/src/erp/components/shipments/ShipmentEditor.jsx",
    "server/internal/data/shipment_commercial_snapshot.go",
    "server/internal/data/purchase_receipt_repo.go",
    "server/internal/data/purchase_return_repo.go",
    "server/internal/data/operational_fact_shipment_repo.go",
    "server/internal/data/engineering_material_request_repo.go",
    "server/internal/biz/operational_fact.go",
    "server/internal/biz/operational_fact_finance.go",
    "server/internal/biz/operational_fact_normalize.go",
    "server/internal/biz/operational_fact_outsourcing.go",
    "server/internal/biz/operational_fact_production.go",
    "server/internal/biz/operational_fact_reservation.go",
    "server/internal/biz/operational_fact_shipment.go",
    "server/internal/service/jsonrpc_date_filter.go",
    "scripts/qa/business-data-consistency.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(ids(plan).includes("business-consistency"), file);
    assert(selectedTests(plan).includes("scripts/qa/business-data-consistency.test.mjs"), file);
    assert.match(plan.followUps.find((item) => item.id === "browser-regression")?.text || "", /dev-business-consistency-evidence/u, file);
    assert(!ids(plan).includes("full"), file);
  }
})

test("sales export growth changes select existing checks and an explicit bounded load follow-up", () => {
  for (const file of [
    "server/internal/data/sales_order_export.go",
    "server/internal/biz/sales_order.go",
    "scripts/qa/engineering-pressure.mjs",
    "scripts/qa/pressure-engineering-data.mjs",
    "scripts/qa/pressure-isolated-lifecycle.mjs",
    "scripts/qa/pressure-runtime.mjs",
    "web/src/common/consts/policies.generated.mjs",
    "web/src/dev-workbench/config/devPressureData.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const selected = selectedTests(plan);
    assert(selected.includes("scripts/qa/pressure-engineering-scenario.test.mjs"));
    assert(selected.includes("scripts/qa/business-rule-catalog.test.mjs"));
    const followUp = plan.followUps.find((item) => item.id === "growth-capacity-validation");
    assert(followUp);
    assert(!plan.commands.some((item) => item.args?.includes("--run") && item.args.some((arg) => arg.includes("pressure-isolated-lifecycle"))));
  }
  const unrelated = buildAffectedPlan(["web/src/erp/utils/businessDate.mjs"], { root: ROOT });
  assert(!unrelated.followUps.some((item) => item.id === "growth-capacity-validation"));
});

test("workbench shared patterns retain task acceptance in their consumers", () => {
  for (const file of [
    "web/src/dev-workbench/components/WorkbenchPattern.jsx",
    "web/src/dev-workbench/styles/dev-workbench-pattern.css",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const text = plan.followUps.find(({ id }) => id === "browser-regression")?.text || "";
    for (const scenario of ["dev-testing-report-layout-desktop-light", "dev-quality-gates-layout-desktop-light", "dev-server-verification-layout-desktop-light", "dev-data-preparation-workflow-desktop", "dev-data-preparation-4k", "dev-flow-state-details-desktop-light", "dev-flow-state-invalid-links", "dev-flow-rules-complete", "dev-project-skills-guidance-desktop-light"]) assert(text.includes(scenario), file);
    assert(!ids(plan).includes("full"), file);
  }
  const unrelated = buildAffectedPlan(["web/src/erp/utils/businessDate.mjs"], { root: ROOT });
  assert.doesNotMatch(unrelated.followUps.find(({ id }) => id === "browser-regression")?.text || "", /dev-quality-gates-layout-desktop-light/u);
});

test("design viewer changes select component samples, reading and ERP preview", () => {
  for (const file of [
    "web/src/dev-workbench/pages/DevUIDesignPage.jsx",
    "web/src/dev-workbench/styles/dev-ui-design.css",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const text = plan.followUps.find(({ id }) => id === "browser-regression")?.text || "";
    for (const scenario of ["dev-control-standards", "dev-ui-design-lazy-views", "dev-erp-design-preview-desktop", "dev-erp-design-preview-links"]) assert(text.includes(scenario), file);
    assert(!ids(plan).includes("full"), file);
  }
});

test("ERP preview changes select desktop, mobile, login and entry links", () => {
  const file = "web/src/dev-workbench/components/DevERPDesignPreview.jsx";
  const plan = buildAffectedPlan([file], { root: ROOT });
  const text = plan.followUps.find(({ id }) => id === "browser-regression")?.text || "";
  for (const scenario of ["dev-erp-design-preview-desktop", "dev-erp-design-preview-mobile", "dev-erp-design-preview-login", "dev-erp-design-preview-links"]) assert(text.includes(scenario), file);
});

test("workbench header changes retain all-route geometry and view lifecycle checks", () => {
  for (const file of [
    "web/src/dev-workbench/components/DevPageHeader.jsx",
    "web/src/dev-workbench/styles/dev-workbench-density.css",
    "web/src/dev-workbench/styles/dev-workbench-layout.css",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const text = plan.followUps.find(({ id }) => id === "browser-regression")?.text || "";
    for (const scenario of ["dev-workbench-action-placement-desktop-light", "dev-workbench-density-desktop-light", "dev-workbench-all-page-menus", "dev-version-center-tabs-pagination-desktop", "dev-version-center-plan-lifecycle-desktop"]) assert(text.includes(scenario), file);
    assert(selectedTests(plan).includes("web/src/dev-workbench/components/DevPageHeader.test.mjs"), file);
    assert(!ids(plan).includes("full"), file);
  }
});

test("work-center sample and shared adapter changes retain isolation checks and focused browser coverage", () => {
  for (const file of [
    "web/src/dev-workbench/components/DevWorkCenterDesign.jsx",
    "web/src/dev-workbench/components/DevWorkCenterDesign.test.mjs",
    "web/src/dev-workbench/config/devWorkCenterDesign.mjs",
    "web/src/dev-workbench/config/devWorkCenterDesign.test.mjs",
    "web/src/dev-workbench/styles/dev-work-center-design.css",
    "web/scripts/style-l1/devWorkCenterDesignScenarios.mjs",
    "web/src/erp/components/business-visualizations/ProgressCompactContent.jsx",
    "web/src/erp/components/master-data/ProductIdentity.jsx",
    "web/src/erp/components/workflow/WorkflowTaskIdentity.jsx",
    "web/src/erp/components/media/ProductAttachmentThumbnail.jsx",
    "web/src/erp/components/workflow/WorkflowTaskCopy.jsx",
    "web/src/erp/components/workflow/WorkflowTaskTiming.jsx",
    "web/src/erp/utils/workflowTaskIdentity.mjs",
    "web/src/erp/utils/workflowTaskTiming.mjs",
    "web/src/erp/utils/businessProgress.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const selected = selectedTests(plan);
    for (const target of [
      "scripts/qa/dev-workbench-boundary.test.mjs",
      "web/src/dev-workbench/config/devWorkCenterDesign.test.mjs",
      "web/src/dev-workbench/components/DevWorkCenterDesign.test.mjs",
    ]) assert(selected.includes(target), `${file}: ${target}`);
    const followUp = plan.followUps.find(({ id }) => id === "browser-regression");
    assert.match(followUp?.text || "", /dev-ui-design-work-center-explanations,dev-ui-design-work-center-reading/u, file);
    assert(!ids(plan).includes("full"), file);
  }
  const unrelated = buildAffectedPlan(["web/src/erp/utils/businessDate.mjs"], { root: ROOT });
  assert.doesNotMatch(unrelated.followUps.find(({ id }) => id === "browser-regression")?.text || "", /dev-ui-design-work-center/u);
});

test("receipt gate inputs select the console comparison and retain domain and browser checks", () => {
  for (const file of [
    "server/internal/data/quality_inspection_repo.go",
    "server/internal/data/testdata/receipt-gates.json",
    "server/internal/biz/workflow_task_catalog.json",
    "web/src/common/consts/workflowTaskDiscovery.generated.mjs",
    "docs/business/warehouse/仓库与品质业务.md",
    "web/src/dev-workbench/components/DevReceiptConsistency.jsx",
    "web/src/dev-workbench/config/devTaskSwimlanes.mjs",
    "web/src/dev-workbench/config/devDecisionDefinitions.mjs",
    "web/src/dev-workbench/config/devBpmn.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(selectedTests(plan).includes("web/src/dev-workbench/config/devReceiptConsistency.test.mjs"), file);
    for (const name of ["devReceiptConsistency", "devDecisionCatalog", "devModeling"]) {
      assert(plan.prePushNodeTests.includes(`web/src/dev-workbench/config/${name}.test.mjs`), file);
    }
    if (file.startsWith("server/internal/data/")) assert(ids(plan).includes("server-domain"), file);
    if (file.endsWith(".jsx")) assert.match(formatPlan(plan), /dev-receipt-consistency/u);
  }
});

test("testing guide views select the project map, evidence matrix and interactive checks", () => {
  for (const component of ["DevTestingProcessRoute", "DevTestingWalkthrough", "DevTestingBusinessChains"]) {
    const plan = buildAffectedPlan([`web/src/dev-workbench/components/${component}.jsx`], { root: ROOT });
    const selected = selectedTests(plan);
    for (const name of ["devQaTestingProjectMap", "devTestingStrategy", "devTestingBusinessChains"]) {
      assert(selected.some((item) => item.endsWith(`/${name}.test.mjs`)), name);
    }
    const text = plan.followUps.find(({ id }) => id === "browser-regression")?.text || "";
    assert.match(text, /dev-testing-guide-minimal-desktop-light/u);
    assert.match(text, /dev-page-testing-desktop-light/u);
  }
});

test("growth guidance and evidence changes select their real consumers and browser scenario", () => {
  const files = [
    "docs/engineering/testing/自动化测试策略.md",
    "scripts/qa/lib/business-rule-catalog.mjs",
    "web/dev-server/devIntegrationEvidence.mjs",
    "web/src/dev-workbench/pages/DevTestingPage.jsx",
    "web/src/dev-workbench/components/DevTestingStrategyGuide.jsx",
    "web/src/dev-workbench/components/DevBusinessRulesPanel.jsx",
    "web/src/dev-workbench/config/devTesting.mjs",
    "web/src/dev-workbench/config/devBusinessRules.mjs",
    "web/scripts/style-l1/growthValidationScenarios.mjs",
  ];
  for (const file of files) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const selected = selectedTests(plan);
    if (file === "scripts/qa/lib/business-rule-catalog.mjs") {
      assert(ids(plan).includes("full"), "关键规则目录保留现有完整门禁");
      assert(plan.prePushNodeTests.includes("scripts/qa/business-rule-catalog.test.mjs"));
    } else {
      for (const target of [
        "scripts/qa/business-rule-catalog.test.mjs",
        "web/src/dev-workbench/config/devTestingStrategy.test.mjs",
        "web/src/dev-workbench/config/devBusinessRules.test.mjs",
        "web/dev-server/devIntegrationEvidence.test.mjs",
      ]) assert(selected.includes(target), `${file}: ${target}`);
    }
    assert.match(plan.followUps.find(({ id }) => id === "browser-regression")?.text || "", /dev-growth-correctness-evidence/u, file);
    assert(!plan.followUps.some(({ id }) => id === "growth-capacity-validation"), file);
  }
  const combined = buildAffectedPlan(files, { root: ROOT });
  assert.equal(combined.followUps.filter(({ id }) => id === "browser-regression").length, 1);
  const unrelated = buildAffectedPlan(["docs/engineering/security/运维安全与勒索恢复.md"], { root: ROOT });
  assert(!unrelated.followUps.some(({ id }) => id === "browser-regression"));
});

function selectedTests(plan) {
  return plan.commands
    .filter((item) => item.id.startsWith("node-tests:"))
    .flatMap((item) => item.args.filter((arg) => arg.endsWith(".test.mjs")))
    .sort();
}

test("affected: backend public declarations select readonly generation and consumer checks", () => {
  for (const file of [
    "server/internal/biz/rbac.go",
    "server/internal/core/status/shipment.go",
    "server/internal/service/jsonrpc_dispatch.go",
    "server/internal/biz/admin_legal_notice.go",
    "server/internal/biz/sales_order_lifecycle.go",
    "server/internal/core/qualitycheck/inspection.go",
    "server/internal/buildinfo/buildinfo.go",
    "server/cmd/public-contracts/testdata/rpc_examples.json",
    "server/docs/api.md",
    "server/api/jsonrpc/v1/jsonrpc.proto",
    "server/api/jsonrpc/v1/jsonrpc.pb.go",
    "server/api/jsonrpc/v1/jsonrpc_http.pb.go",
    "server/api/jsonrpc/v1/jsonrpc.swagger.json",
    "server/internal/biz/workflow_task_catalog.json",
    "server/internal/biz/admin_password.go",
    "server/internal/server/template_pdf_security.go",
    "web/src/common/consts/statuses.generated.mjs",
    "scripts/qa/public-contract-consumers.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(ids(plan).includes("public-contracts-sync"), file);
    assert(ids(plan).includes("public-contract-consumers"), file);
    assert(ids(plan).includes("public-contract-examples"), file);
    assert(selectedTests(plan).includes("scripts/gen-public-contracts.test.mjs"), file);
    assert(selectedTests(plan).includes("web/src/erp/utils/businessStatusCoverage.test.mjs"), file);
    assert(plan.commands.find((item) => item.id === "public-contracts-sync").args.includes("--check"));
  }
  const unrelated = buildAffectedPlan(["server/internal/server/health.go"], { root: ROOT });
  assert(!ids(unrelated).includes("public-contracts-sync"));
});

test("affected: directly shared JSON retains its Web validation", () => {
  for (const [file, consumer] of [
    ["server/internal/biz/admin_erp_appearance.json", "web/src/common/theme/erpAppearance.test.mjs"],
    ["server/internal/unitpolicy/units.json", "web/src/erp/utils/unitQuantity.test.mjs"],
  ]) assert(selectedTests(buildAffectedPlan([file], { root: ROOT })).includes(consumer), file);
});

async function withSourceFixture(files, callback) {
  const root = await mkdtemp(path.join(os.tmpdir(), "plush-affected-source-"));
  try {
    for (const [file, source] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), source);
    }
    await callback(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("affected: split ERP suites keep all direct checks on changes to the original module", () => {
  for (const [source, checks] of [
    ["api/workflowApi.mjs", ["api/workflowApi", "api/workflowTrackingApi", "api/workflowMutationApi", "api/workflowWorkbenchApi", "qa/workflowActionBoundary"]],
    ["api/customerConfigApi.mjs", ["api/customerConfigExceptions"]],
    ["api/masterDataOrderApi.mjs", ["utils/sourceDocumentPagination", "qa/sourceDocumentBoundary"]],
    ["api/operationalFactApi.mjs", ["qa/sourceDocumentBoundary"]],
    ["api/purchaseApi.mjs", ["qa/sourceDocumentBoundary"]],
    ["api/inventoryApi.mjs", ["qa/sourceDocumentBoundary"]],
    ["utils/masterDataOrderView.mjs", [
      "utils/masterDataOrderView", "utils/masterDataParams", "utils/orderFieldBindings",
      "utils/outsourcingOrderSubject", "utils/purchaseOrderPrintSnapshots", "utils/purchaseOrderSources",
      "utils/salesOrderCustomer", "utils/salesOrderProduct", "utils/sourceOrderParams",
    ]],
    ["utils/adminProfileSync.mjs", ["utils/adminProfileProjection", "utils/adminProfileAccess", "utils/adminProfileRuntime", "utils/adminProfileNavigation", "utils/adminProfileLayoutContract"]],
    ["utils/workflowTaskMutation.mjs", ["utils/workflowTaskMutationContract", "qa/workflowActionBoundary"]],
    ["pages/ProductionOrdersPage.jsx", ["pages/ProductionOrdersPage.behavior"]],
    ["mobile/hooks/useMobileRoleTaskActions.js", ["mobile/hooks/useMobileRoleTaskRetry", "mobile/hooks/useMobileRoleTaskScope", "mobile/hooks/mobileTaskPageContract"]],
  ]) {
    const plan = buildAffectedPlan([`web/src/erp/${source}`], { root: ROOT });
    for (const check of checks) {
      assert(plan.prePushNodeTests.includes(`web/src/erp/${check}.test.mjs`), `${source} -> ${check}`);
    }
  }
});

test("affected: extracted test helpers select their clients without global reader expansion", () => {
  for (const [helper, client] of [
    ["workflowApiFixture", "api/workflowWorkbenchApi"],
    ["mobileTaskActionHarness", "mobile/hooks/useMobileRoleTaskRetry"],
    ["rpcPageContract", "api/qualityApi"],
    ["workflowHookHarness", "mobile/hooks/useMobileNavigationCounts"],
    ["rpcApiTestHarness", "hooks/useWorkflowTaskActionAccess"],
  ]) {
    const plan = buildAffectedPlan([`web/scripts/test/${helper}.mjs`], { root: ROOT });
    assert(plan.prePushNodeTests.includes(`web/src/erp/${client}.test.mjs`), helper);
    assert(!plan.prePushNodeTests.includes("web/src/erp/pages/ProductionOrdersPage.test.mjs"), helper);
  }
});

test("短检查跟踪 RPC 夹具的直接与间接使用者，不把无关读取器并入混合改动", async () => {
  const rpc = "web/scripts/test/rpcApiTestHarness.mjs";
  const self = "web/scripts/test/rpcApiTestHarness.test.mjs";
  const hook = "web/scripts/test/workflowHookHarness.mjs";
  await withSourceFixture({
    [rpc]: "export const request = () => {};",
    [self]: "import './rpcApiTestHarness.mjs';",
    [hook]: "export {request} from './rpcApiTestHarness.mjs';",
    "web/src/useHook.test.mjs": "import '../scripts/test/workflowHookHarness.mjs';",
    "web/src/direct.test.mjs": "import('../scripts/test/rpcApiTestHarness.mjs');",
    "web/src/other.mjs": "export const value = 1;",
    "web/src/reader.test.mjs": "import fs from 'node:fs';",
  }, (root) => {
    assert.deepEqual(buildAffectedPlan([self], { root }).prePushNodeTests, [self]);
    assert.deepEqual(buildAffectedPlan([hook], { root }).prePushNodeTests, ["web/src/useHook.test.mjs"]);
    const mixed = buildAffectedPlan([rpc, "web/src/other.mjs"], { root });
    for (const name of [self, "web/src/direct.test.mjs", "web/src/useHook.test.mjs"]) {
      assert(mixed.prePushNodeTests.includes(name), name);
    }
    assert(!mixed.prePushNodeTests.includes("web/src/reader.test.mjs"));
  });
});

test("删除已登记的夹具时，仍检查残留引用和自测，不检查已删除文件的语法", async () => {
  const fixture = "web/scripts/test/mobileTaskActionHarness.mjs";
  const suite = "web/src/mobile.test.mjs";
  const self = "web/scripts/test/mobileTaskActionHarness.test.mjs";
  await withSourceFixture({
    [suite]: "import '../scripts/test/mobileTaskActionHarness.mjs';",
    [self]: "import './mobileTaskActionHarness.mjs';",
  }, (root) => {
    const plan = buildAffectedPlan([fixture], { root });
    for (const test of [suite, self]) {
      assert(plan.prePushNodeTests.includes(test));
      assert(selectedTests(plan).includes(test));
    }
    assert(!ids(plan).includes(`node-check:${fixture}`));
  });
});

test("affected: short push checks select named web tests without reader expansion", async () => {
  await withSourceFixture(
    {
      "web/src/amount.mjs": "export const amount = 1;",
      "web/src/amount.test.mjs": "import './amount.mjs';",
      "web/src/order.mjs": "import './amount.mjs';",
      "web/src/order.test.mjs": "import './order.mjs';",
      "web/src/scanner.test.mjs": "import fs from 'node:fs';",
    },
    (root) => {
      const plan = buildAffectedPlan(["web/src/amount.mjs"], { root });
      assert.deepEqual(plan.prePushNodeTests, [
        "scripts/qa/dev-workbench-boundary.test.mjs",
        "web/src/amount.test.mjs",
      ]);
      assert(selectedTests(plan).includes("web/src/scanner.test.mjs"));
      assert(selectedTests(plan).includes("web/src/order.test.mjs"));
      const explicit = buildAffectedPlan(["web/src/order.test.mjs"], { root });
      assert(explicit.prePushNodeTests.includes("web/src/order.test.mjs"));
      const deleted = buildAffectedPlan(["web/src/removed.test.mjs"], { root });
      assert.deepEqual(deleted.prePushNodeTests, [
        "scripts/qa/dev-workbench-boundary.test.mjs",
      ]);
    },
  );
});

test("affected: 目录绑定与扫描来源选入图形引用检查", () => {
  for (const file of [
    "web/src/dev-workbench/config/devFigureUsage.mjs",
    "web/src/dev-workbench/components/DevFigureLibrary.jsx",
    "docs/design/可视化表达规范.md",
    "web/scripts/style-l1/diagramGeometrySources.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert.equal(executionCount(plan, "web/scripts/test/figureUsage.test.mjs"), 1, file);
  }
});

test("affected: workbench diagram sources retain visualization checks through push", () => {
  const check = "scripts/qa/visualization.test.mjs";
  for (const file of [
    "web/src/dev-workbench/config/devCiWorkflow.mjs",
    "web/src/dev-workbench/components/DevDatabaseMigrationFlow.jsx",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(selectedTests(plan).includes(check), file);
    assert(plan.prePushNodeTests.includes(check), file);
    const full = buildAffectedPlan([file, "Makefile"], { root: ROOT });
    assert.equal(full.localGate, "full");
    assert(full.prePushNodeTests.includes(check), file);
  }
  for (const file of [
    "web/src/dev-workbench/config/devCiWorkflow.test.mjs",
    "web/src/dev-workbench/styles/dev-quality-gates.css",
  ]) {
    assert(!buildAffectedPlan([file], { root: ROOT }).prePushNodeTests.includes(check), file);
  }
});

test("affected: CI guidance selects both the live gate and the deployment manual", () => {
  for (const file of [
    "web/src/dev-workbench/config/devCiWorkflow.mjs",
    "web/src/dev-workbench/config/devQualityGateGuide.mjs",
    "web/src/dev-workbench/components/DevCiWorkflowGuide.jsx",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const browser = plan.followUps.find((item) => item.id === "browser-regression");
    assert.match(browser.text, /dev-quality-gates-desktop-light/u, file);
    assert.match(browser.text, /dev-quality-gates-rules-desktop-light/u, file);
    assert.match(browser.text, /dev-version-center-tabs-pagination-desktop/u, file);
  }
});

test("affected: short push checks retain CI contracts when full subsumes the plan", () => {
  const install = buildAffectedPlan(["scripts/qa/ci-pnpm-install.sh"], { root: ROOT });
  assert(install.prePushNodeTests.includes("scripts/qa/ci-quality-shard.test.mjs"));
  assert(install.prePushNodeTests.includes("scripts/qa/gitlab-ci.test.mjs"));
  const plan = buildAffectedPlan(
    [".gitlab-ci.yml", "deployments/yoyoosun/compose.yml", "scripts/qa/ci-quality-shard.mjs"],
    { root: ROOT },
  );
  assert.equal(plan.localGate, "full");
  assert.deepEqual(plan.prePushNodeTests, [
    "scripts/qa/ci-job-guide.test.mjs",
    "scripts/qa/ci-quality-shard.test.mjs",
    "scripts/qa/gitlab-ci.test.mjs",
    "web/dev-server/devCiTopology.test.mjs",
    "web/src/dev-workbench/config/devCiJobs.test.mjs",
  ]);
  assert(ids(plan).includes("full"));
  assert(!ids(plan).some((id) => id.startsWith("node-tests:")));
});

test("浏览器执行器和 CI 调度共用一份推送前并行回归", () => {
  const suite = "web/scripts/styleL1.test.mjs";
  const files = ["web/scripts/styleL1.mjs", suite, "scripts/qa/ci-quality-stage-lane.mjs",
    "scripts/qa/lib/browser-evidence.mjs", "web/scripts/style-l1/previewColdStart.mjs",
    "web/scripts/style-l1/taskCalendarScenarios.mjs", "web/scripts/style-l1/browserResources.mjs"];
  for (const source of ["scripts/qa/lib/browser-evidence.mjs", "web/scripts/style-l1/pageLayoutWorkbench.mjs"]) {
    const tests = buildAffectedPlan([source], { root: ROOT }).prePushNodeTests;
    assert(tests.includes("scripts/qa/ci-quality-stage-lane.test.mjs"));
    assert(tests.includes("scripts/qa/ci-quality-aggregate.test.mjs"));
  }
  for (const paths of [...files.map((file) => [file]), files]) {
    const { prePushNodeTests } = buildAffectedPlan(paths, { root: ROOT });
    assert.deepEqual(prePushNodeTests.filter((file) => file === suite), [suite]);
  }
});

test("affected: CI examples are rechecked when the illustrated gate changes", () => {
  for (const file of ["web/.stylelintrc", "web/scripts/stylelint/styleBoundaries.mjs", "web/scripts/style-l1/viewportWidth.mjs"]) {
    assert(buildAffectedPlan([file], { root: ROOT }).prePushNodeTests.includes("web/src/dev-workbench/config/devCiJobs.test.mjs"), file);
  }
});

test("affected: short push checks reuse fast classification and exclude costly groups", () => {
  for (const file of [
    "scripts/qa/critical-postgres-gate.test.mjs",
    "scripts/qa/manual-acceptance-browser.test.mjs",
    "scripts/deploy/bootstrap-production-admin.runtime.test.mjs",
    "scripts/qa/pre-push-receipt.test.mjs",
  ]) {
    assert.deepEqual(buildAffectedPlan([file], { root: ROOT }).prePushNodeTests, [], file);
  }
  const file = "scripts/qa/run-test-gate.test.mjs";
  assert.deepEqual(buildAffectedPlan([file], { root: ROOT }).prePushNodeTests, [file]);
  const ciTest = "scripts/qa/gitlab-ci.test.mjs";
  assert.deepEqual(buildAffectedPlan([ciTest], { root: ROOT }).prePushNodeTests, [ciTest]);
});

test("文档基准和核对入口改动需要重新检查同版文档与消费者", () => {
  for (const file of ["document-baselines.json", "document-sync.mjs", "check-document-sync.mjs", "document-contracts.mjs"]) {
    const plan = buildAffectedPlan([`scripts/docs/${file}`], { root: ROOT });
    assert(ids(plan).includes("docs-inventory"), file);
    assert(plan.prePushNodeTests.includes("scripts/qa/docs-inventory.test.mjs"), file);
    assert(selectedTests(plan).includes("web/src/dev-workbench/config/devDocs.test.mjs"), file);
  }
});

test("文档探针的输入变动同时进入定向检查和推送选测", () => {
  for (const file of ["scripts/docs/document-contracts.mjs", "scripts/qa/lib/source-probes.mjs",
    "scripts/qa/check-source-probes.mjs", "server/internal/service/jsonrpc_production_order.go",
    "docs/business/页面来源生成入口规则.md"]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const suite = "scripts/qa/source-probes.test.mjs";
    assert(plan.prePushNodeTests.includes(suite), file);
    assert(selectedTests(plan).includes(suite), file);
  }
});

test("affected: short push checks retain document links and generated manuals", () => {
  const docs = buildAffectedPlan(["docs/engineering/security/运维安全与勒索恢复.md"], { root: ROOT });
  assert(docs.prePushNodeTests.includes("scripts/qa/docs-inventory.test.mjs"));
  for (const file of ["web/src/dev-workbench/config/devBusinessChainStepContracts.mjs", "web/src/erp/config/businessUsabilityCatalog.mjs", "scripts/qa/lib/business-rule-catalog.mjs"]) {
    assert(buildAffectedPlan([file], { root: ROOT }).prePushNodeTests.includes("scripts/qa/docs-inventory.test.mjs"), file);
  }
  for (const file of ["web/src/erp/config/roleHelpContent.mjs", "web/src/erp/config/engineeringMaterialHelp.mjs", "docs/manuals/业务使用手册.md"]) {
    assert(buildAffectedPlan([file], { root: ROOT }).prePushNodeTests.includes("scripts/docs/project-manuals.test.mjs"), file);
  }
});

test("affected: help explains the server-CI trust boundary", () => {
  const output = execFileSync(
    process.execPath,
    [path.join(ROOT, "scripts/qa/affected.mjs"), "--help"],
    {
      cwd: ROOT,
      encoding: "utf8",
    },
  );

  assert.match(output, /origin\s+refs\/heads\/main -> refs\/heads\/main/u);
  assert.match(output, /GitLab exact-SHA CI/u);
  assert.match(output, /回执只授权普通\s+非强制 push/u);
  assert.match(output, /terminal-success CI Gate/u);
  assert.doesNotMatch(output, /有 full local gate/u);
});

async function withTempGitRepo(callback) {
  const root = await mkdtemp(path.join(os.tmpdir(), "plush-affected-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
    await writeFile(path.join(root, "tracked.txt"), "initial\n", "utf8");
    execFileSync("git", ["add", "tracked.txt"], { cwd: root });
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Affected Test",
        "-c",
        "user.email=affected@example.invalid",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-qm",
        "initial",
      ],
      { cwd: root },
    );
    await callback(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("affected: shared coverage contract selects its publishing and API consumers", () => {
  const plan = buildAffectedPlan(["scripts/qa/lib/coverage-report-contract.mjs"], { root: ROOT });
  assert.equal(plan.localGate, "focused");
  assert.deepEqual(selectedTests(plan), [
    "scripts/qa/test-coverage-report.test.mjs",
    "web/dev-server/devQaCoveragePlugin.test.mjs",
  ]);
  assert(!ids(plan).includes("full"));
});

test("affected: security guidance with recovery diagrams includes diagram checks", () => {
  const plan = buildAffectedPlan(["docs/engineering/security/运维安全与勒索恢复.md"], { root: ROOT });
  assert(ids(plan).includes("node-tests:web/scripts/style-l1/diagramGeometry.test.mjs"));
  assert.equal(plan.maxAffectedScope, "T5");
});

test("affected: documentation without executable consumers stays at T1", () => {
  const plan = buildAffectedPlan(["docs/engineering/security/个人信息委托处理协议模板.md"], {
    root: ROOT,
  });

  assert.deepEqual(ids(plan), [
    "diff-check",
    "phase-labels:affected",
    "docs-inventory",
    "skill-health",
  ]);
  const docsCommand = plan.commands.find(
    (item) => item.id === "docs-inventory",
  );
  assert.deepEqual(docsCommand?.args, [
    "scripts/qa/run-test-gate.mjs",
    "--kind",
    "node",
    "--label",
    "docs-affected",
    "--",
    "node",
    "--test",
    "scripts/qa/docs-inventory.test.mjs",
  ]);
  assert.equal(plan.maxAffectedScope, "T1");
  assert.equal(plan.localGate, "focused");
});

test("affected: edits to linked documents also validate project skill references", () => {
  for (const file of ["scripts/qa/README.md", "server/README.md", "docs/engineering/跨层公共契约与生成规范.md"]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(ids(plan).includes("skill-health"), file);
    const diagram = file !== "scripts/qa/README.md";
    assert.equal(plan.prePushNodeTests.includes("web/scripts/style-l1/diagramGeometry.test.mjs"), diagram);
    assert.equal(plan.maxAffectedScope, diagram ? "T5" : "T1");
    assert.equal(plan.localGate, "focused");
    assert(!ids(plan).includes("full"));
  }
});

test("affected: selected Skill CLI rejects document drift and accepts unrelated edits", async () => {
  await withSourceFixture(
    {
      ".agents/skills/README.md": "| `$plush-example` | fixture |\n",
      ".agents/skills/plush-example/SKILL.md": "---\nname: plush-example\ndescription: Review linked document changes.\n---\n\n[guide](../../../docs/guide.md#existing-section)\n",
      ".agents/skills/plush-example/agents/openai.yaml": 'interface:\n  display_name: "Plush Example"\n  short_description: "Validate example project skill metadata"\n  default_prompt: "Use $plush-example for this task."\n',
      "docs/guide.md": "## Existing Section\n",
      "docs/unrelated.md": "## Unrelated Section\n",
      "web/src/count.mjs": "export const count = 1;\n",
      "web/src/count.test.mjs": "import './count.mjs';\n",
    },
    async (root) => {
      const plan = buildAffectedPlan(["docs/guide.md"], { root });
      const command = plan.commands.find((item) => item.id === "skill-health");
      assert(command, "a linked-document edit must select the Skill validator");
      assert.equal(command.bin, "node");
      assert.equal(plan.localGate, "focused");
      assert.equal(plan.maxAffectedScope, "T1");
      assert.equal(plan.followUps.length, 0);
      assert(!ids(plan).includes("full"));
      const run = () => execFileSync(
        process.execPath,
        [path.join(ROOT, command.args[0]), ...command.args.slice(1), "--root", root],
        { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } },
      );
      assert.match(run(), /status=ok skills=1/u);

      await writeFile(path.join(root, "docs/unrelated.md"), "## Renamed Unrelated Section\n");
      assert.match(run(), /status=ok skills=1/u);
      const combined = buildAffectedPlan(["docs/guide.md", "docs/unrelated.md"], { root });
      assert.equal(ids(combined).filter((id) => id === "skill-health").length, 1);
      assert(!ids(buildAffectedPlan(["web/src/count.mjs"], { root })).includes("skill-health"));

      await writeFile(path.join(root, "docs/guide.md"), "## Renamed Section\n");
      assert.throws(run, (error) => {
        assert.equal(error.status, 1);
        assert.match(error.stderr, /missing anchor #existing-section/u);
        return true;
      });
      await rm(path.join(root, "docs/guide.md"));
      assert.throws(run, (error) => {
        assert.equal(error.status, 1);
        assert.match(error.stderr, /docs\/guide\.md#existing-section/u);
        return true;
      });
      await writeFile(path.join(root, "docs/guide.md"), "## Existing Section\n");
      assert.match(run(), /status=ok skills=1/u);
    },
  );
});

test("affected: phase-label gate scans only this change set", () => {
  const plan = buildAffectedPlan(
    [
      "docs/design/ui-design/交互设计说明.md",
      "docs/engineering/testing/自动化测试策略.md",
      "web/src/App.jsx",
    ],
    { root: ROOT },
  );
  const phaseLabels = plan.commands.find(
    (item) => item.id === "phase-labels:affected",
  );

  assert.deepEqual(phaseLabels?.args, [
    "scripts/qa/phase-label-boundaries.mjs",
    "docs/design/ui-design/交互设计说明.md",
    "docs/engineering/testing/自动化测试策略.md",
    "web/src/App.jsx",
  ]);
  assert.equal(
    phaseLabels?.args.includes("."),
    false,
    "affected 命名门禁不得退化为全仓扫描",
  );
});

test("affected: project Skill guides select the workbench route tests once, in addition to document health", () => {
  const plan = buildAffectedPlan(
    [".agents/skills/plush-test-governance/SKILL.md", ".agents/skills/plush-docs-governance/SKILL.md"],
    { root: ROOT },
  );

  assert.deepEqual(ids(plan).filter((id) => !id.startsWith("node-tests:")), [
    "diff-check",
    "phase-labels:affected",
    "docs-inventory",
    "skill-health",
  ]);
  assert.deepEqual(selectedTests(plan).sort(), [
    "scripts/qa/source-probes.test.mjs",
    "web/scripts/style-l1/diagramGeometry.test.mjs",
    "web/src/dev-workbench/config/devProjectSkills.test.mjs",
  ]);
  assert.equal(plan.followUps.length, 0);
  assert.equal(plan.maxAffectedScope, "T5");
  assert.equal(plan.localGate, "focused");
  const reference = buildAffectedPlan(
    [".agents/skills/plush-page-design-governance/references/page-semantics.md"],
    { root: ROOT },
  );
  assert.equal(reference.maxAffectedScope, "T1");
  assert(ids(reference).includes("skill-health"));
});

test("affected: customer raw-source README selects the fail-closed privacy boundary", () => {
  const plan = buildAffectedPlan(
    ["docs/customers/yoyoosun/raw-source-files/README.md"],
    { root: ROOT },
  );

  assert(ids(plan).includes("docs-inventory"));
  assert(
    plan.commands.some((item) =>
      item.args.includes(
        "scripts/qa/customer-source-repository-boundary.test.mjs",
      ),
    ),
  );
  assert.equal(plan.maxAffectedScope, "T6");
});

test("affected: non-public customer config binary selects the privacy boundary", () => {
  const plan = buildAffectedPlan(
    ["config/customers/yoyoosun/private-form.png"],
    { root: ROOT },
  );

  assert(
    plan.commands.some((item) =>
      item.args.includes(
        "scripts/qa/customer-source-repository-boundary.test.mjs",
      ),
    ),
  );
  assert(
    plan.commands.some((item) =>
      item.args.includes("scripts/qa/customer-package-lint.test.mjs"),
    ),
  );
  assert.equal(plan.maxAffectedScope, "T6");
});

test("affected: removed GitHub CI workflow runs the remaining workflow contract", () => {
  const plan = buildAffectedPlan([".github/workflows/ci.yml"], { root: ROOT });

  assert(
    plan.commands.some((item) =>
      item.args.includes("scripts/qa/github-write-boundary.test.mjs"),
    ),
  );
  assert(plan.followUps.some((item) => item.id === "remote-ci-enforcement"));
  assert.equal(plan.localGate, "focused");
});

test("affected: canonical GitLab pipeline changes run the GitLab contract", () => {
  const plan = buildAffectedPlan([".gitlab-ci.yml"], { root: ROOT });
  assert.equal(
    plan.commands.some((item) =>
      item.args.includes("scripts/qa/gitlab-ci.test.mjs"),
    ),
    true,
  );
  assert.equal(
    plan.followUps.some((item) => item.id === "remote-ci-enforcement"),
    true,
  );
});

test("affected: any GitHub workflow change runs the read-only mirror boundary", () => {
  const plan = buildAffectedPlan([".github/workflows/release.yml"], {
    root: ROOT,
  });

  assert(
    plan.commands.some((item) =>
      item.args.includes("scripts/qa/github-write-boundary.test.mjs"),
    ),
  );
  assert(plan.followUps.some((item) => item.id === "remote-ci-enforcement"));
  assert.equal(plan.localGate, "focused");
});

test("affected: broad canonical audit is non-blocking and explicit", () => {
  const runtimePlan = buildAffectedPlan(["server/internal/biz/workflow.go"], {
    root: ROOT,
  });
  assert(!ids(runtimePlan).includes("canonical-runtime-boundary"));

  const auditPlan = buildAffectedPlan(
    ["scripts/qa/experimental/canonical-runtime-audit.mjs"],
    { root: ROOT },
  );
  assert.deepEqual(ids(auditPlan), [
    "diff-check",
    "node-check:scripts/qa/experimental/canonical-runtime-audit.mjs",
    "phase-labels:affected",
  ]);
  assert(
    auditPlan.followUps.some(
      (item) => item.id === "experimental-canonical-audit",
    ),
  );
  assert.equal(auditPlan.localGate, "focused");
});

test("affected: a web helper retains its own test within related coverage", () => {
  const plan = buildAffectedPlan(["web/src/erp/utils/dateRange.mjs"], {
    root: ROOT,
  });

  assert(ids(plan).includes("web-lint"));
  assert(selectedTests(plan).includes("web/src/erp/utils/dateRange.test.mjs"));
  const focusedCommand = plan.commands.find((item) =>
    item.args.includes("web/src/erp/utils/dateRange.test.mjs"),
  );
  assert.deepEqual(focusedCommand?.args.slice(0, 8), [
    "scripts/qa/run-test-gate.mjs",
    "--kind",
    "node",
    "--label",
    "affected-direct",
    "--",
    "node",
    "--test",
  ]);
  assert.equal(ids(plan).includes("web-test"), false);
  assert.equal(plan.maxAffectedScope, "T5");
});

test("affected: a page without identifiable coverage retains web tests and browser proof", async () => {
  await withSourceFixture(
    {
      "web/src/pages/Uncovered.jsx": "export default () => null;",
      "web/src/scanner.test.mjs": "import fs from 'node:fs';",
    },
    (root) => {
      const plan = buildAffectedPlan(["web/src/pages/Uncovered.jsx"], { root });
      assert(ids(plan).includes("web-lint"));
      assert(ids(plan).includes("web-test"));
      assert(plan.followUps.some((item) => item.id === "browser-regression"));
    },
  );
});

test("affected: shared helpers include transitive consumers, aliases, cycles and opaque readers", async () => {
  await withSourceFixture(
    {
      "web/src/amount.mjs": "export const amount = 1;",
      "web/src/amount.test.mjs": "import './amount.mjs';",
      "web/src/money/index.js": "export * from '../amount.mjs';",
      "web/src/order.mjs": "import './money'; import './cycle.mjs';",
      "web/src/cycle.mjs": "import './order.mjs';",
      "web/src/order.test.mjs": "import './order.mjs';",
      "web/src/components/Amount.jsx": "import '@/amount.mjs';",
      "web/src/components/Amount.test.mjs": "import './Amount.jsx';",
      "web/src/scanner.test.mjs": "import fs from 'node:fs/promises';",
      "web/src/loader.mjs": "export const load = (name) => import(name);",
      "web/src/loader.test.mjs": "import './loader.mjs';",
      "web/src/unrelated.test.mjs": "export const unrelated = true;",
    },
    (root) => {
      const plan = buildAffectedPlan(["web/src/amount.mjs"], { root });
      assert.deepEqual(selectedTests(plan), [
        "web/src/amount.test.mjs",
        "web/src/components/Amount.test.mjs",
        "web/src/loader.test.mjs",
        "web/src/order.test.mjs",
        "web/src/scanner.test.mjs",
      ]);
      assert(!ids(plan).includes("web-test"));
    },
  );
});

test("affected: shared Web test helpers select their importing tests only", async () => {
  await withSourceFixture(
    {
      "web/scripts/test/harness.mjs": "export const install = () => true;",
      "web/src/erp/api/first.test.mjs":
        "import { install } from '../../../scripts/test/harness.mjs'; install();",
      "web/src/erp/utils/second.test.mjs":
        "import { install } from '../../../scripts/test/harness.mjs'; install();",
      "web/src/scanner.test.mjs": "import fs from 'node:fs';",
      "web/src/unrelated.test.mjs": "export const unrelated = true;",
    },
    (root) => {
      const plan = buildAffectedPlan(["web/scripts/test/harness.mjs"], {
        root,
      });

      assert.deepEqual(selectedTests(plan), [
        "web/src/erp/api/first.test.mjs",
        "web/src/erp/utils/second.test.mjs",
      ]);
      assert(ids(plan).includes("node-check:web/scripts/test/harness.mjs"));
      assert.equal(ids(plan).includes("web-test"), false);
      assert.equal(plan.localGate, "focused");
    },
  );
});

test("affected: full Web tests subsume source, script and dev-server tests exactly once", () => {
  const plan = buildAffectedPlan([
    "web/package.json",
    "web/src/erp/utils/dateRange.mjs",
    "web/scripts/runUnitTests.mjs",
    "web/dev-server/devDeliveryBridgePlugin.mjs",
    "scripts/qa/verify-node-test-summary.test.mjs",
  ], { root: ROOT });
  assert(ids(plan).includes("web-test"));
  assert.equal(selectedTests(plan).some((file) => file.startsWith("web/")), false);
  assert(selectedTests(plan).includes("scripts/qa/verify-node-test-summary.test.mjs"));
  assert(plan.prePushNodeTests.includes("web/src/erp/utils/dateRange.test.mjs"));
});

test("affected: output copies cannot masquerade as coverage of a production page", async () => {
  await withSourceFixture({
    "web/src/pages/Uncovered.jsx": "export default () => null;",
    "web/src/output/copy.test.mjs": "import '../pages/Uncovered.jsx';",
  }, (root) => {
    const plan = buildAffectedPlan(["web/src/pages/Uncovered.jsx"], { root });
    assert(ids(plan).includes("web-test"));
    assert.equal(selectedTests(plan).some((file) => file.includes("/output/")), false);
  });
});

test("affected: generated output readers do not widen a covered helper's test selection", async () => {
  await withSourceFixture({
    "web/src/amount.mjs": "export const amount = 1;",
    "web/src/amount.test.mjs": "import './amount.mjs';",
    "web/scripts/output/replica.test.mjs": "import fs from 'node:fs';",
    "web/dev-server/output/replica.test.mjs": "import fs from 'node:fs';",
  }, (root) => {
    const plan = buildAffectedPlan(["web/src/amount.mjs"], { root });
    assert.deepEqual(selectedTests(plan), ["web/src/amount.test.mjs"]);
    assert.equal(ids(plan).includes("web-test"), false);
  });
});

test("affected: a page can use a differently named source contract without all Web tests", async () => {
  await withSourceFixture(
    {
      "web/src/pages/Order.jsx": "export default () => null;",
      "web/src/contracts.test.mjs":
        "const source = new URL('./pages/Order.jsx', import.meta.url);",
      "web/src/unrelated.test.mjs": "export const unrelated = true;",
    },
    (root) => {
      const plan = buildAffectedPlan(["web/src/pages/Order.jsx"], { root });
      assert.deepEqual(selectedTests(plan), ["web/src/contracts.test.mjs"]);
      assert(!ids(plan).includes("web-test"));
      assert(plan.followUps.some((item) => item.id === "browser-regression"));
    },
  );
});

test("affected: entrypoints, styles and deleted modules cannot be narrowed by nearby tests", async () => {
  await withSourceFixture(
    {
      "web/src/index.jsx": "export default () => null;",
      "web/src/index.test.mjs": "import './index.jsx';",
      "web/src/erp/router.jsx": "export default [];",
      "web/src/theme.css": "body { color: black; }",
      "web/src/removed.test.mjs": "import './removed.mjs';",
    },
    (root) => {
      for (const file of [
        "web/src/index.jsx",
        "web/src/erp/router.jsx",
        "web/src/theme.css",
        "web/src/removed.mjs",
      ]) {
        assert(
          ids(buildAffectedPlan([file], { root })).includes("web-test"),
          file,
        );
      }
    },
  );
});

test("affected: lint configurations select their own boundary tests and static checks", () => {
  const eslint = buildAffectedPlan(["web/eslint.config.js"], { root: ROOT });
  assert.equal(eslint.localGate, "focused");
  assert(ids(eslint).includes("web-lint"));
  assert.deepEqual(selectedTests(eslint), [
    "web/scripts/navigationControls.test.mjs",
    "web/src/common/components/sharedComponentBoundaries.test.mjs",
    "web/src/erp/utils/selectControlContract.test.mjs",
  ]);
  const styles = buildAffectedPlan(["web/.stylelintrc"], { root: ROOT });
  assert.equal(styles.localGate, "focused");
  assert(ids(styles).includes("web-css"));
  const styleTests = [
    "web/scripts/stylelint/styleBoundaries.test.mjs",
    "web/scripts/stylelint/styleDeclarationOwnership.test.mjs",
  ];
  assert.deepEqual(selectedTests(styles), styleTests);
  for (const name of ["styleBoundaries", "controlLayoutSyntax", "styleDeclarationOwnership"]) {
    const boundaryRule = buildAffectedPlan([`web/scripts/stylelint/${name}.mjs`], { root: ROOT });
    assert.equal(boundaryRule.localGate, "focused");
    assert(ids(boundaryRule).includes("web-css"));
    assert.deepEqual(selectedTests(boundaryRule), name !== "styleDeclarationOwnership" ? [
      "web/scripts/style-l1/pageLayout.test.mjs",
      ...styleTests,
      "web/src/erp/components/business-list/BusinessToolbarWorkspace.test.mjs",
    ] : styleTests);
  }
  for (const plan of [eslint, styles]) {
    assert(!ids(plan).includes("web-test"));
    assert(!plan.followUps.some((item) => item.id === "browser-regression"));
  }
  assert.equal(buildAffectedPlan(["web/unknown-lint.config.js"], { root: ROOT }).localGate, "full");
});

test("affected: changing only a Web test does not require product lint or browser execution", () => {
  const file = "web/src/erp/pages/SalesOrdersPage.test.mjs";
  const plan = buildAffectedPlan([file], { root: ROOT });
  assert.deepEqual(selectedTests(plan), [file]);
  assert(!ids(plan).includes("web-lint"));
  assert(!ids(plan).includes("web-test"));
  assert(!plan.followUps.some((item) => item.id === "browser-regression"));
});

test("affected: Web references are refreshed between plans", async () => {
  await withSourceFixture(
    {
      "web/src/amount.mjs": "export const amount = 1;",
      "web/src/amount.test.mjs": "import './amount.mjs';",
      "web/src/consumer.test.mjs": "export const unrelated = true;",
    },
    async (root) => {
      assert(
        !selectedTests(
          buildAffectedPlan(["web/src/amount.mjs"], { root }),
        ).includes("web/src/consumer.test.mjs"),
      );
      await writeFile(
        path.join(root, "web/src/consumer.test.mjs"),
        "import './amount.mjs';",
      );
      assert(
        selectedTests(
          buildAffectedPlan(["web/src/amount.mjs"], { root }),
        ).includes("web/src/consumer.test.mjs"),
      );
    },
  );
});

test("affected: registered release test edits run only those tests serially", () => {
  const files = [
    "scripts/deploy/release-evidence-gate.test.mjs",
    "scripts/deploy/git-ancestry-relation.test.mjs",
  ];
  const plan = buildAffectedPlan(files, { root: ROOT });
  assert.deepEqual(selectedTests(plan), [...files].sort());
  assert.equal(plan.localGate, "focused");
  assert(!plan.affectedScopes.includes("T8"));
  assert(
    plan.commands
      .find((item) => item.id.startsWith("node-tests:"))
      .args.includes("--test-concurrency=1"),
  );
});

test("affected: runtime, resource-sensitive, unknown and deleted release paths retain full gates", async () => {
  for (const file of [
    "scripts/deploy/release-evidence-gate.mjs",
    "scripts/deploy/bootstrap-production-admin.runtime.test.mjs",
  ]) {
    assert.equal(
      buildAffectedPlan([file], { root: ROOT }).localGate,
      "full",
      file,
    );
  }
  await withSourceFixture(
    { "scripts/deploy/new.test.mjs": "export const fixture = true;" },
    (root) => {
      for (const file of [
        "scripts/deploy/new.test.mjs",
        "scripts/deploy/release-evidence-gate.test.mjs",
      ]) {
        assert.equal(
          buildAffectedPlan([file], { root }).localGate,
          "full",
          file,
        );
      }
    },
  );
});

test("affected: DEV 页面改动只选择聚焦合同与受影响桌面 smoke", () => {
  for (const [file, expectedScenario] of [
    [
      "web/src/dev-workbench/pages/DevDrillRecoveryPage.jsx",
      "dev-drill-recovery-desktop-light",
    ],
    [
      "web/scripts/style-l1/devFlowStateObservatoryScenarios.mjs",
      "dev-flow-state-observatory-desktop-light",
    ],
    [
      "web/src/dev-workbench/config/devQualityGates.mjs",
      "dev-quality-gates-desktop-light",
    ],
    [
      "web/src/dev-workbench/config/devRuntimeRecovery.mjs",
      "dev-page-database-migration-desktop-light",
    ],
    [
      "web/src/dev-workbench/pages/DevVersionCenterPage.jsx",
      "dev-version-center-tabs-pagination-desktop",
    ],
    [
      "web/src/dev-workbench/pages/delivery/version/buildVersionCenterModel.mjs",
      "dev-version-center-overview-evidence-desktop",
    ],
    [
      "web/src/dev-workbench/pages/DevProductCorePage.jsx",
      "dev-page-product-core-desktop-light",
    ],
    [
      "web/src/dev-workbench/components/DevPressurePanel.jsx",
      "dev-pressure-desktop",
    ],
    [
      "web/src/dev-workbench/components/DevPressureDataset.jsx",
      "dev-pressure-desktop",
    ],
    [
      "web/src/dev-workbench/config/devPressureData.mjs",
      "dev-pressure-desktop",
    ],
    [
      "web/src/dev-workbench/config/devPressure.mjs",
      "dev-pressure-desktop",
    ],
    [
      "web/src/dev-workbench/styles/dev-pressure.css",
      "dev-pressure-desktop",
    ],
    [
      "web/scripts/style-l1/devPressureScenarios.mjs",
      "dev-pressure-desktop",
    ],
    [
      "web/src/dev-workbench/pages/DevTestingPage.jsx",
      "dev-pressure-desktop",
    ],
    [
      "web/src/dev-workbench/pages/DevIntegrationPage.jsx",
      "dev-page-integration-desktop-light",
    ],
    [
      "web/src/dev-workbench/styles/dev-integration.css",
      "dev-page-integration-desktop-light",
    ],
    [
      "web/src/dev-workbench/components/DevProjectGraphView.jsx",
      "dev-page-integration-desktop-light",
    ],
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const governanceCommand = plan.commands.find((item) =>
      item.args.includes("scripts/qa/dev-page-governance.test.mjs"),
    );
    assert(
      governanceCommand,
      `${file} 必须直接执行 DEV 页面治理合同，不能只留下浏览器 follow-up`,
    );
    assert.equal(ids(plan).includes("web-test"), false, file);
    assert.equal(ids(plan).includes("full"), false, file);
    const browser = plan.followUps.find(
      (item) => item.id === "browser-regression",
    );
    assert(browser, file);
    assert.match(browser.text, /桌面/u, file);
    assert.match(browser.text, /不要求.*移动端/u, file);
    assert.match(browser.text, new RegExp(expectedScenario, "u"), file);
  }
});

test("affected: 连线规则文档和图形组件同时选择规则与浏览器回归", () => {
  for (const file of [
    "docs/architecture/业务节点驱动规范.md",
    "docs/design/可视化表达规范.md",
    "web/src/dev-workbench/components/flow-state/BusinessConnectionDiagram.jsx",
    "web/src/dev-workbench/components/flow-state/businessConnectionRules.css",
    "web/src/dev-workbench/config/devBusinessConnectionRules.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(selectedTests(plan).includes("web/src/dev-workbench/config/devBusinessConnectionRules.test.mjs"), file);
    const browser = plan.followUps.find((item) => item.id === "browser-regression");
    for (const scenario of ["dev-business-modeling", "dev-visualization-standards-desktop", "dev-visualization-interactions", "dev-flow-explorer-single-chain-layer-focus"]) {
      assert(browser?.text.includes(scenario), file);
    }
  }
});

test("affected: 流程探索保留场景读图、链路导航及失效链接检查", () => {
  for (const [file, expected] of [
    ["components/flow-state/BusinessScenarioMap.jsx", ["dev-flow-explorer-scenes"]],
    ["components/flow-state/ProductionCycleCase.jsx", ["dev-flow-explorer-scenes"]],
    ["components/flow-state/PurchaseFlowReceipt.jsx", ["dev-flow-explorer-scenes"]],
    ["components/flow-state/BusinessNodeFlow.jsx", ["dev-flow-explorer-composition"]],
    ["config/devBusinessComposition.mjs", ["dev-flow-explorer-composition"]],
    ["pages/DevFlowNodeDirectory.jsx", ["dev-flow-explorer-composition"]],
    ["pages/devFlowStateQuery.mjs", ["dev-flow-state-invalid-links"]],
    ["pages/DevFlowExplorerPage.jsx", ["dev-flow-explorer-scenes", "dev-flow-explorer-navigation-desktop"]],
    ["components/flow-state/BusinessMapVersions.jsx", ["dev-business-modeling"]],
    ["components/flow-state/BusinessMapViewSwitch.jsx", ["dev-business-modeling"]],
  ]) {
    const plan = buildAffectedPlan([`web/src/dev-workbench/${file}`], { root: ROOT });
    const browser = plan.followUps.find((item) => item.id === "browser-regression");
    for (const scenario of expected) assert.ok(browser?.text.includes(scenario), file);
  }
});

test("affected: 规则页面改动选择规则导航回归", () => {
  for (const file of [
    "web/src/dev-workbench/pages/DevFlowStateObservatoryPage.jsx",
    "web/src/dev-workbench/styles/dev-flow-state-observatory.css",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const browser = plan.followUps.find((item) => item.id === "browser-regression");
    assert(browser, file);
    assert.match(browser.text, /dev-business-rules-navigation-desktop/u, file);
    assert.doesNotMatch(browser.text, /dev-quality-gates-desktop-light/u, file);
    assert(plan.commands.some((item) => item.args.includes("scripts/qa/dev-page-governance.test.mjs")), file);
  }
});

test("affected: 接口清单模型复用同名测试并选择对应浏览器场景", () => {
  const plan = buildAffectedPlan(
    ["web/src/dev-workbench/config/devIntegration.mjs"],
    { root: ROOT },
  );
  assert(plan.commands.some((item) => item.args.includes("web/src/dev-workbench/config/devIntegration.test.mjs")));
  assert.equal(ids(plan).includes("web-test"), false);
  assert.equal(ids(plan).includes("full"), false);
  const browser = plan.followUps.find((item) => item.id === "browser-regression");
  assert(browser);
  assert.match(browser.text, /dev-page-integration-desktop-light/u);
});

test("affected: 财务规则选择业务口径阅读与关联总览回归", () => {
  for (const file of [
    "web/src/dev-workbench/config/devFinanceWorkbench.mjs",
    "web/src/dev-workbench/components/flow-state/FinanceRulesView.jsx",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const browser = plan.followUps.find((item) => item.id === "browser-regression");
    assert(browser, file);
    assert.match(browser.text, /dev-finance-rules-reading-desktop/u, file);
    assert.match(browser.text, /dev-finance-prototype-alignment/u, file);
  }
});

test("affected: shared DEV navigation expands only to the canonical desktop scenario set", () => {
  const plan = buildAffectedPlan(
    ["web/src/dev-workbench/config/devRoutes.mjs"],
    { root: ROOT },
  );
  const browser = plan.followUps.find(
    (item) => item.id === "browser-regression",
  );

  assert(browser);
  assert.match(browser.text, /dev-page-product-engineering-desktop-light/u);
  assert.match(browser.text, /dev-page-product-core-desktop-light/u);
  assert(plan.commands.some(({ args }) => args?.includes("web/src/dev-workbench/config/devWorkspaceTools.test.mjs")));
  assert.match(browser.text, /dev-page-development-resources-desktop-light/u);
  assert.match(browser.text, /dev-quality-gates-desktop-light/u);
  assert.match(browser.text, /dev-version-center-tabs-pagination-desktop/u);
  assert.match(browser.text, /dev-pressure-desktop/u);
  assert.match(browser.text, /dev-business-rules-navigation-desktop/u);
  assert.match(browser.text, /dev-business-rules-context-return-desktop/u);
  assert.match(browser.text, /dev-business-rules-selection-recovery-desktop/u);
  assert.match(browser.text, /dev-quality-menu-navigation-desktop-light/u);
  assert.doesNotMatch(browser.text, /mobile|dark/u);
});

test("affected: 控制台阅读改动选择相应的原位返回场景", () => {
  for (const [file, scenarios] of [
    ["components/DevDocumentFigure.jsx", ["dev-document-reading-roundtrip"]],
    ["components/DevIntegrationDiagram.jsx", ["dev-workbench-contextual-reading-desktop", "dev-specialist-diagram-legends"]],
    ["config/devIntegrationLegend.mjs", ["dev-specialist-diagram-legends"]],
    ["components/DevReadingNavigation.jsx", ["dev-document-reading-roundtrip", "dev-workbench-contextual-reading-desktop"]],
  ]) {
    const plan = buildAffectedPlan([`web/src/dev-workbench/${file}`], { root: ROOT });
    const browser = plan.followUps.find((item) => item.id === "browser-regression");
    for (const scenario of scenarios) assert.match(browser?.text ?? "", new RegExp(scenario, "u"), file);
  }
});

test("affected: DEV server ordinary plugins stay focused while privileged bridges retain stronger follow-up", () => {
  const ordinary = buildAffectedPlan(
    ["web/dev-server/devCustomerConfigPlugin.mjs"],
    { root: ROOT },
  );
  assert(
    ordinary.commands.some((item) =>
      item.args.includes("web/dev-server/devCustomerConfigPlugin.test.mjs"),
    ),
  );
  assert(
    ids(ordinary).includes(
      "node-check:web/dev-server/devCustomerConfigPlugin.mjs",
    ),
  );
  assert.equal(ids(ordinary).includes("full"), false);
  assert.equal(ordinary.followUps.length, 0);

  const privileged = buildAffectedPlan(
    ["web/dev-server/devDeliveryBridgePlugin.mjs"],
    { root: ROOT },
  );
  assert(
    privileged.commands.some((item) =>
      item.args.includes("web/dev-server/devDeliveryBridgePlugin.test.mjs"),
    ),
  );
  assert(
    privileged.commands.some((item) =>
      item.args.includes("web/dev-server/devServerSecurity.test.mjs"),
    ),
  );
  assert(
    privileged.followUps.some((item) => item.id === "dev-operation-boundary"),
  );
  assert.equal(ids(privileged).includes("full"), false);

  const quality = buildAffectedPlan(
    ["web/dev-server/devQualityGatePlugin.mjs"],
    { root: ROOT },
  );
  assert(
    quality.commands.some((item) =>
      item.args.includes(
        "scripts/qa/dev-quality-gate-provider-boundary.test.mjs",
      ),
    ),
  );
});

test("affected: 子代理开关脚本和插件单独变更也要验证本机权限与隔离同步", () => {
  for (const file of [
    "web/dev-server/codex-subagents.py",
    "web/dev-server/gemini-delegation.py",
    "web/dev-server/devSubagentPolicyPlugin.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const tests = selectedTests(plan);
    assert(tests.includes("web/dev-server/devSubagentPolicyPlugin.test.mjs"), file);
    assert(tests.includes("web/dev-server/devServerSecurity.test.mjs"), file);
    assert(plan.followUps.some((item) => item.id === "dev-operation-boundary"), file);
  }
});

test("affected: pressure bridges select their report and action contracts plus operation boundaries", () => {
  for (const file of [
    "web/dev-server/devQaTestingPlugin.mjs",
    "web/dev-server/devQaPressureReports.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const tests = selectedTests(plan);
    assert(tests.includes(file.replace(/\.mjs$/u, ".test.mjs")), file);
    assert(tests.includes("web/dev-server/devServerSecurity.test.mjs"), file);
    assert(plan.followUps.some((item) => item.id === "dev-operation-boundary"), file);
    assert.equal(ids(plan).includes("full"), false, file);
  }
});

test("affected: combined direct-test command keeps a bounded stable id", () => {
  const plan = buildAffectedPlan(
    [
      "web/scripts/style-l1/devFlowStateObservatoryScenarios.mjs",
      "web/scripts/style-l1/devVersionCenterScenarios.mjs",
      "web/scripts/style-l1/mobileTaskRecoveryScenarios.test.mjs",
    ],
    { root: ROOT },
  );
  const command = plan.commands.find(
    (item) =>
      item.id.startsWith("node-tests:") &&
      item.args.includes(
        "web/scripts/style-l1/mobileTaskRecoveryScenarios.test.mjs",
      ),
  );

  assert(command);
  assert(command.id.length <= 100);
  assert.match(command.id, /^node-tests:sha256:[a-f0-9]{24}$/u);
  assert(
    command.args.includes(
      "web/scripts/style-l1/devFlowStateObservatoryScenarios.test.mjs",
    ),
  );
  assert(
    command.args.includes(
      "web/scripts/style-l1/devVersionCenterScenarios.test.mjs",
    ),
  );
});

test("affected: schema changes select migration guard and data tests without auto-generating files", () => {
  const plan = buildAffectedPlan(
    ["server/internal/data/model/schema/product_sku.go"],
    {
      root: ROOT,
    },
  );

  assert(ids(plan).includes("db-guard"));
  assert(ids(plan).includes("migration-contracts"));
  assert(ids(plan).includes("server-data"));
  assert(
    plan.commands.some((item) =>
      item.args.includes("scripts/qa/schema-docs.test.mjs"),
    ),
  );
  assert(plan.followUps.some((item) => item.id === "schema-generation"));
  assert.equal(ids(plan).includes("full"), false);
});

test("affected: generated Ent changes select DB proof and regeneration follow-up", () => {
  const plan = buildAffectedPlan(["server/internal/data/model/ent/client.go"], {
    root: ROOT,
  });

  assert(ids(plan).includes("db-guard"));
  assert(ids(plan).includes("server-data"));
  assert(
    plan.commands.some((item) =>
      item.args.includes("scripts/qa/schema-docs.test.mjs"),
    ),
  );
  assert(plan.followUps.some((item) => item.id === "schema-generation"));
});

test("affected: schema catalog and generated data dictionary run drift checks", () => {
  for (const file of [
    "server/docs/database/table-catalog.json",
    "server/docs/database/库存与质检.md",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(ids(plan).includes("docs-inventory"), file);
    assert(
      plan.commands.some((item) =>
        item.args.includes("scripts/qa/schema-docs.test.mjs"),
      ),
      file,
    );
    assert.equal(plan.localGate, "focused", file);
    assert.equal(plan.maxAffectedScope, "T1", file);
  }
});

test("affected: schema-doc generator changes run server and projection tests", () => {
  const plan = buildAffectedPlan(["server/cmd/schema-doc/main.go"], {
    root: ROOT,
  });

  assert(ids(plan).includes("server-all"));
  assert(
    plan.commands.some((item) =>
      item.args.includes("scripts/qa/schema-docs.test.mjs"),
    ),
  );
  assert.equal(plan.localGate, "focused");
});

test("affected: business fact repo changes include the local PostgreSQL transaction gate", () => {
  const plan = buildAffectedPlan(["server/internal/data/inventory_repo.go"], {
    root: ROOT,
  });

  assert(ids(plan).includes("server-domain"));
  assert.deepEqual(plan.commands.filter(({ id }) => id === "critical-pg-test").map(({ bin, args }) => [bin, ...args]),
    [["node", "scripts/qa/disposable-database-runner.mjs", "--profile", "ci", "--workflow", "critical-postgres"]]);
  assert.equal(plan.maxAffectedScope, "T7");
});

test("affected: transactional workflow and customer repositories select critical PostgreSQL", () => {
  for (const file of [
    "server/internal/data/workflow_repo.go",
    "server/internal/data/customer_config_repo.go",
    "server/internal/data/source_document_repo.go",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(ids(plan).includes("critical-pg-test"), file);
  }
});

test("affected: material approval and shared unit rounding select PostgreSQL proof", () => {
  for (const file of [
    "server/internal/data/engineering_material_request_repo.go",
    "server/internal/data/engineering_material_calculation_test.go",
    "server/internal/biz/engineering_material_request.go",
    "server/internal/biz/unit_quantity.go",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(ids(plan).includes("server-domain"), file);
    assert(ids(plan).includes("critical-pg-test"), file);
    assert.equal(plan.maxAffectedScope, "T7", file);
  }
});

test("affected: role task quantity contract always selects PostgreSQL and browser proof", () => {
  for (const file of [
    "server/internal/service/jsonrpc_workflow_task.go",
    "server/internal/service/jsonrpc_workflow_task_board.go",
    "server/internal/service/jsonrpc_workflow_task_role_view.go",
    "server/internal/service/jsonrpc_workflow_task_action.go",
    "server/internal/service/jsonrpc_workflow_task_access.go",
    "web/src/erp/api/workflowApi.mjs",
    "web/scripts/test/workflowApiFixture.mjs",
    "web/scripts/test/mobileTaskActionHarness.mjs",
    "web/src/erp/mobile/hooks/useMobileRoleTaskRetry.test.mjs",
    "web/src/erp/mobile/hooks/useMobileRoleTaskScope.test.mjs",
    "web/src/erp/mobile/hooks/useMobileRoleTaskActions.js",
    "web/src/erp/api/workflowWorkbenchApi.test.mjs",
    "web/src/erp/api/workflowMutationApi.test.mjs",
    "web/src/erp/api/workflowTrackingApi.test.mjs",
    "web/src/erp/qa/workflowActionBoundary.test.mjs",
    "web/src/erp/mobile/hooks/mobileTaskPageContract.test.mjs",
    "web/scripts/style-l1/mobileTaskAssertions.mjs",
    "web/scripts/style-l1/mobileTaskScenarios.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(ids(plan).includes("critical-pg-test"), file);
    assert(
      plan.followUps.some((item) => item.id === "browser-regression"),
      file,
    );
    assert.equal(plan.maxAffectedScope, "T7", file);
  }
});

test("affected: customer config changes select the T6 boundary suite", () => {
  const plan = buildAffectedPlan(
    ["config/customers/yoyoosun/customerPackage.mjs"],
    {
      root: ROOT,
    },
  );

  assert(plan.affectedScopes.includes("T6"));
  const configCommand = plan.commands.find((item) =>
    item.args.includes("scripts/qa/customer-config-runtime-manifest.test.mjs"),
  );
  assert.equal(configCommand?.scope, "T6");
  assert(
    plan.commands.some((item) =>
      item.args.includes("config/customers/index.test.mjs"),
    ),
  );
  assert(
    plan.commands.some((item) =>
      item.args.includes("scripts/build/apply-customer-web-config.test.mjs"),
    ),
  );
  assert(
    plan.commands.some((item) =>
      item.args.includes(
        "scripts/qa/customer-package-preview-boundary.test.mjs",
      ),
    ),
  );
});

test("affected: private deployment template changes include isolation boundaries", () => {
  const plan = buildAffectedPlan(
    ["config/private-deployment-template/reference-customer.env.example"],
    { root: ROOT },
  );

  assert(
    plan.commands.some((item) =>
      item.args.includes("scripts/qa/private-deployment-boundaries.test.mjs"),
    ),
  );
  assert(
    plan.commands.some((item) =>
      item.args.includes(
        "scripts/qa/private-deployment-package-closure.test.mjs",
      ),
    ),
  );
});

test("affected: visible login pages still require browser regression", () => {
  const plan = buildAffectedPlan(["web/src/pages/AdminLogin/index.jsx"], {
    root: ROOT,
  });

  assert(plan.followUps.some((item) => item.id === "browser-regression"));
});

test("affected: production and outsourcing facts keep the PostgreSQL gate", () => {
  const plan = buildAffectedPlan(
    [
      "server/internal/biz/production_fact.go",
      "server/internal/data/outsourcing_fact_repo.go",
    ],
    { root: ROOT },
  );

  assert.deepEqual(plan.commands.filter(({ id }) => id === "critical-pg-test").map(({ bin, args }) => [bin, ...args]),
    [["node", "scripts/qa/disposable-database-runner.mjs", "--profile", "ci", "--workflow", "critical-postgres"]]);
});

test("affected: explicit paths cannot escape the repository", () => {
  assert.throws(
    () => buildAffectedPlan(["../../outside.test.mjs"], { root: ROOT }),
    /path must stay inside the repository/u,
  );
  assert.throws(
    () => buildAffectedPlan(["/tmp/outside.test.mjs"], { root: ROOT }),
    /path must stay inside the repository/u,
  );
});

test("affected: deleted tests do not execute stale paths", () => {
  const webPlan = buildAffectedPlan(["web/src/erp/utils/deleted.test.mjs"], {
    root: ROOT,
  });
  const qaPlan = buildAffectedPlan(["scripts/qa/deleted.test.mjs"], {
    root: ROOT,
  });

  assert(ids(webPlan).includes("web-test"));
  assert.equal(
    ids(webPlan).some((id) => id.includes("deleted.test.mjs")),
    false,
  );
  assert.deepEqual(ids(qaPlan), [
    "diff-check",
    "phase-labels:affected",
    "full",
  ]);
});

test("affected: QA shell scripts keep syntax proof and escalate without a sibling test", () => {
  const noSibling = buildAffectedPlan(["scripts/qa/go-vet.sh"], {
    root: ROOT,
  });
  assert.deepEqual(ids(noSibling), [
    "bash-n:scripts/qa/go-vet.sh",
    "diff-check",
    "phase-labels:affected",
    "full",
  ]);
  assert.equal(noSibling.localGate, "full");

  const withSibling = buildAffectedPlan(["scripts/qa/db-guard.sh"], {
    root: ROOT,
  });
  assert(ids(withSibling).includes("bash-n:scripts/qa/db-guard.sh"));
  assert(
    withSibling.commands.some((item) =>
      item.args.includes("scripts/qa/db-guard.test.mjs"),
    ),
  );
  assert.equal(ids(withSibling).includes("full"), false);
});

test("affected: migration preflight SQL files select the current migration chain contract", () => {
  for (const file of [
    "scripts/qa/populated-upgrade-20260714055504.sql",
    "scripts/qa/customer-config-cutover-20260714055825.sql",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert.equal(plan.localGate, "focused", file);
    assert.deepEqual(ids(plan), [
      "diff-check",
      "migration-contracts",
    ]);
  }
});

test("affected: uncommitted migration callers and tests select the chain once without applying", () => {
  const plan = buildAffectedPlan(
    [
      "web/dev-server/devDatabaseMigrationRuntime.mjs",
      "scripts/qa/populated-upgrade-preflight.test.mjs",
      "scripts/qa/migration-contracts.mjs",
    ],
    { root: ROOT },
  );
  assert.equal(plan.localGate, "focused");
  const checks = plan.commands.filter((item) => item.id === "migration-contracts");
  assert.equal(checks.length, 1);
  assert.deepEqual(checks[0].args, ["migrate_check"]);
  assert.equal(checks[0].cwd, "server");
  assert.equal(
    plan.commands.some((item) => item.id.startsWith("node-tests:") &&
      item.args.includes("scripts/qa/populated-upgrade-preflight.test.mjs")),
    false,
  );
  assert.equal(
    plan.commands.some((item) => item.args.includes("migrate_apply")),
    false,
  );
});

test("affected: populated upgrade fixture runs the static PostgreSQL gate contract", () => {
  for (const fixture of [
    "scripts/qa/fixtures/populated-upgrade-20260710150001.sql",
    "scripts/qa/fixtures/net-weight-kg-to-g-20260714165115.sql",
  ]) {
    const plan = buildAffectedPlan([fixture], { root: ROOT });
    assert.equal(plan.localGate, "focused", fixture);
    assert(
      plan.commands.some((item) =>
        item.args.includes("scripts/qa/critical-postgres-gate.test.mjs"),
      ),
      fixture,
    );
    assert.equal(ids(plan).includes("full"), false, fixture);
    assert.equal(
      ids(plan).some((id) => id.startsWith("critical-pg-")),
      false,
      fixture,
    );
  }
});

test("affected: default collection includes unstaged, staged, and untracked files", async () => {
  await withTempGitRepo(async (root) => {
    await writeFile(path.join(root, "tracked.txt"), "changed\n", "utf8");
    await writeFile(path.join(root, "staged.txt"), "staged\n", "utf8");
    await writeFile(path.join(root, "untracked.txt"), "untracked\n", "utf8");
    execFileSync("git", ["add", "staged.txt"], { cwd: root });

    assert.deepEqual(collectChangedFiles({ root }), [
      "staged.txt",
      "tracked.txt",
      "untracked.txt",
    ]);
    assert.deepEqual(collectChangedFiles({ root, staged: true }), [
      "staged.txt",
    ]);
  });
});

test("affected: deployment changes conservatively select full plus release follow-up", () => {
  const plan = buildAffectedPlan(["server/deploy/compose/prod/compose.yaml"], {
    root: ROOT,
  });

  assert.deepEqual(ids(plan), ["diff-check", "phase-labels:affected", "full"]);
  assert.equal(plan.localGate, "full");
  assert.equal(plan.maxAffectedScope, "T8");
  assert(plan.affectedScopes.includes("T8"));
  assert.equal(
    plan.commands.find((item) => item.id === "full")?.scope,
    "LOCAL_FULL",
  );
  assert(plan.followUps.some((item) => item.id === "release-validation"));
});

test("affected: unknown paths fail safe to full instead of silently skipping", () => {
  const plan = buildAffectedPlan(["unknown/new-tool.txt"], { root: ROOT });

  assert.deepEqual(ids(plan), ["diff-check", "full"]);
  assert.equal(plan.localGate, "full");
  assert.deepEqual(plan.affectedScopes, ["T0"]);
  assert.equal(plan.maxAffectedScope, "T0");
  assert.equal(
    plan.commands.find((item) => item.id === "full")?.scope,
    "LOCAL_FULL",
  );
});

test("affected: full subsumes focused commands but keeps browser follow-up visible", () => {
  const plan = buildAffectedPlan(
    ["web/src/erp/pages/SalesOrdersPage.jsx", "scripts/lib/pnpm.sh"],
    { root: ROOT },
  );

  assert.deepEqual(ids(plan), ["diff-check", "phase-labels:affected", "full"]);
  assert(plan.followUps.some((item) => item.id === "browser-regression"));
});

test("affected: focused plan selects an affected pre-push receipt", () => {
  const plan = buildAffectedPlan(["docs/engineering/security/个人信息委托处理协议模板.md"], {
    root: ROOT,
  });
  assert.deepEqual(selectPrePushProfile(plan), {
    profile: "affected",
    recommendedProfile: "affected",
    requiresFullConfirmation: false,
    requiresManagedDatabase: false,
    reasons: [],
  });

  const output = formatPlan(plan, {
    root: ROOT,
  });

  assert.match(output, /非 origin\/main.*affected 回执/u);
  assert.match(output, /正式 origin\/main.*server-ci.*GitLab exact-SHA CI/u);
  assert.match(output, /只授权普通非强制 push/u);
  assert.match(output, /受保护部署.*CI Gate 终态成功/u);
  assert.match(output, /scopes=T0,T1 max_scope=T1 local_gate=focused/u);
});

test("affected: unresolved follow-ups require explicit full pre-push", () => {
  const plan = buildAffectedPlan(["web/src/erp/pages/SalesOrdersPage.jsx"], {
    root: ROOT,
  });
  const selection = selectPrePushProfile(plan);

  assert.equal(selection.profile, "full");
  assert.equal(selection.recommendedProfile, "full");
  assert.equal(selection.requiresFullConfirmation, true);
  assert.equal(selection.requiresManagedDatabase, true);
  assert(selection.reasons.includes("required_follow_up:browser-regression"));
  const output = formatPlan(plan, { root: ROOT });
  assert.match(output, /须逐次显式使用 --full/u);
  assert.match(output, /正式 origin\/main.*server-ci/u);
});

test("affected: explicit full can only escalate a focused plan", () => {
  const plan = buildAffectedPlan(["docs/engineering/security/运维安全与勒索恢复.md"], {
    root: ROOT,
  });
  const selection = selectPrePushProfile(plan, { forceFull: true });

  assert.equal(selection.profile, "full");
  assert.equal(selection.recommendedProfile, "affected");
  assert.equal(selection.requiresFullConfirmation, false);
  assert.equal(selection.requiresManagedDatabase, true);
  assert(selection.reasons.includes("explicit_full"));
});

test("workbench navigation selects the centralized GitLab entry check", () => {
  for (const file of [
    "web/src/dev-workbench/components/DevPageHeader.jsx",
    "web/src/dev-workbench/pages/DevTestingPage.jsx",
    "web/src/dev-workbench/styles/dev-quality-workflow.css",
    "web/scripts/style-l1/devTestingOverviewAssertions.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const browser = plan.followUps.find(({ id }) => id === "browser-regression");
    assert.ok(browser?.text.includes("dev-testing-gitlab-entry-desktop-light"), file);
  }
});

test('workbench consumers select task regressions directly and independent builds retain artifact acceptance', () => {
  for (const [file, ...scenarios] of [
    ['components/DevVerificationEvidence.jsx', 'dev-server-verification-layout-desktop-light'],
    ['components/quality-gates/QualityGateRunView.jsx', 'dev-quality-gates-local-diagnostics-desktop-light'],
    ['components/quality-gates/QualityGateContextStrip.jsx', 'dev-quality-gates-local-diagnostics-desktop-light'],
    ['components/quality-gates/QualityGateExecutionFlow.jsx', 'dev-quality-gates-local-diagnostics-desktop-light'],
    ['styles/dev-quality-gates.css', 'dev-quality-gates-local-diagnostics-desktop-light'],
    ['pages/DevQualityGatesPage.jsx', 'dev-quality-gates-local-diagnostics-desktop-light', 'dev-quality-menu-navigation-desktop-light'],
    ['pages/DevTestingPage.jsx', 'dev-pressure-desktop', 'dev-quality-menu-navigation-desktop-light'],
    ['components/DevChainScenarioMatrix.jsx', 'dev-testing-report-layout-desktop-light', 'dev-quality-menu-navigation-desktop-light'],
    ['styles/dev-testing-overview.css', 'dev-testing-report-layout-desktop-light'],
    ['styles/dev-quality-workflow.css', 'dev-testing-report-layout-desktop-light'],
    ['styles/dev-business-rules.css', 'dev-testing-source-cases', 'dev-quality-menu-navigation-desktop-light'],
    ['components/quality-gates/QualityGateGovernanceViews.jsx', 'dev-quality-gates-layout-desktop-light'],
    ['pages/data-preparation/DataPreparationReport.jsx', 'dev-data-preparation-workflow-desktop'],
    ['components/flow-state/RuntimeView.jsx', 'dev-flow-state-details-desktop-light'],
    ['pages/DevProjectSkillsPage.jsx', 'dev-project-skills-guidance-desktop-light'],
  ]) {
    const plan = buildAffectedPlan([`web/src/dev-workbench/${file}`], { root: ROOT });
    const browser = plan.followUps.find(({ id }) => id === 'browser-regression')?.text;
    for (const scenario of scenarios) assert(browser?.includes(scenario), `${file}: ${scenario}`);
  }
  for (const file of ['web/vite.workbench.config.mjs', 'web/src/dev-workbench/pages/DevQualityGatesPage.jsx', 'web/scripts/standaloneWorkbenchSmoke.mjs']) {
    assert(buildAffectedPlan([file], { root: ROOT }).followUps.some(({ id }) => id === 'workbench-artifact-browser'), file);
  }
});

test("MCP changes select one isolated install, the pin contract and only the needed browser check", () => {
  const select = (...files) => buildAffectedPlan(files.map((name) => "tools/plush-erp-mcp/" + name), { root: ROOT });
  const service = select("server.mjs", "gitlab.test.mjs", "macos/install-login-agent.mjs");
  assert.equal(service.localGate, "focused");
  assert.ok(service.prePushNodeTests.includes("scripts/qa/plush-erp-mcp.test.mjs"));
  assert.deepEqual(service.commands.filter(({ id }) => id === "mcp-integration").map(({ args }) => args),
    [["scripts/qa/plush-erp-mcp.mjs"]]);
  for (const name of ["package.json", "package-lock.json", "visualization/export.mjs"]) {
    const plan = select(name, "snapshot.mjs");
    assert.equal(plan.localGate, "focused");
    assert.deepEqual(plan.commands.find(({ id }) => id === "mcp-integration").args,
      ["scripts/qa/plush-erp-mcp.mjs", "--viewer"]);
  }
  assert.ok(!ids(select("README.md")).includes("mcp-integration"));
  const mixed = buildAffectedPlan(["Makefile", "tools/plush-erp-mcp/server.mjs"], { root: ROOT });
  assert.ok(ids(mixed).includes("mcp-integration"));
  assert.equal(mixed.localGate, "full");
});

test("需求交付追踪在存储、接口、命令或页面单侧变化时均核对关联与授权", () => {
  for (const file of [
    "web/dev-server/devProductChangeDatabase.mjs",
    "web/dev-server/devProductChangeRecordsPlugin.mjs",
    "web/dev-server/productChangeCli.mjs",
    "web/src/dev-workbench/components/DevProductCoreTrace.jsx",
    "web/src/dev-workbench/config/devProductCoreChangeRecords.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const args = plan.commands.flatMap((item) => item.args);
    for (const name of ["productChangeCli", "productChangeTrace"]) {
      assert(args.includes(`web/dev-server/${name}.test.mjs`), file);
    }
  }
});

test("audit summary and production route select their explicit boundary contracts", () => {
  for (const [file, expected] of [
    ["web/src/erp/pages/AuditLogsPage.jsx", "scripts/qa/frontend-error-message-boundary.test.mjs"],
    ["web/src/erp/utils/auditLogChanges.mjs", "scripts/qa/frontend-error-message-boundary.test.mjs"],
    ["docs/architecture/生产订单源单边界评审.md", "scripts/qa/production-wip-contract.test.mjs"],
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    assert(plan.commands.some(({ args }) => args.includes(expected)), file);
    assert(plan.prePushNodeTests.includes(expected), file);
  }
});

test("affected: web dependency and Vite changes select audit and production boundary checks", () => {
  for (const file of ["web/package.json", "web/pnpm-lock.yaml"]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    const list = ids(plan);
    assert(list.includes("web-build"), file);
    assert(list.includes("web-production-boundary"), file);
    assert(list.includes("web-dependency-audit"), file);
    assert(
      list.indexOf("web-dependency-audit") < list.indexOf("web-build"),
      "web-dependency-audit 应早于 web-build 运行以提前暴露高危依赖",
    );
    assert.equal(plan.prePushNodeTests.some((item) => item.includes("pnpm-audit")), false, file);
  }
  const vitePlan = buildAffectedPlan(["web/vite.config.mjs"], { root: ROOT });
  assert(ids(vitePlan).includes("web-build"));
  assert(ids(vitePlan).includes("web-production-boundary"));
  assert.equal(ids(vitePlan).includes("web-dependency-audit"), false);
  assert(vitePlan.prePushNodeTests.includes("scripts/qa/dev-workbench-boundary.test.mjs"));

  // 混合部署脚本升级为 full 时，仍须保留 web-dependency-audit（本地 full.sh 不含在线审计）。
  const mixed = buildAffectedPlan(
    ["web/package.json", "server/deploy/gitlab/runner-playwright-seed.mjs"],
    { root: ROOT },
  );
  assert.equal(mixed.localGate, "full");
  assert(ids(mixed).includes("web-dependency-audit"));
  assert(mixed.prePushNodeTests.includes("scripts/qa/gitlab-ci.test.mjs"));
});

test("affected: 业务动作及其生成依据和具名测试触发相同的对应关系检查", () => {
  for (const file of [
    "web/src/dev-workbench/config/devSceneActionMapping.mjs",
    "web/src/dev-workbench/config/devBusinessCommandBindings.mjs",
    "web/src/dev-workbench/config/rpcInspection.generated.mjs",
    "web/src/dev-workbench/config/devBusinessChainStepContracts.mjs",
    "server/internal/data/production_rework_source_test.go",
    "scripts/qa/lib/scene-mapping-gate.mjs",
  ]) {
    const plan = buildAffectedPlan([file], { root: ROOT });
    for (const suite of [
      "scripts/qa/lib/business-test-symbols.test.mjs",
      "scripts/qa/business-map.test.mjs",
      "scripts/qa/business-rule-catalog.test.mjs",
      "web/src/dev-workbench/config/devBusinessScenes.test.mjs",
    ]) {
      assert(plan.prePushNodeTests.includes(suite), file);
      assert(plan.localGate === "full" || selectedTests(plan).includes(suite) ||
        (suite.startsWith("web/") && ids(plan).includes("web-test")), file);
    }
  }
});

test("角色聚合的实现与竞态用例各自选择一次真库验证", () => {
  for (const name of ["admin_manage_repo.go", "admin_manage_postgres_concurrency_test.go"]) {
    const plan = buildAffectedPlan(["server/internal/data/" + name]);
    assert.equal(ids(plan).filter((id) => id === "critical-pg-test").length, 1);
  }
});

test("合并已覆盖的领域与图形检查，保留触发原因和浏览器验证", () => {
  const files = ["server/internal/biz/purchase_return.go", "server/internal/service/jsonrpc_purchase_return.go"];
  const go = buildAffectedPlan(files);
  assert(!ids(go).includes("server-domain"));
  assert.deepEqual(go.commands.find((item) => item.id === "server-api").reasons, files);
  const css = "web/src/common/components/diagram/diagramConnections.css";
  const plan = buildAffectedPlan([css]);
  assert(ids(plan).includes("web-test"));
  assert(!selectedTests(plan).some((file) => file.endsWith("mermaidFlowLayout.test.mjs")));
  assert(plan.followUps.some(({ id }) => id === "diagram-routing-browser"));
  assert(plan.commands.find(({ id }) => id === "web-test").reasons.includes(css));
});

test("删除或改名保留旧路径分析，只对仍在的脚本做语法检查", async () => {
  await withTempGitRepo(async (root) => {
    for (const file of ["web/dev-server/removed.mjs", "scripts/qa/removed.sh"]) {
      const check = (plan, target) => plan.commands.find(({ args }) =>
        args.at(-1) === target && ["--check", "-n"].includes(args[0]));
      const renamed = file.replace("removed", "renamed");
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), "");
      execFileSync("git", ["add", file], { cwd: root });
      await rm(path.join(root, file));
      await writeFile(path.join(root, renamed), file.endsWith(".sh") ? "if then" : "const =");
      const files = collectChangedFiles({ root });
      const plan = buildAffectedPlan(files, { root });
      assert(plan.changedFiles.includes(file));
      assert(!check(plan, file));
      const { bin, args } = check(plan, renamed);
      assert.throws(() => execFileSync(bin, args, { cwd: root, stdio: "pipe" }));
      const missing = file.replace("removed", "unknown");
      assert(check(buildAffectedPlan([missing], { root }), missing));
    }
  });
});

test("图形样式与部署专项混合时保留串行约束和完整测试集合", () => {
  const deployment = "scripts/deploy/gitlab-replica.test.mjs";
  const plan = buildAffectedPlan(["web/src/common/components/diagram/diagramConnections.css", deployment]);
  assert.equal(executionCount(plan, deployment), 1);
  assert(plan.commands.some(({ args }) => args.includes(deployment) && args.includes("--test-concurrency=1")));
  for (const file of ["web/src/common/components/diagram/mermaidFlowLayout.test.mjs", "web/src/common/components/diagram/diagramConnections.test.mjs"]) {
    assert.equal(executionCount(plan, file), 1);
  }
});
