import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h, createRef } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { Simulate } from 'react-dom/test-utils'
import { devFlowExplorerLibraryURL } from '../../config/devRoutes.mjs'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../../scripts/test/mermaidRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { projectChainRoutes } from '../../config/devBusinessChainReading.mjs'
import { singleChainDrawing } from '../../config/devBusinessChainNotation.mjs'
import { arrangeBusinessChainMap, showBusinessChainWhole } from '../../config/devBusinessChainMap.mjs'
import { buildBusinessChainDesignLibrary, emptyBusinessChainDraft } from '../../config/devBusinessChainDesign.mjs'
import { buildBusinessComposition, nodePortLabels } from '../../config/devBusinessComposition.mjs'
import { businessChainNodeContext } from '../../config/devBusinessChainDesignView.mjs'
import { nodePathDiagram, nodeRelationDiagram } from '../../config/devBusinessNodeDiagrams.mjs'
import { buildBusinessFlowMermaid } from '../../../common/components/diagram/mermaidGraph.mjs'
import { buildBusinessScenes } from '../../config/devBusinessScenes.mjs'
import { CHAIN_EXPLORER_READING_KEY as readingKey } from './useBusinessChainReading.mjs'

registerMermaidTestRenderer()
const designLibrary = buildBusinessChainDesignLibrary(catalog)
const scenes = buildBusinessScenes(catalog, designLibrary)
const composition = buildBusinessComposition(catalog, designLibrary, scenes)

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
    const links = harness.container.querySelectorAll('a[href]')
    assert.equal(links.length, 1, key)
    assert.equal(links[0].getAttribute('href'), devFlowExplorerLibraryURL({ node: key }))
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

test('补换来料侧栏只保留办理和邻接关系，点图不会切换到对象状态机', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Details } = await import('./BusinessChainDesignDetails.jsx')
  const entry = composition.get('step:replacement_receipt:creates_fact_draft:replacement_quality')
  await ui.render(h(MemoryRouter, null, h(Details, { catalog, library: designLibrary, entry })))
  await ui.flush()
  const root = ui.container
  const graphs = () => [...root.querySelectorAll('[data-business-flow]')].map((item) => [
    item.getAttribute('aria-label'), Number(item.dataset.flowNodeCount), Number(item.dataset.flowEdgeCount),
  ])
  const expected = [['输入、办理与结果', 4, 3], ['任务与单据关系图', 5, 3]]
  assert.deepEqual(graphs(), [expected[0]])
  assert.doesNotMatch(root.textContent, /链路交接|查看该节点资料|切换对象|查看本链的一条交接/u)
  assert.equal(root.querySelector('[role=tab], [role=combobox], [data-related-node]'), null)
  const switches = [...root.querySelectorAll('[aria-label="节点关系图"] button')]
  assert.deepEqual(switches.map((button) => button.textContent), ['办理路径', '任务与单据'])
  for (const index of [0, 1, 0]) {
    await ui.act(() => switches[index].click())
    await ui.flush()
    const [section] = expected[index]
    assert.equal(switches[index].getAttribute('aria-pressed'), 'true')
    assert.deepEqual(graphs(), [expected[index]])
    const graph = root.querySelector(`[aria-label="${section}"]`)
    const button = graph.querySelector('[data-graph-node][role="button"]')
    assert.ok(button, section)
    await ui.act(() => button.dispatchEvent(new window.MouseEvent('click', { bubbles: true })))
    assert.deepEqual(graphs(), [expected[index]])
  }
})

test('拓扑切换审批分组、普通动作和多状态对象时不展开审批泳道或完整状态机', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Details } = await import('./BusinessChainDesignDetails.jsx')
  for (const id of ['node:sales_acceptance', 'step:purchase_receipt:creates_fact_draft:purchase_quality', 'node:finance_payment_process']) {
    const entry = composition.get(id)
    await ui.render(h(MemoryRouter, null, h(Details, { key: id, catalog, library: designLibrary, entry })))
    await ui.flush()
    const root = ui.container
    assert.equal(root.querySelectorAll('[data-node-view], [aria-label="审批"], [aria-label="状态"], [aria-label="决策表"]').length, 0)
    assert.equal(root.querySelectorAll('[aria-label="五元组契约摘要"] dt').length, entry.contract.nodeRole === 'action' ? 5 : 0)
    assert.equal(root.querySelector('a[href]').textContent.trim(), '在 L2 查阅完整节点契约')
    assert.equal(root.querySelector('a[href]').getAttribute('href'), devFlowExplorerLibraryURL({ node: id }))
  }
})

