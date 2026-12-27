import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { listProductChangeRecords } from './devProductCoreChangeApi.mjs'
import {
  applyProductChange,
  currentProductChangeDecision,
  filterProductChangeRecords,
  normalizeLegacyProductChange,
  productChangeHistory,
  productChangeDistribution,
  PRODUCT_CHANGE_AREAS,
  PRODUCT_CHANGE_TYPES,
} from './devProductCoreChangeRecords.mjs'

const first = '2026-11-01T01:00:00.000Z'
const second = '2026-11-02T01:00:00.000Z'
const third = '2026-11-03T01:00:00.000Z'
const fields = {
  title: '采购付款复核',
  area: 'finance',
  type: 'rule',
  summary: '提高复核准确性',
  source: '会议纪要的受控引用',
}
const initialDecision = {
  previousRule: '单人审批',
  rule: '不同账号复核',
  scope: '本版新提交单据',
  confirmation: '会议纪要中的确认',
  reason: '减少漏审',
  summary: fields.summary,
  boundary: '采购请款，出货流程按现行规则办理',
  exceptions: '在途仍按原规则',
  acceptance: '同账号复核时显示拦截',
  effectiveOn: '2026-11-05',
  diagram: '/__dev/flow-explorer',
  attachments: 'https://example.com/evidence',
}

function createRecord(values = fields, id = 1) {
  return { ...applyProductChange(undefined, { action: 'create', values }, first), id }
}

function decide(record, values, at) {
  return applyProductChange(record, { action: 'decide', revision: record.events.length, values }, at)
}

test('create starts pending and only a recorded decision can confirm it', () => {
  const record = createRecord({ ...fields, status: 'confirmed' })
  assert.equal(record.status, 'pending')
  assert.throws(() => applyProductChange(record, {
    action: 'correct', revision: 1, values: { ...record, status: 'confirmed' },
  }, second), { code: 'invalid' })
  assert.throws(() => decide(record, { ...initialDecision, confirmation: '  ' }, second), { code: 'invalid' })
  assert.equal(record.events.length, 1)
})

test('多行字段按共享输入框的字符数保存，超限拒绝，单行上限保持不变', () => {
  const record = createRecord()
  for (const field of ['summary', 'boundary', 'acceptance', 'exceptions', 'previousRule', 'rule', 'scope', 'attachments']) {
    const prefix = field === 'attachments' ? 'https://example.com/' : ''
    const limit = field === 'attachments' ? 4800 : 1200
    const value = prefix + '🧸'.repeat(limit - prefix.length)
    const values = { ...initialDecision, [field]: value }
    assert.equal(currentProductChangeDecision(decide(record, values, second))[field], value)
    assert.throws(() => decide(record, { ...values, [field]: `${value}字` }, second), { code: 'invalid' })
  }
  assert.throws(() => createRecord({ ...fields, title: '🧸'.repeat(61) }), { code: 'invalid' })
})

test('correction captures prior fields and preserves the confirmed decision', () => {
  const confirmed = decide(createRecord(), initialDecision, second)
  const corrected = applyProductChange(confirmed, {
    action: 'correct',
    revision: 2,
    values: { ...confirmed, summary: '补清复核职责', source: '', rule: '只改登记说明' },
  }, third)
  assert.deepEqual(currentProductChangeDecision(corrected), initialDecision)
  assert.deepEqual(corrected.events.slice(0, 2), confirmed.events)
  assert.deepEqual(corrected.events[2].changes, [
    { field: 'summary', before: fields.summary, after: '补清复核职责' },
    { field: 'source', before: fields.source, after: '' },
  ])
})

test('a new decision keeps the original evidence and derives the prior rule from history', () => {
  const confirmed = decide(createRecord(), initialDecision, second)
  const proposed = { ...initialDecision, previousRule: '表单旧值', rule: '按金额复核', scope: '次版新提交单据及其边界' }
  const revised = decide(confirmed, proposed, third)
  assert.deepEqual(revised.events[1].decision, initialDecision)
  assert.deepEqual(currentProductChangeDecision(revised), { ...proposed, previousRule: initialDecision.rule })
  assert.equal(revised.status, 'confirmed')
  assert.throws(() => decide(revised, proposed, third), { code: 'unchangedDecision' })
})

