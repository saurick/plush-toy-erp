import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h, createRef } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { devFlowExplorerLibraryURL } from '../../config/devRoutes.mjs'
import { composition, createDesignerHarness, designLibrary, renderDesigner } from '../../../../scripts/test/businessChainDesignerRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { arrangeBusinessChainMap, showBusinessChainWhole } from '../../config/devBusinessChainMap.mjs'
import { buildBusinessChainDesignLibrary, emptyBusinessChainDraft } from '../../config/devBusinessChainDesign.mjs'
import { nodePortLabels } from '../../config/devBusinessComposition.mjs'
import { businessChainNodeContext } from '../../config/devBusinessChainDesignView.mjs'
import { nodePathDiagram, nodeRelationDiagram } from '../../config/devBusinessNodeDiagrams.mjs'
import { buildBusinessFlowMermaid } from '../../../common/components/diagram/mermaidGraph.mjs'
import { CHAIN_EXPLORER_READING_KEY as readingKey } from './useBusinessChainReading.mjs'

test('节点首屏显示本节点的对象关系、核对项和拆分后的正式结果', async (t) => {
  const harness = await createDesignerHarness(t)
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
  const ui = await createDesignerHarness(t)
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
  const ui = await createDesignerHarness(t)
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

for (const savedLayout of [undefined, 'lanes', 'flow']) {
  test(`概览卡片直接进入含异常步骤并遵循布局 ${savedLayout ?? '默认阶段排布'}，往返保留节点位置`, async (t) => {
    const harness = await createDesignerHarness(t)
    const { default: Designer } = await import('./BusinessChainDesigner.jsx')
    const library = buildBusinessChainDesignLibrary(catalog)
    const chain = library.chains.find((item) => item.label === '销售受理到生产准备')
    const layout = savedLayout ?? 'flow'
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
    assert.equal(root.querySelector('[aria-label="流程探索画布"]').dataset.viewMode, 'exception')
    assert(positions().length > 1, '进入链内直接显示具体步骤')
    assert.deepEqual(lanes(), expectedLanes, '步骤遵循所选布局')
    if (layout === 'flow') {
      const canvas = root.querySelector('[aria-label="流程探索画布"]')
      assert.equal(canvas.dataset.direction, 'LR')
      await click('切换画布为纵向布局')
      assert.equal(canvas.dataset.direction, 'TB')
      assert.equal(JSON.parse(window.sessionStorage.getItem(readingKey)).presentation.direction, 'TB')
      await click('切换画布为横向布局')
      assert.equal(canvas.dataset.direction, 'LR')
      assert.equal(JSON.parse(window.sessionStorage.getItem(readingKey)).presentation.direction, 'LR')
    }
    const steps = positions()
    const scope = root.querySelector('[aria-label="当前探索范围"]')
    assert.ok(scope.textContent.startsWith(`已显 ${steps.length} / `))
    assert.equal(root.querySelector('[aria-label="关系图层"]'), null)
    const granularity = root.querySelector('.erp-chain-design__granularity[role="radiogroup"]')
    assert.equal(root.ownerDocument.getElementById(granularity.getAttribute('aria-labelledby')).textContent, '展示粒度')
    assert.ok(root.querySelector('[aria-label="同图染色透镜"]'))
    assert.deepEqual([...granularity.querySelectorAll('input')].map((input) => input.value),
      ['overview', 'mainline', 'exception', 'all'])
    assert(root.querySelector('[data-exception-node][data-design-node]'))
    assert.equal(root.querySelector('[data-design-node^="map:"]') !== null, false)
    const controls = root.querySelector('[aria-label="图形显示"]')
    assert.equal([...controls.querySelectorAll('button')].some((button) => button.textContent.trim() === '上下游'), false)
    await harness.act(() => granularity.querySelector('input[value="overview"]').click())
    await harness.flush()
    assert.deepEqual(lanes(), [])
    assert.deepEqual(positions(), [])
    assert.equal(root.querySelectorAll('[data-design-node^="map:"]').length, 1)
    await click('查看步骤：销售受理到生产准备')
    assert.deepEqual(lanes(), expectedLanes)
    assert.deepEqual(positions(), steps, '再次进入保留原节点坐标')
  })
}

test('手动镜头使用缩放时的居中留白，详情分栏收窄后右下边界仍可滚到', async (t) => {
  const ui = await createDesignerHarness(t)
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
  await createDesignerHarness(t)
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
