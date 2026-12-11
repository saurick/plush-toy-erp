import { RpcDomain, RpcMethod } from '../consts/rpcMethods.generated.mjs'
import { AUTH_SCOPE } from '../auth/auth.js'
import { ADMIN_BASE_PATH } from '../utils/adminRpc.js'
import { JsonRpc, requireRpcData as dataOf } from '../utils/jsonRpc.js'
import { buildCustomerConfigMutationPayload } from './customerConfigTransition.mjs'

const customerConfigRpc = new JsonRpc({
  url: RpcDomain.CUSTOMER_CONFIG,
  basePath: ADMIN_BASE_PATH,
  authScope: AUTH_SCOPE.ADMIN,
})

export async function getEffectiveSession(params, options) {
  const result = await customerConfigRpc.call(RpcMethod.customer_config.GET_EFFECTIVE_SESSION, params, options)
  return dataOf(result)?.session || null
}

export async function explainProcessDefinition(params, options) {
  const result = await customerConfigRpc.call(RpcMethod.customer_config.EXPLAIN_PROCESS_DEFINITION, params, options)
  return dataOf(result)?.process_definition || null
}

export async function validateCustomerConfig(manifest) {
  const result = await customerConfigRpc.call(
    RpcMethod.customer_config.VALIDATE_CUSTOMER_CONFIG,
    manifest
  )
  return dataOf(result)?.validation || null
}

export async function publishCustomerConfig(manifest) {
  const result = await customerConfigRpc.call(
    RpcMethod.customer_config.PUBLISH_CUSTOMER_CONFIG,
    manifest
  )
  return dataOf(result)?.revision || null
}

export async function checkCustomerConfigTransition(params = {}) {
  const result = await customerConfigRpc.call(
    RpcMethod.customer_config.CHECK_CUSTOMER_CONFIG_TRANSITION,
    params
  )
  return dataOf(result)?.transition || null
}

export async function activateCustomerConfig(params = {}) {
  const result = await customerConfigRpc.call(
    RpcMethod.customer_config.ACTIVATE_CUSTOMER_CONFIG,
    buildCustomerConfigMutationPayload('activate', params)
  )
  return dataOf(result)?.revision || null
}

export async function rollbackCustomerConfig(params = {}) {
  const result = await customerConfigRpc.call(
    RpcMethod.customer_config.ROLLBACK_CUSTOMER_CONFIG,
    buildCustomerConfigMutationPayload('rollback', params)
  )
  return dataOf(result)?.revision || null
}
