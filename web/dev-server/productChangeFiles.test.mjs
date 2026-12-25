import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { AttachmentPolicy } from '../src/common/consts/attachments.generated.mjs'
import { attachmentTooLarge } from '../src/common/utils/attachmentUpload.mjs'
import { saveProductChangeRecord } from '../src/dev-workbench/config/devProductCoreChangeApi.mjs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import writeExcelFile from 'write-excel-file/node'
import {
  applyProductChange, PRODUCT_CHANGE_UPLOAD_API, filterProductChangeRecords, PRODUCT_CHANGE_FILE_API,
} from '../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
import { createDevProductChangeRecordsPlugin } from './devProductChangeRecordsPlugin.mjs'
import { runChangeCommand } from './productChangeCli.mjs'
import { decisionIdentity } from './productChangeTrace.mjs'
import { prepareChangeFiles, prepareChangeWrite } from './productChangeFiles.mjs'

const image = {
  name: '示意图.png',
  kind: 'basis',
  note: '  对照说明  ',
  file: new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')]),
}
const values = { title: '检查附件', area: 'general', type: 'request', summary: '版本', boundary: '范围', acceptance: '验收' }
const decision = { previousRule: '原先', rule: '现在', reason: '更新', confirmation: '已核实', scope: '当前' }
const at = '2026-12-22T00:00:00.000Z'

test('文件内容与显示名称校验，拒收路径、错扩展名、伪文档、空文件及伪造输入', async () => {
  for (const override of [
    { name: '../图.png' }, { name: '图\n.png' }, { name: 'a.svg' }, { name: '图.jpg' },
    { name: 'a.pdf' }, { name: 'a.docx', file: new Blob(['PK']) }, { kind: 'decision' },
    { note: 'a'.repeat(161) }, { file: new Blob() }, { file: {} },
  ]) {
    await assert.rejects(prepareChangeFiles([{ ...image, ...override }]), { code: 'invalidFile' })
  }
  assert.equal(attachmentTooLarge(AttachmentPolicy.maxBytes), false)
  assert.equal(attachmentTooLarge(AttachmentPolicy.maxBytes + 1), true)
  const oversized = new Blob(['x'])
  Object.defineProperty(oversized, 'size', { value: AttachmentPolicy.maxBytes + 1 })
  await assert.rejects(prepareChangeFiles([{ ...image, file: oversized }]), { code: 'fileLimit' })
  const file = new Blob([await writeExcelFile([[{ value: '样例', type: String }]]).toBuffer()])
  const [sheet] = await prepareChangeFiles([{ ...image, name: '表格.XLSX', file }])
  assert.match(sheet.info.type, /spreadsheetml/u)
  await assert.rejects(prepareChangeFiles([{ ...image, name: '表格.docx', file }]), { code: 'invalidFile' })
})

test('决定冻结文件，补充不改确认或摘要，移出需重确认，历史保留且可查', async () => {
  const [{ info }, { info: supplement }] = await prepareChangeFiles([image, { ...image, kind: 'supplement', note: '补图' }])
  const start = { ...applyProductChange(null, { action: 'create', values }, at, [info]), id: 1 }
  const confirmed = applyProductChange(start, { action: 'decide', revision: 1, values: decision }, at)
  const identity = decisionIdentity(confirmed, 1, true)
  const correct = { action: 'correct', revision: 2, values: {}, filePatch: true }
  const extra = applyProductChange(confirmed, correct, at, [supplement])
  assert.equal(extra.status, 'confirmed')
  assert.equal(decisionIdentity(extra, 1, true), identity)
  assert.deepEqual(extra.events[1].decision.basisFiles, [info])
  assert.equal(extra.events.at(-1).addedFiles[0].kind, 'supplement')
  assert.equal(filterProductChangeRecords([extra], { query: '补图' }).length, 1)
  assert.throws(() => applyProductChange(extra, correct, at, [info]), { code: 'conflict' })
  assert.throws(() => applyProductChange(extra, { ...correct, revision: 3, removeBasis: [supplement.id] }, at), { code: 'invalidFile' })
  const revised = applyProductChange(extra, { ...correct, revision: 3, removeBasis: [info.id] }, at)
  assert.equal(revised.status, 'pending')
  assert.deepEqual(revised.basisFiles, [])
  assert.equal(filterProductChangeRecords([revised], { query: '示意图 对照说明' }).length, 1)
  const next = applyProductChange(revised, { action: 'decide', revision: 4, values: decision }, at)
  assert.equal(decisionIdentity(next, 1), identity)
  assert.equal(next.events.at(-1).decision.basisFiles, undefined)
  assert.ok(!JSON.stringify(next).includes('iVBORw0'))
  const replacement = applyProductChange(confirmed, { action: 'decide', revision: 2, values: decision, removeBasis: [info.id] }, at)
  assert.equal(replacement.status, 'confirmed')
  assert.equal(replacement.events.at(-1).decision.basisFiles, undefined)
})

