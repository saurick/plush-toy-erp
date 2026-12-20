import { getProductionWipData } from '../../common/api/productionWipReadApi.mjs'
import { positiveSafeInteger, validateProductionWipAggregate } from './productionWipModel.mjs'

export { PRODUCTION_ORDER_STATUS_META } from './productionOrderModel.mjs'
export { PRODUCTION_WIP_STATUS_META, currentProductionWipOperation } from './productionWipModel.mjs'

export async function getProductionWip(productionOrderID, options = {}) {
  if (!positiveSafeInteger(productionOrderID)) {
    throw new Error('请选择有效的生产订单')
  }
  const data = await getProductionWipData(productionOrderID, options)
  return validateProductionWipAggregate(data, { productionOrderID })
}
