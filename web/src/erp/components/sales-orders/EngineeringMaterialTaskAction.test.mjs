import { act, createElement, useState } from 'react'
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  registerJSXTestLoader,
  installTestDOM,
} from '../../../../scripts/test/reactRuntime.mjs'

const taskFor = (stage) => ({
  id: 7,
  version: 4,
  task_name: '工程用料办理',
  source_id: 3,
  source_type: 'engineering_material_request',
  task_status_key: 'ready',
  task_group:
    stage === 'revision'
      ? 'engineering_material_revision'
      : `engineering_material_${stage}_review`,
  task_code: `source-material-${stage}${stage === 'revision' ? '' : '-review'}-3`,
  owner_role_key: stage === 'revision' ? 'engineering' : stage,
  required_capability_key: `engineering.material.${stage === 'revision' ? 'submit' : `${stage}_approve`}`,
  payload: {
    sales_order_id: 8,
    engineering_material_request_id: 3,
    source_task_contract: 'workflow.source-task/v1',
    source_task_producer: 'engineering_material_request.approval',
    source_task_intent_hash: 'a'.repeat(64),
  },
})

async function setup(t, { stage = 'boss', mobile = false, materialChoice } = {}) {
  const dom = installTestDOM()
  window.HTMLElement.prototype.scrollIntoView = () => {}
  const { createRoot } = await import('react-dom/client')
  registerJSXTestLoader()
  const [
    { default: TaskAction },
    { default: Drawer },
    { default: SidePanelLayout },
    { default: ActionScreen },
    { default: SummaryEntry },
    { MemoryRouter },
    { JsonRpc },
  ] = await Promise.all([
    import('./EngineeringMaterialTaskAction.jsx'),
    import('../workflow/WorkflowTaskActionDrawer.jsx'),
    import('../../../common/components/layout/SidePanelLayout.jsx'),
    import('../../mobile/components/MobileTaskActionScreen.jsx'),
    import('./EngineeringMaterialTaskSummaryEntry.jsx'),
    import('react-router-dom'),
    import('../../../common/utils/jsonRpc.js'),
  ])
  const task = taskFor(stage)
  const profile = {
    id: 12,
    effective_session: {
      actions: [
        'sales_order.read',
        'engineering.material.read',
        'field.procurement_commercial.read',
        task.required_capability_key,
      ],
    },
  }
  profile.permissions = [...profile.effective_session.actions]
  const request = {
    id: 3,
    version: 2,
    sales_order_id: 8,
    source_order_version: 11,
    source_hash: 'b'.repeat(64),
    order_no: 'ORDER-8',
    order_status: 'active',
    status:
      stage === 'boss'
        ? 'SUBMITTED'
        : stage === 'finance'
          ? 'BOSS_APPROVED'
          : 'REJECTED',
    items: [
      {
        id: 21,
        material_id: 1,
        unit_id: 1,
        unit_name: 'Y',
        material_name: '测试布料',
        required_quantity: '3.125',
        parts: [],
      },
    ],
    sources: [],
    issues: [],
    purchase_orders: [],
  }
  const calls = []
  let nextMutation
  let mutationResult
  let nextRead
  let readFailure = false
  let receipt
  const original = JsonRpc.prototype.call
  JsonRpc.prototype.call = async function call(method, params, options) {
    calls.push({ method, params, options })
    if (method === 'explain_action_access') return { data: { source_access: { applicable: true, resolved: true, allowed: true }, actions: ['complete', 'reject', 'urge'].map((action_key) => ({ action_key, allowed: true, owner_role_matched: true })) } }
    if (method === 'list_attachments') return { data: { attachments: [] } }
    if (method === 'list_task_events') {
      return { data: { items: [], truncated: false } }
    }
    if (method === 'get_engineering_material_request') {
      if (readFailure) throw new Error('read failed')
      if (nextRead) {
        const pending = nextRead
        nextRead = null
        return { data: await pending }
      }
      return {
        data: {
          ...request,
          ...(params.preview ? { status: 'PREVIEW', id: 0 } : {}),
        },
      }
    }
    assert.match(
      method,
      /^(boss_review|finance_review|submit)_engineering_material_request$/
    )
    if (nextMutation) await nextMutation
    if (mutationResult) return { data: mutationResult }
    return {
      data: {
        ...request,
        version: 3,
        purchase_orders:
          stage === 'finance' && params.action !== 'REJECT'
            ? [{ id: 91, purchase_order_no: 'PO-TEST-91' }]
            : [],
        status:
          params.action === 'REJECT'
            ? 'REJECTED'
            : stage === 'boss'
              ? 'BOSS_APPROVED'
              : stage === 'finance'
                ? 'APPROVED'
                : 'SUBMITTED',
      },
    }
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const draftRef = { current: null }
  const leaveGuardRef = { current: null }
  function Harness() {
    const [busy, setBusy] = useState(false)
    const [result, setResult] = useState(null)
    const renderSourceAction = (render) =>
      createElement(TaskAction, {
        task,
        profile,
        mobile,
        render,
        draftRef,
        materialChoice,
        leaveGuardRef,
        onBusyChange: setBusy,
        onChanged: (value, details) => {
          receipt = { value, ...details }
          setResult({
            successMessage: details.successMessage,
            actionTitle: '审批通过',
            statusLabel: value.status,
          })
        },
      })
    return mobile
      ? createElement(ActionScreen, { task, renderSourceAction })
      : createElement(SidePanelLayout, null, createElement(Drawer, {
          task,
          profile: { id: profile.id },
          businessAccess: { source: 'backend', canHandle: true, sourceAccess: { allowed: true }, byAction: { complete: { actionMode: 'complete', allowed: true } } },
          sourceSummary: createElement(SummaryEntry, {
            task,
            profile,
            draftRef,
          }),
          actionSaving: busy,
          actionReceipt: result,
          renderSourceAction,
        }))
  }
  const render = async () =>
    act(async () =>
      root.render(
        createElement(
          MemoryRouter,
          {
            future: { v7_startTransition: true, v7_relativeSplatPath: true },
          },
          createElement(Harness)
        )
      )
    )
  const button = (label) =>
    [...document.querySelectorAll('button')].find(
      (node) =>
        node.textContent.replace(/\s/gu, '') === label.replace(/\s/gu, '')
    )
  const processingTab = () => document.getElementById('erp-task-action-step-context-tab')
  const click = async (node) => {
    assert.ok(node, 'expected control')
    await act(async () => node.click())
  }
  const fill = async (selector, value) => {
    const input = document.querySelector(selector)
    assert.ok(input, selector)
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        input.tagName === 'TEXTAREA'
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype,
        'value'
      ).set
      setter.call(input, value)
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
  }
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    JsonRpc.prototype.call = original
    dom.restore()
  })
  return {
    render,
    hide: async () => act(async () => root.render(null)),
    button,
    processingTab,
    click,
    fill,
    calls,
    request,
    task,
    profile,
    draftRef,
    leaveGuardRef,
    get receipt() {
      return receipt
    },
    set mutation(value) {
      nextMutation = value
    },
    set mutationResult(value) {
      mutationResult = value
    },
    set readFailure(value) {
      readFailure = value
    },
    set read(value) {
      nextRead = value
    },
  }
}

