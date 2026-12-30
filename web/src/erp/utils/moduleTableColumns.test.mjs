import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

import {
  applyBusinessColumnSorters,
  applyModuleColumnOrder,
  applyModuleColumnVisibility,
  buildModuleColumnOrder,
  buildDefaultModuleHiddenColumns,
  buildModuleColumnSettings,
  resolveModuleHiddenColumns,
  compareBusinessTableValues,
  createBusinessColumnSorter,
  filterBusinessListColumns,
  moveModuleColumnOrder,
  repositionModuleColumnOrder,
  resolveModuleColumnKey,
  sanitizeModuleColumnOrder,
  sanitizeModuleHiddenColumns,
} from './moduleTableColumns.mjs'

test('column visibility: ignores unavailable columns and leaves the source and export definitions intact', () => {
  const source = [
    { dataIndex: 'code' },
    { dataIndex: 'name' },
    { dataIndex: 'secret', hiddenByEffectiveFieldPolicy: true },
    { dataIndex: 'details', defaultHidden: true },
    { dataIndex: 'exportOnly', hidden: true },
  ]
  const snapshot = structuredClone(source)
  assert.deepEqual(sanitizeModuleHiddenColumns(['name', 'name', 'secret', 'details', 'missing'], source), ['name', 'details'])
  assert.deepEqual(applyModuleColumnVisibility(source, ['name', 'details']), [source[0]])
  assert.deepEqual(source, snapshot)
  assert.deepEqual(applyModuleColumnOrder(source, ['name']).map((column) => column.dataIndex), ['name', 'code', 'details'])
  assert.deepEqual(applyModuleColumnVisibility(source, []), [source[0], source[1], source[3]])
})

test('column visibility: preserves one usable column after definitions or permissions change', () => {
  const source = [{ dataIndex: 'code' }, { dataIndex: 'name' }]
  assert.deepEqual(sanitizeModuleHiddenColumns(['code', 'name'], source), ['name'])
  assert.deepEqual(sanitizeModuleHiddenColumns(['name'], [source[1]]), [])
  assert.deepEqual(sanitizeModuleHiddenColumns(['name'], []), [])
  assert.deepEqual(applyModuleColumnVisibility(source, null), source)
})

test('column visibility: display-only keys retain original positions across permission filtering and reordering', () => {
  const source = [
    { dataIndex: 'private', hiddenByEffectiveFieldPolicy: true },
    { title: '日期' },
    { dataIndex: 'code' },
    { title: '新列' },
  ]
  assert.deepEqual(buildModuleColumnOrder(source), ['__column__1', 'code', '__column__3'])
  assert.deepEqual(applyModuleColumnVisibility(source, ['__column__1']), source.slice(2))
  assert.deepEqual(moveModuleColumnOrder(['code'], source, '__column__3', -1), ['code', '__column__3', '__column__1'])
  assert.deepEqual(applyModuleColumnOrder(source, ['__column__3', 'code']), [source[3], source[2], source[1]])
})

const __dirname = dirname(fileURLToPath(import.meta.url))
const erpSourceRoot = resolve(__dirname, '..')

const columns = [
  { label: '编码', key: 'code' },
  { label: '客户', key: 'customerName' },
  { label: '金额', key: 'amount' },
]

function listFilesRecursively(rootDir) {
  return readdirSync(rootDir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = resolve(rootDir, entry.name)
    if (entry.isDirectory()) {
      return listFilesRecursively(fullPath)
    }
    return [fullPath]
  })
}

function assertSourceColumnAlignment(relativePath, title, alignment) {
  const source = readFileSync(resolve(erpSourceRoot, relativePath), 'utf8')
  const titleMarker = `title: '${title}'`
  const titleIndex = source.indexOf(titleMarker)
  assert.notEqual(titleIndex, -1, `${relativePath} missing ${title}`)
  const objectStart = source.lastIndexOf('{', titleIndex)
  assert.notEqual(objectStart, -1, `${relativePath} missing ${title} column`)
  assert.match(
    source.slice(objectStart, titleIndex),
    new RegExp(`\\balign:\\s*'${alignment}'`, 'u'),
    `${relativePath} ${title} should align ${alignment}`
  )
}

