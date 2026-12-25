import { randomUUID } from 'node:crypto'
import { createWriteStream, openAsBlob } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { attachmentTooLarge } from '../src/common/utils/attachmentUpload.mjs'
import { ProductChangeError } from '../src/dev-workbench/config/devProductCoreChangeRecords.mjs'

// 批次只存在于当前服务进程。路径只由服务生成，不接受客户端路径或已有文件标识。
export function createChangeUploads() {
  const batches = new Map()
  async function discard(batch) {
    await rm(batch.directory, { recursive: true, force: true }).catch(() => {
      console.error('workbench product changes: temporary upload cleanup failed')
    })
  }
  function take(key) {
    const batch = batches.get(key)
    if (!batch) throw new ProductChangeError('uploadFailed')
    batches.delete(key)
    clearTimeout(batch.timer)
    return batch
  }
  return {
    async receive(request) {
      const previous = request.headers['x-change-batch']
      const batch = previous === undefined
        ? { directory: await mkdtemp(path.join(tmpdir(), 'plush-changes-')), files: [] }
        : take(previous)
      try {
        const length = Number(request.headers['content-length'])
        if (request.headers['content-type'] !== 'application/octet-stream' || !Number.isSafeInteger(length) || length < 1) {
          throw new ProductChangeError('invalidFile')
        }
        if (attachmentTooLarge(length)) throw new ProductChangeError('fileLimit')
        const target = path.join(batch.directory, String(batch.files.length))
        let size = 0
        await pipeline(request, async function* (source) {
          for await (const chunk of source) {
            size += chunk.length
            if (size > length) throw new ProductChangeError('invalidFile')
            yield chunk
          }
        }, createWriteStream(target, { flags: 'wx', mode: 0o600 }))
        if (size !== length) throw new ProductChangeError('invalidFile')
        batch.files.push(await openAsBlob(target))
        const key = previous ?? randomUUID()
        batches.set(key, batch)
        // 客户端断开或表单未送达时回收。每个新文件续期，保存和传输期间不计时。
        batch.timer = setTimeout(() => discard(take(key)), 15 * 60_000).unref()
        return { batch: key }
      } catch (error) {
        await discard(batch)
        throw error instanceof ProductChangeError ? error : new ProductChangeError('uploadFailed')
      }
    },
    async save(body, store) {
      if (body?.batch === undefined) {
        if (body?.uploads !== undefined) throw new ProductChangeError('invalidFile')
        return store.save(body)
      }
      const batch = take(body.batch)
      try {
        if (!Array.isArray(body.uploads) || body.uploads.length !== batch.files.length) throw new ProductChangeError('invalidFile')
        const uploads = body.uploads.map((entry, i) => ({
          name: entry?.name, kind: entry?.kind, note: entry?.note, file: batch.files[i],
        }))
        return await store.save({ ...body, uploads })
      } finally {
        await discard(batch)
      }
    },
    close: () => Promise.all([...batches.keys()].map((key) => discard(take(key)))),
  }
}
