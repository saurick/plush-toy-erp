import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { Simulate } from 'react-dom/test-utils'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../../scripts/test/mermaidRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary } from '../../config/devBusinessChainDesign.mjs'
import { buildBusinessComposition } from '../../config/devBusinessComposition.mjs'
import { buildBusinessScenes } from '../../config/devBusinessScenes.mjs'
import { CHAIN_EXPLORER_READING_KEY as readingKey } from './useBusinessChainReading.mjs'

registerMermaidTestRenderer()
const designLibrary = buildBusinessChainDesignLibrary(catalog)

async function renderDesigner(harness, { Designer, ...props }) {
  const { DevWorkspaceNavigation } = await import('../DevPageNav.jsx')
  return harness.render(h(
    MemoryRouter,
    { initialEntries: ['/__dev/flow-explorer?chain=all'] },
    h(DevWorkspaceNavigation, null, h(Designer, { ...props, library: designLibrary }))
  ))
}

test('节点首屏显示本节点的对象关系、核对项和拆分后的正式结果', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Details } = await import('./BusinessChainDesignDetails.jsx')
  const library = designLibrary
  const entries = buildBusinessComposition(catalog, library, buildBusinessScenes(catalog, library))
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
      await harness.render(h(MemoryRouter, null, h(Details, { catalog, library, node, onCanvas: true })))
      const check = harness.container.querySelector('a[href*="view=tracking"]')
      assert.equal(check?.getAttribute('href'), `/__dev/status-flows?view=tracking&chain=${node.chainKey}&node=${node.source.key}`)
    }
    await harness.render(h(MemoryRouter, null, h(Details, { key, catalog, library, entry: entries.get(key) })))
    const region = harness.container.querySelector('[aria-label="输入与输出"]')
    const facts = Object.fromEntries([...region.querySelectorAll('dl > div')].map((row) => [
      row.querySelector('dt').textContent, row.querySelector('dd').textContent,
    ]))
    const map = region.querySelector('[aria-label="输入、办理与结果"]')
    assert.equal(map.querySelector('[aria-current="true"] strong').textContent, node.label)
    assert.equal(harness.container.querySelector('[role="tab"][aria-selected="true"]').textContent, '办理路径')
    for (const button of map.querySelectorAll('button')) {
      const value = button.querySelector('strong').textContent.trim()
      for (const label of Object.keys(expected)) {
        if (button.getAttribute('aria-label').includes(` ${label} `)) {
          assert.equal(facts[label], undefined, `${key} 重复展示${label}`)
          facts[label] = value
        }
      }
    }
    for (const [label, value] of Object.entries(expected)) assert.equal(facts[label], value, key)
    if (expected.交接对象 || expected.原事实引用) assert.doesNotMatch(region.textContent, /业务产出/u)
  }
})

test('节点库接入规则按动作画图，审批独立预览及切换画布高亮', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Details } = await import('./BusinessChainDesignDetails.jsx')
  const library = designLibrary
  const entries = buildBusinessComposition(catalog, library, buildBusinessScenes(catalog, library))
  const root = ui.container
  const entry = entries.get('step:purchase_receipt:creates_fact_draft:purchase_quality')
  const render = async (props) => {
    await ui.render(h(MemoryRouter, null, h(Details, { catalog, library, ...props })))
    await ui.flush()
  }
  const click = async (selector, label) => {
    const target = [...root.querySelectorAll(selector)].find((item) => item.textContent.includes(label))
    assert.ok(target, label)
    await ui.act(() => target.click())
    await ui.flush()
  }
  const selectOutcome = async (label) => {
    const paths = root.querySelector('[role="tablist"][aria-label="审批结果路径"]')
    assert.ok(paths)
    const target = [...paths.querySelectorAll('[role="tab"]')].find((item) => item.textContent.trim() === label)
    assert.ok(target, label)
    await ui.act(() => target.click())
    await ui.flush()
    assert.equal(target.getAttribute('aria-selected'), 'true')
  }
  await render({ entry, initialTab: 'rules' })
  const map = root.querySelector('[aria-label="接入规则图"]')
  assert.match(map.querySelector('[aria-label="触发条件"]').textContent, /仓库保存收货实点.*采购入库.*草稿/u)
  assert.match(map.querySelector('[aria-label="办理结果"]').textContent, /质量检验.*已提交.*待检记录.*品质待办/u)
  assert.match(map.querySelector('[aria-label="拦截与恢复"]').textContent, /失败.*不保留部分待检记录/u)
  await click('button', '1 条规则')
  assert.match(root.textContent, /逐行检验与待入库交接/u)
  assert.doesNotMatch(root.textContent, /节点编号、规则与实现|\.go\b|\.md\b|server\//u)
  await click('button', '交接条件')
  assert.ok(root.querySelector('[aria-label="已登记上游"]'))
  assert.equal(Boolean(root.querySelector('[aria-label="办理依据"]')), false)
  await click('[role=tab]', '审批')
  await selectOutcome('驳回')
  await click('[role=tab]', '办理路径')

  const highlights = []
  await render({ key: 'canvas', node: entry.node, onCanvas: true, onHighlight: (ids) => highlights.push(ids) })
  await click('[role=tab]', '审批')
  const highlighted = (key) => highlights.at(-1).some((id) => id.endsWith(`:${key}`))
  assert.equal(highlighted('approve_purchase_order'), true)
  assert.equal(highlighted('reject_purchase_order'), true)
  await selectOutcome('驳回')
  assert.equal(highlighted('reject_purchase_order'), true)
  assert.equal(highlighted('approve_purchase_order'), false)
  await selectOutcome('通过')
  assert.equal(highlighted('approve_purchase_order'), true)
  assert.equal(highlighted('reject_purchase_order'), false)
  await click('[role=tab]', '上下游')
  assert.equal(highlights.at(-1), null)
})

