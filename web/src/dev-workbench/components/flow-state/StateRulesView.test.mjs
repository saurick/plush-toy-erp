import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { PermissionLabel } from '../../../common/consts/permissions.generated.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { registerMermaidTestRenderer } from '../../../../scripts/test/mermaidRuntime.mjs'

registerMermaidTestRenderer()

test('状态图直接展示完整路径，流程结束在图和详情保持中性', async (t) => {
  const harness = await createReactTestHarness(t)
  const { StateRulesView } = await import('./StateRulesView.jsx')
  const production = catalog.flows.find((item) => item.key === 'fact.production')
  await harness.render(h(StateRulesView, { catalog, flow: production, state: null, onSelectState: () => {} }))
  assert.equal(harness.container.querySelector('[aria-label="状态转换筛选"]'), null)
  assert.equal(harness.container.querySelector('[aria-label="聚焦状态"]'), null)
  assert.deepEqual([...harness.container.querySelectorAll('[data-graph-node]')].map((node) => node.getAttribute('data-graph-node')), ['DRAFT', 'POSTED', 'CANCELLED'], harness.container.querySelector('.erp-markdown-mermaid__error')?.textContent || harness.container.querySelector('.erp-markdown-mermaid')?.dataset.mermaidStatus)
  assert(harness.container.textContent.includes('过账'))
  const runtime = catalog.flows.find((item) => item.key === 'process.instance')
  await harness.render(h(StateRulesView, { catalog, flow: runtime, state: runtime.states.find((item) => item.key === 'completed'), onSelectState: () => {} }))
  assert(harness.container.textContent.includes('已结束'))
  assert(harness.container.textContent.includes('补偿结束'))
  assert(harness.container.textContent.includes('结束不代表成功'))
  assert.equal(harness.container.querySelectorAll('[data-path-group="outcome"]').length, 2)
})

test('对照表逐项显示当前对象和结果维度的编码与含义', async (t) => {
  const harness = await createReactTestHarness(t)
  const { StateRulesView } = await import('./StateRulesView.jsx')
  for (const key of ['fact.finance', 'fact.production_wip_batch', 'master.lifecycle', 'fact.finance_credit_note', 'process.node', 'workflow.business_projection']) {
    const flow = catalog.flows.find((item) => item.key === key)
    await harness.render(h(MemoryRouter, null, h(StateRulesView, { catalog, flow, state: null, onSelectState: () => {} })))
    const tab = [...harness.container.querySelectorAll('[role="tab"]')].find((node) => node.textContent === '状态对照')
    if (tab) await harness.act(() => tab.click())
    const tables = [...harness.container.querySelectorAll('.erp-state-meanings table')]
    assert(tables.every((table) => !table.closest('details, [hidden]')))
    assert.deepEqual(tables.map((table) => table.getAttribute('aria-label')), [...flow.dimensions.map((d) => d.label), '状态对照'])
    assert.deepEqual(tables.map((table) => [...table.querySelectorAll('[data-state-meaning]')].map((row) => [
      row.cells[0].textContent, row.cells[row.cells.length - 2].textContent, row.querySelector('code').textContent,
    ])), [...flow.dimensions, flow].map((item) => item.states.map((state) => [state.label, state.summary, state.key])))
    for (const table of tables) {
      const isMain = table.getAttribute('aria-label') === '状态对照'
      assert.equal(table.textContent.includes('中间状态'), Boolean(isMain && flow.transitions.some((edge) =>
        !flow.initialStates.includes(edge.to) && !flow.terminalStates.includes(edge.to))))
      if (!isMain || flow.lifecycleRules.length) assert.equal(table.querySelectorAll('button').length, 0)
    }
  }
})

