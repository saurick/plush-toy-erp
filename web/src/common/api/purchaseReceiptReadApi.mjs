import { RpcDomain, RpcMethod } from '../consts/rpcMethods.generated.mjs'
import { AUTH_SCOPE } from '../auth/auth.js'
import { ADMIN_BASE_PATH } from '../utils/adminRpc.js'
import { JsonRpc, requireRpcData } from '../utils/jsonRpc.js'

const purchaseRpc = new JsonRpc({
  url: RpcDomain.PURCHASE,
  basePath: ADMIN_BASE_PATH,
  authScope: AUTH_SCOPE.ADMIN,
})

export async function listPurchaseReceipts(params = {}, options = {}) {
  const result = await purchaseRpc.call(RpcMethod.purchase.LIST_PURCHASE_RECEIPTS, params, options)
  return requireRpcData(result)
}

export async function getPurchaseReceipt(params = {}, options = {}) {
  const result = await purchaseRpc.call(RpcMethod.purchase.GET_PURCHASE_RECEIPT, params, options)
  return requireRpcData(result)?.purchase_receipt || null
}
