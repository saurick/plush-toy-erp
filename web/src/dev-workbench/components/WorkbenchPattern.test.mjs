import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h, useState } from 'react'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'

test('主题目录换项时保持目录与触发按钮挂载', async (t) => {
  const harness = await createReactTestHarness(t)
  const { WorkbenchReading } = await import('./WorkbenchPattern.jsx')
  function Page() {
    const [value, setValue] = useState('one')
    return h(WorkbenchReading, { label: '阅读目录', items: [{ value: 'one', label: '主题一' }, { value: 'two', label: '主题二' }], value, onChange: setValue }, h('p', null, value))
  }
  await harness.render(h(Page))
  const catalog = harness.container.querySelector('nav')
  const next = catalog.querySelectorAll('button')[1]
  await harness.act(() => next.click())
  assert.equal(harness.container.querySelector('nav') === catalog, true)
  assert.equal(catalog.querySelectorAll('button')[1] === next, true)
  assert.equal(next.getAttribute('aria-pressed'), 'true')
  assert.equal(harness.container.querySelector('section').textContent, 'two')
})

test('分组或表格目录可直接切换相邻详情，收起不会卸载目录', async (t) => {
  const harness = await createReactTestHarness(t)
  const { WorkbenchReading } = await import('./WorkbenchPattern.jsx')
  function Page() {
    const [value, setValue] = useState(null)
    const catalog = h('table', null, h('tbody', null, ['one', 'two'].map((item) => h('tr', { key: item }, h('td', null, h('button', { onClick: () => setValue(item) }, item))))))
    return h(WorkbenchReading, { label: '接口目录', catalog, detailVisible: Boolean(value), detailLabel: '接口详情' }, h('h2', null, value), h('button', { onClick: () => setValue(null) }, '收起'))
  }
  await harness.render(h(Page))
  const table = harness.container.querySelector('table')
  const [first, second] = table.querySelectorAll('button')
  await harness.act(() => first.click())
  assert.equal(harness.container.querySelector('h2').textContent, 'one')
  await harness.act(() => second.click())
  assert.equal(harness.container.querySelector('h2').textContent, 'two')
  assert.equal(harness.container.querySelector('table') === table, true)
  assert.equal(harness.container.querySelectorAll('[role="dialog"]').length, 0)
  await harness.act(() => harness.container.querySelector('section button').click())
  assert.equal(harness.container.querySelector('table') === table, true)
  assert.equal(harness.container.querySelectorAll('section').length, 0)
})

test('独立操作与内容使用共享分区，嵌入工具栏不重复绘制背景', async (t) => {
  const harness = await createReactTestHarness(t)
  const { WorkbenchSurface, WorkbenchToolbar } = await import('./WorkbenchPattern.jsx')
  const controls = h(WorkbenchToolbar, { surface: true, tools: h('button', null, '逐步试走') }, '业务链路')
  const body = h(WorkbenchSurface, { as: 'section' }, h(WorkbenchToolbar, null, '缩放'), '流程图')
  await harness.render(h('main', null, controls, body))
  const areas = [...harness.container.querySelectorAll('[data-workbench-area]')]
  assert.deepEqual(areas.map((item) => item.dataset.workbenchArea), ['operations', 'content'])
  assert(areas.every((item) => item.classList.contains('erp-workbench-surface')))
  assert.equal(areas[0].querySelector('button').textContent, '逐步试走')
  assert.equal(areas[1].tagName, 'SECTION')
  assert.equal(areas[1].querySelector('.erp-workbench-toolbar').textContent, '缩放')
})

test('分节操作与结果分开，带独立表格的页面不再套内容面', async (t) => {
  const harness = await createReactTestHarness(t)
  const { WorkbenchSection, WorkbenchSurface } = await import('./WorkbenchPattern.jsx')
  for (const flat of [false, true]) {
    const table = h('table', { 'aria-label': '核对结果' })
    const content = flat ? h(WorkbenchSurface, null, table) : table
    await harness.render(h(WorkbenchSection, { flat, title: '核对', controls: h('button', null, '筛选') }, content))
    const root = harness.container.querySelector('section')
    const command = root.querySelector('[data-workbench-area="operations"]')
    const result = root.querySelector('[data-workbench-area="content"]')
    assert(root.classList.contains('erp-workbench-section--flat'))
    assert.equal(root.querySelectorAll('[data-workbench-area="content"]').length, 1)
    assert.equal(command.querySelector('button').textContent, '筛选')
    assert.equal(command.nextElementSibling, result)
    assert.equal(result.querySelector('table').getAttribute('aria-label'), '核对结果')
  }
})

test('核验页内嵌拓扑保留节点工具和图形，整个任务只绘制一套操作区与正文区', async (t) => {
  const harness = await createReactTestHarness(t)
  const { WorkbenchSection } = await import('./WorkbenchPattern.jsx')
  const { default: WorkbenchObject } = await import('./WorkbenchObject.jsx')
  const topology = (embedded) => h(WorkbenchObject, {
    embedded, label: '应用服务', controls: h('button', null, '切换目标'),
  }, h('div', { role: 'img', 'aria-label': '依赖图' }))
  for (const embedded of [false, true]) {
    await harness.render(embedded
      ? h(WorkbenchSection, { title: '环境核验', separate: true }, h('table'), topology(true))
      : topology(false))
    const areas = [...harness.container.querySelectorAll('[data-workbench-area]')]
    assert.deepEqual(areas.map((node) => node.dataset.workbenchArea), ['operations', 'content'])
    assert.equal(areas[embedded ? 1 : 0].querySelector('button').textContent, '切换目标')
    assert.equal(areas[1].querySelector('[role="img"]').getAttribute('aria-label'), '依赖图')
    assert.equal(areas[1].querySelectorAll('table').length, Number(embedded))
  }
})
