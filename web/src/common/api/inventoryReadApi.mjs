import { RpcDomain, RpcMethod } from '../consts/rpcMethods.generated.mjs'
import { AUTH_SCOPE } from '../auth/auth.js'
import { ADMIN_BASE_PATH } from '../utils/adminRpc.js'
import { JsonRpc, requireRpcPage } from '../utils/jsonRpc.js'

const inventoryRpc = new JsonRpc({
  url: RpcDomain.INVENTORY,
  basePath: ADMIN_BASE_PATH,
  authScope: AUTH_SCOPE.ADMIN,
})

export async function listInventoryTxns(params = {}, options = {}) {
  const result = await inventoryRpc.call(RpcMethod.inventory.LIST_INVENTORY_TXNS, params, options)
  return requireRpcPage(result, 'inventory_txns', '库存流水数据不完整，请重新读取')
}
