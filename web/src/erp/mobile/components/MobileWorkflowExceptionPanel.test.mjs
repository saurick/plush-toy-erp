import { act, createElement } from 'react'
import assert from 'node:assert/strict'
import test from 'node:test'
import { registerJSXTestLoader, installTestDOM } from '../../../../scripts/test/reactRuntime.mjs'

test('mobile exceptions restore and refresh browse filters within an access scope', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { default: Panel }, { JsonRpc }] = await Promise.all([
    import('react-dom/client'),
    import('./MobileWorkflowExceptionPanel.jsx'),
    import('../../../common/utils/jsonRpc.js'),
  ])
  window.history.replaceState({
    mobileRoleTasksMainTab: 'exceptions',
    mobileWorkflowExceptions: {
      accessScope: 'account-1',
      query: { filters: { moduleKey: 'quality' }, keyword: '复检', state: 'closed', view: 'orders', loadedCount: 40 },
    },
  }, '')
  const original = JsonRpc.prototype.call
  const reads = []
  JsonRpc.prototype.call = async (method, params) => {
    assert.equal(method, 'list_exceptions')
    reads.push(params)
    return { data: { items: [], tasks: [], orders: [], total: 0, view_total: 0, open: 0, closed: 0, pending_plan: 0, executing: 0, pending_tasks: 0, affected_orders: 0 } }
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    JsonRpc.prototype.call = original
    dom.restore()
  })
  const scrollContainerRef = { current: container }
  const render = (scope, refreshKey = 0) => act(async () => root.render(createElement(Panel, { key: scope, accessScope: scope, profile: { id: scope }, scrollContainerRef, refreshKey })))
  await render('account-1')
  assert.deepEqual(reads.at(-1), { state: 'closed', view: 'orders', limit: 20, offset: 0 })
  assert.equal(container.querySelector('input'), null)
  await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === '返回异常跟踪').click())
  assert.deepEqual([...container.querySelectorAll('.erp-filter-chip__count')].map((node) => node.textContent), ['0', '0', '0', '0', '0'])
  assert.equal(window.history.state.mobileRoleTasksMainTab, 'exceptions')
  const clear = [...container.querySelectorAll('button')].find((button) => button.querySelector('.erp-filter-chip__label')?.textContent === '已处理完')
  assert.ok(clear)
  assert.equal(clear.getAttribute('aria-pressed'), 'true')
  assert.ok(clear.querySelector('.erp-filter-chip__clear'))
  await act(async () => clear.click())
  assert.equal(reads.at(-1).state, undefined)
  assert.equal(reads.at(-1).keyword, undefined)
  assert.equal(clear.getAttribute('aria-pressed'), 'false')
  assert.equal(clear.querySelector('.erp-filter-chip__clear'), null)
  assert.equal(container.querySelector('input'), null)
  await act(async () => [...container.querySelectorAll('button')].find((button) => button.querySelector('.erp-filter-chip__label')?.textContent === '执行与复检中').click())
  assert.equal(reads.at(-1).state, 'executing')
  assert.equal(reads.at(-1).offset, 0)
  await act(async () => root.render(null))
  await render('account-1')
  assert.deepEqual(reads.at(-1), { state: 'executing', limit: 20, offset: 0 })
  const readCount = reads.length
  await render('account-1', 1)
  assert.equal(reads.length, readCount + 1)
  assert.deepEqual(reads.at(-1), { state: 'executing', limit: 20, offset: 0 })
  await render('account-2')
  assert.deepEqual(reads.at(-1), { limit: 20, offset: 0 })
})
