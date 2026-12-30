import assert from 'node:assert/strict'
import test from 'node:test'
import {
  canReviewCosts,
  costMarginGroups,
  isFutureCostMonth,
  costInput,
  costStatus,
  loadMonthlyReviews,
  matchingCostReceipt,
  savedCostFields,
  trialFromCost,
  costTrialReviewState,
  updateCostTrial,
  versionImpact,
} from './productionCost.mjs'

test('已有新版时先带回新版，同时保留来源变化的重核提示', () => {
  const current = { latestRevision: 3, costReceipt: { revision: 3 } }
  assert.deepEqual(costTrialReviewState(current), { newer: false, hint: '' })
  assert.match(costTrialReviewState({ ...current, sourceChanged: true }).hint, /来源已变化.*用料核对/u)
  const prior = { ...current, latestRevision: 4 }
  assert.match(costTrialReviewState(prior).hint, /带回第 4 版/u)
  assert.match(costTrialReviewState({ ...prior, sourceChanged: true }).hint, /来源已变化.*带回第 4 版.*用料核对/u)
})

test('未来月份按北京时间月初开放保存', () => {
  assert.equal(isFutureCostMonth('2027-01', new Date('2026-12-31T15:59:59Z')), true)
  assert.equal(isFutureCostMonth('2027-01', new Date('2026-12-31T16:00:00Z')), false)
})

test('试算只显示同工单、月份与版本的保存信息，当前保存或历史快照优先', () => {
  const saved = {
    production_order_id: 7,
    period: '2026-11',
    revision: 1,
    actor: '成本会计',
    saved_at: 1793761200,
    input: { labor: '145' },
  }
  const { costReceipt } = savedCostFields(saved)
  const preview = { ...saved, actor: '', saved_at: 0 }
  assert.equal(matchingCostReceipt(preview, costReceipt), costReceipt)
  assert.equal(matchingCostReceipt(preview, null), null)
  for (const changed of [{ production_order_id: 8 }, { period: '2026-12' }, { revision: 2 }]) {
    assert.equal(matchingCostReceipt({ ...preview, ...changed }, costReceipt), null)
  }
  const next = { ...saved, revision: 2, actor: '复核人' }
  assert.equal(matchingCostReceipt(next, costReceipt), next)
})

test('完整 BOM 对照按部位比较，跨单位和换料保留增删，重复部位不丢失', () => {
  const line = {
    bom_header_id: 10,
    material_id: 5,
    unit_id: 7,
    material: '棉',
    position: '身体',
    quantity: '0.2',
    loss_rate: '0.01',
    required: '2.02',
  }
  const lines = [
    line,
    { ...line, position: '头部' },
    { ...line, bom_header_id: 11, quantity: '0.21', required: '2.13' },
    { ...line, bom_header_id: 11, material_id: 8 },
    { ...line, bom_header_id: 11, unit_id: 3 },
  ]
  const result = versionImpact({ lines }, 10, 11)
  assert.deepEqual(
    result.map((x) => x.change),
    ['变更', '移除', '新增', '新增']
  )
  assert.deepEqual(
    result.map((x) => x.difference),
    ['+0.11', '−2.02', '+2.02', '+2.02']
  )
  assert.equal(versionImpact({ lines: [line, line] }, 10, 10)[0].a, '4.04')
  assert.throws(() => versionImpact({ lines }, 10, 20))
})

test('成本记录带回不重复扣退料，区分零、缺失和暂估', () => {
  const record = {
    production_order_id: 1,
    order_no: 'MO',
    period: '2026-08',
    revision: 1,
    products: [{ product: '熊' }],
    opening: '0',
    material: '8',
    outsourced: '0',
    finished: '8',
    input: {
      closing: '0',
      labor: '0',
      overhead: '0',
      plan: '9',
      notes: { a: '复核' },
    },
    problems: [],
  }
  const trial = trialFromCost(record)
  assert.deepEqual(trial.costReceipt, savedCostFields(record).costReceipt)
  assert.equal(trial.amounts.returned, '0')
  assert.equal(trial.amounts.issued, '8')
  assert.equal(costInput(trial).closing, '0')
  assert.equal(costInput(trial).notes.a, '复核')
  assert.equal(costStatus(record), '已核对')
  assert.equal(costStatus(record, { preview: true }), '试算结果')
  assert.equal(costStatus({ ...record, estimated: true }, { preview: true }), '含暂估')
  assert.equal(costStatus({ ...record, problems: ['未核价格'] }, { preview: true }), '待核')
  assert.equal(costStatus({ ...record, estimated: true }), '含暂估')
  assert.equal(costStatus({ ...record, finished: null }), '待核')
  assert.equal(trialFromCost({ ...record, material: null }).amounts.issued, '')
})

