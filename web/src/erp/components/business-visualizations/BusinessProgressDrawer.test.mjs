import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { progressFixtureData, progressFixtureRow } from '../../../../scripts/style-l1/businessProgressFixtures.mjs'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

async function openOrder(t, restricted, readProduction, mobile = false, docked = false) {
  const ui = await createReactTestHarness(t)
  const [{ default: Drawer }, { JsonRpc }, { MemoryRouter }] = await Promise.all([
    import('./BusinessProgressDrawer.jsx'),
    import('../../../common/utils/jsonRpc.js'),
    import('react-router-dom'),
  ])
  const original = JsonRpc.prototype.call
  const reads = []
  t.after(() => { JsonRpc.prototype.call = original })
  JsonRpc.prototype.call = async (method, params) => {
    reads.push({ method, params })
    if (method === 'get_progress' && params.view === 'production' && readProduction) return readProduction(params)
    if (method === 'get_progress') return { data: progressFixtureData(params, { detail: true, restricted }) }
    if (method === 'list_tracking') return { data: { items: [], total: 0, limit: 20, offset: 0, status_counts: { active: 0, completed: 0 } } }
    throw new Error(`意外请求 ${method}`)
  }
  const actions = restricted ? [] : ['workflow.task.read']
  const adminProfile = { id: 4, permissions: actions, effective_session: { actions } }
  const selection = { view: 'orders', id: 1 }
  const future = { v7_startTransition: true, v7_relativeSplatPath: true }
  const { default: SidePanelLayout } = await import('../../../common/components/layout/SidePanelLayout.jsx')
  const { PageTabHierarchy } = await import('../PageTabHierarchy.jsx')
  let resize
  if (docked) {
    const Original = globalThis.ResizeObserver
    globalThis.ResizeObserver = class extends Original {
      constructor(callback) {
        super(callback)
        this.measure = callback
      }

      observe(node) {
        if (node.classList.contains('app-side-layout')) {
          resize = (width) => ui.act(() => this.measure([{ contentRect: { width } }]))
        }
        super.observe(node)
      }
    }
    t.after(() => { globalThis.ResizeObserver = Original })
  }
  const render = (listedRow, overrides = {}) => {
    const detail = createElement(Drawer, { mobile, selection, listedRow, adminProfile, canReadProduction: true, onClose() {}, ...overrides })
    const panel = docked ? createElement(SidePanelLayout, null, detail) : detail
    const page = createElement(PageTabHierarchy, { pageKey: 'business-dashboard' }, panel)
    return ui.render(createElement(MemoryRouter, { future }, page))
  }
  await render(docked ? progressFixtureRow() : undefined)
  await ui.flush()
  const root = document.querySelector(mobile ? '.erp-progress-drawer--mobile' : '.erp-progress-drawer--desktop')
  assert.ok(root, '应打开订单进度')
  const button = (text) => [...root.querySelectorAll('button')].find((node) => node.textContent === text || node.getAttribute('aria-label') === text)
  const click = async (text) => {
    assert.ok(button(text), text)
    await ui.act(async () => button(text).click())
    await ui.flush()
  }
  return { root, button, click, reads, ui, resize, render }
}

test('桌面进度在分栏内展开并恢复，不重复读取单据', async (t) => {
  const { root, click, reads, resize, render } = await openOrder(t, false, null, false, true)
  const layout = root.closest('.app-side-layout')
  const navigation = root.querySelector('[aria-label="进度明细分类"]')
  assert.ok(navigation.classList.contains('erp-navigation-tabs'))
  const summary = () => root.querySelector('[aria-label="单据摘要"]')
  await resize(1440)
  assert.equal(summary(), null)
  const blocker = root.querySelector('[aria-label="本单卡点"]')
  assert.match(blocker.textContent, /面料交期尚未确认/u)
  assert.equal(blocker.querySelector('.erp-progress-attention-owner'), null)
  assert.match(root.querySelector('.app-panel-title').textContent, /SO-0001.*已生效/u)
  await click('本单任务')
  const tasks = root.querySelector('[aria-label="本单任务状态"]')
  assert.ok(tasks)
  const count = reads.length
  await click('展开宽屏')
  assert.equal(layout.dataset.panelMaximized, 'true')
  assert.match(summary().textContent, /模拟客户 1.*订购 800 只.*待交 400 只/u)
  assert.equal(document.querySelector('.ant-modal-mask'), null)
  await click('恢复分栏')
  assert.equal(layout.dataset.panelMaximized, undefined)
  assert.equal(summary(), null)
  await resize(600)
  assert.ok(summary())
  await resize(1440)
  assert.equal(summary(), null)
  assert.ok(tasks.isConnected)
  assert.equal(root.querySelector('[aria-label="进度明细分类"]') === navigation, true)
  await render(progressFixtureRow(1))
  assert.ok(summary(), '左栏选中其他订单时保留整单信息')
  await render(undefined)
  assert.ok(summary(), '逐款入口没有可复用的整单行')
  assert.equal(reads.length, count)
})

