import { AUTH_SCOPE } from '../auth/auth.js'
import { RpcDomain, RpcMethod } from '../consts/rpcMethods.generated.mjs'
import { ADMIN_BASE_PATH } from '../utils/adminRpc.js'
import { JsonRpc, requireRpcData } from '../utils/jsonRpc.js'

const rpc = new JsonRpc({
  url: RpcDomain.PRODUCTION_ORDER,
  basePath: ADMIN_BASE_PATH,
  authScope: AUTH_SCOPE.ADMIN,
})

export async function listProductionOrderData(params = {}, options = {}) {
  return requireRpcData(await rpc.call(RpcMethod.production_order.LIST_PRODUCTION_ORDERS, params, options))
}

export async function getProductionOrderData(productionOrderID, options = {}) {
  return requireRpcData(await rpc.call(
    RpcMethod.production_order.GET_PRODUCTION_ORDER,
    { production_order_id: productionOrderID },
    options
  ))
}

export async function getProductionOrderPreparation(productionOrderID, options = {}) {
  const data = requireRpcData(await rpc.call(
    RpcMethod.production_order.GET_PRODUCTION_ORDER_PREPARATION,
    { production_order_id: productionOrderID },
    options
  ))
  if (data.production_order_id !== productionOrderID || !Array.isArray(data.items)) {
    throw new Error('物料齐套结果不完整，请刷新后重试')
  }
  return data
}
