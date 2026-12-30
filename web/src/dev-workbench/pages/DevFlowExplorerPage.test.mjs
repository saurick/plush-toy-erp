import assert from 'node:assert/strict'
import test from 'node:test'
import { Simulate } from 'react-dom/test-utils'
import { setup } from '../../../scripts/test/devFlowExplorerRuntime.mjs'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { purchaseReadbackFixture } from '../../../scripts/test/purchaseReadbackFixture.mjs'
import { productionWipFixture } from '../../../scripts/test/productionWipFixture.mjs'
import { RpcErrorCode } from '../../common/consts/errorCodes.js'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { canReadProductionProcess } from '../../erp/utils/productionRecordViews.mjs'
import { modelLibrary } from '../config/devModelLibrary.mjs'
import { devFlowExplorerLibraryURL } from '../config/devRoutes.mjs'

test('L2 从载体切换到动作再回到产出对象，清掉冲突筛选并按登记位置翻页', async (t) => {
  const app = await setup(t)
  const object = 'node:generated_purchase_order'
  const action = 'step:material_request:creates_source:generated_purchase_order'
  await app.render(devFlowExplorerLibraryURL({ node: object, q: object }))
  const root = app.ui.container
  const follow = async (selector, id) => {
    const row = root.querySelector(`${selector} [data-node-target="${id}"]`)
    assert.ok(row)
    await app.ui.act(() => row.click())
    await app.ui.flush()
    const params = new URLSearchParams(app.location().search)
    assert.equal(params.has('q'), false)
    assert.equal(params.get('node'), id)
    assert.equal(Number(params.get('page')), Math.floor(modelLibrary.nodes.findIndex((n) => n.id === id) / 50) + 1)
    assert.equal(root.querySelector('tr[aria-selected="true"]').dataset.archiveId, id)
    assert.equal(root.querySelector('[data-selected-node]').dataset.selectedNode, id)
  }
  await follow('.erp-archive-note', action)
  await app.ui.act(() => root.querySelector('[data-graph-node="output"]')
    .dispatchEvent(new window.MouseEvent('click', { bubbles: true })))
  await follow('[data-contract-detail="output"]', object)
  await app.back()
  assert.equal(root.querySelector('[data-selected-node]').dataset.selectedNode, action)
  await app.back()
  assert.equal(new URLSearchParams(app.location().search).get('q'), object)
})

test('L2 定位单据时在单链选中节点明细，返回仍是原登记', async (t) => {
  const app = await setup(t)
  const node = 'node:purchase_receipt'
  await app.render(devFlowExplorerLibraryURL({ node }))
  await app.click('在节点拓扑定位', app.ui.container)
  assert.ok(app.ui.container.querySelector(`[data-design-node="${node}"][data-selected]`))
  assert.equal(app.ui.container.querySelector('[aria-label="图形显示"] input:checked').value, 'all')
  await app.back()
  assert.equal(app.ui.container.querySelector('[data-selected-node]').dataset.selectedNode, node)
})

test('节点拓扑只提供一组四档展示粒度，旧地址定位时展示目标节点', async (t) => {
  const app = await setup(t)
  await app.render('/__dev/flow-explorer?chain=purchase_to_inventory&node=purchase_rejected&mode=mainline')
  const root = app.ui.container
  const toolbar = root.querySelector('[aria-label="图形显示"]')
  assert.deepEqual([...toolbar.querySelectorAll('[role="radiogroup"] input')].map((item) => item.value),
    ['overview', 'mainline', 'exception', 'all'])
  assert.equal(toolbar.querySelector('input:checked').value, 'exception')
  assert.equal(toolbar.querySelector('[aria-label="关系图层"]'), null)
  assert.doesNotMatch(toolbar.textContent, /动作核对|主线推进|全部关系/u)
  assert(root.querySelector('[data-design-node="node:purchase_rejected"][data-selected]'))
})

async function openProductionCheck(app) {
  const source = app.location()
  assert.doesNotMatch(app.ui.container.textContent, /核对生产单与工序|核对齐套与采购入库|核对同一张收货单/u)
  await app.click('单据核对')
  const dialog = document.querySelector('[role="dialog"]')
  await app.click('生产齐套核对', dialog)
  assert.equal(app.location(), source)
  assert.equal(dialog.querySelector('a[href]'), null)
  return dialog
}

