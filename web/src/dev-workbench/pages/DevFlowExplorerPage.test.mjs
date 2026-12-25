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
import { productionWipFixture } from '../../../scripts/test/productionWipFixture.mjs'
import { RpcErrorCode } from '../../common/consts/errorCodes.js'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { canReadProductionProcess } from '../../erp/utils/productionRecordViews.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../config/devFlowStateCatalog.mjs'
import { CHAIN_EXPLORER_READING_KEY as readingKey } from '../components/flow-state/useBusinessChainReading.mjs'

registerMermaidTestRenderer()

async function setup(t) {
  const ui = await createReactTestHarness(t)
  // The connection legend subscribes to the document's font loading events.
  document.fonts ??= new window.EventTarget()
  const { default: Explorer } = await import('./DevFlowExplorerPage.jsx')
  const { default: Guide } = await import('../components/flow-state/TaskFulfillmentGuide.jsx')
  const { default: MapSwitch, BusinessMapNavigation } = await import('../components/flow-state/BusinessMapViewSwitch.jsx')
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
      h(
        Route,
        { element: h(BusinessMapNavigation) },
        h(Route, { path: '/__dev/flow-explorer', element: h(Explorer) }),
        h(Route, {
          path: '/__dev/status-flows',
          element: h('div', null, h(Nav), h(DevPageHeaderNavigation), h(MapSwitch, { value: 'fulfillment' }), h(Guide, { businessCatalog: catalog })),
        })
      )
    )
  }
  let revision = 0
  const render = async (entry = '/__dev/flow-explorer?chain=all') => {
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
  const click = async (name, within = document) => {
    const element = [...within.querySelectorAll('button,a,[role="menuitem"],label.ant-segmented-item')].find(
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

const workingKey = 'plush-workbench:business-chain-design:working'
const previousDraft = {
  nodes: [{ id: 'node:sales_order', x: 96, y: 80, manual: true }],
  edges: [],
  presentation: { mode: 'all' },
}
const recent = JSON.stringify({ draft: previousDraft })

test('物料齐套继续在流程图内查看主步骤和调整回接', async (t) => {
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
  assert.equal(container.querySelector('button[data-picker="relations"]'), null)
  const recheck = container.querySelector('[aria-label="查看连线：调整数量或换料 → 复查物料齐套"]')
  assert.ok(recheck)
  assert.equal(recheck.getAttribute('data-wire-kind'), 'return')
  // 直接调整使用已发布生产单，齐套复查是调整后的读取。
  assert.equal(container.querySelector('[aria-label="查看连线：复查物料齐套 → 调整数量或换料"]') === null, true)
  await app.ui.act(async () => { Simulate.keyDown(recheck, { key: 'Enter' }) })
  await app.ui.flush()
  assert.match(container.textContent, /调整成功后按需读取生产单当前版本的有效用料与可见库存/u)
  assert.match(container.textContent, /齐套结果只用于用料核对。开工按在制批次的工序条件校验/u)
  assert.equal(document.querySelector('[role="dialog"][aria-label="物料齐套"]') === null, true)
})

test('从齐套环节核对 ERP 原单和入库流水', async (t) => {
  const app = await setup(t)
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=prepare')
  await app.click('核对齐套与采购入库')
  const dialog = document.querySelector('[role="dialog"]')
  assert.ok(dialog)
  assert.match(dialog.textContent, /核对同一张生产单/u)
  assert.match(dialog.textContent, /生产单号或 ID/u)
  assert.match(dialog.textContent, /采购收货单号或 ID/u)
  assert.equal(dialog.querySelector('button[type="submit"]').disabled, true)
  assert.equal(app.location().search.includes('stage=prepare'), true)
})

function mockProductionReadback(t, overrides = {}) {
  const wip = productionWipFixture()
  const order = wip.production_order
  const preparation = {
    production_order_id: order.id,
    order_version: order.version,
    inventory_scope: 'ALL',
    state: 'SHORT',
    unknown_reason: '',
    items: [{
      material_id: 301,
      material_code: 'FABRIC-BROWN',
      material_name: '棕色短毛绒布',
      unit_id: 302,
      unit_name: '米',
      planned_quantity: '60',
      issued_quantity: '0',
      remaining_quantity: '60',
      issuable_quantity: '20',
      shortage_quantity: '40',
    }],
  }
  const defaults = {
    list_production_orders: { production_orders: [{ ...order, id: 8, order_no: `${order.order_no}-B` }, order], total: 2, limit: 20, offset: 0 },
    get_production_order: { production_order: order },
    get_production_order_preparation: preparation,
    get_production_wip: wip,
  }
  const calls = []
  t.mock.method(globalThis, 'fetch', async (_url, { body, signal }) => {
    const { id, method, params } = JSON.parse(body)
    calls.push({ method, params, signal })
    assert.equal(Object.hasOwn(defaults, method), true, `意外的 ERP 方法 ${method}`)
    const result = overrides[method] ? await overrides[method](defaults[method], params) : { code: 0, data: defaults[method] }
    return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }))
  })
  return calls
}

