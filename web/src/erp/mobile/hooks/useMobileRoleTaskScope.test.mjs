import assert from 'node:assert/strict'
import test from 'node:test'
import { act } from 'react'
import { mobileTaskActions } from '../../../../scripts/test/mobileTaskActionHarness.mjs'
import { AUTH_SCOPE, setToken } from '../../../common/auth/auth.js'

const offline = () => Object.assign(new Error('offline'), { isNetworkError: true })

async function setup(t, options = {}) {
  const create = await mobileTaskActions(t)
  const writes = []
  const messages = { errors: [], warnings: [], successes: [] }
  const harness = create({
    receiptScopeKey: 'A',
    messages,
    ...options,
    submit: async (params, method) => {
      writes.push({ params, method })
      return options.submit?.(params, method)
    },
  })
  const initial = await harness.render()
  let result
  act(() => {
    result = initial.submitDetailAction()
  })
  return {
    harness,
    writes,
    messages,
    async finish() {
      let value
      await act(async () => {
        value = await result
      })
      return value
    },
  }
}

for (const detailAction of ['done', 'urge']) {
  for (const reset of [false, true]) {
    test(`${detailAction} 预检期间切换账号，${reset ? '清空选择' : '同任务保留选择'}后旧允许响应不能提交`, async (t) => {
      const pending = Promise.withResolvers()
      let checks = 0
      const options = {
        detailAction,
        preflight: () => {
          checks++
          return pending.promise
        },
      }
      const { harness, writes, messages, finish } = await setup(t, options)
      assert.equal(checks, 1)
      assert.deepEqual(writes, [])
      harness.setReceiptScopeKey('B')
      if (reset) {
        harness.setSelectedTask(null)
        harness.setDetailAction(null)
      }
      const next = await harness.render()
      assert.equal(next.updatingID, null)
      assert.equal(next.urgingID, null)
      assert.equal(next.detailReasonValue, '')
      if (!reset) act(() => next.updateDetailReason('账号 B 草稿'))
      pending.resolve(true)
      assert.equal(await finish(), false)
      const final = await harness.render()
      assert.deepEqual(writes, [])
      assert.deepEqual(harness.loadCalls, [])
      assert.deepEqual(harness.detailActionChanges, [])
      assert.equal(final.actionReceipt, null)
      assert.equal(final.detailReasonValue, reset ? '' : '账号 B 草稿')
      assert.deepEqual(messages, { errors: [], warnings: [], successes: [] })
    })
  }

  for (const outcome of ['confirmed', 'unknown', 'failed']) {
    test(`${detailAction} 请求发出后切换权限，${outcome} 不重发、不刷新、不清新草稿`, async (t) => {
      const sent = Promise.withResolvers()
      const reply = Promise.withResolvers()
      const { harness, writes, messages, finish } = await setup(t, {
        detailAction,
        submit: () => {
          sent.resolve()
          return reply.promise
        },
      })
      await sent.promise
      harness.setReceiptScopeKey('B')
      const next = await harness.render()
      act(() => next.updateDetailReason('新权限范围的说明'))
      if (outcome === 'confirmed') reply.resolve()
      else reply.reject(outcome === 'unknown' ? offline() : new Error('denied'))
      assert.equal(await finish(), false)
      const after = await harness.render()
      assert.equal(writes.length, 1)
      assert.equal(writes[0].method, detailAction === 'done' ? 'complete_task_action' : 'urge_task')
      assert.deepEqual(harness.loadCalls, [])
      assert.deepEqual(harness.detailActionChanges, [])
      assert.equal(after.actionReceipt, null)
      assert.equal(after.detailReasonValue, '新权限范围的说明')
      assert.deepEqual(messages, { errors: [], warnings: [], successes: [] })
    })
  }
}

test('账号 A 切到 B 再切回 A，旧预检不能写入或解除新请求的忙态', async (t) => {
  const old = Promise.withResolvers()
  const fresh = Promise.withResolvers()
  let checks = 0
  const { harness, writes, finish } = await setup(t, {
    preflight: () => (++checks === 1 ? old : fresh).promise,
  })
  harness.setReceiptScopeKey('B')
  await harness.render()
  harness.setReceiptScopeKey('A')
  const next = await harness.render()
  let current
  act(() => {
    current = next.submitDetailAction()
  })
  old.resolve(true)
  assert.equal(await finish(), false)
  assert.equal(checks, 2)
  assert.equal((await harness.render()).updatingID, 42)
  assert.equal(writes.length, 0)
  fresh.resolve(true)
  await act(async () => current)
  assert.equal(writes.length, 1)
  assert.equal((await harness.render()).updatingID, null)
})