for (const mobile of [false, true]) {
  for (const stage of ['boss', 'finance', 'revision']) {
    test(mobile && stage === 'revision' ? 'mobile engineering revision displays its source read-only even with all material permissions' : `${mobile ? 'mobile' : 'desktop'} ${stage} processing includes the source basis without pricing or duplicate reading actions`, async (t) => {
      const ui = await setup(t, { stage, mobile })
      ui.profile.roles = [
        { role_key: 'boss' },
        { role_key: 'finance' },
        { role_key: 'engineering' },
      ]
      const actions = [
        ...ui.profile.effective_session.actions,
        'engineering.material.boss_approve',
        'engineering.material.finance_approve',
        'engineering.material.submit',
      ]
      ui.profile.effective_session.actions = actions
      ui.profile.permissions = [...actions]
      ui.request.review_note = '旧退回意见只在核对时查看'
      if (stage !== 'boss') {
        ui.request.boss_reviewed_at = '2026-09-14T02:00:00Z'
        ui.request.boss_review_note = '旧审核意见只在核对时查看'
      }
      await ui.render()
      if (mobile && stage === 'revision') {
        assert.match(document.body.textContent, /电脑办理 · 手机可看资料/u)
        assert.equal(ui.button('按当前资料重新整理'), undefined)
        assert.equal(ui.button('提交老板审核'), undefined)
        assert.ok(ui.calls.every(({ method }) => !/^(prepare|submit)_engineering_material_request$/.test(method)))
        return
      }
      if (!mobile) {
        assert.equal(Boolean(ui.button('查看材料汇总')), stage !== 'revision')
        await ui.click(ui.processingTab())
      }
      const assertProcessingOnly = () => {
        assert.ok(document.querySelector('.erp-engineering-material-review'))
        assert.equal(document.querySelectorAll('.erp-engineering-material-review .erp-material-sheet').length, 1)
        assert.equal(
          document.querySelectorAll(
            '.erp-material-summary-modal, .erp-business-details-modal .erp-material-sheet, [aria-label="采购核价录入"], [aria-label="采购金额合计"]'
          ).length,
          0
        )
        assert.equal(document.querySelectorAll('button[aria-label="查看材料汇总"]').length, !mobile && stage !== 'revision' ? 1 : 0)
        for (const label of ['查看待重提用料', '填写核价']) {
          assert.equal(ui.button(label), undefined)
        }
        assert.match(document.querySelector('.erp-material-sheet').textContent, /测试布料/u)
      }
      assertProcessingOnly()
      if (stage === 'revision') {
        assert.equal(ui.button('按当前资料重新整理'), undefined)
        assert.equal(ui.button('提交老板审核'), undefined)
      } else {
        assert.ok(document.querySelector('input[value="approve"]'))
        await ui.click(document.querySelector('input[value="reject"]'))
        assert.ok(ui.button('确认退回工程'))
      }
      assertProcessingOnly()
      assert.ok(
        ui.calls.every(
          ({ method }) =>
            !/^(boss_review|finance_review|submit)_engineering_material_request$/.test(
              method
            )
        )
      )
    })
  }
}

