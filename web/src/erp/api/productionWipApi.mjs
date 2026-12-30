import { RpcDomain, RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { ProductionOrderStatus } from '../../common/consts/statuses.generated.mjs'
import { AUTH_SCOPE } from '@/common/auth/auth'
import { ADMIN_BASE_PATH } from '@/common/utils/adminRpc'
import { JsonRpc, requireRpcData as dataOf } from '@/common/utils/jsonRpc'

import {
  buildProductionWipActionParams,
  positiveSafeInteger,
  validateProductionWipAggregate,
} from '../utils/productionWipModel.mjs'

const rpc = new JsonRpc({
  url: RpcDomain.PRODUCTION_WIP,
  basePath: ADMIN_BASE_PATH,
  authScope: AUTH_SCOPE.ADMIN,
})

export async function prepareProductionOutsourcingOrder(params) {
  const value = dataOf(
    await rpc.call(RpcMethod.production_wip.PREPARE_PRODUCTION_OUTSOURCING_ORDER, params)
  )
  if (
    !positiveSafeInteger(value.outsourcing_order_id) ||
    !String(value.outsourcing_order_no || '').trim()
  ) {
    throw new Error('委外草稿信息不完整，请重新读取后核对')
  }
  return value
}

export { getProductionWip } from '../utils/productionReadback.mjs'

export async function executeProductionWipAction(action, values = {}) {
  const params = buildProductionWipActionParams(action, values)
  const result = await rpc.call(RpcMethod.production_wip.EXECUTE_PRODUCTION_WIP_ACTION, params)
  return validateProductionWipAggregate(dataOf(result), {
    productionOrderID: params.production_order_id,
  })
}

// 全部批次核对完成后再显示统计，避免部分结果被当成全部在产订单。
export async function listReleasedProductionWip(options = {}) {
  const orders = []
  let beforeID = 0
  const invalid = () => Object.assign(
    new Error('生产执行列表不完整，请刷新后重试'),
    { isInvalidResponse: true }
  )
  for (;;) {
    const page = dataOf(await rpc.call(
      RpcMethod.production_wip.LIST_PRODUCTION_WIP,
      { before_id: beforeID },
      options
    ))
    if (!Array.isArray(page?.orders) || typeof page.has_more !== 'boolean' ||
        (page.has_more && !page.orders.length)) throw invalid()
    for (const row of page.orders) {
      const aggregate = validateProductionWipAggregate(row)
      const { id, status } = aggregate.productionOrder
      if (status !== ProductionOrderStatus.RELEASED || !aggregate.items.length ||
          (beforeID && id >= beforeID)) throw invalid()
      orders.push(aggregate)
      beforeID = id
    }
    if (!page.has_more) return orders
  }
}
