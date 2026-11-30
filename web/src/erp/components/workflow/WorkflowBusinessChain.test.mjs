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
          ? [anchor, different, closed]
          : [anchor, different, closed, prep, packaging]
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
    group('followup').textContent,
    /同单跟进.*1 项关联待办.*1 项已处理/u
  )
  assert.equal(container.querySelectorAll('[data-task-row="42"]').length, 1)
  assert.match(trigger(41).textContent, /核对产品与款号.*小周/u)
  assert.match(trigger(42).textContent, /核对产品与款号.*小林.*待办理/u)
  assert.match(group('followup').textContent, /待补齐规格资料/u)
  assert.match(trigger(41).parentElement.textContent, /处理截止.*2026年/u)
  assert.ok(trigger(45))
  assert.ok(trigger(44))
  assert.ok(trigger(41))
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
  await click(container.querySelector('[data-locate-task]'))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 25)))
  assert.equal(document.activeElement === trigger(41), true)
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
  assert.equal(container.querySelector('[data-task-row]'), null)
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
  assert.ok(trigger(different.id))
  fail = false
  await click(container.querySelector('[role="alert"] button'))
  const follow = group('followup')
  assert.equal(follow.querySelectorAll('[data-task-row="42"]').length, 1)
  assert.match(follow.textContent, /1 项已处理/u)
  assert.match(follow.textContent, /所选单据/u)
  assert.doesNotMatch(trigger(different.id).textContent, /待办理/u)
})

test('return focus waits for retry when the trigger is on a failed continuation page', async (t) => {
  let fail = true
  let restored = 0
  const { container, render, click } = await mount(t, async (_, params) => {
    if (params.view === 'task') return payload(params, [anchor])
    if (!params.offset) return payload(params, [anchor, prep], { truncated: true })
    if (fail) throw new Error('temporary')
    return payload(params, [packaging])
  })
  const returnTo = { triggerTaskID: packaging.id, sourceKey: example.source_key, orderOffset: 100, taskOffset: 0 }
  const props = { returnTo, onOpenTask() {}, onProgressRestored() { restored++ } }
  await render(props)
  await act(async () => new Promise((resolve) => setTimeout(resolve, 25)))
  assert.equal(restored, 0)
  fail = false
  await click(container.querySelector('[role="alert"] button'))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
  assert.equal(restored, 1)
  assert.equal(document.activeElement?.dataset.progressTaskId, String(packaging.id))
  const other = container.querySelector('[data-locate-task]')
  other.focus()
  await render({ ...props, returnTo: structuredClone(returnTo) })
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
  assert.equal(document.activeElement === other, true)
  assert.equal(restored, 1)
})
