import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { businessModuleDefinitions } from './businessModules.mjs'
import { commandCenterViews } from './commandCenter.mjs'
import { navigationItemRegistry } from './seedData.mjs'
import { auditSources } from '../utils/auditActionFilters.mjs'
import {
  BUSINESS_HELP_TYPES,
  BUSINESS_USABILITY_CATALOG,
  getBusinessHelpItem,
  getBusinessPagePresentation,
  getBusinessUsabilityEntry,
  getBusinessUsabilityTargetPageKeys,
} from './businessUsabilityCatalog.mjs'

const repoRoot = path.resolve(import.meta.dirname, '../../../..')
const read = (relativePath) =>
  readFileSync(path.join(repoRoot, relativePath), 'utf8')

test('business page presentation projects only canonical titles and paths', () => {
  for (const entry of [...businessModuleDefinitions, ...commandCenterViews]) {
    const presentation = getBusinessPagePresentation(entry.key)
    assert.deepEqual(presentation, {
      title: entry.title || entry.label,
      path: entry.path,
    })
    assert(Object.isFrozen(presentation), `${entry.key} presentation is read-only`)
  }
  for (const key of ['', 'unregistered-page', 'help-center', '/erp/task-board', 'constructor', '__proto__', null]) {
    assert.equal(getBusinessPagePresentation(key), null)
  }
  for (const key of ['history-records', 'system-audit-logs']) {
    const entry = navigationItemRegistry[key]
    const presentation = getBusinessPagePresentation(key)
    assert.deepEqual(presentation, { title: entry.label, path: entry.path })
    assert(Object.isFrozen(presentation))
  }
})

const targetPageSources = Object.freeze({
  'sales-orders': 'web/src/erp/pages/SalesOrdersPage.jsx',
  'material-bom': 'web/src/erp/pages/BOMVersionsPage.jsx',
  'accessories-purchase': 'web/src/erp/pages/PurchaseOrdersPage.jsx',
  inbound: 'web/src/erp/pages/PurchaseReceiptsPage.jsx',
  'quality-inspections': 'web/src/erp/pages/QualityInspectionsPage.jsx',
  inventory: 'web/src/erp/pages/InventoryLedgerPage.jsx',
  'processing-contracts': 'web/src/erp/pages/OutsourcingOrdersPage.jsx',
  'production-orders': 'web/src/erp/pages/ProductionOrdersPage.jsx',
  shipments: 'web/src/erp/pages/ShipmentsPage.jsx',
})

test('操作审计日志说明与实际来源一致，查询示例不改变业务模块清单', () => {
  const help = getBusinessUsabilityEntry('system-audit-logs')
  assert.equal(help.hasPageHelp, true)
  assert.equal(help.title, navigationItemRegistry['system-audit-logs'].label)
  assert.deepEqual(help.lookup.sources.map(([label]) => label), [
    ...Object.values(auditSources).map(({ label }) => label), '业务单据',
  ])
  assert.match(help.flowSteps.join(''), /业务单据.*完整单号.*点选记录.*查看该单全部操作/u)
  assert.match(help.task, /权限/u)
  assert.match(help.boundary, /未记录/u)
  assert.deepEqual(help.lookup.changes, [
    ['手工取消销售订单', '已生效', '已取消'],
    ['停用员工账号', '正常使用', '已停用'],
  ])
  assert.equal(getBusinessUsabilityTargetPageKeys().includes(help.key), false)
})