test('生产分栏按同单同版本去重，两页签及窄屏恢复保留数量和卡点', async (t) => {
  const { root, click, reads, resize, render, ui } = await openOrder(t, false, null, false, true)
  const listed = progressFixtureRow(0, 'production')
  const selection = { id: 1, view: 'production' }
  const summary = () => root.querySelector('[aria-label="单据摘要"]')
  await resize(1440)
  await render(listed, { selection })
  await ui.flush()
  const count = reads.length
  assert.equal(summary(), null)
  assert.match(root.querySelector('.app-panel-title').textContent, /MO-0001.*已下达/u)
  const blocker = () => root.querySelector('[aria-label="本单卡点"]')
  assert.match(blocker().textContent, /面料交期尚未确认/u)
  assert.equal(blocker().querySelector('.erp-progress-attention-owner'), null)
  await click('本单任务')
  assert.equal(summary(), null)
  await click('展开宽屏')
  assert.match(summary().textContent, /模拟客户 1.*已下达.*计划结束.*560 \/ 800 只/u)
  await click('恢复分栏')
  assert.equal(summary(), null)
  assert.equal(root.querySelector('[role="tab"][aria-selected="true"]').textContent, '本单任务')
  await click('工序与批次追溯')
  await resize(600)
  assert.ok(summary())
  assert.ok(blocker().querySelector('.erp-progress-attention-owner'))
  await resize(1440)
  assert.equal(summary(), null)
  await render({ ...listed, attention_owner: '其他经办人' }, { selection })
  assert.ok(blocker().querySelector('.erp-progress-attention-owner'), '负责人变化时仍展示详情中的最新责任')
  for (const stale of [progressFixtureRow(), { ...listed, completed_quantity: '0' }, { ...listed, line: {} }]) {
    await render(stale, { selection })
    assert.ok(summary())
  }
  assert.equal(reads.length, count)
})

test('按客户下钻只精简同一整单，图片、状态、待交和口径不丢失', async (t) => {
  const { root, resize, render } = await openOrder(t, false, null, false, true)
  const row = progressFixtureRow()
  const sourceOrder = { ...row, number: row.order_no }
  const summary = () => root.querySelector('[aria-label="单据摘要"]')
  await resize(1440)
  await render(null, { sourceOrder })
  assert.ok(summary().querySelector('.erp-progress-overview-product'))
  assert.match(summary().textContent, /已生效.*核对口径.*待交 400 只.*已出货 50%/u)
  assert.doesNotMatch(summary().textContent, /模拟客户 1|订购 800|已出 400/u)
  await resize(600)
  assert.match(summary().textContent, /模拟客户 1.*订购 800/u)
  await resize(1440)
  for (const source of [undefined, { ...sourceOrder, id: 2 }, { ...sourceOrder, shipped_quantity: '0' }]) {
    await render(null, { sourceOrder: source })
    assert.match(summary().textContent, /模拟客户 1.*订购 800/u)
  }
})

