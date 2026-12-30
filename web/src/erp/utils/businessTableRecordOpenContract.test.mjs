import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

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
  'FinanceMonthEndCheckPage.jsx',
  'FinancePaymentsPage.jsx',
  'HistoryRecordsPage.jsx',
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
  'WorkflowBusinessModulePage.jsx',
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

test('正式主表双击打开记录，操作审计日志与业务历史查询通过行查阅只读详情', () => {
  const pages = readBusinessDataTablePages()
  assert.deepEqual(
    pages.map(({ fileName }) => fileName),
    expectedBusinessDataTablePages
  )

  for (const { fileName, source } of pages) {
    const tags = extractSelfClosingTags(source, 'BusinessDataTable')
    assert(tags.length > 0, `${fileName} must render BusinessDataTable`)
    for (const [index, tag] of tags.entries()) {
      if (['AuditLogsPage.jsx', 'HistoryRecordsPage.jsx'].includes(fileName)) {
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
  assert.match(source, /onDoubleClickCapture=\{inventoryRecordOpen\.onDoubleClickCapture\}/u)
  assert.match(source, /const inventoryRecordOpen = useBusinessTableRecordOpen\(\{/u)
  assert.match(source, /onOpenRecord: openInventoryDetails/u)
  assert.match(tags[0], /onRow=\{inventoryRecordOpen\.onRow\}/u)
  assert.match(source, /onClickCapture=\{inventoryRecordOpen\.onClickCapture\}/u)
})