test('工程用料点状态或转换动作分别聚焦三条或一条，保留四条图边', async (t) => {
  const harness = await createReactTestHarness(t)
  const { StateRulesView } = await import('./StateRulesView.jsx')
  const flow = catalog.flows.find(({ key }) => key === 'source.engineering_material_request')
  const selected = []
  const rows = () => [...harness.container.querySelectorAll('[data-transition-key]')].map((row) => row.dataset.transitionKey)
  const render = (state, transition) => harness.render(h(StateRulesView, {
    catalog,
    flow,
    state,
    transition,
    onSelectState: () => {},
    onSelectTransition: (key) => selected.push(key),
  }))
  const transition = flow.transitions.find(({ key }) => key === 'BOSS_APPROVED->APPROVED')
  await render(flow.states.find(({ key }) => key === 'BOSS_APPROVED'))
  assert.equal(rows().length, 3)
  const focus = () => harness.container.querySelector('.erp-dev-flow-selected-state').textContent
  assert.match(focus(), /进入 1.*待财务审核.*中间状态.*离开 2/u)
  assert(!focus().includes(flow.states[1].summary))
  const meaning = harness.container.querySelector('[data-state-meaning="BOSS_APPROVED"]')
  assert.equal(meaning.dataset.selected, 'true')
  assert.equal(meaning.tabIndex, 0)
  assert.equal(meaning.querySelectorAll('button').length, 0)
  const actionRow = harness.container.querySelector('[data-transition-key="BOSS_APPROVED->APPROVED"]')
  assert.equal(actionRow.querySelectorAll('button').length, 0)
  await harness.act(() => actionRow.cells[1].click())
  assert.equal(selected.pop(), transition.key)
  const toggle = harness.container.querySelector('[data-diagram-legend-action]')
  const legend = harness.container.querySelector('[aria-label="画布图例"]')
  assert.equal(toggle.getAttribute('aria-pressed'), 'true')
  assert.equal(toggle.getAttribute('aria-controls'), legend.id)
  assert.equal(legend.hidden, false)
  assert.equal(legend.querySelectorAll('[data-line-kind="exception"]').length, 1)
  assert.equal(legend.querySelectorAll('[data-line-kind][aria-pressed="true"]').length, 0)
  const action = () => harness.container.querySelector('.edgeLabel[data-graph-edge="BOSS_APPROVED->APPROVED"]')
  await harness.act(() => action().dispatchEvent(new harness.runtimeWindow.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  assert.deepEqual(selected, [transition.key])
  await render(null, transition)
  assert.equal(action().getAttribute('aria-pressed'), 'true')
  assert.deepEqual(rows(), [transition.key])
  assert.match(focus(), /待财务审核.*财务批准采购.*已批准采购/u)
  assert(!focus().includes(transition.guard))
  assert.equal(harness.container.querySelectorAll('[data-graph-wire]').length, 4)
  await harness.act(() => action().dispatchEvent(new harness.runtimeWindow.MouseEvent('click', { bubbles: true })))
  assert.deepEqual(selected, [transition.key, null])
  await render(null)
  assert.equal(rows().length, 4)
  assert.equal(harness.container.querySelector('.erp-state-command').textContent.includes('精确转换条件'), false)
  assert.match(harness.container.querySelector('[aria-label="精确转换条件"]').textContent, /精确转换条件 · 4 条/u)
  const firstRow = harness.container.querySelector('[data-transition-key="SUBMITTED->BOSS_APPROVED"]')
  assert.deepEqual([...firstRow.querySelectorAll('td')].slice(0, 3).map(({ textContent }) => textContent), ['待老板审核', '老板批准用料', '待财务审核'])
  assert.equal(firstRow.querySelectorAll('button').length, 0)
  const permission = firstRow.querySelector('code').parentElement
  assert.equal(permission.hidden, true)
  await harness.act(() => harness.container.querySelector('[aria-label="精确转换条件"] input[type="checkbox"]').click())
  assert.equal(permission.hidden, false)
  assert.equal(harness.container.querySelectorAll('[data-state-meaning] button').length, 0)
})

test('状态选择保留完整流转图并只展示适用的办理规则，清空后恢复对象规则', async (t) => {
  const harness = await createReactTestHarness(t)
  const { StateRulesView } = await import('./StateRulesView.jsx')
  const flow = catalog.flows.find((flow) => flow.key === 'source.sales_order')
  const selected = []
  const transitionRows = () => [...harness.container.querySelectorAll('[data-transition-key]')]
  const transitionKeys = () => transitionRows().map((row) => row.getAttribute('data-transition-key'))
  const render = (key) => harness.render(h(StateRulesView, {
    catalog,
    flow,
    state: flow.states.find((state) => state.key === key),
    onSelectState: (key) => selected.push(key),
  }))
  await render(null)
  const table = harness.container.querySelector('table[aria-label="状态转换条件"]')
  assert.deepEqual([...table.querySelectorAll('thead th')].map(({ textContent }) => textContent), [
    '起始状态', '动作', '目标状态', '前置条件', '办理权限',
  ])
  assert.deepEqual(transitionKeys(), flow.transitions.map(({ key }) => key))
  await harness.act(() => harness.container.querySelector('[data-graph-node="active"]').dispatchEvent(new harness.runtimeWindow.MouseEvent('click', { bubbles: true })))
  assert.deepEqual(selected, ['active'])
  await render('active')
  assert.equal(harness.container.querySelectorAll('[data-graph-node]').length, flow.states.length)
  assert.equal(harness.container.querySelector('[data-business-flow]').getAttribute('data-flow-edge-count'), String(flow.transitions.length))
  assert.equal(harness.container.querySelector('[data-graph-node="active"]').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(transitionKeys(), ['submitted->active', 'active->closed', 'active->canceled'])
  for (const [key, start, result, exceptional] of [
    ['submitted->active', '已提交', '已生效', false],
    ['active->closed', '已生效', '已关闭', false],
    ['active->canceled', '已生效', '已取消', true],
  ]) {
    const rule = flow.transitions.find((transition) => transition.key === key)
    const row = transitionRows().find((entry) => entry.getAttribute('data-transition-key') === key)
    const [from, action, to, condition, permission] = row.querySelectorAll('td')
    assert.equal(from.textContent, start, key)
    assert(action.textContent.trim(), key)
    assert.equal(to.textContent, result, key)
    assert(condition.textContent.includes(rule.guard), key)
    assert.deepEqual([...permission.querySelectorAll('code')].map(({ textContent }) => textContent), rule.permission, key)
    for (const ability of rule.permission) assert(permission.textContent.includes(PermissionLabel[ability]), key)
    assert.equal(row.getAttribute('data-exceptional'), String(exceptional), key)
  }
  assert(harness.container.querySelector('[data-graph-node="draft"]'))
  assert(harness.container.querySelector('[data-graph-node="canceled"]'))
  assert(harness.container.textContent.includes('正常关单或短结'))
  await harness.act(() => harness.container.querySelector('[data-graph-node="active"]').dispatchEvent(new harness.runtimeWindow.MouseEvent('click', { bubbles: true })))
  assert.deepEqual(selected, ['active', null])
  await render('canceled')
  assert(harness.container.querySelector('.erp-dev-flow-selected-state').textContent.includes('终态'))
  assert.equal(harness.container.querySelector('[data-action-rules]'), null)
  await render(null)
  assert.equal(harness.container.querySelector('.erp-dev-flow-selected-state'), null)
  assert.equal(harness.container.querySelectorAll('[data-graph-node]').length, flow.states.length)
  assert.deepEqual(transitionKeys(), flow.transitions.map(({ key }) => key))
  assert.equal(harness.container.querySelector('[data-graph-node="active"]').getAttribute('aria-pressed'), 'false')
  assert(harness.container.textContent.includes('正常关单或短结'))
})

test('红冲与核销按两条记录的引用关系展示，不产生状态转换控件', async (t) => {
  const harness = await createReactTestHarness(t)
  const { StateRulesView } = await import('./StateRulesView.jsx')
  for (const key of ['fact.finance_credit_note', 'fact.finance_allocation']) {
    const flow = catalog.flows.find((flow) => flow.key === key)
    await harness.render(h(MemoryRouter, null, h(StateRulesView, { catalog, flow, state: null, onSelectState: () => {} })))
    assert.equal(harness.container.querySelector('[data-record-reference]')?.getAttribute('data-record-reference'), 'true')
    assert.equal(harness.container.querySelectorAll('[data-graph-node]').length, 2)
    assert.equal(harness.container.querySelector('.erp-dev-flow-transition-toolbar'), null)
    assert.equal(harness.container.querySelectorAll('[data-transition-key]').length, 0)
    assert.equal(harness.container.querySelectorAll('[data-business-flow] [data-source-reference]').length, 0)
    assert(harness.container.textContent.includes('引用原记录'))
    assert(harness.container.textContent.includes('不修改原行状态'))
    assert.equal(flow.transitions.length, 0)
  }
})

test('规则直接核对完整办理条件，不附加来源文件和路径复制', async (t) => {
  const harness = await createReactTestHarness(t)
  const { StateRulesView } = await import('./StateRulesView.jsx')
  const flows = [
    ...catalog.flows.filter((flow) => ['source.production_order', 'source.sales_order', 'fact.finance_credit_note'].includes(flow.key)),
    catalog.flows.find((flow) => flow.lifecycleRules.length > 0),
  ]
  for (const flow of flows) {
    await harness.render(h(MemoryRouter, null, h(StateRulesView, { catalog, flow, state: null, onSelectState: () => {} })))
    assert.equal(harness.container.querySelector('[data-rule-disclosure="规则来源"], [data-source-reference]'), null)
    for (const path of flow.sourceRefs) {
      assert(!harness.container.textContent.includes(path.split('/').at(-1)), flow.label)
    }
    const rule = flow.actionRules[0] || flow.lifecycleRules[0]
    if (rule) {
      const detail = harness.container.querySelector('.erp-dev-flow-rule-detail')
      assert.equal(harness.container.querySelectorAll('.erp-dev-flow-rule-table input[type="checkbox"]').length, 0)
      for (const field of ['condition', 'blocked', 'effect', 'recovery']) {
        assert(detail.textContent.includes(rule[field]), `${flow.label}: ${field}`)
      }
    }
  }
})

test('状态流转直接使用分栏，收放、窄栏切换和刷新保留桌面偏好', async (t) => {
  const ui = await createReactTestHarness(t)
  const { StateRulesView } = await import('./StateRulesView.jsx')
  const flow = catalog.flows.find(({ key }) => key === 'source.engineering_material_request')
  const original = globalThis.ResizeObserver
  let measure
  globalThis.ResizeObserver = class extends original {
    constructor(callback) {
      super(callback)
      this.callback = callback
    }

    observe(node) {
      if (node.matches('.erp-state-split')) measure = this.callback
      else super.observe(node)
    }
  }
  t.after(() => { globalThis.ResizeObserver = original })
  const render = () => ui.render(h(StateRulesView, { catalog, flow, onSelectState: () => {} }))
  const resize = (width) => ui.act(() => measure([{ contentRect: { width } }]))
  const find = (selector) => ui.container.querySelector(selector)
  const toggle = () => [...ui.container.querySelectorAll('.erp-state-command button')].find((button) =>
    ['收起表格', '展开表格', '查看表格', '查看图形'].includes(button.textContent.trim()))
  const click = () => ui.act(() => toggle().click())
  await render()
  await resize(1200)
  const table = find('[aria-label="表格"]')
  const handle = find('[role="slider"][aria-label="调整表格宽度"]')
  assert.equal(handle.getAttribute('aria-valuenow'), '416')
  assert.equal(handle.getAttribute('aria-controls'), table.id)
  assert.equal(toggle().getAttribute('aria-controls'), table.id)
  const showCodes = find('[aria-label="精确转换条件"] input[type="checkbox"]')
  await ui.act(() => showCodes.click())
  await click()
  assert.equal(table.hidden, true)
  assert.equal(find('[role="slider"][aria-label="调整表格宽度"]'), null)
  await resize(640)
  await click()
  assert.equal(find('[aria-label="图形"]').hidden, true)
  assert.equal(table.hidden, false)
  assert.equal(showCodes.checked, true)
  await resize(1200)
  assert.equal(table.hidden, true)
  await click()
  assert.equal(find('[aria-label="精确转换条件"] input[type="checkbox"]') === showCodes, true)
  await click()
  await ui.render(null)
  await render()
  assert.equal(toggle().getAttribute('aria-expanded'), 'false')
  await ui.act(() => find('[data-graph-node="BOSS_APPROVED"]').dispatchEvent(new ui.runtimeWindow.MouseEvent('click', { bubbles: true })))
  assert.equal(toggle().getAttribute('aria-expanded'), 'true')
  assert.equal(find('[aria-label="表格"]').hidden, false)
})
