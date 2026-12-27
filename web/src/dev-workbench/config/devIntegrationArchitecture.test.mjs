import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { buildIntegrationERD, INTEGRATION_SEQUENCE, layoutRequestSequence, resolveIntegrationLineageNode } from './devIntegrationArchitecture.mjs'
import { integrationOperations, operationDiagram } from './devIntegrationOperations.mjs'
import { integrationLabelWidth } from './devIntegrationDiagramLayout.mjs'
import { buildIntegrationChainDiagram, PURCHASE_INTEGRATION_CHAIN } from './devIntegrationChainDiagrams.mjs'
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
  assert.match(markup, /<desc>消息交互 · /u)
  assert.doesNotMatch(markup, /推进流|数据与账据流/u)
  for (const outcome of outcomes) assert(markup.includes(outcome.copy))
  assert.doesNotMatch(markup, /posting_ref|幂等记录/u)
})

test('目录分栏与业务链路同源，紧凑时序完整保留消息、事务与结果', () => {
  for (const operation of integrationOperations) {
    const original = operationDiagram(operation)
    const compact = layoutRequestSequence(original, true)
    assert.deepEqual(layoutRequestSequence(compact), original)
    assert(compact.width < original.width)
    assert(compact.activation.y < compact.messages[2].y && compact.activation.end > compact.messages[5].y)
    assert(compact.lifeEnd > compact.messages.at(-1).y && compact.lifeEnd < compact.height)
    for (const lane of compact.lanes) assert(integrationLabelWidth(lane.label) <= compact.laneWidth - 12, lane.label)
    for (const { number, label, from, to } of compact.messages) {
      const span = Math.abs(compact.lanes[from].x - compact.lanes[to].x)
      assert(integrationLabelWidth(`${number} ${label}`) <= span - 12, label)
    }
    const svg = renderIntegrationArchitectureSvg(compact)
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/u)
    for (const outcome of compact.outcomes) {
      assert(outcome.x > compact.lanes.at(-1).x && outcome.x + 134 <= compact.width)
      assert(svg.includes(outcome.copy))
    }
  }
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
  assert.match(markup, /<desc>实体关系 · /u)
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
  const lineage = buildIntegrationChainDiagram(PURCHASE_INTEGRATION_CHAIN, 'lineage', dictionary)
  const { nodes, relations } = lineage
  assert.equal(nodes.length, 9)
  assert.equal(relations.length, 10)
  for (const { groups } of Object.values(lineage.layouts)) {
    assert.deepEqual(groups.map(({ label }) => label), ['单据与检查结果', '领域动作与事实', '读取结果'])
  }
  const byKey = new Map(nodes.map((node) => [node.key, node]))
  assert(relations.every(({ from, to }) => byKey.has(from) && byKey.has(to)))
  assert.equal(byKey.get('inventory_read').rpc, 'inventory.list_inventory_balances')
  assert.equal(byKey.get('payable_posting').rpc, 'operational_fact.post_finance_fact')
  assert.equal(byKey.get('purchase_payable').rpc, 'operational_fact.get_finance_fact')
  const edges = new Map(relations.map((relation) => [relation.key, relation]))
  for (const key of ['purchase_quality:purchase_inbound', 'purchase_receipt:purchase_payable_draft',
    'purchase_quality:purchase_payable_draft', 'purchase_inbound:purchase_payable_draft']) {
    assert.equal(edges.get(key).dashed, true, key)
  }
  for (const key of ['purchase_inbound:purchase_lot', 'purchase_lot:inventory_read',
    'purchase_payable_draft:payable_posting', 'payable_posting:purchase_payable']) {
    assert(!edges.get(key).dashed, key)
  }
  assert.equal(resolveIntegrationLineageNode('purchase_accepted'), 'purchase_inbound')
  assert.equal(resolveIntegrationLineageNode('purchase_lot'), 'purchase_lot')
  assert.equal(resolveIntegrationLineageNode('purchase_approval'), 'purchase_order')
  assert(!nodes.some(({ key }) => key.startsWith('purchase_approval')))
  const vertical = lineage.layouts.TB
  assert.deepEqual(vertical.nodes.map(({ key }) => key), nodes.map(({ key }) => key))
  assert.deepEqual(vertical.relations.map(({ key, dashed }) => [key, dashed]),
    relations.map(({ key, dashed }) => [key, dashed]))
  assert.equal(INTEGRATION_SEQUENCE.layouts, undefined)
  const svg = renderIntegrationArchitectureSvg(lineage)
  assert.match(svg, /拒收处置完成/u)
  assert.match(svg, /<desc>数据与账据流 · /u)
  for (const entry of [...nodes, ...relations, ...INTEGRATION_SEQUENCE.messages]) {
    assert(entry.sources.length)
    for (const file of entry.sources) assert(existsSync(end(file.split('#')[0])), file)
  }
})
