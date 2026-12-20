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
    trigger: (id) => container.querySelector(`[data-task-row="${id}"] button`),
  }
}

test('related work counts unique peers, prioritizes blockers and reveals each assignment in place', async (t) => {
  const calls = []
  const sameName = { ...different, id: 48 }
  const { container, render, click, trigger } = await mount(t, async (method, params) => {
    assert.equal(method, 'get_task_handling_chain')
    calls.push(params.view)
    return payload(params, params.view === 'task'
      ? [anchor, different, closed, blockedPeer, shipping]
      : [anchor, different, closed, blockedPeer, prep, packaging, shipping, sameName])
  })
  await render()
  const toggle = container.querySelector('[aria-label="展开相关工作"]')
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.match(container.textContent, /待办 4.*受阻 2.*已处理 1/u)
  assert.equal(container.querySelectorAll('[data-task-row]').length, 0)
  await click(toggle)
  const tab = (key) => container.querySelector(`[role="tab"][id$="-${key}"]`)
  const rows = () => [...container.querySelectorAll('[data-task-row]')].map((item) => item.dataset.taskRow).sort()
  assert.equal(tab('blocked').getAttribute('aria-selected'), 'true')
  assert.deepEqual(rows(), ['46', '47'])
  assert.match(trigger(46).textContent, /受阻原因：待补齐规格资料/u)
  assert.ok(trigger(46).querySelector('[data-icon="exclamation"]'))
  await click(tab('history'))
  assert.deepEqual(rows(), ['43'])
  assert.match(trigger(43).textContent, /已完成.*结束时间未记录/u)
  assert.ok(trigger(43).querySelector('[data-icon="check"]'))
  await click(tab('pending'))
  assert.deepEqual(rows(), ['42', '44', '45', '48'])
  assert.equal(trigger(42).querySelector('.workflow-task-progress-tree__name > span').textContent,
    trigger(48).querySelector('.workflow-task-progress-tree__name > span').textContent)
  assert.match(trigger(42).textContent, /小林.*直接关联/u)
  assert.equal(trigger(42).getAttribute('aria-expanded'), 'false')
  trigger(42).focus()
  await click(trigger(42))
  assert.match(trigger(42).textContent, /直接关联 · 同属所选单据/u)
  assert.equal(trigger(42).getAttribute('aria-expanded'), 'true')
  assert.ok(document.activeElement === trigger(42))
  await click(trigger(44))
  assert.match(trigger(44).textContent, /同单任务/u)
  await click(toggle)
  assert.equal(container.querySelectorAll('[data-task-row]').length, 0)
  await click(toggle)
  assert.equal(tab('pending').getAttribute('aria-selected'), 'true')
  assert.deepEqual(calls.sort(), ['order', 'task'])
})

test('a single completed task retains the empty related work region without an expand action', async (t) => {
  const task = { ...anchor, task_status_key: 'done', completed_at: 1795838400 }
  const { container, render } = await mount(t, async (_, params) => payload(params, [task]))
  await render({ task })
  assert.match(container.querySelector('[aria-label="相关工作"]').textContent, /暂无其他可见任务/u)
  assert.equal(container.querySelector('[aria-label="展开相关工作"]'), null)
  assert.equal(container.querySelectorAll('[data-task-row]').length, 0)
})