test('订单进度采用单轨 T&A 里程碑，移除旧阶段目录，按需读取本单流程并复用原单', async (t) => {
  const { root, click, reads } = await openOrder(t, false)
  const nav = root.querySelector('[aria-label="进度明细分类"]')
  assert.ok(nav.classList.contains('erp-navigation-tabs'))
  const tabs = [...nav.querySelectorAll('[role="tab"]')]
  const active = (label) => {
    const tab = nav.querySelector('[aria-selected="true"]')
    assert.equal(tab.textContent, label)
    assert.deepEqual(tabs.map((node) => node.textContent), ['业务追溯', '本单任务', '本单流程'])
    assert.ok(tabs.every((node) => node.isConnected && !node.hidden && !node.disabled))
    const panel = root.querySelector('[role="tabpanel"]')
    assert.equal(panel.getAttribute('aria-labelledby'), tab.id)
    assert.equal(tab.getAttribute('aria-controls'), panel.id)
    return panel
  }
  const business = () => active('业务追溯')
  assert.equal(root.querySelector('[aria-label="定位到阶段"]'), null, '应彻底移除旧 5 阶段条')
  assert.ok(business()?.querySelector('[aria-label="订单履约里程碑轨道"]'))
  assert.match(business().querySelector('[aria-label="本单卡点"]').textContent, /面料交期尚未确认/u)
  assert.equal(root.querySelectorAll('.erp-progress-task-record, [aria-label="本单流程跟踪"], .app-panel-footer').length, 0)
  assert.deepEqual(reads.map(({ method }) => method), ['get_progress'])
  await click('本单任务')
  assert.equal(root.querySelector('[aria-label="订单履约里程碑轨道"]'), null)
  assert.ok(active('本单任务').querySelector('[aria-label="本单任务状态"]'))
  assert.deepEqual(reads.map(({ method }) => method), ['get_progress'])
  await click('本单流程')
  active('本单流程')
  assert.deepEqual(reads.map(({ method }) => method), ['get_progress', 'list_tracking'])
  assert.deepEqual(reads[1].params, { scope: 'visible', record_type: 'flow', source_type: 'sales_order', source_id: 1, limit: 20, offset: 0 })
  assert.equal(root.querySelectorAll('[aria-label="本单流程跟踪"]').length, 1)
  await click('业务追溯')
  assert.ok(business())
  assert.equal(reads.length, 2)
})

test('无任务权限只能查业务进度，没有本单任务、流程入口和卡点条', async (t) => {
  const { root, button, reads } = await openOrder(t, true)
  assert.ok(root.querySelector('[aria-label="订单履约里程碑轨道"]'))
  assert.equal(button('本单任务'), undefined)
  assert.equal(button('本单流程'), undefined)
  assert.equal(root.querySelector('[aria-label="进度明细分类"]'), null)
  assert.equal(root.querySelector('[aria-label="本单卡点"]'), null)
  assert.equal(root.querySelector('[data-progress-production-id], [data-progress-material-id]'), null)
  assert.doesNotMatch(root.textContent, /面料交期尚未确认/u)
  assert.deepEqual(reads.map(({ method }) => method), ['get_progress'])
})

test('在「生产与委外」里程碑展开生产单，收起忽略旧响应，错单重试不替换原订单', async (t) => {
  let resolveFirst
  let count = 0
  const { root, click, ui, reads } = await openOrder(t, false, (params) => {
    count++
    if (count === 1) return new Promise((resolve) => { resolveFirst = resolve })
    if (count === 2) return { data: progressFixtureData({ ...params, id: 7 }, { detail: true }) }
    return { data: progressFixtureData(params, { detail: true }) }
  })
  await click('生产与委外')
  const entry = root.querySelector('table[aria-label="关联生产单"] [data-progress-production-id="10"]')
  assert.ok(entry, '生产与委外里程碑应展示关联生产单')
  const main = entry.closest('tr')
  assert.equal(main.cells.length, 3)
  assert.match(main.textContent, /MO-0010.*2026-09-26/u)
  const toggle = async () => {
    await ui.act(async () => entry.click())
    await ui.flush()
  }
  assert.equal(entry.getAttribute('aria-expanded'), 'false')
  assert.deepEqual(reads.map(({ params }) => params.view), ['orders'])
  await toggle()
  assert.equal(entry.getAttribute('aria-expanded'), 'true')
  await toggle()
  await toggle()
  assert.match(root.textContent, /进度与当前单据不一致/u)
  assert.doesNotMatch(root.textContent, /MO-0007/u)
  await ui.act(async () => root.querySelector('[aria-label="重试生产单进度"]').click())
  await ui.flush()
  const panel = root.querySelector('[aria-label="生产单进度 MO-0010"]')
  assert.ok(panel)
  assert.ok(main.nextElementSibling.contains(panel))
  assert.equal(main.cells.length, 3)
  assert.equal(panel.querySelector('[aria-label="工序批次"]'), null)
  const detailTabs = panel.querySelector('[role="tablist"][aria-label="关联生产单明细"]')
  assert.equal(root.querySelectorAll('.erp-navigation-tabs').length, 1)
  assert.ok(detailTabs.classList.contains('erp-navigation-tabs--boxed'))
  const sections = [...detailTabs.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)
  assert.equal(sections.includes('关联任务'), false, '任务统一从本单任务查阅')
  assert.equal(sections.includes('工序批次'), false, '订单里已有完全相同的工序批次')
  assert.equal(sections.includes('领料'), true, '订单与生产单的已领数量不同，仍要逐单核对')
  await ui.act(async () => resolveFirst({ data: progressFixtureData({ view: 'production', id: 10 }, { detail: true }) }))
  await ui.flush()
  assert.ok(panel.isConnected)
  assert.equal(root.querySelectorAll('.erp-related-production').length, 1)
  assert.equal(reads.filter(({ params }) => params.view === 'orders').length, 1)
  await toggle()
  assert.equal(entry.getAttribute('aria-expanded'), 'false')
  assert.equal(root.querySelector('.erp-related-production'), null)
})