test('单链路线覆盖十一链两种粒度三档图层，回接不改变主线和独立产出', () => {
  const exceptions = new Set(['production_exception', 'purchase_quality_disposition', 'outsourcing_quality_disposition',
    'purchase_posting_corrections', 'inventory_adjustment'])
  const valid = new Set(['mainline', 'blocking_branch', 'non_blocking_branch', 'exception_route'])
  assert.equal(scenes.length, 11)
  const byChain = new Map()
  for (const scene of scenes) {
    const draft = showBusinessChainWhole(emptyBusinessChainDraft(), designLibrary, scene.key)
    const roles = new Map()
    for (const mode of ['all', 'mainline']) {
      for (const layer of ['all', 'exception', 'mainline']) {
        const source = singleChainDrawing(draft, designLibrary, mode, layer)
        const { nodes } = projectChainRoutes(source, designLibrary, scene)
        assert(nodes.length > 0)
        assert.deepEqual(nodes.map(({ id }) => id), source.nodes.map(({ id }) => id))
        for (const { id, routeRole } of nodes) {
          const context = [scene.key, mode, layer, id].join('/')
          assert(valid.has(routeRole), context)
          if (roles.has(id)) assert.equal(routeRole, roles.get(id), context)
          if (exceptions.has(scene.key) || designLibrary.byId.get(id).rejectionCommand) assert.equal(routeRole, 'exception_route', context)
          roles.set(id, routeRole)
        }
      }
    }
    byChain.set(scene.key, roles)
  }
  const production = byChain.get('production_to_inventory')
  assert.equal(production.get('node:production_preparation'), 'mainline')
  assert.equal(production.get('action:wip_batch:posts_fact:production_completion:post'), 'mainline')
  assert.equal(production.get('node:production_plan_adjustment'), 'blocking_branch')
  assert.equal(production.get('node:returned_material_stock'), 'non_blocking_branch')
  assert.equal(production.get('node:verified_production_rework'), 'exception_route')
  assert.equal(byChain.get('sales_to_production').get('node:stock_reservation'), 'non_blocking_branch')
  const purchase = byChain.get('purchase_to_inventory')
  assert.equal(purchase.get('node:purchase_quality_correction'), 'exception_route')
  assert.equal(purchase.get('node:purchase_accepted'), 'mainline')
  assert.equal(purchase.get('process:purchase_to_inventory:material_supply/purchase_order_approval:purchase_order_rejected_end'), 'exception_route')
  assert.equal(byChain.get('outsourcing_to_inventory').get('node:outsourcing_stage'), 'blocking_branch')
  assert.equal(byChain.get('delivery_to_settlement').get('node:shipment_cancelled'), 'exception_route')
  assert.equal(byChain.get('finance_payment_and_reversal').get('node:finance_credit_note'), 'exception_route')
})

