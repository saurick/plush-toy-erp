import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { Simulate } from 'react-dom/test-utils'
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../scripts/test/mermaidRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../config/devFlowStateCatalog.mjs'
import { CHAIN_DESIGN_WORKING_KEY as workingKey, CHAIN_EXPLORER_READING_KEY as readingKey } from '../components/flow-state/useBusinessChainDraft.mjs'

registerMermaidTestRenderer()

async function setup(t) {
  const ui = await createReactTestHarness(t)
  const { default: Explorer } = await import('./DevFlowExplorerPage.jsx')
  const { default: Guide } = await import('../components/flow-state/TaskFulfillmentGuide.jsx')
  const { default: MapSwitch } = await import('../components/flow-state/BusinessMapViewSwitch.jsx')
  const { default: Nav, DevPageHeaderNavigation, DevWorkspaceNavigation } = await import('../components/DevPageNav.jsx')
  const { ERPThemeProvider } = await import('../../common/theme/erpTheme.jsx')
  let location
  let navigate
  function App() {
    location = useLocation()
    navigate = useNavigate()
    return h(
      Routes,
      null,
      h(Route, { path: '/__dev/flow-explorer', element: h(Explorer) }),
      h(Route, {
        path: '/__dev/status-flows',
        element: h('div', null, h(Nav), h(DevPageHeaderNavigation), h(MapSwitch, { value: 'fulfillment' }), h(Guide, { businessCatalog: catalog })),
      })
    )
  }
  let revision = 0
  const render = async (entry = '/__dev/flow-explorer') => {
    await ui.render(
      h(
        MemoryRouter,
        {
          key: revision++,
          initialEntries: [entry],
          future: { v7_startTransition: true, v7_relativeSplatPath: true },
        },
        h(
          ERPThemeProvider,
          { browserStorageKey: 'flow-explorer-test-theme' },
          h(DevWorkspaceNavigation, null, h(App))
        )
      )
    )
    await ui.flush()
  }
  const click = async (name) => {
    const element = [...document.querySelectorAll('button,a,[role="menuitem"],label.ant-segmented-item')].find(
      (el) =>
        el.getAttribute('aria-label') === name ||
        el.textContent.replace(/\s/gu, '') === name
    )
    assert.ok(element, `找不到 ${name}`)
    await ui.act(async () => { element.click() })
    await ui.flush()
  }
  const back = async () => {
    await ui.act(() => navigate(-1))
    await ui.flush()
  }
  return { ui, render, click, back, location: () => location }
}

const previousDraft = {
  nodes: [{ id: 'node:sales_order', x: 96, y: 80, manual: true }],
  edges: [],
  presentation: { mode: 'all', highlightedRoles: [] },
}
const recent = JSON.stringify({ draft: previousDraft })

test('物料齐套在流程图内查看主步骤和调整回接，无独立查询入口', async (t) => {
  const app = await setup(t)
  const { container } = app.ui
  const hasPreparationButton = () => [...container.querySelectorAll('button')].some(
    (button) => !button.closest('[data-design-node]') && button.textContent.trim() === '物料齐套'
  )

  await app.render()
  assert.equal(hasPreparationButton(), false)

  await app.render('/__dev/flow-explorer?chain=production_to_inventory')
  assert.ok(container.querySelector('[data-design-node] [aria-label="查看节点：物料齐套"]'))
  assert.equal(hasPreparationButton(), false)

  const steps = container.querySelector('input[type="radio"][value="mainline"]')
  assert.ok(steps)
  await app.ui.act(async () => { steps.click() })
  await app.ui.flush()
  const exception = container.querySelector('input[aria-label="异常与回接"]')
  assert.ok(exception)
  await app.ui.act(async () => { exception.click() })
  await app.ui.flush()
  assert.equal(exception.checked, true)

  const recheck = container.querySelector('[aria-label="查看连线：调整数量或换料 → 复查物料齐套"]')
  assert.ok(recheck)
  assert.ok(container.querySelector('[aria-label="查看连线：复查物料齐套 → 调整数量或换料"]'))
  await app.ui.act(async () => { Simulate.keyDown(recheck, { key: 'Enter' }) })
  await app.ui.flush()
  assert.match(container.textContent, /调整成功后按当前生产单版本重读有效材料与可见库存/u)
  assert.equal(document.querySelector('[role="dialog"][aria-label="物料齐套"]') === null, true)
})