test('凭据先于组件重绘变化，旧预检不触发提交', async (t) => {
  const pending = Promise.withResolvers()
  const { harness, writes, finish } = await setup(t, { preflight: () => pending.promise })
  setToken('fixture-next-session', AUTH_SCOPE.ADMIN)
  pending.resolve(true)
  assert.equal(await finish(), false)
  const stale = await harness.render()
  await act(async () => {
    assert.equal(await stale.submitDetailAction(), false)
  })
  assert.deepEqual(writes, [])
  harness.setReceiptScopeKey('B')
  const refreshed = await harness.render()
  await act(async () => refreshed.submitDetailAction())
  assert.equal(writes.length, 1)
})

test('卸载时使在途预检失效，拒绝信息不进入下一页', async (t) => {
  const pending = Promise.withResolvers()
  const { harness, writes, messages, finish } = await setup(t, { preflight: () => pending.promise })
  await harness.unmount()
  pending.resolve(false)
  assert.equal(await finish(), false)
  assert.deepEqual(writes, [])
  assert.deepEqual(messages.warnings, [])
})

test('同账号切换筛选不解除同任务锁，已发请求完成后只刷新新列表', async (t) => {
  const pending = Promise.withResolvers()
  const { harness, writes, finish } = await setup(t, {
    accessScopeKey: 'same-account',
    preflight: () => pending.promise,
  })
  harness.setReceiptScopeKey('new-filter')
  const next = await harness.render()
  assert.equal(next.updatingID, 42)
  await act(async () => {
    assert.equal(await next.submitDetailAction(), false)
  })
  pending.resolve(true)
  assert.equal(await finish(), true)
  assert.equal(writes.length, 1)
  assert.deepEqual(harness.loadCalls, ['list'])
  assert.deepEqual(harness.detailActionChanges, [])
  assert.equal((await harness.render()).actionReceipt, null)
})

test('只改筛选后重试未知结果，仍使用原幂等键和冻结内容', async (t) => {
  let checks = 0
  const { harness, writes, finish } = await setup(t, {
    accessScopeKey: 'same-account',
    preflight: () => ++checks > 0,
    submit: async () => { throw offline() },
  })
  assert.equal(await finish(), false)
  assert.equal(writes.length, 2)
  harness.setReceiptScopeKey('new-filter')
  const next = await harness.render()
  act(() => next.updateDetailReason('已完成并核对'))
  const retry = await harness.render()
  await act(async () => retry.submitDetailAction())
  assert.equal(checks, 1)
  assert.equal(writes.length, 4)
  assert.ok(writes[0].params.idempotency_key)
  for (const call of writes.slice(1)) assert.deepEqual(call, writes[0])
})

for (const changeReason of [false, true]) {
  test(`筛选 B 催办${changeReason ? '改说明' : '原样重试'}成功后，筛选 A 的历史回执不能再发起重试`, async (t) => {
    let sent = 0
    const { harness, writes, finish } = await setup(t, {
      accessScopeKey: 'warehouse',
      detailAction: 'urge',
      initialReason: '请确认',
      submit: async () => {
        if (++sent <= 2) throw offline()
      },
    })
    assert.equal(await finish(), false)
    const original = await harness.render()
    assert.equal(original.actionReceiptRetryable, true)
    harness.setReceiptScopeKey('B')
    const changed = await harness.render()
    act(() => changed.updateDetailReason(changeReason ? '请明天确认' : '请确认'))
    const retry = await harness.render()
    await act(async () => retry.submitDetailAction())
    assert.equal(writes.length, 3)
    assert.equal(writes[0].params.idempotency_key === writes[2].params.idempotency_key, !changeReason)
    assert.equal((await harness.render()).actionReceipt.status, 'confirmed')
    harness.setReceiptScopeKey('A')
    const previous = await harness.render()
    assert.equal(previous.selectedTaskReceipt.status, 'unknown')
    assert.equal(previous.selectedTaskReceiptRetryable, false)
    act(() => previous.showTaskReceipt(previous.selectedTaskReceipt.task))
    assert.equal((await harness.render()).actionReceiptRetryable, false)
  })
}

test('已提交的列表刷新迟到失败，切换账号后不弹旧提示', async (t) => {
  const refresh = Promise.withResolvers()
  const { harness, messages, finish } = await setup(t, {
    loadTasks: () => refresh.promise,
  })
  assert.equal(await finish(), true)
  harness.setReceiptScopeKey('B')
  await harness.render()
  await act(async () => { refresh.reject(offline()) })
  assert.deepEqual(messages.warnings, [])
  assert.equal((await harness.render()).actionReceipt, null)
})
