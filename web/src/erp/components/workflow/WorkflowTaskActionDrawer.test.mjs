import { act, createElement, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { getWorkflowTaskActionMeta } from '../../utils/workflowTaskActionPresentation.mjs'
import {
  registerJSXTestLoader,
  installTestDOM,
} from '../../../../scripts/test/reactRuntime.mjs'

const source = readFileSync(
  fileURLToPath(new URL('./WorkflowTaskActionDrawer.jsx', import.meta.url)),
  'utf8'
)
const handlingChainSource = readFileSync(new URL('./WorkflowTaskHandlingChain.jsx', import.meta.url), 'utf8')
const processReadSource = readFileSync(
  fileURLToPath(new URL('../../hooks/useWorkflowTaskProcessContext.js', import.meta.url)),
  'utf8'
)
const taskEventTrailSource = readFileSync(
  fileURLToPath(new URL('./WorkflowTaskEventTrail.jsx', import.meta.url)),
  'utf8'
)
const processingHintSource = readFileSync(
  fileURLToPath(
    new URL('../../utils/workflowTaskProcessingHint.mjs', import.meta.url)
  ),
  'utf8'
)

test('task action drawer exposes the shared task attachment action with task resources', () => {
  assert.doesNotMatch(source, /standalone=|100vw|lockSource=|erp-task-action-drawer__summary/u)
  assert.match(source, /sidePanel=\{taskInfoPanel\}/u)
  assert.doesNotMatch(source, /wideEditor|hasDedicatedWorkspaceEditor|taskActionPanel/u)
  assert.match(source, /BusinessAttachmentModalButton/u)
  assert.match(source, /canViewAttachments = false/u)
  assert.match(source, /canManageAttachments = false/u)
  assert.match(source, /ownerType="workflow_task"/u)
  assert.match(source, /ownerId=\{task\.id\}/u)
  assert.match(source, /ownerVersion=\{task\.version\}/u)
  assert.match(source, /showAttachmentCount/u)
  assert.match(source, /canUpload=\{canManageAttachments\}/u)
  assert.match(source, /workflow-task-attachment-action/u)
  assert.match(source, /panelTitle="任务附件"/u)
  assert.match(source, /上传照片、异常截图或处理凭证/u)
  assert.match(source, /查看照片、异常截图或处理凭证/u)
  assert.doesNotMatch(source, /不会改变库存/u)
})

test('task action drawer separates business trajectory from permission-scoped processing records', () => {
  assert.match(source, /useWorkflowTaskEventRecords\(\{ task, profile \}\)/u)
  assert.match(source, /WorkflowTaskEventTrail/u)
  assert.match(taskEventTrailSource, /处理记录/u)
  assert.doesNotMatch(taskEventTrailSource, /完整审批链/u)
  assert.doesNotMatch(source, /!task\?\.id \|\| !approvalTask/u)
  assert.match(source, /records=\{taskEventRecords\}/u)
  assert.match(source, /taskEventsTruncated/u)
  assert.match(source, /truncated=\{taskEventsTruncated\}/u)
  assert.match(taskEventTrailSource, /仅显示最近/u)
  assert.match(taskEventTrailSource, /更早记录未加载/u)
  assert.match(source, /本任务处理记录加载失败/u)
  assert.match(source, /approvalTask=\{approvalTask\}/u)
  assert.match(source, /activeStepKey === 'context'/u)
  assert.match(source, /getWorkflowTaskActionMeta\(task, actionMode\)/u)
  assert.match(source, /hasActionReceipt/u)
  assert.match(source, /showResponsibility=\{false\}/u)
})

test('task action drawer shows task-scoped process position without exposing QA-only copy', () => {
  assert.match(source, /useWorkflowTaskProcessContext\(task, profile\)/u)
  assert.match(processReadSource, /getWorkflowTaskProcessContext\(taskID/u)
  assert.match(handlingChainSource, /aria-label="本次流程"/u)
  assert.match(handlingChainSource, /任务处理链/u)
  assert.match(source, /WorkflowTaskSource/u)
  assert.doesNotMatch(handlingChainSource, /aria-expanded|收起流程详情/u)
  assert.match(handlingChainSource, /canTrack && \(\s*<WorkflowTrackingDetailPane/u)
  assert.doesNotMatch(handlingChainSource, /createPortal|trackingHost/u)
  assert.match(handlingChainSource, /暂时无法读取任务处理链/u)
  assert.match(source, /onRetryProcess/u)
  assert.match(handlingChainSource, /state === 'error' && retry \? '重新读取'/u)
  assert.match(handlingChainSource, /workflow-task-steps/u)
  assert.match(handlingChainSource, /aria-current=\{item\.current \? 'step'/u)
  assert.match(handlingChainSource, /data-linked-task=/u)
  assert.match(handlingChainSource, /item\.attemptLabel/u)
  assert.match(processReadSource, /task\?\.process_node_instance_id/u)
  assert.match(source, /task\.version/u)
  assert.doesNotMatch(source, /模拟展示数据|不计入流程闭环证据/u)
})

test('an unopened task drawer does not read resources or render task details', async (t) => {
  const ui = await mountDrawer(t, { task: null })
  assert.equal(document.querySelector('.workflow-task-current'), null)
  assert.equal(document.querySelector('[aria-label="复制选项"]'), null)
  assert.deepEqual(ui.calls, [])
})

test('task detail keeps current responsibility ahead of history and groups copy actions', async (t) => {
  const ui = await mountDrawer(t, { assignmentAccess: { current_assignee: { id: 9, username: 'lin', display_name: '林工' } }, task: { id: 42, version: 1, task_name: '核对材料 PO-42', task_status_key: 'ready', owner_role_key: 'purchase', assignee_id: 9, source_type: 'purchase_order', source_no: 'PO-42' } })
  await ui.click(ui.button('处理记录'))
  const summary = document.querySelector('.workflow-task-info-card[aria-label="任务信息"]')
  const current = summary.querySelector('.workflow-task-current')
  assert.match(current.textContent, /采购.*林工/u)
  assert.equal(summary.querySelector('h2').textContent, '核对材料')
  assert.equal(summary.textContent.match(/PO-42/gu)?.length, 1)
  assert.ok(document.querySelector('.workflow-task-info-card__heading button[aria-label="复制选项"]'))
  assert.equal(document.querySelector('.app-panel-header button[aria-label="复制选项"]'), null)
  assert.equal(summary.querySelector('button[aria-label="复制任务链接"]'), null)
  assert.equal(current.querySelectorAll('.workflow-task-info-facts > div').length, 2)
  const tabs = ui.tabs()
  assert.deepEqual(tabs.map((tab) => tab.textContent), ['任务详情', '同单关联', '处理记录'])
  const dataButton = tabs[0]
  const reading = ui.activeStepPanel()
  assert.equal(reading.getAttribute('aria-labelledby'), tabs[2].id)
  assert.equal(dataButton.textContent, '任务详情')
  assert.ok(summary.querySelector('.workflow-task-info-card__details'))
  assert.equal(document.querySelector('[aria-label="业务资料"]').hidden, true)
  assert.equal(document.querySelector('[aria-label="本次流程"]'), null)
  const stepTabs = document.querySelector('[aria-label="任务处理步骤"]')
  assert.ok(stepTabs)
  const menu = document.querySelector('.workflow-task-info-card__heading button[aria-label="复制选项"]')
  const panel = document.querySelector('.app-panel-body')
  panel.scrollTop = 72
  dataButton.focus()
  await act(async () => dataButton.click())
  assert.equal(panel.scrollTop, 0)
  assert.equal(reading.getAttribute('aria-labelledby'), dataButton.id)
  assert.equal(document.activeElement === dataButton, true)
  assert.equal(document.querySelector('[aria-label="任务处理步骤"]') === stepTabs, true)
  assert.equal(document.querySelector('.workflow-task-info-card__heading button[aria-label="复制选项"]') === menu, true)
  assert.ok(summary.querySelector('.workflow-task-info-card__details'))
  assert.equal(document.querySelector('[aria-label="业务资料"]').hidden, false)
  assert.equal(document.querySelectorAll('.workflow-task-info-card__details').length, 1)
  const taskInformation = document.querySelector('.workflow-task-information .workflow-task-info-card__details')
  assert.equal(dataButton.compareDocumentPosition(taskInformation), window.Node.DOCUMENT_POSITION_FOLLOWING)
  assert.equal(taskInformation.tagName, 'SECTION')
  assert.ok(taskInformation.querySelector('[data-task-time="arrived"]'))
  assert.equal(document.querySelector('[aria-label="业务资料"] [data-task-time="arrived"]'), null)
  const information = document.querySelector('.workflow-task-information')
  assert.equal(information.querySelectorAll('nav[aria-label="任务信息目录"]').length, 0)
  const back = document.querySelector('.app-panel-header .app-panel-close')
  assert.equal(back.getAttribute('aria-label'), '返回列表')
  assert.equal(document.querySelector('button[aria-label="返回任务信息"]'), null)
  panel.scrollTop = 150
  tabs[2].focus()
  await act(async () => tabs[2].click())
  assert.equal(panel.scrollTop, 72)
  assert.equal(document.activeElement === tabs[2], true)
  assert.equal(information.querySelector('[aria-label="业务资料"]').hidden, true)
  const headings = [...information.querySelectorAll('.workflow-task-section-heading h3')].filter((el) => !el.closest('[hidden]'))
  assert.deepEqual(headings.map((heading) => heading.textContent.trim()), ['本任务处理记录'])
  await act(async () => tabs[1].click())
  assert.equal(information.querySelector('[aria-label="本次流程"]').closest('[hidden]'), null)
  assert.match(information.querySelector('section[aria-label="相关工作"]').textContent, /当前账号无权查看相关工作/u)
  assert.equal(information.querySelectorAll('section[aria-label="相关工作"]').length, 1)
  const related = information.querySelector('[aria-label="相关工作"]')
  await act(async () => dataButton.click())
  assert.equal(back.getAttribute('aria-label'), '返回列表')
  await act(async () => tabs[1].click())
  assert.equal(tabs[1].getAttribute('aria-selected'), 'true')
  assert.equal(information.querySelector('[aria-label="相关工作"]') === related, true)
  await act(async () => dataButton.click())
  tabs[2].focus()
  await act(async () => tabs[2].click())
  assert.equal(document.activeElement === tabs[2], true)
  assert.ok(related.closest('[hidden]'))
  assert.equal(summary.querySelectorAll('button[aria-label="复制任务信息"]').length, 0)
  assert.equal(document.querySelector('.workflow-task-event-trail__body').tagName, 'DIV')
  assert.equal(document.querySelectorAll('.workflow-task-event-trail details, .workflow-task-event-trail summary').length, 0)
  await ui.update({ task: { ...ui.task, version: 2, task_status_key: 'done', assignee_id: null } })
  assert.equal(related.isConnected, false)
  assert.equal(document.querySelector('.workflow-task-current').getAttribute('aria-label'), '本任务处理结果')
  assert.doesNotMatch(document.querySelector('.workflow-task-current').textContent, /由岗位人员处理/u)
})

test('switching tasks or sources closes linked-content details and clears stale products', async (t) => {
  const task = { id: 42, version: 1, task_name: '核对材料', task_status_key: 'ready', owner_role_key: 'purchase', display_context: { available: true, items: [{ kind: 'product', name: '海盐企鹅', code: '27007#' }, { kind: 'product', name: '挂件', code: '27007-GJ' }] } }
  const ui = await mountDrawer(t, { task })
  await ui.click(ui.button('共 2 款产品'))
  assert.ok(document.querySelector('.erp-task-linked-items'))
  const trigger = document.querySelector('button[aria-label="复制选项"]')
  await ui.update({ task: { ...task, id: 43, task_name: '核对规格' } })
  const nextTrigger = document.querySelector('button[aria-label="复制选项"]')
  assert.notEqual(nextTrigger, trigger)
  assert.equal(trigger.isConnected, false)
  assert.equal(nextTrigger.classList.contains('ant-dropdown-open'), false)
  assert.equal(document.querySelector('.erp-task-identity__count').getAttribute('aria-expanded'), 'false')
  await ui.click(ui.button('共 2 款产品'))
  const sourceTrigger = document.querySelector('button[aria-label="复制选项"]')
  await ui.update({ task: { ...task, id: 43, source_type: 'sales_order', source_id: 72, version: 2, display_context: { available: true, items: [{ kind: 'product', name: '新订单产品', code: 'P72' }, { kind: 'product', name: '新订单挂件', code: 'P73' }] } } })
  assert.equal(document.querySelector('.erp-task-identity__count').getAttribute('aria-expanded'), 'false')
  assert.equal(sourceTrigger.isConnected, false, 'changing the source binding also closes copy actions')
  await ui.click(ui.button('共 2 款产品'))
  assert.match(document.querySelector('.erp-task-linked-items').textContent, /新订单产品.*P72/u)
  assert.doesNotMatch(document.querySelector('.erp-task-linked-items').textContent, /海盐企鹅/u)
  await ui.update({ task: { ...ui.task, display_context: { available: false, items: [] } } })
  assert.equal(document.querySelector('.erp-task-identity__count'), null)
  assert.equal(document.querySelector('.erp-task-linked-items'), null)
  assert.match(document.querySelector('.erp-task-identity__unavailable').textContent, /关联单据已不可用/u)
  await ui.update({ task: { ...ui.task, display_context: { available: true, items: [{ kind: 'product', name: '来源产品', code: 'P72' }, { kind: 'material', name: '配件', code: 'M72', supplier_item_no: 'S72' }] } } })
  await ui.click(ui.button('共 2 项关联内容'))
  assert.equal(document.querySelector('.erp-task-linked-items-modal .ant-modal-title').textContent, '关联内容')
})

test('任务概况内显示授权附件及材料汇总，切换查阅页签保留同一个附件入口', async (t) => {
  let summaries = 0
  const sourceSummary = createElement('button', { type: 'button', onClick: () => summaries++ }, '材料汇总')
  const ui = await mountDrawer(t, { sourceSummary, canViewAttachments: true })
  const info = document.querySelector('.workflow-task-info-card[aria-label="任务信息"]')
  assert.equal(info.querySelector('h3').textContent, '任务概况')
  assert.equal(document.querySelector('.erp-task-action-drawer__footer, .app-panel-footer'), null)
  const row = info.querySelector('.workflow-task-info-card__attachments')
  assert.equal(row.querySelector('dt').textContent, '任务附件')
  assert.equal(row.querySelector('dd > span').textContent, '无')
  const attachment = row.querySelector('[data-testid="workflow-task-attachment-action"]')
  assert.ok(attachment.querySelector('.anticon svg'))
  await ui.click(info.querySelector('.erp-task-action-drawer__resources button'))
  assert.equal(summaries, 1)
  assert.equal(document.querySelector('.erp-task-action-drawer__step--active').textContent.includes('任务详情'), true)
  await ui.update({ sourceSummary: null, canManageAttachments: true })
  assert.equal(info.querySelectorAll('.erp-task-action-drawer__resources').length, 0)
  assert.equal(attachment.textContent, '添加任务附件')
  await ui.click(ui.tabs()[1])
  assert.ok(attachment.closest('[hidden]'))
  await ui.click(ui.tabs()[0])
  assert.equal(info.querySelector('[data-testid="workflow-task-attachment-action"]') === attachment, true)
  await ui.update({ canViewAttachments: false })
  assert.equal(info.querySelector('.workflow-task-info-card__attachments'), null)
})

test('独立任务保留三段，来源无读权、读取失败与空资料分别展示', async (t) => {
  const ui = await mountDrawer(t, { allowedActionModes: [], readonlyReason: '等待责任岗位办理' })
  const detail = ui.activeStepPanel()
  const processing = detail.querySelector('[data-testid="workflow-task-processing-section"]')
  const data = () => detail.querySelector('[data-testid="workflow-task-business-information"]')
  assert.deepEqual([...detail.querySelectorAll('.workflow-task-section-heading h3')].filter((node) => !node.closest('[hidden]')).map((node) => node.textContent), ['任务概况', '任务处理', '业务资料'])
  assert.match(processing.textContent, /等待责任岗位办理/u)
  assert.equal(data().textContent, '业务资料无')
  await ui.update({ task: { ...ui.task, source_id: 42 }, businessAccess: { sourceAccess: { resolved: true, allowed: false } } })
  assert.match(data().textContent, /当前账号无权查看关联单据资料/u)
  await ui.update({ businessAccess: { failed: true } })
  assert.match(data().textContent, /暂时无法确认单据查看权限/u)
})

test('task action drawer submits formal approvals only from the authoritative runtime form', () => {
  assert.match(source, /isWorkflowProcessDecisionTask\(task\)/u)
  assert.match(source, /getWorkflowProcessDecisionApprovalForm/u)
  assert.match(source, /buildWorkflowProcessDecision/u)
  assert.match(source, /workflowProcessDecisionAllowsApprovedQuantity/u)
  assert.match(source, /processContextState === 'ready'/u)
  assert.match(source, /onSubmit\?\.\(\{ processDecision \}\)/u)
  assert.match(source, /审批表单与当前流程节点不一致/u)
  assert.match(source, /系统不会按任务名称或页面入口猜测审批字段/u)
  assert.match(source, /id="erp-task-approved-quantity"/u)
  assert.match(source, /onClick=\{submitAction\}/u)
  assert.doesNotMatch(source, /onClick=\{onSubmit\}/u)
})

test('task transfer is an explicit scoped action with person and pool destinations', () => {
  assert.equal(getWorkflowTaskActionMeta({}, 'assign').title, '转交任务')
  assert.match(source, /assignmentAccess = \{\}/u)
  assert.match(source, /onAssignmentTargetChange/u)
  assert.match(source, /id="erp-task-assignment-target"/u)
  assert.match(source, /选择接收人或岗位/u)
  assert.match(source, /交回岗位，由有权限的人员处理/u)
  assert.doesNotMatch(source, /取消个人指派，回到/u)
  assert.doesNotMatch(source, /待办池（状态不变）/u)
  assert.doesNotMatch(source, /岗位待办池/u)
  assert.match(source, /assignmentTargetValid/u)
  assert.match(source, /请选择同岗位的接收人，或选择由岗位人员处理/u)
  assert.match(source, /assignmentAccess\.stale/u)
  assert.match(
    source,
    /formatAdminIdentity\(assignmentAccess\.current_assignee\)/u
  )
  assert.match(source, /任务信息已更新，请刷新任务列表/u)
  assert.match(source, /不会使用旧版本的转交候选人/u)
  assert.match(
    source,
    /getWorkflowTaskActionOutcomeHint\(\{ task, actionMode \}\)/u
  )
  assert.match(processingHintSource, /确认后只改变办理人/u)
})

let drawerRuntime
async function mountDrawer(t, overrides = {}, businessWorkspace = null) {
  const dom = installTestDOM()
  if (!drawerRuntime) {
    registerJSXTestLoader()
    drawerRuntime = Promise.all([
      import('./WorkflowTaskActionDrawer.jsx'),
      import('../../../common/utils/jsonRpc.js'),
    ])
  }
  const [{ default: Drawer }, { JsonRpc }] = await drawerRuntime
  const { TaskBusinessWorkspaceContext } = await import('../../hooks/useBusinessPageContext.js')
  const { default: SidePanelLayout } = await import('../../../common/components/layout/SidePanelLayout.jsx')
  const calls = []
  const submissions = []
  let closed = 0
  let opened = 0
  const original = JsonRpc.prototype.call
  JsonRpc.prototype.call = async function call(method, params, options) {
    calls.push({ method, params, options })
    if (method === 'list_task_events') {
      return { data: { items: [], truncated: false } }
    }
    if (method === 'list_attachments') {
      return { data: { attachments: [] } }
    }
    if (method === 'get_task_process_context') {
      return {
        data: {
          process_context: {
            source: { type: props.task?.source_type, id: props.task?.source_id, no: props.task?.source_no },
            process_instance: { id: props.task?.process_instance_id, status: 'active' },
            nodes: [],
            current_nodes: [],
            completed_nodes: [],
            current_responsibilities: [],
            approval_form: null,
          },
        },
      }
    }
    throw new Error(`unexpected RPC ${method}`)
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let props = {
    task: {
      id: 42,
      version: 1,
      task_name: '核对材料',
      task_status_key: 'pending',
      owner_role_key: 'purchase',
      source_type: 'purchase_order',
      source_no: 'PO-42',
    },
    allowedActionModes: ['complete', 'block'],
    onSubmit: (value) => submissions.push(value),
    onClose: () => closed++,
    onOpenEntry: () => opened++,
    ...overrides,
  }
  const render = () =>
    root.render(
      createElement(SidePanelLayout, null, createElement(TaskBusinessWorkspaceContext.Provider, { value: businessWorkspace }, createElement(Drawer, {
        ...props,
        onActionModeChange: (actionMode) => {
          props = { ...props, actionMode }
          render()
        },
        onActionReasonChange: (actionReason) => {
          props = { ...props, actionReason }
          render()
        },
      })))
    )
  const update = async (patch) => {
    props = { ...props, ...patch }
    await act(async () => render())
  }
  t.after(async () => {
    await act(async () => {
      root.unmount()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    container.remove()
    JsonRpc.prototype.call = original
    dom.restore()
  })
  await update({})
  const tabs = () => [...document.querySelectorAll('[aria-label="任务处理步骤"] [role="tab"]')]
  const activeStepPanel = () => {
    const tab = tabs().find((item) => item.getAttribute('aria-selected') === 'true')
    const panel = document.getElementById(tab.getAttribute('aria-controls'))
    assert.equal(panel.getAttribute('role'), 'tabpanel')
    assert.equal(panel.getAttribute('aria-labelledby'), tab.id)
    assert.equal(Boolean(panel.closest('[hidden]')), false)
    return panel
  }
  const button = (text) =>
    [...document.querySelectorAll('button')].find(
      (node) => node.textContent.trim() === text
    )
  const click = async (node) => {
    assert(node, 'expected interactive element')
    await act(async () => node.click())
  }
  return {
    update,
    tabs,
    activeStepPanel,
    button,
    click,
    calls,
    submissions,
    get closed() {
      return closed
    },
    get opened() {
      return opened
    },
    get task() {
      return props.task
    },
    get reason() {
      return props.actionReason
    },
    window: dom.runtimeWindow,
  }
}

test('task resources tolerate an empty selection and stop reading attachments when the drawer closes', async (t) => {
  const ui = await mountDrawer(t, { task: null, canViewAttachments: true })
  const attachmentAction = () =>
    document.querySelector('[data-testid="workflow-task-attachment-action"]')
  assert.equal(attachmentAction(), null)
  assert.deepEqual(ui.calls, [])

  const task = { id: 42, version: 1, task_name: '核对材料', task_status_key: 'ready', owner_role_key: 'purchase' }
  await ui.update({ task })
  assert.ok(attachmentAction())
  assert.deepEqual(ui.calls.filter((call) => call.method === 'list_attachments').map((call) => call.params.owner_id), [42])

  const callsBeforeClose = ui.calls.length
  await ui.update({ task: null })
  assert.equal(attachmentAction(), null)
  assert.equal(ui.calls.length, callsBeforeClose)

  await ui.update({ task: { ...task, id: 43 } })
  assert.ok(attachmentAction())
  assert.deepEqual(ui.calls.filter((call) => call.method === 'list_attachments').map((call) => call.params.owner_id), [42, 43])
})

test('drawer uses one header return for its source and prevents leaving during submission', async (t) => {
  let returned = 0
  const ui = await mountDrawer(t, { onReturnToTracking: () => returned++ })
  const back = () => document.querySelector('.app-panel-header button[aria-label="返回流程"]')
  assert(back())
  assert.equal([...document.querySelectorAll('.app-panel-footer button')].some((button) => button.textContent.includes('返回流程')), false)
  await ui.click(back())
  assert.equal(returned, 1)
  assert.equal(ui.closed, 0)
  await ui.update({ actionSaving: true })
  assert.equal(back(), null)
  assert.equal(returned, 1)
  await ui.update({ actionSaving: false, onReturnToTracking: null })
  await ui.click(document.querySelector('.app-panel-header button[aria-label="返回列表"]'))
  assert.equal(ui.closed, 1)
  await ui.update({ closeLabel: '返回异常跟踪' })
  await ui.click(document.querySelector('.app-panel-header button[aria-label="返回异常跟踪"]'))
  assert.equal(ui.closed, 2)
})

test('drawer step navigation and keyboard selection never submit an action', async (t) => {
  const ui = await mountDrawer(t)
  assert.equal(ui.tabs()[0].getAttribute('aria-selected'), 'true')
  assert.equal(ui.button('结果回执'), undefined)
  assert.equal(document.querySelector('.erp-task-action-drawer__navigation').hidden, false)
  await ui.click(ui.button('同单关联'))
  assert.equal(document.querySelector('.erp-task-action-drawer__navigation').hidden, false)
  assert.equal(ui.tabs()[1].getAttribute('aria-selected'), 'true')
  await act(async () =>
    ui.tabs()[1].dispatchEvent(
      new ui.window.KeyboardEvent('keydown', {
        key: 'ArrowLeft',
        bubbles: true,
      })
    )
  )
  assert.equal(ui.tabs()[0].getAttribute('aria-selected'), 'true')
  await ui.click(ui.button('任务详情'))
  const complete = [...document.querySelectorAll('[role="radio"]')].find(
    (node) => node.textContent.includes('完成任务')
  )
  await ui.click(complete)
  assert.equal(complete.getAttribute('aria-checked'), 'true')
  assert.equal(ui.submissions.length, 0)
  await ui.click(ui.button('核对并确认'))
  assert.equal(ui.tabs()[0].getAttribute('aria-selected'), 'true')
  assert.match(
    document.querySelector('.erp-task-action-drawer__outcome-note').textContent,
    /提交后会发生什么/
  )
  assert.equal(ui.submissions.length, 0)
  for (const label of ['返回修改', '确认完成']) {
    assert.ok(ui.button(label).closest('[data-testid="workflow-task-processing-section"]'))
    assert.ok(ui.button(label).querySelector('.anticon svg'))
  }
  await ui.click(ui.button('确认完成'))
  assert.deepEqual(ui.submissions, [{ processDecision: null }])
})

test('任务详情将操作排在参考资料上方，流程只在同单关联可见', async (t) => {
  const ui = await mountDrawer(t, { canOpenEntry: true })
  await ui.click(ui.button('任务详情'))
  assert.ok(ui.button('进入单据办理'))
  assert.equal(document.querySelector('[aria-label="任务处理链"]'), null)
  const action = document.querySelector('.erp-task-action-drawer__action-workspace')
  const data = document.querySelector('[aria-label="业务资料"]')
  const processing = action.closest('[data-testid="workflow-task-processing-section"]')
  assert.ok(processing)
  for (const label of ['进入单据办理', '核对并确认', '标记任务受阻']) {
    assert.ok(processing.contains(ui.button(label)))
    assert.ok(ui.button(label).querySelector('.anticon svg'))
  }
  assert.equal(action.compareDocumentPosition(data), window.Node.DOCUMENT_POSITION_FOLLOWING)
  const toggle = document.querySelector('[data-testid="workflow-task-panel-maximize-toggle"]')
  await ui.click(toggle)
  assert.equal(toggle.getAttribute('aria-pressed'), 'true')
  await ui.click(toggle)
  assert.equal(toggle.getAttribute('aria-pressed'), 'false')
  await ui.click(ui.button('同单关联'))
  assert.ok(ui.button('进入单据办理').closest('[hidden]'))
  assert.equal(document.querySelector('[aria-label="本次流程"]').closest('[hidden]'), null)
  assert.equal(document.querySelector('.erp-task-action-drawer__task-meta'), null)
  await ui.click(ui.button('任务详情'))
  assert.ok(ui.button('进入单据办理'))
  assert.ok(document.querySelector('[aria-label="任务处理链"]').closest('[hidden]'))
  assert.equal(ui.submissions.length, 0)
})

test('blocking requires a selected reason and disables submission while saving or access is withdrawn', async (t) => {
  const ui = await mountDrawer(t, { actionMode: 'block' })
  assert.equal(ui.button('结果回执'), undefined)
  assert.equal(ui.button('标记受阻').disabled, true)
  await ui.click(document.querySelector('input[type="radio"][value="等材料到货"]'))
  assert.equal(ui.reason, '等材料到货')
  assert.equal(ui.button('标记受阻').disabled, false)
  await ui.update({ actionSaving: true })
  assert.equal(ui.button('标记受阻').disabled, true)
  assert.equal(document.querySelector('input[type="radio"][value="等材料到货"]').disabled, true)
  await ui.click(ui.button('标记受阻'))
  assert.equal(ui.submissions.length, 0)
  await ui.update({
    actionSaving: false,
    allowedActionModes: [],
    readonlyReason: '当前岗位只能查看',
  })
  assert.equal(ui.tabs()[1].disabled, false)
  assert.match(document.body.textContent, /当前岗位只能查看/)
  assert.equal(ui.button('标记受阻').disabled, true)
})

test('blocking submits a preset without free text or a second confirmation', async (t) => {
  const ui = await mountDrawer(t, { actionMode: 'block' })
  const dialog = document.querySelector('.erp-task-collaboration-modal')
  assert.equal(dialog.querySelector('.erp-task-action-drawer__action-head'), null)
  assert.equal(dialog.querySelector('textarea').value, '')
  assert.match(dialog.textContent, /补充说明（选填）/u)
  assert.doesNotMatch(dialog.textContent, /必须填写原因|核对并确认/u)
  await ui.click(dialog.querySelector('input[value="其他"]'))
  assert.equal(ui.reason, '其他')
  assert.equal(ui.button('标记受阻').disabled, false)
  await ui.click(dialog.querySelector('input[value="原因待查"]'))
  assert.equal(ui.reason, '原因待查')
  await ui.click(ui.button('标记受阻'))
  assert.deepEqual(ui.submissions, [{ processDecision: null }])
})

test('blocking preserves existing free text without inventing a preset and resets on task change', async (t) => {
  const ui = await mountDrawer(t, { actionMode: 'block', actionReason: '等待图纸最终版本' })
  const dialog = () => document.querySelector('.erp-task-collaboration-modal')
  assert.equal(dialog().querySelector('textarea').value, '等待图纸最终版本')
  assert.equal(dialog().querySelector('input:checked'), null)
  assert.equal(ui.button('标记受阻').disabled, true)
  await ui.click(dialog().querySelector('input[value="等资料"]'))
  assert.equal(ui.reason, '等资料：等待图纸最终版本')
  await ui.click(dialog().querySelector('input[value="等确认"]'))
  assert.equal(ui.reason, '等确认：等待图纸最终版本')
  await ui.update({ task: { ...ui.task, id: 43 }, actionReason: '' })
  assert.equal(dialog().querySelector('textarea').value, '')
  assert.equal(dialog().querySelector('input:checked'), null)
  assert.equal(ui.button('标记受阻').disabled, true)
})

test('business decisions and task coordination stay separate and cancel preserves the primary draft', async (t) => {
  const ui = await mountDrawer(t, {
    task: { id: 42, task_group: 'business_followup', task_status_key: 'ready' },
    allowedActionModes: ['complete', 'block', 'reject', 'urge', 'assign'],
    actionMode: 'complete',
    actionReason: '已核对本次交期',
  })
  const actionLabels = () => [...document.querySelectorAll('[role="radio"]')]
    .map((node) => node.querySelector('strong').textContent)
  assert.deepEqual(actionLabels(), ['完成跟进任务', '退回协同任务'])
  const processing = document.querySelector('[data-testid="workflow-task-processing-section"]')
  assert.equal(ui.button('更多'), undefined)
  assert.deepEqual([...processing.querySelectorAll('.erp-task-secondary-actions')].map((node) => node.textContent), ['标记任务受阻', '转交任务'])
  assert.equal(ui.button('催办任务'), undefined)
  await ui.click(ui.button('标记任务受阻'))
  const dialog = document.querySelector('.erp-task-collaboration-modal')
  assert.ok(dialog)
  assert.equal(ui.button('标记受阻').disabled, true, 'coordination requires its own selected reason')
  assert.ok(dialog.querySelector('.ant-modal-footer .anticon-close svg'))
  assert.ok(ui.button('标记受阻').querySelector('.anticon-send svg'))
  assert.equal(dialog.querySelector('.erp-task-action-drawer__action-choices').hidden, true)
  await ui.click(dialog.querySelector('input[value="等确认"]'))
  assert.equal(ui.button('标记受阻').disabled, false)
  assert.equal(ui.button('结果回执'), undefined)
  await ui.click(dialog.querySelector('.ant-modal-close'))
  const main = document.querySelector('.erp-task-action-drawer__main') || document.querySelector('.app-panel-body')
  assert.equal(main.querySelector('textarea').value, '已核对本次交期')
  assert.equal(main.querySelector('[role="radio"][aria-checked="true"] strong').textContent, '完成跟进任务')
  assert.equal(ui.submissions.length, 0)
  await ui.update({ allowedActionModes: ['complete'] })
  assert.deepEqual(actionLabels().slice(0, 1), ['完成跟进任务'])
  assert.equal(processing.querySelector('.erp-task-secondary-actions'), null)
})

test('approval and recovery keep distinct groups while urge-only access keeps follow-up', async (t) => {
  const ui = await mountDrawer(t, {
    task: { id: 51, required_capability_key: 'workflow.task.approve', task_status_key: 'ready' },
    allowedActionModes: ['complete', 'reject', 'urge'],
  })
  await ui.click(ui.button('任务详情'))
  const actionLabels = () => [...document.querySelectorAll('[role="radio"]')]
    .map((node) => node.querySelector('strong').textContent)
  assert.deepEqual(actionLabels(), ['审批通过', '审批退回'])
  assert.ok(document.querySelector('[role="group"][aria-label="审批办理"]'))
  await ui.update({ allowedActionModes: ['resume', 'urge'] })
  assert.deepEqual(actionLabels(), [])
  assert.ok(ui.button('解除任务阻塞'))
  assert.equal(ui.button('催办任务'), undefined)
  assert.equal(ui.button('核对并确认'), undefined)
  await ui.update({ allowedActionModes: ['urge'] })
  assert.deepEqual(actionLabels(), [])
  assert.ok(ui.button('催办任务'))
  assert.equal(ui.button('解除任务阻塞'), undefined)
  await ui.click(ui.button('催办任务'))
  assert.match(document.querySelector('.erp-task-collaboration-modal').textContent, /催办任务/u)
  assert.equal(ui.button('提交催办').disabled, false)
  assert.equal(document.querySelector('.erp-task-collaboration-modal textarea').getAttribute('aria-label'), '催办说明（选填）')
})

test('resume and urge accept an empty optional explanation without a redundant review step', async (t) => {
  const ui = await mountDrawer(t, { actionMode: 'resume', allowedActionModes: ['resume'], task: { id: 52, task_status_key: 'blocked' } })
  const input = () => document.querySelector('.erp-task-collaboration-modal textarea')
  assert.equal(input().getAttribute('aria-label'), '处理说明（选填）')
  assert.equal(input().required, false)
  assert.equal(ui.button('解除阻塞').disabled, false)
  assert.equal(ui.button('核对并确认'), undefined)
  await ui.click(ui.button('解除阻塞'))
  assert.equal(ui.submissions.length, 1)
  await ui.update({ actionMode: 'urge', allowedActionModes: ['urge'] })
  assert.equal(input().getAttribute('aria-label'), '催办说明（选填）')
  assert.equal(ui.button('提交催办').disabled, false)
})

test('a direct coordination entry opens its scoped form and returns to handling without submitting', async (t) => {
  const ui = await mountDrawer(t, { allowedActionModes: ['complete', 'block'], actionMode: 'block' })
  const dialog = document.querySelector('.erp-task-collaboration-modal')
  assert.ok(dialog)
  assert.match(dialog.textContent, /标记任务受阻/u)
  assert.equal(ui.button('任务详情').getAttribute('aria-selected'), 'true')
  await ui.click(dialog.querySelector('.ant-modal-close'))
  assert.ok(document.querySelector('.app-panel-body [role="radio"]'))
  assert.deepEqual(ui.submissions, [])
})

test('drawer keeps a confirmed receipt visible and finishes without resubmitting', async (t) => {
  const ui = await mountDrawer(t, { actionMode: 'complete' })
  await ui.update({
    task: { ...ui.task, task_status_key: 'done', version: 2 },
    actionReceipt: {
      actionTitle: '处理完成',
      successMessage: '任务已处理完成',
    },
  })
  assert.equal(ui.button('任务详情').getAttribute('aria-selected'), 'true')
  assert.equal(ui.button('任务办理'), undefined)
  const receipt = document.querySelector(
    '[data-testid="workflow-task-action-receipt"]'
  )
  assert.ok(receipt.closest('[data-testid="workflow-task-processing-section"]'))
  assert.match(receipt.textContent, /任务已处理完成/)
  assert.doesNotMatch(receipt.textContent, /系统已自动过账|库存已入账/)
  assert.equal(ui.button('确认完成'), undefined)
  await ui.click(ui.button('处理记录'))
  assert.equal(document.querySelector('[data-testid="workflow-task-action-receipt"]'), receipt)
  await ui.click(ui.button('任务详情'))
  assert.equal(ui.button('确认完成'), undefined)
  await ui.click(document.querySelector('.app-panel-header button[aria-label="返回列表"]'))
  assert.equal(ui.closed, 1)
  assert.equal(ui.submissions.length, 0)
})

test('drawer renders authorized related-document entry and explains access loading', async (t) => {
  const ui = await mountDrawer(t, {
    allowedActionModes: [],
    actionAvailabilityLoading: true,
  })
  assert.match(document.body.textContent, /正在确认可用的处理方式/)
  assert.equal(ui.button('进入单据办理'), undefined)
  await ui.update({ canOpenEntry: true })
  await ui.click(ui.button('进入单据办理'))
  assert.equal(ui.opened, 1)
  await ui.update({
    canOpenEntry: false,
    actionAvailabilityLoading: false,
    readonlyReason: '只能查看任务',
  })
  assert.equal(ui.button('进入单据办理'), undefined)
  assert.match(document.body.textContent, /只能查看任务/)
  assert.equal(ui.button('任务办理'), undefined)
  assert.equal(ui.button('确认完成'), undefined)
})

test('drawer reads events for the selected task and cancels the previous request on task switch', async (t) => {
  const ui = await mountDrawer(t)
  assert.equal(ui.calls.length, 2)
  assert.deepEqual(ui.calls[0].params, { task_id: 42, limit: 100 })
  assert.deepEqual(ui.calls[1].params, { task_id: 42, limit: 100, scope: 'flow' })
  const previous = ui.calls.slice()
  await ui.update({ task: { ...ui.task, id: 43, version: 2 } })
  assert.equal(previous.every((call) => call.options.signal.aborted), true)
  assert.deepEqual(ui.calls[2].params, { task_id: 43, limit: 100 })
  assert.deepEqual(ui.calls[3].params, { task_id: 43, limit: 100, scope: 'flow' })
  assert.match(document.body.textContent, /处理记录/)
})

for (const status of ['done', 'rejected', 'withdrawn']) {
  test(`已结束任务 ${status} 可回看资料、处理记录和真实回执，不能再次提交`, async (t) => {
    const ui = await mountDrawer(t, { task: { id: 42, version: 3, task_name: '核对任务', task_status_key: status, owner_role_key: 'purchase' }, allowedActionModes: [] })
    assert.deepEqual(ui.tabs().map((tab) => tab.textContent), ['任务详情', '同单关联', '处理记录'])
    assert.ok(document.querySelector('[data-testid="workflow-task-action-receipt"]'))
    for (const step of [1, 2, 0]) {
      await ui.click(ui.tabs()[step])
      if (step === 1) {
        assert.match(ui.activeStepPanel().textContent, /当前为独立事项，无关联单据流程/u)
        assert.equal(document.querySelector('.workflow-task-progress'), null)
      }
      assert.equal(Boolean(document.querySelector('.workflow-task-event-trail').closest('[hidden]')), step !== 2)
      assert.equal(ui.tabs()[step].getAttribute('aria-selected'), 'true')
      assert.equal(ui.tabs().every((tab) => !tab.disabled), true)
    }
    assert.equal(ui.button('确认完成'), undefined)
    assert.deepEqual(ui.submissions, [])
  })
}

test('desktop preserves the shared form and its receipt while moving between steps', async (t) => {
  let allowLeave = true
  let scope
  let mounts = 0
  function BusinessWorkspace({ controls }) {
    scope = controls
    const { registerReceiptAction } = controls
    const [saved, setSaved] = useState(false)
    useEffect(() => { mounts += 1 }, [])
    useEffect(() => {
      controls.registerLeaveGuard(async () => allowLeave)
      return () => controls.registerLeaveGuard(null)
    }, [controls])
    useEffect(() => {
      registerReceiptAction(saved ? () => scope.onReceipt({ message: '收货草稿已保存', recordNo: 'RC-42', task: scope.task }) : null)
      return () => registerReceiptAction(null)
    }, [saved, registerReceiptAction])
    return controls.render({ content: createElement('div', null, '当前业务资料 PO-42'), footer: createElement('button', { onClick: () => setSaved(true) }, '保存验证') })
  }
  const profile = { id: 12 }
  const businessAccess = { source: 'backend', sourceAccess: { allowed: true }, byAction: { complete: { actionMode: 'complete', allowed: true } } }
  const ui = await mountDrawer(t, { profile, businessAccess, task: { id: 42, task_group: 'handoff_receipt_inbound', task_code: 'source-handoff-receipt-inbound-7', source_type: 'purchase_receipt', source_id: 7, source_no: 'PO-42', task_name: '采购到货点数', owner_role_key: 'warehouse', task_status_key: 'ready', payload: { source_task_contract: 'workflow.source-task/v1', source_task_producer: 'fulfillment.source', source_record_id: 7, source_task_intent_hash: 'a'.repeat(64), entry_path: '/erp/warehouse/inbound?receipt_id=7' } } }, BusinessWorkspace)
  assert.equal(ui.tabs()[0].textContent, '任务详情')
  assert.equal(ui.tabs()[0].getAttribute('aria-selected'), 'true')
  assert.match(ui.activeStepPanel().textContent, /当前业务资料 PO-42/)
  assert.equal(scope.device, 'desktop')
  assert.equal(scope.task.source_id, 7)
  assert.equal(ui.button('结果回执'), undefined)
  const workspace = document.querySelector('.workflow-task-business-workspace')
  assert.ok(workspace.closest('.app-side-target [role="dialog"][aria-modal="false"]'))
  assert.equal(document.querySelector('.app-side-source').hasAttribute('inert'), false)
  assert.equal(document.querySelector('.ant-modal-mask'), null)
  await ui.click(ui.button('处理记录'))
  await ui.click(ui.button('任务详情'))
  assert.equal(mounts, 1, 'step navigation preserves the business form instance')
  assert.equal(document.querySelector('.workflow-task-business-workspace') === workspace, true)
  allowLeave = false
  await ui.click(document.querySelector('.app-panel-header button[aria-label="返回列表"]'))
  assert.equal(ui.closed, 0)
  await ui.click(ui.button('处理记录'))
  assert.equal(ui.button('处理记录').getAttribute('aria-selected'), 'true', 'switching panels preserves unsaved data without discarding the form')
  assert.equal(document.querySelector('.workflow-task-business-workspace') === workspace, true)
  await ui.click(ui.button('任务详情'))
  allowLeave = true
  await ui.click(ui.button('保存验证'))
  assert.equal(ui.button('处理记录').disabled, false, '处理记录始终可查')
  await ui.click(ui.button('处理记录'))
  const receipt = () => document.querySelector('[data-testid="workflow-task-action-receipt"]')
  assert.ok(receipt().closest('[hidden]'))
  await ui.click(ui.button('任务详情'))
  assert.equal(receipt().closest('[hidden]'), null)
  assert.match(receipt().textContent, /收货草稿已保存.*RC-42/s)
  assert.equal(ui.task.task_status_key, 'ready', 'business success never fabricates task completion')
  await ui.click(ui.button('处理记录'))
  assert.ok(receipt().closest('[hidden]'))
  await ui.click(ui.button('任务详情'))
  assert.equal(receipt().closest('[hidden]'), null)
  assert.match(receipt().textContent, /收货草稿已保存.*RC-42/s)
  assert.deepEqual(ui.submissions, [])
})

test('task collaboration opens a modal without replacing, discarding or rereading the current source editor', async (t) => {
  let mounts = 0
  function Workspace({ controls }) {
    const [note, setNote] = useState('未保存的备注')
    useEffect(() => { mounts += 1 }, [])
    return controls.render({ content: createElement('input', { 'aria-label': '本次备注', readOnly: true, value: note, onChange: (event) => setNote(event.target.value) }), footer: null })
  }
  const task = { id: 42, version: 1, task_group: 'handoff_receipt_inbound', task_code: 'source-handoff-receipt-inbound-7', source_type: 'purchase_receipt', source_id: 7, source_no: 'RC-7', task_name: '办理材料入库', owner_role_key: 'warehouse', task_status_key: 'ready', payload: { source_task_contract: 'workflow.source-task/v1', source_task_producer: 'fulfillment.source', source_record_id: 7, source_task_intent_hash: 'a'.repeat(64), entry_path: '/erp/warehouse/inbound?receipt_id=7' } }
  const ui = await mountDrawer(t, { task, allowedActionModes: ['urge'] }, Workspace)
  assert.ok(ui.activeStepPanel().textContent.includes('只读资料'))
  const input = document.querySelector('input[aria-label="本次备注"]')
  const requests = ui.calls.length
  assert.equal(ui.button('任务协作'), undefined)
  await ui.click(ui.button('催办任务'))
  const dialog = document.querySelector('.erp-task-collaboration-modal')
  assert.ok(dialog)
  assert.match(dialog.textContent, /催办/u)
  assert.equal(dialog.querySelector('.erp-task-action-drawer__action-choices').hidden, true)
  assert.equal(ui.button('任务详情').getAttribute('aria-selected'), 'true')
  assert.equal(input.isConnected, true)
  assert.equal(input.value, '未保存的备注')
  assert.equal(mounts, 1)
  assert.equal(ui.calls.length, requests)
  await ui.click(dialog.querySelector('.ant-modal-close'))
  assert.equal(document.querySelector('input[aria-label="本次备注"]') === input, true)
  assert.equal(ui.button('任务详情').getAttribute('aria-selected'), 'true')
  assert.deepEqual(ui.submissions, [])
})

test('办理区容纳业务提交与协作，概况提供复制，页头保留调宽', async (t) => {
  const ui = await mountDrawer(t, {
    task: { id: 42, version: 1, task_name: '办理材料入库', task_status_key: 'ready' },
    allowedActionModes: ['complete', 'block', 'reject', 'urge', 'assign'],
    renderSourceAction: (render) => render({ content: createElement('input', { defaultValue: '入库草稿' }), footer: createElement('button', null, '入库过账') }),
  })
  assert.equal(ui.button('任务详情').getAttribute('aria-selected'), 'true')
  assert.equal(document.querySelectorAll('.app-panel-header [aria-label="任务协作"]').length, 0)
  assert.equal(document.querySelectorAll('[data-testid="workflow-task-processing-section"] [aria-label="任务协作"]').length, 1)
  const draft = document.querySelector('.workflow-task-business-workspace input')
  assert.ok(draft)
  await ui.click(document.querySelector('button[aria-label="复制选项"]'))
  assert.deepEqual([...document.querySelectorAll('[role="menuitem"]')].map((node) => node.textContent), ['复制任务链接', '复制任务信息'])
  await ui.click(ui.button('任务详情'))
  const labels = () => [...document.querySelectorAll('.erp-task-collaboration-actions button')].map((node) => node.textContent)
  assert.deepEqual(labels(), ['标记任务受阻', '转交任务'])
  assert.equal(ui.button('退回任务'), undefined)
  assert.equal(ui.button('催办任务'), undefined)
  assert.equal(document.querySelectorAll('.erp-task-collaboration-actions').length, 1)
  await ui.update({ actionSaving: true })
  assert.equal(ui.button('标记任务受阻').disabled, true)
  assert.equal(ui.button('转交任务').disabled, true)
  await ui.update({ actionSaving: false, task: { ...ui.task, task_status_key: 'blocked' }, allowedActionModes: ['resume', 'urge'] })
  assert.deepEqual(labels(), ['解除任务阻塞'])
  assert.equal(document.querySelector('.workflow-task-business-workspace input') === draft, true)
  await ui.update({ task: { ...ui.task, task_status_key: 'done' }, allowedActionModes: [] })
  assert.equal(document.querySelectorAll('[aria-label="任务协作"]').length, 0)
  assert.equal(ui.button('任务详情').getAttribute('aria-selected'), 'true')
  assert.deepEqual(ui.submissions, [])
})

for (const [status, label] of [['unknown', '重新确认结果'], ['failed', '重试提交']]) {
  test(`任务详情保留 ${status} 回执的原提交意图，撤权后不再提交`, async (t) => {
    const processDecision = { reason: '已核对数量' }
    const actionReceipt = { status, actionMode: 'complete', processDecision }
    const ui = await mountDrawer(t, { actionMode: 'complete', actionReceipt })
    assert.equal(ui.tabs()[0].getAttribute('aria-selected'), 'true')
    assert.ok(ui.activeStepPanel().querySelector('[data-testid="workflow-task-action-receipt"]'))
    await ui.click(ui.button(label))
    assert.deepEqual(ui.submissions, [{ processDecision, retryReceipt: actionReceipt }])
    await ui.update({ allowedActionModes: [] })
    assert.equal(ui.button(label).disabled, true)
    await ui.click(ui.button(label))
    assert.equal(ui.submissions.length, 1)
  })
}

test('工程资料首屏直出 BOM，切换关联和记录保留草稿与内联宽屏状态', async (t) => {
  let mounts = 0
  function HeavyWorkspace({ controls }) {
    useEffect(() => { mounts += 1 }, [])
    return controls.render({
      content: createElement('div', { 'data-testid': 'heavy-bom-editor' }, createElement('input', { 'aria-label': 'BOM耗量', defaultValue: '1.25' })),
      footer: createElement('button', { type: 'button' }, '保存草稿'),
    })
  }
  const profile = { id: 12 }
  const businessAccess = { source: 'backend', sourceAccess: { allowed: true }, byAction: { complete: { actionMode: 'complete', allowed: true } } }
  const task = {
    id: 88,
    version: 1,
    task_group: 'engineering_data',
    task_code: 'engineering-data-10',
    source_type: 'sales_order',
    source_id: 10,
    source_no: 'YS10-XD-010',
    process_instance_id: 99,
    task_name: '整理工程资料 YS10-XD-010',
    owner_role_key: 'engineering',
    task_status_key: 'ready',
    payload: {
      entry_path: '/erp/sales/project-orders/sales-orders?sales_order_id=10',
    },
  }
  const ui = await mountDrawer(t, { profile, businessAccess, task }, HeavyWorkspace)
  assert.deepEqual(ui.tabs().map((tab) => tab.textContent), ['任务详情', '同单关联', '处理记录'])
  assert.equal(ui.tabs()[0].getAttribute('aria-selected'), 'true')
  const overview = document.querySelector('.workflow-task-info-card[aria-label="任务信息"]')
  assert.equal(overview.closest('[hidden]'), null)
  assert.equal(overview.querySelector('h2').textContent, '整理工程资料')
  assert.equal(document.querySelector('.workflow-task-progress'), null)
  const host = document.querySelector('[data-testid="workflow-task-processing-section"] .erp-material-task-action__footer-host')
  assert.equal(host.querySelector('button').textContent, '保存草稿')
  assert.equal(document.querySelector('[aria-label="业务资料"] h3').textContent, '业务资料')
  const editor = document.querySelector('[data-testid="heavy-bom-editor"]')
  const input = editor.querySelector('input[aria-label="BOM耗量"]')
  assert.equal(editor.closest('[hidden]'), null)
  assert.equal(overview.compareDocumentPosition(editor), window.Node.DOCUMENT_POSITION_FOLLOWING)
  input.value = '2.50'
  const maxButton = document.querySelector('[data-testid="workflow-task-panel-maximize-toggle"]')
  assert.ok(maxButton)
  assert.equal(maxButton.getAttribute('aria-label'), '展开宽屏')
  await ui.click(maxButton)
  assert.equal(document.querySelector('.app-side-layout').getAttribute('data-panel-maximized'), 'true')
  assert.equal(document.querySelector('.ant-modal-mask'), null)
  assert.equal(maxButton.getAttribute('aria-label'), '恢复分栏')
  await ui.click(ui.button('同单关联'))
  assert.equal(ui.tabs()[1].getAttribute('aria-selected'), 'true')
  assert.ok(overview.closest('[hidden]'))
  assert.ok(host.closest('[hidden]'))
  assert.ok(editor.closest('[hidden]'))
  const progress = document.querySelector('.workflow-task-progress')
  assert.equal(progress.closest('[hidden]'), null)
  await ui.click(ui.button('处理记录'))
  assert.ok(progress.closest('[hidden]'))
  assert.ok(editor.closest('[hidden]'))
  await ui.click(ui.button('任务详情'))
  assert.ok(progress.closest('[hidden]'))
  assert.equal(editor.closest('[hidden]'), null)
  assert.equal(mounts, 1)
  assert.equal(document.querySelector('[data-testid="heavy-bom-editor"]') === editor, true)
  assert.equal(document.querySelector('.erp-material-task-action__footer-host') === host, true)
  assert.equal(host.closest('[hidden]'), null)
  assert.equal(input.value, '2.50')
  await ui.click(maxButton)
  assert.equal(document.querySelector('.app-side-layout').getAttribute('data-panel-maximized'), null)
})
