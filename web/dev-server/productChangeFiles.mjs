import { createHash, randomUUID } from 'node:crypto'
import { openAsBlob } from 'node:fs'
import { stat } from 'node:fs/promises'
import { attachmentTooLarge } from '../src/common/utils/attachmentUpload.mjs'
import path from 'node:path'
import { AttachmentPolicy } from '../src/common/consts/attachments.generated.mjs'
import { rasterImageMimeType } from '../src/erp/utils/rasterImageType.mjs'
import { matchesOfficeDocument } from '../src/erp/utils/xlsxWorkbook.mjs'
import {
  CHANGE_FILE_NOTE_LENGTH, changeFileExtension, ProductChangeError,
} from '../src/dev-workbench/config/devProductCoreChangeRecords.mjs'

export async function readChangeFiles(files) {
  if (!Array.isArray(files)) throw new ProductChangeError('invalidFile')
  const uploads = []
  for (const entry of files) {
    if (typeof entry?.path !== 'string' || !(await stat(entry.path)).isFile()) throw new ProductChangeError('invalidFile')
    const file = await openAsBlob(entry.path)
    if (attachmentTooLarge(file.size)) throw new ProductChangeError('fileLimit')
    uploads.push({ name: path.basename(entry.path), kind: entry.kind, note: entry.note, file })
  }
  return uploads
}

async function matchesContent(bytes, extension, type) {
  if (type.startsWith('image/')) {
    if (bytes.length < 24 || rasterImageMimeType(bytes) !== type) return false
    if (type === 'image/png') return bytes.toString('latin1', 12, 16) === 'IHDR' && bytes.subarray(-8, -4).toString('latin1') === 'IEND'
    if (type === 'image/jpeg') return bytes.readUInt16BE(bytes.length - 2) === 0xffd9
    if (type === 'image/gif') return bytes.at(-1) === 0x3b
    return bytes.readUInt32LE(4) + 8 === bytes.length && ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('latin1', 12, 16))
  }
  if (extension === '.pdf') {
    return bytes.subarray(0, 5).toString('latin1') === '%PDF-' && bytes.subarray(-1024).includes('%%EOF')
  }
  try {
    return await matchesOfficeDocument(bytes, extension)
  } catch {
    return false
  }
}

// 旧回执对含 Base64 的完整 JSON 求摘要。按原字段顺序分段送入哈希，既有命令重放仍命中。
export async function prepareChangeFiles(uploads = [], hash) {
  if (!Array.isArray(uploads)) throw new ProductChangeError('invalidFile')
  const files = []
  for (const upload of uploads) {
    const { name, kind, note = '', file } = upload ?? {}
    const extension = changeFileExtension(name)
    if (!extension || !['basis', 'supplement'].includes(kind) ||
        typeof note !== 'string' || note.length > CHANGE_FILE_NOTE_LENGTH || /\p{Cc}/u.test(note) ||
        !(file instanceof Blob) || !file.size) throw new ProductChangeError('invalidFile')
    if (attachmentTooLarge(file.size)) throw new ProductChangeError('fileLimit')
    const bytes = Buffer.from(await file.arrayBuffer())
    const [type] = AttachmentPolicy.fileTypes[extension]
    if (!await matchesContent(bytes, extension, type)) throw new ProductChangeError('invalidFile')
    if (hash) {
      if (files.length) hash.update(',')
      hash.update(JSON.stringify({ name, kind, note: upload.note }).slice(0, -1) + ',"data":"')
      const chunk = 3 * 64 * 1024
      for (let i = 0; i < bytes.length; i += chunk) hash.update(bytes.toString('base64', i, i + chunk))
      hash.update('"}')
    }
    files.push({ file, info: { id: randomUUID(), name, type, kind, note: note.trim(), size: bytes.length } })
  }
  return files
}

export async function prepareChangeWrite(command) {
  if (command.uploads === undefined) return { files: [], digest: createHash('sha256').update(JSON.stringify(command)).digest('hex') }
  const { action, id, revision, values, removeBasis, filePatch } = command
  const hash = createHash('sha256')
  hash.update(JSON.stringify({ action, id, revision, values }).slice(0, -1) + ',"uploads":[')
  const files = await prepareChangeFiles(command.uploads, hash)
  const rest = JSON.stringify({ removeBasis, filePatch }).slice(1)
  hash.update(']' + (rest === '}' ? '' : ',') + rest)
  return { files, digest: hash.digest('hex') }
}
