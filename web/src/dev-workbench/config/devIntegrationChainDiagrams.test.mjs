import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { integrationOperations, integrationPageFlows, operationDiagram, operationSearch } from './devIntegrationOperations.mjs'
import { parseDevDocsDiagram } from '../components/devDocsDiagram.mjs'
import { readVisualizationGuideSection } from './devVisualization.mjs'
import { RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { buildIntegrationERD } from './devIntegrationArchitecture.mjs'
import { BUSINESS_CHAIN_GROUPS, DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { DEV_DEPLOYMENT_TOPOLOGY, DEV_SYSTEM_ARCHITECTURE_SOURCES, DEV_SYSTEM_ARCHITECTURE_SUMMARY } from './devSystemArchitecture.mjs'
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
  INTEGRATION_SYSTEM_VIEWS,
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
    if (reference.includes('.go#')) {
      const source = readFileSync(new URL(file, root), 'utf8')
      const names = [...source.matchAll(/^func (?:\(\w+ \*?(\w+)\) )?(\w+)\(/gmu)]
        .map(([, receiver, name]) => [receiver, name].filter(Boolean).join('.'))
      assert(names.includes(line), reference)
    }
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
    assert(!Object.hasOwn(diagram, 'purchaseLinks') && !Object.hasOwn(diagram, 'evidence'))
    for (const key of diagram.sourceInfo.sourceKeys) {
      assert(diagram.sourceInfo.description.includes(DEV_SYSTEM_ARCHITECTURE_SOURCES[key].label))
    }
    for (const node of diagram.nodes) {
      assert(node.detail && node.sourceKeys.length)
      assert(node.sourceKeys.every((key) => DEV_SYSTEM_ARCHITECTURE_SOURCES[key]?.label))
      assert(!Object.hasOwn(node, 'drilldown') && !Object.hasOwn(node, 'purchaseLinks'))
    }
  }
  const overview = diagrams.get('overview')
  assert.deepEqual(overview.nodes.map(({ key }) => key),
    DEV_SYSTEM_ARCHITECTURE_SUMMARY.nodes.map(({ id }) => id))
  assert.equal(overview.relations.some(({ from, to }) => [from, to].includes('workbench')), false)
  assert.deepEqual(overview.relations.map(({ from, to, label }) => ({ from, to, label })), DEV_SYSTEM_ARCHITECTURE_SUMMARY.edges)
  assert.deepEqual(overview.relations.filter(({ from }) => ['desktop', 'mobile', 'web'].includes(from))
    .map(({ from, to }) => [from, to]), [['desktop', 'web'], ['mobile', 'web'], ['web', 'application']])
  assert.deepEqual(diagrams.get('deployment').relations.map(({ from, to, label }) => ({ from, to, label })), DEV_DEPLOYMENT_TOPOLOGY.edges)
  const business = diagrams.get('business')
  assert.deepEqual(business.relations.filter(({ to }) => to === 'fact').map(({ from }) => from), ['inventory'])
  assert.equal(business.relations.find(({ from, to }) => from === 'process' && to === 'biz')?.kind, 'conditional')
})

test('双扩展分区独立，受控接入只到领域用例，控制台与 CLI 只读同源投影', () => {
  const diagram = buildIntegrationSystemDiagram('extensions')
  assert.equal(diagram.title, '六层业务内核、内外双扩展与同源投影')
  assert.deepEqual(diagram.groups.map(({ label }) => label),
    ['六层业务内核', '对内配置漏斗', '对外三档防腐接入', 'SSOT 双界面单向投影'])
  for (const node of diagram.nodes) {
    assert(node.sourceKeys.length && node.sourceKeys.every((key) => DEV_SYSTEM_ARCHITECTURE_SOURCES[key]))
    const groups = diagram.groups.filter(({ x, y, width, height }) =>
      node.x >= x && node.y >= y && node.x + node.width <= x + width && node.y + node.height <= y + height)
    assert.equal(groups.length, 1, node.key)
  }
  const from = (id) => diagram.relations.filter((edge) => edge.from === id).map(({ to }) => to)
  for (const id of ['partner', 'adapter', 'executor']) assert.deepEqual(from(id), ['gateway'])
  assert.deepEqual(from('gateway'), ['usecase'])
  assert.deepEqual(from('access'), ['runtime'])
  assert.deepEqual(from('runtime'), ['usecase'])
  assert.deepEqual(diagram.relations.filter(({ to }) => to === 'ledgers').map((edge) => edge.from), ['usecase'])
  assert.deepEqual(diagram.relations.filter(({ dashed }) => dashed).map(({ key }) => key),
    ['package>variant', 'package>access', 'variant>runtime'])
  assert.deepEqual(from('catalog'), ['docs', 'harness'])
  assert.deepEqual([...from('docs'), ...from('harness')], [])
})

