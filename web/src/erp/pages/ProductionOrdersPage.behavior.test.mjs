import assert from 'node:assert/strict'

import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { installRpcCallHarness } from '../../../scripts/test/rpcApiTestHarness.mjs'
import { productionWipFixture } from '../../../scripts/test/productionWipFixture.mjs'

async function mountOrders(
  t,
  permissions,
  { status = 'RELEASED', failRefresh = false, reviewAction, holdRefresh, holdDetail, itemPatch, nextList } = {}
) {
  // 路由翻页使用 Node 的 Request，取消信号也必须来自同一运行环境。
  const nativeAbortController = globalThis.AbortController
  const ui = await createReactTestHarness(t)
  globalThis.AbortController = nativeAbortController
  const { runtimeWindow } = ui
  const { AbortController, AbortSignal } = runtimeWindow
  t.after(() => {
    Object.assign(runtimeWindow, { AbortController, AbortSignal })
  })
  Object.assign(runtimeWindow, { AbortController: nativeAbortController, AbortSignal: globalThis.AbortSignal })
  const [
    { createMemoryRouter, RouterProvider },
    { App },
    { default: AntdAppBridge },
    { default: Page },
    { BusinessPageContext },
    { ERPThemeProvider },
  ] = await Promise.all([
    import('react-router-dom'),
    import('antd'),
    import('../../common/components/AntdAppBridge.jsx'),
    import('./ProductionOrdersPage.jsx'),
    import('../hooks/useBusinessPageContext.js'),
    import('../../common/theme/erpTheme.jsx'),
  ])
  const { message } = await import('../../common/utils/antdApp.js')
  const feedback = []
  for (const level of ['success', 'error', 'warning', 'info']) {
    t.mock.method(message, level, (value) =>
      feedback.push([level, value.content ?? value])
    )
  }
  const { production_order, production_order_items, material_requirements } =
    productionWipFixture()
  const order = { ...production_order, order_no: 'MO-1', status }
  const review = { item_id: production_order_items[0].id, materials: [], reason: '试算', applicant_id: reviewAction === 'withdraw' ? 7 : 8 }
  if (reviewAction && reviewAction !== 'submit') order.plan_review = review
  const detail = {
    production_order: order,
    production_order_items: production_order_items.map((item) => ({
      ...item,
      ...itemPatch,
    })),
    production_material_requirements: material_requirements,
    material_requirements_state: 'READY',
  }
  const calls = []
  const setResponse = installRpcCallHarness((cleanup) => t.after(cleanup), { allowLateResponse: Boolean(holdDetail) })
  const referenceSignals = []
  setResponse((method, params, { init }) => {
    calls.push({ method, params })
    if (method === 'get_production_order') return holdDetail ? holdDetail(detail) : { data: detail }
    if (method === 'list_units') {
      return {
        data: {
          units: [{ id: 103, name: '只', code: 'PCS', precision: 0 }],
          total: 1,
          limit: 200,
          offset: 0,
        },
      }
    }
    if (method === 'list_production_order_reference_options') {
      if (!params.selected_ids) {
        return {
          data: {
            reference_type: params.reference_type,
            options: [],
            total: 0,
            limit: params.limit,
            offset: params.offset,
          },
        }
      }
      referenceSignals.push(init.signal)
      const options = params.selected_ids.map((value) => ({
        value,
        label: `已选资料 ${value}`,
        selectable: true,
      }))
      return {
        data: {
          reference_type: params.reference_type,
          options,
          total: options.length,
          limit: 50,
          offset: 0,
        },
      }
    }
    if (method === 'adjust_production_order_plan') {
      order.version = params.expected_version + 1
      order.plan_review = params.review_action === 'submit' ? review : { ...review, decision: params.review_action }
      return { data: detail }
    }
    if (method === 'cancel_production_order') {
      return {
        data: {
          ...detail,
          production_order: { ...order, version: 3, status: 'CANCELLED' },
        },
      }
    }
    if (method !== 'list_production_orders') {
      throw new Error(`Unexpected ${method}`)
    }
    if (nextList && calls.length > 1) return nextList(params)
    if (holdRefresh && calls.length === 2) return holdRefresh.promise
    if (failRefresh && calls.length > 1) {
      if (failRefresh === 'once') failRefresh = false
      throw new Error('offline')
    }
    return {
      data: {
        production_orders: [
          {
            id: 7,
            version: calls.length,
            order_no: `MO-${calls.length}`,
            plan_review: order.plan_review,
            status,
            item_count: 1,
          },
        ],
        total: nextList ? params.limit + 1 : 1,
        limit: params.limit,
        offset: params.offset,
      },
    }
  })
  let refresh = null
  const context = {
    adminProfile: {
      id: 7,
      permissions,
      effective_session: { actions: permissions },
    },
    registerPageRefresh(handler) {
      refresh = handler
      return () => {
        refresh = null
      }
    },
  }
  const path = '/erp/production/orders'
  const element = h(
    App,
    null,
    h(AntdAppBridge),
    h(BusinessPageContext.Provider, { value: context }, h(Page))
  )
  const router = createMemoryRouter([{ path, element }], {
    initialEntries: [`${path}?keyword=MO-&status=${status}`],
  })
  t.after(() => router.dispose())
  await ui.render(
    h(
      ERPThemeProvider,
      null,
      h(RouterProvider, { router, future: { v7_startTransition: true } })
    )
  )
  return {
    ui,
    calls,
    referenceSignals,
    feedback,
    action: (key) =>
      ui.container.querySelector(`[data-business-action-key="${key}"]`),
    async select() {
      const row = ui.container.querySelector('tr[data-row-key="7"]')
      assert.ok(Boolean(row))
      await ui.act(async () => row.click())
      await ui.flush()
    },
    get refresh() {
      return refresh
    },
  }
}

