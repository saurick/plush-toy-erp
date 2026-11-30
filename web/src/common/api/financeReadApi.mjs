import { RpcDomain, RpcMethod } from '../consts/rpcMethods.generated.mjs'
import { AUTH_SCOPE } from '../auth/auth.js'
import { ADMIN_BASE_PATH } from '../utils/adminRpc.js'
import { JsonRpc, requireRpcData as dataOf } from '../utils/jsonRpc.js'

const operationalFactRpc = new JsonRpc({
  url: RpcDomain.OPERATIONAL_FACT,
  basePath: ADMIN_BASE_PATH,
  authScope: AUTH_SCOPE.ADMIN,
})

export async function listFinanceFacts(params = {}, options = {}) {
  const result = await operationalFactRpc.call(
    RpcMethod.operational_fact.LIST_FINANCE_FACTS,
    params,
    options
  )
  return dataOf(result)
}

export async function getFinanceFact(params = {}, options = {}) {
  const result = await operationalFactRpc.call(
    RpcMethod.operational_fact.GET_FINANCE_FACT,
    params,
    options
  )
  return dataOf(result)?.finance_fact || null
}

export async function listFinancePayments(params = {}, options = {}) {
  const result = await operationalFactRpc.call(
    RpcMethod.operational_fact.LIST_FINANCE_PAYMENTS,
    params,
    options
  )
  return dataOf(result)
}

export async function listFinanceCreditNotes(params = {}, options = {}) {
  const result = await operationalFactRpc.call(
    RpcMethod.operational_fact.LIST_FINANCE_CREDIT_NOTES,
    params,
    options
  )
  return dataOf(result)
}

export async function listFinanceSourceAdjustments(params = {}, options = {}) {
  const result = await operationalFactRpc.call(RpcMethod.operational_fact.LIST_FINANCE_SOURCE_ADJUSTMENTS, params, options)
  return dataOf(result)
}