test('仅报表和计划读取权不能读取价格和毛利', () => {
  const actions = ['finance.report.read', 'pmc.plan.read']
  const profile = { permissions: actions, effective_session: { actions } }
  assert.equal(canReviewCosts(profile), false)
  actions.push(
    'production.fact.read',
    'warehouse.inventory.read',
    'field.sales_commercial.read',
    'field.procurement_commercial.read',
    'field.finance_settlement.read',
    'sales_order.read',
    'sales_order_item.read',
    'shipment.read',
    'purchase.receipt.read',
    'purchase.order.read',
    'outsourcing.order.read',
    'outsourcing.fact.read'
  )
  assert.equal(canReviewCosts(profile), true)
})

test('重新应用工单费用仅覆盖变更字段，保留已核对实耗、分摊和未编辑的费用', () => {
  const original = {
    id: 7,
    amounts: { labor: '100', overhead: '30', ending: '0' },
    references: { labor: '计时表', overhead: '费用明细' },
    costInput: {
      labor: '100',
      labor_source: '计时表',
      overhead: '32',
      closing: '0',
      materials: { cloth: { remaining: '4' } },
      allocation: { 1: '8' },
    },
  }
  const next = {
    ...original,
    amounts: { ...original.amounts, labor: '145' },
    references: { ...original.references, labor: '' },
  }
  assert.equal(updateCostTrial(original, original), original)
  assert.deepEqual(updateCostTrial(original, next).costInput, {
    ...original.costInput,
    labor: '145',
    labor_source: '',
  })
  assert.equal(original.costInput.labor, '100')
  assert.equal(updateCostTrial({ ...original, costInput: undefined }, next), next)
})

test('核对快照按分显示大额和负差额，区分暂估、未填计划与待核，修改后回到手填试算', () => {
  const record = {
    production_order_id: 1,
    order_no: 'MO-1',
    period: '2026-11',
    revision: 2,
    products: [],
    total: '99999999999999.990000',
    finished: '99999999999999.980000',
    variance: '-0.010000',
    input: { closing: '0.010000', labor: '1.000000' },
    problems: [],
    estimated: true,
  }
  const trial = trialFromCost(record)
  assert.deepEqual(trial.savedResult, {
    total: 9999999999999999n,
    ending: 1n,
    finished: 9999999999999998n,
    variance: -1n,
    status: '含暂估',
    ready: true,
    errors: {},
  })
  assert.equal(trial.amounts.labor, '1')
  assert.equal(trial.costInput.labor, '1.000000')
  const edited = updateCostTrial(trial, { ...trial, amounts: { ...trial.amounts, labor: '3' } })
  assert.equal(edited.savedResult, undefined)
  assert.equal(edited.costInput.labor, '3')
  const noPlan = trialFromCost({ ...record, variance: null, estimated: false })
  assert.equal(noPlan.savedResult.status, '已核对')
  assert.equal(noPlan.savedResult.variance, null)
  const pending = trialFromCost({ ...record, problems: ['余料待核'] })
  assert.equal(pending.savedResult.ready, false)
  assert.equal(pending.savedResult.status, '待核')
})