test('CLI 只把文件名和内容交给保存入口，附件修正重试不受当前状态影响', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'change-file-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, image.name)
  await writeFile(file, Buffer.from(await image.file.arrayBuffer()))
  const calls = []
  const store = { save(command, options) {
    calls.push({ command, options })
    return { id: 1, events: [] }
  } }
  const input = { action: 'correct', id: 1, revision: 1, key: 'file-only', values: {}, files: [{ path: file, kind: 'basis', note: image.note }] }
  await runChangeCommand(input, { store })
  await runChangeCommand(input, { store })
  assert.equal((await prepareChangeWrite(calls[0].command)).digest, (await prepareChangeWrite(calls[1].command)).digest)
  assert.equal(calls[0].options.filePatch, true)
  assert.equal(calls[0].command.uploads[0].name, image.name)
  assert.deepEqual(await calls[0].command.uploads[0].file.arrayBuffer(), await image.file.arrayBuffer())
  assert.ok(!JSON.stringify(calls).includes(dir))
})

test('只允许同源读取附件，默认下载，预览类型受限，响应不缓存', async () => {
  let handle
  let reads = 0
  const store = { file: async (id) => {
    reads += 1
    if (id === 'missing') return undefined
    return { name: image.name, type: id === 'image' ? 'image/png' : 'application/octet-stream', body: Buffer.from(await image.file.arrayBuffer()) }
  } }
  createDevProductChangeRecordsPlugin({ store, trace: () => {} }).configureServer({ middlewares: { use(fn) { handle = fn } } })
  const get = async (query, site = 'same-origin', method = 'GET') => {
    const res = {
      setHeader() {},
      writeHead(status, headers) { Object.assign(this, { status, headers }) },
      end(body) { this.body = body },
    }
    await handle({
      url: `${PRODUCT_CHANGE_FILE_API}?${query}`,
      method,
      headers: { host: 'localhost:15202', 'sec-fetch-site': site },
      socket: { remoteAddress: '127.0.0.1' },
    }, res)
    return res
  }
  assert.equal((await get('id=image', 'cross-site')).status, 403)
  assert.equal((await get('id=image', 'same-origin', 'POST')).status, 405)
  assert.equal((await get('id=image&id=two')).status, 400)
  assert.equal(reads, 0)
  assert.equal((await get('id=missing')).status, 404)
  assert.match((await get('id=image')).headers['content-disposition'], /^attachment/u)
  assert.match((await get('id=office&preview=1')).headers['content-disposition'], /^attachment/u)
  const preview = await get('id=image&preview=1')
  assert.equal(preview.status, 200)
  assert.deepEqual(preview.body, Buffer.from(await image.file.arrayBuffer()))
  assert.match(preview.headers['content-disposition'], /^inline/u)
  assert.match(preview.headers['cache-control'], /no-store/u)
  assert.equal(preview.headers['x-content-type-options'], 'nosniff')
})

