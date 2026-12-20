import { AUTH_SCOPE } from '../auth/auth.js'
import { RpcDomain, RpcMethod } from '../consts/rpcMethods.generated.mjs'
import { ADMIN_BASE_PATH } from '../utils/adminRpc.js'
import { JsonRpc, requireRpcData } from '../utils/jsonRpc.js'

const rpc = new JsonRpc({
  url: RpcDomain.PRODUCTION_WIP,
  basePath: ADMIN_BASE_PATH,
  authScope: AUTH_SCOPE.ADMIN,
})

export async function getProductionWipData(productionOrderID, options = {}) {
  return requireRpcData(await rpc.call(
    RpcMethod.production_wip.GET_PRODUCTION_WIP,
    { production_order_id: productionOrderID },
    options
  ))
}