test('stale revisions fail before they can overwrite changes from another tab', () => {
  const confirmed = decide(createRecord(), initialDecision, second)
  assert.throws(() => applyProductChange(confirmed, {
    action: 'correct', revision: 1, values: { ...confirmed, title: '过期的标题' },
  }, third), { code: 'conflict' })
  assert.equal(confirmed.title, fields.title)
})

test('decision versions count confirmed decisions in order and retain older values after corrections', () => {
  const initial = decide(createRecord(), initialDecision, second)
  const corrected = applyProductChange(initial, {
    action: 'correct', revision: 2, values: { ...initial, title: '更新标题' },
  }, third)
  const revised = decide(corrected, { ...initialDecision, rule: '按金额复核' }, third)
  const history = productChangeHistory(revised)
  assert.deepEqual(history.map(({ type, sequence, decisionVersion }) => [type, sequence, decisionVersion]), [
    ['decided', 4, 2], ['corrected', 3, undefined], ['decided', 2, 1], ['created', 1, undefined],
  ])
  assert.equal(history[0].decision.previousRule, initialDecision.rule)
  assert.equal(history[2].decision.rule, initialDecision.rule)
  assert.equal(revised.events[1].decisionVersion, undefined)
})

test('分布使用筛选后的全部记录，空集不产生虚假占比', () => {
  const rows = ['finance', 'purchase', 'finance'].map((area, i) =>
    createRecord({ ...fields, area, type: i ? 'rule' : 'defect' }, i + 1))
  const areas = productChangeDistribution(rows, 'area', PRODUCT_CHANGE_AREAS)
  assert.deepEqual(areas.map(({ count, percent }) => [count, percent]), [[1, 100 / 3], [2, 200 / 3]])
  const filtered = filterProductChangeRecords(rows, { area: 'finance' })
  const types = productChangeDistribution(filtered, 'type', PRODUCT_CHANGE_TYPES)
  assert.deepEqual(types.map(({ label, percent }) => [label, percent]), [['规则变更', 50], ['缺陷修复', 50]])
  assert.deepEqual(productChangeDistribution([], 'area', PRODUCT_CHANGE_AREAS), [])
})

async function renderChanges(t, entry = '/__dev/product-core') {
  const ui = await createReactTestHarness(t)
  const { default: Changes } = await import('../pages/DevProductCoreChanges.jsx')
  const { DevWorkspaceNavigation } = await import('../components/DevPageNav.jsx')
  const { ERPThemeProvider } = await import('../../common/theme/erpTheme.jsx')
  await ui.render(h(
    MemoryRouter,
    { initialEntries: [entry], future: { v7_startTransition: true, v7_relativeSplatPath: true } },
    h(ERPThemeProvider, { browserStorageKey: 'changes-test' }, h(DevWorkspaceNavigation, null, h(Changes)))
  ))
  await ui.flush()
  return ui
}

test('恢复模块筛选但读取失败时不展示零占比分布，重试成功后恢复统计', async (t) => {
  const productChange = { filters: { area: 'finance' } }
  const state = { flowRestoreFrame: { sourceContext: { productChange } } }
  let failed = true
  t.mock.method(globalThis, 'fetch', async () => failed
    ? Response.json({}, { status: 503 })
    : Response.json({ records: [createRecord(fields, 1)] }))
  const ui = await renderChanges(t, { pathname: '/__dev/product-core', state })
  assert.match(ui.container.textContent, /暂时无法读取变更记录/u)
  assert.equal(ui.container.querySelectorAll('[data-notation="proportion"]').length, 0)
  failed = false
  const retry = [...ui.container.querySelectorAll('button')].find((button) => button.textContent.replace(/\s/gu, '') === '重试')
  await ui.act(() => retry.click())
  await ui.flush()
  assert.match(ui.container.querySelector('[data-notation="proportion"]').textContent, /1 · 100%/u)
})

