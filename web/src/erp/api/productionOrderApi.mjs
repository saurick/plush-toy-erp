import { RpcDomain, RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { AUTH_SCOPE } from '@/common/auth/auth'
import { getProductionOrderData, listProductionOrderData } from '@/common/api/productionOrderReadApi.mjs'
import { ADMIN_BASE_PATH } from '@/common/utils/adminRpc'
import { JsonRpc, requireRpcData as dataOf } from '@/common/utils/jsonRpc'
import {
  positiveSafeInteger,
  requireProductionOrderKey,
  validateProductionOrderAggregate,
  validateProductionOrderList,
  validateProductionOrderOptions,
} from '../utils/productionOrderModel.mjs'
import { validateMonthlyMaterialReview } from '../utils/monthlyMaterialReview.mjs'
import { listAllPaginatedRecords } from '../utils/referencePagination.mjs'

export { getProductionOrderPreparation } from '@/common/api/productionOrderReadApi.mjs'

const rpc = new JsonRpc({
  url: RpcDomain.PRODUCTION_ORDER,
  basePath: ADMIN_BASE_PATH,
  authScope: AUTH_SCOPE.ADMIN,
})

function requireMutation(params, { id = false, version = false } = {}) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw new Error('生产订单操作参数无效')
  }
  requireProductionOrderKey(params.idempotency_key)
  if (id && !positiveSafeInteger(params.production_order_id)) {
    throw new Error('生产订单操作参数无效')
  }
  if (version && !positiveSafeInteger(params.expected_version)) {
    throw new Error('生产订单操作参数无效')
  }
  return params
}

async function aggregateMutation(method, params, expected) {
  const result = await rpc.call(method, params)
  return validateProductionOrderAggregate(dataOf(result), expected)
}

export async function listProductionOrders(params = {}, options = {}) {
  return validateProductionOrderList(await listProductionOrderData(params, options))
}

export async function listAllProductionOrders(params = {}, options = {}) {
  return listAllPaginatedRecords(
    listProductionOrders,
    params,
    'production_orders',
    options,
    {
      invalidResponseMessage: '服务器返回的生产订单列表不完整，请刷新后重试',
    }
  )
}

export async function getProductionOrder(productionOrderID, options = {}) {
  if (!positiveSafeInteger(productionOrderID)) {
    throw new Error('请选择有效的生产订单')
  }
  return validateProductionOrderAggregate(await getProductionOrderData(productionOrderID, options), {
    id: productionOrderID,
  })
}

export async function getMonthlyMaterialReview(id, options = {}) {
  if (!positiveSafeInteger(id)) throw new Error('请选择有效的生产订单')
  const result = await rpc.call(RpcMethod.production_order.GET_PRODUCTION_ORDER, {
    production_order_id: id, include_material_review: true,
  }, options)
  return validateMonthlyMaterialReview(dataOf(result), id)
}

export async function adjustProductionOrderPlan(params) {
  requireMutation(params, { id: true, version: true })
  const aggregate = await aggregateMutation(RpcMethod.production_order.ADJUST_PRODUCTION_ORDER_PLAN, params, {
    id: params.production_order_id,
    status: 'RELEASED',
  })
  if (aggregate.order.version !== params.expected_version + 1) {
    throw Object.assign(new Error('调整结果待核对，请刷新生产订单'), { isInvalidResponse: true })
  }
  return aggregate
}

export async function createProductionOrder(params) {
  requireMutation(params)
  return aggregateMutation('create_production_order', params)
}

export async function saveProductionOrder(params) {
  requireMutation(params, { id: true, version: true })
  return aggregateMutation('save_production_order', params, {
    id: params.production_order_id,
    status: 'DRAFT',
  })
}

async function action(method, status, params) {
  requireMutation(params, { id: true, version: true })
  return aggregateMutation(method, params, {
    id: params.production_order_id,
    status,
  })
}

export function releaseProductionOrder(params) {
  return action('release_production_order', 'RELEASED', params)
}

export function closeProductionOrder(params) {
  return action('close_production_order', 'CLOSED', params)
}

export function cancelProductionOrder(params) {
  return action('cancel_production_order', 'CANCELLED', params)
}

export async function listProductionOrderReferenceOptions(
  referenceType,
  params = {},
  options = {}
) {
  const result = await rpc.call(
    RpcMethod.production_order.LIST_PRODUCTION_ORDER_REFERENCE_OPTIONS,
    { ...params, reference_type: referenceType },
    options
  )
  return validateProductionOrderOptions(dataOf(result), referenceType, {
    limit: params.limit,
    offset: params.offset,
  })
}

export async function getProductionBOMImpact(params, options = {}) {
  const result = dataOf(await rpc.call(RpcMethod.production_order.GET_PRODUCTION_BOM_IMPACT, params, options))
  if (!Array.isArray(result?.lines) || !Array.isArray(result?.orders) || !result.from_version || !result.to_version) {
    throw new Error('版本对照数据不完整，请重新查询')
  }
  return result
}

async function costRecords(method, params, options) {
  const { reviews } = dataOf(await rpc.call(method, params, options))
  if (!Array.isArray(reviews) || reviews.some((r) =>
    r?.period !== params.period || !positiveSafeInteger(r.production_order_id) ||
    (params.production_order_id && r.production_order_id !== params.production_order_id) ||
    !Array.isArray(r.rows) || !Array.isArray(r.products) || !Array.isArray(r.problems) ||
    !Array.isArray(r.contracts) || !r.order_no || !r.input || !r.basis ||
    !Number.isSafeInteger(r.revision) || r.revision < 0
  )) throw Object.assign(new Error('工单成本回执不完整，请查核对记录'), { isInvalidResponse: true })
  return reviews
}

export async function listCostReviews(params, options) {
  const rows = await costRecords(RpcMethod.production_order.LIST_PRODUCTION_COST_REVIEWS, params, options)
  // 续页可重复边界行，末行必须前进。失败由历史列表保留原游标并提供重试。
  const { before } = params
  if (rows.length > 25 || rows.some(({ cursor }, index) =>
    !positiveSafeInteger(cursor) || (index ? cursor >= rows[index - 1].cursor : before && cursor > before)
  ) || (before && rows.length && rows.at(-1).cursor >= before)) {
    throw Object.assign(new Error('成本核对记录未按顺序返回，请重新读取'), { isInvalidResponse: true })
  }
  return rows
}

export async function previewProductionCost(params, options) {
  const rows = await costRecords(RpcMethod.production_order.GET_PRODUCTION_COST_BASIS, params, options)
  if (rows.length !== 1) throw new Error('工单成本来源不完整，请重试')
  return rows[0]
}

export async function saveProductionCost(params) {
  const rows = await costRecords(RpcMethod.production_order.SAVE_PRODUCTION_COST_REVIEW, params)
  if (rows.length !== 1 || rows[0].revision !== params.expected_revision + 1 ||
    rows[0].basis !== params.basis || !rows[0].actor || !rows[0].saved_at) {
    throw Object.assign(new Error('保存结果待核对，请查核对记录'), { isInvalidResponse: true })
  }
  return rows[0]
}
