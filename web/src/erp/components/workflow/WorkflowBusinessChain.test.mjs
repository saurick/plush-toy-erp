import { act, createElement } from 'react'
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  installTestDOM,
  registerJSXTestLoader,
} from '../../../../scripts/test/reactRuntime.mjs'
import { workflowOrderScopeFixture } from '../../../../scripts/test/workflowOrderScopeFixture.mjs'

const profile = {
  id: 12,
  permissions: ['workflow.task.read'],
  effective_session: { actions: ['workflow.task.read'] },
}
const anchor = {
  id: 41,
  version: 1,
  task_name: '核对产品与款号',
  task_status_key: 'blocked',
  task_group: 'business_followup',
  source_type: 'sales_order',
  source_id: 1,
  source_no: 'SO-41',
  owner_role_key: 'sales',
  blocked_reason: '待补齐规格资料。',
  due_at: 1795838400,
  discovery: { stage_key: 'followup', assignee_name: '小周' },
}
const row = (id, name, props = {}) => ({
  ...anchor,
  id,
  task_name: name,
  task_status_key: 'ready',
  ...props,
})
const prep = row(44, '销售资料核对', {
  task_group: 'sales_order',
  discovery: { stage_key: 'sales_order' },
})
const packaging = row(45, '业务确认包装版本', {
  task_group: 'packaging',
  discovery: { stage_key: 'packaging' },
})
const different = row(42, '核对产品与款号', {
  discovery: { stage_key: 'followup', assignee_name: '小林' },
})
const closed = row(43, '跟进客户图稿确认', { task_status_key: 'done' })
const blockedPeer = row(46, '等待其他款号资料', { task_status_key: 'blocked' })
const shipping = row(47, '等待放行资料', {
  task_status_key: 'blocked',
  task_group: 'shipment',
  discovery: { stage_key: 'shipment' },
})
const example = workflowOrderScopeFixture('SO-41')
const payload = (params, items, extra = {}) => ({
  data: {
    ...(params.view === 'order' ? example : {}),
    items,
    truncated: false,
    ...extra,
  },
})

async function mount(t, rpc) {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { default: Chain }, { JsonRpc }] = await Promise.all([
    import('react-dom/client'),
    import('./WorkflowBusinessChain.jsx'),
    import('../../../common/utils/jsonRpc.js'),
  ])
  const original = JsonRpc.prototype.call
  JsonRpc.prototype.call = rpc
  const container = document.body.appendChild(document.createElement('div'))
  container.className = 'ant-drawer-body'
  const root = createRoot(container)
  const render = (props = {}) =>
    act(async () =>
      root.render(createElement(Chain, { task: anchor, profile, ...props }))
    )
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    JsonRpc.prototype.call = original
    dom.restore()
  })
  const click = async (element) => {
    assert.ok(element, 'control exists')
    await act(async () => element.click())
  }
  return {
    container,
    render,
    click,
    group: (key) => container.querySelector(`[data-group-key="${key}"]`),
    trigger: (id) => container.querySelector(`[data-progress-current="${id}"]`),
  }
}

