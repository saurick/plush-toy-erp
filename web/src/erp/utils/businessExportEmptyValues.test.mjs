import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { businessWorkbookBlob } from './businessWorkbook.mjs'
import { readXlsxWorkbook } from './xlsxWorkbook.mjs'
import { formatUnixDate, formatUnixDateTime } from './masterDataOrderView.mjs'
import { resolveBusinessDetailCopyText } from './businessTableCopy.mjs'
import { buildModuleColumnOrder, getModuleColumnKey } from './moduleTableColumns.mjs'
import { referenceLabel } from './referenceSelectOptions.mjs'

registerJSXTestLoader()

const modules = {}
before(async () => {
  for (const [key, source] of Object.entries({
    purchase: 'purchase-orders/purchaseOrderColumns.jsx',
    sales: 'sales-orders/salesOrderColumns.jsx',
    outsourcing: 'outsourcing-orders/outsourcingOrderColumns.jsx',
    shipment: 'shipments/shipmentColumns.jsx',
    master: 'master-data/masterDataColumns.jsx',
    bom: 'bom/BOMVersionColumns.jsx',
    inventory: 'inventory/inventoryLedgerPresentation.jsx',
    quality: 'quality-inspections/qualityInspectionColumns.jsx',
    facts: 'operational-facts/operationalFactPageConfig.mjs',
    finance: 'finance/useFinancePaymentColumns.jsx',
    financePresentation: 'finance/financePaymentPresentation.jsx',
  })) {
    modules[key] = await import(`../components/${source}`)
  }
})

const resolver = (record) => record?.supplier_snapshot?.name || (record?.supplier_id ? '供应商已关联' : '-')
const columnValue = (columns, key, row = {}) => {
  const column = columns.find((item) => (item.dataIndex || item.key || item.exportTitle || item.title) === key)
  assert.ok(column, `missing export column: ${key}`)
  return column.exportValue ? column.exportValue(row) : row[column.dataIndex]
}
const inventoryColumns = (activeView, subjectType) => modules.inventory.createInventoryLedgerColumns({
  activeView,
  subjectType,
  renderSubjectReference: (value) => referenceLabel([], value, '存货'),
  renderSubjectIdentity: () => null,
  renderProductSKUReference: (value, row) => row?.subject_type === 'PRODUCT' ? value ? '规格已关联' : '未分规格' : '-',
  renderLotReference: (value) => referenceLabel([], value, '批次'),
  renderUnitReference: (value) => referenceLabel([], value, '单位'),
  renderWarehouseReference: (value) => referenceLabel([], value, '仓库'),
})
const financeColumns = (direction) => {
  let result
  function Probe() {
    result = modules.finance.default({ customers: [], suppliers: [], direction })
    return null
  }
  renderToStaticMarkup(React.createElement(Probe))
  return [...result.paymentColumns, ...result.creditColumns]
}
const cases = [
  ['采购订单', () => modules.purchase.buildPurchaseOrderColumns({ resolveSupplierName: resolver })],
  ['销售订单', () => modules.sales.buildSalesOrderColumns()],
  ['销售明细', () => modules.sales.buildSalesOrderItemColumns()],
  ['委外订单', () => modules.outsourcing.buildOutsourcingOrderColumns({ resolveSupplierName: resolver })],
  ['出货', () => modules.shipment.buildShipmentColumns({ salesOrdersByID: new Map() })],
  ['BOM', () => modules.bom.buildBOMVersionColumns({})],
  ['质检明细', () => modules.quality.buildQualityInspectionExportColumns({})],
  ['质检列表', () => modules.quality.buildQualityInspectionDataColumns({})],
  ['收付款及红冲', financeColumns],
  ...['products', 'product_skus', 'materials', 'customers', 'suppliers', 'processes'].map((type) => [
    `主数据 ${type}`,
    () => modules.master.buildMasterDataRecordColumns({ type, productOptions: [], unitDisplay: (id) => referenceLabel([], id, '单位') }),
  ]),
  ...['lots', 'txns', 'balances'].map((view) => [`库存 ${view}`, () => inventoryColumns(view)]),
  ...['production', 'outsourcing', 'reservations', 'finance'].map((view) => [
    `业务记录 ${view}`, () => modules.facts.buildOperationalFactColumns(view),
  ]),
]