async function submitProductionReadback(app, dialog, reference) {
  const input = dialog.querySelector('input')
  await app.ui.act(() => { input.value = reference; Simulate.change(input) })
  await app.ui.act(() => Simulate.submit(dialog.querySelector('form')))
  await app.ui.flush()
}

test('岗位分工和全部步骤就地查阅，选择其他环节仍保留原路线图', async (t) => {
  const app = await setup(t)
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=release')
  const route = document.querySelector('.erp-scene__route')
  assert.equal(Boolean(route), true)
  assert.equal(document.querySelectorAll('[aria-label="场景展示方式"]').length, 0)
  await app.click('岗位分工')
  const matrix = document.querySelector('.erp-scene__lanes')
  assert.match(matrix.textContent, /生产经理/u)
  await app.click('提交在制变更', matrix)
  assert.equal(document.querySelector('.erp-scene__route') === route, true)
  assert.equal(new URLSearchParams(app.location().search).get('display'), 'route')
  assert.equal(document.querySelectorAll('.app-panel-open .erp-scene__lanes').length, 0)
  assert.equal(new URLSearchParams(app.location().search).get('stage'), 'replan')
  const review = document.querySelector('svg[aria-label="在制变更岗位泳道"]')
  assert.equal(review.querySelectorAll('[data-gateway="exclusive"]').length, 3)
  await app.ui.act(() => Simulate.click(review.querySelector('[aria-label="生产经理审批变更"]')))
  await app.ui.flush()
  await app.click('全部步骤')
  const selected = document.querySelector('.erp-scene__model tr[data-active="true"]')
  assert.match(selected.textContent, /生产经理审批变更/u)
  await app.ui.act(() => selected.click())
  await app.ui.flush()
  assert.equal(new URLSearchParams(app.location().search).get('display'), 'route')
  assert.equal(document.querySelector('.erp-scene__route') === route, true)
  assert.equal(review.querySelector('[aria-pressed="true"]').getAttribute('aria-label'), '生产经理审批变更')
})

test('同单读回从下达场景读取原单、齐套与工序，关闭后恢复阅读位置', async (t) => {
  const app = await setup(t)
  const { setToken } = await import('../../common/auth/auth.js')
  setToken('production-readback-test')
  const calls = mockProductionReadback(t)
  await app.render(`/__dev/flow-explorer?${new URLSearchParams({
    scene: 'production_to_inventory', stage: 'release', at: 'step:released_production_order:posts_fact:wip_batch', display: 'route',
  })}`)
  const { search } = app.location()
  const opener = [...app.ui.container.querySelectorAll('button')].find((button) => button.textContent === '核对生产单与工序')
  assert.equal(Boolean(opener), true)
  await app.click('核对生产单与工序')
  const dialog = document.querySelector('[role="dialog"]')
  await submitProductionReadback(app, dialog, 'PO-SEW-001')

  assert.deepEqual(calls.map(({ method, params }) => [method, params]), [
    ['list_production_orders', { keyword: 'PO-SEW-001', limit: 20 }],
    ['get_production_order', { production_order_id: 7 }],
    ['get_production_order_preparation', { production_order_id: 7 }],
    ['get_production_wip', { production_order_id: 7 }],
  ])
  assert.match(dialog.querySelector('[aria-label="生产单"]').textContent, /PO-SEW-001.*已发布.*齐套与工序分别读取/u)
  assert.match(dialog.querySelector('[aria-label="生产单物料齐套结果"]').textContent, /棕色短毛绒布/u)
  assert.match(dialog.querySelector('[aria-label="在制批次与工序"]').textContent, /WIP-001布料加工检验合格.*WIP-002车缝待品质检验/u)
  assert.equal(dialog.querySelector('a[href="/erp/production/orders?production_order_id=7"]')?.target, '_blank')
  assert.equal(dialog.querySelector('a[href="/erp/production/progress?display=process&source_type=PRODUCTION_ORDER&source_id=7"]')?.target, '_blank')
  assert.equal(app.location().search, search)
  await app.click('关闭', dialog)
  await app.ui.act(() => new Promise((resolve) => window.requestAnimationFrame(resolve)))
  assert.equal(document.activeElement === opener, true)
  assert.equal(app.location().search, search)
})