test('生产计划单沿用外壳刷新，保留查询条件并替换列表，卸载时注销', async (t) => {
  const screen = await mountOrders(t, ['pmc.plan.read'])
  const { ui, calls } = screen
  assert.deepEqual(
    calls.map((c) => c.method),
    ['list_production_orders']
  )
  assert.equal(createOrderButtons(ui).length, 0)
  assert.equal(calls[0].params.keyword, 'MO-')
  assert.equal(calls[0].params.status, 'RELEASED')
  assert.match(ui.container.textContent, /MO-1/u)
  assert.doesNotMatch(ui.container.textContent, /刷新当前页/u)
  assert.equal(ui.container.querySelectorAll('[data-icon="reload"]').length, 0)
  await ui.act(async () => {
    assert.equal(await screen.refresh(), true)
  })
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1], calls[0])
  assert.doesNotMatch(ui.container.textContent, /MO-1/u)
  assert.match(ui.container.textContent, /MO-2/u)
  await ui.unmount()
  assert.equal(screen.refresh, null)
})

test('无查看权限时生产计划单首次加载和外壳刷新均不读订单', async (t) => {
  const screen = await mountOrders(t, [])
  assert.match(
    screen.ui.container.textContent,
    /当前账号没有查看生产订单的权限/u
  )
  await screen.ui.act(async () => {
    await screen.refresh()
  })
  assert.deepEqual(screen.calls, [])
})

function createOrderButtons(ui) {
  return [...ui.container.querySelectorAll('button')].filter(
    (button) => button.textContent.trim() === '新建生产订单'
  )
}

test('同时具备计划读取和创建权限时，列表提供唯一可用的新建入口', async (t) => {
  const { ui } = await mountOrders(t, ['pmc.plan.read', 'pmc.plan.create'])
  const buttons = createOrderButtons(ui)
  assert.equal(buttons.length, 1)
  assert.equal(buttons[0].disabled, false)
})

test('工序只读账号可查看订单快照，不能凭计划写权限越过计划读取授权', async (t) => {
  const { ui, action, select, calls } = await mountOrders(t, [
    'production.wip.read',
    'pmc.plan.update',
    'pmc.plan.create',
  ])
  assert.equal(createOrderButtons(ui).length, 0)
  await select()
  assert.equal(Boolean(action('edit')), false)
  assert.equal(Boolean(action('cancel')), false)
  assert.equal(Boolean(action('release')), false)
  assert.match(action('route-execution').textContent, /查看工序/u)
  assert.equal(action('view').disabled, false)
  await ui.act(async () => action('view').click())
  await ui.flush()
  assert.match(ui.container.textContent, /毛绒小熊/u)
  assert.match(ui.container.textContent, /棕色短毛绒布/u)
  assert.doesNotMatch(ui.container.textContent, /保存草稿|新建生产订单/u)
  assert.deepEqual(
    calls.map((c) => c.method),
    ['list_production_orders', 'get_production_order']
  )
  assert.deepEqual(calls[1].params, { production_order_id: 7 })
})

const editor = ['pmc.plan.read', 'pmc.plan.update']
const linkedDraft = {
  status: 'DRAFT',
  itemPatch: { sales_order_item_id: 21, bom_header_id: 22 },
}