for (const [name, getColumns] of cases) {
  test(`${name}: empty exports do not contain presentation placeholders`, () => {
    const columns = getColumns()
    assert.ok(columns.length > 0)
    const placeholders = new Set(['-', '—', '未填写', '未记录', '历史未记录', '未填日期', '未填写产品名称'])
    for (const column of columns.filter((item) => item.exportValue)) {
      const value = column.exportValue({})
      assert.ok(!placeholders.has(value), `${name} ${column.exportTitle || column.title}: ${value}`)
      assert.doesNotMatch(String(value ?? ''), /(?:^|\s)[—-](?:\s|$)/u)
    }
  })
}

test('purchase dates and terms export blanks without changing page placeholders or valid zero-day terms', () => {
  const columns = modules.purchase.buildPurchaseOrderColumns({ resolveSupplierName: resolver })
  for (const value of [undefined, null, '', 0]) {
    for (const key of ['purchase_date', 'expected_arrival_date', 'supplier_confirmed_arrival_date']) {
      assert.equal(columnValue(columns, key, { [key]: value }), '')
    }
    assert.equal(formatUnixDate(value), '-')
    assert.equal(formatUnixDateTime(value), '-')
  }
  assert.equal(columnValue(columns, 'payment_condition', { payment_method: '月结', payment_term_days: 0 }), '月结 0天')
  assert.equal(columnValue(columns, 'invoice_preference', { invoice_required: false }), '不需要发票')
  assert.equal(columnValue(columns, 'invoice_preference', { invoice_required: true }), '需要发票（类别未填写）')
  assert.equal(columnValue(columns, 'payment_condition', { payment_method: '-' }), '-')
  assert.equal(columnValue(columns, 'supplier_id', { supplier_snapshot: { name: '-' } }), '-')
  const date = 1792713600
  assert.equal(columnValue(columns, 'expected_arrival_date', { expected_arrival_date: date }), formatUnixDate(date))
})

test('sales and shipment compound cells omit missing parts and preserve real text', () => {
  const sales = modules.sales.buildSalesOrderColumns()
  assert.equal(columnValue(sales, 'contact_snapshot', { contact_snapshot: { phone: '123-456' } }), '123-456')
  assert.equal(columnValue(sales, 'delivery_snapshot', { delivery_snapshot: { address: '-' } }), '-')
  assert.equal(columnValue(sales, 'tax_terms', { tax_rate: 0 }), '0%')
  const shipment = modules.shipment.buildShipmentColumns({ salesOrdersByID: new Map() })
  const dates = shipment.find((column) => column.exportValue && column.title === '出货日期')
  assert.ok(dates)
  assert.equal(dates.exportValue({}), '')
  assert.equal(dates.exportValue({ planned_ship_at: 1792713600 }), `计划 ${formatUnixDate(1792713600)}`)
  assert.equal(dates.exportValue({ shipped_at: 1792713600 }), `实际 ${formatUnixDate(1792713600)}`)
  assert.equal(columnValue(shipment, 'package_summary', { package_count: 0, gross_weight_kg: 0, volume_m3: 0 }), '0 件 / 箱 毛重 0 千克 体积 0 立方米')
})

test('master-data boolean exports distinguish missing values from true and false', () => {
  const columns = modules.master.buildMasterDataRecordColumns({ type: 'processes' })
  for (const key of ['is_active', 'outsourcing_enabled', 'inhouse_enabled']) {
    assert.equal(columnValue(columns, key), '')
    assert.equal(columnValue(columns, key, { [key]: false }), key === 'is_active' ? '停用' : '否')
    assert.equal(columnValue(columns, key, { [key]: true }), key === 'is_active' ? '启用' : '是')
  }
})

test('finance and inventory distinguish missing amounts from zero and negative values', () => {
  const facts = modules.facts.buildOperationalFactColumns('finance')
  const inventory = inventoryColumns('balances')
  for (const value of [null, undefined, '']) {
    assert.equal(columnValue(facts, 'amount', { amount: value }), '')
    assert.equal(columnValue(inventory, 'quantity', { quantity: value }), '')
  }
  for (const value of [0, '0', -12.5, '-12.5']) {
    assert.equal(columnValue(facts, 'amount', { amount: value }), value)
    assert.equal(columnValue(inventory, 'quantity', { quantity: value }), value)
  }
  const allocation = modules.financePresentation.paymentAllocationExportValue({ allocations: [{ finance_fact_no: 'F-1', amount: 0, currency: 'CNY' }] })
  assert.equal(allocation, 'F-1 / 0 CNY / 已过账')
  assert.equal(columnValue(inventory, 'product_sku_id', { subject_type: 'PRODUCT' }), '未分规格')
})

