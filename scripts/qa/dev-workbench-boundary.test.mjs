import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  DEV_SECONDARY_NAV_ITEMS,
  DEV_WORKSPACE_NAV_ITEMS,
} from "../../web/src/dev-workbench/config/devRoutes.mjs";
import {
  scanProductionSourceMarkers,
  stripCommentsPreservingStrings,
} from "./dev-workbench-production-boundary.mjs";

const repoRoot = path.resolve(import.meta.dirname, "../..");

function read(relativePath) {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

function listFiles(relativeDir) {
  const absoluteDir = path.join(repoRoot, relativeDir);
  return readdirSync(absoluteDir, { withFileTypes: true }).flatMap((entry) => {
    const relativePath = path.posix.join(relativeDir, entry.name);
    return entry.isDirectory() ? listFiles(relativePath) : [relativePath];
  });
}

test("研发控制台不提供来源文件清单或复制文件路径的操作", () => {
  for (const file of listFiles("web/src/dev-workbench")) {
    if (!/\.[jt]sx?$/u.test(file) || /\.test\./u.test(file)) continue;
    const source = read(file);
    assert.doesNotMatch(source, /\bDevSourceReferences?\b|data-source-reference|aria-label="来源文件"|预检来源路径|可下载证据清单|Hook 文件说明/u, file);
    assert.doesNotMatch(source, /复制(?:完整|文档|清单|源码|文件|来源|相对|绝对)*(?:路径|文件名)/u, file);
    assert.doesNotMatch(
      source,
      /(?:\bcopyText(?:ToClipboard)?\(|\bwriteText\(|\bcopyable\s*=\s*\{\{\s*text:|\bcopyable[^>]*>\s*\{)\s*[\w.]*?(?:path|filename|file)\b/iu,
      file,
    );
  }
});

test("dev workbench boundary: product app keeps one DEV-only dynamic bridge", () => {
  const productFiles = [
    ...listFiles("web/src/erp"),
    ...listFiles("web/src/common"),
    "web/src/App.jsx",
  ].filter((file) => /\.(?:css|js|jsx|mjs)$/u.test(file));
  const bridgePath = "web/src/erp/router.jsx";

  for (const file of productFiles) {
    const source = read(file);
    const importsWorkbench = /(?:from\s+|import\()['"]@\/dev-workbench\//u.test(
      source,
    );
    if (file === bridgePath) {
      assert.match(
        source,
        /const DevWorkbenchBridge\s*=\s*import\.meta\.env\.DEV[\s\S]{0,180}?import\(['"]@\/dev-workbench\/DevWorkbenchBridge\.jsx['"]\)/u,
      );
      assert.match(
        source,
        /<Route path="\/__dev\/\*" element=\{<DevWorkbenchBridge \/>\}/u,
      );
      assert.match(
        source,
        /<DevWorkbenchBridge>\{children\}<\/DevWorkbenchBridge>/u,
      );
      assert.equal(
        source.match(/@\/dev-workbench\//gu)?.length,
        1,
        "ERP router must keep exactly one workbench bridge",
      );
      continue;
    }
    assert.equal(
      importsWorkbench,
      false,
      `${file} must not import the DEV-only workbench`,
    );
  }

  const bridge = read("web/src/dev-workbench/DevWorkbenchBridge.jsx");
  assert.match(bridge, /if \(children !== undefined\)/u);
  assert.match(
    bridge,
    /<DevRuntimeRecoveryBoundary>\{children\}<\/DevRuntimeRecoveryBoundary>/u,
  );
  assert.equal(bridge.match(/<DevRuntimeRecoveryBoundary>/gu)?.length, 1);
  assert.match(bridge, /import\(['"]\.\/DevWorkbenchRoutes\.jsx['"]\)/u);
});

test("dev workbench boundary: source and styles live outside product directories", () => {
  for (const legacyPath of [
    "web/src/erp/config/devRoutes.mjs",
    "web/src/erp/config/devHub.mjs",
    "web/src/erp/pages/DevHubPage.jsx",
    "web/src/erp/components/dev/DevPageNav.jsx",
    "web/src/erp/styles/app/dev-navigation.css",
    "web/src/erp/components/PermissionRelationshipGraphModal.jsx",
    "web/src/erp/utils/permissionRelationshipGraph.mjs",
    "web/src/erp/styles/app/permission-relationship-graph.css",
  ]) {
    assert.equal(
      existsSync(path.join(repoRoot, legacyPath)),
      false,
      legacyPath,
    );
  }

  for (const requiredPath of [
    "web/src/dev-workbench/DevWorkbenchRoutes.jsx",
    "web/src/dev-workbench/config/devRoutes.mjs",
    "web/src/dev-workbench/pages/DevWorkbenchAreaPage.jsx",
    "web/src/dev-workbench/pages/data-preparation/DataPreparationReport.jsx",
    "web/src/dev-workbench/pages/DevDatabaseMigrationPage.jsx",
    "web/src/dev-workbench/pages/DevQualityGatesPage.jsx",
    "web/src/dev-workbench/pages/DevDrillRecoveryPage.jsx",
    "web/src/dev-workbench/pages/DevPermissionRelationshipsPage.jsx",
    "web/src/dev-workbench/pages/DevIntegrationPage.jsx",
    "web/src/dev-workbench/components/DevProjectGraphView.jsx",
    "web/src/dev-workbench/components/DevPageNav.jsx",
    "web/src/dev-workbench/config/devDataPreparation.mjs",
    "web/src/dev-workbench/config/devDatabaseMigration.mjs",
    "web/src/dev-workbench/config/devQualityGates.mjs",
    "web/src/dev-workbench/config/devRecovery.mjs",
    "web/src/dev-workbench/config/devPermissionRelationshipGraph.mjs",
    "web/src/dev-workbench/styles/dev-data-preparation.css",
    "web/src/dev-workbench/styles/dev-database-migration.css",
    "web/src/dev-workbench/styles/dev-quality-gates.css",
    "web/src/dev-workbench/styles/dev-drill-recovery.css",
    "web/src/dev-workbench/styles/dev-permission-relationships.css",
    "web/src/dev-workbench/styles/index.css",
  ]) {
    assert.equal(
      existsSync(path.join(repoRoot, requiredPath)),
      true,
      requiredPath,
    );
  }

  const forbiddenProductStyleMarkers = [
    ".erp-dev-docs",
    ".erp-dev-capability",
    ".erp-dev-ui-design",
    ".erp-dev-hub",
    ".erp-dev-flow-state",
    ".erp-dev-data-",
    ".erp-dev-database-",
    ".erp-dev-quality-gates",
    ".erp-dev-workspace-nav",
    ".erp-dev-permission-relationships",
    ".erp-permission-relationship",
  ];
  const productStyles = listFiles("web/src/erp/styles")
    .filter((file) => file.endsWith(".css"))
    .map((file) => read(file))
    .join("\n");
  for (const marker of forbiddenProductStyleMarkers) {
    assert.doesNotMatch(
      productStyles,
      new RegExp(marker.replace(".", "\\."), "u"),
    );
  }

  const workbenchStyles = listFiles("web/src/dev-workbench/styles")
    .filter((file) => file.endsWith(".css"))
    .map((file) => read(file))
    .join("\n");
  assert.doesNotMatch(
    workbenchStyles,
    /\.erp-login-/u,
    "formal login styles must not live in the DEV-only workbench bundle",
  );
  assert.match(
    read("web/src/erp/styles/app.css"),
    /@import '\.\/app\/login\.css';/u,
    "product app must import the formal login stylesheet",
  );
});

test("dev workbench boundary: Node serve bridges are centralized outside browser sources", () => {
  const rootDevModules = readdirSync(path.join(repoRoot, "web"), {
    withFileTypes: true,
  })
    .filter(
      (entry) =>
        entry.isFile() &&
        /^dev[A-Z].*(?:Plugin|Plugins|Runtime).*\.mjs$/u.test(entry.name),
    )
    .map((entry) => entry.name);
  assert.deepEqual(rootDevModules, []);

  for (const requiredPath of [
    "web/dev-server/README.md",
    "web/dev-server/devWorkbenchPlugins.mjs",
    "web/dev-server/devCustomerConfigPlugin.mjs",
    "web/dev-server/devCustomerImportDryRunPlugin.mjs",
    "web/dev-server/devDataPreparationPlugin.mjs",
    "web/dev-server/devDatabaseMigrationPlugin.mjs",
    "web/dev-server/devDatabaseMigrationRecoveryPlugin.mjs",
    "web/dev-server/devDatabaseMigrationRuntime.mjs",
    "web/dev-server/devDeliveryBridgePlugin.mjs",
    "web/dev-server/devQaCoveragePlugin.mjs",
    "web/dev-server/devQualityGatePlugin.mjs",
    "web/dev-server/devServerSecurity.mjs",
  ]) {
    assert.equal(
      existsSync(path.join(repoRoot, requiredPath)),
      true,
      requiredPath,
    );
  }

  const viteConfig = read("web/vite.shared.mjs");
  assert.match(
    viteConfig,
    /const DEV_WORKBENCH_PLUGIN_MODULE = new URL\(\s*'\.\/dev-server\/devWorkbenchPlugins\.mjs',\s*import\.meta\.url\s*\)\.href/u,
  );
  assert.match(viteConfig, /await import\(DEV_WORKBENCH_PLUGIN_MODULE\)/u);
  assert.match(viteConfig, /isDev && command === 'serve'/u);
  assert.doesNotMatch(
    viteConfig,
    /(?:from|import)\s*(?:\(\s*)?['"]\.\/(?:dev-server\/|vite\.docs\.mjs['"])/u,
    "the production Vite builder omits DEV server modules and the workbench document inventory",
  );
});

test("dev workbench boundary: primary navigation exposes four responsibility areas", () => {
  assert.deepEqual(
    DEV_WORKSPACE_NAV_ITEMS.map(({ key, route }) => ({ key, route })),
    [
      {
        key: "product-engineering",
        route: "/__dev/product-engineering",
      },
      { key: "development-resources", route: "/__dev/development-resources" },
      { key: "quality", route: "/__dev/quality" },
      { key: "delivery", route: "/__dev/delivery" },
    ],
  );
  assert(
    DEV_SECONDARY_NAV_ITEMS.some(
      (item) => item.route === "/__dev/integration" && item.areaKey === "development-resources",
    ),
    "接口与集成归入开发资源",
  );
  assert(
    DEV_SECONDARY_NAV_ITEMS.every(
      (item) =>
        item.route.startsWith("/__dev/") &&
        ["product-engineering", "development-resources", "quality", "delivery"].includes(item.areaKey),
    ),
  );
});

const allowedERPImports = new Set([
  "utils/processRuntimePresentation.mjs",
  "api/approvalSettingsApi.mjs",
  "utils/approvalSettingsActivation.mjs",
  "utils/permissionCenterAccess.mjs",
  "utils/permissionCenterSearch.mjs",
  "utils/permissionModuleLabels.mjs",
  "utils/adminIdentity.mjs",
  "config/printTemplates.mjs",
  "config/workflowStatus.mjs",
  "config/businessUsabilityCatalog.mjs",
  "config/roleHelpContent.mjs",
]);
const businessSamplePresentationImports = new Set([
  "components/business-list/BusinessFormPage.jsx",
  "components/business-list/BusinessFormPageContext.js",
  "components/business-list/BusinessFormSection.jsx",
  "components/business-list/BusinessLineItemsSection.jsx",
  "components/business-list/BusinessLineItemsTable.jsx",
  "components/business-list/BusinessLineItemActionButton.jsx",
  "components/business-list/BusinessCompactFieldTable.jsx",
  "components/business-list/BusinessGroupedLineItems.jsx",
  "components/master-data/ContactFormList.jsx",
  "components/business-list/BusinessTextArea.jsx",
  "components/business-list/BusinessDateInputs.jsx",
  "components/business-list/SourceImportPickerModal.jsx",
]);
const businessDateRangeDependencies = [
  ["components/business-list/DateRangeFilter.jsx", new Set([
    "react", "react-dom", "@/common/components/navigation/FilterField.jsx",
    "../../utils/filterDateRange.mjs", "./BusinessFilterPanelContext.mjs", "./FilterDateRangePicker.jsx",
  ])],
  ["components/business-list/FilterDateRangePicker.jsx", new Set([
    "react", "antd", "@ant-design/icons", "@/common/components/navigation/FilterChip.jsx",
    "@/common/components/navigation/FilterChipGroup.jsx", "@/common/components/overlay/OverlayScopeContext.mjs",
    "../../utils/businessDate.mjs", "../../utils/dateRange.mjs", "../../utils/filterDateRange.mjs",
    "./BusinessFilterPopoverContent.jsx", "./useDatePopup.js", "./filterDateRangePicker.css",
  ])],
  ["components/business-list/useDatePopup.js", new Set([
    "@/common/components/overlay/OverlayScopeContext.mjs",
  ])],
  ["components/business-list/BusinessFilterPopoverContent.jsx", new Set([
    "react", "antd", "@ant-design/icons", "@/common/components/overlay/OverlayScopeContext.mjs",
    "@/common/components/overlay/FilterPopoverPanel.jsx",
    "@/common/components/overlay/useAnchoredPopupSpace.js",
    "./BusinessFilterPanelContext.mjs",
  ])],
  ["components/business-list/BusinessFilterPanelContext.mjs", new Set(["react"])],
  ["components/business-list/filterDateRangePicker.css", new Set()],
];
const businessSampleFormStateDependencies = [
  "components/business-list/recordActionIcons.jsx",
  "components/business-list/BusinessActionTooltip.jsx",
  ...businessDateRangeDependencies.map(([file]) => file),
  "components/BusinessSplitHeader.jsx",
  "components/BusinessSplitCollapseButton.jsx",
  "components/businessSplitHeader.css",
  "components/business-list/BusinessForm.jsx",
  "components/business-list/BusinessSplitContext.jsx",
  "components/ReferenceRecordsContext.jsx",
  "components/business-list/BusinessEditorGroup.jsx",
  "hooks/useConfirmBlockedNavigation.js",
  "components/business-list/businessFormReadOnly.mjs",
  "components/business-list/BusinessLineFields.jsx",
  "components/business-list/BusinessLineItemGroupContext.js",
  "components/business-list/useBusinessLineItemGroups.js",
  "components/business-list/BusinessLineItemGroupControls.jsx",
  "components/business-list/BusinessLineTable.jsx",
  "components/business-list/useLineItemAppendScroll.mjs",
  "components/business-list/businessLineTable.css",
  "components/master-data/contactFormRows.mjs",
  "components/master-data/contactFormList.css",
  "utils/contactValidation.mjs",
  "components/business-list/BusinessLineEditor.jsx",
  "components/business-list/businessLineEditor.css",
  "utils/adjacentLineItemRuns.mjs",
  "hooks/useWorkflowTaskBusinessBusy.js",
];
const selectValueSamplePresentationImports = new Set([
  "components/business-list/BusinessLineItemsTable.jsx",
  "components/business-list/BusinessTextArea.jsx",
  "components/media/BusinessImagePlaceholder.jsx",
  "components/master-data/ProductFieldControl.jsx",
  "utils/referenceSelectOptions.mjs",
]);
const toolbarSamplePresentationImports = new Set([
  "components/business-list/recordActionIcons.jsx",
  "components/business-list/BusinessListLayout.jsx",
  "components/business-list/BusinessStatusFilter.jsx",
  "components/business-list/BusinessListToolbarActions.jsx",
  "components/business-list/ColumnOrderModal.jsx",
  "components/business-list/BusinessDetailsModal.jsx",
  "components/business-visualizations/BusinessVisualizationFrame.jsx",
  "components/ERPPageActions.jsx",
  "hooks/useBusinessPageContext.js",
  "utils/moduleTableColumns.mjs",
]);
const commonSamplePresentationDependencies = [
  "web/src/common/components/overlay/OverlayScopeContext.mjs",
  "web/src/common/components/overlay/FilterPopoverPanel.jsx",
  "web/src/common/components/overlay/useAnchoredPopupSpace.js",
  "web/src/common/components/overlay/filterPopoverPanel.css",
  "web/src/common/components/navigation/Directory.jsx",
  "web/src/common/components/navigation/directory.css",
  "web/src/common/components/navigation/FilterChip.jsx",
  "web/src/common/components/navigation/FilterChipGroup.jsx",
  "web/src/common/components/navigation/FilterField.jsx",
  "web/src/common/components/navigation/filterField.css",
  "web/src/common/components/select/filterSelectOptions.mjs",
  "web/src/common/components/navigation/SlidingSegmented.jsx",
  "web/src/common/components/navigation/SlidingTabList.jsx",
  "web/src/common/components/navigation/useSlidingIndicator.js",
  "web/src/common/components/scroll/useHorizontalScrollInput.js",
  "web/src/common/components/scroll/horizontalScroll.css",
  "web/src/common/components/select/AppSelect.jsx",
  "web/src/common/components/select/app-select.css",
  "web/src/common/components/empty/AppEmpty.jsx",
  "web/src/common/components/empty/empty-state.css",
  "web/src/common/components/table/TableStickyHeader.jsx",
  "web/src/common/components/table/TableScrollRegion.jsx",
  "web/src/common/components/table/TableScrollControls.jsx",
  "web/src/common/components/table/tableScrollToolbar.mjs",
  "web/src/common/components/table/table-scroll-controls.css",
  "web/src/common/components/select/SelectPresentationContext.jsx",
  "web/src/common/components/select/useSelectPopupWidth.mjs",
  "web/src/common/theme/erpThemeContext.jsx",
  "web/src/common/theme/erpAppearance.mjs",
  "web/src/common/theme/erpThemeMode.mjs",
  "web/src/common/consts/numeric.generated.mjs",
  "web/src/common/utils/numeric20Scale6.mjs",
  "web/src/common/consts/statuses.generated.mjs",
  "web/src/common/consts/policies.generated.mjs",
  "server/internal/biz/admin_erp_appearance.json",
  "server/internal/unitpolicy/units.json",
];
const allowedERPImportsByFile = new Map([
  ...["ProductionMaterialReadback.jsx", "productionMaterialReadback.mjs"].map((file) => [
    "web/src/dev-workbench/components/flow-state/" + file,
    new Set(["utils/productionReadback.mjs"]),
  ]),
  ["web/src/dev-workbench/config/devERPDesignPreview.mjs", new Set(["config/appRegistry.mjs"])],
  ["web/src/dev-workbench/erp-preview/entry.jsx", new Set(["styles/app.css", "components/WorkCenterSecondaryTabs.jsx"])],
  ["web/src/dev-workbench/config/devERPDesignPreview.test.mjs", new Set(["components/WorkCenterSecondaryTabs.jsx"])],
  ["web/src/dev-workbench/components/DevChainAuditEvidence.jsx", new Set(["utils/roleKeys.mjs"])],
  ["web/src/dev-workbench/config/devChainReadback.mjs", new Set(["utils/roleKeys.mjs"])],
  ["web/src/dev-workbench/pages/DevBusinessChainAuditPage.jsx", new Set(["config/businessModules.mjs"])],
  ["web/src/dev-workbench/erp-preview/previewAccounts.mjs", new Set(["config/appRegistry.mjs", "config/seedData.mjs"])],
  ["web/src/dev-workbench/pages/DevFlowExplorerPage.test.mjs", new Set(["utils/productionRecordViews.mjs"])],
  ["web/src/dev-workbench/erp-preview/previewBusinessFixtures.mjs", new Set([
    "utils/businessDate.mjs",
    "utils/masterDataOrderView.mjs",
    "utils/lifecycleScope.mjs",
    "utils/numeric20Scale6.mjs",
  ])],
  ["web/src/dev-workbench/erp-preview/previewUnits.mjs", new Set([
    "utils/masterDataOrderView.mjs",
    "utils/lifecycleScope.mjs",
    "utils/referencePagination.mjs",
    "utils/unitQuantity.mjs",
  ])],
  ["web/src/dev-workbench/pages/DevIntegrationPage.jsx", new Set([
    "utils/csvExport.mjs",
    "components/business-list/BusinessListLayout.jsx",
    "components/business-list/RecordDetailLayout.jsx",
  ])],
  ["web/src/dev-workbench/pages/DevPermissionRelationshipsPage.jsx", new Set(["utils/roleKeys.mjs"])],
  ["web/src/dev-workbench/components/DevUIDesignTaskFilterDemo.jsx", new Set([
    "utils/workflowTaskCalendar.mjs",
  ])],
  ["web/src/dev-workbench/components/DevSupplementalHelpExample.jsx", new Set([
    "components/help/BusinessContextHelp",
    "components/production-orders/ProductionRouteHelp.jsx",
    "components/business-list/BusinessTextArea.jsx",
  ])],
  ["web/src/dev-workbench/components/DevAttachmentUploadExample.jsx", new Set([
    "components/business-list/BusinessAttachmentPanelView.jsx",
    "data/bom-example-images/materials.jpg?inline",
  ])],
  ["web/src/dev-workbench/components/DevProductImagePreviewExample.jsx", new Set([
    "components/media/BusinessImagePlaceholder.jsx",
    "components/media/BusinessImagePreview.jsx",
    "components/media/ProductAttachmentThumbnail.jsx",
    "hooks/useBusinessPageContext.js",
  ])],
  ["web/src/dev-workbench/components/DevUIBusinessTabComparison.jsx", new Set([
    "components/business-list/BusinessListLayout.jsx",
    "components/business-list/BusinessDetailsModal.jsx",
    "components/business-visualizations/BusinessVisualizationFrame.jsx",
    "components/ERPPageActions.jsx", "hooks/useBusinessPageContext.js",
  ])],
  ["web/src/dev-workbench/components/DevUIBusinessToolbarExample.jsx", toolbarSamplePresentationImports],
  ["web/src/dev-workbench/components/DevUIStateExamples.jsx", new Set([
    "components/business-list/BusinessDateInputs.jsx",
    "components/business-list/BusinessTextArea.jsx",
    "components/workflow/WorkflowTaskStepNavigation.jsx",
  ])],
  ["web/src/dev-workbench/components/DevUISingleControlExamples.jsx", new Set([
    "components/business-list/BusinessCopyButton.jsx",
    "components/business-list/BusinessRowItemCards.jsx",
    "utils/sourcePartySnapshots.mjs",
  ])],
  ["web/src/dev-workbench/components/DevUISourceExamples.jsx", new Set([
    "components/RemoteReferenceSelectControl.jsx",
    "components/RemoteReferencePickerControl.jsx",
  ])],
  ["web/src/dev-workbench/components/DevUIBusinessToolbarExample.test.mjs", new Set([
    "components/ERPPageActions.jsx", "hooks/useBusinessPageContext.js",
  ])],
  ["web/src/dev-workbench/components/DevUIEmptyExamples.jsx", new Set([
    "components/business-list/BusinessFormSection.jsx",
    "components/business-list/BusinessCompactFieldTable.jsx",
    "components/business-list/BusinessLineItemsFooter.jsx",
    "components/business-list/BusinessTextArea.jsx",
  ])],
  ["web/src/dev-workbench/components/flow-state/FinanceRelationshipsView.jsx", new Set(["utils/roleKeys.mjs"])],
  ["web/src/dev-workbench/components/DevTaskResponsibilityMatrix.jsx", new Set(["utils/roleKeys.mjs", "utils/csvExport.mjs"])],
  ["web/src/dev-workbench/components/flow-state/FinanceTraceView.jsx", new Set(["components/finance/financePaymentPresentation.jsx"])],
  ["web/src/dev-workbench/config/devFulfillmentRelations.mjs", new Set(["utils/roleKeys.mjs"])],
  ["web/src/dev-workbench/config/devCustomerConfig.mjs", new Set([
    "config/customerMenuConfig.mjs",
    "config/seedData.mjs",
  ])],
  ["web/src/dev-workbench/config/devFlowStateCatalog.mjs", new Set([
    "components/finance/financePaymentStatus.mjs",
    "utils/warehouseProductionWork.mjs",
  ])],
  ["web/src/dev-workbench/pages/DevDocsPage.jsx", new Set([
    "components/business-list/BusinessFilterPopover.jsx",
  ])],
  ["web/src/dev-workbench/config/devTaskHandling.mjs", new Set(["utils/taskHandlingPolicy.mjs", "utils/roleKeys.mjs", "utils/workflowTaskActionPresentation.mjs"])],
  ["web/src/dev-workbench/config/devTaskHandlingResponsibilities.test.mjs", new Set(["utils/roleKeys.mjs"])],
  ["web/src/dev-workbench/components/flow-state/TaskHandlingExample.jsx", new Set(["components/business-list/BusinessTextArea.jsx", "utils/workflowTaskActionContract.mjs"])],
  ["web/src/dev-workbench/components/flow-state/TaskHandlingMatrix.jsx", new Set(["utils/roleKeys.mjs", "utils/workflowTaskActionFlow.mjs", "utils/workflowTaskActionContract.mjs"])],
  ["web/src/dev-workbench/components/flow-state/TaskHandlingFilters.jsx", new Set(["components/business-list/BusinessFilterPopoverContent.jsx"])],
  ["web/src/dev-workbench/components/flow-state/BusinessRelationFilters.jsx", new Set([
    "utils/workflowFulfillment.mjs",
  ])],
  ["web/src/dev-workbench/config/devFlowActionRules.mjs", new Set(["utils/workflowTaskActionFlow.mjs"])],
  ["web/src/dev-workbench/config/devPermissionRelationshipGraph.mjs", new Set(["utils/rolePermissionPolicy.mjs"])],
  ["web/src/dev-workbench/config/devRoleResponsibilities.mjs", new Set(["utils/rolePermissionPolicy.mjs", "utils/roleKeys.mjs"])],
  [
    "web/src/dev-workbench/components/DevUIBusinessExamples.jsx",
    businessSamplePresentationImports,
  ],
  [
    "web/src/dev-workbench/components/DevSelectValueExample.jsx",
    selectValueSamplePresentationImports,
  ],
  [
    "web/src/dev-workbench/components/DevUIPageStateExamples.jsx",
    new Set([
      "mobile/components/MobileTaskListContent.jsx",
      "components/workflow/WorkflowTaskIdentity.jsx",
      "mobile/mobileRoleTasks.css",
    ]),
  ],
  [
    "web/src/dev-workbench/components/DevUIPaginationExample.jsx",
    new Set(["mobile/components/MobileTaskListContent.jsx"]),
  ],
  [
    "web/src/dev-workbench/components/DevUIDesignIllustrations.jsx",
    new Set(["components/business-list/BusinessCellStack.jsx"]),
  ],
  [
    "web/src/dev-workbench/standalone.jsx",
    new Set(["styles/app.css"]),
  ],
  [
    "web/src/dev-workbench/components/DevWorkCenterDesign.jsx",
    new Set([
      "components/business-visualizations/ProgressCompactContent.jsx",
      "components/WorkSectionHeading.jsx",
      "components/workflow/WorkflowTaskIdentity.jsx",
      "components/workflow/WorkflowTaskTiming.jsx",
      "utils/workflowTaskStatusTags.mjs",
      "utils/workflowTaskEventPresentation.mjs",
      "styles/app/progress-board.css",
      "mobile/mobileProgress.css",
    ]),
  ],
  [
    "web/src/dev-workbench/config/devWorkCenterDesign.test.mjs",
    new Set(["utils/workflowTaskTiming.mjs", "utils/workflowTaskIdentity.mjs"]),
  ],
  [
    "web/src/dev-workbench/config/devWorkCenterDesign.mjs",
    new Set([
      "utils/workflowTaskIdentity.mjs",
      "utils/dashboardTaskDisplay.mjs",
      "utils/businessProgress.mjs",
      "utils/workflowTaskEventPresentation.mjs",
      "utils/roleKeys.mjs",
    ]),
  ],
  [
    "web/src/dev-workbench/components/DevControlStandards.jsx",
    new Set([
      "components/PageTabHierarchy.jsx",
      "components/business-list/BusinessListLayout.jsx",
      "components/workflow/WorkflowTaskStepNavigation.jsx",
      "utils/workflowTaskActionFlow.mjs",
      "utils/workflowTaskReceipt.mjs",
      "utils/businessProgress.mjs",
      "mobile/components/MobileFilterPopover.jsx",
      "mobile/components/MobileFilterChoices.jsx",
      "mobile/components/MobileSubPage.jsx",
    ]),
  ],
  [
    "web/src/dev-workbench/components/flow-state/TaskFulfillmentGuide.jsx",
    new Set(["utils/workflowFulfillment.mjs"]),
  ],
  [
    "web/src/dev-workbench/components/flow-state/FulfillmentExceptionDetails.jsx",
    new Set(["utils/workflowFulfillment.mjs"]),
  ],
  [
    "web/src/dev-workbench/components/flow-state/FulfillmentSubflow.jsx",
    new Set(["utils/workflowFulfillment.mjs"]),
  ],
  [
    "web/src/dev-workbench/components/flow-state/FulfillmentChainCanvas.jsx",
    new Set(["utils/workflowFulfillment.mjs"]),
  ],
  [
    "web/src/dev-workbench/config/devFulfillmentSubflow.mjs",
    new Set(["utils/roleKeys.mjs", "utils/workflowFulfillment.mjs"]),
  ],
  [
    "web/src/dev-workbench/config/devFulfillmentPresentation.mjs",
    new Set(["utils/workflowFulfillment.mjs"]),
  ],
  [
    "web/src/dev-workbench/config/devFulfillmentExceptionGraph.mjs",
    new Set(["utils/workflowFulfillment.mjs"]),
  ],
  [
    "web/src/dev-workbench/config/devFulfillmentSubflow.test.mjs",
    new Set(["utils/roleKeys.mjs", "utils/workflowFulfillment.mjs"]),
  ],
  [
    "web/src/dev-workbench/components/DevUIFeedbackExamples.jsx",
    new Set([
      "components/business-list/BusinessTextArea.jsx",
      "components/business-list/BusinessFormModal",
      "components/business-list/BusinessModal",
    ]),
  ],
  [
    "web/src/dev-workbench/components/DevUIFeedbackGuide.jsx",
    new Set(["utils/modalSizes.mjs", "components/business-list/RecordDetailLayout.jsx"]),
  ],
  [
    "web/src/dev-workbench/components/DevUIInputExamples.jsx",
    new Set([
      "components/business-list/BusinessDateInputs.jsx",
      "components/business-list/BusinessTextArea.jsx",
      "components/help/BusinessContextHelp",
      "utils/dateRange.mjs",
      "utils/workflowTaskTiming.mjs",
      "utils/historySourceSelectOptions.mjs",
    ]),
  ],
  ["web/src/dev-workbench/components/WorkbenchRecordList.jsx", new Set([
    "components/business-list/BusinessListLayout.jsx",
  ])],
  ["web/src/dev-workbench/components/WorkbenchObject.jsx", new Set(["components/business-list/BusinessDetailsModal.jsx"])],
  ["web/src/dev-workbench/components/DevChangeFiles.jsx", new Set(["components/business-list/BusinessDetailsModal.jsx"])],
  ["web/src/dev-workbench/components/DevIntegrationDomainFilter.jsx", new Set(["components/business-list/BusinessFilterPopoverContent.jsx"])],
  ["web/src/dev-workbench/components/flow-state/TaskFlowView.jsx", new Set(["utils/roleKeys.mjs"])],
  ["web/src/dev-workbench/components/flow-state/TaskHandlingMatrix.test.mjs", new Set(["utils/roleKeys.mjs"])],
  ["web/src/dev-workbench/config/devBpmn.mjs", new Set(["utils/roleKeys.mjs"])],
  ["web/src/dev-workbench/config/devModelErpBindings.mjs", new Set(["config/businessPageLineage.mjs"])],
  ["web/src/dev-workbench/pages/model-review/Verification.jsx", new Set(["utils/workCenterPagination.mjs"])],
  ["web/src/dev-workbench/config/devIntegrationOperations.mjs", new Set(["config/businessPageLineage.mjs", "config/businessModules.mjs"])],
  ["web/src/dev-workbench/config/devTaskSwimlanes.mjs", new Set(["utils/roleKeys.mjs"])],
  ["web/src/dev-workbench/pages/DevTaskHandlingPage.test.mjs", new Set(["utils/roleKeys.mjs"])],
  ["web/src/dev-workbench/pages/customer-config/CustomerConfigRecord.jsx", new Set(["components/business-list/RecordDetailLayout.jsx"])],
  [
    "web/src/dev-workbench/pages/DevProductCoreChanges.jsx",
    new Set([
      "components/business-list/BusinessDateInputs.jsx",
      "components/business-list/BusinessListLayout.jsx",
      "components/business-list/BusinessListToolbarActions.jsx",
      "components/business-list/BusinessTextArea.jsx",
      "components/business-list/ColumnOrderModal.jsx",
      "components/business-list/BusinessFormPage.jsx",
      "components/business-list/BusinessFormSection.jsx",
      "components/business-list/BusinessDetailsModal.jsx",
      "components/business-list/RecordDetailLayout.jsx",
      "utils/moduleTableColumns.mjs",
    ]),
  ],
  [
    "web/src/dev-workbench/components/flow-state/FinanceRulesView.jsx",
    new Set(["components/business-list/BusinessDateInputs.jsx", "utils/numeric20Scale6.mjs"]),
  ],
  [
    "web/src/dev-workbench/config/devUIDesign.test.mjs",
    new Set([
      "config/helpScenarios.mjs",
      "config/helpManualCatalog.mjs",
      "config/businessHandbook.mjs",
      "data/bomImportFormat.mjs",
    ]),
  ],
  [
    "web/src/dev-workbench/pages/customer-config/AssetsPanel.jsx",
    new Set(["config/businessModules.mjs", "config/seedData.mjs"]),
  ],
  ["web/src/dev-workbench/config/devPermissionReview.mjs", new Set(["utils/permissionMatrix.mjs"])],
  [
    "web/src/dev-workbench/config/devPermissionNavigation.test.mjs",
    new Set(["config/seedData.mjs", "utils/mobileRolePermissions.mjs"]),
  ],
  [
    "web/src/dev-workbench/config/devPermissionNavigation.mjs",
    new Set([
      "config/seedData.mjs",
      "config/roleGuidedNavigation.mjs",
      "config/customerMenuConfig.mjs",
      "utils/businessModuleGroups.mjs",
      "utils/mobileRolePermissions.mjs",
    ]),
  ],
]);

function isAllowedERPImport(file, specifier) {
  const resolved = specifier.startsWith("@/")
    ? path.posix.join("web/src", specifier.slice(2))
    : path.posix.join(path.posix.dirname(file), specifier);
  const module = path.posix.relative("web/src/erp", resolved);
  return (
    allowedERPImports.has(module) ||
    allowedERPImportsByFile.get(file)?.has(module) === true
  );
}

test("supplemental help and input examples reuse the registered help presentation", () => {
  const specifier = "@/erp/components/help/BusinessContextHelp";
  for (const consumer of ["DevSupplementalHelpExample", "DevUIInputExamples"]) {
    assert.equal(isAllowedERPImport(`web/src/dev-workbench/components/${consumer}.jsx`, specifier), true);
  }
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", specifier), false);
  assert.doesNotMatch(read("web/src/erp/components/help/BusinessContextHelp.jsx"), /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
});

test("role responsibilities reuse the pure policy adapter only in relationship models", () => {
  const adapter = "../../erp/utils/rolePermissionPolicy.mjs";
  for (const file of [
    "web/src/dev-workbench/config/devPermissionRelationshipGraph.mjs",
  ]) {
    assert.equal(isAllowedERPImport(file, adapter), true);
  }
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/utils/rolePermissionPolicy.mjs"), false);
  assert.doesNotMatch(read("web/src/erp/utils/rolePermissionPolicy.mjs"), /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b/u);
});

test("chain readback and embedded previews use only their own display adapters", () => {
  const tabs = "components/WorkCenterSecondaryTabs.jsx";
  const hierarchy = "components/PageTabHierarchy.jsx";
  const titles = "config/businessModules.mjs";
  const roles = "utils/roleKeys.mjs";
  for (const [file, adapter] of [
    ["components/DevControlStandards.jsx", hierarchy],
    ["components/DevChainAuditEvidence.jsx", roles],
    ["config/devChainReadback.mjs", roles],
    ["pages/DevBusinessChainAuditPage.jsx", titles],
    ["erp-preview/entry.jsx", tabs],
    ["config/devERPDesignPreview.test.mjs", tabs],
  ]) {
    const consumer = "web/src/dev-workbench/" + file;
    for (const target of [tabs, hierarchy, titles, roles, "api/masterDataOrderApi.mjs"]) {
      assert.equal(isAllowedERPImport(consumer, "@/erp/" + target), target === adapter);
    }
  }
  for (const [adapter, dependencies] of [
    [titles, ["../../common/consts/workflowTaskDiscovery.generated.mjs"]],
    [tabs, ["react", "@/common/components/navigation/SlidingTabList.jsx"]],
    [hierarchy, ["react", "@/common/components/navigation/PageTabHierarchyContext.mjs", "@/common/components/navigation/SlidingTabList.jsx", "./WorkCenterSecondaryTabs.jsx"]],
  ]) {
    const source = read("web/src/erp/" + adapter);
    assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
    assert.deepEqual([...source.matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu)].map((match) => match[1]), dependencies);
  }
});

test("finance role labels reuse a pure display helper with an explicit consumer boundary", () => {
  const file = "web/src/dev-workbench/components/flow-state/FinanceRelationshipsView.jsx";
  for (const prefix of ["@/erp/", "../../../erp/"]) {
    assert.equal(isAllowedERPImport(file, `${prefix}utils/roleKeys.mjs`), true);
  }
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/utils/roleKeys.mjs"), false);
  assert.equal(isAllowedERPImport(file, "@/erp/api/masterDataOrderApi.mjs"), false);
  const source = read("web/src/erp/utils/roleKeys.mjs");
  assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
  assert.equal([...source.matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu)].length, 0);
});

test("permission review shares the formal sensitivity classifier without ERP operations", () => {
  const adapter = "../../erp/utils/permissionMatrix.mjs";
  assert.equal(isAllowedERPImport("web/src/dev-workbench/config/devPermissionReview.mjs", adapter), true);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", adapter), false);
  assert.doesNotMatch(read("web/src/erp/utils/permissionMatrix.mjs"), /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
});

test("permission navigation uses menu metadata without business APIs", () => {
  const file = "web/src/dev-workbench/config/devPermissionNavigation.mjs";
  assert.equal(isAllowedERPImport("web/src/dev-workbench/config/devPermissionNavigation.test.mjs", "../../erp/config/seedData.mjs"), true);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/config/seedData.mjs"), false);
  assert.equal(isAllowedERPImport(file, "@/erp/api/masterDataOrderApi.mjs"), false);
});

test("finance trace imports only registered reads and presentation metadata", () => {
  const file = "web/src/dev-workbench/components/flow-state/FinanceTraceView.jsx";
  const source = read(file);
  const imports = [...source.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]@\/common\/api\/financeReadApi\.mjs['"]/gu)];
  assert.equal(imports.length, 1);
  assert.deepEqual(imports[0][1].split(',').map((name) => name.trim()).filter(Boolean).sort(), [
    "getFinanceFact", "listFinanceCreditNotes", "listFinanceFacts", "listFinancePayments", "listFinanceSourceAdjustments",
  ]);
  const apiImports = [...source.matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu)]
    .map((match) => match[1])
    .map((specifier) => specifier.startsWith("@/") ? path.posix.join("web/src", specifier.slice(2)) : path.posix.join(path.posix.dirname(file), specifier))
    .filter((specifier) => /^(?:web\/src\/(?:common|erp)\/api\/)/u.test(specifier));
  assert.deepEqual(apiImports, ["web/src/common/api/financeReadApi.mjs"]);
  assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b/u);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/api/operationalFactApi.mjs"), false);
  const presentation = read("web/src/erp/components/finance/financePaymentPresentation.jsx");
  assert.doesNotMatch(presentation, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
  assert.deepEqual([...presentation.matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu)].map((match) => match[1]), [
    "react", "../business-list/BusinessEventMark.jsx", "../../../common/consts/statuses.generated.mjs", "./financePaymentStatus.mjs",
  ]);
  for (const [file, imports] of [
    ["components/business-list/BusinessEventMark.jsx", ["react", "@ant-design/icons", "antd", "../../utils/businessStatusTone.mjs", "./businessEventMark.css"]],
    ["utils/businessStatusTone.mjs", ["../../common/consts/statuses.generated.mjs"]],
  ]) {
    const source = read(`web/src/erp/${file}`);
    assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
    assert.deepEqual([...source.matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu)].map((match) => match[1]), imports);
  }
  const status = read("web/src/erp/components/finance/financePaymentStatus.mjs");
  assert.doesNotMatch(status, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
  assert.deepEqual([...status.matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu)].map((match) => match[1]), [
    "../../utils/businessStatusTone.mjs", "../../../common/consts/statuses.generated.mjs",
  ]);
});

test("task handling projections keep pure classification helpers consumer scoped", () => {
  for (const file of ["web/src/dev-workbench/config/devTaskHandling.mjs", "web/src/dev-workbench/components/flow-state/TaskHandlingMatrix.jsx"]) {
    assert.equal(isAllowedERPImport(file, "@/erp/api/masterDataOrderApi.mjs"), false);
  }
  assert.equal(isAllowedERPImport("web/src/dev-workbench/config/devTaskHandling.mjs", "@/erp/utils/taskHandlingPolicy.mjs"), true);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/components/flow-state/TaskHandlingMatrix.jsx", "@/erp/utils/taskHandlingPolicy.mjs"), false);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/utils/taskHandlingPolicy.mjs"), false);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/components/flow-state/TaskHandlingMatrix.jsx", "@/erp/utils/workflowTaskActionFlow.mjs"), true);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/utils/workflowTaskActionFlow.mjs"), false);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/config/devTaskHandling.mjs", "@/erp/utils/workflowTaskActionPresentation.mjs"), true);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/utils/workflowTaskActionPresentation.mjs"), false);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/components/flow-state/TaskHandlingMatrix.jsx", "@/erp/utils/workflowTaskActionContract.mjs"), true);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/utils/workflowTaskActionContract.mjs"), false);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/config/devFlowActionRules.mjs", "@/erp/utils/workflowTaskActionFlow.mjs"), true);
  const pending = ["web/src/erp/utils/taskHandlingPolicy.mjs", "web/src/erp/utils/workflowTaskActionFlow.mjs", "web/src/erp/utils/workflowTaskActionPresentation.mjs"];
  const visited = new Set();
  while (pending.length) {
    const file = pending.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    assert(file.startsWith("web/src/erp/utils/") || file.startsWith("web/src/common/consts/") || file === "web/src/common/utils/numeric20Scale6.mjs" || file === "server/internal/unitpolicy/units.json", `${file} is outside the presentation dependency graph`);
    const source = read(file);
    assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
    for (const match of source.matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu)) {
      const specifier = match[1];
      assert(specifier.startsWith("."), `${file} imports a non-local dependency: ${specifier}`);
      pending.push(path.posix.join(path.posix.dirname(file), specifier));
    }
  }
});

test("四类业务状态模拟只复用展示控件，场景数据不出当前样例", () => {
  const file = "web/src/dev-workbench/components/DevUIStateExamples.jsx";
  const source = read(file);
  assert.deepEqual(listERPImports(source).sort(), [
    "@/erp/components/business-list/BusinessDateInputs.jsx",
    "@/erp/components/business-list/BusinessTextArea.jsx",
    "@/erp/components/workflow/WorkflowTaskStepNavigation.jsx",
  ]);
  assert.equal(isAllowedERPImport(file, "@/erp/utils/workflowTaskActionFlow.mjs"), false);
  assert.match(read("web/src/erp/components/workflow/WorkflowTaskStepNavigation.jsx"), /WORKFLOW_TASK_ACTION_STEPS/u);
  const model = read("web/src/dev-workbench/config/devControlSimulation.mjs");
  assert.doesNotMatch(model, /^import\s/mu);
  assert.doesNotMatch(source + model, /fetch\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB|\/api\//u);
  assert.equal(isAllowedERPImport(file, "@/erp/api/attachmentApi.mjs"), false);
});

test("附件演示只绑定本地数据源，不能调用正式附件接口", () => {
  const file = "web/src/dev-workbench/components/DevAttachmentUploadExample.jsx";
  const source = read(file);
  assert.deepEqual(listERPImports(source), [
    "@/erp/components/business-list/BusinessAttachmentPanelView.jsx",
    "@/erp/data/bom-example-images/materials.jpg?inline",
  ]);
  assert.equal(isAllowedERPImport(file, "@/erp/data/bom-example-images/product.jpg"), false);
  assert.doesNotMatch(source, /manual-acceptance-image|toDataURL|fillText/u);
  assert.match(source, /import \{\s*BusinessAttachmentPanelView,\s*createUploadIssueItems,\s*UploadCancelledBeforeSend,?\s*\} from/u);
  assert.match(source, /transport=\{transport\}/u);
  assert.doesNotMatch(source, /fetch\(|XMLHttpRequest|localStorage|sessionStorage|\/api\//u);
  assert.equal(isAllowedERPImport(file, "@/erp/api/attachmentApi.mjs"), false);
  const panel = read("web/src/erp/components/business-list/BusinessAttachmentPanel.jsx");
  assert.match(panel, /<BusinessAttachmentPanelView .*transport=\{attachmentApi\}/u);
  const view = read("web/src/erp/components/business-list/BusinessAttachmentPanelView.jsx");
  assert.doesNotMatch(view, /attachmentApi|\/api\//u);
  assert.match(view, /<BusinessAttachmentThumbnail .*download=\{downloadBusinessAttachment\}/u);
  assert.doesNotMatch(read("web/src/erp/components/business-list/BusinessAttachmentThumbnail.jsx"), /attachmentApi/u);
});

test("select value samples use only pure option builders, line renderers and image placeholders", () => {
  const sample = "web/src/dev-workbench/components/DevSelectValueExample.jsx";
  for (const module of selectValueSamplePresentationImports) {
    assert.equal(isAllowedERPImport(sample, `@/erp/${module}`), true);
    assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", `@/erp/${module}`), false);
  }
  for (const module of [
    "components/master-data/ProductIdentity.jsx",
    "components/media/ProductAttachmentThumbnail.jsx",
    "api/attachmentApi.mjs",
    "api/masterDataOrderApi.mjs",
    "pages/PurchaseOrdersPage.jsx",
  ]) assert.equal(isAllowedERPImport(sample, `@/erp/${module}`), false);
});

function listERPImports(source) {
  return [...source.matchAll(
    /(?:from\s+|import\s*(?:\(\s*)?)['"]([^'"]*erp\/[^'"]+)['"]/gu,
  )].map((match) => match[1]);
}

test("flow explorer canvas stays independent of ERP internals", () => {
  const canvas = "web/src/dev-workbench/components/flow-state/BusinessChainDesignCanvas.jsx";
  assert.deepEqual(listERPImports(read(canvas)), []);
  assert.equal(isAllowedERPImport(canvas, "@/erp/components/business-list/BusinessTextArea.jsx"), false);
});

test("需求变更复用展示组件，列偏好和写入仍归控制台", () => {
  const file = "web/src/dev-workbench/pages/DevProductCoreChanges.jsx";
  const source = read(file);
  for (const specifier of listERPImports(source)) {
    assert.ok(isAllowedERPImport(file, specifier), specifier);
    assert.match(specifier, /^@\/erp\/(?:components\/business-list\/|utils\/moduleTableColumns\.mjs$)/u);
  }
  assert.doesNotMatch(source, /erpPreferenceApi|setERPColumnOrder|useBusinessListToolbar/u);
  assert.match(source, /saveProductChangeRecord\(command\)/u);
  assert.match(source, /<BusinessOperationPanel\b/u);
  assert.doesNotMatch(source, /title: ['"]操作['"]/u);
});

test("dev workbench boundary: ERP imports stay on explicit adapters and presentation samples", () => {
  const workbenchSources = listFiles("web/src/dev-workbench")
    .filter((file) => /\.(?:js|jsx|mjs)$/u.test(file))
    .map((file) => ({ file, source: read(file) }));

  const unapproved = [];
  for (const { file, source } of workbenchSources) {
    for (const specifier of listERPImports(source)) {
      assert.doesNotMatch(specifier, /(?:^|\/)erp\/api\//u, `${file} must use shared API clients`);
      if (!isAllowedERPImport(file, specifier)) unapproved.push(`${file}: ${specifier}`);
    }
  }
  assert.deepEqual(unapproved, [], "Workbench imports must use approved ERP adapters and presentation samples");
});

test("model review reads only page lineage, presentation metadata and the shared work center pagination policy", () => {
  const bindings = "web/src/dev-workbench/config/devModelErpBindings.mjs";
  const verification = "web/src/dev-workbench/pages/model-review/Verification.jsx";
  for (const [consumer, adapter, names, dependency] of [
    [bindings, "config/businessPageLineage.mjs", ["BUSINESS_PAGE_AVAILABILITY", "businessPageFlowDefinitions"], "./businessModules.mjs"],
    [verification, "utils/workCenterPagination.mjs", ["createWorkCenterTablePagination", "WORK_CENTER_DEFAULT_PAGE_SIZE"], "../../common/consts/policies.generated.mjs"],
  ]) {
    const source = read(consumer);
    const imported = [...source.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/gu)]
      .filter(([, , specifier]) => specifier.endsWith("/erp/" + adapter))
      .flatMap(([, members]) => members.split(",").map((name) => name.trim()).filter(Boolean));
    assert.deepEqual(imported, names);
    assert.equal(isAllowedERPImport(consumer, "@/erp/" + adapter), true);
    for (const other of [consumer === bindings ? verification : bindings, "web/src/dev-workbench/pages/DevTestingPage.jsx"]) {
      assert.equal(isAllowedERPImport(other, "@/erp/" + adapter), false);
    }
    const helper = read("web/src/erp/" + adapter);
    assert.deepEqual([...helper.matchAll(/from ['"]([^'"]+)['"]/gu)].map((match) => match[1]), [dependency]);
    assert.doesNotMatch(helper, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
  }
  assert.match(read(bindings), /getBusinessPagePresentation\(key\)/u);
  for (const adapter of ["config/businessModules.mjs", "config/seedData.mjs"]) {
    assert.equal(isAllowedERPImport(bindings, "@/erp/" + adapter), false);
  }
});

test("sample layout, date and process access helpers stay scoped to their specific consumers", () => {
  for (const [consumer, helper] of [
    ["components/DevUIFeedbackGuide.jsx", "components/business-list/RecordDetailLayout.jsx"],
    ["erp-preview/previewBusinessFixtures.mjs", "utils/businessDate.mjs"],
    ["pages/DevFlowExplorerPage.test.mjs", "utils/productionRecordViews.mjs"],
  ]) {
    assert.equal(isAllowedERPImport("web/src/dev-workbench/" + consumer, "@/erp/" + helper), true);
    assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevFlowExplorerPage.jsx", "@/erp/" + helper), false);
    assert.doesNotMatch(read("web/src/erp/" + helper), /\b(?:fetch|XMLHttpRequest|WebSocket)\b|\/api\//u);
  }
});

test("production readback is limited to the shared query and validated display model", () => {
  const adapter = read("web/src/erp/utils/productionReadback.mjs");
  assert.deepEqual([...adapter.matchAll(/from ['"]([^'"]+)['"]/gu)].map((entry) => entry[1]), [
    "../../common/api/productionWipReadApi.mjs", "./productionWipModel.mjs",
    "./productionOrderModel.mjs", "./productionWipModel.mjs",
  ]);
  const client = read("web/src/common/api/productionWipReadApi.mjs");
  assert.deepEqual([...client.matchAll(/RpcMethod[.]production_wip[.](\w+)/gu)].map((entry) => entry[1]), ["GET_PRODUCTION_WIP"]);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/utils/productionReadback.mjs"), false);
});

test("shared API clients are independent of both application directories", () => {
  for (const file of listFiles("web/src/common/api")) {
    const source = read(file);
    assert.deepEqual(listERPImports(source), [], file);
    assert.doesNotMatch(source, /(?:from\s+|import\s*\()['"][^'"]*dev-workbench\//u, file);
  }
});

test("workbench entry does not pull in ERP business pages or API modules through samples", () => {
  const modules = new Set(listFiles("web/src").filter((file) => /\.(?:js|jsx|mjs|ts|tsx)$/u.test(file)));
  const extensions = [".js", ".jsx", ".mjs", ".ts", ".tsx"];
  const pending = ["web/src/dev-workbench/standalone.jsx"];
  const seen = new Set();
  for (const file of pending) {
    if (seen.has(file)) continue;
    seen.add(file);
    assert.doesNotMatch(file, /^web\/src\/erp\/(?:api|pages)\//u);
    const imports = read(file).matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu);
    for (const [, specifier] of imports) {
      const spec = specifier.split("?", 1)[0];
      let base;
      if (spec.startsWith("@/")) base = path.posix.join("web/src", spec.slice(2));
      else if (spec.startsWith(".")) base = path.posix.join(path.posix.dirname(file), spec);
      else continue;
      const imported = [
        base,
        ...extensions.map((extension) => base + extension),
        ...extensions.map((extension) => path.posix.join(base, "index" + extension)),
      ].find((candidate) => modules.has(candidate));
      if (imported) pending.push(imported);
    }
  }
});

test("the workbench figure directory reads the specification without accessing business endpoints", () => {
  for (const file of [
    "web/src/dev-workbench/pages/DevVisualizationPage.jsx",
    "web/src/dev-workbench/components/DevVisualizationDirectory.jsx",
    "web/src/dev-workbench/components/DevDocumentFigure.jsx",
  ]) {
    assert.doesNotMatch(read(file), /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
  }
});

test("shared component consumers read only page presentation metadata", () => {
  for (const file of [
    "web/src/dev-workbench/components/DevControlStandards.jsx",
    "web/src/dev-workbench/components/DevSharedComponentGuide.jsx",
  ]) {
    assert.match(read(file), /\bgetBusinessPagePresentation\b/u);
    for (const prefix of ["@/erp/", "../../erp/"]) {
      assert.equal(isAllowedERPImport(file, `${prefix}config/businessModules.mjs`), false);
      assert.equal(isAllowedERPImport(file, `${prefix}config/commandCenter.mjs`), false);
      assert.equal(isAllowedERPImport(file, `${prefix}config/seedData.mjs`), false);
      assert.equal(isAllowedERPImport(file, `${prefix}config/businessUsabilityCatalog.mjs`), true);
    }
  }
  const guide = read("web/src/dev-workbench/components/DevSharedComponentGuide.jsx");
  assert.doesNotMatch(guide, /target="_blank"|PLUSH_WORKBENCH_BUSINESS_ORIGIN|DevUIConsumerLink/u);
  assert.doesNotMatch(read("web/vite.workbench.config.mjs"), /PLUSH_WORKBENCH_BUSINESS_ORIGIN/u);
});

function assertBusinessSamplePresentationGraph(readSource = read) {
  const erpDependencies = [
    ...businessSamplePresentationImports,
    ...selectValueSamplePresentationImports,
    ...businessSampleFormStateDependencies,
    "components/business-list/BusinessFormBody.jsx",
    "components/business-list/BusinessFormSectionContext.js",
    "components/business-list/BusinessFormSectionScope.jsx",
    "components/business-list/BusinessFormSectionTitle.jsx",
    "components/business-list/BusinessCompactFieldTable.jsx",
    "components/business-list/BusinessLineItemsFooter.jsx",
    "components/business-list/BusinessModal.jsx",
    "components/business-list/businessCompactFieldTable.css",
    "components/ERPPageActions.jsx",
    "utils/businessFormSnapshot.mjs",
    "utils/businessFormSections.mjs",
    "utils/dateRange.mjs",
    "utils/filterDateRange.mjs",
    "utils/businessDate.mjs",
    "utils/modalSizes.mjs",
    "utils/referenceSelectOptions.mjs",
    "utils/historySourceSelectOptions.mjs",
    "utils/unitQuantity.mjs",
    "utils/numeric20Scale6.mjs",
    "styles/app/business-form-page.css",
    "hooks/useBusinessPageContext.js",
    "components/business-list/businessLineItemCards.css",
    "components/business-list/businessLineItemGroups.css",
    "components/business-list/businessFormSections.css",
    "components/master-data/productIdentity.css",
    "components/media/imageThumbnail.css",
  ].map((file) => `web/src/erp/${file}`);
  const dependencies = [...new Set([
    ...erpDependencies,
    ...commonSamplePresentationDependencies,
  ])];
  const allowed = new Set([
    ...dependencies,
    "react", "react-dom", "react-router-dom", "antd", "@ant-design/icons",
    "dayjs", "dayjs/plugin/customParseFormat.js",
    "web/src/common/utils/antdApp",
    "web/src/common/utils/feedbackConfig.mjs",
    "web/src/common/components/select/AppSelect",
    "web/src/common/components/modal/AppModal",
    "web/src/common/components/table/AppTable",
    "web/src/common/components/table/TableScrollRegion.jsx",
    "web/src/common/components/pagination/AppPagination",
    "web/src/common/components/SearchInput",
    "web/src/common/components/scroll/MobileBackToTop",
    "web/src/common/components/navigation/SlidingSegmented",
    "web/src/common/components/navigation/SlidingTabList",
    "web/src/common/components/navigation/useSlidingIndicator",
  ]);
  const samples = [
    "web/src/dev-workbench/components/DevLineEntryPressure.jsx",
    "web/src/dev-workbench/components/DevUIBusinessExamples.jsx",
    "web/src/dev-workbench/components/DevUIEmptyExamples.jsx",
    "web/src/dev-workbench/components/DevUIInputExamples.jsx",
    "web/src/dev-workbench/components/DevSelectValueExample.jsx",
  ];
  for (const file of [...samples, ...dependencies]) {
    const source = readSource(file);
    assert.doesNotMatch(
      source,
      /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u,
      `${file} must not perform business I/O or browser persistence`,
    );
    if (samples.includes(file)) continue;
    for (const match of source.matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu)) {
      const specifier = match[1];
      const resolved = specifier.startsWith("@/")
        ? path.posix.join("web/src", specifier.slice(2))
        : specifier.startsWith(".")
          ? path.posix.join(path.posix.dirname(file), specifier)
          : specifier;
      assert(allowed.has(resolved), `${file} imports a non-presentation dependency: ${specifier}`);
    }
  }
}

test("business component samples retain a closed presentation dependency graph", () => {
  assertBusinessSamplePresentationGraph();
  const sample = "web/src/dev-workbench/components/DevUIBusinessExamples.jsx";
  for (const module of businessSamplePresentationImports) {
    assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", `@/erp/${module}`), false);
  }
  for (const module of businessSampleFormStateDependencies) {
    for (const consumer of [sample, "web/src/dev-workbench/pages/DevTestingPage.jsx"]) {
      for (const specifier of [
        `@/erp/${module}`,
        path.posix.relative(path.posix.dirname(consumer), `web/src/erp/${module}`),
      ]) {
        assert.equal(isAllowedERPImport(consumer, specifier), false);
      }
    }
  }
  for (const module of ["pages/PurchaseOrdersPage.jsx", "api/masterDataOrderApi.mjs", "config/businessModules.mjs", "config/commandCenter.mjs"]) {
    assert.equal(isAllowedERPImport(sample, `@/erp/${module}`), false);
  }
});

test("source samples use reference controls with local reads and no business adapter", () => {
  const file = "web/src/dev-workbench/components/DevUISourceExamples.jsx";
  const source = read(file);
  assert.match(source, /descriptor=\{supplierDescriptor\}.*readByIDs=\{readSupplierIDs\}/su);
  for (const name of ["RemoteReferenceSelect", "RemoteReferencePicker"]) {
    assert.match(source, new RegExp(String.raw`\b${name}Control\b`, "u"));
    assert.equal(isAllowedERPImport(file, `@/erp/components/${name}.jsx`), false);
    assert.doesNotMatch(read(`web/src/erp/components/${name}Control.jsx`), /\/api\/|remoteReferences\.mjs|\bfetch\(/u);
  }
});

test("toolbar sample reuses callback-driven exports within an isolated local context", () => {
  const file = "web/src/dev-workbench/components/DevUIBusinessToolbarExample.jsx";
  const source = read(file);
  const icons = read("web/src/erp/components/business-list/recordActionIcons.jsx");
  assert.deepEqual(listERPImports(icons), []);
  assert.doesNotMatch(icons, /\b(?:fetch|XMLHttpRequest|WebSocket)\b|\/api\//u);
  for (const module of toolbarSamplePresentationImports) {
    assert.equal(isAllowedERPImport(file, `@/erp/${module}`), true);
    assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", `@/erp/${module}`), false);
  }
  assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|useBusinessColumnOrder)\b|\/api\//u);
  const tools = source.match(/import\s*\{([^}]+)\}\s*from\s*['"]@\/erp\/components\/business-list\/BusinessListToolbarActions\.jsx['"]/u);
  assert.deepEqual(tools[1].split(',').map((value) => value.trim()).filter(Boolean).sort(), ['BusinessListToolbarActions', 'downloadBusinessList']);
  assert.match(source, /downloadBusinessList\(\{\s*filename: `演示-[^,]+,\s*columns,\s*rows: filtered,/u);
  assert.doesNotMatch(source, /onExportExcel|\.csv/iu);
  assert.match(source, /adminProfile: null,\s*moduleWorkspace: null/u);
  assert.match(source, /ERPPageActionsContext\.Provider value=\{null\}/u);
  for (const specifier of ['api/masterDataOrderApi.mjs', 'api/erpPreferenceApi.mjs', 'pages/InventoryLedgerPage.jsx', 'components/workflow/WorkflowTaskCalendar.jsx']) {
    assert.equal(isAllowedERPImport(file, `@/erp/${specifier}`), false);
  }
});

test("purchase and production tab comparison only consumes isolated presentation components", () => {
  const file = "web/src/dev-workbench/components/DevUIBusinessTabComparison.jsx";
  const source = read(file);
  assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
  assert.match(source, /adminProfile: null,\s*moduleWorkspace: null/u);
  assert.match(source, /ERPPageActionsContext\.Provider value=\{null\}/u);
  for (const specifier of ["api/masterDataOrderApi.mjs", "pages/PurchaseOrdersPage.jsx", "components/production-records/ProductionRecordsLayout.jsx", "utils/businessModuleGroups.mjs"]) {
    assert.equal(isAllowedERPImport(file, `@/erp/${specifier}`), false);
  }
});

test("business form presentation dependencies reject unregistered imports", () => {
  for (const file of [
    ...[...businessSamplePresentationImports].map((module) => `web/src/erp/${module}`),
    ...businessSampleFormStateDependencies.map((module) => `web/src/erp/${module}`),
    ...commonSamplePresentationDependencies.filter((module) => /\.[cm]?[jt]sx?$/u.test(module)),
    "web/src/erp/components/master-data/ProductFieldControl.jsx",
    "web/src/erp/components/media/BusinessImagePlaceholder.jsx",
    "web/src/erp/utils/referenceSelectOptions.mjs",
  ]) {
    const specifier = "./UnregisteredPresentation.jsx";
    for (const injection of [
      `import UnregisteredPresentation from '${specifier}';`,
      `import('${specifier}');`,
    ]) {
      assert.throws(
        () => assertBusinessSamplePresentationGraph((candidate) => (
          candidate === file ? `${read(candidate)}\n${injection}` : read(candidate)
        )),
        { code: "ERR_ASSERTION", message: `${file} imports a non-presentation dependency: ${specifier}` },
      );
    }
  }
});

test("business form presentation dependencies reject business I/O and persistence", () => {
  for (const file of [
    ...[...businessSamplePresentationImports].map((module) => `web/src/erp/${module}`),
    ...businessSampleFormStateDependencies.map((module) => `web/src/erp/${module}`),
    ...commonSamplePresentationDependencies.filter((module) => /\.[cm]?[jt]sx?$/u.test(module)),
    "web/src/erp/components/master-data/ProductFieldControl.jsx",
    "web/src/erp/components/media/BusinessImagePlaceholder.jsx",
    "web/src/erp/utils/referenceSelectOptions.mjs",
    "web/src/dev-workbench/components/DevSelectValueExample.jsx",
    "web/src/dev-workbench/components/DevUIInputExamples.jsx",
    "web/src/dev-workbench/components/DevUIEmptyExamples.jsx",
  ]) {
    for (const injection of [
      "import { listOrders } from '@/erp/api/masterDataOrderApi.mjs';",
      "fetch('/business-records');",
      "window.localStorage.setItem('draft', 'value');",
      "window.sessionStorage.setItem('draft', 'value');",
    ]) {
      assert.throws(
        () => assertBusinessSamplePresentationGraph((candidate) => (
          candidate === file ? `${read(candidate)}\n${injection}` : read(candidate)
        )),
        { code: "ERR_ASSERTION", message: `${file} must not perform business I/O or browser persistence` },
      );
    }
  }
});

test("feedback sample modal dependencies remain presentation-only", () => {
  const allowed = new Set([
    "react",
    "react-dom",
    "react-router-dom",
    "antd",
    "../../utils/modalSizes.mjs",
    "../../utils/businessFormSections.mjs",
    "./BusinessFormBody.jsx",
    "./BusinessModal.jsx",
    "./BusinessFormPage.jsx",
    "./BusinessFormSectionScope.jsx",
    "./BusinessFormSectionContext.js",
    "../../hooks/useBusinessPageContext.js",
    "../../common/utils/feedbackConfig.mjs",
    "@/common/components/modal/AppModal",
    "@/common/components/layout/SurfacePanel",
    "../overlay/ScopedOverlayDialog.jsx",
    "../overlay/OverlayScopeContext.mjs",
    "./OverlayScopeContext.mjs",
    "@/common/utils/antdApp",
    "@/common/components/overlay/OverlayScopeContext.mjs",
    "../../utils/antdApp.js",
  ]);
  for (const file of [
    "web/src/erp/components/business-list/BusinessFormModal.jsx",
    "web/src/erp/components/business-list/BusinessModal.jsx",
    "web/src/erp/utils/modalSizes.mjs",
    "web/src/erp/utils/businessFormSections.mjs",
    "web/src/common/utils/feedbackConfig.mjs",
    "web/src/common/components/modal/AppModal.jsx",
    "web/src/common/components/layout/SurfacePanel.jsx",
    "web/src/common/components/overlay/ScopedOverlayDialog.jsx",
    "web/src/common/components/overlay/OverlayScopeContext.mjs",
    "web/src/erp/hooks/useBusinessPageContext.js",
    "web/src/erp/components/business-list/BusinessFormSectionScope.jsx",
    "web/src/erp/components/business-list/BusinessFormSectionContext.js",
  ]) {
    const source = read(file);
    for (const match of source.matchAll(
      /(?:from\s+|import\()['"]([^'"]+)['"]/gu,
    )) {
      assert(allowed.has(match[1]), `${file} imports a non-presentation dependency`);
    }
    assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b/u);
  }
  assert(businessSamplePresentationImports.has("components/business-list/BusinessFormPage.jsx"));
  assert.equal(
    isAllowedERPImport(
      "web/src/dev-workbench/pages/DevTestingPage.jsx",
      "@/erp/components/business-list/BusinessModal",
    ),
    false,
  );
  assert.equal(
    isAllowedERPImport(
      "web/src/dev-workbench/components/DevUIFeedbackExamples.jsx",
      "@/erp/pages/PurchaseOrdersPage.jsx",
    ),
    false,
  );
});

test("page state and pagination samples reuse the presentation task list without business I/O", () => {
  const allowed = new Set([
    "react", "antd", "@ant-design/icons", "./MobileTaskListSkeleton.jsx",
    "./businessCard.css", "@/common/components/layout/BusinessCard.jsx",
    "../../components/workflow/workflowTaskIdentity.css",
  ]);
  for (const file of [
    "web/src/erp/mobile/components/MobileTaskListContent.jsx",
    "web/src/erp/mobile/components/MobileTaskListSkeleton.jsx",
    "web/src/common/components/layout/BusinessCard.jsx",
  ]) {
    const source = read(file);
    for (const match of source.matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu)) {
      assert(allowed.has(match[1]), `${file} imports a non-presentation dependency`);
    }
    assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b/u);
  }
  for (const consumer of ["DevUIPageStateExamples", "DevUIPaginationExample"]) {
    const sample = `web/src/dev-workbench/components/${consumer}.jsx`;
    assert.equal(isAllowedERPImport(sample, "@/erp/mobile/components/MobileTaskListContent.jsx"), true);
    assert.equal(isAllowedERPImport(sample, "@/erp/mobile/pages/MobileRoleTasksPage.jsx"), false);
    assert.equal(isAllowedERPImport(sample, "@/erp/api/masterDataOrderApi.mjs"), false);
    assert.doesNotMatch(read(sample), /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
  }
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/mobile/components/MobileTaskListContent.jsx"), false);
});

test("typography samples only reuse the presentation-only cell stack", () => {
  const component = "web/src/erp/components/business-list/BusinessCellStack.jsx";
  const allowed = new Set(["react", "./businessCellStack.css"]);
  const source = read(component);
  for (const match of source.matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu)) {
    assert(allowed.has(match[1]), `${component} imports a non-presentation dependency`);
  }
  assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b/u);
  const sample = "web/src/dev-workbench/components/DevUIDesignIllustrations.jsx";
  assert.equal(isAllowedERPImport(sample, "@/erp/components/business-list/BusinessCellStack.jsx"), true);
  assert.equal(isAllowedERPImport(sample, "@/erp/pages/SalesOrdersPage.jsx"), false);
  assert.equal(isAllowedERPImport(sample, "@/erp/api/salesOrderApi.mjs"), false);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/components/business-list/BusinessCellStack.jsx"), false);
});

test("date and mobile filters keep shared controls free of business I/O", () => {
  const docs = "web/src/dev-workbench/pages/DevDocsPage.jsx";
  assert.equal(isAllowedERPImport(docs, "@/erp/components/business-list/BusinessFilterPopover.jsx"), true);
  assert.equal(isAllowedERPImport(docs, "@/erp/components/business-list/BusinessListLayout.jsx"), false);
  const mobileSample = "web/src/dev-workbench/components/DevControlStandards.jsx";
  for (const component of ["MobileFilterPopover", "MobileFilterChoices", "MobileSubPage"]) {
    const specifier = `@/erp/mobile/components/${component}.jsx`;
    assert.equal(isAllowedERPImport(mobileSample, specifier), true);
    assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", specifier), false);
  }
  const dates = "@/erp/components/business-list/BusinessDateInputs.jsx";
  for (const file of [
    "web/src/dev-workbench/pages/DevProductCoreChanges.jsx",
    "web/src/dev-workbench/components/flow-state/FinanceRulesView.jsx",
  ]) assert.equal(isAllowedERPImport(file, dates), true);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", dates), false);
  const dependencies = new Map([
    ["web/src/erp/components/business-list/BusinessFilterPopover.jsx", new Set([
      "react", "antd", "@ant-design/icons", "@/common/components/overlay/AnchoredControlPopover.jsx",
      "./BusinessFilterPopoverContent.jsx",
    ])],
    ["web/src/erp/components/business-list/BusinessDateInputs.jsx", new Set([
      "react", "antd", "@ant-design/icons", "../../utils/dateRange.mjs", "./DateRangeFilter.jsx",
      "./useDatePopup.js", "@/common/components/overlay/useAnchoredPopupSpace.js",
    ])],
    ...businessDateRangeDependencies.map(([file, imports]) => [`web/src/erp/${file}`, imports]),
    ["web/src/erp/utils/filterDateRange.mjs", new Set(["./businessDate.mjs", "./dateRange.mjs"])],
    ["web/src/erp/utils/businessDate.mjs", new Set()],
    ["web/src/erp/mobile/components/MobileSubPage.jsx", new Set([
      "react", "./MobileDetailHeader.jsx",
    ])],
    ["web/src/erp/mobile/components/MobileDetailHeader.jsx", new Set([
      "react", "@ant-design/icons",
    ])],
    ["web/src/erp/mobile/components/MobileFilterPopover.jsx", new Set([
      "react", "react-dom", "antd", "@ant-design/icons",
      "@/common/components/overlay/AnchoredControlPopover.jsx", "./mobileFilterPopover.css",
    ])],
    ["web/src/erp/mobile/components/MobileFilterChoices.jsx", new Set([
      "react", "@/common/components/navigation/FilterChipGroup.jsx", "@/common/components/navigation/FilterField.jsx", "./mobileFilterPopover.css",
    ])],
    ["web/src/common/components/navigation/FilterChipGroup.jsx", new Set([
      "react", "./FilterChip.jsx", "./FilterField.jsx", "../select/filterSelectOptions.mjs",
    ])],
    ["web/src/common/components/navigation/FilterField.jsx", new Set(["react", "./filterField.css"])],
    ["web/src/common/components/select/filterSelectOptions.mjs", new Set()],
    ["web/src/common/components/navigation/FilterChip.jsx", new Set([
      "react", "@ant-design/icons",
    ])],
    ["web/src/erp/utils/dateRange.mjs", new Set([
      "dayjs", "dayjs/plugin/customParseFormat.js",
    ])],
    ["web/src/common/components/select/AppSelect.jsx", new Set([
      "react", "antd", "@ant-design/icons", "../empty/AppEmpty.jsx", "./app-select.css", "./useSelectPopupWidth.mjs", "./SelectPresentationContext.jsx",
      "../overlay/OverlayScopeContext.mjs",
    ])],
    ["web/src/common/components/overlay/OverlayScopeContext.mjs", new Set(["react"])],
    ["web/src/common/components/overlay/useAnchoredPopupSpace.js", new Set(["react", "./OverlayScopeContext.mjs"])],
    ["web/src/common/components/overlay/AnchoredControlPopover.jsx", new Set([
      "react", "antd", "@ant-design/icons", "./anchoredControlPopover.css",
    ])],
    ["web/src/common/components/overlay/FilterPopoverPanel.jsx", new Set([
      "react", "antd", "@ant-design/icons", "./filterPopoverPanel.css",
    ])],
    ["web/src/common/components/empty/AppEmpty.jsx", new Set([
      "react", "antd", "@ant-design/icons", "./empty-state.css",
    ])],
    ["web/src/common/components/select/useSelectPopupWidth.mjs", new Set([
      "react",
    ])],
    ["web/src/common/components/select/SelectPresentationContext.jsx", new Set([
      "react",
    ])],
  ]);
  for (const [file, allowed] of dependencies) {
    const source = read(file);
    for (const match of source.matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu)) {
      assert(allowed.has(match[1]), `${file} imports a non-presentation dependency: ${match[1]}`);
    }
    assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b/u);
  }
  const sample = read("web/src/dev-workbench/components/DevUIInputExamples.jsx");
  assert.doesNotMatch(sample, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
});

test("work-center samples keep direct business actions outside the presentation adapter", () => {
  const heading = "components/WorkSectionHeading.jsx";
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/" + heading), false);
  assert.deepEqual([...read("web/src/erp/" + heading).matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu)].map((match) => match[1]), ["react", "./workSectionHeading.css"]);
  const tags = "utils/workflowTaskStatusTags.mjs";
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/" + tags), false);
  for (const file of [tags, "components/business-list/BusinessRowItemCards.jsx"]) {
    assert.doesNotMatch(read("web/src/erp/" + file), /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
  }
  for (const file of [
    "web/src/dev-workbench/components/DevWorkCenterDesign.jsx",
    "web/src/dev-workbench/config/devWorkCenterDesign.mjs",
  ]) {
    assert.equal(isAllowedERPImport(file, "@/erp/components/workflow/WorkflowDashboardViews.jsx"), false);
    assert.equal(isAllowedERPImport(file, "@/erp/components/workflow/WorkflowTaskCopy.jsx"), false);
    assert.equal(isAllowedERPImport(file, "@/erp/api/attachmentApi.mjs"), false);
    assert.equal(isAllowedERPImport(file, "@/erp/pages/WorkflowTasksPage.jsx"), false);
    assert.doesNotMatch(read(file), /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|useOutletContext)\b/u);
  }
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/components/workflow/WorkflowTaskIdentity.jsx"), false);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", "@/erp/mobile/mobileProgress.css"), false);
});

test("business chain reading context retains a closed presentation adapter", () => {
  const file = "web/src/dev-workbench/pages/devFlowViewContext.mjs";
  for (const projection of ["web/src/dev-workbench/config/devFulfillmentPresentation.mjs", "web/src/erp/utils/workflowFulfillment.mjs"]) {
    assert.doesNotMatch(read(projection), /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
  }
  for (const prefix of ["@/erp/", "../../erp/"]) {
    for (const module of ["utils/workflowBusinessChain.mjs", "utils/workflowFulfillment.mjs"]) {
      assert.equal(isAllowedERPImport(file, `${prefix}${module}`), false);
      assert.equal(isAllowedERPImport("web/src/dev-workbench/pages/DevTestingPage.jsx", `${prefix}${module}`), false);
    }
    for (const module of ["pages/PurchaseOrdersPage.jsx", "api/masterDataOrderApi.mjs", "config/businessModules.mjs", "config/commandCenter.mjs"]) {
      assert.equal(isAllowedERPImport(file, `${prefix}${module}`), false);
    }
  }
  const source = read(file);
  assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\/api\//u);
  const imports = [...source.matchAll(/(?:from\s+|import\s*(?:\(\s*)?)["']([^"']+)["']/gu)].map((match) => match[1]);
  assert.deepEqual(new Set(imports), new Set([
    "../../common/consts/workflowTaskDiscovery.generated.mjs",
    "./devFlowStateQuery.mjs",
  ]));
});

test("dev workbench boundary: resolved imports preserve module and file scope", () => {
  const imageSample = "web/src/dev-workbench/components/DevProductImagePreviewExample.jsx";
  for (const mediaComponent of ["BusinessImagePlaceholder", "BusinessImagePreview", "ProductAttachmentThumbnail"]) {
    const component = `@/erp/components/media/${mediaComponent}.jsx`;
    assert.equal(isAllowedERPImport(imageSample, component), true);
    assert.equal(isAllowedERPImport("web/src/dev-workbench/components/DevControlStandards.jsx", component), false);
  }
  assert.equal(isAllowedERPImport(imageSample, "@/erp/api/attachmentApi.mjs"), false);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/components/DevUIInputExamples.jsx", "@/erp/components/business-list/BusinessDateInputs.jsx"), true);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/components/DevControlStandards.jsx", "@/erp/components/business-list/BusinessDateInputs.jsx"), false);
  assert.equal(isAllowedERPImport("web/src/dev-workbench/components/DevUIInputExamples.jsx", "@/erp/pages/PurchaseOrdersPage.jsx"), false);
  assert.equal(
    isAllowedERPImport("web/src/dev-workbench/config/devUIDesign.test.mjs", "../../erp/config/businessHandbook.mjs"),
    true,
  );
  assert.equal(
    isAllowedERPImport("web/src/dev-workbench/components/DevUIDesignDocument.jsx", "../../erp/config/businessHandbook.mjs"),
    false,
  );
  assert.equal(
    isAllowedERPImport(
      "web/src/dev-workbench/config/devUIDesign.test.mjs",
      "../../erp/config/helpScenarios.mjs",
    ),
    true,
  );
  assert.equal(
    isAllowedERPImport(
      "web/src/dev-workbench/pages/UIDesignPage.jsx",
      "../../erp/config/helpScenarios.mjs",
    ),
    false,
  );
  const definitionFile =
    "web/src/dev-workbench/components/flow-state/RuntimeView.jsx";
  const entries = "components/workflow/WorkflowTaskEventEntries.jsx";
  assert.equal(isAllowedERPImport(definitionFile, `@/erp/${entries}`), false);
  assert.equal(isAllowedERPImport(definitionFile, "@/erp/components/workflow/WorkflowTaskEventTrail.jsx"), false);
  for (const prefix of ["@/erp/", "../../../erp/"]) {
    assert.equal(
      isAllowedERPImport(
        definitionFile,
        `${prefix}utils/permissionCenterAccess.mjs`,
      ),
      true,
    );
    assert.equal(
      isAllowedERPImport(definitionFile, `${prefix}utils/workflowTaskBoard.mjs`),
      false,
    );
    assert.equal(
      isAllowedERPImport(
        definitionFile,
        `${prefix}utils/workflowTaskMutation.mjs`,
      ),
      false,
    );
    assert.equal(
      isAllowedERPImport(
        definitionFile,
        `${prefix}pages/PermissionCenterPage.jsx`,
      ),
      false,
    );
  }
  assert.equal(
    isAllowedERPImport(
      "web/src/dev-workbench/components/flow-state/TaskFulfillmentGuide.jsx",
      "@/erp/utils/workflowTaskBoard.mjs",
    ),
    false,
  );
  assert.equal(
    isAllowedERPImport(definitionFile, "@/erp/config/seedData.mjs"),
    false,
  );
  assert.equal(
    isAllowedERPImport(
      definitionFile,
      "@/erp/../dev-workbench/utils/workflowTaskBoard.mjs",
    ),
    false,
  );
});

test("dev workbench boundary: production sources do not embed forbidden DEV or private markers", () => {
  const productFiles = [
    ...listFiles("web/src/erp"),
    ...listFiles("web/src/common"),
    "web/src/App.jsx",
  ].filter(
    (file) =>
      /\.(?:css|js|jsx|mjs)$/u.test(file) &&
      !/\.test\./u.test(file) &&
      !/\/__tests__\//u.test(file),
  );

  // 仅允许 App.jsx 与 router.jsx 中已由 import.meta.env.DEV 守卫的极窄入口标记。
  const appStripped = stripCommentsPreservingStrings(read("web/src/App.jsx"), {
    filename: "web/src/App.jsx",
  });
  const guardedAppDevMatches =
    appStripped.match(
      /import\.meta\.env\.DEV\s*&&\s*\/\^\\\/__dev\(\?:\\\/\|\$\)\/u\.test\((?:location\.)?pathname\)/gu,
    ) || [];
  const allAppDevMatches = appStripped.match(/\/__dev/gu) || [];
  assert(guardedAppDevMatches.length > 0, "App.jsx 应保留 DEV 路由守卫");
  assert.equal(
    allAppDevMatches.length,
    guardedAppDevMatches.length,
    "App.jsx 中所有 /__dev 引用必须由 import.meta.env.DEV 守卫",
  );

  const routerStripped = stripCommentsPreservingStrings(read("web/src/erp/router.jsx"), {
    filename: "web/src/erp/router.jsx",
  });
  assert.match(
    routerStripped,
    /const DevWorkbenchBridge\s*=\s*import\.meta\.env\.DEV[\s\S]{0,120}?import\(['"]@\/dev-workbench\/DevWorkbenchBridge\.jsx['"]\)/u,
  );
  assert.match(
    routerStripped,
    /\{DevWorkbenchBridge\s*\?\s*\(\s*<Route path="\/__dev\/\*" element=\{<DevWorkbenchBridge \/>\} \/>\s*\)\s*:\s*null\}/u,
  );
  assert.equal(
    (routerStripped.match(/dev-workbench/gu) || []).length,
    1,
    "router.jsx 只能在单一 DEV 动态桥接处出现 dev-workbench",
  );
  assert.equal(
    (routerStripped.match(/\/__dev/gu) || []).length,
    1,
    "router.jsx 只能在受 DevWorkbenchBridge 守卫的路由中出现 /__dev",
  );

  const allowedMarkersByFile = new Map([
    ["web/src/erp/router.jsx", new Set(["/__dev", "dev-workbench"])],
    ["web/src/App.jsx", new Set(["/__dev"])],
  ]);

  const result = scanProductionSourceMarkers(repoRoot, {
    files: productFiles,
    allowedMarkersByFile,
  });
  assert.deepEqual(
    result.violations,
    [],
    `生产源码包含 DEV/私密禁用标记（会导致 quality_web_build 失败）：${JSON.stringify(result.violations)}`,
  );

  // 覆盖语法级反例：正则、JSX URL、JSX 单引号、模板表达式注释与 CSS URL。
  assert.equal(
    stripCommentsPreservingStrings(
      "// 注释里的研发控制台不应误报\n/* 块注释 /__dev */\nexport const label = 'https://example.invalid/path';\n",
    ).includes("研发控制台"),
    false,
  );
  assert.equal(
    stripCommentsPreservingStrings(
      "export const re = /[//]/; export const leak = '研发控制台';\n",
    ).includes("研发控制台"),
    true,
  );
  assert.equal(
    stripCommentsPreservingStrings(
      "export const View = () => <p>https://example.org 研发控制台</p>;\n",
    ).includes("研发控制台"),
    true,
  );
  assert.equal(
    stripCommentsPreservingStrings(
      "export const View = () => <p>don't break {/* 研发控制台 */}</p>;\n",
    ).includes("研发控制台"),
    false,
  );
  assert.equal(
    stripCommentsPreservingStrings(
      "export const s = `ok ${/* 研发控制台 */ 1}`;\n",
    ).includes("研发控制台"),
    false,
  );
  assert.equal(
    stripCommentsPreservingStrings(
      ".a { background: url(https://example.org/*keep); content: '研发控制台'; /* 忽略 /__dev */ }\n",
      { isCss: true },
    ).includes("研发控制台"),
    true,
  );
  assert.equal(
    stripCommentsPreservingStrings(
      ".a { /* 研发控制台 */ color: red; }\n",
      { isCss: true },
    ).includes("研发控制台"),
    false,
  );
});
