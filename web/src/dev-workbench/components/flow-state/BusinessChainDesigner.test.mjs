import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { Simulate } from 'react-dom/test-utils'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../../scripts/test/mermaidRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary } from '../../config/devBusinessChainDesign.mjs'
import { buildBusinessComposition, nodePortLabels } from '../../config/devBusinessComposition.mjs'
import { businessChainNodeContext } from '../../config/devBusinessChainDesignView.mjs'
import { nodePathDiagram, nodeRelationDiagram } from '../../config/devBusinessNodeDiagrams.mjs'
import { buildBusinessFlowMermaid } from '../../../common/components/diagram/mermaidGraph.mjs'
import { buildBusinessScenes } from '../../config/devBusinessScenes.mjs'
import { CHAIN_EXPLORER_READING_KEY as readingKey } from './useBusinessChainReading.mjs'

registerMermaidTestRenderer()
const designLibrary = buildBusinessChainDesignLibrary(catalog)
const composition = buildBusinessComposition(catalog, designLibrary, buildBusinessScenes(catalog, designLibrary))

async function renderDesigner(harness, { Designer, ...props }) {
  const { DevWorkspaceNavigation } = await import('../DevPageNav.jsx')
  return harness.render(h(
    MemoryRouter,
    { initialEntries: ['/__dev/flow-explorer?chain=all'] },
    h(DevWorkspaceNavigation, null, h(Designer, { ...props, library: designLibrary, composition }))
  ))
}

test('节点首屏显示本节点的对象关系、核对项和拆分后的正式结果', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Details } = await import('./BusinessChainDesignDetails.jsx')
  const library = designLibrary
  const entries = composition
  const submission = entries.get('action:effective_bom:calls_domain_command:material_request:prepare')
  assert.deepEqual(nodePortLabels(submission), ['销售订单为“已生效”、BOM 版本为“生效”', '工程用料审批为“待老板审核”'])
  const cases = [
    ['node:purchase_payable_draft', {
      形成此对象: '生成采购应付草稿',
      使用或引用此对象: '过账采购应付',
    }],
    ['step:released_production_order:requires:packaging_confirmation', {
      上游业务输入: '已发布生产订单',
      交接对象: '包材要求确认记录',
    }],
    ['action:receivable_draft:posts_fact:receivable:invoice', {
      上游业务输入: '发票草稿',
      前置状态: '出货单为“已出货”',
      业务产出: '已过账发票',
      状态变化: '业务财务事实为“草稿” → 业务财务事实为“已过账”',
    }],
    ['step:material_request:creates_source:generated_purchase_order', {
      上游业务输入: '工程用料审核',
      前置状态: '工程用料审批为“已批准采购”',
      业务产出: '按厂商生成的已批准采购单',
      状态变化: '采购订单为“已批准”',
    }],
    ['step:returned_material_stock:reverses:production_material_return', {
      原事实引用: '余料退仓记录',
      状态变化: '生产事实为“已取消”',
    }],
  ]
  for (const [key, expected] of cases) {
    const node = library.byId.get(key)
    if (key.startsWith('node:')) {
      await harness.render(h(MemoryRouter, null, h(Details, { catalog, library, entry: entries.get(key) })))
      const check = harness.container.querySelector('a[href*="view=tracking"]')
      assert.equal(check, null)
    }
    await harness.render(h(MemoryRouter, null, h(Details, { key, catalog, library, entry: entries.get(key) })))
    assert.equal(harness.container.querySelectorAll('a, [role="link"]').length, 0, key)
    const region = harness.container.querySelector('[aria-label="输入与输出"]')
    const facts = Object.fromEntries([...region.querySelectorAll('dl > div')].map((row) => [
      row.querySelector('dt').textContent, row.querySelector('dd').textContent,
    ]))
    const map = region.querySelector('[aria-label="输入、办理与结果"]')
    assert.equal(harness.container.querySelector('[role="tab"]'), null)
    await harness.flush()
    assert.equal([...map.querySelectorAll('[data-graph-node]')].find((item) =>
      item.dataset.graphNode === key)?.getAttribute('aria-label'), node.label)
    for (const edge of map.querySelectorAll('.edgeLabel[data-graph-edge]')) {
      const label = edge.getAttribute('aria-label').replace('查看条件：', '')
      if (!Object.hasOwn(expected, label)) continue
      assert.equal(facts[label], undefined, `${key} 重复展示${label}`)
      facts[label] = library.byId.get(edge.dataset.from === key ? edge.dataset.to : edge.dataset.from).label
    }
    for (const [label, value] of Object.entries(expected)) assert.equal(facts[label], value, key)
    if (expected.交接对象 || expected.原事实引用) assert.doesNotMatch(region.textContent, /业务产出/u)
  }
})

