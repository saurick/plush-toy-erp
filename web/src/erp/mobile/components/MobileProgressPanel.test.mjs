import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement as h } from 'react'
import { RpcMethod } from '../../../common/consts/rpcMethods.generated.mjs'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'

async function progressPanel(t, access = { global: true, sales: true }) {
  const requests = []
  const harness = await businessFormHarness(t, {
    rpc(method, params) {
      if (method !== RpcMethod.business.LIST_PROGRESS) throw new Error(`意外请求 ${method}`)
      requests.push(params)
      return { data: {
        snapshot_at: '2026-09-22T00:00:00Z',
        access: { sales: !!access.sales, production: !!access.production, tasks: true, wip: false },
        rows: [],
        total: 0,
        counts: {
          total: 0,
overdue: 0,
due_soon: 0,
blocked: 0,
undated: 0,
unlinked: 0,
          delivery: { closed: 0, unknown: 0, delivered: 0 },
        },
      } }
    },
  })
  const [{ default: Panel }, { MemoryRouter }, { MobileListSearchHost }] = await Promise.all([
    import('./MobileProgressPanel.jsx'),
    import('react-router-dom'),
    import('../../../common/components/navigation/MobileListSearch.jsx'),
  ])
  const props = { active: true, access, scopeKey: 'progress', roleKey: access.scopedDelivery ? 'sales' : 'boss', adminProfile: {} }
  await harness.render(h(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, h(MobileListSearchHost, null, h(Panel, props))))
  const row = document.querySelector('.mobile-progress-control-row')
  const openFilters = async (root = row) => {
    const trigger = root.querySelector('.mobile-filter-trigger')
    await harness.click(trigger)
    const dialog = document.getElementById(trigger.getAttribute('aria-controls'))
    assert.equal(dialog?.getAttribute('aria-label'), '筛选进度')
    return dialog
  }
  return { ...harness, row, openFilters, latest: () => requests.at(-1) }
}

const buttonNamed = (root, label) => [...root.querySelectorAll('button')]
  .find((button) => button.textContent.trim() === label)
const viewChoice = (dialog, label) => buttonNamed(dialog.querySelector('[aria-label="查看方式"]'), label)

test('整单首行只留快捷条件和漏斗，切换明细、重置和返回时保持正确的查询范围', async (t) => {
  const { row, openFilters, click, latest } = await progressPanel(t)
  assert.equal(row.children.length, 2)
  assert.deepEqual([...row.querySelectorAll('.mobile-progress-risks .erp-filter-chip__label')].map((item) => item.textContent),
    ['全部', '已逾期', '7天内', '受阻'])
  assert.doesNotMatch(row.textContent, /整单/u)
  await click(row.querySelector('[aria-label^="已逾期"]'))
  await click(row.querySelector('[aria-label^="仅看任务受阻"]'))
  assert.equal(latest().blocked_only, true)
  assert.equal(latest().due_status, 'overdue')
  const filters = await openFilters()
  assert.equal(viewChoice(filters, '整单').getAttribute('aria-pressed'), 'true')
  await click(viewChoice(filters, '产品明细'))
  assert.equal(row.querySelector('.mobile-filter-trigger').getAttribute('aria-expanded'), 'false')
  assert.equal(latest().display, 'lines')
  assert.equal(latest().delivery_status, 'all')
  assert.equal(latest().due_status, 'all')
  assert.equal(latest().blocked_only, false)
  const back = row.firstElementChild
  assert.equal(back.textContent.trim(), '返回整单')
  await click(row.querySelector('[aria-label^="逾期"]'))
  const details = await openFilters()
  assert.equal(viewChoice(details, '产品明细').getAttribute('aria-pressed'), 'true')
  await click(buttonNamed(details, '全部记录'))
  assert.equal(latest().scope, 'all')
  await click(buttonNamed(details, '重置筛选'))
  assert.equal(latest().scope, 'active')
  assert.equal(latest().display, 'lines')
  assert.equal(latest().delivery_status, 'overdue')
  await click(details.querySelector('[aria-label="关闭筛选"]'))
  await click(back)
  assert.equal(latest().display, undefined)
  assert.equal(latest().delivery_status, undefined)
  assert.equal(latest().due_status, 'all')
  assert.equal(latest().blocked_only, false)
  assert.equal(row.children.length, 2)
  assert.ok(row.querySelector('[aria-label="交期情况"]'))
})