test('同单读回保留可读的齐套，单独提示在制无权或未接通并在换账号时丢弃旧回复', async (t) => {
  const app = await setup(t)
  const { setToken } = await import('../../common/auth/auth.js')
  setToken('production-readback-test')
  let code = RpcErrorCode.PERMISSION_DENIED
  const lateWip = Promise.withResolvers()
  const calls = mockProductionReadback(t, { get_production_wip: () => code ? { code } : lateWip.promise })
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=prepare')
  await app.click('核对齐套与采购入库')
  const dialog = document.querySelector('[role="dialog"]')
  await submitProductionReadback(app, dialog, '7')
  const wipSection = () => dialog.querySelector('[aria-label="在制批次与工序"]')
  assert.match(wipSection().textContent, /权限不足/u)
  assert.match(dialog.querySelector('[aria-label="生产单物料齐套结果"]').textContent, /棕色短毛绒布/u)
  assert.equal(wipSection().querySelector('a') === null, true)

  code = RpcErrorCode.UNKNOWN_METHOD
  await app.click('重新核对', dialog)
  assert.match(wipSection().textContent, /ERP 在制查询尚未接通/u)
  assert.match(dialog.querySelector('[aria-label="生产单物料齐套结果"]').textContent, /棕色短毛绒布/u)

  code = 0
  await app.click('重新核对', dialog)
  const request = calls.at(-1)
  assert.equal(request.method, 'get_production_wip')
  assert.equal(request.signal.aborted, false)
  await app.ui.act(() => setToken('new-production-readback-test'))
  assert.equal(request.signal.aborted, true)
  await app.ui.act(() => lateWip.resolve({ code: 0, data: productionWipFixture() }))
  assert.equal(dialog.querySelector('input').value, '')
  assert.equal(wipSection() === null, true)
})

test('同单读回的工序进度入口标明目标权限，WIP 读取沿用自身权限', async (t) => {
  const app = await setup(t)
  const { setToken } = await import('../../common/auth/auth.js')
  setToken('production-readback-test')
  const { PRODUCTION_WIP_READ: readWip, PRODUCTION_FACT_READ: readFacts } = PermissionCode
  let wipAllowed = false
  mockProductionReadback(t, {
    get_production_wip: (data) => wipAllowed ? { code: 0, data } : { code: RpcErrorCode.PERMISSION_DENIED },
  })
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=prepare')
  await app.click('核对齐套与采购入库')
  const dialog = document.querySelector('[role="dialog"]')
  for (const { name, actions, targetAllowed } of [
    { name: '只有在制读取权限', actions: [readWip], targetAllowed: false },
    { name: '同时有在制和生产记录读取权限', actions: [readWip, readFacts], targetAllowed: true },
    { name: '只有生产记录读取权限', actions: [readFacts], targetAllowed: false },
    { name: '两项读取权限均缺失', actions: [], targetAllowed: false },
  ]) {
    const canReadWip = actions.includes(readWip)
    wipAllowed = canReadWip
    await t.test(name, async () => {
      assert.equal(canReadProductionProcess({ permissions: actions, effective_session: { actions } }), targetAllowed)
      await submitProductionReadback(app, dialog, '7')
      const section = dialog.querySelector('[aria-label="在制批次与工序"]')
      const link = section.querySelector('a')
      assert.match(dialog.querySelector('[aria-label="生产单物料齐套结果"]').textContent, /棕色短毛绒布/u)
      if (canReadWip) {
        assert.match(section.textContent, /WIP-001/u)
        assert.equal(link?.textContent, '打开 ERP 工序进度')
        assert.match(section.textContent, /需在制生产和生产记录读取权限/u)
        assert.equal(new URL(link.href).searchParams.get('source_id'), '7')
      } else {
        assert.match(section.textContent, /权限不足/u)
        assert.equal(link === null, true)
      }
    })
  }
})