test('从工作台同一面板核对收货单，错单、换签、关闭都不带出旧结果', async (t) => {
  const app = await setup(t)
  const { setToken } = await import('../../common/auth/auth.js')
  setToken('receipt-readback-test')
  const fixture = purchaseReadbackFixture()
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    const { id, method, params } = JSON.parse(body)
    const result = fixture(String(url).split('/').pop(), method, params)
    calls.push(method)
    assert.ok(result, `意外的 ERP 方法 ${method}`)
    return Response.json({ jsonrpc: '2.0', id, result })
  })
  await app.render('/__dev/flow-explorer?scene=purchase_to_inventory')
  const before = app.location()
  await app.click('单据核对')
  const panel = document.querySelector('[role="dialog"]')
  await app.click('收货单核对', panel)
  assert.deepEqual(calls, [])
  await submitReadback(app, panel, '61')
  assert.match(panel.textContent, /PR-READBACK/u)
  assert.match(panel.textContent, /确认材料入库 · #81/u)
  assert.match(panel.textContent, /已读到创建记录 · 已读到进入可办的记录/u)
  assert.match(panel.textContent, /收货行 #71 · 入库数量 4/u)
  assert.doesNotMatch(panel.textContent, /别单的应付待办/u)
  assert.equal(panel.querySelector('[href]'), null)
  await submitReadback(app, panel, '62')
  assert.ok(panel.querySelector('[role="alert"]'))
  assert.doesNotMatch(panel.textContent, /PR-READBACK/u)
  await app.click('生产齐套核对', panel)
  await app.click('收货单核对', panel)
  assert.equal(panel.querySelector('input').value, '')
  assert.equal(panel.querySelector('[role="alert"]'), null)
  await app.click('关闭', panel)
  assert.equal(app.location(), before)
})