test('desktop material processing stays inside the task tab and confirms the versioned source action once', async (t) => {
  const ui = await setup(t)
  await ui.render()
  const reads = () => ui.calls.filter(({ method }) => method === 'get_engineering_material_request').length
  assert.deepEqual([...document.querySelectorAll('[aria-label="任务处理步骤"] [role="tab"]')].map((tab) => tab.textContent), ['任务详情', '同单关联', '处理记录'])
  assert.equal(ui.processingTab().getAttribute('aria-selected'), 'true')
  assert.equal(document.querySelector('.workflow-task-progress'), null)
  assert.equal(reads(), 1)
  await ui.click(ui.processingTab())
  assert.equal(reads(), 1)
  assert.equal(document.querySelectorAll('[role="dialog"]').length, 1)
  assert.ok(document.querySelector('.app-side-target [role="dialog"][aria-modal="false"]'))
  assert.equal(document.querySelector('.ant-modal-mask, .app-side-source[inert]'), null)
  assert.equal(document.querySelector('.erp-material-summary-modal, .erp-business-details-modal .erp-material-sheet'), null)
  assert.match(
    document.querySelector('[role="tab"][aria-selected="true"]').textContent,
    /任务详情/
  )
  assert.ok(document.querySelector('#erp-task-action-step-context .erp-material-sheet'))
  assert.equal(document.querySelector('[aria-label="采购金额合计"]'), null)
  assert.ok(
    document.querySelector(
      '[data-testid="workflow-task-processing-section"] .erp-material-task-action__footer-host .erp-material-task-action__footer button .anticon svg'
    )
  )
  assert.equal(document.querySelector('.app-panel-footer, .erp-task-action-drawer__footer'), null)
  assert.equal(document.querySelector('[aria-label="业务资料"] h3').textContent, '业务资料')
  let resolveMutation
  ui.mutation = new Promise((resolve) => {
    resolveMutation = resolve
  })
  await ui.click(ui.button('确认通过，交财务'))
  await ui.click(ui.button('确认通过，交财务'))
  const writes = ui.calls.filter(
    ({ method }) => method === 'boss_review_engineering_material_request'
  )
  assert.equal(writes.length, 1)
  assert.deepEqual(writes[0].params, {
    id: 3,
    expected_version: 2,
    action: 'BOSS_APPROVE',
    task_id: 7,
    expected_task_version: 4,
    note: null,
  })
  assert.equal(
    document.querySelector('[role="tab"][aria-selected="true"]').disabled,
    true
  )
  await act(async () => resolveMutation())
  assert.ok(
    document.querySelector('[data-testid="workflow-task-action-receipt"]')
  )
  assert.equal(ui.receipt.value.status, 'BOSS_APPROVED')
  assert.equal(ui.button('确认通过，交财务'), undefined)
})