test('moduleTableColumns: 会生成稳定列顺序 key', () => {
  assert.deepEqual(buildModuleColumnOrder(columns), [
    'code',
    'customerName',
    'amount',
  ])
})

test('moduleTableColumns: 业务字段显式保留正文语义对齐', () => {
  const contracts = [
    ['components/workflow/WorkflowDashboardViews.jsx', '任务时间', 'left'],
    ['components/workbench/SalesOrderSummaryPanel.jsx', '客户', 'left'],
    ['components/workbench/SalesOrderSummaryPanel.jsx', '产品名称', 'left'],
    ['components/workbench/SalesOrderSummaryPanel.jsx', '备注', 'left'],
    ['components/workbench/SalesOrderSummaryPanel.jsx', '工艺', 'left'],
    [
      'components/outsourcing-orders/OutsourcingOrderSummaryPanel.jsx',
      '加工对象名称',
      'left',
    ],
    [
      'components/outsourcing-orders/OutsourcingOrderSummaryPanel.jsx',
      '加工项目',
      'left',
    ],
    [
      'components/outsourcing-orders/OutsourcingOrderSummaryPanel.jsx',
      '厂家名称',
      'left',
    ],
    [
      'components/outsourcing-orders/OutsourcingOrderSummaryPanel.jsx',
      '行备注',
      'left',
    ],
    ['pages/OutsourcingOrdersPage.jsx', '委托单位（甲方）', 'left'],
    ['pages/OutsourcingOrdersPage.jsx', '委托方地址', 'left'],
    ['pages/OutsourcingOrdersPage.jsx', '乙方单位', 'left'],
    ['pages/OutsourcingOrdersPage.jsx', '乙方地址', 'left'],
    ['components/master-data/masterDataColumns.jsx', '简称', 'left'],
    ['pages/PurchaseReceiptsPage.jsx', '明细行数', 'right'],
    [
      'components/operational-facts/operationalFactPageConfig.mjs',
      '数量',
      'right',
    ],
    ['components/shipments/shipmentColumns.jsx', '总净重（克）', 'right'],
    ['components/sales-orders/SalesOrderExcelImport.jsx', '明细', 'right'],
    [
      'components/sales-orders/EngineeringMaterialSummarySheet.jsx',
      '片数',
      'right',
    ],
  ]

  for (const [relativePath, title, alignment] of contracts) {
    assertSourceColumnAlignment(relativePath, title, alignment)
  }
})

test('moduleTableColumns: 会过滤非法和重复列 key', () => {
  assert.deepEqual(
    sanitizeModuleColumnOrder(['amount', 'unknown', 'amount', 'code'], columns),
    ['amount', 'code']
  )
})

test('moduleTableColumns: 会按用户顺序重排列，并把新增列补到末尾', () => {
  assert.deepEqual(applyModuleColumnOrder(columns, ['amount', 'code']), [
    columns[2],
    columns[0],
    columns[1],
  ])
})

test('moduleTableColumns: 默认优先级前置业务判断字段，不改变原始列定义', () => {
  const businessColumns = [
    { dataIndex: 'order_no', defaultPriority: 10 },
    { dataIndex: 'note' },
    { dataIndex: 'amount', defaultPriority: 40 },
    { dataIndex: 'status', defaultPriority: 20 },
    { dataIndex: 'due_at', defaultPriority: 30 },
  ]
  const originalColumns = businessColumns.slice()
  const expected = ['order_no', 'status', 'due_at', 'amount', 'note']
  assert.deepEqual(buildModuleColumnOrder(businessColumns), expected)
  assert.deepEqual(
    applyModuleColumnOrder(businessColumns).map((column) => column.dataIndex),
    expected
  )
  assert.deepEqual(businessColumns, originalColumns)
  assert.deepEqual(
    buildModuleColumnOrder([{ dataIndex: 'name' }, { dataIndex: 'status' }]),
    ['name', 'status'],
    '没有显式优先级的列表继续使用自身顺序，不根据字段名猜测业务'
  )
})