test('从齐套环节核对 ERP 原单和入库流水', async (t) => {
  const app = await setup(t)
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=prepare')
  const dialog = await openProductionCheck(app)
  assert.ok(dialog)
  assert.match(dialog.textContent, /生产齐套核对/u)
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

async function submitReadback(app, dialog, reference) {
  const input = dialog.querySelector('input')
  await app.ui.act(() => { input.value = reference; Simulate.change(input) })
  await app.ui.act(() => Simulate.submit(dialog.querySelector('form')))
  await app.ui.flush()
}

test('阶段路线图例按实际阶段计数，多选只点亮同类节点与相邻线，清除及换链不残留', async (t) => {
  const app = await setup(t)
  await app.render('/__dev/flow-explorer?scene=production_to_inventory')
  const root = app.ui.container
  const legend = () => root.querySelector('.erp-scene__drawing [data-diagram-legend-target]')
  assert.equal(legend().querySelector('[role="status"]').textContent, '点选高亮 · 可多选')
  const meanings = Object.fromEntries([...legend().querySelectorAll('[data-path-meaning]')].map((button) =>
    [button.dataset.pathMeaning, button.textContent.trim()]))
  assert.deepEqual(meanings, {
    main: '常规流转 1',
otherwise: '默认路径 4',
condition: '条件分支 5',
    exception: '异常分支 1',
return: '恢复与回接 4',
handoff: '业务移交 1',
  })
  const categories = () => [...legend().querySelectorAll('[aria-label="任务路线"] [data-node-category]')]
  const counts = () => Object.fromEntries(categories().map((button) =>
    [button.dataset.nodeCategory, Number(button.querySelector('b').textContent)]))
  assert.deepEqual(counts(), { mainline: 6, blocking_branch: 3, exception_route: 2, non_blocking_branch: 1 })
  const toggle = (key) => app.ui.act(() => categories().find((button) => button.dataset.nodeCategory === key).click())
  const lit = () => [...root.querySelectorAll('[data-stage][data-connection-focus="lit"]')].map((node) => node.dataset.stage).sort()
  const before = app.location().search
  await toggle('blocking_branch')
  assert.deepEqual(lit(), ['change', 'replan', 'short'])
  assert.equal(root.querySelector('[data-stage="prepare"]').dataset.connectionFocus, 'muted')
  assert.equal(root.querySelector('[data-graph-edge="short:prepare"]').dataset.connectionFocus, 'lit')
  assert.equal(root.querySelector('[data-graph-edge="exception:hand"]').dataset.connectionFocus, 'muted')
  await toggle('exception_route')
  assert.deepEqual(lit(), ['change', 'exception', 'replan', 'rework', 'short'])
  assert.equal(root.querySelector('[data-graph-edge="exception:hand"]').dataset.connectionFocus, 'lit')
  await app.ui.act(() => legend().querySelector('[data-symbol-kind="subprocess"]').click())
  assert.equal(lit().length, 12)
  assert.equal(legend().querySelector('[role="status"]').textContent, '已选 12 个节点')
  await app.click('清除', legend())
  assert.equal(root.querySelectorAll('.erp-scene__drawing [data-connection-focus]').length, 0)
  assert.equal(categories().some((button) => button.getAttribute('aria-pressed') === 'true'), false)
  assert.equal(app.location().search, before)
  await toggle('mainline')
  assert.equal(lit().length, 6)
  await app.ui.act(() => root.querySelector('.erp-scene button[data-picker="chain"]').click())
  await app.ui.flush()
  await app.click('生产异常决策与执行', document.querySelector('[aria-label="选择业务链路"]'))
  assert.equal(new URLSearchParams(app.location().search).get('scene'), 'production_exception')
  assert.deepEqual(counts(), { exception_route: 9 })
  assert.equal(root.querySelectorAll('.erp-scene__stage').length, 9)
  assert.equal(lit().length, 0)
  assert.equal(root.querySelectorAll('.erp-scene__drawing [data-connection-focus]').length, 0)
})

test('岗位分工和全部步骤就地查阅，选择其他环节仍保留原路线图', async (t) => {
  const app = await setup(t)
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=release')
  const route = document.querySelector('.erp-scene__route')
  assert.equal(Boolean(route), true)
  assert.equal(document.querySelectorAll('[aria-label="场景展示方式"]').length, 0)
  await app.click('岗位分工')
  const matrix = document.querySelector('.erp-scene__lanes')
  assert.match(matrix.textContent, /生产经理/u)
  assert.equal(matrix.querySelector('[aria-label="提交在制变更"]').dataset.routeRole, 'blocking_branch')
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
  const opener = app.ui.container.querySelector('button[aria-label="单据核对"]')
  const dialog = await openProductionCheck(app)
  await submitReadback(app, dialog, 'PO-SEW-001')

  assert.deepEqual(calls.map(({ method, params }) => [method, params]), [
    ['list_production_orders', { keyword: 'PO-SEW-001', limit: 20 }],
    ['get_production_order', { production_order_id: 7 }],
    ['get_production_order_preparation', { production_order_id: 7 }],
    ['get_production_wip', { production_order_id: 7 }],
  ])
  assert.match(dialog.querySelector('[aria-label="生产单"]').textContent, /PO-SEW-001.*已发布.*齐套与工序分别读取/u)
  assert.match(dialog.querySelector('[aria-label="生产单物料齐套结果"]').textContent, /棕色短毛绒布/u)
  assert.match(dialog.querySelector('[aria-label="在制批次与工序"]').textContent, /WIP-001布料加工检验合格.*WIP-002车缝待品质检验/u)
  assert.equal(dialog.querySelector('a[href]'), null)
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
  const dialog = await openProductionCheck(app)
  await submitReadback(app, dialog, '7')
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

test('在制批次按自身权限读取，核对面板不提供工序跳转', async (t) => {
  const app = await setup(t)
  const { setToken } = await import('../../common/auth/auth.js')
  setToken('production-readback-test')
  const { PRODUCTION_WIP_READ: readWip, PRODUCTION_FACT_READ: readFacts } = PermissionCode
  let wipAllowed = false
  mockProductionReadback(t, {
    get_production_wip: (data) => wipAllowed ? { code: 0, data } : { code: RpcErrorCode.PERMISSION_DENIED },
  })
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=prepare')
  const dialog = await openProductionCheck(app)
  for (const { name, actions, targetAllowed } of [
    { name: '只有在制读取权限', actions: [readWip], targetAllowed: true },
    { name: '同时有在制和生产记录读取权限', actions: [readWip, readFacts], targetAllowed: true },
    { name: '只有生产记录读取权限', actions: [readFacts], targetAllowed: false },
    { name: '两项读取权限均缺失', actions: [], targetAllowed: false },
  ]) {
    const canReadWip = actions.includes(readWip)
    wipAllowed = canReadWip
    await t.test(name, async () => {
      assert.equal(canReadProductionProcess({ permissions: actions, effective_session: { actions } }), targetAllowed)
      await submitReadback(app, dialog, '7')
      const section = dialog.querySelector('[aria-label="在制批次与工序"]')
      const link = section.querySelector('a')
      assert.match(dialog.querySelector('[aria-label="生产单物料齐套结果"]').textContent, /棕色短毛绒布/u)
      if (canReadWip) {
        assert.match(section.textContent, /WIP-001/u)
        assert.equal(link, null)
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
