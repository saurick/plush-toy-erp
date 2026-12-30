import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { auditedListDownload } from './auditedListDownload.mjs'

const source = readFileSync(
  new URL('./useBusinessListExport.js', import.meta.url),
  'utf8'
)

test('business list export loads the complete filtered result before downloading', () => {
  assert.match(source, /await loadRows\(\{ signal: request\.signal \}\)/u)
  assert.match(source, /if \(!Array\.isArray\(rows\)\)/u)
  assert.doesNotMatch(source, /\bcsv\b|\bformat\b/iu)
  assert.match(source, /downloadBusinessList\(\{[\s\S]*?columns,[\s\S]*?rows,/u)
})

test('business list export is single-flight and ignores stale or aborted requests', () => {
  assert.match(source, /exportInFlightRef\.current/u)
  assert.match(source, /useLatestRequestCoordinator/u)
  assert.match(source, /!request\.isCurrent\(\) \|\| isRpcAbortError\(error\)/u)
  assert.match(source, /setExporting\(true\)/u)
  assert.match(source, /setExporting\(false\)/u)
})

const request = {
  filename: '销售订单汇总-2026-12-29',
  rowCount: 7,
  columnCount: 3,
  current: () => true,
  signal: new AbortController().signal,
}

test('列表登记只发送摘要，登记完成前不生成 Excel', async () => {
  assert.match(source, /await loadRows[\s\S]*await auditedListDownload\(\{[\s\S]*record: recordListExport,[\s\S]*download: \(\) => downloadBusinessList/u)
  for (const key of ['sales-summary', 'outsourcing-summary']) {
    const calls = []
    let allow
    const approval = new Promise((resolve) => { allow = resolve })
    const result = auditedListDownload({
      ...request,
      requestKey: `${key}:{"keyword":"private"}`,
      record: (params, options) => {
        assert.deepEqual(params, { filename: request.filename, export_key: key, row_count: 7, column_count: 3 })
        assert.equal(options.signal, request.signal)
        calls.push('record')
        return approval
      },
      download: () => { calls.push('download'); return true },
    })
    assert.deepEqual(calls, ['record'])
    allow(true)
    assert.equal(await result, true)
    assert.deepEqual(calls, ['record', 'download'])
  }
})

test('登记失败、回执不完整、账号切换均不生成文件', async () => {
  let downloads = 0
  const params = { ...request, requestKey: 'inventory-export:lots', download: () => { downloads += 1 } }
  for (const record of [async () => { throw new Error('拒绝') }, async () => undefined, async () => false]) {
    await assert.rejects(auditedListDownload({ ...params, record }))
  }
  let active = true
  assert.equal(await auditedListDownload({
    ...params,
    requestKey: 'history-records-export',
    scope: 'purchase_orders',
    current: () => active,
    record: (body) => {
      assert.equal(body.scope, 'purchase_orders')
      active = false
      return true
    },
  }), false)
  assert.equal(downloads, 0)
})