test('moduleTableColumns: 个人顺序优先，新增列按默认优先级追加，清空恢复新默认', () => {
  const businessColumns = [
    { dataIndex: 'order_no', defaultPriority: 10 },
    { dataIndex: 'note' },
    { dataIndex: 'amount', defaultPriority: 40 },
    { dataIndex: 'status', defaultPriority: 20 },
    { dataIndex: 'due_at', defaultPriority: 30 },
  ]
  const savedOrder = ['note', 'amount', 'order_no', 'status']
  assert.deepEqual(
    applyModuleColumnOrder(businessColumns, savedOrder).map(
      (column) => column.dataIndex
    ),
    [...savedOrder, 'due_at']
  )
  assert.deepEqual(
    applyModuleColumnOrder(businessColumns, []).map(
      (column) => column.dataIndex
    ),
    ['order_no', 'status', 'due_at', 'amount', 'note']
  )
  assert.deepEqual(moveModuleColumnOrder([], businessColumns, 'status', 1), [
    'order_no',
    'due_at',
    'status',
    'amount',
    'note',
  ])
})

test('moduleTableColumns: 补上未设置的图片列，保留已有列顺序和显隐', () => {
  const columns = [
    { dataIndex: 'order_no', defaultPriority: 10 },
    { dataIndex: 'status', defaultPriority: 20 },
    { key: 'product_gallery', defaultFirst: true },
    { dataIndex: 'note' },
  ]
  const keys = (ordered) => ordered.map((column) => column.key || column.dataIndex)
  const saved = ['status', 'order_no']
  assert.deepEqual(buildModuleColumnOrder(columns), ['product_gallery', 'order_no', 'status', 'note'])
  assert.deepEqual(keys(applyModuleColumnOrder(columns, saved)), ['product_gallery', ...saved, 'note'])
  assert.deepEqual(keys(applyModuleColumnOrder(columns, [...saved, 'product_gallery'])), [...saved, 'product_gallery', 'note'])

  const hidden = resolveModuleHiddenColumns(saved, ['product_gallery'], columns)
  assert.deepEqual(keys(applyModuleColumnVisibility(applyModuleColumnOrder(columns, saved), hidden)), [...saved, 'note'])
  const restricted = columns.map((column) =>
    column.key === 'product_gallery' ? { ...column, hiddenByEffectiveFieldPolicy: true } : column
  )
  assert.deepEqual(keys(applyModuleColumnOrder(restricted, ['product_gallery', ...saved])), [...saved, 'note'])
})

test('moduleTableColumns: 默认排序不改变展示列的已保存标识或快捷移动对象', () => {
  const businessColumns = [
    { title: '单号', dataIndex: 'order_no', defaultPriority: 10 },
    { title: '收货信息' },
    { title: '出货日期', defaultPriority: 30 },
    { title: '状态', dataIndex: 'status', defaultPriority: 20 },
  ]
  assert.deepEqual(buildModuleColumnOrder(businessColumns), [
    'order_no',
    'status',
    '__column__2',
    '__column__1',
  ])
  const savedOrder = ['__column__1', 'order_no', '__column__2', 'status']
  assert.deepEqual(
    applyModuleColumnOrder(businessColumns, savedOrder).map(
      (column) => column.title
    ),
    ['收货信息', '单号', '出货日期', '状态']
  )
  assert.equal(
    resolveModuleColumnKey(businessColumns[2], businessColumns),
    '__column__2'
  )
  assert.deepEqual(
    repositionModuleColumnOrder([], businessColumns, '__column__2', 0),
    ['__column__2', 'order_no', 'status', '__column__1']
  )
})

test('moduleTableColumns: 相同优先级保持声明顺序，非法优先级和隐藏字段不抢占前列', () => {
  const businessColumns = [
    { dataIndex: 'note', defaultPriority: '1' },
    { dataIndex: 'amount', defaultPriority: 20 },
    { dataIndex: 'currency', defaultPriority: 20 },
    { dataIndex: 'status', defaultPriority: 10 },
    {
      dataIndex: 'hidden',
      defaultPriority: 0,
      hiddenByEffectiveFieldPolicy: true,
    },
    { dataIndex: 'tail', defaultPriority: NaN },
  ]
  assert.deepEqual(buildModuleColumnOrder(businessColumns), [
    'status',
    'amount',
    'currency',
    'note',
    'tail',
  ])
})