for (const [missing, label] of [
  ['sales_order.read', '销售订单行'],
  ['sales_order_item.read', '销售订单行'],
  ['bom.read', 'BOM 版本'],
]) {
  test(`草稿编辑缺少 ${missing} 时退回快照且不读取历史候选`, async (t) => {
    const sources = ['sales_order.read', 'sales_order_item.read', 'bom.read']
    const { ui, action, select, calls, feedback } = await mountOrders(
      t,
      [...editor, ...sources.filter((code) => code !== missing)],
      linkedDraft
    )
    await select()
    await ui.act(async () => action('edit').click())
    await ui.flush()
    assert.deepEqual(feedback, [
      ['info', `订单关联的${label}不在当前账号读取范围内，已按只读方式打开`],
    ])
    assert.match(ui.container.textContent, /毛绒小熊/u)
    assert.doesNotMatch(ui.container.textContent, /保存草稿/u)
    assert.deepEqual(calls.map(({ method }) => method), [
      'list_production_orders',
      'get_production_order',
      'get_production_order',
    ])
  })
}

test('列表为草稿但编辑时已发布，重新读取后只读打开', async (t) => {
  let reads = 0
  const { ui, action, select, feedback, calls } = await mountOrders(t, editor, {
    status: 'DRAFT',
    holdDetail: async (detail) => ({
      data: ++reads === 1 ? detail : {
        ...detail,
        production_order: { ...detail.production_order, version: detail.production_order.version + 1, status: 'RELEASED' },
      },
    }),
  })
  await select()
  await ui.act(async () => action('edit').click())
  await ui.flush()
  assert.equal(reads, 2)
  assert.deepEqual(feedback, [['info', '订单已不在草稿状态，已按只读方式打开']])
  assert.doesNotMatch(ui.container.textContent, /保存草稿/u)
  assert.equal(calls.some(({ method }) => method === 'list_production_order_reference_options'), false)
})

test('编辑草稿时仅销售订单行候选带生产单号，五类历史候选共用本次读取信号', async (t) => {
  const { ui, action, select, calls, referenceSignals, feedback } =
    await mountOrders(
      t,
      [...editor, 'sales_order.read', 'sales_order_item.read', 'bom.read'],
      linkedDraft
    )
  await select()
  await ui.act(async () => action('edit').click())
  await ui.flush()
  assert.deepEqual(feedback, [], JSON.stringify(calls))
  assert.equal(calls.filter(({ method }) => method === 'list_units').length, 1)
  const requests = calls
    .filter(({ method }) => method === 'list_production_order_reference_options')
    .map(({ params }) => params)
  for (const query of requests.filter((params) => !params.selected_ids)) {
    assert.equal(query.production_order_id, query.reference_type === 'sales_order_item' ? 7 : undefined)
  }
  const references = requests
    .filter((params) => params.selected_ids)
    .sort((a, b) => a.selected_ids[0] - b.selected_ids[0])
  assert.deepEqual(references, [
    { reference_type: 'sales_order_item', selected_ids: [21], production_order_id: 7 },
    { reference_type: 'active_bom', selected_ids: [22] },
    { reference_type: 'product', selected_ids: [101] },
    { reference_type: 'product_sku', selected_ids: [102] },
    { reference_type: 'unit', selected_ids: [103] },
  ])
  assert.equal(new Set(referenceSignals).size, 1)
  assert.equal(referenceSignals[0].aborted, false)
})

for (const [status, disabled] of [
  ['DRAFT', [false, true, false]],
  ['RELEASED', [true, false, false]],
  ['CLOSED', [true, true, true]],
]) {
  test(`${status} 选择生产订单前后按生命周期启用编辑、关闭和取消`, async (t) => {
    const { action, select } = await mountOrders(
      t,
      ['pmc.plan.read', 'pmc.plan.update'],
      { status }
    )
    const state = () =>
      ['edit', 'close', 'cancel'].map((key) => action(key).disabled)
    assert.deepEqual(state(), [true, true, true])
    await select()
    assert.deepEqual(state(), disabled)
  })
}