test('搜索独立切换查看方式，范围、关键词和明细状态随搜索查询更新', async (t) => {
  const { row, openFilters, click, fill, latest } = await progressPanel(t)
  await click(row.querySelector('[aria-label^="7天内到期"]'))
  await click(document.querySelector('[aria-label="展开搜索栏"]'))
  const search = document.querySelector('.erp-mobile-search-page')
  const shortcuts = search.querySelector('[aria-label="搜索快捷筛选"]')
  const scope = () => document.getElementById(shortcuts.getAttribute('aria-describedby')).textContent
  await fill(search.querySelector('input'), 'SO')
  await click(search.querySelector('.erp-search-submit'))
  assert.equal(scope(), '范围：订单交付 · 整单 · 7天内到期')
  await click(viewChoice(await openFilters(search), '产品明细'))
  assert.equal(scope(), '范围：订单交付 · 产品明细')
  assert.equal(latest().keyword, 'SO')
  assert.equal(latest().display, 'lines')
  await click(buttonNamed(shortcuts, '已交付'))
  assert.equal(scope(), '范围：订单交付 · 产品明细 · 已交付')
  const details = await openFilters(search)
  await click(buttonNamed(details, '全部记录'))
  assert.equal(latest().scope, 'all')
  await click(buttonNamed(details, '重置筛选'))
  assert.equal(latest().scope, 'active')
  assert.equal(latest().display, 'lines')
  assert.equal(latest().delivery_status, 'delivered')
  await click(viewChoice(details, '整单'))
  assert.equal(scope(), '范围：订单交付 · 整单')
  assert.equal(latest().keyword, 'SO')
  assert.equal(latest().delivery_status, undefined)
  assert.equal(row.querySelector('[aria-label^="7天内到期"]').getAttribute('aria-pressed'), 'true')
})

for (const [name, access, view] of [
  ['仅销售明细权限', { sales: true, scopedDelivery: true }, 'orders'],
  ['生产进度', { global: true, production: true }, 'production'],
]) {
  test(`${name}在列表和搜索均不提供整单切换或返回`, async (t) => {
    const { row, openFilters, click, latest } = await progressPanel(t, access)
    assert.equal(latest().view, view)
    assert.doesNotMatch(row.textContent, /整单/u)
    if (access.scopedDelivery) {
      assert.equal(latest().display, 'lines')
      await click(row.querySelector('[aria-label^="逾期"]'))
      assert.equal(latest().display, 'lines')
      assert.equal(latest().delivery_status, 'overdue')
    } else {
      assert.equal(latest().display, undefined)
      assert.ok(row.querySelector('[aria-label="交期情况"]'))
    }
    const filters = await openFilters()
    assert.doesNotMatch(filters.textContent, /查看方式|返回整单/u)
    await click(filters.querySelector('[aria-label="关闭筛选"]'))
    await click(document.querySelector('[aria-label="展开搜索栏"]'))
    const search = document.querySelector('.erp-mobile-search-page')
    assert.doesNotMatch(search.textContent, /整单/u)
    assert.doesNotMatch((await openFilters(search)).textContent, /查看方式|返回整单/u)
  })
}

test('手机进度从历史进入和恢复时均使用顶栏返回，浏览器返回恢复列表', async (t) => {
  const detail = { scope: 'progress', query: { view: 'orders' }, selection: { view: 'orders', id: 1 } }
  const { click, flush } = await progressPanel(t)
  const pop = async (mobileProgress) => {
    await act(async () => {
      window.history.replaceState({ mobileProgress }, '')
      window.dispatchEvent(new window.PopStateEvent('popstate', { state: window.history.state }))
    })
    await flush()
  }
  const back = () => document.querySelector('.app-panel-dialog--full .mobile-task-flow-header [aria-label="返回交付进度"]')
  await pop(detail)
  await click(back())
  assert.equal(window.history.state.mobileProgress.selection, null)
  await pop({ ...detail, detailEntry: true })
  assert.ok(back())
  await pop({ ...detail, selection: null })
  assert.equal(window.history.state.mobileProgress.selection, null)
  assert.equal(Boolean(back()), false)
})

