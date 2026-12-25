import assert from 'node:assert/strict'
import test from 'node:test'
import {
  canPlaySimulation,
  filterMaterials,
  hasSimulation,
  localSimulationChecks,
  initialSamples,
  reduceSamples,
  simulationTopics,
  validDraft,
} from './devControlSimulation.mjs'

const form = 'business-form'
const picker = 'source-picker'
const task = 'task-steps'
const choose = (samples, key, state) => reduceSamples(samples, { key, type: 'scene', state })
const edit = (samples, key, changes) => reduceSamples(samples, { key, type: 'change', changes })
const add = (samples) => reduceSamples(samples, { type: 'add' })

test('四类组件的 26 个状态可以直达，每段播放都只使用本组件的状态', () => {
  assert.equal(Object.values(simulationTopics).flatMap(({ states }) => states).length, 26)
  for (const [key, { states, flow }] of Object.entries(simulationTopics)) {
    assert.equal(new Set(states).size, states.length)
    for (const state of states) assert.equal(choose(initialSamples(), key, state)[key].state, state)
    for (const state of flow) assert(states.includes(state), state)
  }
})

test('选料只带入在用且未添加的材料，错开同名规格，重选恢复默认数量', () => {
  const samples = initialSamples()
  const [active, inactive] = filterMaterials('深蓝织带')
  assert.equal(inactive.inactive, true)
  const chosen = [inactive.code, active.code, active.code, ...samples[form].items]
  const selected = edit(samples, picker, { chosen })
  const result = add(selected)
  assert.deepEqual(result[form].items, [...samples[form].items, active.code])
  assert.equal(result[form].added, 1)
  assert.equal(result[picker].chosen.length, 0)
  assert.deepEqual(result[task], samples[task])
  const removed = edit(result, form, { items: samples[form].items, qty: { ...result[form].qty, [active.code]: 4 } })
  const restored = add(reduceSamples(removed, { type: 'open' }))
  assert.equal(restored[form].qty[active.code], active.qty)
  assert.equal(filterMaterials('demo-006')[0].code, inactive.code)
  assert.deepEqual(filterMaterials('黑色灯芯绒'), [])
})

test('模拟只读、等待回执和读取失败期间禁止带入', () => {
  for (const state of ['只读', '保存中', '待确认']) {
    const samples = choose(initialSamples(), form, state)
    assert.equal(add(samples), samples)
  }
  for (const state of ['加载中', '读取失败']) {
    const samples = edit(initialSamples(), picker, { state })
    assert.equal(add(samples), samples)
  }
})

test('校验与恢复保留手工数量，空名称、日期、空行和非正数不能保存', () => {
  const samples = initialSamples()
  const draft = samples[form]
  const [code] = draft.items
  for (const bad of [
    { name: '  ' },
    { date: '' },
    { items: [] },
    ...[0, null, -1, Infinity].map((n) => ({ qty: { ...draft.qty, [code]: n } })),
  ]) {
    assert.equal(validDraft({ ...draft, ...bad }), false)
  }
  const changed = edit(samples, form, { qty: { ...draft.qty, [code]: 33 } })
  const invalid = choose(changed, form, '校验错误')
  assert.equal(validDraft(invalid[form]), false)
  const fixed = choose(invalid, form, '编辑中')
  assert.equal(fixed[form].qty[code], 33)
  assert.equal(validDraft(fixed[form]), true)
})

test('跨页签返回回执只更新原样例，切换场景后不应用迟到结果', () => {
  const request = { state: '已保存' }
  const samples = edit(initialSamples(), form, { state: '保存中', pending: request })
  const table = edit(samples, 'table', { selected: ['DEMO-001'], sort: 'ascend', query: '棉' })
  const failed = choose(table, 'table', '刷新失败')
  assert.deepEqual(failed.table.selected, ['DEMO-001'])
  assert.equal(failed.table.sort, 'ascend')
  assert.equal(failed.table.query, '棉')
  const reply = { key: form, type: 'complete', request }
  assert.equal(reduceSamples(failed, reply)[form].state, '已保存')
  const switched = choose(failed, form, '只读')
  assert.equal(reduceSamples(switched, reply), switched)
  const reset = initialSamples()
  assert.equal(reduceSamples(reset, reply), reset)
  assert.deepEqual(choose(table, 'table', '无权限').table.selected, [])
})

test('统一样例模式只为有场景的组件提供，播放限定于有时间进度的五项', () => {
  const keys = [...Object.keys(localSimulationChecks), ...Object.keys(simulationTopics)]
  assert.equal(new Set(keys).size, keys.length)
  for (const key of keys) assert.equal(hasSimulation(key), true)
  assert.deepEqual(keys.filter(canPlaySimulation).sort(), ['attachment-upload', form, picker, 'table', task])
  for (const key of ['input', 'actions', 'app-modal', 'pagination', 'empty', 'date', 'tabs']) {
    assert(localSimulationChecks[key], key)
  }
  for (const key of ['help', 'components', 'toString']) {
    assert.equal(hasSimulation(key), false)
    assert.equal(canPlaySimulation(key), false)
  }
})
