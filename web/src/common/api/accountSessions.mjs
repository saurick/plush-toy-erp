import { RpcDomain, RpcMethod } from '../consts/rpcMethods.generated.mjs'
import { ADMIN_BASE_PATH } from '../utils/adminRpc.js'
import { JsonRpc, requireRpcArray, requireRpcData } from '../utils/jsonRpc.js'
import { RpcError } from '../utils/rpcError.js'

const admin = new JsonRpc({ url: RpcDomain.ADMIN, basePath: ADMIN_BASE_PATH })

// 超时只结束等待。涉及改密或撤销登录的请求不可自动重放。
export const accountRequestSignal = () => AbortSignal.timeout(15000)

export async function listMySessions() {
  const result = await admin.call(RpcMethod.admin.LIST_MY_SESSIONS, {}, { signal: accountRequestSignal() })
  const items = requireRpcArray(result, 'sessions')
  if (!items.length || items.some((item, index) =>
    item?.current !== (index === 0) || typeof item.client_label !== 'string' ||
    !Number.isSafeInteger(item.issued_at) || item.issued_at <= 0
  )) {
    throw new RpcError('登录设备信息不完整', { isInvalidResponse: true })
  }
  return items
}

export async function revokeOtherSessions() {
  const result = await admin.call(RpcMethod.admin.REVOKE_OTHER_SESSIONS, {}, { signal: accountRequestSignal() })
  const count = requireRpcData(result).revoked_session_count
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new RpcError('未能确认退出结果', { isInvalidResponse: true })
  }
  return count
}