test('同单读回遇到订单行版本变化时固定 ID 重读，批次保留自身版本', async (t) => {
  await createReactTestHarness(t)
  const { readProductionOrderReadback } = await import('../components/flow-state/productionMaterialReadback.mjs')
  let orderReads = 0
  const calls = mockProductionReadback(t, {
    get_production_order: ({ production_order }) => ({ code: 0, data: { production_order: { ...production_order, version: ++orderReads + 1 } } }),
    get_production_order_preparation: (data) => ({ code: 0, data: { ...data, order_version: 3 } }),
    get_production_wip: (data) => ({ code: 0, data: { ...data, production_order: { ...data.production_order, version: orderReads + 1 } } }),
  })
  const result = await readProductionOrderReadback('PO-SEW-001')
  assert.equal(result.order.version, 3)
  assert.equal(result.preparation.order_version, 3)
  assert.equal(result.wip.productionOrder.version, 3)
  assert.deepEqual(result.wip.batches.map(({ version }) => version), [3, 2])
  assert.deepEqual(calls.slice(1).map(({ method }) => method), [
    'get_production_order', 'get_production_order_preparation', 'get_production_wip',
    'get_production_order', 'get_production_order_preparation', 'get_production_wip',
  ])
  assert.equal(calls.slice(1).every(({ params }) => params.production_order_id === 7), true)
})

test('同单读回遇到 WIP 内的订单行版本持续不符时要求重新核对', async (t) => {
  await createReactTestHarness(t)
  const { readProductionOrderReadback } = await import('../components/flow-state/productionMaterialReadback.mjs')
  const calls = mockProductionReadback(t, {
    get_production_wip: (data) => ({ code: 0, data: { ...data, production_order: { ...data.production_order, version: 3 } } }),
  })
  await assert.rejects(readProductionOrderReadback('7'), /生产单在核对期间发生变更/u)
  assert.equal(calls.filter(({ method }) => method === 'get_production_wip').length, 2)
})

test('同单读回拒绝错单和错批，缺失齐套版本时保留待核对', async (t) => {
  await createReactTestHarness(t)
  const { readProductionOrderReadback } = await import('../components/flow-state/productionMaterialReadback.mjs')
  for (const [name, invalidWip] of [
    ['错单 ID', (data) => { data.production_order.id = 8 }],
    ['错单单号', (data) => { data.production_order.order_no = 'PO-OTHER' }],
    ['批次指向其他单', (data) => { data.production_wip_batches[0].production_order_id = 8 }],
    ['批次指向不存在的工序', (data) => { data.production_wip_batches[0].production_order_operation_id = 99 }],
  ]) {
    await t.test(name, async (subtest) => {
      const calls = mockProductionReadback(subtest, {
        get_production_order_preparation: (data) => ({ code: 0, data: { ...data, order_version: null } }),
        get_production_wip: (data) => { invalidWip(data); return { code: 0, data } },
      })
      const result = await readProductionOrderReadback('7')
      assert.equal(result.order.id, 7)
      assert.equal(result.wip, undefined)
      assert.equal(Boolean(result.wipError), true)
      assert.equal(result.preparation, undefined)
      assert.match(result.preparationError.message, /版本待核对/u)
      assert.equal(calls.length, 3)
    })
  }
})

test('采购收货流水按实际物料和单位匹配生产需求', async (t) => {
  await createReactTestHarness(t)
  const { matchingInboundRows } = await import('../components/flow-state/productionMaterialReadback.mjs')
  const materials = [{ material_id: 35, unit_id: 7 }]
  const inboundRows = [
    { id: 11, subject_type: 'MATERIAL', subject_id: 35, unit_id: 7 },
    { id: 12, subject_type: 'MATERIAL', subject_id: 35, unit_id: 8 },
    { id: 13, subject_type: 'PRODUCT', subject_id: 35, unit_id: 7 },
    { id: 14, subject_type: 'MATERIAL', subject_id: 36, unit_id: 7 },
  ]
  assert.deepEqual(matchingInboundRows(materials, inboundRows).map(({ id }) => id), [11])
})

