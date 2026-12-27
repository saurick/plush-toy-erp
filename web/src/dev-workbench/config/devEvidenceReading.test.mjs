import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { evidenceType, readEvidence, receiptRows, requestResultLabel } from './devEvidenceReading.mjs'
import { describeFulfillmentReadback } from './devChainReadback.mjs'

const reply = (type, body) => async () => new Response(body, { headers: { 'Content-Type': type } })

test('接口响应不推断库存结果，缺码不等于成功', () => {
  assert.equal(requestResultLabel(0), '接口返回成功')
  assert.equal(requestResultLabel(42), '接口返回异常')
  for (const value of [null, undefined, '0']) assert.equal(requestResultLabel(value), '未取得业务结果')
})

test('履约摘要只展示已知读数，核验明细可按名称或原始键查找', () => {
  const values = { salesOrderID: 21, plannedQuantity: '9.012300', balance: 0, taskID: null, txns: [], password: 'private' }
  assert.equal(describeFulfillmentReadback(values), '销售订单 21，计划数量 9.012300，库存余额 0，任务未记录，库存流水 0 笔')
  const fields = receiptRows(values)
  assert.deepEqual(fields[0], { path: '销售订单', field: 'salesOrderID', value: '21' })
  assert.equal(fields.find(({ path }) => path === '库存余额').field, 'balance')
  assert.equal(fields.some((row) => row.value === 'private'), false)
  assert.equal(describeFulfillmentReadback({ before: [10, 0], after: [8, 2] }), '操作前 10 / 0，操作后 8 / 2')
  assert.equal(describeFulfillmentReadback({ before: { quantity: 0 }, after: { quantity: null } }), '操作前 0，操作后未记录')
  assert.equal(describeFulfillmentReadback({ returnID: 18, orderID: 3 }), '关联记录 18，单据编号 3')
  assert.equal(describeFulfillmentReadback({ facts: [{ key: 'receivable', factID: 1, outstandingCents: 0 }] }), '应收 1，未结金额（分） 0')
  assert.equal(describeFulfillmentReadback({ status: 'NOT_REGISTERED' }), '状态待核对')
  assert.equal(describeFulfillmentReadback({ unknownKey: 7, token: 'private' }), '请查阅本批原始读回')
})

test('回执按记录保留零值、否、空值和顺序，跳过工作区与凭证信息', () => {
  assert.deepEqual(receiptRows({
    steps: [{ quantity: 0, passed: false }, { quantity: null, requestID: '' }],
    token: 'private',
    sourceWorkspace: 'private',
    identity: { proof: 'private' },
    extra: [],
  }), [
    { path: '步骤 / 第 1 项 / 数量', field: 'steps[0].quantity', value: '0' },
    { path: '步骤 / 第 1 项 / 通过', field: 'steps[0].passed', value: '否' },
    { path: '步骤 / 第 2 项 / 数量', field: 'steps[1].quantity', value: '未记录' },
    { path: '步骤 / 第 2 项 / 请求编号', field: 'steps[1].requestID', value: '空字符串' },
    { path: 'extra', field: 'extra', value: '无记录' },
  ])
})

test('只按批次读取受控凭据，拒绝错误类型、重定向、无效回执和浏览器活动内容', async () => {
  const { signal } = new AbortController()
  const result = await readEvidence('batch-A', 'steps/a b.json', signal, async (url, options) => {
    assert.equal(url, '/__dev/api/qa/business-chain-audit/artifact?batch=batch-A&file=steps%2Fa+b.json')
    assert.equal(options.signal, signal)
    assert.equal(options.redirect, 'error')
    assert.equal(options.cache, 'no-store')
    return Response.json({ quantity: 0 })
  })
  assert.deepEqual(result, { value: { quantity: 0 } })
  for (const file of ['a.html', 'a.svg', 'a.zip', 'a.constructor']) {
    assert.equal(evidenceType(file), null)
    await assert.rejects(readEvidence('batch-A', file, signal, () => assert.fail()), /unsupported/u)
  }
  await assert.rejects(readEvidence('a', 'proof.png', signal, reply('text/html', 'html')), /unexpected type/u)
  await assert.rejects(readEvidence('a', 'proof.pdf', signal, reply('application/pdf', 'html')), /invalid media/u)
  await assert.rejects(readEvidence('a', 'handoff.json', signal, reply('application/json', '{}')), /invalid handoff/u)
  await assert.rejects(readEvidence('a', 'proof.json', signal, reply('application/json', '{')), SyntaxError)
  for (const status of [403, 404, 422]) {
    const missing = await readEvidence('a', 'receipt.json', signal, async () => new Response('internal detail', { status }))
    assert.match(missing.error, status === 404 ? /凭据不存在/u : /凭据不可用/u)
    assert.doesNotMatch(missing.error, /internal/u)
  }
})

test('截图与 PDF 按原类型读取，Go 逐行回执和普通文本分别处理', async () => {
  for (const [file, type, bytes] of [['a.png', 'image/png', 'png'], ['a.pdf', 'application/pdf', '%PDF-1.7']]) {
    const { blob } = await readEvidence('a', file, undefined, reply(type, bytes))
    assert.equal(blob.type, type)
    assert.equal(await blob.text(), bytes)
  }
  const body = '{"code":0}\n\n{"code":1}\n'
  const { value } = await readEvidence('a', 'go-test.json', undefined, reply('application/json; charset=utf-8', body))
  assert.deepEqual(value, [{ code: 0 }, { code: 1 }])
  const { text } = await readEvidence('a', 'note.md', undefined, reply('text/markdown', '本次已核对'))
  assert.equal(text, '本次已核对')
})

test('同名凭据换批次取消旧读取，晚到结果不覆盖新记录，关闭时释放图片', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Layout } = await import('../../common/components/layout/SidePanelLayout.jsx')
  const { EvidenceReader, EvidenceButton } = await import('../components/DevEvidenceReader.jsx')
  const pending = []
  const released = []
  t.mock.method(globalThis, 'fetch', (url, { signal }) => new Promise((resolve) => pending.push({ url, signal, resolve })))
  t.mock.method(URL, 'createObjectURL', () => 'blob:fixture')
  t.mock.method(URL, 'revokeObjectURL', (url) => released.push(url))
  const render = (batch) => ui.render(h(Layout, null, h(
    EvidenceReader,
    { batch, scope: 'receipt' },
    h(EvidenceButton, { file: 'record.txt', label: '执行记录' }),
    h(EvidenceButton, { file: 'screen.png', label: '截图' }),
  )))
  const click = (i) => ui.act(async () => ui.container.querySelectorAll('.erp-evidence-entry')[i].click())
  await render('first')
  await click(0)
  await render('second')
  assert.equal(pending[0].signal.aborted, true)
  assert.equal(ui.container.querySelectorAll('[role="dialog"]').length, 0)
  await click(0)
  assert.match(pending[1].url, /batch=second/u)
  await ui.act(async () => pending[1].resolve(new Response('新批次')))
  await ui.act(async () => pending[0].resolve(new Response('其他批次')))
  await ui.flush()
  assert.equal(ui.container.querySelector('pre')?.textContent, '新批次')
  await click(1)
  await ui.act(async () => pending[2].resolve(new Response('image', { headers: { 'Content-Type': 'image/png' } })))
  await ui.flush()
  assert.equal(ui.container.querySelector('img')?.getAttribute('src'), 'blob:fixture')
  await ui.act(async () => ui.container.querySelector('[aria-label="关闭凭据"]').click())
  assert.deepEqual(released, ['blob:fixture'])
})
