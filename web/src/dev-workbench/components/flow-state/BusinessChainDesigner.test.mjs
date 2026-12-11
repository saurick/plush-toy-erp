import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { MemoryRouter, useSearchParams } from 'react-router-dom'
import { Simulate } from 'react-dom/test-utils'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../../scripts/test/mermaidRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary } from '../../config/devBusinessChainDesign.mjs'
import { CHAIN_DESIGN_WORKING_KEY as workingKey } from './useBusinessChainDraft.mjs'

registerMermaidTestRenderer()
const designLibrary = buildBusinessChainDesignLibrary(catalog)

function DesignerWorkspace({ Designer, ...props }) {
  const [params, setParams] = useSearchParams()
  return h(Designer, {
    ...props,
    library: designLibrary,
    startBlank: params.get('new') === 'blank',
    startDesign: params.get('view') === 'design',
    onEntryApplied: () => setParams({ view: 'design' }, { replace: true }),
    onWorkspaceModeChange: (mode) => setParams(mode === 'edit' ? { view: 'design' } : {}),
  })
}

async function renderDesigner(harness, { Designer, key, startBlank, ...props }) {
  const { DevWorkspaceNavigation } = await import('../DevPageNav.jsx')
  return harness.render(h(
    MemoryRouter,
    { key, initialEntries: [`/__dev/flow-explorer${startBlank ? '?new=blank' : ''}`] },
    h(DevWorkspaceNavigation, null, h(DesignerWorkspace, { Designer, ...props }))
  ))
}

async function chooseAction(harness, name) {
  const item = [...harness.container.querySelectorAll('button')].find((node) => node.textContent === name)
  assert(item, name)
  await harness.act(() => item.click())
  await harness.flush()
}

async function openEditor(harness) {
  const tab = [...harness.container.querySelectorAll('[role="tab"]')].find((node) => node.textContent === '设计草稿')
  assert(tab)
  await harness.act(() => tab.click())
  await harness.flush()
}

test('节点首屏显示本节点的对象关系、核对项和拆分后的正式结果', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Details } = await import('./BusinessChainDesignDetails.jsx')
  const { buildBusinessChainDesignLibrary } = await import('../../config/devBusinessChainDesign.mjs')
  const library = buildBusinessChainDesignLibrary(catalog)
  const cases = [
    ['node:purchase_payable_draft', {
      形成此对象: '生成采购应付草稿',
      使用或引用此对象: '过账采购应付',
    }],
    ['step:finished_quality:requires:packaging_confirmation', {
      上游业务输入: '成品质量关口',
      交接对象: '确认包装用料',
    }],
    ['action:receivable_draft:posts_fact:receivable:invoice', {
      上游业务输入: '发票草稿',
      前置状态: '出货单为“已出货”',
      业务产出: '已过账发票',
      状态变化: '业务财务事实为“草稿” → 业务财务事实为“已过账”',
    }],
  ]
  for (const [key, expected] of cases) {
    await harness.render(h(Details, { key, catalog, library, node: library.byId.get(key), draft: { nodes: [] }, onCanvas: true }))
    const region = harness.container.querySelector('[aria-label="输入与输出"]')
    const facts = Object.fromEntries([...region.querySelectorAll('dl > div')].map((row) => [
      row.querySelector('dt').textContent, row.querySelector('dd').textContent,
    ]))
    assert.equal(harness.container.querySelector('[role="tab"][aria-selected="true"]').textContent, '上下游')
    for (const [label, value] of Object.entries(expected)) assert.equal(facts[label], value, key)
    if (expected.交接对象) assert.equal(Object.hasOwn(facts, '业务产出'), false)
  }
})