test('全库路径、任务与单据沿用登记端点，分组和别名不生成伪交接', () => {
  for (const entry of composition.values()) {
    const { node, incoming, outgoing } = entry
    const context = businessChainNodeContext(designLibrary, node.id)
    const { flow } = nodePathDiagram(designLibrary, entry)
    const tasks = nodeRelationDiagram(designLibrary, node, context)
    for (const graph of [flow, tasks]) {
      const rendered = buildBusinessFlowMermaid(graph, { detailed: true })
      assert.equal(rendered.nodes.length, graph.nodes.length, node.id)
      assert.equal(rendered.edges.length, graph.edges.length, node.id)
      assert(rendered.ids.has(node.id), node.id)
    }
    for (const { from, to } of [...incoming, ...outgoing]) {
      assert(flow.edges.some((edge) => edge.from === from && edge.to === to), node.id)
    }
    for (const { from, to } of tasks.edges) {
      assert(designLibrary.explorationRelations.some((edge) => edge.from === from && edge.to === to), node.id)
    }
  }
})

test('补换来料资料完整显示两个对象，点选图形保留同一节点及全部转换', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Details } = await import('./BusinessChainDesignDetails.jsx')
  const entry = composition.get('step:replacement_receipt:creates_fact_draft:replacement_quality')
  await ui.render(h(MemoryRouter, null, h(Details, { catalog, library: designLibrary, entry })))
  await ui.flush()
  const root = ui.container
  const graphs = () => [...root.querySelectorAll('[data-business-flow]')].map((item) => [
    item.getAttribute('aria-label'), Number(item.dataset.flowNodeCount), Number(item.dataset.flowEdgeCount),
  ])
  const expected = [['输入、办理与结果', 4, 3], ['质量检验状态图', 5, 5], ['采购入库状态图', 3, 4], ['任务与单据关系图', 5, 3]]
  assert.deepEqual(graphs(), expected)
  assert.doesNotMatch(root.textContent, /链路交接|查看该节点资料|切换对象|查看本链的一条交接/u)
  assert.equal(root.querySelector('[role=tab], [role=combobox], [data-related-node]'), null)
  for (const section of ['输入、办理与结果', '质量检验状态图', '任务与单据关系图']) {
    const graph = root.querySelector(`[aria-label="${section}"]`)
    const button = graph.querySelector('[data-graph-node][role="button"]')
    assert.ok(button, section)
    await ui.act(() => button.dispatchEvent(new window.MouseEvent('click', { bubbles: true })))
    assert.deepEqual(graphs(), expected)
  }
})

test('全部审批变体同时展示，选中驳回只高亮对应路径，保留通过出口', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Details } = await import('./BusinessChainDesignDetails.jsx')
  const highlights = []
  const show = async (id) => {
    await ui.render(h(MemoryRouter, null, h(Details, {
      key: id,
      catalog,
      library: designLibrary,
      entry: composition.get(id),
      onHighlight: (ids) => highlights.push(ids),
    })))
    await ui.flush()
  }
  await show('node:sales_acceptance')
  const root = ui.container
  assert.equal(root.querySelectorAll('[aria-label="审批"] [data-business-flow]').length, 2)
  await show('step:purchase_receipt:creates_fact_draft:purchase_quality')
  const approvals = root.querySelector('[aria-label="审批"]')
  const reject = approvals.querySelector('[data-graph-node="reject_purchase_order"]')
  assert.ok(reject)
  await ui.act(() => reject.dispatchEvent(new window.MouseEvent('click', { bubbles: true })))
  assert(highlights.at(-1).some((id) => id.endsWith(':reject_purchase_order')))
  assert(!highlights.at(-1).some((id) => id.endsWith(':approve_purchase_order')))
  assert.ok(approvals.querySelector('[data-graph-node="approve_purchase_order"]'))
  await show('node:finance_payment_process')
  assert.equal(highlights.at(-1), null)
  assert.equal(root.querySelectorAll('[aria-label="状态"] [data-business-flow]').length, 8)
})