test('进度滚动合并历史写入，重复位置和隐藏面板不重复写入', async (t) => {
  const harness = await businessFormHarness(t, { rpc: () => new Promise(() => {}) })
  const [{ default: Panel }, { MemoryRouter }] = await Promise.all([
    import('./MobileProgressPanel.jsx'),
    import('react-router-dom'),
  ])
  const props = { active: true, access: { sales: true, production: false }, scopeKey: 'test-account', roleKey: 'sales', adminProfile: {} }
  const render = (active) => harness.render(h(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, h(Panel, { ...props, active })))
  await render(true)
  const scroll = document.querySelector('.mobile-progress-scroll')
  const replace = window.history.replaceState.bind(window.history)
  const writes = []
  window.history.replaceState = (...args) => { writes.push(args[0]); return replace(...args) }
  const scrollTo = (top) => {
    scroll.scrollTop = top
    scroll.dispatchEvent(new window.Event('scroll'))
  }
  const settleScroll = () => act(async () => new Promise((resolve) => setTimeout(resolve, 200)))
  await act(async () => {
    for (let top = 1; top <= 200; top += 1) scrollTo(top)
  })
  assert.equal(writes.length, 0, '连续滚动不逐帧调用 History API')
  await settleScroll()
  assert.equal(writes.length, 1)
  assert.equal(window.history.state.mobileProgress.scrollTop, 200)
  writes.length = 0
  await act(async () => scrollTo(200))
  await settleScroll()
  assert.equal(writes.length, 0, '相同页面状态不重复写入')
  await render(false)
  writes.length = 0
  await act(async () => scrollTo(0))
  await settleScroll()
  assert.equal(writes.length, 0, '隐藏进度不覆盖待办正在使用的历史状态')
  assert.equal(window.history.state.mobileProgress.scrollTop, 200)
})

test('等待进度数据时保留恢复位置，返回历史和卸载时取消旧滚动写入', async (t) => {
  const harness = await businessFormHarness(t, { rpc: () => new Promise(() => {}) })
  const [{ default: Panel }, { MemoryRouter }] = await Promise.all([
    import('./MobileProgressPanel.jsx'),
    import('react-router-dom'),
  ])
  window.history.replaceState({ mobileProgress: { scope: 'test-account', scrollTop: 360 }, mobileRoleTasksMainTab: 'progress' }, '')
  const props = { active: true, access: { sales: true, production: false }, scopeKey: 'test-account', roleKey: 'sales', adminProfile: {} }
  await harness.render(h(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, h(Panel, props)))
  assert.equal(window.history.state.mobileProgress.scrollTop, 360, '加载前不能用空容器位置覆盖保存的位置')
  const scroll = document.querySelector('.mobile-progress-scroll')
  const queueScroll = async () => act(async () => {
    scroll.scrollTop = 600
    scroll.dispatchEvent(new window.Event('scroll'))
  })
  await queueScroll()
  await act(async () => {
    window.history.replaceState({ ...window.history.state, mobileProgress: { scope: 'test-account', scrollTop: 120 } }, '')
    window.dispatchEvent(new window.PopStateEvent('popstate', { state: window.history.state }))
  })
  await act(async () => new Promise((resolve) => setTimeout(resolve, 200)))
  assert.equal(window.history.state.mobileProgress.scrollTop, 120)
  assert.equal(window.history.state.mobileRoleTasksMainTab, 'progress')
  await queueScroll()
  await harness.render(null)
  await act(async () => new Promise((resolve) => setTimeout(resolve, 200)))
  assert.equal(window.history.state.mobileProgress.scrollTop, 120, '离开后不能再写入旧页面的滚动位置')
})

test('从默认进度页返回旧统计记录时，同一查询也清理失效的历史状态', async (t) => {
  const harness = await businessFormHarness(t, { rpc: () => new Promise(() => {}) })
  const [{ default: Panel }, { MemoryRouter }] = await Promise.all([
    import('./MobileProgressPanel.jsx'),
    import('react-router-dom'),
  ])
  const props = {
    active: true,
    access: { global: true, sales: true, production: true, finance: true },
    scopeKey: 'history-account',
    roleKey: 'boss',
    adminProfile: {},
  }
  await harness.render(h(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, h(Panel, props)))
  const saved = window.history.state.mobileProgress
  assert.equal(saved.query.view, 'orders')
  await act(async () => {
    const mobileProgress = {
      ...saved,
      query: { view: 'statistics' },
      queries: { ...saved.queries, statistics: { view: 'statistics' } },
      statisticsQuery: 'report=receivables',
      detailEntry: true,
      scrollTop: 260,
    }
    window.history.replaceState({ ...window.history.state, mobileProgress }, '')
    window.dispatchEvent(new window.PopStateEvent('popstate', { state: window.history.state }))
  })
  const restored = window.history.state.mobileProgress
  assert.equal(restored.query.view, 'orders')
  assert.equal(restored.scrollTop, 0)
  assert.equal('detailEntry' in restored, false)
  assert.equal('statisticsQuery' in restored, false)
  assert.equal('statistics' in restored.queries, false)
})