test('部分载入的视图切换颗粒度只改显示，保留关系、手动坐标与自动记录', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  const { buildBusinessChainDesignLibrary } = await import('../../config/devBusinessChainDesign.mjs')
  const source = buildBusinessChainDesignLibrary(catalog).nodes.find((node) => node.label === '提交委外订单')
  const draft = { nodes: [{ id: source.id, x: -80, y: 96, manual: true }], edges: [] }
  window.localStorage.setItem(workingKey, JSON.stringify({ draft }))
  await renderDesigner(harness, { Designer, catalog })
  await openEditor(harness)
  const root = harness.container
  const working = () => JSON.parse(window.sessionStorage.getItem(workingKey)).draft
  const group = root.querySelector('[role="radiogroup"][aria-labelledby]')
  for (const [label, mode] of [['节点明细', 'all'], ['链路概览', 'overview'], ['业务步骤', 'mainline']]) {
    const option = [...group.querySelectorAll('label')].find((item) => item.querySelector('strong')?.textContent === label)?.querySelector('input')
    assert(option, label)
    await harness.act(() => option.click())
    await harness.flush()
    assert.equal(working().presentation.mode, mode)
    assert.deepEqual(working().nodes, draft.nodes)
    assert.deepEqual(working().edges, draft.edges)
    assert.equal(working().map, undefined, '切换显示不会隐式初始化范围或载入关联内容')
  }
  const undo = [...root.querySelectorAll('button')].find((node) => node.textContent === '撤销')
  assert(undo)
  assert.equal(undo.disabled, true, '显示切换不占编辑历史')
  const saved = JSON.parse(window.localStorage.getItem(workingKey)).draft
  assert.deepEqual(saved.nodes, draft.nodes)
  assert.deepEqual(saved.edges, draft.edges)
  assert.equal(saved.presentation.mode, 'mainline')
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
    window.localStorage.setItem(workingKey, JSON.stringify({ draft }))
    await renderDesigner(harness, { Designer, catalog })
    await openEditor(harness)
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

test('拖入单个业务步骤即可探索规则、状态、任务并保存展开后的视图', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  const root = harness.container
  await renderDesigner(harness, { Designer, catalog, startBlank: true })
  const button = (name) =>
    [...document.querySelectorAll('button')].find(
      (item) =>
        item.getAttribute('aria-label') === name ||
        item.textContent.replace(/\s/gu, '') === name
    )
  const click = async (name) => {
    assert(button(name), `找不到 ${name}`)
    await harness.act(() => button(name).click())
    await harness.flush()
  }
  const working = () =>
    JSON.parse(window.sessionStorage.getItem(workingKey)).draft
  const tab = async (name) => {
    const item = [
      ...root.querySelectorAll('[aria-label="节点信息"] [role="tab"]'),
    ].find((node) => node.textContent === name)
    assert(item)
    await harness.act(() => item.click())
    await harness.flush()
  }
  assert.equal(!!button('加入：来料检验与材料入库'), false)
  assert(button('加入：老板批准用料'))
  assert(button('加入：财务批准采购'))
  await click('加入：IQC 确认本行检验通过')
  assert.equal(working().map.visibleIds.length, 1)
  assert(
    root
      .querySelector('[aria-label="已登记下游"]')
      .textContent.includes('仓库确认本次合格行入库')
  )
  await tab('接入规则')
  assert(
    root.querySelector('[role="dialog"]').textContent.includes('通过只确认品质')
  )
  await tab('状态')
  assert(
    root
      .querySelector('.erp-chain-design__state-preview')
      .textContent.includes('检验')
  )
  await tab('上下游')
  await click('显示直接下游')
  assert.equal(working().map.visibleIds.length, 2)
  assert.equal(root.querySelectorAll('[data-design-edge]').length, 1)
  const originalPosition = working().nodes[0]
  await click('显示直接上游')
  assert(working().map.visibleIds.length > 2)
  assert(!working().map.visibleIds.includes('node:purchase_order'))
  assert.deepEqual(working().nodes[0], originalPosition)
  await click('关闭画布说明')
  await chooseAction(harness, '撤销')
  assert.equal(working().map.visibleIds.length, 2)
  await chooseAction(harness, '重做')
  assert(working().map.visibleIds.length > 2)
  const expanded = working()
  await click('查看节点：IQC 确认本行检验通过')
  await click('移出画布')
  await chooseAction(harness, '撤销')
  assert.deepEqual(working(), expanded)
  await renderDesigner(harness, { Designer, catalog, key: 'reload' })
  await openEditor(harness)
  assert.deepEqual(working(), expanded)
  await click('筛选业务节点 · 业务步骤')
  await click('全库')
  await click('全部')
  await click('收起')
  await click('加入：按业务分支创建岗位任务')
  await tab('任务与单据')
  assert(
    root
      .querySelector('[aria-label="具体岗位任务"]')
      .textContent.includes('工程资料')
  )
  assert(
    root
      .querySelector('[aria-label="具体岗位任务"]')
      .textContent.includes('订单审批')
  )
})

test('损坏视图保留现场并显示错误，编辑画布不覆盖原存储', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  window.localStorage.setItem(workingKey, '{broken')
  await renderDesigner(harness, { Designer, catalog })
  await openEditor(harness)
  assert(
    harness.container
      .querySelector('[role="alert"]')
      .textContent.includes('上次草稿无法读取')
  )
  assert.equal(window.localStorage.getItem(workingKey), '{broken')
  await harness.act(() =>
    harness.container.querySelector('[aria-label="加入：预留现有成品"]').click()
  )
  await harness.flush()
  assert.equal(window.localStorage.getItem(workingKey), '{broken')
  assert.equal(
    harness.container.querySelectorAll('[data-design-node]').length,
    1
  )
  await chooseAction(harness, '新建空白视图')
  assert.equal(harness.container.querySelectorAll('[data-design-node]').length, 0)
  assert.deepEqual(JSON.parse(window.sessionStorage.getItem(workingKey)).otherDrafts, [{ id: 1, unreadable: '{broken' }])
  assert.equal(window.localStorage.getItem(workingKey), '{broken')
})

test('节点库分组筛选即时生效，来源链路联动全库，清空保留关键词和阅读视角', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Designer } = await import('./BusinessChainDesigner.jsx')
  await renderDesigner(harness, { Designer, catalog, startBlank: true })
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
  await click(root, '加入：IQC 确认本行检验通过')
  await click(root, '关闭画布说明')
  const before = window.sessionStorage.getItem(workingKey)
  await click(root, '筛选业务节点 · 业务步骤')
  const dialog = document.querySelector(
    '[aria-label="筛选业务节点"][role="dialog"]'
  )
  assert(dialog)
  const perspectives = dialog.querySelector('[aria-label="常用视角"]')
  const scope = dialog.querySelector('[aria-label="节点库范围"]')
  const resultSummary = root.querySelector('.erp-chain-design__library-summary')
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
      .querySelector('[aria-label="可加入的节点"]')
      .textContent.includes('工程资料')
  )
  assert(
    !root
      .querySelector('[aria-label="可加入的节点"]')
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
  const search = root.querySelector('input[aria-label="搜索节点库"]')
  await harness.act(() => {
    search.value = '工程'
    Simulate.change(search)
  })
  await harness.flush()
  await click(root.querySelector('[aria-label="查找可加入节点"]'), '搜索')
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
  assert.equal(window.sessionStorage.getItem(workingKey), before)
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