test('businessUsabilityCatalog: 从正式页面目录派生并覆盖现有业务页面', () => {
  assert.deepEqual(
    BUSINESS_USABILITY_CATALOG.map((entry) => entry.key),
    businessModuleDefinitions.map((entry) => entry.key)
  )
  const targetKeys = getBusinessUsabilityTargetPageKeys()
  assert.equal(targetKeys.length, businessModuleDefinitions.length)
  assert.equal(new Set(targetKeys).size, targetKeys.length)
  assert.deepEqual(
    targetKeys.toSorted(),
    businessModuleDefinitions.map((entry) => entry.key).toSorted()
  )

  targetKeys.forEach((key) => {
    const entry = BUSINESS_USABILITY_CATALOG.find((item) => item.key === key)
    assert(entry, key)
    const moduleItem = businessModuleDefinitions.find((item) => item.key === key)
    assert(moduleItem.description || moduleItem.boundary, key)
    assert.equal(entry.hasPageHelp, true, key)
    assert(entry.completion, key)
    assert(entry.handoff, key)
    assert(entry.flowSteps.length >= 3, key)
    assert.equal(
      new Set(entry.items.map((item) => item.key)).size,
      entry.items.length,
      key
    )
    const coveredTypes = new Set(entry.items.map((item) => item.type))
    if (entry.flowSteps.length >= 2) coveredTypes.add(BUSINESS_HELP_TYPES.FLOW)
    for (const type of entry.requiredHelpTypes) {
      assert(coveredTypes.has(type), `${key} 缺少 ${type} 说明`)
    }
  })
})

test('businessUsabilityCatalog: 新页完成条件不把审批、预留或业务登记当成事实完成', () => {
  const entry = (key) =>
    BUSINESS_USABILITY_CATALOG.find((item) => item.key === key)
  assert.match(entry('production-progress').completion, /仓库确认入库/u)
  assert.match(
    entry('production-exceptions').flowSteps[2],
    /审批通过不等于已执行/u
  )
  assert.match(entry('shipments').flowSteps.join(' '), /任务管理的待我审批/u)
  const outbound = entry('outbound')
  for (const kind of ['销售出货', '生产领料', '委外发料', '库存预留']) {
    assert(outbound.task.includes(kind), `出库帮助应覆盖${kind}`)
  }
  assert.match(outbound.completion, /审批放行不代表已出库/u)
  assert.match(outbound.completion, /实际发货或发料过账后才减少账面库存/u)
  assert.match(outbound.boundary, /审批放行、库存预留和释放不增减账面库存/u)
  assert.match(outbound.flowSteps.join(' '), /释放预留不产生出库/u)
  assert.match(entry('reconciliation').completion, /不表示已收款或付款/u)
  assert.match(entry('invoices').completion, /实际开票结果另行核实/u)
  for (const key of ['receivables', 'payables']) {
    const item = getBusinessHelpItem(key, 'payment-term')
    assert.match(item.explanation, /发生月份月底再加 N 天/u)
    assert.match(item.explanation, /0 天为发生日到期/u)
    assert.match(item.updateRule, /不会改写/u)
    assert.match(entry(key).completion, /正式核销或红冲/u)
  }
})

test('应付帮助写清三类正式来源和工序委外的办理入口', () => {
  const module = businessModuleDefinitions.find(({ key }) => key === 'payables')
  const entry = BUSINESS_USABILITY_CATALOG.find(({ key }) => key === 'payables')
  const source = getBusinessHelpItem('payables', 'payable-source')
  assert(module.sourceRefs.includes('outsourcing_orders'))
  assert.match(source.explanation, /采购收货单须已过账.*完成拒收处置.*至少一行实际入库/u)
  assert.match(source.explanation, /普通委外回货须已过账.*唯一一张有效检验.*合格或让步接收/u)
  assert.match(source.explanation, /工序委外合同.*全部通过验收.*冻结合同行金额/u)
  assert.match(source.updateRule, /已有有效应付时查原记录.*互斥.*零金额合同不生成应付/u)
  assert.match(entry.flowSteps[0], /委外订单的“办理明细”选择“生成合同应付”/u)
})

test('businessUsabilityCatalog: 公式说明带来源和例子且金额统一使用当前币种口径', () => {
  BUSINESS_USABILITY_CATALOG.flatMap((entry) => entry.items)
    .filter((item) => item.type === BUSINESS_HELP_TYPES.FORMULA)
    .forEach((item) => {
      assert(item.source, item.key)
      assert(item.example, item.key)
    })

  const purchaseAmount = getBusinessHelpItem(
    'accessories-purchase',
    'purchase-line-amount'
  )
  assert.match(purchaseAmount.explanation, /采购数量 × 单价/u)
  assert.match(purchaseAmount.explanation, /金额只读/u)
  assert.doesNotMatch(purchaseAmount.explanation, /确认金额/u)
  ;[
    ['sales-orders', 'line-amount'],
    ['accessories-purchase', 'purchase-line-amount'],
    ['processing-contracts', 'outsourcing-line-amount'],
    ['finance-payments', 'allocation-amount'],
  ].forEach(([pageKey, itemKey]) => {
    const amountHelp = getBusinessHelpItem(pageKey, itemKey)
    assert.match(amountHelp.example, /当前币种/u, `${pageKey}:${itemKey}`)
    assert.doesNotMatch(amountHelp.example, /元/u, `${pageKey}:${itemKey}`)
  })
})