test('分布快筛可叠加和分别取消，表格与占比同步恢复', async (t) => {
  const records = [
    createRecord({ ...fields, area: 'purchase' }, 1),
    createRecord({ ...fields, type: 'defect' }, 2),
    createRecord(fields, 3),
  ]
  t.mock.method(globalThis, 'fetch', async () => Response.json({ records }))
  const ui = await renderChanges(t)
  const rows = () => ui.container.querySelectorAll('tr[data-row-key]').length
  const bucket = (name) => [...ui.container.querySelectorAll('[data-notation="proportion"] button')]
    .find((button) => button.textContent.startsWith(name))
  const click = async (name) => {
    await ui.act(() => bucket(name).click())
    await ui.flush()
  }
  assert.equal(rows(), 3)
  assert.match(bucket('财务').textContent, /2 · 66.7%/u)
  await click('财务')
  assert.equal(rows(), 2)
  assert.equal(bucket('财务').getAttribute('aria-pressed'), 'true')
  assert.equal(bucket('缺陷修复').querySelector('rect:last-child').getAttribute('width'), '50%')
  await click('缺陷修复')
  assert.equal(rows(), 1)
  await click('缺陷修复')
  assert.equal(rows(), 2)
  await click('财务')
  assert.equal(rows(), 3)
})

test('filters combine module, type and status and can find a previous decision', () => {
  const confirmed = decide(createRecord(), initialDecision, second)
  const revised = decide(confirmed, { ...initialDecision, rule: '按金额复核' }, third)
  const other = createRecord({ ...fields, area: 'purchase', title: '采购部门待确认复核' }, 2)
  const records = [other, revised]
  assert.deepEqual(filterProductChangeRecords(records, {
    query: '采购 不同账号', area: 'finance', type: 'rule', status: 'confirmed',
  }), [revised])
  assert.deepEqual(filterProductChangeRecords(records, { query: '复核', area: 'quality' }), [])
  assert.deepEqual(filterProductChangeRecords(records), [revised, other])
})

test('draft corrections preserve the last confirmed acceptance and references', () => {
  const previous = decide(createRecord(), initialDecision, second)
  const draft = applyProductChange(previous, {
    action: 'correct',
    revision: 2,
    values: { ...previous, acceptance: '仅在达到金额边界时拦截', feature: '采购付款' },
  }, third)
  assert.equal(draft.status, 'pending')
  assert.equal(currentProductChangeDecision(draft).acceptance, initialDecision.acceptance)
  assert.deepEqual(filterProductChangeRecords([draft], { query: '采购付款', updatedFrom: '2026-11-02' }), [draft])
  assert.throws(() => decide(draft, { ...initialDecision, diagram: 'file:///example' }, third), { code: 'invalid' })
  assert.throws(() => decide(draft, { ...initialDecision, acceptance: ' ' }, third), { code: 'invalid' })
})

test('legacy normalization keeps decisions and their original contact times', () => {
  const oldDecision = {
    previousRule: initialDecision.previousRule,
    rule: initialDecision.rule,
    scope: initialDecision.scope,
    confirmation: initialDecision.confirmation,
    reason: initialDecision.reason,
  }
  const legacy = { id: 7, ...fields, status: 'confirmed', events: [{ type: 'created', at: first }, { type: 'decided', at: second, decision: oldDecision }] }
  assert.deepEqual(normalizeLegacyProductChange(legacy), legacy)
  const summary = '🧸'.repeat(1200)
  assert.equal(normalizeLegacyProductChange({ ...legacy, summary }).summary, summary)
  assert.throws(() => normalizeLegacyProductChange({ ...legacy, summary: `${summary}字` }), { code: 'legacyImport' })
  assert.throws(() => normalizeLegacyProductChange({
    ...legacy, events: [{ type: 'created', at: 'invalid time' }],
  }), { code: 'legacyImport' })
  assert.throws(() => normalizeLegacyProductChange({
    ...legacy, events: [...legacy.events, { type: 'corrected', at: third, changes: [null], note: '' }],
  }), { code: 'legacyImport' })
})

const decision = { effectiveOn: '2026-12-01', rule: '收货重试沿用原结果', scope: '待入库', boundary: '只查已质检行', acceptance: '核对库存流水' }
const record = {
  id: 17,
  area: 'purchase',
  title: '内部标题',
  status: 'confirmed',
  events: [{ type: 'created' }, { type: 'decided', decision }, { type: 'corrected' }],
}

test('只读现有变更，不尝试从浏览器迁入记录', async (t) => {
  const { signal } = new AbortController()
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/__dev/api/product-change-records')
    assert.equal(options.method || 'GET', 'GET')
    assert.equal(options.signal === signal, true)
    return { ok: true, json: async () => ({ records: [record] }) }
  })
  assert.deepEqual(await listProductChangeRecords(signal), [record])
  assert.equal(fetch.mock.calls.length, 1)
})