test('既有 CLI 和网页回执按原字段顺序重放，文件内容变化会改变摘要', async () => {
  const bytes = Buffer.from(await image.file.arrayBuffer())
  for (const filePatch of [undefined, true]) {
    const command = { action: 'correct', id: 1, revision: 1, values: {}, uploads: [image, { ...image, note: undefined }], removeBasis: [], filePatch }
    const legacy = { ...command, uploads: command.uploads.map(({ name, kind, note }) => ({ name, kind, note, data: bytes.toString('base64') })) }
    const expected = createHash('sha256').update(JSON.stringify(legacy)).digest('hex')
    assert.equal((await prepareChangeWrite(command)).digest, expected)
    const different = new Blob([bytes.subarray(0, 18), 'x', bytes.subarray(18)])
    command.uploads[0] = { ...image, file: different }
    assert.notEqual((await prepareChangeWrite(command)).digest, expected)
  }
})

test('同源逐件上传超过 8 件和 5 MiB 的附件，只提交一次表单，批次用后失效', async (t) => {
  let saves = 0
  const store = {
    close: async () => {},
    async save(command) {
      const files = await prepareChangeFiles(command.uploads)
      saves++
      return { count: files.length, bytes: files[0].info.size }
    },
  }
  const server = createServer()
  createDevProductChangeRecordsPlugin({ store, trace: () => {} }).configureServer({
    httpServer: server, middlewares: { use: (handle) => server.on('request', (req, res) => handle(req, res, () => res.writeHead(404).end())) },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); server.closeAllConnections() })
  const origin = `http://127.0.0.1:${server.address().port}`
  const headers = { origin, 'sec-fetch-site': 'same-origin' }
  const send = globalThis.fetch
  assert.equal((await send(origin + PRODUCT_CHANGE_UPLOAD_API, { method: 'POST', body: 'x' })).status, 403)
  let active = false
  let form
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(active, false)
    active = true
    if (typeof init.body === 'string') form = { url, init }
    const response = await send(origin + url, { ...init, headers: { ...headers, ...init.headers } })
    active = false
    return response
  })
  const file = new File(['%PDF-', new Uint8Array(6 * 1024 * 1024), '%%EOF'], '资料.pdf')
  const uploads = [{ file, kind: 'basis' }, ...Array.from({ length: 8 }, () => ({ ...image, file: new File([image.file], image.name) }))]
  const result = await saveProductChangeRecord({ uploads })
  assert.deepEqual(result, { count: 9, bytes: file.size })
  assert.ok(form.init.body.length < 2048)
  assert.equal((await fetch(form.url, form.init)).status, 400)
  assert.equal((await fetch(form.url, { ...form.init, body: JSON.stringify({ uploads: [{ data: 'AAA=' }] }) })).status, 400)
  assert.equal(saves, 1)
})

test('传输中断、伪造批次、件数不符或单件超限均不得保存，原批次不可再用', async () => {
  const { createChangeUploads } = await import('./productChangeUploads.mjs')
  const { Readable } = await import('node:stream')
  const staged = createChangeUploads()
  const store = { save() { assert.fail('无效批次不能交给台账') } }
  function send(length, batch) {
    const stream = Readable.from([Buffer.from('abc')])
    stream.headers = { 'content-type': 'application/octet-stream', 'content-length': String(length), 'x-change-batch': batch }
    return staged.receive(stream)
  }
  try {
    await assert.rejects(send(AttachmentPolicy.maxBytes + 1), { code: 'fileLimit' })
    await assert.rejects(send(3, 'unknown'), { code: 'uploadFailed' })
    const first = await send(3)
    await assert.rejects(send(4, first.batch), { code: 'invalidFile' })
    await assert.rejects(staged.save(first, store), { code: 'uploadFailed' })
    const second = await send(3)
    await assert.rejects(staged.save({ ...second, uploads: [] }, store), { code: 'invalidFile' })
    await assert.rejects(staged.save(second, store), { code: 'uploadFailed' })
  } finally {
    await staged.close()
  }
})