test('流程探索直接读业务地图', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, recent)
  await app.render()
  assert.equal(window.sessionStorage.getItem(workingKey), null)
  assert.equal(app.ui.container.querySelectorAll('[data-design-node^="map:"]').length, 11)
  assert.equal(app.ui.container.querySelector('[aria-label="业务地图视图"] .erp-segmented-item-selected')?.textContent, '链路图')
  assert.equal(app.ui.container.querySelector('h1').textContent, '建模工作台')
  assert.equal(
    app.ui.container.querySelectorAll('[aria-label="专项链路内容"]').length,
    0
  )
  const tool = app.ui.container.querySelector('[aria-label="业务梳理工作入口"] a[href="/__dev/flow-explorer"]')
  assert.equal(tool?.textContent, '建模工作台')
  assert.equal(tool.getAttribute('aria-current'), 'page')
  const views = app.ui.container.querySelectorAll('[aria-label="流程探索视图"] a')
  assert.equal(views.length, 0)
  assert.ok(app.ui.container.querySelector('.erp-dev-page-header [aria-label="业务地图视图"]'))
  assert.equal(app.ui.container.querySelectorAll('a[href*="view=tracking"]').length, 0)
  assert.equal(app.ui.container.querySelectorAll('[draggable="true"], .erp-chain-design__port').length, 0)
  assert.doesNotMatch(app.ui.container.textContent, /设计草稿|新建空白视图|撤销|重做/u)
  assert.equal(window.localStorage.getItem(workingKey), recent)
})

test('业务地图直接查看返工库存示例，按原批扣回与补制收仓定位，退出分支后清掉示例', async (t) => {
  const app = await setup(t)
  window.sessionStorage.setItem(workingKey, '{broken')
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=rework')
  const detail = app.ui.container.querySelector('[aria-label="当前环节"]')
  assert.match(detail.textContent, /草稿不扣库存/u)
  await app.click('确认扣回 97 只')
  assert.match(detail.textContent, /确认返工并建立补制批.*扣回原批/u)
  assert.equal(new URLSearchParams(app.location().search).get('at'), 'step:verified_production_rework:reworks:wip_batch')
  await app.click('补制入库 100 只')
  assert.equal(new URLSearchParams(app.location().search).get('at'), 'action:wip_batch:posts_fact:production_completion:post')
  await app.back()
  assert.match(detail.textContent, /确认返工并建立补制批/u)
  await app.ui.act(() => app.ui.container.querySelector('[data-stage="receive"]').click())
  await app.ui.flush()
  assert.equal(new URLSearchParams(app.location().search).get('stage'), 'receive')
  assert.doesNotMatch(detail.textContent, /100 只熊/u)
  assert.equal(window.sessionStorage.getItem(workingKey), '{broken')
})

test('场景图按登记的条件分流并标出接续位置，换业务后不保留生产路线', async (t) => {
  const app = await setup(t)
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=exception')
  const graph = app.ui.container.querySelector('[aria-label="生产主线和条件分支"]')
  assert.equal(graph.querySelector('[data-source]').dataset.stage, 'receive')
  assert.equal(graph.querySelector('[data-destination]').dataset.stage, 'hand')
  const step = graph.querySelector('[data-stage="exception"]')
  assert.match(document.getElementById(step.getAttribute('aria-describedby')).textContent, /质检与入库.*重新检验.*手工完工/u)
  assert.equal(app.ui.container.querySelector('.erp-scene__outcome button'), null)
  assert.match(app.ui.container.textContent, /后续环节 · 手工完工/u)
  await app.ui.act(() => graph.querySelector('[data-destination]').click())
  assert.equal(new URLSearchParams(app.location().search).get('stage'), 'hand')
  await app.render('/__dev/flow-explorer?scene=purchase_to_inventory')
  assert.equal(app.ui.container.querySelectorAll('[data-scene-wire]').length, 0)
  assert.ok(app.ui.container.querySelector('[aria-label="核对场景"]'))
})

test('场景和跨链补料环节均不提供按单查询', async (t) => {
  const app = await setup(t)
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=rework')
  assert.ok(app.ui.container.querySelector('[aria-label="质检与入库的分支"]'))
  assert.equal(app.ui.container.querySelector('a[href*="view=tracking"]'), null)
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=short')
  assert.equal(app.ui.container.querySelector('a[href*="view=tracking"]'), null)
})