for (const mobile of [false, true]) {
  test(`${mobile ? 'mobile' : 'desktop'} review notes do not block leaving or reloading the task`, async (t) => {
    const ui = await setup(t, { mobile })
    await ui.render()
    if (!mobile) await ui.click(ui.processingTab())
    await ui.fill('textarea', '材料已核对')

    const beforeUnload = new window.Event('beforeunload', { cancelable: true })
    window.dispatchEvent(beforeUnload)
    assert.equal(beforeUnload.defaultPrevented, false)

    let left = false
    await act(async () => {
      ui.leaveGuardRef.current(() => {
        left = true
      })
    })
    assert.equal(left, true)
    assert.equal(ui.draftRef.current.values.note, '材料已核对')
    assert.equal(
      ui.calls.some(({ method }) =>
        method.endsWith('review_engineering_material_request')
      ),
      false
    )
  })
}

test('mobile processing uses the single detail view, requires a rejection reason, and preserves a failed submission draft', async (t) => {
  const ui = await setup(t, { mobile: true })
  await ui.render()
  assert.equal(document.querySelector('[role="dialog"]'), null)
  assert.match(
    document.querySelector('[role="tab"][aria-selected="true"]').textContent,
    /任务详情/
  )
  assert.ok(document.querySelector('.erp-material-sheet'))
  assert.equal(document.querySelector('[aria-label="采购金额合计"]'), null)
  await ui.click(document.querySelector('input[value="reject"]'))
  await ui.click(ui.button('确认退回工程'))
  assert.equal(
    ui.calls.some(
      ({ method }) => method === 'boss_review_engineering_material_request'
    ),
    false
  )
  await ui.fill('textarea', '用量需要复核')
  assert.equal(ui.draftRef.current.values.note, '用量需要复核')
  let rejectMutation
  ui.mutation = new Promise((_, reject) => {
    rejectMutation = reject
  })
  await ui.click(ui.button('确认退回工程'))
  await act(async () => rejectMutation(new Error('conflict')))
  assert.equal(ui.receipt, undefined)
  assert.equal(document.querySelector('textarea').value, '用量需要复核')
  ui.mutation = null
  await ui.click(ui.button('确认退回工程'))
  assert.equal(ui.receipt.value.status, 'REJECTED')
  assert.equal(ui.receipt.reason, '用量需要复核')
  assert.equal(ui.draftRef.current, null)
})