test('column defaults: optional business fields remain available while field permissions take precedence', () => {
  const columns = [
    { dataIndex: 'code', defaultPriority: 10 },
    { dataIndex: 'short_name', defaultHidden: true },
    { title: '业务摘要', defaultPriority: 30 },
    { dataIndex: 'status', defaultPriority: 20 },
    { dataIndex: 'tax_no', defaultHidden: true, hiddenByEffectiveFieldPolicy: true },
  ]
  const snapshot = structuredClone(columns)
  assert.deepEqual(buildModuleColumnOrder(columns), ['code', 'status', '__column__2', 'short_name'])
  assert.deepEqual(buildDefaultModuleHiddenColumns(columns), ['short_name'])
  const hidden = resolveModuleHiddenColumns(undefined, undefined, columns)
  assert.deepEqual(applyModuleColumnVisibility(columns, hidden), [columns[0], columns[2], columns[3]])
  assert.deepEqual(filterBusinessListColumns(columns), columns.slice(0, 4))
  assert.deepEqual(applyModuleColumnOrder(columns, ['short_name', '__column__2', 'tax_no', 'code']), [columns[1], columns[2], columns[0], columns[3]])
  assert.deepEqual(columns, snapshot)
})

test('列设置仅在本地开发版本默认全选可用列，不放开受限和仅导出字段', () => {
  const columns = [
    { dataIndex: 'code' },
    { dataIndex: 'note', defaultHidden: true },
    { dataIndex: 'price', hiddenByEffectiveFieldPolicy: true },
    { dataIndex: 'exportOnly', hidden: true },
  ]
  const hidden = buildDefaultModuleHiddenColumns(columns, { DEV: true })
  assert.deepEqual(hidden, [])
  assert.deepEqual(applyModuleColumnVisibility(columns, hidden), columns.slice(0, 2))
  assert.deepEqual(buildDefaultModuleHiddenColumns(columns, { DEV: false }), ['note'])
  assert.deepEqual(buildDefaultModuleHiddenColumns(columns, {
    DEV: true, VITE_RELEASE_VERSION: 'release-1', VITE_GIT_SHA: 'a'.repeat(40),
  }), ['note'])
})

test('column defaults: show all and reset remain distinct after saving and reloading', () => {
  const columns = [{ dataIndex: 'code' }, { dataIndex: 'tax', defaultHidden: true }]
  const all = buildModuleColumnSettings([], [], columns)
  assert.deepEqual(all, { order: ['code', 'tax'], hidden_columns: [] })
  assert.deepEqual(resolveModuleHiddenColumns(all.order, all.hidden_columns, columns), [])
  const reset = buildModuleColumnSettings([], ['tax'], columns)
  assert.deepEqual(reset, { order: [], hidden_columns: [] })
  assert.deepEqual(resolveModuleHiddenColumns(reset.order, reset.hidden_columns, columns), ['tax'])
})

test('column defaults: existing choices survive new optional fields, reordered fields and permission loss', () => {
  const columns = [{ dataIndex: 'code' }, { dataIndex: 'status' }, { dataIndex: 'tax', defaultHidden: true }]
  assert.deepEqual(resolveModuleHiddenColumns(['status', 'code'], ['status'], columns), ['status', 'tax'])
  const saved = buildModuleColumnSettings(['tax', 'code'], ['status'], columns)
  assert.deepEqual(saved, { order: ['tax', 'code', 'status'], hidden_columns: ['status'] })
  assert.deepEqual(resolveModuleHiddenColumns(saved.order, saved.hidden_columns, columns), ['status'])
  assert.deepEqual(resolveModuleHiddenColumns(saved.order, saved.hidden_columns, [columns[1], { ...columns[2], hiddenByEffectiveFieldPolicy: true }]), [])
  assert.deepEqual(buildDefaultModuleHiddenColumns([{ dataIndex: 'only', defaultHidden: true }]), [])
})

test('moduleTableColumns: 支持列顺序上移和下移', () => {
  assert.deepEqual(
    moveModuleColumnOrder(
      ['code', 'customerName', 'amount'],
      columns,
      'amount',
      -1
    ),
    ['code', 'amount', 'customerName']
  )
  assert.deepEqual(
    moveModuleColumnOrder(
      ['code', 'customerName', 'amount'],
      columns,
      'code',
      -1
    ),
    ['code', 'customerName', 'amount']
  )
})