test('分支高亮只标记可见关系和两端节点，关闭后恢复原有画布与草稿', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  const { showBusinessChainWhole } = await import('../../config/devBusinessChainMap.mjs')
  const { emptyBusinessChainDraft } = await import('../../config/devBusinessChainDesign.mjs')
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), designLibrary, 'all')
  draft.presentation = { mode: 'all', layout: 'lanes', layers: ['mainline', 'exception', 'correction'] }
  window.sessionStorage.setItem(readingKey, JSON.stringify(draft))
  await renderDesigner(harness, { Designer, catalog })
  const root = harness.container
  assert.doesNotMatch(root.textContent, /突出分支与回接|显示全部关系/u)
  const legend = root.querySelector('[aria-label="画布图例"]')
  const toggles = [...legend.querySelectorAll('[data-path-meaning]')].filter((item) =>
    ['exception', 'return', 'correction'].includes(item.dataset.pathMeaning))
  assert(toggles.length >= 2, '分支和纠正可以独立多选')
  assert.equal(root.querySelector('.erp-chain-design__canvas-bar [role="checkbox"]'), null)
  assert.equal(root.querySelector('button[data-picker="relations"]'), null)
  assert.equal(legend.querySelectorAll('[role="checkbox"], [data-visibility], [data-icon="eye"], [data-icon="eye-invisible"]').length, 0)
  assert.doesNotMatch(legend.textContent, /业务关系|图层|全部显示|附加标记|连线条件|同号圆标/u)
  assert.doesNotMatch(legend.textContent, /本图未使用|点选查看示例/u)
  const links = [...root.querySelectorAll('[data-design-edge]')]
  const branches = links.filter((element) => ['exception', 'return', 'correction'].includes(element.dataset.pathKind))
  const endpoints = new Set(branches.flatMap(({ dataset }) => [dataset.edgeFrom, dataset.edgeTo]))
  const nodes = [...root.querySelectorAll('[data-design-node]')]
  assert(branches.length && branches.length < links.length)
  const snapshot = () => ({
    saved: window.sessionStorage.getItem(readingKey),
    nodes: nodes.map((node) => [node.style.left, node.style.top]),
    edges: links.map((link) => link.querySelector('.erp-chain-design__edge').getAttribute('d')),
  })
  const initial = snapshot()
  for (const enabled of [true, false]) {
    if (enabled) {
      for (const toggle of toggles) await harness.act(() => toggle.click())
    } else {
      const clear = [...legend.querySelectorAll('button')].find((item) => item.textContent === '清除')
      await harness.act(() => clear.click())
    }
    await harness.flush()
    for (const toggle of toggles) assert.equal(toggle.getAttribute('aria-pressed'), String(enabled))
    assert.deepEqual(snapshot(), initial)
    for (const link of links) {
      assert.equal(link.hasAttribute('data-branch-emphasis'), enabled && branches.includes(link))
      assert.equal(link.hasAttribute('data-muted'), enabled && !branches.includes(link))
    }
    for (const node of nodes) {
      assert.equal(node.hasAttribute('data-branch-endpoint'), enabled && endpoints.has(node.dataset.designNode))
      assert.equal(node.hasAttribute('data-dimmed'), enabled && !endpoints.has(node.dataset.designNode))
    }
  }
})