test('独立菜单默认浏览，打开编辑恢复草稿，页面往返和刷新保留本页草稿', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, recent)
  await app.render()
  assert.equal(window.sessionStorage.getItem(workingKey), null)
  assert.equal(app.ui.container.querySelectorAll('[data-design-node^="map:"]').length, 11)
  assert.equal(app.ui.container.querySelector('[role="tab"][aria-selected="true"]').textContent, '业务地图')
  assert.equal(app.ui.container.querySelector('h1').textContent, '流程探索')
  assert.equal(
    app.ui.container.querySelectorAll('[aria-label="专项链路内容"]').length,
    0
  )
  const tool = app.ui.container.querySelector('[aria-label="业务梳理工作入口"] a[href="/__dev/flow-explorer"]')
  assert.equal(tool?.textContent, '流程探索')
  assert.equal(tool.getAttribute('aria-current'), 'page')
  const views = app.ui.container.querySelectorAll('[aria-label="流程探索视图"] a')
  assert.deepEqual([...views].map((link) => link.textContent), ['业务地图', '实例跟踪', '设计草稿'])
  await app.click('设计草稿')
  assert.deepEqual(JSON.parse(window.sessionStorage.getItem(workingKey)).draft, previousDraft)
  await app.click('加入：预留现有成品')
  await app.click('关闭画布说明')
  const working = window.sessionStorage.getItem(workingKey)
  const nodeCount =
    app.ui.container.querySelectorAll('[data-design-node]').length
  assert.ok(nodeCount > 1)
  assert.ok(
    JSON.parse(working).draft.nodes.some(
      (node) => node.id === 'node:stock_reservation'
    )
  )
  await app.click('业务地图')
  await app.click('订单履约')
  assert.equal(app.location().pathname, '/__dev/status-flows')
  assert.ok(app.ui.container.querySelector('[aria-label="流程视图"]'))
  await app.click('链路图')
  assert.equal(app.location().pathname, '/__dev/flow-explorer')
  assert.deepEqual(JSON.parse(window.sessionStorage.getItem(workingKey)), JSON.parse(working))
  assert.equal(app.ui.container.querySelector('[aria-label="视图保存状态"]'), null)
  assert.deepEqual(JSON.parse(window.localStorage.getItem(workingKey)), JSON.parse(working))
  await app.render(app.location())
  await app.click('设计草稿')
  assert.equal(
    app.ui.container.querySelectorAll('[data-design-node]').length,
    nodeCount
  )
  assert.deepEqual(JSON.parse(window.sessionStorage.getItem(workingKey)), JSON.parse(working))
})

test('空白入口增加本页草稿，刷新保持各草稿，首次编辑才更新最近草稿', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, recent)
  window.sessionStorage.setItem(workingKey, recent)
  await app.render('/__dev/flow-explorer?new=blank')
  assert.equal(app.location().search, '?view=design')
  assert.equal(app.ui.container.querySelectorAll('[data-design-node]').length, 0)
  assert.match(app.ui.container.querySelector('[aria-label="当前探索范围"]').textContent, /尚未加载链路/u)
  const blank = window.sessionStorage.getItem(workingKey)
  assert.deepEqual(JSON.parse(blank), {
    draft: { nodes: [], edges: [], presentation: { mode: 'mainline', highlightedRoles: [], layout: 'lanes', layers: ['mainline'] } },
    sessionOnly: true,
    activeId: 2,
    otherDrafts: [{ id: 1, draft: previousDraft }],
  })
  assert.equal(window.localStorage.getItem(workingKey), recent)
  await app.render(app.location())
  assert.equal(app.ui.container.querySelector('[role="tab"][aria-selected="true"]').textContent, '设计草稿')
  assert.equal(app.ui.container.querySelectorAll('[data-design-node]').length, 0)
  assert.equal(window.sessionStorage.getItem(workingKey), blank)
  assert.equal(window.localStorage.getItem(workingKey), recent)
  await app.click('加入：老板批准用料')
  await app.click('关闭画布说明')
  const edited = window.sessionStorage.getItem(workingKey)
  assert.deepEqual(JSON.parse(window.localStorage.getItem(workingKey)), { draft: JSON.parse(edited).draft })
  assert.equal(Object.hasOwn(JSON.parse(edited), 'sessionOnly'), false)
  await app.render('/__dev/flow-explorer')
  await app.click('设计草稿')
  assert.equal(app.ui.container.querySelectorAll('[data-design-node]').length, 1)
  assert.deepEqual(JSON.parse(window.sessionStorage.getItem(workingKey)), JSON.parse(edited))
})