for (const mobile of [false, true]) {
  test(`${mobile ? 'mobile' : 'desktop'} finance approves without pricing inputs or commercial read permission`, async (t) => {
    const ui = await setup(t, { stage: 'finance', mobile })
    ui.profile.permissions = ui.profile.permissions.filter(
      (value) => value !== 'field.procurement_commercial.read'
    )
    ui.profile.effective_session.actions = [...ui.profile.permissions]
    await ui.render()
    assert.equal(ui.button('填写核价'), undefined)
    if (!mobile) await ui.click(ui.processingTab())
    assert.equal(document.querySelector('[aria-label="采购核价录入"]'), null)
    assert.equal(document.querySelector('[aria-label="采购金额合计"]'), null)
    assert.ok(document.querySelector('.erp-material-sheet'))
    await ui.click(ui.button('批准并生成采购订单'))
    const writes = ui.calls.filter(
      ({ method }) => method === 'finance_review_engineering_material_request'
    )
    assert.equal(writes.length, 1)
    assert.deepEqual(writes[0].params, {
      id: 3,
      expected_version: 2,
      action: 'FINANCE_APPROVE',
      task_id: 7,
      expected_task_version: 4,
      note: null,
    })
    assert.equal(ui.receipt.value.status, 'APPROVED')
    assert.equal(ui.receipt.successMessage, '已批准，已生成 1 张采购订单')
    assert.equal(ui.draftRef.current, null)
  })
}

test('finance does not confirm completion without generated purchase orders', async (t) => {
  const ui = await setup(t, { stage: 'finance', mobile: true })
  ui.mutationResult = {
    ...ui.request,
    status: 'APPROVED',
    version: 3,
    purchase_orders: [],
  }
  await ui.render()
  await ui.click(ui.button('批准并生成采购订单'))
  assert.equal(ui.receipt, undefined)
  assert.ok(ui.button('批准并生成采购订单'))
})

for (const purchaseRead of [false, true]) {
  test(`approved material summary remains readable with purchase access ${purchaseRead}`, async (t) => {
    const ui = await setup(t, { stage: 'finance' })
    ui.request.status = 'APPROVED'
    ui.request.purchase_orders = [{ id: 91, purchase_order_no: 'PO-TEST-91' }]
    if (purchaseRead) {
      ui.profile.permissions.push('purchase.order.read')
      ui.profile.effective_session.actions.push('purchase.order.read')
    }
    await ui.render()
    await ui.click(ui.button('查看材料汇总'))
    const dialog = document.querySelector('.erp-business-details-modal')
    const sheet = dialog.querySelector('.erp-material-sheet')
    assert.ok(sheet)
    assert.match(
      sheet.querySelector('.erp-material-sheet__purchase-basis').textContent,
      /采购订单按本表总用数量生成.*当前库存仅供参考.*未自动抵扣/u
    )
    assert.match(dialog.querySelector('[data-form-section="关联采购订单"]').textContent, /PO-TEST-91/u)
    const calculationBasis = dialog.querySelector('[data-form-section="用料计算与采购生成依据"]')
    assert.match(
      calculationBasis.querySelector('[role="heading"]').textContent,
      /用料计算与采购生成依据/u
    )
    assert.match(
      calculationBasis.textContent,
      /生产数量：.*订单数量加船头样数量/u
    )
    assert.match(
      calculationBasis.textContent,
      /自动送审时会冻结本次订单、BOM.*后续资料变更不会自动改写/u
    )
    assert.equal(document.querySelector('a[href*="purchase_order_id="]'), null)
    assert.equal(Boolean(ui.button('打印本次采购合同')), purchaseRead)
    assert.equal(ui.button('填写核价'), undefined)
  })
}

test('material review form does not expose manual engineering aggregation or submission', async (t) => {
  const ui = await setup(t, { stage: 'revision', mobile: false })
  await ui.render()
  await ui.click(ui.processingTab())
  assert.equal(ui.button('提交老板审核'), undefined)
  assert.equal(ui.button('按当前资料重新整理'), undefined)
  assert.ok(document.querySelector('.erp-material-sheet'))
  assert.equal(ui.calls.some(({ method }) => method === 'submit_engineering_material_request'), false)
})