test('生产订单取消必须有原因，写成功后刷新中断不重放写入', async (t) => {
  const { ui, action, select, calls, feedback } = await mountOrders(
    t,
    ['pmc.plan.read', 'pmc.plan.update'],
    { failRefresh: true }
  )
  const dialog = () => document.querySelector('[role="dialog"]')
  async function click(button) {
    assert.ok(Boolean(button))
    await ui.act(async () => button.click())
    await ui.flush()
  }
  const button = (text) =>
    [...dialog().querySelectorAll('button')].find(
      (b) => b.textContent.replace(/\s/gu, '') === text
    )
  await select()
  await click(action('close'))
  assert.match(dialog().textContent, /生产数量尚未全部完成/u)
  await click(button('返回'))
  await click(action('cancel'))
  assert.match(dialog().textContent, /已有生效生产记录的订单不能直接取消/u)
  await click(button('确认取消'))
  // Ant Form publishes validation messages on the next timer turn.
  const deadline = Date.now() + 1000
  while (
    !dialog().textContent.includes('请填写取消原因') &&
    Date.now() < deadline
  ) {
    await ui.flush()
  }
  assert.match(dialog().textContent, /请填写取消原因/u)
  assert.deepEqual(
    calls.map((c) => c.method),
    ['list_production_orders', 'get_production_order']
  )
  const field = dialog().querySelector('textarea')
  await ui.act(async () => {
    Object.getOwnPropertyDescriptor(
      ui.runtimeWindow.HTMLTextAreaElement.prototype,
      'value'
    ).set.call(field, '  客户取消  ')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(button('确认取消'))
  assert.deepEqual(
    calls.map((c) => c.method),
    [
      'list_production_orders',
      'get_production_order',
      'cancel_production_order',
      'list_production_orders',
    ]
  )
  const { idempotency_key, ...intent } = calls[2].params
  assert.ok(idempotency_key)
  assert.deepEqual(intent, {
    production_order_id: 7,
    expected_version: 2,
    reason: '客户取消',
  })
  assert.equal(action('cancel').disabled, true)
  assert.deepEqual(feedback[0], ['success', '生产订单取消成功'])
  assert.match(feedback[1][1], /网络错误|加载生产订单失败/u)
})

test('查看接续正在加载的生产单，清空选择后迟到的详情不打开也不重新选中', async (t) => {
  const pending = Promise.withResolvers()
  const { ui, action, select, calls } = await mountOrders(t, ['pmc.plan.read'], {
    holdDetail: async (detail) => {
      await pending.promise
      return { data: detail }
    },
  })
  await select()
  await ui.act(async () => action('view').click())
  assert.equal(calls.filter((call) => call.method === 'get_production_order').length, 1)
  await ui.act(async () => action('clear-selection').click())
  await ui.act(async () => pending.resolve())
  await ui.flush()
  assert.equal(action('view').disabled, true)
  assert.doesNotMatch(ui.container.textContent, /棕色短毛绒布/u)
})

test('刷新列表后查看生产单重新读取，不能沿用刷新前选中快照', async (t) => {
  const screen = await mountOrders(t, ['pmc.plan.read'])
  await screen.select()
  await screen.ui.act(async () => screen.refresh())
  await screen.ui.act(async () => screen.action('view').click())
  await screen.ui.flush()
  assert.equal(screen.calls.filter((call) => call.method === 'get_production_order').length, 2)
})

test('列表刷新中止未完成的选择，迟到的订单详情不会留下半选中状态', async (t) => {
  const pending = Promise.withResolvers()
  const screen = await mountOrders(t, ['pmc.plan.read'], {
    holdDetail: async (detail) => {
      await pending.promise
      return { data: detail }
    },
  })
  await screen.select()
  await screen.ui.act(async () => screen.refresh())
  await screen.ui.act(async () => pending.resolve())
  await screen.ui.flush()
  assert.equal(screen.action('view').disabled, true)
  assert.equal(screen.action('clear-selection'), null)
  assert.equal(screen.ui.container.querySelector('tr.ant-table-row-selected'), null)
})

for (const [reviewAction, label] of Object.entries({
  submit: '提交生产经理审批', approve: '批准并复查齐套', reject: '驳回申请', withdraw: '撤回申请',
})) {
  for (const failRefresh of [false, 'once']) {
    test(`在制变更「${label}」只写一次，${failRefresh ? '回读失败时只重试读取' : '按原筛选回读列表'}`, async (t) => {
      const screen = await mountOrders(t, [
        'pmc.plan.read', 'pmc.plan.update',
        ['approve', 'reject'].includes(reviewAction) ? 'production.replan.approve' : 'production.replan.submit',
      ], { reviewAction, failRefresh })
      const { ui, calls, action, select, feedback } = screen
      const click = async (node) => {
        assert.ok(Boolean(node), '办理控件应可用')
        await ui.act(async () => node.click())
        await ui.flush()
      }
      const button = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.replace(/\s/gu, '') === text)
      const fill = async (input, value) => {
        await ui.act(async () => {
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value)
          input.dispatchEvent(new Event('input', { bubbles: true }))
        })
      }
      await select()
      await click(action('view'))
      await click(button(reviewAction === 'submit' ? '申请在制变更' : reviewAction === 'withdraw' ? '撤回在制变更' : '审批在制变更'))
      const dialog = document.querySelector('[role="dialog"]')
      if (reviewAction === 'reject') await click([...dialog.querySelectorAll('label')].find((e) => e.textContent.includes('驳回'))?.querySelector('input'))
      if (reviewAction === 'submit') {
        const combo = dialog.querySelector('[role="combobox"]')
        await ui.act(async () => combo.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })))
        await ui.flush()
        await click(document.querySelector('.ant-select-item-option'))
        await fill(dialog.querySelector('input[inputmode="decimal"]'), '12')
      }
      await fill(dialog.querySelector('textarea'), '调整交期')
      await click(button(label))
      const writes = calls.filter(({ method }) => method === 'adjust_production_order_plan')
      assert.deepEqual(writes.map(({ params }) => params.review_action), [reviewAction])
      const reads = calls.filter(({ method }) => method === 'list_production_orders')
      assert.deepEqual(reads, [calls[0], calls[0]])
      assert.equal(calls.indexOf(reads[1]) > calls.indexOf(writes[0]), true)
      if (failRefresh) {
        assert.equal(feedback.filter(([level]) => level === 'warning').length, 1)
        await ui.act(async () => { assert.equal(await screen.refresh(), true) })
        assert.equal(calls.filter(({ method }) => method === 'adjust_production_order_plan').length, 1)
        assert.deepEqual(calls.filter(({ method }) => method === 'list_production_orders'), [calls[0], calls[0], calls[0]])
      }
    })
  }
}