test('quality exports skip absent compound parts while preserving zero and warnings for incomplete data', () => {
  const columns = modules.quality.buildQualityInspectionExportColumns({})
  const stage = { inspection_type: 'PRODUCTION_STAGE', source_type: 'PRODUCTION_WIP', product_name: '测试产品', production_order_no: 'MO-1', batch_quantity: 0 }
  assert.equal(columnValue(columns, 'subject_type', stage), '测试产品')
  assert.equal(columnValue(columns, 'warehouse_id', stage), '')
  assert.equal(columnValue(columns, 'inventory_lot_id', stage), '')
  assert.doesNotMatch(columnValue(columns, 'inspection_type', stage), /—|生产工序：|质量关口：/u)
  assert.equal(columnValue(columns, 'defect_rate_percent', { defect_rate_operator: 'APPROX', defect_rate_percent: 0 }), '0%')
  assert.equal(columnValue(columns, 'defect_rate_percent', { defect_rate_percent: '20' }), '比例待核对')
  assert.equal(columnValue(columns, 'decision_note', { decision_note: '-' }), '-')
})

test('receivables and payables use the returned outstanding amount and distinguish blank from settled', () => {
  for (const type of ['RECEIVABLE', 'PAYABLE']) {
    const columns = modules.facts.buildOperationalFactColumns('finance', type)
    const outstanding = columns.find((column) => column.dataIndex === 'outstanding_amount')
    const row = { amount: '1200', outstanding_amount: '275.50' }
    assert.equal(outstanding.render(row.outstanding_amount), '275.5')
    assert.equal(outstanding.render('0'), '0')
    assert.equal(outstanding.render(undefined), '—')
    assert.equal(columnValue(columns, 'outstanding_amount', row), '275.50')
    assert.equal(columnValue(columns, 'outstanding_amount', { amount: '1200' }), '')
    assert.ok(outstanding.sorter({ outstanding_amount: '10.01' }, { outstanding_amount: '9.99' }) > 0)
  }
  for (const type of ['INVOICE', 'RECONCILIATION']) {
    assert.ok(!modules.facts.buildOperationalFactColumns('finance', type).some((column) => column.dataIndex === 'outstanding_amount'))
  }
})

test('the quality list keeps stock batches and production batches on their own references', () => {
  const options = { lotNumbers: new Map([[31, 'LOT 31'], [11, 'LOT 42']]) }
  const columns = modules.quality.buildQualityInspectionDataColumns(options)
  const exported = modules.quality.buildQualityInspectionExportColumns(options)
  const batch = columns.find((column) => column.dataIndex === 'inventory_lot_id')
  const inspector = columns.find((column) => column.dataIndex === 'inspector_id')
  const incoming = { inspection_type: 'INCOMING', inventory_lot_id: 31, inspector_name: '质检甲' }
  const production = { inspection_type: 'PRODUCTION_STAGE', inventory_lot_id: 31, wip_batch_no: 'WIP-12' }
  assert.equal(batch.render(31, incoming), 'LOT 31')
  assert.equal(batch.sortValue(incoming), 'LOT 31')
  assert.ok(batch.sorter(incoming, { inventory_lot_id: 11 }) < 0)
  assert.equal(resolveBusinessDetailCopyText(batch, incoming), 'LOT 31')
  assert.equal(columnValue(exported, 'inventory_lot_id', incoming), 'LOT 31')
  assert.equal(columnValue(exported, 'inventory_lot_id', production), 'WIP-12')
  assert.equal(columnValue(exported, 'inventory_lot_id', { inventory_lot_id: 15, lot_no: '外页 15' }), '外页 15')
  assert.equal(columnValue(exported, 'inventory_lot_id', { inventory_lot_id: 404 }), '')
  assert.equal(batch.render(31, production), 'WIP-12')
  assert.equal(batch.render(31, { ...production, wip_batch_no: '' }), '—')
  assert.equal(inspector.render(undefined, incoming), '质检甲')
  assert.equal(inspector.render(undefined, { created_by: 1 }), '—')
})

test('Excel output keeps the header and column positions when all optional purchase fields are blank', async () => {
  const columns = modules.purchase.buildPurchaseOrderColumns({ resolveSupplierName: resolver })
  const keys = ['purchase_order_no', 'expected_arrival_date', 'supplier_confirmed_arrival_date', 'payment_condition', 'invoice_preference', 'delivery_address']
  const row = { purchase_order_no: 'PO-EMPTY', invoice_required: false }
  const values = keys.map((key) => columnValue(columns, key, row))
  const blob = await businessWorkbookBlob([{ name: '筛选结果', headers: keys, rows: [values] }])
  const { sheets: [sheet] } = await readXlsxWorkbook(await blob.arrayBuffer(), { literalOnly: true })
  assert.deepEqual(sheet.rows[0].values, keys)
  assert.deepEqual(keys.map((_, index) => sheet.rows[1].values[index] ?? ''), ['PO-EMPTY', '', '', '', '不需要发票', ''])
})