for (const [view, title] of [['orders', '订单进度'], ['production', '生产单进度']]) {
  test(`手机${title}仅顶栏提供返回入口，正文下方没有操作栏`, async (t) => {
    const { ui, render } = await openOrder(t, false, null, true)
    let closed = 0
    await render(undefined, { selection: { view, id: 1 }, onClose: () => { closed++ } })
    await ui.flush()
    const root = document.querySelector('.app-panel-dialog--full .erp-progress-drawer--mobile')
    const number = view === 'orders' ? 'SO-0001' : 'MO-0001'
    const header = root.querySelector('.mobile-task-flow-header')
    assert.equal(header.querySelector('h1').textContent, number)
    assert.ok(header.querySelector(view === 'orders' ? '[aria-label="复制订单号"]' : '[aria-label="复制生产单号"]'))
    assert.match(header.textContent, view === 'orders' ? /已生效/u : /已下达/u)
    assert.equal(root.querySelector('.erp-progress-detail-header'), null)
    assert.equal(root.querySelector('.app-panel-body').firstElementChild.getAttribute('aria-label'), '进度明细分类')
    await ui.act(async () => header.querySelector('[aria-label="查看产品资料"]').click())
    await ui.flush()
    const info = document.querySelector('.mobile-progress-info')
    assert.match(info.textContent, /云朵小熊.*模拟客户 1.*2026-09-22/u)
    assert.match(info.textContent, view === 'orders' ? /交期/u : /计划结束/u)
    await ui.act(async () => info.closest('.app-panel-content').querySelector('[aria-label="关闭"]').click())
    await ui.flush()
    assert.equal(header.querySelector('[aria-label="查看产品资料"]').getAttribute('aria-expanded'), 'false')
    assert.equal(root.querySelectorAll('.mobile-role-action-bar, .mobile-progress-detail-actions, .app-panel-footer').length, 0)
    if (view === 'production') {
      assert.match(root.querySelector('.erp-progress-overview-facts').textContent, /有效完工.*560 \/ 800 只/u)
      assert.equal(root.querySelector('.erp-progress-overview-facts').textContent.includes('车缝'), false)
      assert.match(root.querySelector('[data-progress-stage="production"]').textContent, /车缝.*70%/u)
      assert.ok(root.querySelector('[aria-label="当前关注"]'))
      const tab = (name) => [...root.querySelectorAll('[role="tab"]')].find((node) => node.textContent === name)
      await ui.act(async () => tab('任务').click())
      assert.equal(root.querySelector('[aria-label="当前关注"]'), null)
      assert.match(header.textContent, /MO-0001.*已下达/u)
      await ui.act(async () => tab('总览').click())
      assert.ok(root.querySelector('[aria-label="当前关注"]'))
    }
    const back = root.querySelector('.mobile-task-flow-header button[aria-label="返回交付进度"]')
    assert.ok(back)
    assert.equal(root.querySelectorAll('[aria-label="返回交付进度"]').length, 1)
    await ui.act(async () => back.click())
    assert.equal(closed, 1)
    await ui.act(async () => back.dispatchEvent(new window.KeyboardEvent('keydown', {
      key: 'Escape', keyCode: 27, bubbles: true, cancelable: true,
    })))
    assert.equal(closed, 2, 'Esc 与顶栏返回调用同一个关闭入口')
  })
}

