import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'

test('没有来源表单时手机复杂编制展示电脑办理提示，已办支持来回查看', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Screen } = await import('./MobileTaskActionScreen.jsx')
  let mounted = 0
  let back = 0
  let receipts = 0
  const task = {
    task_name: '准备产品资料',
    task_group: 'engineering_data',
    task_status_key: 'ready',
    complete_condition: '补齐产品资料后提交。',
  }
  const renderSourceAction = () => { mounted += 1; return h('form', { 'data-full-editor': true }) }
  const props = { task, selectedAction: 'done', onBack: () => { back += 1 }, onViewReceipt: () => { receipts += 1 } }
  const render = (changes) => ui.render(h(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, h(Screen, { ...props, ...changes })))
  await render()
  assert.equal(mounted, 0)
  assert.equal(Boolean(ui.container.querySelector('form')), false)
  assert.match(ui.container.textContent, /电脑办理 · 手机可看资料/)
  assert.match(ui.container.querySelector('[data-testid="workflow-task-processing-section"]').textContent, /此任务需在电脑端编辑单据明细/u)
  assert.ok(ui.container.querySelector('main').textContent.includes(task.complete_condition))
  assert.equal(ui.container.querySelector('[data-step-key="process"]'), null)
  for (const task_status_key of ['done', 'rejected', 'withdrawn']) {
    await render({ task: { ...task, task_status_key }, canViewReceipt: true })
    assert.equal(ui.container.querySelector('[data-step-key="result"]'), null)
    assert.equal(ui.container.querySelector('[data-step-key="detail"]').getAttribute('aria-selected'), 'true')
    await ui.act(() => [...ui.container.querySelectorAll('button')].find((button) => button.textContent === '查看结果回执').click())
    assert.doesNotMatch(ui.container.textContent, /电脑办理 · 手机可看资料/)
    assert.equal(ui.container.textContent.includes(task.complete_condition), false)
  }
  assert.equal(back, 0)
  assert.equal(receipts, 3)
  assert.equal(mounted, 0)
  await render({ task: { ...task, required_capability_key: PermissionCode.ENGINEERING_MATERIAL_BOSS_APPROVE }, renderSourceAction })
  assert.equal(mounted, 1, '同一工程来源的审批仍保留手机办理')
  await render({ task: { task_group: 'handoff_purchase_arrival', discovery: { stage_key: 'purchasing' } }, renderSourceAction })
  assert.equal(mounted, 2, '采购来源的仓库点数仍保留手机办理')
})

test('手机复杂编制保留共享来源表单的只读资料和结果入口', async (t) => {
  const ui = await createReactTestHarness(t)
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const request = JSON.parse(options.body)
    assert.ok(['list_attachments', 'list_task_events'].includes(request.method))
    const data = request.method === 'list_attachments' ? { attachments: [] } : { items: [], truncated: false }
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { code: 0, data } }), { headers: { 'Content-Type': 'application/json' } })
  })
  const { default: Screen } = await import('./MobileTaskActionScreen.jsx')
  const task = {
    id: 1,
    version: 1,
    task_name: '准备产品资料',
    task_group: 'engineering_data',
    task_status_key: 'ready',
    complete_condition: '补齐产品资料后提交。',
  }
  await ui.render(h(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, h(Screen, {
    task,
    selectedAction: 'done',
    canManageAttachments: true,
    detailProps: {
      sourcePreview: h('section', { 'aria-label': '工程资料' }, '订单产品与 BOM 明细'),
      businessResult: { message: '本次资料已保存', recordNo: 'BM-001' },
    },
    renderSourceAction: () => assert.fail('手机查看电脑任务不能调用编辑器'),
  })))
  assert.match(ui.container.querySelector('[aria-label="工程资料"]').textContent, /订单产品与 BOM 明细/u)
  assert.ok(ui.container.querySelector('main').textContent.includes(task.complete_condition))
  assert.equal(Boolean(ui.container.querySelector('form, input, textarea, select')), false)
  assert.equal(ui.container.querySelector('.mobile-task-action-footer'), null)
  const processing = ui.container.querySelector('[data-testid="workflow-task-processing-section"]')
  assert.equal(ui.container.querySelector('[aria-label="业务资料"] .workflow-task-section-heading .workflow-task-section-summary__status').textContent, '电脑办理 · 手机可看资料')
  assert.ok(processing.querySelector('[data-testid="workflow-task-action-receipt"]'))
  assert.equal(Boolean(ui.container.querySelector('.workflow-task-info-card__attachments [data-testid="mobile-task-attachment-action"] .anticon svg')), true)
  assert.doesNotMatch(ui.container.textContent, /电脑编制/u)
  assert.equal(ui.container.querySelector('[data-step-key="result"]'), null)
  assert.equal(ui.container.querySelector('[data-step-key="process"]'), null)
  assert.match(ui.container.querySelector('[data-testid="workflow-task-action-receipt"]').textContent, /BM-001/u)
})
