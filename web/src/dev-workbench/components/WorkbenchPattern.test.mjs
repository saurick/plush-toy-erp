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
  const controls = h(WorkbenchToolbar, { surface: true, tools: h('button', null, '全部步骤') }, '业务链路')
  const body = h(WorkbenchSurface, { as: 'section' }, h(WorkbenchToolbar, null, '缩放'), '流程图')
  await harness.render(h('main', null, controls, body))
  const areas = [...harness.container.querySelectorAll('[data-workbench-area]')]
  assert.deepEqual(areas.map((item) => item.dataset.workbenchArea), ['operations', 'content'])
  assert(areas.every((item) => item.classList.contains('erp-workbench-surface')))
  assert.equal(areas[0].querySelector('button').textContent, '全部步骤')
  assert.equal(areas[1].tagName, 'SECTION')
  assert.equal(areas[1].querySelector('.erp-workbench-toolbar').textContent, '缩放')
})

test('布局样例使用演示标记，工具栏帮助和正文帮助各自沿用所属按钮', async (t) => {
  const harness = await createReactTestHarness(t)
  const { WorkbenchToolbar } = await import('./WorkbenchPattern.jsx')
  const { default: Help } = await import('../../common/components/help/SupplementalHelp.jsx')
  await harness.render(h('div', null, h(WorkbenchToolbar, { 'data-demo-workbench-area': 'operations' }, '当前步骤'), h(WorkbenchToolbar, { surface: true }, h(Help, { toolbar: true, label: '数据保留方式', content: '说明' })), h(Help, { label: '字段取值', content: '说明' })
  ))
  const root = harness.container
  assert.equal(root.querySelectorAll('[data-workbench-area="operations"]').length, 1)
  assert.equal(root.querySelector('[data-demo-workbench-area]').hasAttribute('data-workbench-area'), false)
  assert.ok(root.querySelector('[data-workbench-area="operations"] button.erp-business-toolbar-button.ant-btn-default:not(.ant-btn-sm)'))
  assert.ok(root.querySelector('button.erp-supplemental-help-trigger.ant-btn-sm[aria-label="查看字段取值说明"]'))
})

test('视图、查询、办理和工具分别成组，动态撤下动作不重建查询控件', async (t) => {
  const harness = await createReactTestHarness(t)
  const { WorkbenchToolbar } = await import('./WorkbenchPattern.jsx')
  const toolbar = (enabled) => h(WorkbenchToolbar, {
    surface: true,
    view: h('button', null, '目录图'),
    actions: enabled && h('button', null, '核对'),
    tools: h('button', null, '导出'),
  }, h('input'), h('button', null, '筛选'))
  await harness.render(toolbar(true))
  const row = harness.container.querySelector('[data-workbench-groups]')
  assert.equal(row.hasAttribute('data-toolbar-groups'), true)
  assert.deepEqual([...row.children].map((group) => group.dataset.toolbarGroup), ['view', 'controls', 'actions', 'tools'])
  const search = row.querySelector('input')
  assert.equal(row.children.length, 4)
  assert.equal(search.parentElement.textContent, '筛选')
  assert.equal(row.children[2].textContent, '核对')
  await harness.render(toolbar(false))
  assert.equal(row.children.length, 3)
  assert.equal(row.querySelector('input') === search, true)
  assert.equal(row.lastElementChild.textContent, '导出')
})

test('操作区横排筛选保留可访问名称和禁用状态，面板仍使用原生分组', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: FilterChipGroup } = await import('../../common/components/navigation/FilterChipGroup.jsx')
  const filters = (props) => h(FilterChipGroup, {
    label: '方式', 'aria-label': '文档搜索方式', options: [{ value: 'title', label: '标题' }], ...props,
  })
  await harness.render(filters({ labelPlacement: 'inline', loading: true }))
  const group = harness.container.querySelector('[role="group"][aria-label="文档搜索方式"]')
  assert.equal(group.previousElementSibling.textContent, '方式')
  assert.equal(group.querySelector('button').disabled, true)
  assert.equal(harness.container.querySelector('legend'), null)
  await harness.render(filters({ disabled: true }))
  assert.equal(harness.container.querySelector('fieldset:disabled > legend').textContent, '方式')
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
    embedded,
    label: '应用服务',
    controls: h('button', null, '切换目标'),
    detail: h('p', null, '应用职责'),
    footer: h('footer', null, '影响范围'),
  }, h('div', { role: 'img', 'aria-label': '依赖图' }))
  for (const embedded of [false, true]) {
    await harness.render(embedded
      ? h(WorkbenchSection, { title: '环境核验', separate: true }, h('table'), topology(true))
      : topology(false))
    const areas = [...harness.container.querySelectorAll('[data-workbench-area]')]
    assert.deepEqual(areas.map((node) => node.dataset.workbenchArea), ['operations', 'content'])
    assert.equal(areas[embedded ? 1 : 0].querySelector('button').textContent, '切换目标')
    const graph = areas[1].querySelector('[role="img"][aria-label="依赖图"]')
    assert.ok(graph)
    assert.equal(areas[1].querySelectorAll('table').length, Number(embedded))
    const bar = harness.container.querySelector('.erp-workbench-object__bar')
    assert.deepEqual([...bar.querySelectorAll('button')].map((button) => button.textContent), ['查看详情'])
    assert.equal(graph.nextElementSibling.textContent, '影响范围')
    assert.equal(areas[1].querySelectorAll('.app-split-layout').length, 0)
  }
})