test('空白初始化暂存失败时保留显式入口，刷新不会误恢复复制来的原图', async (t) => {
  const app = await setup(t)
  const copied = recent
  window.localStorage.setItem(workingKey, recent)
  window.sessionStorage.setItem(workingKey, copied)
  const storage = window.sessionStorage
  const original = storage.setItem
  const restore = () => Object.defineProperty(storage, 'setItem', { configurable: true, value: original })
  Object.defineProperty(storage, 'setItem', { configurable: true, value: () => { throw new Error('quota') } })
  t.after(restore)
  await app.render('/__dev/flow-explorer?new=blank')
  assert.equal(app.ui.container.querySelectorAll('[data-design-node]').length, 0)
  assert.equal(app.location().search, '?new=blank')
  assert.match(app.ui.container.textContent, /自动保留失败/u)
  assert.equal(storage.getItem(workingKey), copied)
  await app.render('/__dev/flow-explorer?new=blank')
  assert.equal(app.ui.container.querySelectorAll('[data-design-node]').length, 0)
  restore()
  await app.click('重试自动保留')
  assert.equal(app.location().search, '?view=design')
  assert.equal(app.ui.container.querySelectorAll('[data-design-node]').length, 0)
  assert.deepEqual(JSON.parse(storage.getItem(workingKey)).draft.nodes, [])
  assert.equal(window.localStorage.getItem(workingKey), recent)
})

test('订单环节直达对应链路，返回来源时恢复环节和筛选', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, recent)
  const search = '?view=chain&flow_stage=incoming_quality&flow_role=purchase'
  await app.render({ pathname: '/__dev/status-flows', search })
  await app.click('在流程探索中查看链路')
  assert.equal(app.location().pathname, '/__dev/flow-explorer')
  assert.equal(app.location().search, '')
  const reading = JSON.parse(window.sessionStorage.getItem(readingKey))
  assert.equal(reading.map.scope, 'whole')
  assert.equal(reading.map.chainKey, 'purchase_to_inventory')
  assert.equal(window.sessionStorage.getItem(workingKey), null)
  assert.equal(window.localStorage.getItem(workingKey), recent)
  await app.back()
  assert.equal(app.location().pathname, '/__dev/status-flows')
  assert.equal(app.location().search, search)
  assert.equal(app.location().state.flowRestoreFrame.focus, '在流程探索中查看链路')
})

test('无效入口不改写本地视图，可继续上次探索', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, recent)
  await app.render(
    '/__dev/flow-explorer?chain=purchase_to_inventory&node=sales_order'
  )
  assert.match(app.ui.container.textContent, /不属于所选链路/u)
  assert.equal(window.sessionStorage.getItem(workingKey), null)
  assert.equal(window.localStorage.getItem(workingKey), recent)
  await app.click('继续上次探索')
  await app.click('设计草稿')
  assert.equal(
    app.ui.container.querySelectorAll('[data-design-node]').length,
    1
  )
  assert.deepEqual(JSON.parse(window.sessionStorage.getItem(workingKey)).draft, previousDraft)
})

