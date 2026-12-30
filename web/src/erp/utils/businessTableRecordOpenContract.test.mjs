import { parse } from '@babel/parser'
import assert from 'node:assert/strict'
import { globSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { isBusinessActionColumn, isBusinessCommandCell } from './businessMainTableColumns.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const pagesRoot = resolve(__dirname, '../pages')
const businessListLayoutSource = readFileSync(
  resolve(__dirname, '../components/business-list/BusinessListLayout.jsx'),
  'utf8'
)

const expectedBusinessDataTablePages = [
  'ApprovalResponsibilityPanel.jsx',
  'AuditLogsPage.jsx',
  'BOMVersionsPage.jsx',
  'FinancePaymentsPage.jsx',
  'MasterDataPage.jsx',
  'OperationalFactsPage.jsx',
  'OutsourcingOrdersPage.jsx',
  'ProductionMonthlyCostPage.jsx',
  'ProductionOrdersPage.jsx',
  'PurchaseOrdersPage.jsx',
  'PurchaseReceiptsPage.jsx',
  'QualityInspectionsPage.jsx',
  'SalesOrdersPage.jsx',
  'ShipmentsPage.jsx',
  'WarehouseProductionWorkPage.jsx',
]

function sliceBetween(source, startMarker, endMarker) {
  const startIndex = source.indexOf(startMarker)
  const endIndex = source.indexOf(endMarker, startIndex + startMarker.length)
  assert(startIndex >= 0, `missing source marker: ${startMarker}`)
  assert(endIndex > startIndex, `missing source marker: ${endMarker}`)
  return source.slice(startIndex, endIndex)
}

function extractSelfClosingTags(source, componentName) {
  const tags = []
  const marker = `<${componentName}`
  let searchFrom = 0

  while (searchFrom < source.length) {
    const startIndex = source.indexOf(marker, searchFrom)
    if (startIndex === -1) break

    let braceDepth = 0
    let quote = ''
    let escaped = false

    for (
      let index = startIndex + marker.length;
      index < source.length;
      index += 1
    ) {
      const char = source[index]
      const next = source[index + 1]

      if (quote) {
        if (escaped) {
          escaped = false
          continue
        }
        if (char === '\\') {
          escaped = true
          continue
        }
        if (char === quote) quote = ''
        continue
      }
      if (char === "'" || char === '"' || char === '`') {
        quote = char
        continue
      }
      if (char === '{') {
        braceDepth += 1
        continue
      }
      if (char === '}') {
        braceDepth -= 1
        continue
      }
      if (braceDepth === 0 && char === '/' && next === '>') {
        tags.push(source.slice(startIndex, index + 2))
        searchFrom = index + 2
        break
      }
    }

    if (searchFrom <= startIndex) {
      throw new Error(`unterminated <${componentName} /> tag`)
    }
  }

  return tags
}

function readBusinessDataTablePages() {
  return readdirSync(pagesRoot)
    .filter((fileName) => fileName.endsWith('.jsx'))
    .map((fileName) => ({
      fileName,
      source: readFileSync(resolve(pagesRoot, fileName), 'utf8'),
    }))
    .filter(({ source }) => source.includes('<BusinessDataTable'))
    .sort((left, right) => left.fileName.localeCompare(right.fileName))
}

test('BusinessDataTable 把正式记录打开动作合并进页面 onRow', () => {
  const componentSource = sliceBetween(
    businessListLayoutSource,
    'export function useBusinessTableRecordOpen(',
    'export function BusinessDataTable('
  )

  assert.match(componentSource, /\bonOpenRecord\b/u)
  assert.doesNotMatch(componentSource, /onRow=\{onRow\}/u)
  assert.match(
    componentSource,
    /\bonRow(?:\?\.)?\(\s*record(?:\s*,\s*[A-Za-z_$][\w$]*)?\s*\)/u
  )
  assert.match(
    componentSource,
    /const\s+([A-Za-z_$][\w$]*)\s*=[\s\S]{0,180}?\bonRow(?:\?\.)?\(\s*record(?:\s*,\s*[A-Za-z_$][\w$]*)?\s*\)[\s\S]{0,240}?\.\.\.\1[\s\S]{0,240}?onDoubleClick\s*:/u
  )
  assert.match(componentSource, /onDoubleClick\s*:/u)
  assert.match(
    componentSource,
    /onOpenRecord(?:\?\.)?\(\s*record\s*,\s*event\s*\)/u
  )
  const tableSource = sliceBetween(businessListLayoutSource, 'export function BusinessDataTable(', 'export { ToolbarButton }')
  assert.match(tableSource, /useBusinessTableRecordOpen\(\{ dataSource, rowKey, onRow, onOpenRecord, rowSelection \}\)/u)
  assert.match(componentSource, /canSelectRadioRow\(rowSelection, record\)/u)
  assert.match(componentSource, /rowSelection\.onChange\(\[key\], \[record\], \{ type: 'single' \}\)/u)
  assert.match(tableSource, /onRow=\{resolvedOnRow\}/u)
  assert.match(tableSource, /onClickCapture=\{captureRowClick\}/u)
})

test('BusinessDataTable 双击打开前过滤表格内交互元素', () => {
  const interactiveTargetSource = sliceBetween(
    businessListLayoutSource,
    'const BUSINESS_DATA_TABLE_INTERACTIVE_TARGET',
    'export function BusinessDataTable('
  )

  for (const selector of [
    'a',
    'button',
    'input',
    'textarea',
    'select',
    'label',
    '[role="button"]',
    '.ant-table-selection-column',
    '.ant-radio-wrapper',
    '.ant-checkbox-wrapper',
  ]) {
    assert.equal(
      interactiveTargetSource.includes(selector),
      true,
      `BusinessDataTable interactive-target filter must include ${selector}`
    )
  }
  assert.match(interactiveTargetSource, /target instanceof Element/u)
  assert.match(
    interactiveTargetSource,
    /target\.closest\(BUSINESS_DATA_TABLE_INTERACTIVE_TARGET\)/u
  )

  const componentSource = sliceBetween(
    businessListLayoutSource,
    'export function useBusinessTableRecordOpen(',
    'export function BusinessDataTable('
  )
  assert.match(
    componentSource,
    /is[A-Za-z_$\w]*Interactive[A-Za-z_$\w]*\(\s*event(?:\?\.|\.)target\s*\)/u
  )
})

test('正式主表双击打开记录，操作审计日志通过行查阅只读详情', () => {
  const pages = readBusinessDataTablePages()
  assert.deepEqual(
    pages.map(({ fileName }) => fileName),
    expectedBusinessDataTablePages
  )

  for (const { fileName, source } of pages) {
    const tags = extractSelfClosingTags(source, 'BusinessDataTable')
    assert(tags.length > 0, `${fileName} must render BusinessDataTable`)
    for (const [index, tag] of tags.entries()) {
      if (fileName === 'AuditLogsPage.jsx') {
        const handler = fileName === 'AuditLogsPage.jsx' ? 'openDetailFromRow' : 'onRecordRow'
        assert.ok(tag.includes(`onRow={${handler}}`))
        assert.ok(source.includes(`const ${handler} = (record) => recordDetailRow(`))
        assert.match(source, /\(row\) => openDetail\(record, row\)/u)
        assert.doesNotMatch(source, /history-view-detail|data-audit-detail-trigger/u)
        assert.doesNotMatch(tag, /onOpenRecord=|onDoubleClick:/u)
        continue
      }
      assert.equal(
        /\bonOpenRecord\s*=/u.test(tag) || /\bonDoubleClick\s*:/u.test(tag),
        true,
        `${fileName} BusinessDataTable #${index + 1} must open its primary record surface on double-click`
      )
    }
  }
})

test('库存台账主表双击打开当前记录主操作面', () => {
  const filePath = resolve(pagesRoot, 'InventoryLedgerPage.jsx')
  const source = readFileSync(filePath, 'utf8')
  const tags = extractSelfClosingTags(source, 'InventoryTable')

  assert.equal(
    tags.length,
    1,
    `${basename(filePath)} must keep one primary inventory table`
  )
  assert.match(source, /taskBusiness \? BusinessDataTable : InventoryListTable/u)
  assert.match(source, /function InventoryListTable\(props\) \{\s*useBusinessSelectionAvailability\(props\)\s*return <Table \{\.\.\.props\} \/>/u)
  assert.match(source, /const blocked = loading \|\| listFailed \|\| listResult\?\.source !== loadInventoryList/u)
  assert.match(source, /onDoubleClickCapture=\{blocked \? undefined : inventoryRecordOpen\.onDoubleClickCapture\}/u)
  assert.match(source, /const inventoryRecordOpen = useBusinessTableRecordOpen\(\{/u)
  assert.match(source, /onOpenRecord: openInventoryDetails/u)
  assert.match(tags[0], /onRow=\{blocked \? undefined : inventoryRecordOpen\.onRow\}/u)
  assert.match(source, /onClickCapture=\{blocked \? undefined : inventoryRecordOpen\.onClickCapture\}/u)
})

test('手型由可用行的动作标记控制，收付款合计只允许按金额查看', () => {
  const styles = readFileSync(resolve(__dirname, '../styles/app/business-tables.css'), 'utf8')
  const affordance = readFileSync(resolve(__dirname, '../styles/app/control-affordance.css'), 'utf8')
  assert.doesNotMatch(styles, /\.erp-business-module-table-card\s+\.ant-table-row\s*\{[^}]*cursor:\s*pointer/u)
  assert.match(affordance, /tr\[data-row-action\]:not\(\[aria-disabled='true'\]\)[^{]*\{[^}]*cursor:\s*pointer/u)
  const payments = readFileSync(resolve(__dirname, '../components/workbench/FinancePaymentSummaryPanel.jsx'), 'utf8')
  assert.doesNotMatch(payments, /onRow=|onOpenRecord=|rowSelection=/u)
})

test('销售和材料汇总按权限与有效来源绑定单击，销售详情只接受最新同单响应', () => {
  const panel = (name) => readFileSync(resolve(__dirname, '../components/workbench', name), 'utf8')
  const sales = panel('SalesOrderSummaryPanel.jsx')
  const material = panel('EngineeringMaterialSummaryPanel.jsx')
  for (const source of [sales, material]) {
    assert.match(source, /data-task-entry/u)
    assert.match(source, /onRow=\{\(row\) => canOpen && has(?:Order|MaterialRequest)\(row\) \? \{\s*onClick: \(event\) => openWorkflowTaskRow\(event,/u)
    assert.match(source, /Number\.isSafeInteger\(row\.sales_order_id\) && row\.sales_order_id > 0/u)
    assert.match(source, /const canOpen = canRead && !loading/u)
    assert.doesNotMatch(source, /rowSelection|SelectionActionBar|onOpenRecord=|useBusinessSingleSelection/u)
  }
  assert.match(sales, /const canRead = hasActionPermission\(adminProfile, PermissionCode\.SALES_ORDER_READ\)/u)
  assert.match(sales, /getSalesOrder\(\{ id: row\.sales_order_id \}, \{ signal: request\.signal \}\)/u)
  assert.match(sales, /if \(request\.isCurrent\(\)\) setDetail\(requireSourceReadRecord\(order, row\.sales_order_id\)\)/u)
  assert.match(sales, /detailRequests\.abortAll\(\)/u)
  assert.match(sales, /compare \? sheetColumns : tableColumns/u)
  assert.match(material, /const canRead = canListEngineeringMaterial\(adminProfile\)/u)
  assert.match(material, /Number\.isSafeInteger\(row\?\.id\) && row\.id > 0/u)
  assert.match(material, /<EngineeringMaterialRequestModal[\s\S]*?orderID=\{current\.sales_order_id\}\s+requestID=\{current\.id\}\s+readOnly/u)
})

test('经营统计仅在授权的来源明细行绑定查阅，沿用订单进度与应收定位', () => {
  const source = readFileSync(resolve(__dirname, '../components/business-visualizations/useBusinessStatistics.jsx'), 'utf8')
  assert.match(source, /const canFinance =\s*canOpen\('\/erp\/finance\/receivables'\) &&/u)
  assert.match(source, /const allowed = ages \? canFinance : canSales/u)
  assert.match(source, /const canOpenSource = \(row\) => allowed && Number\.isSafeInteger\(row\.id\) && row\.id > 0/u)
  assert.match(source, /onRow=\{groupKey \? sourceRow : undefined\}/u)
  assert.match(source, /canOpenSource\(row\) \? \{\s*onClick: \(event\) => openWorkflowTaskRow\(event, \(\) => openSource\(row\)\)/u)
  assert.match(source, /!canOpenSource\(row\) \? row\.number : \([\s\S]*?data-task-entry\s+onClick=\{\(\) => openSource\(row\)\}/u)
  assert.match(source, /navigate\(relatedDocumentRoute\('\/erp\/finance\/receivables', \{\s*fact_id: row\.id, source_type: row\.source_type .* source_id: row\.source_id/u)
  assert.match(source, /onOpenOrder\(\{ id: row\.id, view: 'orders', order_no: row\.number \}\)/u)
})

test('页面、子视图和列工厂的主表不含操作标题或未声明用途的行内控件', () => {
  const root = resolve(__dirname, '..')
  const files = globSync('{pages,components}/**/*.{jsx,mjs,js}', { cwd: root, exclude: ['**/*.test.*'] })
  const violations = []
  const approvedControls = new Map([
    ['identity', ['PurchaseFollowupPanel', 'MonthlyCostOrderPicker', 'ProductionMonthlyCostPage', 'SalesOrderSummaryPanel',
      'EngineeringMaterialSummaryPanel', 'OutsourcingOrderSummaryPanel', 'OutsourcingReturnProgress', 'PermissionAccessOverview',
      'WorkflowExceptionBoard', 'WorkflowTrackingPanel', 'useBusinessStatistics']],
    ['report-drilldown', ['useBusinessStatistics', 'FinancePaymentSummaryPanel', 'EngineeringMaterialSummarySheet']],
    ['task-identity', ['BusinessTaskActions', 'TrackingRelatedWork', 'WorkflowExceptionBoard']],
    ['expand', ['ProgressCompactContent', 'ProgressDetailRecords', 'BusinessLineItemsTable']],
  ])
  const walk = (node, inCell, file) => {
    if (!node?.type) return
    const reject = () => violations.push(`${file}:${node.loc.start.line}`)
    if (node.type === 'ObjectExpression') {
      const fields = Object.fromEntries(node.properties.map((prop) => [prop.key?.name, prop.value?.value]))
      if (fields.title && isBusinessActionColumn(fields)) reject()
    }
    if ((node.type === 'ObjectProperty' || node.type === 'ObjectMethod') && node.key.name === 'render') inCell = true
    if (node.type === 'JSXElement') {
      const tag = node.openingElement
      const { name } = tag.name
      if (name === 'th' && isBusinessActionColumn({ title: node.children.map((child) => child.value).join('') })) reject()
      if (name === 'td') inCell = true
      if (inCell && ['Button', 'button', 'BusinessLink', 'a'].includes(name)) {
        const purpose = tag.attributes.find((attr) => attr.name?.name === 'data-business-cell-interaction')?.value?.value
        const action = tag.attributes.some((attr) => attr.name?.name?.startsWith('data-business-action-'))
        if (!approvedControls.get(purpose)?.includes(basename(file, '.jsx'))) reject()
        const label = node.children.map((child) => child.value).join('').trim()
        if (isBusinessCommandCell({ controls: [{ interaction: purpose, action, label }] })) reject()
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach((item) => walk(item, inCell, file))
      else if (child?.type) walk(child, inCell, file)
    }
  }
  for (const file of files) {
    const source = readFileSync(resolve(root, file), 'utf8')
    // 编辑草稿中的分票、物料分组与行资料开合由明细编辑合同校验。
    if (['components/bom/BOMMaterialGroupsForm.jsx', 'components/purchase-receipts/PurchaseInvoiceCheckEditor.jsx'].includes(file)) continue
    if (!/render:|<th\b|<td\b|<BusinessDataTable/u.test(source)) continue
    walk(parse(source, { sourceType: 'module', plugins: ['jsx'] }), false, file)
  }
  assert.deepEqual(violations, [])
})
