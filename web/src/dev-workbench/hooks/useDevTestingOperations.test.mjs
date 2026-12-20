import assert from 'node:assert/strict'
import { createElement } from 'react'
import test from 'node:test'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'

const summary = (operations = {}, busy = { active: false, kind: '', profile: '' }) => ({
  operations: { fast: null, 'rpc-examples': null, ...operations }, busy,
})
const operation = (status = 'running') => ({
  id: '4b6c68e0-e060-4d4e-adb8-3b31c48d0a04',
  action: 'rpc-examples',
  revision: status === 'running' ? 1 : 2,
  status,
  message: '隔离样例执行结果',
})

function deferred() {
  let resolve
  let reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
async function mount(t, client) {
  const view = await createReactTestHarness(t)
  const { default: useDevTestingOperations } = await import('./useDevTestingOperations.mjs')
  let state
  function Harness() {
    state = useDevTestingOperations({ client })
    return null
  }
  await view.render(createElement(Harness))
  await view.flush()
  return { ...view, state: () => state }
}

test('shared testing controller cancels stale summary reads and ignores late results after unmount', async (t) => {
  const requests = []
  const view = await mount(t, { summary: ({ signal }) => {
    const pending = deferred()
    requests.push({ ...pending, signal })
    return pending.promise
  } })
  await view.act(async () => view.state().reloadTestingSummary())
  assert.equal(requests[0].signal.aborted, true)
  await view.act(async () => requests[1].resolve(summary()))
  await view.act(async () => requests[0].resolve(summary({}, { active: true, kind: 'quality', profile: 'strict' })))
  assert.equal(view.state().testingBusy.active, false)
  await view.act(async () => view.state().reloadTestingSummary())
  await view.unmount()
  assert.equal(requests[2].signal.aborted, true)
  await view.act(async () => requests[2].reject(new Error('late read')))
  assert.equal(view.state().testingSummaryError, '')
})

test('只读跟踪没有任务派发入口，保留占用状态', async (t) => {
  const view = await mount(t, { summary: async () => summary({}, { active: true, kind: 'quality', profile: 'strict' }) })
  assert.equal(view.state().testingBusy.active, true)
  assert.equal('runTestingAction' in view.state(), false)
  await view.unmount()
})

test('shared testing controller follows existing operations to terminal state and releases polling', async (t) => {
  let last = operation()
  let reads = 0
  const view = await mount(t, {
    summary: async () => summary({ 'rpc-examples': last }),
    read: async () => { reads += 1; last = operation('completed'); return last },
  })
  assert.equal(view.state().testingHasActive, true)
  await view.act(async () => new Promise((resolve) => setTimeout(resolve, 850)))
  await view.flush()
  assert.equal(reads, 1)
  assert.equal(view.state().testingOperations['rpc-examples'].status, 'completed')
  assert.equal(view.state().testingHasActive, false)
  await view.unmount()
})

test('跟踪中断后暂停，只在重读摘要后继续核对既有编号', async (t) => {
  let reads = 0
  const view = await mount(t, {
    summary: async () => summary({ 'rpc-examples': operation() }),
    read: async (id) => {
      assert.equal(id, operation().id)
      reads++
      throw new Error('offline')
    },
  })
  await view.act(async () => new Promise((resolve) => setTimeout(resolve, 850)))
  await view.flush()
  assert.match(view.state().testingSummaryError, /读取暂时失败/u)
  await view.act(async () => new Promise((resolve) => setTimeout(resolve, 1850)))
  assert.equal(reads, 1)
  await view.act(async () => view.state().reloadTestingSummary())
  await view.act(async () => new Promise((resolve) => setTimeout(resolve, 850)))
  assert.equal(reads, 2)
  await view.unmount()
})