test('任务路线只统计可见节点，悬停跟踪关联线，多选、清除和换层不改业务领域', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  await renderDesigner(ui, { Designer, catalog, initialRange: 'production_to_inventory' })
  const root = ui.container
  const all = (selector) => [...root.querySelectorAll(selector)]
  const route = (key) => root.querySelector(`[data-legend-route="${key}"]`)
  const click = (button) => ui.act(() => button.click())
  const count = () => {
    const nodes = all('[data-design-node]')
    const groups = Map.groupBy(nodes, (node) => node.dataset.routeRole)
    assert.equal(all('[data-legend-route]').length, groups.size)
    for (const [key, items] of groups) assert.equal(Number(route(key).dataset.count), items.length)
  }
  count()
  const nodes = all('[data-design-node]')
  const domains = nodes.map((node) => node.dataset.domain)
  const domain = root.querySelector('[data-current-legend] [data-legend-domain]')
  const type = root.querySelector('[data-current-legend] [data-legend-outline]:not([data-end-sample])')
  const byDomain = (node) => node.dataset.domain === domain.dataset.legendDomain
  const byType = (node) => node.dataset.type === type.dataset.type &&
    node.dataset.nodeOutline === type.dataset.legendOutline && !(node.dataset.type === 'record' && node.hasAttribute('data-terminal'))
  for (const [button, match] of [[domain, byDomain], [type, (node) => byDomain(node) || byType(node)], [domain, byType], [type, null]]) {
    await click(button)
    const ids = new Set(nodes.filter((node) => match?.(node)).map((node) => node.dataset.designNode))
    assert.equal(button.querySelector('i').textContent, button.getAttribute('aria-pressed') === 'true' ? '✓' : '')
    assert.equal(all('[data-route-lit]').length, 0)
    for (const node of nodes) {
      const hit = ids.has(node.dataset.designNode)
      assert.equal(node.hasAttribute('data-branch-endpoint'), hit)
      assert.equal(node.hasAttribute('data-dimmed'), Boolean(ids.size && !hit))
    }
    for (const edge of all('[data-design-edge]')) {
      const hit = ids.has(edge.dataset.edgeFrom) || ids.has(edge.dataset.edgeTo)
      assert.equal(edge.hasAttribute('data-branch-emphasis'), hit)
      assert.equal(edge.hasAttribute('data-muted'), Boolean(ids.size && !hit))
    }
  }
  const main = route('mainline')
  const branch = route('blocking_branch')
  const check = (...roles) => {
    const ids = new Set(nodes.filter((node) => roles.includes(node.dataset.routeRole)).map((node) => node.dataset.designNode))
    for (const node of nodes) {
      assert.equal(node.hasAttribute('data-route-lit'), ids.has(node.dataset.designNode))
      assert.equal(node.hasAttribute('data-dimmed'), Boolean(ids.size && !ids.has(node.dataset.designNode)))
    }
    for (const edge of all('[data-design-edge]')) {
      const hit = ids.has(edge.dataset.edgeFrom) || ids.has(edge.dataset.edgeTo)
      assert.equal(edge.hasAttribute('data-branch-emphasis'), hit)
      assert.equal(edge.hasAttribute('data-muted'), Boolean(ids.size && !hit))
    }
    assert.deepEqual(nodes.map((node) => node.dataset.domain), domains)
  }
  await ui.act(() => Simulate.pointerEnter(branch, { pointerType: 'touch' }))
  check()
  await ui.act(() => Simulate.pointerEnter(branch, { pointerType: 'mouse' }))
  check('blocking_branch')
  assert.match(root.querySelector('[data-current-legend] [role="status"]').textContent, /预览 \d+ 个节点/u)
  await ui.act(() => Simulate.pointerLeave(branch))
  check()
  await click(branch)
  await ui.act(() => Simulate.pointerEnter(main, { pointerType: 'mouse' }))
  check('mainline')
  await ui.act(() => Simulate.pointerLeave(main))
  check('blocking_branch')
  await click(main)
  check('blocking_branch', 'mainline')
  await click(main)
  check('blocking_branch')
  await ui.act(() => Simulate.keyDown(branch, { key: 'Escape' }))
  check()
  await click(main)
  await click(all('[data-current-legend] button').find((item) => item.textContent === '清除'))
  check()
  await click(branch)
  await click(all('[aria-label="关系图层"] button').find((item) => item.textContent.trim() === '主线推进'))
  await ui.flush()
  count()
  assert.equal(all('[data-route-lit], [data-legend-route][aria-pressed="true"]').length, 0)
  await click(root.querySelector('input[value="overview"]'))
  assert.equal(all('[data-legend-route], [data-design-node][data-route-role]').length, 0)
})

test('分支高亮只标记可见关系和两端节点，关闭后恢复原有画布与草稿', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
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
    assert.equal(panel.querySelector('[role="status"]').textContent, '点选高亮 · 可多选')
    const markup = () => [...panel.children].filter((item) =>
      item.classList.contains('erp-connections__head') || item.querySelector('[data-line-kind]')
    ).map((item) => item.outerHTML)
    for (const row of panel.querySelectorAll('button[aria-pressed]')) {
      assert(row.matches('.erp-connections__keys > .erp-connections__key'))
      assert.equal(row.firstElementChild.tagName, 'I')
      assert.equal(row.firstElementChild.textContent, '')
      assert.equal(row.lastElementChild.tagName, 'B')
      assert.equal(row.lastElementChild.textContent, row.dataset.count)
      assert(Number(row.dataset.count) > 0)
    }
    const initial = markup()
    const keys = [...panel.querySelectorAll('[data-line-kind]')]
    assert(keys.length >= 2)
    for (const key of keys.slice(0, 2)) await harness.act(() => key.click())
    assert.equal(panel.querySelectorAll('[data-line-kind][aria-pressed="true"]').length, 2)
    const selected = markup()
    assert.equal(panel.querySelector('.erp-connections__other'), null)
    return { initial, selected }
  }
  const panel = root.querySelector('[data-current-legend]')
  for (const selector of ['[data-legend-route]', '[data-legend-domain]', '[data-legend-outline]', '[data-path-meaning]']) {
    assert(panel.querySelector(selector), selector)
  }
  const chain = await capture(panel)
  await harness.render(h(ConnectionProvider, { legend: { nodes, edges, scope: 'compare', notation: 'bpmn' } }, h(ConnectionSurface, null, h('svg'))))
  const common = await capture(root.querySelector('[aria-label="画布图例"]'))
  assert.deepEqual(chain, common)
})

