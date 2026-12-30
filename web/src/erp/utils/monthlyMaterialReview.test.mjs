import assert from 'node:assert/strict'
import test from 'node:test'
import { productionWipFixture } from '../../../scripts/test/productionWipFixture.mjs'
import { compareMaterialVersions, validateMonthlyMaterialReview } from './monthlyMaterialReview.mjs'

function sample() {
  const data = productionWipFixture()
  data.production_order_items[0].bom_header_id = 12
  data.production_material_requirements = [data.material_requirements[0]]
  data.material_requirements_state = 'READY'
  data.material_review = [{ requirement_id: 21, returned_quantity: '0.000001', net_quantity: '59.999999', difference: '-0.000001', entries: [] }]
  return data
}

test('aggregate by order item, material and unit, retaining precision, parts and a pending judgement', () => {
  const data = sample()
  const req = data.production_material_requirements[0]
  data.production_order_items.push({ ...data.production_order_items[0], id: 12, line_no: 2 })
  data.production_material_requirements.push({ ...req, id: 22, bom_item_id: 14 }, { ...req, id: 23, production_order_item_id: 12 })
  data.material_review.push({ ...data.material_review[0], requirement_id: 22 }, { ...data.material_review[0], requirement_id: 23, difference: null })
  data.material_review.reverse()
  const [row, pending] = validateMonthlyMaterialReview(data, 7).materials
  assert.equal(row.parts.length, 2)
  assert.equal(row.standard, '120')
  assert.equal(row.net, '119.999998')
  assert.equal(row.delta.sign, '−')
  assert.equal(row.delta.amount, '0.000002')
  assert.equal(pending.delta, null)
})

test('reject incomplete, cross-order and inconsistent review responses', () => {
  for (const patch of [{ requirement_id: 99 }, { returned_quantity: '0' }, { difference: '0' }, { net_quantity: null }, { entries: [{}] }]) {
    const data = sample()
    Object.assign(data.material_review[0], patch)
    assert.throws(() => validateMonthlyMaterialReview(data, 7))
  }
  const missing = sample()
  missing.material_review = []
  assert.throws(() => validateMonthlyMaterialReview(missing, 7))
  assert.throws(() => validateMonthlyMaterialReview(sample(), 8))
  const unknown = { ...missing, material_requirements_state: 'NEEDS_REVIEW' }
  assert.deepEqual(validateMonthlyMaterialReview(unknown, 7).materials, [])
})

test('version review isolates products and keeps repeated positions and removed materials', () => {
  const [row] = validateMonthlyMaterialReview(sample(), 7).materials
  const item = { id: 13, bom_header_id: 12, material_id: 301, unit_id: 302, position: '耳朵', quantity: '0.5', loss_rate: '0' }
  const frozen = { id: 12, product_id: 101, items: [item] }
  const active = { id: 15, product_id: 101, status: 'ACTIVE', items: [{ ...item, bom_header_id: 15, id: 14 }, { ...item, bom_header_id: 15, id: 15 }] }
  assert.equal(compareMaterialVersions(row, frozen, active)[0].after.length, 2)
  assert.equal(compareMaterialVersions(row, frozen, { ...active, items: [{ ...item, bom_header_id: 15, material_id: 302 }] })[0].after.length, 0)
  assert.throws(() => compareMaterialVersions(row, frozen, { ...active, product_id: 100 }))
})

test('工单换料只比较同料同单位，原料仅用于验证冻结来源', () => {
  const data = sample()
  Object.assign(data.production_material_requirements[0], {
    original_material_id: 301, material_id: 401,
  })
  const [row] = validateMonthlyMaterialReview(data, 7).materials
  const original = { id: 13, bom_header_id: 12, material_id: 301, unit_id: 302, position: '身体', quantity: '0.5', loss_rate: '0' }
  const frozen = { id: 12, product_id: 101, status: 'ACTIVE', items: [original] }
  assert.deepEqual(compareMaterialVersions(row, frozen, frozen), [])
  const replacement = { ...original, id: 14, material_id: 401, quantity: '0.4' }
  frozen.items.push(replacement, { ...replacement, id: 15, unit_id: 999 })
  const [group] = compareMaterialVersions(row, frozen, frozen)
  assert.deepEqual(group.before, [replacement])
  assert.deepEqual(group.after, [replacement])
  assert.throws(() => compareMaterialVersions(row, { ...frozen, items: [replacement] }, frozen))
  assert.throws(() => compareMaterialVersions(row, frozen, { ...frozen, id: 99 }))
})
