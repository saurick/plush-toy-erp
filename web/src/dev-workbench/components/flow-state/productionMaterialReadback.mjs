import {
  getProductionOrderData,
  getProductionOrderPreparation,
  listProductionOrderData,
} from '../../../common/api/productionOrderReadApi.mjs'
import { RpcErrorCode } from '../../../common/consts/errorCodes.js'
import { ProductionOrderStatus } from '../../../common/consts/statuses.generated.mjs'
import { getProductionWip } from '../../../erp/utils/productionReadback.mjs'
import {
  readEvidencePage,
  readPurchaseReceipt,
  readPurchaseReceiptInbound,
  validReadbackID,
} from './purchaseReceiptEvidence.mjs'

const STOCK_PREPARATION_STEPS = new Set([
  'released_production_order:derives:production_preparation',
  'production_plan_adjustment:returns:production_preparation',
  'purchase_accepted:posts_fact:purchase_lot',
])

export function productionReadbackLabel(stepKey) {
  if (stepKey === 'effective_bom:creates_source:production_order' ||
      stepKey === 'released_production_order:posts_fact:wip_batch') return '核对生产单与工序'
  return STOCK_PREPARATION_STEPS.has(stepKey) ? '核对齐套与采购入库' : ''
}

async function resolveProductionOrder(reference, options) {
  const id = /^[1-9]\d*$/u.test(reference) ? Number(reference) : 0
  if (validReadbackID(id)) return { id }
  const orders = await listProductionOrderData({ keyword: reference, limit: 20 }, options)
  const { rows } = readEvidencePage(orders, 'production_orders', () => true)
  const exact = rows.filter((row) => row.order_no === reference)
  if (exact.length !== 1) throw new Error('未找到可唯一核对的生产单。请检查完整单号、ID 或账号权限。')
  return { id: exact[0].id, orderNo: reference }
}

async function readProductionOrderRecords({ id, orderNo }, options) {
  options?.signal?.throwIfAborted()
  const { production_order: order } = await getProductionOrderData(id, options)
  if (order?.id !== id || typeof order.order_no !== 'string' || !order.order_no.trim() ||
      (orderNo && order.order_no !== orderNo)) {
    throw new Error('返回的生产单与当前选择无法对应。')
  }
  if (!validReadbackID(order.version)) throw new Error('生产单版本待核对，请重新读取。')
  if (!Object.hasOwn(ProductionOrderStatus, order.status)) return { order }

  options?.signal?.throwIfAborted()
  const [preparationRead, wipRead] = await Promise.allSettled([
    order.status === ProductionOrderStatus.RELEASED ? getProductionOrderPreparation(id, options) : undefined,
    getProductionWip(id, options),
  ])
  const preparation = preparationRead.value
  const wip = wipRead.value
  const wipOrder = wip?.productionOrder
  const sameWipOrder = wipOrder?.order_no === order.order_no
  const preparationVersion = preparation?.order_version
  // Only the production order row version is comparable across these reads.
  if ((validReadbackID(preparationVersion) && preparationVersion !== order.version) ||
      (sameWipOrder && wipOrder.version !== order.version) ||
      [preparationRead.reason, wipRead.reason].some((error) => error?.code === RpcErrorCode.RESOURCE_VERSION_CONFLICT)) {
    return null
  }

  const matchedPreparation = preparationVersion === order.version ? preparation : undefined
  const matchedWip = sameWipOrder && wipOrder.status === order.status ? wip : undefined
  return {
    order,
    preparation: matchedPreparation,
    preparationError: preparation && !matchedPreparation ? new Error('物料齐套结果的生产单版本待核对。') : preparationRead.reason,
    wip: matchedWip,
    wipError: wip && !matchedWip ? new Error('在制批次返回的生产单与当前选择无法对应。') : wipRead.reason,
  }
}

export async function readProductionOrderReadback(reference, options) {
  const selection = await resolveProductionOrder(reference, options)
  const first = await readProductionOrderRecords(selection, options)
  if (first) return first
  const refreshed = await readProductionOrderRecords(selection, options)
  if (refreshed) return refreshed
  throw new Error('生产单在核对期间发生变更，请重新核对。')
}

const materialUnit = (materialID, unitID) => `${materialID}:${unitID}`

export function matchingInboundRows(preparationItems, inboundRows) {
  const required = new Map(preparationItems.map((row) => [materialUnit(row.material_id, row.unit_id), row]))
  return inboundRows.flatMap((row) => {
    const material = row.subject_type === 'MATERIAL' && required.get(materialUnit(row.subject_id, row.unit_id))
    return material ? [{ ...row, materialName: material.material_name, unitName: material.unit_name }] : []
  })
}

export async function readProductionSupplyReceipt(reference, preparation, options) {
  const receipt = await readPurchaseReceipt(reference, options)
  if (!receipt) throw new Error('未找到可唯一核对的收货单。请检查完整单号、ID 或账号权限。')
  const inbound = await readPurchaseReceiptInbound(receipt, options)
  return {
    receipt,
    rows: matchingInboundRows(preparation.items, inbound.rows),
    hasMore: inbound.total > inbound.rows.length,
  }
}