test('手机进度从任务返回后恢复原按钮焦点，覆盖返回与重新加载均有效', async (t) => {
  const { ui, render, click } = await openOrder(t, false, null, true)
  let context
  const onOpenTask = (id, saved) => { context = saved }
  const selection = { view: 'orders', id: 1, section: 'tasks' }
  const settle = async () => {
    for (let frame = 0; frame < 4; frame++) {
      await ui.act(async () => new Promise((resolve) => requestAnimationFrame(resolve)))
    }
    await ui.flush()
  }
  await render(undefined, { selection, onOpenTask })
  await settle()
  await click('打开任务详情 TASK-0100')
  assert.equal(context.focusTaskID, 100)
  const restored = { selection: { ...selection, ...context }, onOpenTask }
  await render(undefined, { selection, covered: true, onOpenTask })
  await settle()
  const outside = document.createElement('button')
  ui.container.after(outside)
  t.after(() => outside.remove())
  outside.focus()
  assert.ok(document.activeElement === outside)
  await render(undefined, restored)
  await settle()
  assert.equal(document.activeElement.getAttribute('data-progress-task-id'), '100')

  // 历史恢复时，弹窗可能先于任务响应完成打开。
  await render(undefined, { selection: null })
  await settle()
  const { JsonRpc } = await import('../../../common/utils/jsonRpc.js')
  let resolveDetail
  const pendingDetail = new Promise((resolve) => { resolveDetail = resolve })
  JsonRpc.prototype.call = (method) => {
    assert.equal(method, 'get_progress')
    return pendingDetail
  }
  await render(undefined, restored)
  await settle()
  assert.equal(document.querySelectorAll('[data-progress-task-id]').length, 0)
  await ui.act(async () => resolveDetail({ data: progressFixtureData(selection, { detail: true }) }))
  await ui.flush()
  assert.equal(document.activeElement.getAttribute('data-progress-task-id'), '100')
})

test('手机订单按需读取本单流程，返回时保留固定页签', async (t) => {
  const { root, reads, click } = await openOrder(t, false, null, true)
  const header = root.querySelector('.mobile-task-flow-header')
  assert.match(header.textContent, /SO-0001.*已生效.*已逾期/u)
  assert.equal(root.textContent.match(/已逾期/gu)?.length, 1)
  assert.equal(root.querySelector('[aria-label="单据摘要"], .erp-progress-detail-delivery'), null)
  const tabs = root.querySelector('[aria-label="进度明细分类"]')
  assert.deepEqual([...tabs.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent), ['业务追溯', '本单任务', '本单流程'])
  assert.ok(root.querySelector('.erp-order-inline'))
  assert.equal(reads.some(({ method }) => method === 'list_tracking'), false)
  await click('本单流程')
  assert.ok(header.isConnected)
  assert.equal(root.querySelector('[aria-label="单据摘要"]'), null)
  assert.ok(reads.some(({ method, params }) => method === 'list_tracking' && params.source_id === 1))
  await click('业务追溯')
  assert.equal(root.querySelector('[aria-label="进度明细分类"]'), tabs)
})

