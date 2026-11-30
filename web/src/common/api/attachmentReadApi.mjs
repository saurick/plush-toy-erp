import { RpcDomain, RpcMethod } from '../consts/rpcMethods.generated.mjs'
import { AUTH_SCOPE } from '../auth/auth.js'
import { ADMIN_BASE_PATH } from '../utils/adminRpc.js'
import { JsonRpc, requireRpcArray, requireRpcEntity } from '../utils/jsonRpc.js'

const attachmentRpc = new JsonRpc({
  url: RpcDomain.ATTACHMENT,
  basePath: ADMIN_BASE_PATH,
  authScope: AUTH_SCOPE.ADMIN,
})

export async function listBusinessAttachments(params = {}) {
  const result = await attachmentRpc.call(RpcMethod.attachment.LIST_ATTACHMENTS, params)
  return requireRpcArray(
    result,
    'attachments',
    '附件列表数据不完整，请重新读取'
  )
}

export async function downloadBusinessAttachment(params = {}) {
  const result = await attachmentRpc.call(RpcMethod.attachment.DOWNLOAD_ATTACHMENT, params)
  return requireRpcEntity(result, 'attachment', '附件下载结果不完整，请重试')
}

export async function listProductImages(params = {}) {
  const { product_id: productID, ...rest } = params
  return listBusinessAttachments({
    ...rest,
    owner_type: 'product',
    owner_id: productID,
  })
}

export async function listProductImageReferences(params = {}) {
  const result = await attachmentRpc.call(
    RpcMethod.attachment.LIST_PRODUCT_IMAGE_REFERENCES,
    params
  )
  return requireRpcArray(result, 'images', '产品图片数据不完整，请重新读取')
}
