import assert from 'node:assert/strict'
import test from 'node:test'
import { createSalesOrderWorkbook } from '../../../scripts/style-l1/salesOrderImportWorkbookFixture.mjs'
import { businessWorkbookBlob } from './businessWorkbook.mjs'
import {
  masterImportFields,
  masterTemplate,
  readMasterRows,
  previewMasterRows,
  createMasterRows,
} from './masterDataWorkbook.mjs'

async function preview(type, rows, existing = [], refs = []) {
  const columns = masterImportFields(type)
  const blob = await businessWorkbookBlob([
    { name: '资料', headers: masterTemplate(columns), rows },
  ])
  return previewMasterRows(
    type,
    columns,
    await readMasterRows(await blob.arrayBuffer(), columns),
    existing,
    refs
  )
}

test('同一模板读写保留文本、前导零及零天，付款条件成对，停用编号不可覆盖', async () => {
  const rows = await preview(
    'customers',
    [
      ['001', 'Ａ  B', '', '月结', 0],
      ['002', '乙', '', '月结'],
      ['003', '丙', '', '', 0],
      ['old', '已停用'],
      ['Aa', '重复'],
      ['aa', '重复'],
      [17, '丢失前导零'],
    ],
    [{ code: 'OLD', is_active: false }]
  )
  assert.deepEqual(rows[0].params, {
    code: '001',
    name: 'Ａ  B',
    default_payment_method: '月结',
    default_payment_term_days: 0,
  })
  assert.equal(rows[1].rowNumber, 3)
  assert.ok(rows.slice(1).every((row) => row.params === null && row.issue))
  assert.match(rows[3].issue, /已存在/u)
  assert.match(rows[4].issue, /重复/u)
  assert.match(rows[6].issue, /文本/u)
  const [a, b] = await preview('suppliers', [
    ['S', '甲', '', '', '', 0],
    ['T', '乙'],
  ])
  assert.equal(a.params.default_payment_term_days, 0)
  assert.equal(b.params, null)
})

test('材料库存类别、单位和 SKU 产品只用启用且唯一的关联编号', async () => {
  const refs = [
    { id: 9, code: 'M', is_active: true },
    { id: 10, code: 'X', is_active: false },
  ]
  const materials = await preview(
    'materials',
    [
      ['a', '布', 'M', '主料'],
      ['b', '布', 'M', '待分类'],
      ['c', '布', 'X', '主料'],
    ],
    [],
    refs
  )
  assert.deepEqual(materials[0].params, {
    code: 'a',
    name: '布',
    stock_category: 'MAIN',
    default_unit_id: 9,
  })
  assert.equal(materials[1].params, null)
  assert.equal(materials[2].params, null)
  const [product] = await preview(
    'products',
    [['01', '犬', 'M', '009']],
    [],
    refs
  )
  assert.equal(product.params.style_no, '009')
  const [sku] = await preview(
    'product_skus',
    [['001', '大号', 'M', '白']],
    [],
    refs
  )
  assert.deepEqual(sku.params, {
    sku_code: '001',
    sku_name: '大号',
    product_id: 9,
    color: '白',
    unit_net_weight_g: null,
  })
  const [ambiguous] = await preview(
    'product_skus',
    [['001', '大号', 'M']],
    [],
    [...refs, ...refs]
  )
  assert.equal(ambiguous.params, null)
})

test('拒绝串用模板、多表、超量与不可见必填字段', async () => {
  const customer = masterImportFields('customers')
  const formula = createSalesOrderWorkbook({ sheets: [{
    name: '客户',
    rows: [masterTemplate(customer), ['001', { formula: '1+1', value: '2' }]],
  }] })
  await assert.rejects(readMasterRows(formula, customer), /第 2 行含公式/u)
  const sheet = {
    name: '客户',
    headers: masterTemplate(customer),
    rows: [['A', '样例']],
  }
  const file = async (sheets) =>
    (await businessWorkbookBlob(sheets)).arrayBuffer()
  await assert.rejects(
    readMasterRows(await file([sheet]), masterImportFields('products')),
    /表头/u
  )
  await assert.rejects(
    readMasterRows(await file([sheet, { ...sheet, name: '副本' }]), customer),
    /一张/u
  )
  await assert.rejects(
    preview('customers', Array(201).fill(['X', 'Y'])),
    /200/u
  )
  const profile = {
    effective_session: {
      field_policies: {
        'customers.default': { customer_code: { visible: false } },
      },
    },
  }
  assert.equal(masterImportFields('customers', profile).length, 0)
  assert.equal(masterImportFields('processes').length, 0)
})

test('逐行新增遇失败或回执不符即停，不重放已保存、无效或未授权的行', async () => {
  const rows = await preview('customers', [
    ['A', '甲'],
    ['', '错'],
    ['B', '乙'],
    ['C', '丙'],
  ])
  const calls = []
  const report = (index, result) => {
    rows[index].result = result
  }
  await createMasterRows(
    rows,
    async (params) => {
      calls.push(params.code)
      if (params.code === 'B') throw new Error()
      return { id: 9, ...params }
    },
    () => true,
    report,
    () => '请核对'
  )
  assert.deepEqual(calls, ['A', 'B'])
  assert.deepEqual(rows[0].result, { status: 'created', message: '已新增' })
  assert.deepEqual(rows[2].result, { status: 'rejected', message: '本行请求未通过。返回说明为“请核对”' })
  assert.equal(rows[3].result, undefined)
  await createMasterRows(rows, assert.fail, () => false, report, assert.fail)
  await createMasterRows(
    rows,
    async (params) => {
      calls.push(params.code)
      return { id: 8, code: '其他' }
    },
    () => true,
    report,
    assert.fail
  )
  assert.deepEqual(calls, ['A', 'B', 'C'])
  assert.equal(rows[3].result.status, 'unconfirmed')
  assert.match(rows[3].result.message, /未确认/u)
})

test('服务端提示中的成功字样不参与导入计数，未收到回执不能当作拒绝', async () => {
  const rows = await preview('customers', [['A', '甲'], ['B', '乙']])
  const report = (index, result) => { rows[index].result = result }
  await createMasterRows(rows, async () => { throw new Error('已新增') }, () => true, report, (error) => error.message)
  assert.equal(rows[0].result.status, 'rejected')
  assert.equal(rows[1].result, undefined)
  await createMasterRows(rows, async () => { throw Object.assign(new Error(), { isNetworkError: true }) }, () => true, report, assert.fail)
  assert.equal(rows[1].result.status, 'unconfirmed')
  assert.equal(rows.filter((row) => row.result?.status === 'created').length, 0)
})