test('库存与收付款切换范围只改列名，不改变服务端排序使用的字段', () => {
  for (const view of ['lots', 'txns', 'balances']) {
    for (const [type, title] of [['', '存货'], ['MATERIAL', '材料'], ['PRODUCT', '产品']]) {
      const column = inventoryColumns(view, type).find((item) => item.dataIndex === 'subject_id')
      assert.equal(column.title, title)
      assert.equal(column.exportTitle || column.title, title)
    }
  }
  for (const [direction, title] of [['', '可用余额'], ['RECEIPT', '待抵扣余额'], ['DISBURSEMENT', '可退余额']]) {
    const column = financeColumns(direction).find((item) => item.dataIndex === 'available_amount')
    assert.equal(column.title, title)
    assert.equal(column.exportTitle || column.title, title)
  }
})

test('生产与委外拆出单位，保持原位置键和数量精度', () => {
  for (const [view, index] of [['production', 3], ['outsourcing', 4]]) {
    const columns = modules.facts.buildOperationalFactColumns(view)
    const keys = columns.map(getModuleColumnKey)
    const row = { warehouse_name: '成品仓', lot_no: 'L 88', unit_name: '件', quantity: '0.000001' }
    assert.equal(columns[index].title, view === 'production' ? '作业对象' : '加工对象')
    assert.equal(keys[index], `__column__${index}`)
    assert.equal(columns[index + 1].title, '仓库与批次')
    assert.equal(columns[index + 1].exportValue(row), '成品仓 L 88')
    assert.equal(columns[index + 1].sortValue(row), '成品仓 L 88')
    assert.equal(columnValue(columns, 'quantity', row), '0.000001')
    assert.equal(columnValue(columns, 'unit', row), '件')
    assert.equal(keys[columns.findIndex((c) => c.title === '来源')], `__column__${index + 3}`)
    assert.equal(keys[columns.findIndex((c) => c.title === '日期')], `__column__${index + 4}`)
    const order = buildModuleColumnOrder(columns)
    assert.equal(order[order.indexOf('quantity') + 1], 'unit')
  }
  for (const [type, title] of [['MATERIAL_ISSUE', '材料'], ['MATERIAL_RETURN', '材料'], ['FINISHED_GOODS_RECEIPT', '产品'], ['REWORK', '产品']]) {
    assert.equal(modules.facts.buildOperationalFactColumns('production', type)[3].exportTitle, title)
  }
})

test('业务事实状态按中文展示文字排序和导出，缺值留空', () => {
  // 出货使用独立单据列，只有实际发货后才显示已出货。
  assert.deepEqual(modules.facts.buildOperationalFactColumns('shipments'), [])
  const shipments = modules.shipment.buildShipmentColumns({ salesOrdersByID: new Map() })
  const shipmentStatus = shipments.find((item) => item.dataIndex === 'status')
  assert.equal(shipmentStatus.align, 'center')
  assert.equal(shipmentStatus.exportValue({}), '')
  assert.equal(shipmentStatus.exportValue({ status: 'SHIPPED' }), '已出货')
  assert.equal(shipmentStatus.sortValue({ status: 'DRAFT' }), '草稿')
  assert.equal(columnValue(shipments, 'item_count', { items: [{}, {}] }), 2)
  assert.equal(columnValue(shipments, 'item_count'), 0)
  for (const view of ['finance', 'production', 'outsourcing', 'reservations']) {
    const status = modules.facts.buildOperationalFactColumns(view).find((item) => item.dataIndex === 'status')
    assert.equal(status.align, 'center')
    assert.equal(status.exportValue({}), '')
    assert.equal(status.exportValue({ status: 'POSTED' }), '已过账')
    assert.equal(status.sortValue({ status: 'DRAFT' }), '草稿')
  }
  const reservations = modules.facts.buildOperationalFactColumns('reservations')
  const product = reservations.find((item) => item.title === '产品与规格')
  assert.equal(product.align, 'left')
  assert.equal(resolveBusinessDetailCopyText(product, { product_code: 'P1', product_sku_code: 'SKU1' }), 'P1\nSKU1')
})