test('failed continuation preserves both scopes; retry uses the same source and offset without duplicates', async (t) => {
  let fail = true
  const calls = []
  const { container, render, click, trigger } = await mount(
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
  assert.match(container.textContent, /待办 2.*当前账号可见 · 仅统计已加载的任务/u)
  await click(container.querySelector('[aria-label="展开相关工作"]'))
  await click(button('继续加载单据任务'))
  assert.match(container.textContent, /已加载的任务保留/u)
  assert.ok(trigger(42))
  assert.ok(trigger(44))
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
  assert.ok(trigger(45))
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

test('a failing order read keeps independently visible related tasks and offers a scoped retry', async (t) => {
  let fail = true
  let taskReads = 0
  const { container, render, click, trigger } = await mount(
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
  await click(container.querySelector('[aria-label="展开相关工作"]'))
  assert.ok(trigger(42))
  assert.match(
    container.querySelector('[role="alert"]').textContent,
    /单据任务/u
  )
  fail = false
  await click(container.querySelector('[role="alert"] button'))
  assert.ok(trigger(44))
  assert.equal(taskReads, 1)
})

for (const deniedView of ['task', 'order']) {
  test(`a ${deniedView} continuation denied by the common gate clears both scopes and their counts`, async (t) => {
    const { container, render, click } = await mount(t, async (_, params) => {
      if (params.offset) {
        assert.equal(params.view, deniedView)
        throw Object.assign(new Error('permission denied'), { httpStatus: 403 })
      }
      const items = params.view === 'task' ? [anchor, different, blockedPeer] : [anchor, prep, closed]
      return payload(params, items, { truncated: params.view === deniedView })
    })
    await render()
    assert.match(container.textContent, /待办 2.*受阻 1.*已处理 1/u)
    await click(container.querySelector('[aria-label="展开相关工作"]'))
    await click(container.querySelector('.workflow-task-progress-tree__loading button'))
    assert.equal(container.querySelectorAll('[role="tab"], [data-task-row]').length, 0)
    assert.match(container.textContent, /当前账号无权查看相关工作/u)
    assert.doesNotMatch(container.textContent, /当前账号可见|暂无其他可见任务|重试/u)
  })

  test(`a ${deniedView} denial aborts the other route and ignores its late visible rows`, async (t) => {
    let pending
    const { container, render } = await mount(t, async (_, params, { signal }) => {
      if (params.view === deniedView) throw Object.assign(new Error('permission denied'), { code: 40304 })
      return new Promise((resolve) => { pending = { params, signal, resolve } })
    })
    await render()
    assert.equal(pending.signal.aborted, true)
    await act(async () => pending.resolve(payload(pending.params, [anchor, different, blockedPeer, closed])))
    assert.match(container.textContent, /当前账号无权查看相关工作/u)
    assert.doesNotMatch(container.textContent, /待办 1|受阻 1|已处理 1|当前账号可见/u)
    assert.equal(container.querySelectorAll('[data-task-row]').length, 0)
  })
}

test('an unavailable task anchor drops stale counts and restarts both scopes on a fresh read', async (t) => {
  let recovered = false
  const calls = []
  const { container, render, click } = await mount(t, async (_, params) => {
    calls.push([params.view, params.offset || 0])
    if (params.offset) throw Object.assign(new Error('task not found'), { code: 40400 })
    const items = recovered ? [anchor] : [anchor, different]
    return payload(params, items, { truncated: !recovered && params.view === 'task' })
  })
  await render()
  await click(container.querySelector('.workflow-task-progress-tree__loading button'))
  assert.match(container.textContent, /当前任务或所选单据暂不可查看/u)
  assert.doesNotMatch(container.textContent, /当前账号可见|暂无其他可见任务/u)
  recovered = true
  await click([...container.querySelectorAll('button')].find((button) => button.textContent === '重新读取相关工作'))
  assert.deepEqual(calls.slice(-2), [['task', 0], ['order', 0]])
  assert.match(container.textContent, /暂无其他可见任务/u)
})

test('overlapping pages use the latest read for the row without losing its two memberships', async (t) => {
  let fail = true
  const { container, render, click, trigger } = await mount(t, async (_, params) => {
    if (params.view === 'task' && fail) throw new Error('temporary')
    return payload(params, [anchor, {
      ...different,
      task_status_key: params.view === 'task' ? 'done' : 'ready',
    }])
  })
  await render()
  const tab = (key) => container.querySelector(`[role="tab"][id$="-${key}"]`)
  await click(container.querySelector('[aria-label="展开相关工作"]'))
  await click(tab('pending'))
  assert.ok(trigger(different.id))
  fail = false
  await click(container.querySelector('[role="alert"] button'))
  assert.equal(Boolean(trigger(different.id)), false)
  assert.match(tab('history').textContent, /已处理 1/u)
  await click(tab('history'))
  assert.equal(container.querySelectorAll('[data-task-row="42"]').length, 1)
  assert.ok(container.querySelector('[data-related="true"][data-in-order="true"]'))
  assert.doesNotMatch(trigger(different.id).textContent, /待办理/u)
})

test('a failed continuation can be retried and read inline without switching task identities', async (t) => {
  let fail = true
  const { container, render, click, trigger } = await mount(t, async (_, params) => {
    if (params.view === 'task') return payload(params, [anchor])
    if (!params.offset) return payload(params, [anchor, prep], { truncated: true })
    if (fail) throw new Error('temporary')
    return payload(params, [{ ...packaging, task_status_key: 'done' }])
  })
  await render()
  await click(container.querySelector('[aria-label="展开相关工作"]'))
  await click(container.querySelector('.workflow-task-progress-tree__loading button'))
  assert.ok(trigger(prep.id))
  fail = false
  await click(container.querySelector('[role="alert"] button'))
  await click(container.querySelector('[role="tab"][id$="-history"]'))
  assert.match(trigger(packaging.id).textContent, /已完成/u)
  const row = trigger(packaging.id)
  row.focus()
  await click(row)
  await render()
  assert.ok(document.activeElement === row)
  assert.equal(row.getAttribute('aria-expanded'), 'true')
  await render({ task: { ...anchor, id: 48 } })
  assert.equal(container.querySelectorAll('[data-task-row]').length, 0)
})
