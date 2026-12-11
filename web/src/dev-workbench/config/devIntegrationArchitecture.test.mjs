import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { buildIntegrationERD, INTEGRATION_LINEAGE, INTEGRATION_SEQUENCE, resolveIntegrationLineageNode } from './devIntegrationArchitecture.mjs'
import { renderIntegrationArchitectureSvg } from './devIntegrationArchitectureSvg.mjs'

const repository = new URL('../../../../', import.meta.url)
const end = (file) => new URL(file, repository)
const dictionary = Object.fromEntries(['销售与采购.md', '库存与质检.md', '出货与财务.md'].map((file) => {
  const key = `server/docs/database/${file}`
  return [key, readFileSync(end(key), 'utf8')]
}))

test('purchase request diagram presents eight real contract steps and distinguishes the two posting outcomes', () => {
  const { lanes, messages, outcomes, activation } = INTEGRATION_SEQUENCE
  assert.equal(lanes.length, 4)
  assert.deepEqual(messages.map(({ number }) => number), [1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual(messages.filter(({ returned }) => returned).map(({ number }) => number), [4, 6, 7, 8])
  assert.equal(messages[0].rpc, 'purchase.post_purchase_receipt')
  assert.match(messages[0].label, /入库单 ID/u)
  assert.match(messages[4].detail, /实.*收货数量/u)
  assert(activation.y < messages[2].y && activation.end > messages[5].y)
  const markup = renderIntegrationArchitectureSvg(INTEGRATION_SEQUENCE)
  for (const outcome of outcomes) assert(markup.includes(outcome.copy))
  assert.doesNotMatch(markup, /posting_ref|幂等记录/u)
})

test('purchase ERD reads field types, key roles and card joins from generated schema documentation', () => {
  const diagram = buildIntegrationERD(dictionary)
  assert(diagram)
  assert.equal(diagram.nodes.length, 8)
  const order = diagram.nodes.find(({ key }) => key === 'purchase_order_items')
  const receipt = diagram.nodes.find(({ key }) => key === 'purchase_receipt_items')
  assert(order.visibleFields.find(({ name }) => name === 'id').primary)
  assert.equal(order.visibleFields.find(({ name }) => name === 'purchased_quantity').type, 'numeric(20,6)')
  assert(!order.visibleFields.find(({ name }) => name === 'purchase_order_id').nullable)
  const source = receipt.visibleFields.find(({ name }) => name === 'purchase_order_item_id')
  assert.equal(source.foreign.parent, 'purchase_order_items')
  assert.equal(source.nullable, true)
  assert.deepEqual(diagram.relations.filter(({ dashed }) => dashed).map(({ from, to }) => [from, to]), [['purchase_receipts', 'finance_facts']])
  const reversal = diagram.relations.find(({ key }) => key === 'inventory_txns.reversal_of_txn_id')
  assert.equal(reversal.from, reversal.to)
  assert.equal(reversal.label, '0..1 : 0..1')
  assert(reversal.route.length > 3)
  const vertical = diagram.layouts.TB
  const verticalReversal = vertical.relations.find(({ key }) => key === reversal.key)
  assert.deepEqual(vertical.nodes.map(({ key, visibleFields }) => [key, visibleFields]),
    diagram.nodes.map(({ key, visibleFields }) => [key, visibleFields]))
  assert.deepEqual(vertical.relations.map(({ key, label, from, to, dashed }) => [key, label, from, to, dashed]),
    diagram.relations.map(({ key, label, from, to, dashed }) => [key, label, from, to, dashed]))
  assert(verticalReversal.route.length > 3)
  assert(verticalReversal.route.flat().every(Number.isFinite))
  assert(diagram.relations.every(({ route }) => route))
  assert.equal(buildIntegrationERD({}), null)
  const markup = renderIntegrationArchitectureSvg(diagram)
  assert.match(markup, /PK id : int/u)
  assert.match(markup, /FK purchase_order_item_id : int\?/u)
  assert.match(markup, /数据库约束以迁移和实库为准/u)
  const renderedKeys = [...markup.matchAll(/data-architecture-relation="([^"]+)"/gu)].map(([, key]) => key).sort()
  assert.deepEqual(renderedKeys, diagram.relations.map(({ key }) => key).sort())
})

test('an additional documented link between visible entities requires a canvas route', () => {
  const name = 'server/docs/database/库存与质检.md'
  const newRelationship = '| `test_quality_source` | `source_id` | [`public.inventory_lots`](库存与质检.md#table-inventory-lots) `id` | — | `NO ACTION` |\n'
  const source = dictionary[name].replace('| `quality_inspections_inventory_lots_quality_inspections`', `${newRelationship}| \`quality_inspections_inventory_lots_quality_inspections\``)
  assert(source.includes(newRelationship))
  assert.equal(buildIntegrationERD({ ...dictionary, [name]: source }), null)
})

test('purchase lineage keeps independent stock and finance readbacks and links to declared sources', () => {
  const { nodes, groups, relations } = INTEGRATION_LINEAGE
  assert.deepEqual(groups.map(({ label }) => label), ['单据与检查结果', '领域动作与事实', '读取结果'])
  assert.equal(nodes.length, 9)
  const byKey = new Map(nodes.map((node) => [node.key, node]))
  assert(relations.every(({ from, to }) => byKey.has(from) && byKey.has(to)))
  assert.equal(byKey.get('inventory_read').rpc, 'inventory.list_inventory_balances')
  assert.equal(byKey.get('payable_posting').rpc, 'operational_fact.post_finance_fact')
  assert.equal(byKey.get('purchase_payable').rpc, 'operational_fact.get_finance_fact')
  assert(relations.some(({ from, to, dashed }) => from === 'purchase_quality' && to === 'purchase_payable_draft' && dashed))
  assert.equal(resolveIntegrationLineageNode('purchase_accepted'), 'purchase_inbound')
  assert.equal(resolveIntegrationLineageNode('purchase_lot'), 'purchase_lot')
  assert.equal(resolveIntegrationLineageNode('purchase_approval'), 'purchase_order')
  assert(!nodes.some(({ key }) => key.startsWith('purchase_approval')))
  const vertical = INTEGRATION_LINEAGE.layouts.TB
  assert.deepEqual(vertical.groups.map(({ label }) => label), groups.map(({ label }) => label))
  for (const [index, group] of vertical.groups.entries()) {
    if (index > 0) assert(group.y >= vertical.groups[index - 1].y + vertical.groups[index - 1].height)
    for (const node of vertical.nodes.filter(({ group: key }) => key === group.key)) {
      assert(node.x >= group.x && node.x + node.width <= group.x + group.width)
      assert(node.y >= group.y && node.y + node.height <= group.y + group.height)
    }
  }
  assert.deepEqual(vertical.relations.map(({ key, dashed }) => [key, dashed]),
    relations.map(({ key, dashed }) => [key, dashed]))
  assert.equal(INTEGRATION_SEQUENCE.layouts, undefined)
  for (const entry of [...nodes, ...relations, ...INTEGRATION_SEQUENCE.messages]) {
    assert(entry.sources.length)
    for (const file of entry.sources) assert(existsSync(end(file.split('#')[0])), file)
  }
})