test('产品与来源先按展示身份排序，仅同名时用内部编号区分', () => {
  const productOptions = ['Z', 'A', 'A'].map((label, i) => ({ value: i + 1, label }))
  const salesOrdersByID = new Map([[1, { order_no: 'Z' }], [2, { customer_order_no: 'A' }], [3, { order_no: 'A' }]])
  for (const [columns, field] of [
    [modules.master.buildMasterDataRecordColumns({ type: 'product_skus', productOptions }), 'product_id'],
    [modules.bom.buildBOMVersionColumns({ productOptions }), 'product_id'],
    [modules.shipment.buildShipmentColumns({ salesOrdersByID }), 'sales_order_id'],
  ]) {
    const column = columns.find((item) => item.dataIndex === field)
    const rows = [3, 1, 2].map((id) => ({ [field]: id }))
    assert.deepEqual(rows.sort(column.sorter).map((row) => row[field]), [2, 3, 1])
    assert.equal(column.align, 'left')
  }
})

test('供应商付款周期 0 天有效，升降序缺值均排最后', () => {
  const columns = modules.master.buildMasterDataRecordColumns({ type: 'suppliers' })
  const column = columns.find((item) => item.dataIndex === 'default_payment_term_days')
  for (const order of ['ascend', 'descend']) {
    const rows = [undefined, 30, null, 0, ' ', '0'].map((value) => ({ default_payment_term_days: value }))
    const sign = order === 'descend' ? -1 : 1
    rows.sort((a, b) => sign * column.sorter(a, b, order))
    assert.deepEqual(rows.map((row) => row.default_payment_term_days),
      [...(sign === 1 ? [0, '0', 30] : [30, 0, '0']), undefined, null, ' '])
  }
})

test('上游单号和关联菜单分层，空权限和无下游视图没有占位项', () => {
  const menu = (activeKey, factType, allowed = true) => modules.facts.buildOperationalFactRelatedMenuItems({
    activeKey, factType, canOpenInventory: allowed, canOpenPayments: allowed,
  }).map((item) => item.key)
  for (const key of ['production', 'outsourcing']) assert.deepEqual(menu(key), ['inventory'])
  for (const type of ['RECEIVABLE', 'PAYABLE']) {
    assert.deepEqual(menu('finance', type), ['payments'])
    assert.deepEqual(menu('finance', type, false), [])
  }
  assert.deepEqual(menu('production', '', false), [])
  assert.deepEqual(menu('finance', 'INVOICE'), [])
  assert.deepEqual(menu('finance', 'RECONCILIATION'), [])
  assert.deepEqual(menu('reservations'), [])
  const order = modules.facts.buildOperationalFactColumns('reservations').find((column) => column.title === '销售订单')
  const row = { sales_order_no: 'SO-71', sales_order_id: 71 }
  assert.equal(order.render(null, row).props.id, 71)
  assert.equal(order.exportValue(row), 'SO-71')
  assert.equal(resolveBusinessDetailCopyText(order, row), 'SO-71')
})

test('退款、预收付和单笔核销按真实来源复制与导出，多笔核销不选第一笔', () => {
  const columns = financeColumns()
  const source = columns.find((item) => item.dataIndex === 'source_no')
  const original = columns.find((item) => item.dataIndex === 'refund_of_payment_no')
  const allocation = { finance_fact_id: 4, finance_fact_no: 'AR4', finance_fact_type: 'RECEIVABLE' }
  const refund = { kind: 'REFUND', refund_of_payment_id: 6, refund_of_payment_no: 'PAY6' }
  for (const [record, type, id, number] of [
    [refund, 'FINANCE_PAYMENT', 6, 'PAY6'],
    [{ kind: 'ADVANCE', source_type: 'sales_order', source_id: 7, source_no: 'SO7' }, 'sales_order', 7, 'SO7'],
    [{ kind: 'SETTLEMENT', allocations: [allocation] }, 'FINANCE_FACT', 4, 'AR4'],
  ]) {
    const rendered = source.render(null, record)
    assert.deepEqual([rendered.props.type, rendered.props.id], [type, id])
    assert.equal(source.exportValue(record), number)
    assert.equal(resolveBusinessDetailCopyText(source, record), number)
  }
  assert.equal(original.render('PAY6', refund).props.id, 6)
  assert.equal(resolveBusinessDetailCopyText(original, refund), 'PAY6')
  const many = { kind: 'SETTLEMENT', allocations: [allocation, allocation] }
  assert.equal(source.render(null, many), '2 笔核销记录')
  assert.equal(resolveBusinessDetailCopyText(source, many), '')
  assert.equal(source.exportValue(many), '2 笔核销记录')
})