test('businessUsabilityCatalog: 专属与共享页面都接入同一页内帮助触发器', () => {
  Object.entries(targetPageSources).forEach(([key, sourcePath]) => {
    assert.match(read(sourcePath), new RegExp(`helpKey=["']${key}["']`, 'u'))
  })

  const layoutSource = read(
    'web/src/erp/components/business-list/BusinessListLayout.jsx'
  )
  assert.match(layoutSource, /BusinessPageHelpTrigger/u)
  assert.match(layoutSource, /helpKey = ''/u)
  assert.match(layoutSource, /pageKey=\{helpKey\}/u)
  assert.match(
    read('web/src/erp/pages/MasterDataPage.jsx'),
    /helpKey=\{isProductCatalogPage \? 'products' : moduleKey\}/u
  )
  assert.match(
    read('web/src/erp/pages/OperationalFactsPage.jsx'),
    /helpKey=\{toolbarModuleKey\}/u
  )
  assert.match(
    read('web/src/erp/pages/WorkflowBusinessModulePage.jsx'),
    /helpKey=\{moduleKey\}/u
  )
  assert.match(
    read('web/src/erp/pages/FinancePaymentsPage.jsx'),
    /<FinanceWorkspace moduleKey="finance-payments"/u
  )
  assert.match(
    read('web/src/erp/components/finance/FinanceWorkspace.jsx'),
    /helpKey=\{moduleKey\}/u
  )
  const productionLayout = read(
    'web/src/erp/components/production-records/ProductionRecordsLayout.jsx'
  )
  assert.match(productionLayout, /<Outlet context=\{workspaceContext\}/u)
  assert.match(productionLayout, /productionRecordsWorkspace: true/u)
  const router = read('web/src/erp/router.jsx')
  assert.match(router, /path="production\/progress"[\s\S]*?<OperationalFactPage moduleKey="production-progress"/u)
})

test('businessUsabilityCatalog: 关键字段说明复用共享气泡且页面帮助保留完整弹窗', () => {
  const componentSource = read(
    'web/src/erp/components/help/BusinessContextHelp.jsx'
  )
  assert.match(componentSource, /<SupplementalHelp/u)
  const sharedHelp = read('web/src/common/components/help/SupplementalHelp.jsx')
  assert.match(sharedHelp, /trigger="hover"/u)
  assert.match(sharedHelp, /onFocus=/u)
  assert.match(componentSource, /aria-label=\{`查看\$\{label\}说明`\}/u)
  assert.match(componentSource, /focusTriggerAfterClose/u)
  assert.match(componentSource, /keyboard/u)
  assert.match(componentSource, /<BusinessModal/u)
  assert.match(
    componentSource,
    /<section className="erp-business-page-help__boundary">/u
  )
  assert.match(componentSource, /<h3>使用限制<\/h3>/u)
  assert.match(
    componentSource,
    /<section className="erp-business-page-help__item" key=\{item.key\}>/u
  )
  assert.match(componentSource, /showHeading=\{false\}/u)
  assert.doesNotMatch(componentSource, /<details[^>]*\bopen(?:=|\s|>)/u)
  assert.doesNotMatch(componentSource, /<Alert|showIcon/u)

  const inlineSources = [
    ['web/src/erp/components/sales-orders/SalesOrderForm.jsx', 'line-amount'],
    [
      'web/src/erp/components/purchase-orders/PurchaseOrderForm.jsx',
      'purchase-line-amount',
    ],
    ['web/src/erp/components/bom/BOMMaterialGroupsForm.jsx', 'loss-rate'],
    [
      'web/src/erp/components/quality-inspections/QualityInspectionForms.jsx',
      'defect-rate',
    ],
    ['web/src/erp/components/inventory/inventoryLedgerPresentation.jsx', 'available-quantity'],
    [
      'web/src/erp/components/outsourcing-orders/OutsourcingOrderForm.jsx',
      'outsourcing-line-amount',
    ],
    ['web/src/erp/components/finance/FinanceAllocationEditor.jsx', 'allocation-amount'],
  ]
  inlineSources.forEach(([sourcePath, itemKey]) => {
    const source = read(sourcePath)
    assert.match(source, /BusinessHelpLabel/u)
    assert.match(source, new RegExp(`itemKey=["']${itemKey}["']`, 'u'))
  })

  assert.doesNotMatch(componentSource, /\/__dev/u)
})