test('链路图和公共查看器只显示本图的线型与计数', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  const { ConnectionProvider, ConnectionSurface } = await import('../../../common/components/diagram/DiagramConnections.jsx')
  const { showBusinessChainWhole } = await import('../../config/devBusinessChainMap.mjs')
  const { emptyBusinessChainDraft } = await import('../../config/devBusinessChainDesign.mjs')
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), designLibrary, 'production_to_inventory')
  draft.presentation = { mode: 'all', layers: ['mainline', 'exception', 'correction', 'supply', 'impact'] }
  window.sessionStorage.setItem(readingKey, JSON.stringify(draft))
  await renderDesigner(harness, { Designer, catalog })
  const root = harness.container
  const edges = [...root.querySelectorAll('[data-design-edge]')].map(({ dataset }) => ({
    key: dataset.designEdgeKey,
    from: dataset.edgeFrom,
    to: dataset.edgeTo,
    kind: dataset.wireKind,
  }))
  const nodes = [...root.querySelectorAll('[data-design-node]')].map((node) => ({
    key: node.dataset.designNode,
    label: node.dataset.designNode,
    symbol: node.querySelector('[data-notation-mark]').dataset.notationMark,
  }))
  assert(edges.length > 0)
  const capture = async (panel) => {
    const markup = () => [...panel.children].filter((item) => !item.classList.contains('erp-chain-design__legend'))
      .map((item) => item.outerHTML)
    const initial = markup()
    const keys = [...panel.querySelectorAll('[data-line-kind]')]
    assert(keys.length >= 2)
    for (const key of keys.slice(0, 2)) await harness.act(() => key.click())
    assert.equal(panel.querySelectorAll('[data-line-kind][aria-pressed="true"]').length, 2)
    const selected = markup()
    assert.equal(panel.querySelector('.erp-connections__other'), null)
    return { initial, selected }
  }
  const chain = await capture(root.querySelector('[data-current-legend]'))
  await harness.render(h(ConnectionProvider, { legend: { nodes, edges, scope: 'compare', notation: 'bpmn' } }, h(ConnectionSurface, null, h('svg'))))
  const common = await capture(root.querySelector('[aria-label="画布图例"]'))
  assert.deepEqual(chain, common)
})

for (const savedLayout of [undefined, 'lanes', 'flow']) {
  test(`概览卡片直接进入业务步骤并遵循布局 ${savedLayout ?? '默认泳道'}，往返保留节点位置`, async (t) => {
    const harness = await createReactTestHarness(t)
    const { default: Designer } = await import('./BusinessChainDesigner.jsx')
    const { buildBusinessChainDesignLibrary, emptyBusinessChainDraft } = await import('../../config/devBusinessChainDesign.mjs')
    const { showBusinessChainWhole, arrangeBusinessChainMap } = await import('../../config/devBusinessChainMap.mjs')
    const library = buildBusinessChainDesignLibrary(catalog)
    const chain = library.chains.find((item) => item.label === '销售受理到生产准备')
    const layout = savedLayout ?? 'lanes'
    const draft = arrangeBusinessChainMap(showBusinessChainWhole(emptyBusinessChainDraft(), library, chain.value), library, 'mainline', layout)
    draft.presentation = { mode: 'overview', layout: savedLayout }
    window.sessionStorage.setItem(readingKey, JSON.stringify(draft))
    await renderDesigner(harness, { Designer, catalog })
    const root = harness.container
    const click = async (name) => {
      const button = [...root.querySelectorAll('button')].find((item) => item.getAttribute('aria-label') === name || item.textContent.replace(/\s/gu, '') === name)
      assert(button, name)
      await harness.act(() => button.click())
      await harness.flush()
    }
    const lanes = () => [...root.querySelectorAll('.erp-chain-design__lane')].map((item) => item.textContent).sort()
    const positions = () => [...root.querySelectorAll('[data-design-node]:not([data-design-node^="map:"])')].map((item) => ({ id: item.dataset.designNode, x: item.style.left, y: item.style.top }))
    const expectedLanes = layout === 'lanes' ? ['工程', '库存', '采购', '财务', '生产', '销售'].sort() : []
    assert.deepEqual(lanes(), [], '概览卡片不生成泳道')
    assert.equal(root.querySelectorAll('[data-design-node]').length, 1)
    await click('查看步骤：销售受理到生产准备')
    assert.equal(root.querySelector('[aria-label="流程探索画布"]').dataset.viewMode, 'mainline')
    assert(positions().length > 1, '进入链内直接显示具体步骤')
    assert.deepEqual(lanes(), expectedLanes, '步骤遵循所选布局')
    const steps = positions()
    const scope = root.querySelector('[aria-label="当前探索范围"]')
    assert.match(scope.textContent, new RegExp(`${steps.length} 个节点`, 'u'))
    assert.equal(root.querySelector('[data-design-node^="map:"]') !== null, false)
    const controls = root.querySelector('[aria-label="图形显示"]')
    assert.equal([...controls.querySelectorAll('button')].some((button) => button.textContent.trim() === '上下游'), false)
    await harness.act(() => root.querySelector('input[value="overview"]').click())
    await harness.flush()
    assert.deepEqual(lanes(), [])
    assert.deepEqual(positions(), [])
    assert.equal(root.querySelectorAll('[data-design-node^="map:"]').length, 1)
    await click('查看步骤：销售受理到生产准备')
    assert.deepEqual(lanes(), expectedLanes)
    assert.deepEqual(positions(), steps, '再次进入保留原节点坐标')
  })
}

