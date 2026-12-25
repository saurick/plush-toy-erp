import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { integrationOperations, integrationPageFlows, operationDiagram, operationSearch } from './devIntegrationOperations.mjs'
import { RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { buildIntegrationERD } from './devIntegrationArchitecture.mjs'
import { BUSINESS_CHAIN_GROUPS, DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { DEV_DEPLOYMENT_TOPOLOGY, DEV_SYSTEM_ARCHITECTURE_SUMMARY } from './devSystemArchitecture.mjs'
import { renderIntegrationArchitectureSvg } from './devIntegrationArchitectureSvg.mjs'
import { integrationLabelWidth, preferredIntegrationDirection } from './devIntegrationDiagramLayout.mjs'
import {
  buildIntegrationChainDiagram,
  integrationChainPatch,
  PURCHASE_INTEGRATION_CHAIN,
  resolveIntegrationArchitecture,
} from './devIntegrationChainDiagrams.mjs'
import {
  buildIntegrationSystemDiagram,
  INTEGRATION_SYSTEM_QUESTIONS,
  INTEGRATION_SYSTEM_VIEWS,
  integrationSystemHref,
  resolveIntegrationSystemView,
} from './devIntegrationSystemViews.mjs'

const root = new URL('../../../../', import.meta.url)
const dictionary = new URL('server/docs/database/', root)
const documents = Object.fromEntries(readdirSync(dictionary).filter((file) => file.endsWith('.md')).map((file) => [
  `server/docs/database/${file}`, readFileSync(new URL(file, dictionary), 'utf8'),
]))

test('切换链路保留图形，时序只使用目标操作，无时序才回到来源图', () => {
  for (const from of ['entities', 'lineage']) {
    for (const graph of [from, 'sequence']) {
      const params = new URLSearchParams({
        architecture: graph,
        chain: 'delivery_to_settlement',
        sequenceFrom: from,
        operation: 'operational_fact.create_receivable_from_shipment',
        table: 'old',
        locate: 'table',
        lineage: 'old',
      })
      for (const { key } of DEV_FLOW_STATE_CATALOG.businessChains) {
        if (key === 'delivery_to_settlement') continue
        const op = graph === 'sequence' && integrationOperations.find((item) => item.chain === key)
        const patch = integrationChainPatch(params, key)
        assert.deepEqual(patch, {
          chain: key,
          architecture: op ? 'sequence' : from,
          sequenceFrom: op ? from : '',
          operation: op ? op.rpc : '',
          table: '',
          locate: '',
          lineage: '',
        })
        const resolved = resolveIntegrationArchitecture(new URLSearchParams(patch))
        assert.equal(resolved.graph, patch.architecture)
        assert.equal(resolved.operation?.rpc || '', patch.operation)
      }
    }
  }
})

function checkReferences(references) {
  assert(references.length)
  for (const reference of references) {
    const [file, line] = reference.split(/[:#]/u)
    assert(existsSync(new URL(file, root)), reference)
    if (/^\d+$/u.test(line)) {
      assert(Number(line) > 0 && Number(line) <= readFileSync(new URL(file, root), 'utf8').split('\n').length, reference)
    }
  }
}

test('the architecture route exposes all eleven registered chains and keeps explicit purchase links', () => {
  const keys = BUSINESS_CHAIN_GROUPS.flatMap(({ options }) => options.map(({ value }) => value))
  assert.deepEqual(new Set(keys), new Set(DEV_FLOW_STATE_CATALOG.businessChains.map(({ key }) => key)))
  assert.equal(keys.length, 11)
  const selection = (search) => resolveIntegrationArchitecture(new URLSearchParams(search))
  assert.equal(keys[0], 'sales_to_production')
  assert.deepEqual(selection(''), { tab: 'chains', chain: keys[0], graph: 'entities' })
  assert.deepEqual(selection('architecture=lineage&chain=invalid'), { tab: 'chains', chain: keys[0], graph: 'lineage' })
  assert.deepEqual(selection('architecture=lineage'), { tab: 'chains', chain: keys[0], graph: 'lineage' })
  assert.deepEqual(selection('architecture=lineage&chain=purchase_to_inventory'), { tab: 'chains', chain: PURCHASE_INTEGRATION_CHAIN, graph: 'lineage' })
  assert.deepEqual(selection('architecture=lineage&lineage=purchase_accepted'), { tab: 'chains', chain: PURCHASE_INTEGRATION_CHAIN, graph: 'lineage' })
  assert.deepEqual(selection('architecture=entities&table=finance_facts'), { tab: 'chains', chain: PURCHASE_INTEGRATION_CHAIN, graph: 'entities' })
  assert.equal(selection('architecture=lineage&lineage=unknown').chain, keys[0])
  assert.equal(selection('architecture=entities&table=unknown').chain, keys[0])
  assert.equal(selection('architecture=lineage&chain=sales_to_production&lineage=purchase_order').chain, keys[0])
  assert.deepEqual(selection('architecture=sequence'), { tab: 'chains', chain: PURCHASE_INTEGRATION_CHAIN, graph: 'sequence', operation: integrationOperations[0] })
  assert.deepEqual(selection('architecture=sequence&chain=production_to_inventory&operation=purchase.post_purchase_receipt'), {
    tab: 'chains', chain: 'production_to_inventory', graph: 'entities',
  })
  assert.deepEqual(selection('architectureTab=system&architecture=lineage&chain=production_to_inventory'), {
    tab: 'system', chain: 'production_to_inventory', graph: 'lineage',
  })
})

test('system architecture views keep the registered overview, topology, and business boundaries', () => {
  const diagrams = new Map(INTEGRATION_SYSTEM_VIEWS.map(({ value }) => [value, buildIntegrationSystemDiagram(value)]))
  for (const diagram of diagrams.values()) {
    const ids = new Set(diagram.nodes.map(({ key }) => key))
    assert.equal(ids.size, diagram.nodes.length)
    assert(diagram.relations.every(({ from, to }) => ids.has(from) && ids.has(to)))
    checkReferences(diagram.sourceInfo.references)
    const svg = renderIntegrationArchitectureSvg(diagram)
    assert.doesNotMatch(svg, /NaN|Infinity|undefined/u)
    for (const node of diagram.nodes) {
      if (node.drilldown) {
        assert(diagrams.get(node.drilldown.view).nodes.some(({ key }) => key === node.drilldown.node))
      }
    }
  }
  const overview = diagrams.get('overview')
  assert.deepEqual(overview.nodes.filter(({ key }) => key !== 'web').map(({ key }) => key),
    DEV_SYSTEM_ARCHITECTURE_SUMMARY.nodes.map(({ id }) => id))
  assert.equal(overview.relations.some(({ from, to }) => [from, to].includes('workbench')), false)
  assert(overview.relations.some(({ from, to }) => from === 'web' && to === 'application'))
  assert.deepEqual(diagrams.get('deployment').relations.map(({ from, to, label }) => ({ from, to, label })), DEV_DEPLOYMENT_TOPOLOGY.edges)
  const business = diagrams.get('business')
  assert.deepEqual(business.relations.filter(({ to }) => to === 'fact').map(({ from }) => from), ['inventory'])
  assert.equal(business.relations.find(({ from, to }) => from === 'process' && to === 'biz')?.kind, 'conditional')
})

test('architecture questions deep-link to the same graph nodes and validate view-scoped selection', () => {
  const selection = (search) => resolveIntegrationSystemView(new URLSearchParams(search))
  assert.deepEqual(selection(''), { view: 'overview', reading: 'layers', node: '' })
  assert.deepEqual(selection('systemView=backend&systemNode=workflow'), { view: 'backend', reading: 'layers', node: '' })
  assert.deepEqual(selection('systemView=unknown&systemReading=questions&systemReading=layers'), {
    view: 'overview', reading: 'layers', node: '',
  })
  for (const question of INTEGRATION_SYSTEM_QUESTIONS) {
    const href = new URL(integrationSystemHref('systemReading=questions&systemNode=invalid', question), 'http://localhost')
    assert.equal(href.pathname, '/__dev/integration')
    assert.equal(href.searchParams.get('architectureTab'), 'system')
    assert.deepEqual(resolveIntegrationSystemView(href.searchParams), {
      view: question.view, reading: 'questions', node: question.node,
    })
  }
})

for (const chain of DEV_FLOW_STATE_CATALOG.businessChains.filter(({ key }) => key !== PURCHASE_INTEGRATION_CHAIN)) {
  test(`${chain.key} ERD and lineage resolve real source fields and all registered steps`, () => {
    const entities = buildIntegrationChainDiagram(chain.key, 'entities', documents)
    const lineage = buildIntegrationChainDiagram(chain.key, 'lineage', documents)
    assert(entities.nodes.length > 2)
    assert(entities.relations.some(({ dashed }) => !dashed))
    assert(entities.relations.some(({ dashed }) => dashed))
    assert.deepEqual(lineage.nodes.map(({ key, label }) => [key, label]), chain.nodes.map(({ key, label }) => [key, label]))
    assert.deepEqual(lineage.relations.map(({ fullLabel }) => fullLabel), chain.edges.map(({ label }) => label))
    assert.deepEqual(lineage.relations.map(({ key }) => key), chain.edges.map(({ key }) => key))
    for (const diagram of [entities, lineage]) {
      checkReferences(diagram.sourceInfo.references)
      assert.deepEqual(Object.keys(diagram.layouts), ['LR', 'TB'])
      for (const geometry of Object.values(diagram.layouts)) {
        const nodes = new Set(geometry.nodes.map(({ key }) => key))
        assert.deepEqual([...nodes], diagram.nodes.map(({ key }) => key))
        assert.deepEqual(geometry.relations.map(({ key, from, to, label, dashed }) => [key, from, to, label, dashed]),
          diagram.relations.map(({ key, from, to, label, dashed }) => [key, from, to, label, dashed]))
        for (const node of geometry.nodes) {
          checkReferences(node.sources)
          assert(node.x >= 0 && node.y >= 0)
          assert(node.x + node.width <= geometry.width && node.y + node.height <= geometry.height)
          assert((node.visibleFields || node.fieldGroups).length)
        }
        for (const relation of geometry.relations) {
          assert(nodes.has(relation.from) && nodes.has(relation.to))
          assert(relation.route.length >= 3)
          assert(relation.route.flat().every(Number.isFinite))
          checkReferences(relation.sources)
        }
      }
    }
  })
}

test('lineage stages keep every card and arrow in bounds in both directions', () => {
  for (const { key } of DEV_FLOW_STATE_CATALOG.businessChains) {
    const diagram = buildIntegrationChainDiagram(key, 'lineage', documents)
    for (const [direction, layout] of Object.entries(diagram.layouts)) {
      const { nodes, groups, relations, width, height } = layout
      const axis = direction === 'LR' ? 'x' : 'y'
      const extent = direction === 'LR' ? 'width' : 'height'
      assert(groups.length >= 2, key)
      for (const [index, group] of groups.entries()) {
        if (index) assert(groups[index - 1][axis] + groups[index - 1][extent] < group[axis], group.label)
        assert(nodes.some((node) => node.group === group.key), group.label)
      }
      for (const node of nodes) {
        const group = groups.find((stage) => stage.key === node.group)
        assert(group && node.x >= group.x && node.y >= group.y + 28, node.key)
        assert(node.x + node.width <= group.x + group.width && node.y + node.height <= group.y + group.height, node.key)
        assert(integrationLabelWidth(node.label) <= node.width - 20, node.label)
      }
      for (const { route, from, to } of relations) {
        const points = route.slice(0, -1)
        assert(points.every(([x, y]) => x >= 0 && x <= width && y >= 0 && y <= height), key)
        for (const [id, [x, y]] of [[from, points[0]], [to, points.at(-1)]]) {
          const card = nodes.find((node) => node.key === id)
          assert(x >= card.x && x <= card.x + card.width && y >= card.y && y <= card.y + card.height, id)
          assert(x === card.x || x === card.x + card.width || y === card.y || y === card.y + card.height, id)
        }
      }
      const svg = renderIntegrationArchitectureSvg({ ...diagram, ...layout })
      assert.doesNotMatch(svg, /NaN|Infinity|undefined/u)
      assert.equal(svg.match(/data-architecture-group=/gu).length, groups.length)
    }
  }
})

test('sales lineage fits a wide canvas left to right and can choose a taller layout on narrow screens', () => {
  const { layouts } = buildIntegrationChainDiagram('sales_to_production', 'lineage', documents)
  assert.equal(preferredIntegrationDirection(layouts, 1674, 594), 'LR')
  assert.equal(preferredIntegrationDirection(layouts, 1032, 424), 'LR')
  assert.equal(preferredIntegrationDirection(layouts, 340, 360), 'TB')
  for (const [direction, layout] of Object.entries(layouts)) {
    const order = layout.nodes.find(({ key }) => key === 'sales_order')
    const acceptance = layout.nodes.find(({ key }) => key === 'sales_acceptance')
    const axis = direction === 'LR' ? 'x' : 'y'
    assert(order[axis] < acceptance[axis])
  }
})

test('key operations resolve the exact method, diagram, entity and lineage without reusing another chain', () => {
  assert.equal(integrationOperations.length, 10)
  assert.equal(new Set(integrationOperations.map(({ rpc }) => rpc)).size, integrationOperations.length)
  for (const op of integrationOperations) {
    const route = new URLSearchParams(operationSearch(op))
    assert.equal(resolveIntegrationArchitecture(route).operation, op)
    route.append('operation', op.rpc)
    assert.equal(resolveIntegrationArchitecture(route).graph, 'entities')
    const lineage = buildIntegrationChainDiagram(op.chain, 'lineage', documents)
    const erd = op.chain === PURCHASE_INTEGRATION_CHAIN ? buildIntegrationERD(documents) : buildIntegrationChainDiagram(op.chain, 'entities', documents)
    assert(lineage.nodes.some((node) => node.key === op.node), op.node)
    for (const name of [...op.read, ...op.write]) assert(erd.nodes.some((node) => node.key === name), name)
    const diagram = operationDiagram(op)
    assert.equal(diagram.messages[0].rpc, op.rpc)
    assert.equal(diagram.messages.length, 8)
    for (const msg of diagram.messages) {
      checkReferences(msg.sources)
      if (msg.rpc) {
        const [domain, method] = msg.rpc.split('.')
        assert(Object.values(RpcMethod[domain]).includes(method), msg.rpc)
      }
    }
    const markup = renderIntegrationArchitectureSvg(diagram)
    assert.doesNotMatch(markup, /NaN|undefined|Infinity/u)
    for (const outcome of diagram.outcomes) assert(markup.includes(outcome.copy))
    const flows = integrationPageFlows(op.rpc.split('.')[1])
    assert(flows.length && flows.every((flow) => flow.from && flow.to), op.rpc)
  }
  assert.deepEqual(integrationPageFlows('get_sales_order'), [])
  for (const query of ['chain=bad', 'chain=inventory_adjustment&chain=delivery_to_settlement', 'architecture=lineage']) {
    assert.equal(resolveIntegrationArchitecture(new URLSearchParams(`architecture=sequence&${query}`)).graph, 'entities')
  }
  assert.equal(resolveIntegrationArchitecture(new URLSearchParams('chain=production_exception&architecture=sequence')).graph, 'entities')
})
