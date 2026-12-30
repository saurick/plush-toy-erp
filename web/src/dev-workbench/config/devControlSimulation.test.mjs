import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from '@babel/parser'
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

test('错误预设只恢复本行合法数量，待确认与保存回执均不能保留非法值', () => {
  const samples = initialSamples()
  const { items: [code, other], qty } = samples[form]
  for (const value of [-1, 0, null, NaN, Infinity, 33]) {
    const input = edit(samples, form, { qty: { ...qty, [code]: value } })
    const invalid = choose(input, form, '校验错误')
    assert.equal(edit(invalid, form, { state: '已保存' })[form].state, '校验错误')
    const request = { state: '已保存' }
    const waiting = edit(invalid, form, { state: '保存中', pending: request })
    assert.equal(reduceSamples(waiting, { type: 'complete', key: form, request })[form].state, '校验错误')
    for (const state of ['待确认', '已保存', '保存中']) {
      const next = choose(invalid, form, state)
      assert(validDraft(next[form]), `${value} → ${state}`)
      assert.equal(next[form].qty[code], value === 33 ? 33 : qty[code])
    }
    const removed = edit(invalid, form, { items: [other], qty: { ...qty, [other]: null } })
    assert.equal(choose(removed, form, '待确认')[form].qty[other], qty[other])
  }
})

test('所有可用材料带入后不补造选中项，移除后可以从原规格继续演示', () => {
  let samples = initialSamples()
  for (let i = 0; i < 3; i++) samples = add(reduceSamples(samples, { type: 'open' }))
  const { items } = samples[form]
  assert.equal(new Set(items).size, 5)
  const empty = choose(samples, picker, '已选中')
  assert.equal(empty[picker].state, '正常')
  assert.deepEqual(empty[picker].chosen, [])
  assert.equal(empty[picker].exhausted, true)
  assert.equal(add(empty), empty)
  const removed = edit(empty, form, { items: items.slice(1) })
  const next = choose(removed, picker, '已选中')
  assert.deepEqual(next[picker].chosen, [items[0]])
  assert(!next[picker].exhausted)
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

test('样例目录、渲染入口与状态模拟逐项对应，指南不参与模拟', () => {
  const source = readFileSync(new URL('../components/DevControlStandards.jsx', import.meta.url), 'utf8')
  const { program } = parse(source, { sourceType: 'module', plugins: ['jsx'] })
  const definitions = program.body.flatMap((node) => node.declarations ?? [])
  const value = (name) => definitions.find(({ id }) => id.name === name).init
  const topics = value('TOPICS').callee.object.elements.map((topic) =>
    topic.properties.find((prop) => prop.key?.name === 'key').value.value)
  const samples = value('SAMPLE_COMPONENTS').properties.map(({ key }) => key.name ?? key.value)
  assert.deepEqual(topics.sort(), samples.sort())
  assert.deepEqual([...Object.keys(localSimulationChecks), ...Object.keys(simulationTopics)].sort(), topics)
})

test('单项核对与流程演示互斥，播放限定于有时间进度的五项', () => {
  const keys = [...Object.keys(localSimulationChecks), ...Object.keys(simulationTopics)]
  assert.equal(new Set(keys).size, keys.length)
  for (const key of keys) assert.equal(hasSimulation(key), true)
  assert.deepEqual(keys.filter(canPlaySimulation).sort(), ['attachment-upload', form, picker, 'table', task])
  for (const [key, check] of Object.entries(localSimulationChecks)) {
    assert(check.trim(), key)
  }
  for (const key of ['input', 'actions', 'app-modal', 'pagination', 'empty', 'date', 'tabs', 'business-card']) {
    assert(localSimulationChecks[key], key)
  }
  for (const key of ['components', 'toString']) {
    assert.equal(hasSimulation(key), false)
    assert.equal(canPlaySimulation(key), false)
  }
})
