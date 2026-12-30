import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { Simulate } from 'react-dom/test-utils'
import { scenes, createDesignerHarness, designLibrary, renderDesigner } from '../../../../scripts/test/businessChainDesignerRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { projectChainRoutes } from '../../config/devBusinessChainReading.mjs'
import { singleChainDrawing } from '../../config/devBusinessChainNotation.mjs'
import { showBusinessChainWhole } from '../../config/devBusinessChainMap.mjs'
import { emptyBusinessChainDraft } from '../../config/devBusinessChainDesign.mjs'
import { CHAIN_EXPLORER_READING_KEY as readingKey } from './useBusinessChainReading.mjs'

test('单链路线覆盖十一链三档 BPMN 粒度，回接不改变主线和独立产出', () => {
  const exceptions = new Set(['production_exception', 'purchase_quality_disposition', 'outsourcing_quality_disposition',
    'purchase_posting_corrections', 'inventory_adjustment'])
  const valid = new Set(['mainline', 'blocking_branch', 'non_blocking_branch', 'exception_route'])
  assert.equal(scenes.length, 11)
  const byChain = new Map()
  for (const scene of scenes) {
    const draft = showBusinessChainWhole(emptyBusinessChainDraft(), designLibrary, scene.key)
    const roles = new Map()
    for (const mode of ['mainline', 'exception', 'all']) {
      const source = singleChainDrawing(draft, designLibrary, mode)
      const { nodes } = projectChainRoutes(source, designLibrary, scene)
      assert(nodes.length > 0)
      assert.deepEqual(nodes.map(({ id }) => id), source.nodes.map(({ id }) => id))
      for (const { id, routeRole } of nodes) {
        const context = [scene.key, mode, id].join('/')
        assert(valid.has(routeRole), context)
        if (roles.has(id)) assert.equal(routeRole, roles.get(id), context)
        if (exceptions.has(scene.key) || designLibrary.byId.get(id).rejectionCommand) assert.equal(routeRole, 'exception_route', context)
        roles.set(id, routeRole)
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
  const ui = await createDesignerHarness(t)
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
  await click(root.querySelector('input[value="mainline"]'))
  await ui.flush()
  count()
  assert.equal(all('[data-route-lit], [data-legend-route][aria-pressed="true"]').length, 0)
  await click(root.querySelector('input[value="overview"]'))
  assert.equal(all('[data-legend-route], [data-design-node][data-route-role]').length, 0)
})

test('分支高亮只标记可见关系和两端节点，关闭后恢复原有画布与草稿', async (t) => {
  const harness = await createDesignerHarness(t)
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
  const harness = await createDesignerHarness(t)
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

test('查看步骤显示采购驳回图例，主干收起异常，明细始终展开全部节点', async (t) => {
  const ui = await createDesignerHarness(t)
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
    assert.equal(root.querySelector('[aria-label="流程探索画布"]').dataset.viewMode, 'exception')
  }
  const exception = '[data-current-legend] [data-path-meaning="exception"]'
  const rejected = '[data-design-node$=":reject_purchase_order"]'
  await reopen()
  assert(root.querySelector(rejected))
  assert(root.querySelector(exception))
  const count = () => root.querySelectorAll('[data-design-node]').length
  const branches = count()
  await click(root.querySelector('input[value="mainline"]'))
  assert.equal(root.querySelectorAll(rejected).length, 0)
  assert.equal(root.querySelectorAll(exception).length, 0)
  assert(count() < branches)
  await click(root.querySelector('input[value="all"]'))
  assert(count() > branches)
  assert(root.querySelector('[data-design-node="node:purchase_receipt"]'))
  await reopen()
  assert.equal(count(), branches)
})

test('在节点分栏核对前后状态，点同对象纠正动作只升档并定位，不隐藏画布', async (t) => {
  const ui = await createDesignerHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  await renderDesigner(ui, { Designer, catalog, initialRange: 'purchase_to_inventory' })
  const root = ui.container
  const graph = root.querySelector('[aria-label="链路探索"]')
  const click = async (button) => {
    assert(button)
    await ui.act(() => button.click())
    await ui.flush()
  }
  assert.doesNotMatch(root.textContent, /动作核对|返回流程图/u)
  assert.equal(root.querySelector('[aria-label="搜索本链动作"]'), null)
  await click(root.querySelector('input[value="mainline"]'))
  await click(graph.querySelector('[aria-label="查看节点：自动建立逐行待检 IQC"]'))
  await click([...root.querySelectorAll('button')].find((item) => item.textContent === '查看节点资料'))
  const facts = root.querySelector('[aria-label="登记动作：自动建立逐行待检 IQC"]')
  assert.match(facts.textContent, /前置状态 · 采购入库 · 草稿/u)
  assert.match(facts.textContent, /结果状态 · 质量检验 · 已提交/u)
  assert.match(facts.textContent, /相同对象的接续动作/u)
  const correction = '保留原判定，另建纠正待检'
  await click([...facts.querySelectorAll('button')].find((item) => item.textContent === correction))
  assert.equal(graph.hidden, false)
  assert.equal(graph.querySelector('[data-view-mode]').dataset.viewMode, 'exception')
  assert(graph.querySelector(`[aria-label="登记动作：${correction}"]`))
  assert.equal(graph.querySelectorAll('[aria-label="节点资料"] [data-business-flow]').length, 1)
  assert.equal(graph.querySelectorAll('[data-design-node][data-selected]').length, 1)
})

test('链内搜索限定当前链，清空筛选保留关键词和阅读视角', async (t) => {
  const harness = await createDesignerHarness(t)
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
  const harness = await createDesignerHarness(t)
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
