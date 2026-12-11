import { AUTH_SCOPE } from '@/common/auth/auth'
import { ADMIN_BASE_PATH } from '@/common/utils/adminRpc'
import { JsonRpc } from '@/common/utils/jsonRpc'
import { RpcDomain, RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { SalesDeliveryChangeStatus } from '../../common/consts/statuses.generated.mjs'

const rpc = new JsonRpc({
  url: RpcDomain.SALES_ORDER,
  basePath: ADMIN_BASE_PATH,
  authScope: AUTH_SCOPE.ADMIN,
})
const methods = RpcMethod.sales_order
const statuses = Object.values(SalesDeliveryChangeStatus)

function invalidResponse() {
  return Object.assign(new Error('改期数据暂不可用，请刷新后重试'), { isInvalidResponse: true })
}

function quantity(value) {
  return value === null || (typeof value === 'string' && /^\d+(?:\.\d{1,6})?$/u.test(value))
}

function validLine(line, params) {
  return line?.id === params.sales_order_item_id && line.sales_order_id === params.sales_order_id &&
    ['original_delivery_date', 'current_delivery_date', 'delivery_change_outcome'].every((key) => typeof line[key] === 'string') &&
    ['delivery_date_requires_review', 'delivery_change_can_request'].every((key) => typeof line[key] === 'boolean') &&
    quantity(line.shipped_quantity) && quantity(line.unshipped_quantity)
}

function validChange(change, params) {
  return change?.sales_order_item_id === params.sales_order_item_id &&
    Number.isInteger(change.id) && change.id > 0 && statuses.includes(change.status) &&
    Number.isInteger(change.requested_by) && Number.isInteger(change.requested_at) &&
    typeof change.requested_remaining_quantity === 'string' && quantity(change.requested_remaining_quantity) &&
    quantity(change.reviewed_remaining_quantity) &&
    ['previous_delivery_date', 'new_delivery_date', 'reason', 'customer_evidence', 'requested_by_name', 'reviewed_by_name'].every((key) => typeof change[key] === 'string')
}

export async function listSalesOrderDeliveryChanges(params, options) {
  const { data } = await rpc.call(methods.LIST_DELIVERY_CHANGES, params, options)
  if (!validLine(data?.line, params) || !Array.isArray(data.changes) ||
      !data.changes.every((change) => validChange(change, params)) ||
      !Number.isInteger(data.total) || data.total < data.changes.length ||
      data.limit !== params.limit || data.offset !== params.offset) {
    throw invalidResponse()
  }
  return data
}

async function mutateDeliveryChange(method, params) {
  const { data } = await rpc.call(method, params)
  if (!validLine(data?.line, params) || !validChange(data.change, params) ||
      (params.change_id !== undefined && data.change.id !== params.change_id)) {
    throw invalidResponse()
  }
  return data
}

export function requestSalesOrderDeliveryChange(params) {
  return mutateDeliveryChange(methods.REQUEST_DELIVERY_CHANGE, params)
}

export function confirmSalesOrderDeliveryChange(params) {
  return mutateDeliveryChange(methods.CONFIRM_DELIVERY_CHANGE, params)
}