test('外壳刷新网络失败由容器提示一次', async (t) => {
  const screen = await mountOrders(t, ['pmc.plan.read'], { failRefresh: true })
  await screen.ui.act(async () => { await assert.rejects(screen.refresh()) })
  assert.deepEqual(screen.feedback, [])
})

test('新读取取消较慢的刷新，旧读取返回取消且不误报失败', async (t) => {
  const holdRefresh = Promise.withResolvers()
  const screen = await mountOrders(t, ['pmc.plan.read'], { holdRefresh })
  await screen.ui.act(async () => {
    const old = screen.refresh()
    const current = screen.refresh()
    assert.equal(await old, null)
    assert.equal(await current, true)
  })
  assert.deepEqual(screen.feedback, [])
})

test('生产单发布显示目标编号，换页读取冻结，未命中时旧确认不能发布', async (t) => {
  const pending = Promise.withResolvers()
  const { action, calls, feedback, select, ui } = await mountOrders(
    t,
    ['pmc.plan.read', 'pmc.plan.update'],
    { status: 'DRAFT', nextList: () => pending.promise }
  )
  await select()
  assert.equal(action('release').disabled, false)
  await ui.act(async () => action('release').click())
  await ui.flush()
  const dialog = document.querySelector('.ant-modal-confirm')
  assert.ok(dialog, '发布须打开确认框')
  assert.match(dialog.textContent, /生产订单「MO-1」/u)
  const confirm = dialog.querySelector('.ant-modal-confirm-btns .ant-btn-primary')
  assert.equal(confirm.textContent.trim(), '确认发布')

  const { limit } = calls[0].params
  await ui.act(async () => ui.container.querySelector('.ant-pagination-next button').click())
  await ui.flush()
  assert.equal(calls.at(-1).method, 'list_production_orders')
  assert.equal(calls.at(-1).params.offset, limit)
  assert.equal(action('release').disabled, true)
  await ui.act(async () => {
    pending.resolve({
      data: {
        production_orders: [{ id: 8, version: 1, order_no: 'MO-2', status: 'DRAFT', item_count: 1 }],
        offset: limit,
        limit,
        total: limit + 1,
      },
    })
  })
  await ui.flush()
  assert.match(ui.container.textContent, /MO-2/u)
  assert.equal(action('clear-selection'), null)
  assert.equal(action('release').disabled, true)
  assert.ok(confirm.isConnected)
  await ui.act(async () => confirm.click())
  await ui.flush()
  assert.deepEqual(feedback.at(-1), ['warning', '生产订单已变化，请重新选择后核对'])
  assert.equal(calls.some(({ method }) => method === 'release_production_order'), false)
})