test('编辑自动持久化且没有保存按钮或状态，关闭标签页后重新进入可恢复', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, recent)
  await app.render()
  await app.click('设计草稿')
  assert.equal([...app.ui.container.querySelectorAll('button')].some((button) => /保存视图|另存一份/u.test(button.textContent)), false)
  assert.equal(app.ui.container.querySelector('[aria-label="视图保存状态"]'), null)
  await app.click('加入：预留现有成品')
  await app.click('关闭画布说明')
  const working = window.sessionStorage.getItem(workingKey)
  assert.deepEqual(JSON.parse(window.localStorage.getItem(workingKey)), JSON.parse(working))
  window.sessionStorage.clear()
  await app.render()
  await app.click('设计草稿')
  assert.deepEqual(JSON.parse(window.sessionStorage.getItem(workingKey)), JSON.parse(working))
  assert.equal(app.ui.container.querySelectorAll('[data-design-node]').length, JSON.parse(working).draft.nodes.length)
})

test('编辑页新建和关闭空白页签，原草稿和撤销仍可使用', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, recent)
  await app.render()
  const header = () => app.ui.container.querySelector('.erp-chain-design__header')
  const tools = () => app.ui.container.querySelector('[role="group"][aria-label="设计草稿工具"]')
  const exportButton = () => app.ui.container.querySelector('[aria-label="画布视图操作"] [data-diagram-export-action="options"]')
  const newButton = () => [...(tools()?.querySelectorAll('button') || [])].find((item) => item.textContent === '新建空白视图')
  assert.equal(Boolean(newButton()), false)
  await app.click('设计草稿')
  assert.ok(newButton())
  await app.click('加入：预留现有成品')
  await app.click('关闭画布说明')
  const working = window.sessionStorage.getItem(workingKey)
  const locationKey = app.location().key
  assert.equal(exportButton()?.disabled, false)
  assert.equal(tools().querySelector('button[aria-label="导出当前范围"]'), null)
  assert.equal(header().querySelector('button[aria-label="导出当前范围"]'), null)
  assert.equal(header().querySelector('button[aria-label="更多视图操作"]'), null)
  assert.equal(document.querySelector('a[href="/__dev/flow-explorer?new=blank"]'), null)
  await app.click('新建空白视图')
  assert.equal(app.location().key, locationKey)
  const tabs = app.ui.container.querySelector('[aria-label="草稿页签"]')
  assert.equal(tabs.querySelector('[aria-selected="true"]').textContent.trim(), '草稿 2')
  assert.equal(app.ui.container.querySelectorAll('[data-design-node]').length, 0)
  assert.equal(exportButton()?.disabled, true)
  assert.deepEqual(JSON.parse(window.sessionStorage.getItem(workingKey)).otherDrafts, [{ id: 1, ...JSON.parse(working) }])
  await app.click('关闭当前草稿页签')
  assert.equal(app.ui.container.querySelector('[aria-label="草稿页签"]'), null)
  assert.equal(window.sessionStorage.getItem(workingKey), working)
  assert.equal(window.localStorage.getItem(workingKey), working)
  assert.equal([...app.ui.container.querySelectorAll('button')].find((item) => item.textContent === '撤销')?.disabled, false)
})

test('自动保留失败保留页面内容和原存储，显式重试成功后可重新进入恢复', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, recent)
  await app.render()
  await app.click('设计草稿')
  const before = window.localStorage.getItem(workingKey)
  const storage = window.localStorage
  const original = storage.setItem
  const restore = () => Object.defineProperty(storage, 'setItem', { configurable: true, value: original })
  Object.defineProperty(storage, 'setItem', { configurable: true, value: function setItem(key, value) { if (key === workingKey) throw new Error('quota'); return original.call(this, key, value) } })
  t.after(restore)
  await app.click('加入：预留现有成品')
  await app.click('关闭画布说明')
  assert.match(app.ui.container.textContent, /自动保留失败/u)
  assert.equal(window.localStorage.getItem(workingKey), before)
  assert.equal(window.sessionStorage.getItem(workingKey), before)
  assert.ok(app.ui.container.querySelectorAll('[data-design-node]').length > 1)
  restore()
  await app.click('重试自动保留')
  const latest = window.localStorage.getItem(workingKey)
  assert.notEqual(latest, before)
  window.sessionStorage.clear()
  await app.render()
  await app.click('设计草稿')
  assert.deepEqual(JSON.parse(window.sessionStorage.getItem(workingKey)), JSON.parse(latest))
  assert.equal(app.ui.container.querySelectorAll('[data-design-node]').length, JSON.parse(latest).draft.nodes.length)
})