test('外部接入的支持范围与架构文档一致，画布和导出都直接标明状态', () => {
  const architecture = readFileSync(new URL('docs/architecture/README.md', root), 'utf8')
  const section = readVisualizationGuideSection(architecture, 'six-layers')
  const { integration } = parseDevDocsDiagram(section.split('```erp-diagram')[1].split('```')[0])
  const diagram = buildIntegrationSystemDiagram('extensions')
  const svg = renderIntegrationArchitectureSvg(diagram)
  assert.equal(integration.paths.direct.state, 'existing')
  assert.equal(integration.paths.adapter.state, 'example')
  assert(integration.evidence.some(({ summary }) => summary.includes('外部执行待实施')))
  for (const [key, state] of [['partner', '已有'], ['adapter', '设计示例'], ['executor', '待实施']]) {
    const node = diagram.nodes.find((item) => item.key === key)
    assert(node.label.includes(state))
    assert(node.sourceKeys.includes('integration'))
    assert(svg.includes(node.label))
  }
})

test('采购血缘定位到实际办理步骤，生成草稿沿用正式条件，库存与财务结果仍指向事实', () => {
  const chain = DEV_FLOW_STATE_CATALOG.businessChains.find(({ key }) => key === PURCHASE_INTEGRATION_CHAIN)
  const { nodes } = buildIntegrationChainDiagram(PURCHASE_INTEGRATION_CHAIN, 'lineage', documents)
  const byKey = new Map(nodes.map((node) => [node.key, node]))
  for (const [key, action] of [['purchase_inbound', 'InventoryUsecase.PostPurchaseReceipt'],
    ['purchase_payable_draft', 'OperationalFactUsecase.CreatePayableFromPurchaseReceipt'],
    ['payable_posting', 'OperationalFactUsecase.PostFinanceFact']]) {
    const edge = chain.edges.find((item) => item.action === action)
    const node = byKey.get(key)
    assert.equal(node.step, edge.stepKey)
    assert.equal(node.chain, undefined)
    assert(node.detail.includes(edge.condition))
  }
  assert.match(byKey.get('purchase_payable_draft').detail, /缺价.*结算快照完整.*净额为正/u)
  for (const key of ['purchase_lot', 'purchase_payable']) assert.equal(byKey.get(key).chain, key)
})

test('系统架构只按层级和本图节点定位，旧问题地址不改变阅读方式', () => {
  const selection = (search) => resolveIntegrationSystemView(new URLSearchParams(search))
  assert.deepEqual(selection(''), { view: 'overview', node: '' })
  assert.deepEqual(selection('systemView=backend&systemNode=workflow'), { view: 'backend', node: '' })
  assert.deepEqual(selection('systemView=unknown&systemReading=questions'), { view: 'overview', node: '' })
  assert.deepEqual(selection('systemView=business&systemNode=workflow&systemReading=questions'), { view: 'business', node: 'workflow' })
  assert.deepEqual(selection('systemView=business&systemView=deployment&systemNode=workflow'), { view: 'overview', node: '' })
  assert.deepEqual(selection('systemView=business&systemNode=workflow&systemNode=fact'), { view: 'business', node: '' })
  assert.deepEqual(INTEGRATION_SYSTEM_VIEWS.map(({ value }) => value),
    ['overview', 'backend', 'business', 'extensions', 'deployment', 'delivery'])
  for (const { value: view } of INTEGRATION_SYSTEM_VIEWS) {
    for (const { key: node } of buildIntegrationSystemDiagram(view).nodes) {
      assert.deepEqual(selection({ systemView: view, systemNode: node }), { view, node })
    }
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