test('订单帮助说明页签和标题里的缩写，保留单据中文名称', () => {
  for (const [page, term, title, fullName] of [
    ['sales-orders', 'sales-order-term', '销售订单（SO）', 'Sales Order'],
    ['accessories-purchase', 'purchase-order-term', '采购订单（PO）', 'Purchase Order'],
    ['production-orders', 'production-order-term', '生产订单（MO）', 'Manufacturing Order'],
  ]) {
    const item = getBusinessHelpItem(page, term)
    assert.equal(item.title, title)
    assert.ok(item.explanation.includes(fullName))
    assert.equal(businessModuleDefinitions.find((entry) => entry.key === page).label, title.split('（')[0])
  }
})

test('派生页与子视图使用正式页面键和同源上下游，未定义视图保持原帮助', () => {
  const entry = getBusinessUsabilityEntry
  for (const key of ['receivables', 'payables', 'invoices', 'reconciliation', 'finance-month-end-check',
    'inbound', 'inventory', 'production-scheduling', 'production-progress', 'production-exceptions', 'production-monthly-cost']) {
    assert.ok(entry(key).sourceHint, key)
    assert.ok(entry(key).upstreamPageKeys.length, key)
    assert.equal(entry(key, 'constructor'), entry(key))
  }
  for (const page of BUSINESS_USABILITY_CATALOG) {
    for (const view of Object.keys(page.views)) {
      const item = entry(page.key, view)
      assert.ok(item.sourceHint)
      assert.equal(item.viewKey, view)
      assert.deepEqual(item.upstreamLabels, item.upstreamPageKeys.map((key) => entry(key).title))
      assert.deepEqual(item.downstreamLabels, item.downstreamPageKeys.map((key) => entry(key).title))
    }
  }
  const followup = entry('accessories-purchase', 'followup')
  assert.match(followup.sourceHint, /采购单.*待到货.*缺价.*收货单.*待检.*拒收.*待入库.*待核对应付/u)
  assert.equal(followup.parentLabel, '订单列表')
  assert.equal(entry('processing-contracts', 'items').parentLabel, '委外订单')
  assert.equal(entry('inbound', 'purchase').key, 'inbound')
  assert.equal(new Set(['balances', 'lots', 'txns'].map((view) => entry('inventory', view).sourceHint)).size, 3)
})

test('派生视图准确指向上游业务，不用出库或财务主视图代替具体单据', () => {
  for (const [page, view, keys] of [
    ['outbound', 'material-issue', ['production-orders']],
    ['outbound', 'outsourcing-issue', ['processing-contracts']],
    ['outbound', 'reservations', ['sales-orders']],
    ['inbound', 'outsourcing-return', ['processing-contracts']],
    ['inbound', 'completion', ['production-progress']],
    ['inbound', 'process-return', ['production-progress']],
    ['reconciliation', 'invoice-checks', ['accessories-purchase', 'inbound', 'payables']],
    ['reconciliation', 'statement', ['receivables', 'payables', 'finance-payments']],
    ['payables', 'source-adjustments', ['inbound']],
  ]) {
    const entry = getBusinessUsabilityEntry(page, view)
    assert.deepEqual(entry.upstreamPageKeys, keys)
    assert.ok(entry.sourceHint)
  }
})
