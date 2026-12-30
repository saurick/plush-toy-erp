import assert from 'node:assert/strict'
import { globSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const currentDirectory = dirname(fileURLToPath(import.meta.url))
const pagesDirectory = resolve(currentDirectory, '../pages')
const purchasePanelPath = resolve(
  currentDirectory,
  '../components/purchase-orders/PurchaseOrderOperationPanel.jsx'
)
const productionExceptionPanelPath = resolve(
  currentDirectory,
  '../components/production-exceptions/ProductionExceptionDecisionPanel.jsx'
)

const FORMAL_SELECTION_PAGE_CONSUMERS = Object.freeze({
  'BusinessDashboardPage.jsx': 'BusinessDashboardPage.jsx',
  'ApprovalResponsibilityPanel.jsx': 'ApprovalResponsibilityPanel.jsx',
  'ProductionMonthlyCostPage.jsx': 'ProductionMonthlyCostPage.jsx',
  'BOMVersionsPage.jsx': 'BOMVersionsPage.jsx',
  'FinancePaymentsPage.jsx': 'FinancePaymentsPage.jsx',
  'OperationalFactsPage.jsx': 'OperationalFactsPage.jsx',
  'ShipmentsPage.jsx': 'ShipmentsPage.jsx',
  'InventoryLedgerPage.jsx': 'InventoryLedgerPage.jsx',
  'MasterDataPage.jsx': 'MasterDataPage.jsx',
  'OutsourcingOrdersPage.jsx': 'OutsourcingOrdersPage.jsx',
  'ProductionOrdersPage.jsx': 'ProductionOrdersPage.jsx',
  'PurchaseOrdersPage.jsx': purchasePanelPath,
  'PurchaseReceiptsPage.jsx': 'PurchaseReceiptsPage.jsx',
  'QualityInspectionsPage.jsx': 'QualityInspectionsPage.jsx',
  'SalesOrdersPage.jsx': 'SalesOrdersPage.jsx',
  'WarehouseProductionWorkPage.jsx': 'WarehouseProductionWorkPage.jsx',
})

const FORMAL_SELECTION_STABLE_ACTION_EVIDENCE = Object.freeze({
  'BusinessDashboardPage.jsx': /action\('progress-details'/u,
  'ApprovalResponsibilityPanel.jsx': /data-business-action-role="edit"[\s\S]*?调整审批责任/u,
  'ProductionMonthlyCostPage.jsx': /data-business-action-key="view-details"/u,
  'BOMVersionsPage.jsx': /data-business-action-key="activate"/u,
  'FinancePaymentsPage.jsx': /data-business-action-key="payment-allocation"/u,
  'OperationalFactsPage.jsx':
    /data-business-action-key="operational-fact-post"/u,
  'ShipmentsPage.jsx': /data-business-action-key="shipment-ship"/u,
  'InventoryLedgerPage.jsx': /data-business-action-key="inventory-details"/u,
  'MasterDataPage.jsx': /\{canUpdate \? \([\s\S]*?\{canDisable && \['启用', '停用'\]\.map/u,
  'OutsourcingOrdersPage.jsx':
    /disabled=\{lifecycleActionStates\[action.key\]\?\.disabled\}/u,
  'ProductionOrdersPage.jsx': /data-business-action-key="release"/u,
  'PurchaseOrdersPage.jsx': /data-business-action-key="generate-inbound"/u,
  'PurchaseReceiptsPage.jsx': /data-business-action-key="post"/u,
  'QualityInspectionsPage.jsx': /data-business-action-key="submit"/u,
  'SalesOrdersPage.jsx':
    /disabled=\{lifecycleActionStates\[action.key\]\?\.disabled\}/u,
  'WarehouseProductionWorkPage.jsx': /data-business-action-key=\{`warehouse-handle-\$\{stage\}`\}/u,
})

const CONTEXTUAL_ACTION_EVIDENCE = Object.freeze({
  'OperationalFactsPage.jsx': /relatedActionAvailability\.visible/u,
  'OutsourcingOrdersPage.jsx':
    /relatedOutsourcingFactsAvailability\.visible/u,
  'ProductionOrdersPage.jsx':
    /productionReworkProgressAvailability\.visible/u,
  'PurchaseOrdersPage.jsx': /relatedActionAvailability\.visible/u,
  'PurchaseReceiptsPage.jsx': /payableViewAvailability\.visible/u,
  'QualityInspectionsPage.jsx':
    /outsourcingDispositionViewAvailability\.visible/u,
  'SalesOrdersPage.jsx': /relatedActionAvailability\.visible/u,
})

function pageSource(fileName) {
  return readFileSync(resolve(pagesDirectory, fileName), 'utf8')
}

function consumerSource(consumerPath) {
  return readFileSync(
    consumerPath.startsWith('/')
      ? consumerPath
      : resolve(pagesDirectory, consumerPath),
    'utf8'
  )
}

test('正式业务选择页清单完整，新增消费者必须进入共享动作合同', () => {
  const discoveredPages = readdirSync(pagesDirectory)
    .filter((fileName) => fileName.endsWith('.jsx'))
    .filter((fileName) => pageSource(fileName).includes('rowSelection'))
    .filter(
      (fileName) => fileName !== 'ProcessingContractPrintWorkspacePage.jsx'
    )
    .sort()

  assert.deepEqual(
    discoveredPages,
    [...Object.keys(FORMAL_SELECTION_PAGE_CONSUMERS), 'AuditLogsPage.jsx'].sort(),
    '正式业务页新增或移除 rowSelection 后，必须同步评审共享当前操作合同'
  )
})

test('审计列表的选择只指示当前查阅对象，不提供重复详情入口和办理动作', () => {
  const source = pageSource('AuditLogsPage.jsx')
  assert.match(source, /rowSelection=\{\{\s*type: 'radio',\s*selectedRowKeys: detailOpen && selectedEvent \? \[selectedEventId\] : \[\]/u)
  assert.match(source, /<RecordDetailLayout[\s\S]*?onSelect=\{openDetail\}/u)
  assert.match(source, /onRow=\{openDetailFromRow\}/u)
  assert.doesNotMatch(source, /<SelectionActionBar|data-business-action-key=|detailColumn/u)
})

test('全部正式业务选择页复用稳定动作条、清空入口和禁用原因提示', () => {
  for (const [pageFile, consumerPath] of Object.entries(
    FORMAL_SELECTION_PAGE_CONSUMERS
  )) {
    const source = consumerSource(consumerPath)
    assert.match(
      source,
      /<SelectionActionBar/u,
      `${pageFile} 必须复用 SelectionActionBar`
    )
    assert.match(
      source,
      /<SelectionClearAction/u,
      `${pageFile} 必须保留稳定的清空选择入口`
    )
    assert.match(
      source,
      /<BusinessActionTooltip/u,
      `${pageFile} 必须为临时不可用动作提供统一原因`
    )
  }
})

test('全部正式业务选择页保留动作标识，按权限固定目录，生命周期只控制可用性', () => {
  assert.deepEqual(
    Object.keys(FORMAL_SELECTION_STABLE_ACTION_EVIDENCE).sort(),
    Object.keys(FORMAL_SELECTION_PAGE_CONSUMERS).sort(),
    '新增正式选择页时必须登记稳定动作键证据'
  )

  for (const [pageFile, consumerPath] of Object.entries(
    FORMAL_SELECTION_PAGE_CONSUMERS
  )) {
    const source = consumerSource(consumerPath)
    assert.match(
      source,
      FORMAL_SELECTION_STABLE_ACTION_EVIDENCE[pageFile],
      `${pageFile} 必须保留稳定动作目录证据`
    )
  }
})

test('上下文动作统一按权限展示、按来源与阶段禁用', () => {
  for (const [pageFile, evidence] of Object.entries(
    CONTEXTUAL_ACTION_EVIDENCE
  )) {
    assert.match(
      consumerSource(FORMAL_SELECTION_PAGE_CONSUMERS[pageFile]),
      evidence,
      `${pageFile} 必须显式消费上下文动作可见性`
    )
  }
})

test('生产异常子面板也纳入稳定动作合同', () => {
  const source = readFileSync(productionExceptionPanelPath, 'utf8')
  assert.doesNotMatch(source, /production-exception-decide|去任务中心审批/u)
  assert.match(source, /<SelectionActionBar/u)
  assert.match(source, /<SelectionClearAction/u)
  for (const actionKey of [
    'production-exception-approval',
    'production-exception-withdraw',
    'production-exception-execute',
    'production-exception-reverse',
    'production-exception-revoke-quota',
  ]) {
    assert.match(
      source,
      new RegExp(`data-business-action-key="${actionKey}"`, 'u')
    )
  }
})

test('采购订单页通过唯一操作面板消费共享动作合同', () => {
  const purchasePage = pageSource('PurchaseOrdersPage.jsx')
  const purchasePanel = readFileSync(purchasePanelPath, 'utf8')

  assert.match(purchasePage, /<PurchaseOrderOperationPanel/u)
  assert.equal(
    (purchasePage.match(/<PurchaseOrderOperationPanel/gu) || []).length,
    1,
    '采购订单页只应有一个当前操作面板真源'
  )
  assert.match(purchasePanel, /<BusinessLifecyclePrimaryAction/u)
  assert.match(purchasePanel, /secondaryLifecycleActions\.map/u)
  assert.match(purchasePanel, /<BusinessLifecycleSecondaryAction/u)
})

test('共享操作区保留岗位动作入口，桌面和窄屏均按实际空间收纳', () => {
  const layout = readFileSync(
    resolve(
      currentDirectory,
      '../components/business-list/BusinessListLayout.jsx'
    ),
    'utf8'
  )
  assert.match(layout, /selectStableBusinessActionIndexes/u)
  assert.match(layout, /ResizeObserver/u)
  assert.match(layout, /flattenSelectionActions\(children\)/u)
  const selectionActions = readFileSync(
    resolve(currentDirectory, '../components/business-list/businessSelectionActions.mjs'),
    'utf8'
  )
  assert.match(selectionActions, /child\.props\?\.visible !== false/u)
  assert.match(
    layout,
    /recordActions\.length > 0 \? \(\s*<div\s*className="erp-business-selection-action-bar__record-actions"/u
  )
  assert.match(layout, /aria-label="当前记录操作"/u)
  assert.match(layout, /if \(!action\) return null/u)
})

test('采购和加工合同补齐详情入口', () => {
  assert.match(
    readFileSync(purchasePanelPath, 'utf8'),
    /data-business-action-key="purchase-details"/u
  )
  assert.match(
    pageSource('OutsourcingOrdersPage.jsx'),
    /data-business-action-key="outsourcing-details"/u
  )
  for (const source of [
    pageSource('SalesOrdersPage.jsx'),
    pageSource('OutsourcingOrdersPage.jsx'),
    readFileSync(purchasePanelPath, 'utf8'),
  ]) {
    const toolbar = source.slice(
      source.indexOf('<BusinessOperationPanel'),
      source.indexOf('<SelectionActionBar')
    )
    assert.doesNotMatch(toolbar, /onClick=\{openLineOrder\}/u)
    assert.doesNotMatch(source, /data-business-action-key="line-order"/u)
  }
})

test('库存流水只从列打开来源，仓储生产作业分别使用订单与事实 ID', () => {
  assert.doesNotMatch(pageSource('InventoryLedgerPage.jsx'), /related-records|openRelatedTable/u)
  const work = pageSource('WarehouseProductionWorkPage.jsx')
  assert.match(work, /type="PRODUCTION_ORDER" id=\{row\.production_order_id\} number=\{row\.order_no\}/u)
  assert.match(work, /type="PRODUCTION_FACT" id=\{row\.fact_id\} number=\{row\.fact_no\}/u)
})

test('组件与页面的业务表选择动作统一归位，独立查阅和导入按专用合同处理', () => {
  const root = resolve(currentDirectory, '..')
  const files = globSync('{pages,components}/**/*.jsx', { cwd: root })
  const tables = files.filter((file) => /<(BusinessDataTable|TableComponent|InventoryTable|AppTable|Table|table)\b/u.test(consumerSource(resolve(root, file))))
  assert.ok(tables.includes('components/business-visualizations/PurchaseFollowupPanel.jsx'))
  for (const file of tables) {
    const source = consumerSource(resolve(root, file))
    if (file === 'pages/AuditLogsPage.jsx' || file === 'pages/PurchaseOrdersPage.jsx') continue
    if ((/<BusinessDataTable\b/u.test(source) && /rowSelection=/u.test(source)) ||
        /data-business-record-table=|<InventoryTable|<TableComponent/u.test(source)) {
      assert.match(source, /<SelectionActionBar/u, file)
    }
  }
})