test('moduleTableColumns: 支持把列移动到指定位置', () => {
  assert.deepEqual(
    repositionModuleColumnOrder(
      ['code', 'customerName', 'amount'],
      columns,
      'amount',
      0
    ),
    ['amount', 'code', 'customerName']
  )
  assert.deepEqual(
    repositionModuleColumnOrder(
      ['code', 'customerName', 'amount'],
      columns,
      'code',
      2
    ),
    ['customerName', 'amount', 'code']
  )
})

test('moduleTableColumns: 无 dataIndex/key 的展示列按原始列位置解析顺序 key', () => {
  const displayColumns = [
    { title: '单号', dataIndex: 'order_no' },
    {
      title: '客户',
      sortValue: (record) => record.customer_snapshot,
      render: (_, record) => record.customer_snapshot || '-',
    },
    {
      title: '出货日期',
      sortValue: (record) => record.shipped_at || record.planned_ship_at,
      render: (_, record) => record.shipped_at || record.planned_ship_at || '-',
    },
  ]

  assert.deepEqual(buildModuleColumnOrder(displayColumns), [
    'order_no',
    '__column__1',
    '__column__2',
  ])
  assert.equal(
    resolveModuleColumnKey(displayColumns[1], displayColumns),
    '__column__1'
  )
  assert.deepEqual(
    moveModuleColumnOrder(
      buildModuleColumnOrder(displayColumns),
      displayColumns,
      resolveModuleColumnKey(displayColumns[1], displayColumns),
      -1
    ),
    ['__column__1', 'order_no', '__column__2']
  )
})

test('moduleTableColumns: 业务主表排序空值稳定排最后', () => {
  assert.equal(compareBusinessTableValues('', 'A', 'ascend'), 1)
  assert.equal(compareBusinessTableValues('', 'A', 'descend'), -1)
  assert.equal(compareBusinessTableValues('B', 'A', 'ascend'), 1)
})

test('moduleTableColumns: 业务主表排序支持 dataIndex、sortValue 与显式跳过', () => {
  const businessColumns = applyBusinessColumnSorters([
    { title: '编号', dataIndex: 'code' },
    { title: '数量', key: 'quantity', sortValue: (record) => record.qty },
    { title: '备注', dataIndex: 'note', sortable: false },
  ])

  assert.equal(typeof businessColumns[0].sorter, 'function')
  assert.equal(typeof businessColumns[1].sorter, 'function')
  assert.equal(businessColumns[2].sorter, undefined)
  assert.equal(
    businessColumns[0].sorter({ code: 'A2' }, { code: 'A10' }, 'ascend'),
    -1
  )
  assert.equal(businessColumns[1].sorter({ qty: 12 }, { qty: 3 }, 'ascend'), 9)
})

test('moduleTableColumns: 业务主表排序可读取嵌套路径', () => {
  const sorter = createBusinessColumnSorter({
    dataIndex: 'customer.name',
  })

  assert.equal(
    sorter({ customer: { name: '客户B' } }, { customer: { name: '客户A' } }),
    1
  )
})

test('moduleTableColumns: ERP 表格列禁止配置省略属性', () => {
  const sourceFiles = listFilesRecursively(erpSourceRoot).filter(
    (filePath) =>
      /\.(mjs|js|jsx)$/u.test(filePath) && !/\.test\./u.test(filePath)
  )
  const offenders = sourceFiles.flatMap((filePath) => {
    const content = readFileSync(filePath, 'utf8')
    const lines = content.split('\n')
    return lines.flatMap((line, index) =>
      /\bellipsis\s*:/u.test(line)
        ? [`${filePath.replace(`${erpSourceRoot}/`, '')}:${index + 1}`]
        : []
    )
  })

  assert.deepEqual(offenders, [])
})