test('task and selected document form one stage list, with one visible row per identity and retained return focus', async (t) => {
  const calls = []
  let opened
  const { container, render, click, group, trigger } = await mount(
    t,
    async (method, params) => {
      if (method === 'get_task') return { data: { task: different } }
      calls.push(params.view)
      return payload(
        params,
        params.view === 'task'
          ? [anchor, different, closed, blockedPeer, shipping]
          : [anchor, different, closed, blockedPeer, prep, packaging, shipping]
      )
    }
  )
  const props = {
    onOpenTask: (task, position) => {
      opened = { task, position }
    },
  }
  await render(props)
  assert.deepEqual(calls.sort(), ['order', 'task'])
  assert.equal(
    container.querySelectorAll('section[aria-label="任务进度"]').length,
    1
  )
  assert.match(
    group('followup').querySelector('button').textContent,
    /同单跟进.*待办 1.*受阻 2.*已处理 1/u
  )
  const rows = () => [...container.querySelectorAll('[data-task-row]')].map((item) => item.dataset.taskRow)
  const stage = (key) => group(key).querySelector('.workflow-task-progress-tree__group-heading')
  const disclosure = (key, prefix) => [...group(key).querySelectorAll('.workflow-task-progress-tree__disclosure')]
    .find((control) => control.textContent.startsWith(prefix))
  assert.deepEqual(rows(), ['41'])
  assert.equal(stage('followup').getAttribute('aria-expanded'), 'true')
  assert.equal(stage('shipping').getAttribute('aria-expanded'), 'false')
  assert.match(stage('shipping').textContent, /受阻 1/u)
  assert.doesNotMatch(stage('shipping').textContent, /待办/u)
  assert.match(disclosure('followup', '其他任务').textContent, /其他任务 2 项 · 受阻 1 项/u)
  assert.equal(Boolean(trigger(shipping.id)), false)
  assert.equal(Boolean(trigger(blockedPeer.id)), false)
  assert.equal(Boolean(trigger(closed.id)), false)
  await click(disclosure('followup', '其他任务'))
  await click(disclosure('followup', '已处理任务'))
  await click(stage('shipping'))
  await click(disclosure('shipping', '本阶段环节与岗位'))
  assert.equal(container.querySelectorAll('[data-task-row="42"]').length, 1)
  assert.match(trigger(41).textContent, /核对产品与款号.*小周/u)
  assert.match(trigger(42).textContent, /核对产品与款号.*小林.*待办理/u)
  assert.match(group('followup').textContent, /待补齐规格资料/u)
  assert.match(trigger(41).parentElement.textContent, /处理截止.*2026年/u)
  assert.match(trigger(shipping.id).textContent, /等待放行资料.*阻塞/u)
  assert.match(trigger(blockedPeer.id).textContent, /等待其他款号资料.*阻塞/u)
  assert.equal(container.querySelectorAll('[data-task-row="43"]').length, 1)
  await click(container.querySelector('[data-progress-task-id="42"]'))
  assert.equal(opened.task.id, 42)
  assert.equal(opened.position.sourceKey, example.source_key)
  assert.equal(opened.position.triggerTaskID, 42)
  await render({ ...props, task: { ...anchor, id: 51 } })
  await render({ ...props, returnTo: opened.position })
  await act(async () => new Promise((resolve) => setTimeout(resolve, 35)))
  assert.equal(
    container.querySelector('[data-progress-task-id="42"]') ===
      document.activeElement,
    true
  )
  assert.equal(stage('shipping').getAttribute('aria-expanded'), 'true')
  assert.equal(disclosure('shipping', '本阶段环节与岗位').getAttribute('aria-expanded'), 'true')
  assert.equal(disclosure('followup', '已处理任务').getAttribute('aria-expanded'), 'true')
  await click(stage('followup'))
  assert.equal(Boolean(trigger(41)), false)
  await click(container.querySelector('[data-locate-task]'))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 25)))
  assert.equal(document.activeElement === trigger(41), true)
  assert.equal(disclosure('followup', '其他任务').getAttribute('aria-expanded'), 'true')
})

test('an already handled current task stays in the default row when it is the only visible task', async (t) => {
  const task = { ...anchor, task_status_key: 'done', completed_at: 1795838400 }
  const { container, render, group, trigger } = await mount(t, async (_, params) => payload(params, [task]))
  await render({ task })
  assert.equal(group('followup').querySelector('button').getAttribute('aria-expanded'), 'true')
  assert.match(group('followup').querySelector('button').textContent, /已处理 1/u)
  assert.match(trigger(task.id).textContent, /本任务.*已完成/u)
  assert.match(container.textContent, /当前暂无其他关联任务/u)
  assert.doesNotMatch(group('followup').textContent, /其他任务|已处理任务|待补齐规格资料/u)
})

test('failed continuation preserves both scopes; retry uses the same source and offset without duplicates', async (t) => {
  let fail = true
  const calls = []
  const { container, render, click, group } = await mount(
    t,
    async (_, params) => {
      calls.push([params.view, params.offset || 0, params.source_key || ''])
      if (params.view === 'task') return payload(params, [anchor, different])
      if (!params.offset)
        { return payload(params, [anchor, prep], { truncated: true }) }
      if (fail) throw Error('offline')
      return payload(params, [prep, packaging])
    }
  )
  const button = (label) =>
    [...container.querySelectorAll('button')].find((b) =>
      b.textContent.includes(label)
    )
  await render()
  assert.match(container.textContent, /以下数量仅含已加载的任务/u)
  await click(group('order').querySelector('button'))
  await click(button('继续加载单据任务'))
  assert.match(container.textContent, /已加载的任务保留/u)
  assert.ok(group('followup'))
  assert.ok(group('order'))
  fail = false
  await click(button('重试单据任务'))
  assert.deepEqual(
    calls.filter((c) => c[0] === 'order').map((c) => c.slice(1)),
    [
      [0, ''],
      [100, example.source_key],
      [100, example.source_key],
    ]
  )
  assert.ok(group('packing'))
  assert.equal(container.querySelectorAll('[data-task-row="44"]').length, 1)
})

