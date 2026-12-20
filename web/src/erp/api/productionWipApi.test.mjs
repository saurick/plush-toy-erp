import assert from 'node:assert/strict'

import test from 'node:test'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'

const readSource = readFileSync(new URL('../../common/api/productionWipReadApi.mjs', import.meta.url), 'utf8')
const adapter = readFileSync(new URL('../utils/productionReadback.mjs', import.meta.url), 'utf8')
const source = readFileSync(
  new URL('./productionWipApi.mjs', import.meta.url),
  'utf8'
)

test('production WIP API uses one canonical domain and the two approved methods', () => {
  assert.match(source, /url:\s*'production_wip'/u)
  assert.match(readSource, /url:\s*'production_wip'/u)
  assert.match(readSource, /'get_production_wip'/u)
  assert.match(source, /'execute_production_wip_action'/u)
  assert.doesNotMatch(readSource, /execute_production_wip_action|prepare_production_outsourcing_order/u)
  assert.doesNotMatch(source, /create_production_wip|update_production_wip/u)
  assert.doesNotMatch(source, /initialize_production_wip/u)
})

test('production WIP API validates every response against the selected production order', () => {
  assert.match(source, /validateProductionWipAggregate/u)
  assert.match(adapter, /positiveSafeInteger\(productionOrderID\)/u)
  assert.match(adapter, /getProductionWipData\(productionOrderID, options\)/u)
  assert.match(adapter, /validateProductionWipAggregate\(data, \{ productionOrderID \}\)/u)
  assert.match(source, /productionOrderID:\s*params\.production_order_id/u)
  assert.match(source, /buildProductionWipActionParams\(action, values\)/u)
})