test('手机本单流程从第二条进入任务，重新加载订单后仍选中原流程并恢复正文位置', async (t) => {
  const { ui, render, root, click } = await openOrder(t, false, null, true)
  const { JsonRpc } = await import('../../../common/utils/jsonRpc.js')
  const original = JsonRpc.prototype.call
  const now = 1791367200
  const items = [11, 12].map((id) => ({
    kind: 'process',
    id,
    process_key: 'sales_order_acceptance',
    title: '',
    source_type: 'sales_order',
    source_id: 1,
    source_no: 'SO-0001',
    display_context: null,
    status: 'active',
    resolution_kind: null,
    started_at: now,
    updated_at: now,
    completed_at: null,
    initiator_name: `发起人${id}`,
    initiator_role_key: 'sales',
    current_tasks: [{
      task_id: id + 100,
      task_name: '订单审批',
      node_instance_id: id + 20,
      owner_role_key: 'boss',
      assignee_name: '',
      status: 'ready',
      created_at: now,
      completed_at: null,
      due_at: null,
    }],
  }))
  const details = []
  let resume
  JsonRpc.prototype.call = async (method, params) => {
    if (method === 'list_tracking') return { data: { items, total: 2, limit: 20, offset: 0, status_counts: { active: 2 } } }
    if (method === 'get_tracking') {
      details.push(params.id)
      const summary = items.find((item) => item.id === params.id)
      const [task] = summary.current_tasks
      const response = { data: { tracking: {
        summary,
        tasks: [task],
        current_task_access: [{ task_id: task.task_id, can_read: true, can_handle: false }],
        nodes: [{
          id: task.node_instance_id,
          process_instance_id: summary.id,
          node_key: 'order_approval',
          node_type: 'approval',
          status: 'active',
          started_at: now,
          completed_at: null,
          completed_by_name: '',
        }],
        events: [],
        events_truncated: false,
        next_event_id: 0,
      } } }
      if (details.length === 3) return new Promise((resolve) => { resume = () => resolve(response) })
      return response
    }
    if (method === 'list_exceptions') return { data: { items: [], total: 0, view_total: 0 } }
    if (method === 'get_task') return { data: { task: { id: params.task_id, version: 1, task_status_key: 'ready' } } }
    return original(method, params)
  }
  let opened
  const onOpenTask = (id, context) => { opened = { id, context } }
  const selection = { view: 'orders', id: 1, section: 'tracking' }
  await render(undefined, { selection, onOpenTask })
  await ui.flush()
  const input = root.querySelector('.erp-order-process__choice [role="combobox"]')
  await ui.act(() => input.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })))
  await ui.flush()
  const option = [...document.querySelectorAll('.ant-select-item-option')].find((node) => node.textContent.includes('发起人12'))
  assert.ok(option)
  await ui.act(() => option.click())
  await ui.flush()
  assert.deepEqual(details, [11, 12])
  assert.equal(root.querySelectorAll('.erp-order-process__choice .ant-select-clear').length, 0, '选中的本单流程不能清空')
  root.querySelector('.erp-progress-detail-scroll').scrollTop = 317
  await click('查看任务')
  assert.equal(opened.id, 112)
  assert.equal(opened.context.section, 'tracking')
  assert.equal(opened.context.trackingKey, 12)
  assert.equal(opened.context.detailScroll.tracking, 317)
  await render(undefined, { selection: null })
  await ui.flush()
  await render(undefined, { selection: { ...selection, ...opened.context }, onOpenTask })
  await ui.flush()
  assert.deepEqual(details, [11, 12, 12])
  const scroll = document.querySelector('.erp-progress-drawer--mobile .erp-progress-detail-scroll')
  // 模拟浏览器在异步内容尚未撑开时把位置限制到顶部。
  scroll.scrollTop = 0
  await ui.act(async () => resume())
  await ui.act(async () => new Promise((resolve) => requestAnimationFrame(resolve)))
  assert.equal(scroll.scrollTop, 317)
  assert.match(scroll.querySelector('.erp-order-process__choice').textContent, /发起人12/u)
})

test('逾期只提示一次，业务追溯仍展示改期记录和其他交期预警', async (t) => {
  const ui = await createReactTestHarness(t)
  const { DeliverySignal } = await import('./DeliverySignals.jsx')
  const row = {
    overdue: true,
    delivery_health: 'overdue_blocked',
    latest_delivery_change_status: 'confirmed',
    latest_delivery_change_line: 2,
    latest_requested_due_date: '2026-09-22',
    latest_delivery_change_reason: '调整包装',
  }
  await ui.render(createElement(DeliverySignal, { row }))
  assert.match(ui.container.textContent, /已逾期/u)
  await ui.render(createElement(DeliverySignal, { row, detail: true }))
  assert.doesNotMatch(ui.container.textContent, /已逾期|进度受阻/u)
  assert.match(ui.container.textContent, /第 2 行.*已确认改期.*2026-09-22.*调整包装/u)
  await ui.render(createElement(DeliverySignal, { row: { delivery_health: 'overdue_blocked' }, detail: true }))
  assert.match(ui.container.textContent, /进度受阻/u)
})