test('分支高亮只标记可见关系和两端节点，关闭后恢复原有画布与草稿', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  const { showBusinessChainWhole } = await import('../../config/devBusinessChainMap.mjs')
  const { emptyBusinessChainDraft } = await import('../../config/devBusinessChainDesign.mjs')
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), designLibrary, 'all')
  draft.presentation = { mode: 'all', layout: 'lanes', highlightedRoles: [], layers: ['mainline', 'exception', 'correction'] }
  window.sessionStorage.setItem(readingKey, JSON.stringify(draft))
  await renderDesigner(harness, { Designer, catalog })
  const root = harness.container
  const toggle = [...root.querySelectorAll('button')].find((item) => item.textContent === '突出分支与回接')
  const links = [...root.querySelectorAll('[data-design-edge]')]
  const branches = links.filter((element) => ['exception', 'correction'].includes(element.dataset.designEdge))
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
    await harness.act(() => toggle.click())
    await harness.flush()
    assert.equal(toggle.getAttribute('aria-pressed'), String(enabled))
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
    draft.presentation = { mode: 'overview', highlightedRoles: [], layout: savedLayout }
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
    await click('用途与交接')
    assert.match(root.querySelector('.erp-chain-design__card').textContent, /从什么开始/)
    await click('关闭画布说明')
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

test('节点库分组筛选即时生效，来源链路联动全库，清空保留关键词和阅读视角', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  await renderDesigner(harness, { Designer, catalog, initialRange: 'purchase_to_inventory' })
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
  await click(root, '节点目录')
  const before = window.sessionStorage.getItem(readingKey)
  await click(root, '筛选业务节点 · 全部')
  const dialog = document.querySelector(
    '[aria-label="筛选业务节点"][role="dialog"]'
  )
  assert(dialog)
  const perspectives = dialog.querySelector('[aria-label="常用视角"]')
  const scope = dialog.querySelector('[aria-label="节点库范围"]')
  const resultSummary = root.querySelector('.erp-chain-design__library-summary')
  await click(scope, '当前链')
  assert.equal(findButton(scope, '当前链').getAttribute('aria-pressed'), 'true')
  await click(dialog, '委外发料到回货应付')
  assert.equal(findButton(scope, '全库').getAttribute('aria-pressed'), 'true')
  assert.match(resultSummary.textContent, /全库.*来源链路：委外发料到回货应付/u)
  await click(dialog, '清空来源链路')
  assert.equal(findButton(scope, '全库').getAttribute('aria-pressed'), 'true')
  assert.doesNotMatch(resultSummary.textContent, /来源链路/u)
  await click(perspectives, '岗位任务')
  const domainFilter = dialog.querySelector('[aria-label="按业务领域筛选"]')
  await click(domainFilter, '工程')
  assert.equal(findButton(domainFilter, '工程').getAttribute('aria-pressed'), 'true')
  assert.doesNotMatch(dialog.textContent, /业务领域：工程/u)
  await click(domainFilter, '全部')
  assert.equal(findButton(domainFilter, '全部').getAttribute('aria-pressed'), 'true')
  assert.match(resultSummary.textContent, /^全库 · 岗位任务$/u)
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
  assert.equal(filterTrigger.querySelector('.erp-control-count').textContent, '3')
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
    nodeScope: 'all',
    setNodeScope() {},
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
  const reset = [...root.querySelectorAll('button')].find((button) => button.textContent === '查看全部节点')
  await harness.act(() => reset.click())
  assert.equal(search.value, '')
})
