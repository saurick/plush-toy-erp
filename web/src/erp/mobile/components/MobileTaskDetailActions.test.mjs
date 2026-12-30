import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement } from 'react'
import {
  registerJSXTestLoader,
  installTestDOM,
} from '../../../../scripts/test/reactRuntime.mjs'

test('mobile task keeps source context as text and offers only authorized task actions', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [
    { createRoot },
    { default: Detail },
    { MemoryRouter, Routes, Route, Outlet, useLocation },
    { JsonRpc },
  ] = await Promise.all([
    import('react-dom/client'),
    import('./MobileTaskDetailScreen.jsx'),
    import('react-router-dom'),
    import('../../../common/utils/jsonRpc.js'),
  ])
  const calls = []
  const copied = []
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value) => copied.push(value) } })
  const original = JsonRpc.prototype.call
  JsonRpc.prototype.call = async function call(method) {
    calls.push(method)
    if (method === 'get_finance_payment') {
      return { data: { payment: { id: 3, payment_no: 'SIM-PAYMENT-3', status: 'POSTED' } } }
    }
    if (method === 'list_task_events') {
      return { data: { items: [], truncated: false } }
    }
    if (method === 'list_attachments') return { data: { attachments: [] } }
    if (method === 'get_task_process_context') {
      return {
        data: {
          process_context: {
            source: { type: 'finance_payment', id: 3, no: 'SIM-PAYMENT-3' },
            process_instance: {
              id: 10,
              process_key: 'finance_payment_approval',
              process_version: 'v1',
              status: 'active',
              started_at: 1_800_000_000,
            },
            nodes: [],
            current_nodes: [],
            completed_nodes: [],
            current_responsibilities: [],
            approval_form: null,
          },
        },
      }
    }
    throw new Error(`Unexpected RPC: ${method}`)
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
  const task = {
    id: 7,
    version: 1,
    task_name: '收付款审批',
    task_status_key: 'ready',
    source_type: 'finance_payment',
    source_id: 3,
    source_no: 'SIM-PAYMENT-3',
    process_instance_id: 10,
    owner_role_key: 'boss',
    required_capability_key: 'finance.payment.approve',
  }
  const sourceAccess = { applicable: true, resolved: true, allowed: true }
  const actions = []
  let props = {
    selectedTask: task,
    selectedSeverity: { badgeClass: '' },
    savedEvidenceRefs: [],
    actionAccess: { sourceAccess },
    selectedCanOperate: true,
    sourceReadable: true,
    selectedCanUrge: false,
    actionContent: createElement('textarea', { 'aria-label': '处理意见' }),
    actionFooter: createElement('button', { onClick: () => actions.push('submit') }, '确认提交'),
    sourcePreview: createElement('p', null, '当前单据资料 CNY'),
  }
  function Frame() {
    const location = useLocation()
    return createElement(
      'div',
      null,
      createElement(
        'output',
        { 'data-location': true },
        `${location.pathname}${location.search}`
      ),
      createElement(Outlet, {
        context: { adminProfile: { id: 12, menus: ['/erp/finance/payments'] } },
      })
    )
  }
  const render = async (patch = {}) => {
    props = { ...props, ...patch }
    await act(async () =>
      root.render(
        createElement(
          MemoryRouter,
          {
            initialEntries: ['/m/boss/tasks'],
            future: { v7_startTransition: true, v7_relativeSplatPath: true },
          },
          createElement(
            Routes,
            null,
            createElement(
              Route,
              { element: createElement(Frame) },
              createElement(Route, {
                path: '*',
                element: createElement(Detail, props),
              })
            )
          )
        )
      )
    )
  }
  const buttons = () => [
    ...container.querySelectorAll('[data-testid="workflow-task-processing-section"] button'),
  ]
  const button = (label) =>
    buttons().find((node) => node.textContent.trim() === label)

  for (const [owner, capability] of [
    ['boss', 'finance.payment.approve'],
    ['finance', 'workflow.task.complete'],
  ]) {
    await render({
      selectedTask: {
        ...task,
        owner_role_key: owner,
        required_capability_key: capability,
      },
    })
    assert.equal(button('进入单据办理'), undefined)
    assert.match(container.querySelector('.mobile-detail-source').textContent, /SIM-PAYMENT-3/u)
    assert.equal(container.querySelectorAll('.mobile-detail-source a, .mobile-detail-source .erp-task-source-link').length, 0, '即使有单据权限，手机来源仍不提供跳转')
    assert.equal(container.querySelectorAll('.mobile-detail-source button').length, 1)
    const beforeCopy = actions.length
    await act(async () => container.querySelector('.mobile-detail-source [aria-label="复制单据编号"]').click())
    assert.equal(copied.at(-1), 'SIM-PAYMENT-3')
    assert.equal(actions.length, beforeCopy, '复制编号不触发任务办理')
    assert.equal(container.querySelectorAll('.workflow-task-current__guidance').length, 0, '可办理时由任务信息和按钮表达操作，不重复通用说明')
    const opinion = container.querySelector('textarea[aria-label="处理意见"]')
    assert.ok(opinion.closest('[data-testid="workflow-task-processing-section"]'))
    assert.equal(container.querySelector('.mobile-role-action-bar, .mobile-task-action-footer'), null)
    const row = container.querySelector('.workflow-task-info-card__details .workflow-task-info-card__attachments')
    assert.equal(row.querySelector('dt').textContent, '任务附件')
    assert.equal(row.querySelector('dd > span').textContent, '无')
    assert.ok(row.querySelector('[data-testid="mobile-task-attachment-action"] .anticon svg'))
    assert.deepEqual([...container.querySelectorAll('.workflow-task-section-heading h3')].filter((node) => !node.closest('[hidden]')).map((node) => node.textContent), ['任务概况', '任务处理', '业务资料'])
    assert.equal(opinion.compareDocumentPosition(container.querySelector('[aria-label="业务资料"]')), window.Node.DOCUMENT_POSITION_FOLLOWING)
    assert.equal(container.querySelector('.workflow-task-progress'), null)
    assert.match(container.querySelector('[aria-label="业务资料"]').textContent, /当前单据资料 CNY/u)
    assert.deepEqual(buttons().map((node) => node.textContent.trim()), ['确认提交'])
    const before = actions.length
    await act(async () => button('确认提交').click())
    assert.equal(actions.length, before + 1)
    assert.equal(actions.at(-1), 'submit')
    assert.equal(
      container.querySelector('[data-location]').textContent,
      '/m/boss/tasks'
    )
  }

  await render({ selectedTask: { ...task, assignee_id: 9, discovery: { assignee_name: '林工' } } })
  assert.match(container.querySelector('.workflow-task-current').textContent, /林工/u)
  await render({ selectedTask: { ...task, id: 8, assignee_id: null } })
  assert.doesNotMatch(container.querySelector('.workflow-task-current').textContent, /林工/u, 'the current assignee is shown without carrying it to a new task')

  await render({
    selectedCanOperate: false,
    selectedCanUrge: true,
    actionContent: null,
    actionFooter: null,
    collaborationActions: [
      { key: 'urge', label: '催办任务', onClick: () => actions.push('urge') },
      { key: 'assign', label: '转交任务', onClick: () => actions.push('assign') },
    ],
  })
  assert.equal(container.querySelector('textarea'), null)
  assert.match(container.querySelector('[aria-label="业务资料"]').textContent, /只读资料.*当前单据资料 CNY/u)

  assert.equal(button('进入单据办理'), undefined)
  assert.equal(button('选择处理方式'), undefined)
  assert.ok(button('催办').querySelector('.anticon svg'))
  assert.ok(button('转交').querySelector('.anticon svg'))
  assert.equal(container.querySelectorAll('.workflow-task-current__guidance').length, 0, '催办按钮已表达可用动作，不重复普通操作说明')
  assert.deepEqual(
    buttons().map((node) => node.textContent.trim()),
    ['催办', '转交']
  )
  await act(async () => button('催办').click())
  assert.equal(actions.at(-1), 'urge')
  await render({ selectedCanOperate: false, selectedCanUrge: true, supervisedRisk: true })
  assert.match(container.querySelector('.workflow-task-current__guidance').textContent, /可以查看并发起催办/u)
  assert.equal(button('选择处理方式'), undefined)
  await render({ supervisedRisk: false })

  for (const access of [
    { sourceAccess },
    { loading: true },
    { failed: true },
  ]) {
    await render({ selectedCanUrge: false, collaborationActions: [], actionAccess: access })
    assert.equal(button('选择处理方式'), undefined)
    assert.equal(button('催办'), undefined)
    if (access.loading) {
      assert.match(container.textContent, /正在确认/u)
      assert.equal(container.querySelectorAll('.workflow-task-current__guidance').length, 0)
    }
    if (access.failed) assert.match(container.textContent, /暂时无法确认处理权限/u)
  }
  await render({
    actionAccess: { sourceAccess },
    selectedTask: { ...task, task_status_key: 'done' },
    processingComplete: true,
    sourceReadable: false,
  })
  assert.equal(buttons().length, 0)
  assert.ok(container.querySelector('.workflow-task-info-card__attachments [data-testid="mobile-task-attachment-action"]'))
  assert.ok(container.querySelector('[data-testid="workflow-task-processing-section"] [data-testid="workflow-task-action-receipt"]'))
  assert.equal(button('进入单据办理'), undefined)
  assert.equal(
    container.querySelector('[data-location]').textContent,
    '/m/boss/tasks'
  )
  assert.equal(calls.includes('get_tracking'), false)
  await act(async () => container.querySelector('[data-step-key="related"]').click())
  assert.equal(container.querySelector('.workflow-task-progress').closest('[hidden]'), null)
  await act(async () => container.querySelector('[data-step-key="history"]').click())
  assert.ok(container.querySelector('.workflow-task-progress').closest('[hidden]'))
  await act(async () => container.querySelector('[data-step-key="detail"]').click())
  assert.deepEqual([...new Set(calls)].sort(), [
    'get_task_process_context',
    'get_tracking',
    'list_attachments',
    'list_task_events',
  ])
  const beforeReadback = calls.length
  await render({ sourceReadable: true, processingComplete: false })
  await render({ selectedTask: { ...props.selectedTask } })
  assert.equal(calls.slice(beforeReadback).filter((method) => method === 'get_finance_payment').length, 1)
  const summary = '[aria-label="来源业务当前资料"]'
  assert.match(container.querySelector(summary).textContent, /SIM-PAYMENT-3/u)
  await render({ sourceReadable: false })
  assert.equal(container.querySelectorAll(summary).length, 0)
  assert.doesNotMatch(container.querySelector('[aria-label="业务资料"]').textContent, /当前单据资料 CNY/u)
  assert.equal(calls.includes('explain_action_access'), false)
  await render({ sourcePreview: null, selectedTask: { ...task, payload: { amount: '绝密金额' } } })
  const business = () => container.querySelector('[aria-label="业务资料"]')
  assert.match(business().textContent, /当前账号无权查看关联单据资料/u)
  assert.doesNotMatch(business().textContent, /绝密金额/u)
  await render({ selectedTask: { ...task, source_id: null, source_type: 'business_followup' } })
  assert.equal(business().lastElementChild.textContent, '无')
})