test('单链图形工具栏打开动作核对，沿用所选节点并可从空结果返回原图', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  const initialRange = 'production_to_inventory'
  await renderDesigner(ui, { Designer, catalog, initialRange })
  const root = ui.container
  const graph = root.querySelector('[aria-label="链路探索"]')
  const trigger = [...graph.querySelectorAll('[aria-label="图形显示"] button')].find((item) => item.textContent === '动作核对')
  assert.ok(trigger)
  assert.equal(root.querySelectorAll('[aria-label="链路查看方式"], [aria-label="搜索本链动作"]').length, 0)
  const node = graph.querySelector('[aria-label="查看节点：调整数量或换料"]')
  await ui.act(() => node.click())
  await ui.act(() => trigger.click())
  await ui.flush()
  assert.equal(graph.hidden, true)
  const table = root.querySelector('[aria-label="当前链路的动作清单"]')
  assert.equal(table.querySelectorAll('tr[data-row-key]').length, catalog.businessChains.find(({ key }) => key === initialRange).steps.length)
  assert.match(table.querySelector('tr[aria-selected="true"]').textContent, /调整未开工计划或换料/u)
  const input = root.querySelector('input[aria-label="搜索本链动作"]')
  await ui.act(() => {
    input.value = '没有这项动作'
    Simulate.change(input)
  })
  await ui.act(() => input.closest('.erp-search-input').querySelector('button.erp-search-submit').click())
  assert.equal(table.querySelectorAll('tr[data-row-key]').length, 0)
  assert.equal(root.querySelectorAll('[aria-label="办理条件与结果"]').length, 0)
  const back = [...root.querySelectorAll('button')].find((item) => item.textContent === '返回流程图')
  await ui.act(() => back.click())
  await ui.flush()
  assert.equal(graph.hidden, false)
  assert.equal(node.getAttribute('aria-pressed'), 'true')
  assert.equal(document.activeElement === trigger, true)
})