for (const mobile of [false, true]) {
  test(`${mobile ? 'mobile' : 'desktop'} finance rejection requires a reason and never sends material values`, async (t) => {
    const ui = await setup(t, { stage: 'finance', mobile })
    await ui.render()
    if (!mobile) await ui.click(ui.processingTab())
    await ui.click(document.querySelector('input[value="reject"]'))
    await ui.click(ui.button('确认退回工程'))
    assert.equal(ui.receipt, undefined)
    assert.ok(
      ui.calls.every(
        ({ method }) => method !== 'finance_review_engineering_material_request'
      )
    )
    await ui.fill('textarea', '请工程重新核对用量')
    await ui.click(document.querySelector('input[value="approve"]'))
    await ui.click(document.querySelector('input[value="reject"]'))
    assert.equal(document.querySelector('textarea').value, '请工程重新核对用量')
    await ui.click(ui.button('确认退回工程'))
    const write = ui.calls.find(
      ({ method }) => method === 'finance_review_engineering_material_request'
    )
    assert.equal(write.params.action, 'REJECT')
    assert.equal(write.params.items, undefined)
    assert.equal(write.params.note, '请工程重新核对用量')
  })
}

test('desktop finance preserves its review note when returning to the source summary', async (t) => {
  const ui = await setup(t, { stage: 'finance' })
  await ui.render()
  await ui.click(ui.processingTab())
  await ui.fill('textarea', '用料已核对')
  await ui.click(document.querySelector('#erp-task-action-step-history-tab'))
  assert.ok(ui.button('查看材料汇总'))
  assert.equal(ui.button('填写核价'), undefined)
  await ui.click(document.querySelector('#erp-task-action-step-context-tab'))
  assert.equal(document.querySelector('textarea').value, '用料已核对')
  assert.equal(ui.receipt, undefined)
})

test('finance discards the review draft when its source version changes', async (t) => {
  const ui = await setup(t, { stage: 'finance', mobile: true })
  await ui.render()
  await ui.fill('textarea', '旧版本的审核意见')
  await ui.hide()
  ui.request.version += 1
  await ui.render()
  assert.equal(document.querySelector('textarea').value, '')
})

test('finance loses its approval control when action permission is withdrawn', async (t) => {
  const ui = await setup(t, { stage: 'finance', mobile: true })
  await ui.render()
  assert.ok(ui.button('批准并生成采购订单'))
  ui.profile.effective_session.actions = [
    'engineering.material.read',
    'sales_order.read',
  ]
  await ui.render()
  assert.equal(ui.button('批准并生成采购订单'), undefined)
})

test('source reads recover without exposing submit controls before the source is available', async (t) => {
  const ui = await setup(t, { mobile: true })
  ui.readFailure = true
  await ui.render()
  assert.equal(ui.button('确认通过，交财务'), undefined)
  assert.equal(ui.receipt, undefined)
  ui.readFailure = false
  await ui.click(ui.button('重试'))
  assert.ok(ui.button('确认通过，交财务'))
})

test('an incomplete or mismatched source response never becomes a confirmed task receipt', async (t) => {
  const ui = await setup(t, { mobile: true })
  ui.mutationResult = {
    ...ui.request,
    status: 'BOSS_APPROVED',
    version: 3,
    sales_order_id: 99,
  }
  await ui.render()
  await ui.click(ui.button('确认通过，交财务'))
  assert.equal(ui.receipt, undefined)
  assert.ok(ui.button('确认通过，交财务'))
})

test('an updated request cannot turn an inline rejection choice into approval', async (t) => {
  const ui = await setup(t, {
    mobile: true,
    materialChoice: { taskID: 7, taskVersion: 4, version: 1, decision: 'reject' },
  })
  await ui.render()
  assert.equal(ui.button('请选择处理方式').disabled, true)
  assert.equal(document.querySelector('input[value="approve"]').checked, false)
  assert.equal(document.querySelector('input[value="reject"]').checked, false)
  assert.match(document.body.textContent, /用料已更新/u)
  await ui.click(document.querySelector('input[value="reject"]'))
  assert.equal(ui.button('确认退回工程').disabled, false)
  assert.equal(ui.receipt, undefined)
})