for (const savedLayout of [undefined, 'lanes', 'flow']) {
  test(`概览卡片直接进入业务步骤并遵循布局 ${savedLayout ?? '默认泳道'}，往返保留节点位置`, async (t) => {
    const harness = await createReactTestHarness(t)
    const { default: Designer } = await import('./BusinessChainDesigner.jsx')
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
    assert.ok(scope.textContent.startsWith(`${steps.length} / `))
    assert.equal(root.querySelector('[aria-label="关系图层"] [aria-pressed="true"]').textContent.trim(), '主线推进')
    assert.equal(root.querySelectorAll('[aria-label="关系图层"] button').length, 3)
    assert.equal(root.querySelectorAll('[data-exception-node][data-design-node]').length, 0)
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

test('采购明细经本链概览查看步骤时保留驳回图例，手选主线后不自动展开', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  await renderDesigner(ui, { Designer, catalog, initialRange: 'purchase_to_inventory' })
  const root = ui.container
  const click = async (button) => {
    assert(button)
    await ui.act(() => button.click())
    await ui.flush()
  }
  const reopen = async () => {
    await click(root.querySelector('input[value="overview"]'))
    await click(root.querySelector('[aria-label="查看步骤：采购下单到入库应付"]'))
    assert.equal(root.querySelector('[aria-label="流程探索画布"]').dataset.viewMode, 'mainline')
  }
  const exception = '[data-current-legend] [data-path-meaning="exception"]'
  const rejected = '[data-design-node$=":reject_purchase_order"]'
  await reopen()
  assert(root.querySelector(rejected))
  assert(root.querySelector(exception))
  await click([...root.querySelectorAll('[aria-label="关系图层"] button')].find((button) => button.textContent.trim() === '主线推进'))
  await reopen()
  assert.equal(root.querySelectorAll(rejected).length, 0)
  assert.equal(root.querySelectorAll(exception).length, 0)
})

test('单链图形工具栏打开动作核对，沿用所选节点并可从空结果返回原图', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  const initialRange = 'production_to_inventory'
  await renderDesigner(ui, { Designer, catalog, initialRange })
  const root = ui.container
  const graph = root.querySelector('[aria-label="链路探索"]')
  const visibleContent = () => root.querySelectorAll('.erp-chain-design > [data-workbench-area="content"]:not([hidden])')
  assert.equal(visibleContent().length, 1)
  assert(visibleContent()[0] === graph)
  const trigger = [...graph.querySelectorAll('[aria-label="图形显示"] button')].find((item) => item.textContent === '动作核对')
  assert.ok(trigger)
  assert.equal(root.querySelectorAll('[aria-label="链路查看方式"], [aria-label="搜索本链动作"]').length, 0)
  const node = graph.querySelector('[aria-label="查看节点：调整数量或换料"]')
  await ui.act(() => node.click())
  await ui.act(() => trigger.click())
  await ui.flush()
  assert.equal(graph.hidden, true)
  const table = root.querySelector('[aria-label="当前链路的动作清单"]')
  assert.equal(visibleContent().length, 1)
  assert(visibleContent()[0].contains(table))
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
  assert.equal(visibleContent().length, 1)
  assert(visibleContent()[0] === graph)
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

test('手动镜头使用缩放时的居中留白，详情分栏收窄后右下边界仍可滚到', async (t) => {
  const ui = await createReactTestHarness(t)
  const { BusinessChainDesignViewport, createBusinessChainViewport } = await import('./BusinessChainDesignViewport.jsx')
  const camera = createBusinessChainViewport()
  const ref = createRef()
  const surface = createRef()
  const full = { width: 1000, height: 800 }
  const split = { width: 540, height: 400 }
  const render = (viewportSize) => ui.render(h(BusinessChainDesignViewport, {
    camera, ref, surface, viewportSize, width: 800, height: 600, layoutRouteLabels() {},
  }))
  const bounds = { left: 50, top: 100, right: 750, bottom: 600 }
  camera.update({ mode: 'manual', manualSize: full, scale: 0.8, x: 180, y: 120, bounds })
  for (const viewport of [full, split, full]) {
    await render(viewport)
    assert.equal(surface.current.style.transform, 'translate(180px, 120px) scale(0.8)')
    const sheet = surface.current.parentElement
    assert(parseFloat(sheet.style.width) >= 180 + bounds.right * 0.8 + 10)
    assert(parseFloat(sheet.style.height) >= 120 + bounds.bottom * 0.8 + 10)
  }
  await ui.act(() => camera.update({ mode: 'fit-all', scale: 0.6, x: 30, y: -10, bounds }))
  await render(split)
  assert.equal(surface.current.style.transform, 'translate(30px, -10px) scale(0.6)')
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