test('moduleTableColumns: 主业务列表页使用共享排序入口', () => {
  const mainBusinessTableFiles = [
    'pages/PurchaseReceiptsPage.jsx',
    'components/bom/BOMVersionColumns.jsx',
    'components/shipments/shipmentColumns.jsx',
  ]

  const missing = mainBusinessTableFiles.filter((relativePath) => {
    const content = readFileSync(resolve(erpSourceRoot, relativePath), 'utf8')
    return !content.includes('applyBusinessColumnSorters(')
  })

  assert.deepEqual(missing, [])

  const masterDataPage = readFileSync(
    resolve(erpSourceRoot, 'pages/MasterDataPage.jsx'),
    'utf8'
  )
  const masterDataColumns = readFileSync(
    resolve(erpSourceRoot, 'components/master-data/masterDataColumns.jsx'),
    'utf8'
  )
  const salesOrdersPage = readFileSync(
    resolve(erpSourceRoot, 'pages/SalesOrdersPage.jsx'),
    'utf8'
  )
  const salesOrderColumns = readFileSync(
    resolve(erpSourceRoot, 'components/sales-orders/salesOrderColumns.jsx'),
    'utf8'
  )
  const purchaseOrdersPage = readFileSync(
    resolve(erpSourceRoot, 'pages/PurchaseOrdersPage.jsx'),
    'utf8'
  )
  const purchaseOrderColumns = readFileSync(
    resolve(
      erpSourceRoot,
      'components/purchase-orders/purchaseOrderColumns.jsx'
    ),
    'utf8'
  )
  assert.match(masterDataPage, /buildMasterDataRecordColumns\(/u)
  assert.match(masterDataPage, /filterColumnsByEffectiveFieldPolicy\(/u)
  assert.match(masterDataColumns, /applyBusinessColumnSorters\(/u)
  const salesOrderDetails = readFileSync(resolve(erpSourceRoot, 'components/sales-orders/salesOrderDetails.jsx'), 'utf8')
  assert.match(salesOrdersPage, /buildSalesOrderDetailColumns\(adminProfile\)/u)
  assert.match(salesOrderDetails, /buildSalesOrderColumns\(\)/u)
  assert.match(salesOrderColumns, /applyBusinessColumnSorters\(/u)
  assert.match(purchaseOrdersPage, /buildPurchaseOrderColumns\(/u)
  assert.match(purchaseOrderColumns, /applyBusinessColumnSorters\(/u)
})

test('moduleTableColumns: formal field contracts do not retain inactive field policy aliases', () => {
  const files = {
    masterDataColumns: readFileSync(
      resolve(erpSourceRoot, 'components/master-data/masterDataColumns.jsx'),
      'utf8'
    ),
    salesOrderColumns: readFileSync(
      resolve(erpSourceRoot, 'components/sales-orders/salesOrderColumns.jsx'),
      'utf8'
    ),
    purchaseOrderColumns: readFileSync(
      resolve(
        erpSourceRoot,
        'components/purchase-orders/purchaseOrderColumns.jsx'
      ),
      'utf8'
    ),
    outsourcingOrderColumns: readFileSync(
      resolve(
        erpSourceRoot,
        'components/outsourcing-orders/outsourcingOrderColumns.jsx'
      ),
      'utf8'
    ),
    shipmentColumns: readFileSync(
      resolve(erpSourceRoot, 'components/shipments/shipmentColumns.jsx'),
      'utf8'
    ),
    qualityInspectionColumns: readFileSync(
      resolve(
        erpSourceRoot,
        'components/quality-inspections/qualityInspectionColumns.jsx'
      ),
      'utf8'
    ),
  }

  assert.doesNotMatch(files.purchaseOrderColumns, /effectiveFieldKey/u)
  assert.doesNotMatch(files.outsourcingOrderColumns, /effectiveFieldKey/u)
  assert.doesNotMatch(files.shipmentColumns, /effectiveFieldKey/u)
  assert.doesNotMatch(files.qualityInspectionColumns, /effectiveFieldKey/u)
  assert.match(files.masterDataColumns, /effectiveFieldKey:\s*'supplier_type'/u)
  assert.doesNotMatch(files.masterDataColumns, /effectiveFieldKey:\s*'tax_no'/u)
  assert.match(files.salesOrderColumns, /effectiveFieldKey:\s*'source_no'/u)
  assert.match(
    files.salesOrderColumns,
    /effectiveFieldKey:\s*'expected_ship_date'/u
  )
})
