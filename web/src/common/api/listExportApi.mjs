import { AUTH_SCOPE } from '../auth/auth.js'
import { RpcDomain, RpcMethod } from '../consts/rpcMethods.generated.mjs'
import { ADMIN_BASE_PATH } from '../utils/adminRpc.js'
import { JsonRpc, requireRpcData } from '../utils/jsonRpc.js'
import { rpcContractError } from '../utils/rpcError.js'

const adminRpc = new JsonRpc({
  url: RpcDomain.ADMIN,
  basePath: ADMIN_BASE_PATH,
  authScope: AUTH_SCOPE.ADMIN,
})

export async function recordListExport(params, options) {
  const result = await adminRpc.call(RpcMethod.admin.RECORD_LIST_EXPORT, params, options)
  if (result?.code !== 0 || requireRpcData(result).recorded !== true) {
    throw rpcContractError(result, '导出登记未完成，未生成文件，请重试')
  }
  return true
}