test('仅有历史收藏时直接进入全流程地图，在画布工具栏导出', async (t) => {
  const app = await setup(t)
  const key = 'plush-workbench:business-chain-design'
  const original = JSON.stringify([{ id: 'old-view', name: '11', draft: previousDraft }])
  window.localStorage.setItem(key, original)
  await app.render()
  assert.equal(JSON.parse(window.sessionStorage.getItem(readingKey)).map.chainKey, 'all')
  assert.equal(window.sessionStorage.getItem(workingKey), null)
  assert.equal(!!app.ui.container.querySelector('[aria-label="选择收藏视图"]'), false)
  const header = app.ui.container.querySelector('.erp-chain-design__header')
  const toolbar = app.ui.container.querySelector('[role="group"][aria-label="链路探索工具"]')
  assert.equal(app.ui.container.querySelector('[aria-label="画布视图操作"] [data-diagram-export-action="options"]')?.disabled, false)
  assert.equal(toolbar.querySelector('button[aria-label="导出当前范围"]'), null)
  assert.equal(header.querySelector('button[aria-label="导出当前范围"]'), null)
  assert.equal(header.querySelector('button[aria-label="更多视图操作"]'), null)
  assert.equal(window.localStorage.getItem(key), original)
})

test('首次编辑继承浏览范围，草稿编辑与浏览范围分别保留', async (t) => {
  const app = await setup(t)
  await app.render()
  const root = app.ui.container
  const modeTabs = root.querySelector('[aria-label="流程探索视图"]')
  await app.click('查看步骤：销售受理到生产准备')
  const browsing = window.sessionStorage.getItem(readingKey)
  assert.equal(JSON.parse(browsing).map.chainKey, 'sales_to_production')
  await app.click('设计草稿')
  assert.equal(root.querySelector('[aria-label="流程探索视图"]') === modeTabs, true)
  const inherited = window.sessionStorage.getItem(workingKey)
  assert.equal(JSON.parse(inherited).draft.map.chainKey, 'sales_to_production')
  await app.click('查看节点：完成订单工程资料')
  await app.click('移出画布')
  const working = window.sessionStorage.getItem(workingKey)
  await app.click('业务地图')
  assert.equal(window.sessionStorage.getItem(readingKey), browsing)
  assert.equal(window.sessionStorage.getItem(workingKey), working)
  assert.equal([...root.querySelectorAll('button')].some((item) => item.textContent === '撤销'), false)
  await app.click('设计草稿')
  assert.equal(window.sessionStorage.getItem(workingKey), working)
  await app.click('撤销')
  assert.equal(window.sessionStorage.getItem(workingKey), inherited)
  assert.equal(window.sessionStorage.getItem(readingKey), browsing)
})

test('从编辑切回浏览后关闭节点详情，焦点返回重新渲染的查找行', async (t) => {
  const app = await setup(t)
  await app.render()
  const search = app.ui.container.querySelector('input[aria-label="搜索链路或业务节点"]')
  await app.ui.act(() => {
    search.value = '销售订单'
    Simulate.change(search)
  })
  await app.click('搜索')
  const original = app.ui.container.querySelector('[aria-label="查看：销售订单"]')
  assert.ok(original)
  await app.click('查看：销售订单')
  await app.click('设计草稿')
  await app.click('业务地图')
  const restored = app.ui.container.querySelector('[aria-label="查看：销售订单"]')
  assert.equal(Boolean(restored && restored !== original), true)
  await app.click('关闭画布说明')
  assert.equal(document.activeElement === restored, true)
})
