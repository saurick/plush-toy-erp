import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import assert from 'node:assert/strict'
import test from 'node:test'
import { registerJSXTestLoader, installTestDOM } from '../../../../scripts/test/reactRuntime.mjs'

test('all task kinds keep task-owned attachments independently from BOM attachments', async (t) => {
  const dom = installTestDOM(); registerJSXTestLoader()
  const [{ default: Attachments }, { JsonRpc }] = await Promise.all([import('./MobileTaskAttachments.jsx'), import('../../../common/utils/jsonRpc.js')])
  const original = JsonRpc.prototype.call
  const reads = []
  JsonRpc.prototype.call = async (method, params) => {
    assert.equal(method, 'list_attachments')
    reads.push(params)
    if (params.owner_id === 20) throw new Error('offline')
    return { data: { attachments: params.owner_id === 21 ? [{ id: 1 }, { id: 2 }] : [] } }
  }
  const node = document.createElement('div'); document.body.appendChild(node)
  const root = createRoot(node)
  t.after(async () => { await act(async () => root.unmount()); node.remove(); JsonRpc.prototype.call = original; dom.restore() })
  await act(async () => root.render(createElement(Attachments, { task: { id: 21 } })))
  assert.equal(node.textContent, '查看附件（2）')
  await act(async () => root.render(createElement(Attachments, { task: { id: 20 } })))
  assert.equal(node.textContent, '附件', '读取失败时不能把未知数量写成无')
  for (const [index, task_group] of ['engineering_data', 'handoff_receipt_quality', 'handoff_purchase_arrival', 'finance_payment_execution'].entries()) {
    await act(async () => root.render(createElement(Attachments, { task: { id: index + 10, version: 2, task_group }, canManage: true })))
    assert.equal(node.querySelector('button').textContent.trim(), '添加附件')
    assert.equal(node.firstElementChild.textContent, '无')
    assert.ok(node.querySelector('button .anticon svg'))
    assert.deepEqual(reads.at(-1), { owner_type: 'workflow_task', owner_id: index + 10 })
  }
  await act(async () => root.render(createElement(Attachments, { task: { id: 13, version: 2 }, canManage: false })))
  assert.equal(node.querySelector('button').textContent.trim(), '附件')
  await act(async () => node.querySelector('button').click())
  assert.match(document.body.textContent, /任务附件/u)
  assert.equal(document.querySelector('input[type="file"]'), null, 'read-only task attachments cannot queue an upload')
  const panel = document.querySelector('.business-attachment-panel')
  assert.equal(panel.querySelectorAll('[aria-label="附件分类"] button').length, 3)
  assert.doesNotMatch(panel.textContent, /刷新|重新核对|重试加载/u)
  assert.ok(reads.every((read) => read.owner_type === 'workflow_task'))
})
