import {
  RpcDomain,
  RpcMethod,
} from '../consts/rpcMethods.generated.mjs'
import { AUTH_SCOPE } from '../auth/auth.js'
import { ADMIN_BASE_PATH } from '../utils/adminRpc.js'
import { JsonRpc, requireRpcData as dataOf } from '../utils/jsonRpc.js'
import { isERPAccountAppearance } from '../theme/erpAppearance.mjs'

const adminRpc = new JsonRpc({
  url: RpcDomain.ADMIN,
  basePath: ADMIN_BASE_PATH,
  authScope: AUTH_SCOPE.ADMIN,
})

export async function setERPColumnOrder(params = {}) {
  const result = await adminRpc.call(
    RpcMethod.admin.SET_ERP_COLUMN_ORDER,
    params
  )
  const preferences = dataOf(result)?.erp_preferences
  if (
    !preferences ||
    !preferences.column_orders ||
    !preferences.hidden_columns
  ) {
    const error = new Error('服务器未返回完整列设置，请刷新后重试')
    error.isInvalidResponse = true
    throw error
  }
  return preferences
}

export async function setERPAppearance(params = {}) {
  const result = await adminRpc.call(RpcMethod.admin.SET_ERP_APPEARANCE, params)
  const preferences = dataOf(result)?.erp_preferences
  if (
    !preferences ||
    !preferences.column_orders ||
    !preferences.hidden_columns ||
    !isERPAccountAppearance(preferences.appearance)
  ) {
    const error = new Error('服务器未返回完整外观设置，请刷新后重试')
    error.isInvalidResponse = true
    throw error
  }
  return preferences
}