test('a restored material draft belongs to the exact task and source version', async (t) => {
  const ui = await setup(t, { mobile: true })
  ui.draftRef.current = {
    key: '7:4:8:3',
    requestVersion: 2,
    decision: 'reject',
    values: { note: '请补齐用量说明' },
  }
  await ui.render()
  assert.equal(document.querySelector('textarea').value, '请补齐用量说明')
  assert.equal(document.querySelector('input[value="reject"]').checked, true)
  await ui.hide()
  ui.request.version = 3
  await ui.render()
  assert.equal(document.querySelector('textarea').value, '')
  assert.equal(document.querySelector('input[value="approve"]').checked, true)
  await ui.hide()
  ui.request.version = 2
  ui.task.version = 5
  await ui.render()
  assert.equal(document.querySelector('textarea').value, '')
})

for (const outcome of ['success', 'failure']) {
  test(`switching material tasks ignores a late ${outcome} from the previous source`, async (t) => {
    const ui = await setup(t, { mobile: true })
    const previous = { ...ui.request }
    let finishRead
    let failRead
    ui.read = new Promise((resolve, reject) => {
      finishRead = resolve
      failRead = reject
    })
    await ui.render()
    const previousCall = ui.calls.find(
      ({ method }) => method === 'get_engineering_material_request'
    )
    assert.equal(ui.button('确认通过，交财务'), undefined)

    Object.assign(ui.task, {
      id: 9,
      version: 1,
      source_id: 4,
      task_code: 'source-material-boss-review-4',
      payload: {
        ...ui.task.payload,
        sales_order_id: 88,
        engineering_material_request_id: 4,
      },
    })
    Object.assign(ui.request, { id: 4, sales_order_id: 88, version: 1 })
    await ui.render()
    assert.equal(previousCall.options.signal.aborted, true)
    await ui.fill('textarea', '当前订单的审核意见')
    await act(async () => {
      if (outcome === 'success') finishRead(previous)
      else failRead(new Error('previous source unavailable'))
    })
    assert.equal(document.querySelector('textarea').value, '当前订单的审核意见')
    assert.equal(ui.button('重试'), undefined)
    await ui.click(ui.button('确认通过，交财务'))
    const write = ui.calls.find(
      ({ method }) => method === 'boss_review_engineering_material_request'
    )
    assert.deepEqual(write.params, {
      id: 4,
      expected_version: 1,
      action: 'BOSS_APPROVE',
      task_id: 9,
      expected_task_version: 1,
      note: '当前订单的审核意见',
    })
    assert.equal(ui.receipt.value.sales_order_id, 88)
  })
}

test('finance keeps the draft when an approval request fails and retries the same frozen version', async (t) => {
  const ui = await setup(t, { stage: 'finance', mobile: true })
  await ui.render()
  await ui.fill('textarea', '已核对两家厂商的用量')
  let failMutation
  ui.mutation = new Promise((_, reject) => {
    failMutation = reject
  })
  await ui.click(ui.button('批准并生成采购订单'))
  await act(async () => failMutation(new Error('finance persistence failed')))
  assert.equal(ui.receipt, undefined)
  assert.equal(document.querySelector('textarea').value, '已核对两家厂商的用量')
  ui.mutation = null
  await ui.click(ui.button('批准并生成采购订单'))
  const writes = ui.calls.filter(
    ({ method }) => method === 'finance_review_engineering_material_request'
  )
  assert.equal(writes.length, 2)
  assert.deepEqual(writes[1].params, writes[0].params)
  assert.equal(ui.receipt.value.status, 'APPROVED')
  assert.equal(ui.draftRef.current, null)
})