for (const mobile of [false, true]) {
  for (const restricted of [false, true]) {
    test(`${mobile ? '手机' : '桌面'}按授权展示${restricted ? 5 : 6}段里程碑并单阶段聚焦，全部单据不堆叠旧面板`, async (t) => {
      const { root, reads, click } = await openOrder(t, restricted, null, mobile)
      const nav = root.querySelector('[aria-label="订单履约里程碑轨道"]')
      assert.ok(nav)
      const pills = [...nav.querySelectorAll('button[data-milestone-key]')]
      assert.equal(pills.length, restricted ? 6 : 7)

      await click('接单与资料')
      assert.match(root.textContent, /船头样 6 · 生产基数 806/u)
      assert.match(root.querySelector('.order-lineage__table').textContent, /SO-0001/u)
      assert.equal(root.querySelector('[data-progress-stage="shipment"]'), null, '聚焦单阶段时不堆叠其他旧面板')

      await click('出货交付')
      assert.equal(root.querySelectorAll('.order-lineage__table tbody tr').length, 1)
      assert.match(root.querySelector('.order-lineage__table').textContent, /SHP-LINK-01/u)
      assert.match(root.querySelector('.order-lineage__table').textContent, /财务已放行.*仓库已出货/u)
      assert.ok(root.querySelector('[data-progress-stage="shipment"]'))

      if (restricted) {
        assert.match(nav.textContent, /不含财务结算段/u)
        assert.equal(nav.querySelector('[aria-label="结算回款"]'), null)
        await click('全部单据')
        assert.equal(root.querySelectorAll('.order-lineage__table tbody tr').length, 2)
        assert.doesNotMatch(root.textContent, /PAY-LINK|AR-LINK|CNY|PO-LINK/u)
        assert.equal(root.querySelector('[data-progress-stage]'), null, '全部单据视图不重复堆叠阶段旧面板')
      } else {
        await click('质检与入仓')
        assert.match(root.querySelector('.order-lineage__table').textContent, /QI-LINK-01/u)
        await click('结算回款')
        assert.match(root.querySelector('.order-lineage__table').textContent, /未结(?:余额)?\s*CNY 200/u)
        await click('全部单据')
        assert.equal(root.querySelectorAll('.order-lineage__table tbody tr').length, 9)
        assert.match(root.querySelector('.order-lineage__table').textContent, /CNY 950/u)
        assert.equal(root.querySelector('[data-progress-stage]'), null, '全部单据视图不重复堆叠阶段旧面板')
      }
      assert.deepEqual(reads.map(({ method }) => method), ['get_progress'])
    })
  }
}

test('桌面生产进度收敛为「工序与批次追溯｜本单任务」两页签并渲染工序流转与批次时间分布图', async (t) => {
  const ui = await createReactTestHarness(t)
  const [{ default: Drawer }, { JsonRpc }, { MemoryRouter }] = await Promise.all([
    import('./BusinessProgressDrawer.jsx'),
    import('../../../common/utils/jsonRpc.js'),
    import('react-router-dom'),
  ])
  const original = JsonRpc.prototype.call
  t.after(() => { JsonRpc.prototype.call = original })
  JsonRpc.prototype.call = async (method, params) => {
    if (method === 'get_progress') return { data: progressFixtureData(params, { detail: true }) }
    throw new Error(`意外请求 ${method}`)
  }
  const actions = ['workflow.task.read']
  const adminProfile = { id: 4, permissions: actions, effective_session: { actions } }
  const future = { v7_startTransition: true, v7_relativeSplatPath: true }
  await ui.render(createElement(MemoryRouter, { future }, createElement(Drawer, {
    mobile: false,
    selection: { view: 'production', id: 1 },
    adminProfile,
    canReadProduction: true,
    onClose() {},
  })))
  await ui.flush()
  const root = document.querySelector('.erp-progress-drawer--desktop')
  assert.ok(root)
  const nav = root.querySelector('[aria-label="进度明细分类"]')
  const tabs = [...nav.querySelectorAll('[role="tab"]')]
  assert.deepEqual(tabs.map((node) => node.textContent), ['工序与批次追溯', '本单任务'])
  assert.ok(root.querySelector('[aria-label="工序 WIP 阶段流转轨"]'))
  assert.ok(root.querySelector('[aria-label="批次并行加工与时间分布"]'))
  assert.ok(root.querySelector('[aria-label="领料齐套明细"]'))
  assert.ok(root.querySelector('[aria-label="本单产品明细"]'))
})
