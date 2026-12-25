import { AttachmentPolicy } from '../consts/attachments.generated.mjs'

// 与 ERP 既有提示保持一致，字节判断以服务端生成值为准。
const sizeLabel = `${AttachmentPolicy.maxBytes / (1024 * 1024)}MB`
export const attachmentSizeHint = `单个文件不超过 ${sizeLabel}`
export const attachmentTooLarge = (bytes) => bytes > AttachmentPolicy.maxBytes
export const attachmentSizeError = (name = '附件') => `${name} 超过 ${sizeLabel}，请压缩后再上传`