test('已取消的入口不读写旧记录，返回业务地图后可直接选择环节', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, '{broken')
  for (const query of ['view=design', 'new=blank']) {
    await app.render(`/__dev/flow-explorer?${query}`)
    await app.click('选择业务场景')
    assert.equal(app.location().search, '')
    assert.ok(app.ui.container.querySelector('.erp-scene__stage'))
    assert.doesNotMatch(app.ui.container.textContent, /建草稿|上次草稿|草稿页签/u)
    assert.equal(window.localStorage.getItem(workingKey), '{broken')
    assert.equal(window.sessionStorage.getItem(workingKey), null)
  }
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

test('无效节点不改写本地视图，可回业务地图', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, recent)
  await app.render(
    '/__dev/flow-explorer?chain=purchase_to_inventory&node=sales_order'
  )
  assert.match(app.ui.container.textContent, /不属于所选链路/u)
  assert.equal(window.sessionStorage.getItem(workingKey), null)
  assert.equal(window.localStorage.getItem(workingKey), recent)
  await app.click('选择业务场景')
  assert.ok(app.ui.container.querySelector('[aria-label="生产主线和条件分支"]'))
  assert.equal(window.localStorage.getItem(workingKey), recent)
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

test('关闭节点详情后焦点回到查找结果', async (t) => {
  const app = await setup(t)
  await app.render()
  const search = app.ui.container.querySelector('input[aria-label="搜索链路或业务节点"]')
  await app.ui.act(() => {
    search.value = '销售订单'
    Simulate.change(search)
  })
  await app.click('搜索', search.closest('[aria-label="链路探索工具"]'))
  const original = app.ui.container.querySelector('[aria-label="查看：销售订单"]')
  assert.ok(original)
  await app.click('查看：销售订单')
  await app.click('关闭画布说明')
  assert.equal(document.activeElement === original, true)
})

test('生产场景没有本机回执仍能查案例，选补制入库回到场景路线', async (t) => {
  const app = await setup(t)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method])
    return Response.json({ runs: [] })
  })
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=prepare&display=route')
  assert.equal(calls.length, 0)
  await app.click('100只熊·整单案例')
  const dialog = document.querySelector('[role="dialog"]')
  assert.match(dialog.textContent, /本机近期没有可核对/u)
  assert.match(dialog.textContent, /PMC 看不到库存，交仓库核对/u)
  assert.doesNotMatch(dialog.textContent, /隔离试跑通过|核对整单回执/u)
  const replacement = [...dialog.querySelectorAll('tbody tr')].find((row) => row.textContent.includes('新批复检合格'))
  assert.equal(replacement.querySelector('button'), null)
  await app.ui.act(() => replacement.cells[1].click())
  await app.ui.flush()
  const params = new URLSearchParams(app.location().search)
  assert.equal(params.get('stage'), 'rework')
  assert.equal(params.get('at'), 'action:wip_batch:posts_fact:production_completion:post')
  assert.equal(params.get('display'), 'route')
  assert.deepEqual(calls, [['/__dev/api/qa/testing/flow-proposals/production-cycle', 'GET']])
})

test('清单拒绝与回执遗失分别提示，返回原齐套动作，不自动执行试跑', async (t) => {
  const app = await setup(t)
  const plan = 'a'.repeat(64)
  const run = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method])
    if (calls.length === 1) return Response.json({}, { status: 403 })
    if (calls.length === 2) return Response.json({ runs: [{ plan, run, finishedAt: '2026-12-12T00:00:00Z' }] })
    return Response.json({}, { status: 404 })
  })
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=prepare')
  await app.click('100只熊·整单案例')
  const dialog = document.querySelector('[role="dialog"]')
  assert.match(dialog.textContent, /仅限本机独立控制台/u)
  await app.click('重新读取', dialog)
  await app.click('核对整单回执', dialog)
  assert.match(app.ui.container.textContent, /未找到匹配的本机方案或完整回执/u)
  assert.equal(calls.length, 3)
  assert.deepEqual(calls.at(-1), [`/__dev/api/qa/testing/flow-proposals/${plan}/${run}`, 'GET'])
  await app.back()
  const query = new URLSearchParams(app.location().search)
  assert.equal(query.get('stage'), 'prepare')
  assert.equal(query.has('run'), false)
  assert.equal(query.has('plan'), false)
})