test('链内搜索限定当前链，清空筛选保留关键词和阅读视角', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  await renderDesigner(harness, { Designer, catalog, initialRange: 'sales_to_production' })
  const root = harness.container
  const findButton = (scope, label) =>
    [...scope.querySelectorAll('button')].find(
      (node) =>
        node.getAttribute('aria-label') === label ||
        node.querySelector('.erp-filter-chip__label')?.textContent === label ||
        node.textContent.replace(/\s/gu, '') === label
    )
  const click = async (scope, label) => {
    const button = findButton(scope, label)
    assert(button, label)
    await harness.act(() => button.click())
    await harness.flush()
  }
  assert.equal(findButton(root, '节点目录'), undefined)
  await click(root.querySelector('[aria-label="查找节点"]'), '搜索')
  const before = window.sessionStorage.getItem(readingKey)
  await click(root, '筛选业务节点 · 全部')
  const dialog = document.querySelector(
    '[aria-label="筛选业务节点"][role="dialog"]'
  )
  assert(dialog)
  const perspectives = dialog.querySelector('[aria-label="常用视角"]')
  assert.equal(dialog.querySelector('[aria-label="节点库范围"]'), null)
  assert.equal(dialog.querySelector('[aria-label="来源链路"]'), null)
  const resultSummary = root.querySelector('.erp-chain-design__library-summary')
  await click(perspectives, '岗位任务')
  const domainFilter = dialog.querySelector('[aria-label="按业务领域筛选"]')
  await click(domainFilter, '工程')
  assert.equal(findButton(domainFilter, '工程').getAttribute('aria-pressed'), 'true')
  assert.doesNotMatch(dialog.textContent, /业务领域：工程/u)
  await click(domainFilter, '全部')
  assert.equal(findButton(domainFilter, '全部').getAttribute('aria-pressed'), 'true')
  assert.match(resultSummary.textContent, /^当前链 · 岗位任务$/u)
  await click(domainFilter, '工程')
  assert(
    root
      .querySelector('[aria-label="匹配节点"]')
      .textContent.includes('工程资料')
  )
  assert(
    !root
      .querySelector('[aria-label="匹配节点"]')
      .textContent.includes('订单审批')
  )
  const filterTrigger = findButton(root, '筛选业务节点 · 岗位任务 · 业务领域：工程')
  assert.equal(filterTrigger.getAttribute('aria-expanded'), 'true')
  assert.equal(filterTrigger.querySelector('.erp-control-count').textContent, '2')
  assert.equal(filterTrigger.querySelector('.anticon-filter + span').textContent, '筛选')
  await click(dialog, '收起')
  assert.equal(
    document.activeElement === findButton(root, '筛选业务节点 · 岗位任务 · 业务领域：工程'),
    true
  )
  const search = root.querySelector('input[aria-label="搜索链路或业务节点"]')
  await harness.act(() => {
    search.value = '工程'
    Simulate.change(search)
  })
  await harness.flush()
  await click(root.querySelector('[aria-label="查找节点"]'), '搜索')
  await click(root, '筛选业务节点 · 岗位任务 · 业务领域：工程')
  const reopened = document.querySelector('[aria-label="筛选业务节点"][role="dialog"]')
  const clear = findButton(reopened.querySelector('header'), '清空筛选')
  assert.ok(clear?.querySelector('.anticon-rollback'))
  await click(reopened, '清空筛选')
  assert.equal(clear.disabled, true)
  assert.equal(document.activeElement === reopened, true)
  assert.equal(search.value, '工程')
  assert.equal(
    findButton(reopened.querySelector('[aria-label="常用视角"]'), '岗位任务').getAttribute('aria-pressed'),
    'true'
  )
  assert.equal(
    findButton(reopened.querySelector('[aria-label="按业务领域筛选"]'), '全部').getAttribute('aria-pressed'),
    'true'
  )
  assert.match(resultSummary.textContent, /^当前链 · 岗位任务/u)
  await harness.act(() =>
    reopened.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    )
  )
  await harness.flush()
  assert.equal(
    findButton(root, '筛选业务节点 · 岗位任务').getAttribute('aria-expanded'),
    'false'
  )
  assert.equal(window.sessionStorage.getItem(readingKey), before)
})

test('没有匹配节点时查看全部会清掉尚未提交的搜索草稿', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: NodeLibrary } = await import('./BusinessChainNodeLibrary.jsx')
  await harness.render(h(NodeLibrary, {
    library: { entries: [], nodes: [], chains: [], chainOptionGroups: [], roles: [] },
    filters: { view: 'steps', search: '', domain: '', type: '', role: '', chain: '' },
    chainKey: 'all',
    setFilters() {},
    onShowResults() {},
  }, (search, results) => h('div', null, search, results)))
  const root = harness.container
  const search = root.querySelector('input[aria-label="搜索链路或业务节点"]')
  await harness.act(() => {
    search.value = '尚未提交'
    Simulate.change(search)
  })
  assert.equal(search.value, '尚未提交')
  const reset = [...root.querySelectorAll('button')].find((button) => button.textContent === '清空查找条件')
  await harness.act(() => reset.click())
  assert.equal(search.value, '')
})

test('业务链图例热更新只重新加载组件，连线样式和选择 Hook 由独立模块提供', async (t) => {
  await createReactTestHarness(t)
  const components = await import('./BusinessChainLegend.jsx')
  const { chainWireStyle } = await import('../../config/devBusinessChainLegend.mjs')
  const { useChainLegend } = await import('./useChainLegend.mjs')
  assert.equal(typeof useChainLegend, 'function')
  assert.equal(typeof chainWireStyle, 'function')
  for (const [key, value] of Object.entries(components)) {
    if (key !== 'default') assert.match(key, /^[A-Z]/u)
    assert.equal(typeof value, 'function')
  }
})