test('late responses cannot populate a different task or an account that has lost task read permission', async (t) => {
  const pending = []
  const { container, render } = await mount(
    t,
    (m, params, options) =>
      new Promise((resolve) => pending.push({ params, options, resolve }))
  )
  await render()
  await render({ task: { ...anchor, id: 71 } })
  assert.equal(pending.length, 4)
  assert.ok(pending.slice(0, 2).every((r) => r.options.signal.aborted))
  await act(async () => {
    for (const r of pending.slice(0, 2))
      { r.resolve(payload(r.params, [row(99, '上一任务的迟到结果')])) }
  })
  assert.doesNotMatch(container.textContent, /上一任务的迟到结果/u)
  await render({
    task: { ...anchor, id: 71 },
    profile: { id: 12, permissions: [], effective_session: { actions: [] } },
  })
  assert.ok(pending.every((r) => r.options.signal.aborted))
  await act(async () => {
    for (const r of pending.slice(2)) r.resolve(payload(r.params, [different]))
  })
  assert.equal(Boolean(container.querySelector('[data-task-row]')), false)
  assert.match(container.textContent, /无权/u)
})

test('a denied or failing order read keeps independently visible related tasks and offers a scoped retry', async (t) => {
  let fail = true
  let taskReads = 0
  const { container, render, click, group } = await mount(
    t,
    async (_, params) => {
      if (params.view === 'task') {
        taskReads++
        return payload(params, [anchor, different])
      }
      if (fail) throw Error('denied')
      return payload(params, [anchor, prep])
    }
  )
  await render()
  assert.ok(group('followup'))
  assert.match(
    container.querySelector('[role="alert"]').textContent,
    /单据任务/u
  )
  fail = false
  await click(container.querySelector('[role="alert"] button'))
  assert.ok(group('order'))
  assert.equal(taskReads, 1)
})

test('overlapping pages use the latest read for the row without losing its two memberships', async (t) => {
  let fail = true
  const { container, render, click, group, trigger } = await mount(t, async (_, params) => {
    if (params.view === 'task' && fail) throw new Error('temporary')
    return payload(params, [anchor, {
      ...different,
      task_status_key: params.view === 'task' ? 'done' : 'ready',
    }])
  })
  await render()
  const disclosure = (label) => [...group('followup').querySelectorAll('button')]
    .find((button) => button.textContent.startsWith(label))
  await click(disclosure('其他任务'))
  assert.ok(trigger(different.id))
  fail = false
  await click(container.querySelector('[role="alert"] button'))
  const follow = group('followup')
  assert.equal(Boolean(trigger(different.id)), false)
  assert.match(follow.textContent, /已处理 1/u)
  await click(disclosure('已处理任务'))
  assert.equal(follow.querySelectorAll('[data-task-row="42"]').length, 1)
  assert.match(follow.textContent, /所选单据/u)
  assert.doesNotMatch(trigger(different.id).textContent, /待办理/u)
})

test('return focus waits for a failed continuation retry and reopens a task moved to history', async (t) => {
  let fail = true
  let restored = 0
  const { container, render, click } = await mount(t, async (_, params) => {
    if (params.view === 'task') return payload(params, [anchor])
    if (!params.offset) return payload(params, [anchor, prep], { truncated: true })
    if (fail) throw new Error('temporary')
    return payload(params, [{ ...packaging, task_status_key: 'done' }])
  })
  const returnTo = { triggerTaskID: packaging.id, sourceKey: example.source_key, orderOffset: 100, taskOffset: 0, expansion: { packing: { stage: true }, order: { stage: true } } }
  const props = { returnTo, onOpenTask() {}, onProgressRestored() { restored++ } }
  await render(props)
  await act(async () => new Promise((resolve) => setTimeout(resolve, 25)))
  assert.equal(restored, 0)
  fail = false
  await click(container.querySelector('[role="alert"] button'))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
  assert.equal(restored, 1)
  assert.equal(document.activeElement?.dataset.progressTaskId, String(packaging.id))
  assert.match(document.activeElement.closest('[data-task-row]').textContent, /已完成/u)
  assert.equal(container.querySelector('[data-group-key="order"] > button').getAttribute('aria-expanded'), 'true')
  const other = container.querySelector('[data-locate-task]')
  other.focus()
  await render({ ...props, returnTo: structuredClone(returnTo) })
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
  assert.equal(document.activeElement === other, true)
  assert.equal(restored, 1)
})