test('核对清单续页去掉交叠游标和旧版本，续页失败不能把部分工单当成完整清单', async () => {
  const month = '2026-11'
  const { signal } = new AbortController()
  const rows = Array.from({ length: 25 }, (_, i) => ({
    period: month,
    production_order_id: 1,
    order_no: 'MO-1',
    revision: 26 - i,
    cursor: 50 - i,
    input: { closing: '0' },
    products: [],
    problems: [],
    total: '0',
    finished: '0',
  }))
  const calls = []
  const trials = await loadMonthlyReviews(month, async (params, options) => {
    assert.equal(options.signal, signal)
    calls.push(params)
    if (!params.before) return rows
    return [rows.at(-1), { ...rows[0], revision: 1, cursor: 25 },
      { ...rows[0], production_order_id: 2, cursor: 24, problems: ['缺价'], finished: null }]
  }, signal)
  assert.deepEqual(calls, [{ period: month }, { period: month, before: 26 }])
  assert.deepEqual(trials.map((item) => [item.id, item.costReceipt.revision, item.savedResult.ready]), [
    [1, 26, true], [2, 26, false],
  ])
  await assert.rejects(loadMonthlyReviews(month, async ({ before }) => {
    if (before) throw new Error('读取失败')
    return rows
  }, signal), /读取失败/u)
})

test('订单和产品汇总只取已归属实发成本，来源变化使同组待核', () => {
  const trial = (id, sale, product) => ({
    id,
    orderNo: `MO-${id}`,
    savedResult: { ready: true, status: '已核对' },
    products: [{ product_id: product, sku: 'S', sale, revenue: '120', shipped_cost: '79.99', margin: '40.01' }],
  })
  const a = trial(1, 'SO-1', 2)
  const b = trial(2, 'SO-1', 3)
  const c = trial(3, 'SO-2', 2)
  assert.deepEqual(costMarginGroups([a, b, c], false).map((g) => g.margin), [8002n, 4001n])
  assert.deepEqual(costMarginGroups([a, b, c], true).map((g) => g.cost), [15998n, 7999n])
  b.sourceChanged = true
  assert.equal(costMarginGroups([a, b], false)[0].margin, null)
  assert.equal(costStatus({ finished: '20', problems: [], source_changed: true }), '待核')
})

test('单独改变毛向、片数或部位备注也显示 BOM 变更', () => {
  const part = { bom_header_id: 1, unit_id: 2, material_id: 3, quantity: '1', loss_rate: '0', required: '100' }
  for (const field of ['hair_direction', 'piece_count', 'note']) {
    const [row] = versionImpact({ lines: [part, { ...part, bom_header_id: 2, [field]: '2' }] }, 1, 2)
    assert.equal(row.change, '变更')
    assert.equal(row.a, row.b)
  }
})

test('按保存版本的计划和净入库判断生产进度，零在制不补完工', () => {
  const line = (quantity) => ({ planned_quantity: '100', quantity })
  const progress = (products, changes = {}) => trialFromCost({
    products,
    finished: '0',
    input: { closing: '0' },
    problems: [],
    ...changes,
  }).progress
  assert.equal(progress([line('0')]), 'not-completed')
  assert.equal(progress([line('10')]), 'partial')
  assert.equal(progress([line('100'), line('0')]), 'partial')
  assert.equal(progress([line('100.000000')]), 'completed')
  assert.equal(progress([line('100')], { problems: ['缺价'] }), '')
  assert.equal(progress([{ quantity: '100' }]), '')
  assert.equal(progress([]), '')
  assert.equal(progress([line('100')], { source_changed: true }), '')
})

test('订单和产品毛利逐组平衡，历史工单行不与产品标识碰撞', () => {
  const saved = ['10.01', '10.00', '10.02'].map((revenue, i) => ({
    id: i + 1,
    orderNo: `MO-${i}`,
    savedResult: { ready: true, status: '已核对' },
    products: [{
      product_id: 4,
      product_sku_id: 1,
      line: 1,
      sale: i < 2 ? 'SO-1' : 'SO-2',
      revenue,
      shipped_cost: '10.01',
      margin: ['0', '-0.01', '0.01'][i],
    }],
  }))
  assert.deepEqual(costMarginGroups(saved, false).map((g) => g.margin), [-1n, 1n])
  for (const group of [...costMarginGroups(saved, false), ...costMarginGroups(saved, true)]) {
    assert.equal(group.revenue - group.cost, group.margin)
  }
  saved.push({ ...saved[0], id: 4, products: [{ line: 1, revenue: '10.005', shipped_cost: '10.01', margin: '-0.01' }] })
  const groups = costMarginGroups(saved, true)
  assert.equal(groups.length, 2)
  assert.equal(groups[0].margin, 0n)
  assert.equal(groups[1].margin, null)
})
