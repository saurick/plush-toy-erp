import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createAttachmentUploadQueue,
  settleBusinessAttachmentBatchUpload,
} from './businessAttachmentBatchUpload.mjs'

test('传输完毕仍等回执，移除只对排队项生效，成功数排除失败项', async () => {
  const items = ['first', 'skip', 'last'].map((uid) => ({ uid }))
  const snapshots = []
  const queue = createAttachmentUploadQueue(items, (state) => snapshots.push(state))
  const attempts = []
  const result = await settleBusinessAttachmentBatchUpload(items, async ({ uid }, options) => {
    attempts.push(uid)
    if (uid === 'first') {
      options.onUploadProgress(0.6)
      assert.equal(queue.remove(uid), false)
      assert.equal(queue.remove('skip'), true)
      options.onUploadProgress(1)
      queue.cancel(uid)
      assert.equal(options.signal.aborted, false)
      throw new Error('未收到成功回执')
    }
    return 12
  }, queue)
  assert.deepEqual(attempts, ['first', 'last'])
  assert.equal(result.failed[0].error.message, '未收到成功回执')
  assert.equal(snapshots[1].rows.get('first').fraction, 0.6)
  assert.equal(snapshots[1].rows.get('skip').phase, 'waiting')
  const processing = snapshots.find(({ rows }) => rows.get('first').phase === 'processing')
  assert.equal(processing.succeeded, 0)
  assert.equal(snapshots.at(-1).succeeded, 1)
  assert.equal(snapshots.at(-1).rows.size, 2)
  assert.equal(snapshots.at(-1).rows.get('first').phase, 'issue')
  assert.equal(snapshots.at(-1).rows.get('last').phase, 'uploaded')
})

test('取消只中断当前项，换单后忽略迟到进度且不再发起剩余上传', async () => {
  const items = ['a', 'b', 'c'].map((uid) => ({ uid }))
  const snapshots = []
  const queue = createAttachmentUploadQueue(items, (state) => snapshots.push(state))
  const attempts = []
  let delayed
  const result = await settleBusinessAttachmentBatchUpload(items, async ({ uid }, options) => {
    attempts.push(uid)
    if (uid === 'a') {
      delayed = options.onUploadProgress
      queue.cancel('b')
      if (options.signal.aborted) throw new Error('wrong cancellation')
      queue.cancel('a')
    } else {
      delayed(1)
      queue.dispose()
    }
    options.signal.throwIfAborted()
  }, queue)
  assert.deepEqual(attempts, ['a', 'b'])
  assert.deepEqual(result.failed.map(({ error }) => error.name), ['AbortError', 'AbortError'])
  assert.equal(queue.disposed, true)
  assert.equal(snapshots.at(-1).active, 'b')
  assert.equal(snapshots.at(-1).rows.get('a').phase, 'issue')
  assert.equal(snapshots.at(-1).succeeded, 0)
})

test('businessAttachmentBatchUpload: 单个失败不会阻断后续附件', async () => {
  const attempted = []
  const items = [{ uid: 'a' }, { uid: 'b' }, { uid: 'c' }]

  const result = await settleBusinessAttachmentBatchUpload(
    items,
    async (item) => {
      attempted.push(item.uid)
      if (item.uid === 'b') throw new Error('upload failed')
      return `saved-${item.uid}`
    }
  )

  assert.deepEqual(attempted, ['a', 'b', 'c'])
  assert.deepEqual(
    result.succeeded.map(({ item, value }) => [item.uid, value]),
    [
      ['a', 'saved-a'],
      ['c', 'saved-c'],
    ]
  )
  assert.deepEqual(
    result.failed.map(({ item, error }) => [item.uid, error.message]),
    [['b', 'upload failed']]
  )
})

test('businessAttachmentBatchUpload: 重试集合只包含上一轮失败项', async () => {
  const attempts = []
  const items = [{ uid: 'a' }, { uid: 'b' }, { uid: 'c' }]
  const first = await settleBusinessAttachmentBatchUpload(
    items,
    async (item) => {
      attempts.push(`first-${item.uid}`)
      if (item.uid !== 'b') return item.uid
      throw new Error('temporary failure')
    }
  )

  const retry = await settleBusinessAttachmentBatchUpload(
    first.failed.map(({ item }) => item),
    async (item) => {
      attempts.push(`retry-${item.uid}`)
      return item.uid
    }
  )

  assert.deepEqual(attempts, ['first-a', 'first-b', 'first-c', 'retry-b'])
  assert.deepEqual(
    retry.succeeded.map(({ item }) => item.uid),
    ['b']
  )
  assert.deepEqual(retry.failed, [])
})

test('businessAttachmentBatchUpload: 空输入返回空结果', async () => {
  let called = false
  const result = await settleBusinessAttachmentBatchUpload(
    undefined,
    async () => {
      called = true
    }
  )

  assert.equal(called, false)
  assert.deepEqual(result, { succeeded: [], failed: [] })
})

test('businessAttachmentBatchUpload: 上传器必须是函数', async () => {
  await assert.rejects(
    settleBusinessAttachmentBatchUpload([], null),
    /uploadAttachment must be a function/u
  )
})
