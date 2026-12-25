import assert from 'node:assert/strict'
import test from 'node:test'
import { assertDiagramSources, diagramSites, diagramSourceInventory } from './diagramGeometrySources.mjs'
import { inspectDrawing } from './diagramGeometryChecks.mjs'
import { centerSvgCaption } from '../../src/common/components/diagram/diagramBounds.mjs'
import { positionWireLabels, routeAroundCards } from '../../src/common/components/diagram/diagramRouting.mjs'
import { checkTopologies, topologyWire, DEFAULT_TOPOLOGY_COLUMNS } from '../../src/dev-workbench/config/devWorkbenchTopology.mjs'
import { infrastructureGraphs } from '../../src/dev-workbench/config/devInfrastructure.mjs'
import { DEV_DELIVERY_ROUTE } from '../../src/dev-workbench/config/devRoutes.mjs'

const sample = { id: 'edge', d: 'M0 20 H100', marker: [0, 8] }
function check(edge, nodes = []) {
  return inspectDrawing({ nodes, edges: [{ ...sample, ...edge }], labels: edge.label ? 1 : 0 }).map((e) => e.reason)
}

test('同级分列须有独立箭头落点，连线不得穿过卡片', () => {
  const root = [-20, 10, 0, 30]
  const card = [108, 10, 140, 30]
  const checkNodes = (...nodes) =>
    inspectDrawing({ nodes: [root, ...nodes], edges: [sample], labels: 0, fanOut: true }).map((issue) => issue.reason)
  assert.deepEqual(checkNodes(card), [])
  const duplicate = inspectDrawing({ nodes: [root, card], edges: [sample, sample], labels: 0, fanOut: true })
  assert.equal(duplicate[0].reason, 'duplicate branch target')
  assert.deepEqual(checkNodes([110, 10, 140, 30]), ['detached branch'])
  assert.deepEqual(checkNodes(card, [50, 10, 70, 30]), ['branch through node'])
  assert.deepEqual(checkNodes(card, [120, 10, 160, 30]), ['sibling overlap'])
})

test('微折、圆角微折和原路回折会阻断，跨越障碍必须保留转弯', () => {
  for (const d of [
    'M0 20H50V21H100', 'M0 20H40V23H80V20H100', 'M0 20H15V40H85V20H100', 'M0 20H65H60H100',
    'M0 20H48Q50 20 50 21Q50 22 52 22H100', 'M20 0V50H18V100', 'M0 20V21H100V22',
  ]) assert.deepEqual(check({ d }), ['dogleg'], d)
  assert.deepEqual(check({ d: 'M0 20H30V40H100' }), [])
  assert.deepEqual(check({ d: 'M0 20H30V24H100' }, [[48, 12, 55, 23]]), [])
})

test('连线标签按实际字框居中，换字体后不累积偏移，时序说明保留高度', () => {
  const position = { x: 46, y: 20 }
  let bearing = -0.5
  const text = {
    getAttribute: (name) => String(position[name]),
    setAttribute: (name, value) => { position[name] = Number(value) },
    getBBox: () => ({ x: position.x - 20 + bearing, y: position.y - 9, width: 40, height: 20 }),
  }
  centerSvgCaption(text, 46, 20)
  assert.deepEqual(position, { x: 46.5, y: 19 })
  centerSvgCaption(text, 46, 20)
  assert.deepEqual(position, { x: 46.5, y: 19 })
  bearing = 0.75
  centerSvgCaption(text, 46, 20)
  assert.deepEqual(position, { x: 45.25, y: 19 })
  position.y = 6
  centerSvgCaption(text, 50)
  assert.deepEqual(position, { x: 49.25, y: 6 })
})

test('箭头扣除后两侧等距，拒绝偏离、短间距、遗漏与遮挡', () => {
  const label = [26, 10, 66, 30]
  assert.deepEqual(check({ label }), [])
  assert.deepEqual(check({ d: 'M100 20H0', label: [34, 10, 74, 30] }), [])
  assert.deepEqual(check({ d: 'M20 0V100', label: [0, 36, 40, 56] }), [])
  for (const box of [[30, 10, 70, 30], [26, 11, 66, 31], [3, 10, 89, 30]]) {
    assert.deepEqual(check({ label: box }), ['spacing'])
  }
  assert.deepEqual(check({ label }, [[5, 5, 35, 30]]), ['wire through node', 'label on node'])
  assert.deepEqual(check({ label }, [[5, 5, 35, 15]]), ['label on node'])
  assert.deepEqual(inspectDrawing({ edges: [sample], nodes: [], labels: 1 }), [{ reason: 'unmatched label' }])
})

test('放不下时用引线，不允许旁注脱离原线或标签边缘', () => {
  const data = [{ key: 'a', d: sample.d, width: 102, height: 22, preferred: [50, 20], arrow: 8 }]
  const { label: [x, y], leader } = positionWireLabels(data, [], 300, 200).get('a')
  const label = [x - 51, y - 11, x + 51, y + 11]
  const edge = { label, leader, placement: 'callout' }
  assert.deepEqual(check(edge), [])
  assert.deepEqual(check({ ...edge, leader: null }), ['missing leader'])
  assert.deepEqual(check({ ...edge, leader: [40, 24, ...leader.slice(2)] }), ['detached leader'])
  assert.deepEqual(check({ ...edge, leader: [...leader.slice(0, 2), x, y] }), ['detached caption'])
})

function topologyDrawing({ nodes, columns = DEFAULT_TOPOLOGY_COLUMNS, edges }, vertical) {
  const cards = new Map(nodes.map((key, i) => {
    const column = i % columns
    const row = Math.floor(i / columns)
    return [key, { x: (vertical ? row : column) * 280, y: (vertical ? column : row) * 124, w: 200, h: 70 }]
  }))
  assert.equal(cards.size, nodes.length)
  const wires = edges.map(([from, to, text]) => {
    assert(from !== to && cards.has(from) && cards.has(to), `${from} → ${to}`)
    const { path, caption: { x, y } } = topologyWire(cards.get(from), cards.get(to), vertical)
    const half = [...text].length * 7
    return { id: `${from} → ${to}`, d: path, marker: [0, 8], label: [x - half, y - 9, x + half, y + 9] }
  })
  return {
    orthogonal: true,
    labels: edges.length,
    edges: wires,
    nodes: [...cards.values()].map(({ x, y, w, h }) => [x, y, x + w, y + h]),
  }
}

test('核对图和基础设施图从页面图源生成，横竖排都不得交叉、重合、穿字或穿卡片', () => {
  for (const [key, graph] of Object.entries({ ...checkTopologies, ...infrastructureGraphs })) {
    for (const vertical of [false, true]) {
      const issues = inspectDrawing(topologyDrawing(graph, vertical))
      assert.deepEqual(issues, [], `${key} ${vertical ? 'TB' : 'LR'} ${JSON.stringify(issues)}`)
    }
  }
})

test('客户配置跨到左下角时同时报出交叉和压住比对文字的两条关系', () => {
  const graph = checkTopologies[DEV_DELIVERY_ROUTE]
  const nodes = ['workspace', 'candidate', 'deployment', 'config', 'migration', 'tests', 'recovery']
  for (const vertical of [false, true]) {
    const issues = inspectDrawing(topologyDrawing({ ...graph, nodes }, vertical))
    for (const reason of ['wire crossing', 'wire through label']) {
      assert(issues.some((issue) => issue.reason === reason && issue.id === 'candidate → tests' && issue.details.peer === 'config → migration'))
    }
  }
})

test('固定走线检查同向和反向重合、穿节点与转角，复杂图的接续空隙不连成实线', () => {
  const checkPair = (d, nodes = []) => inspectDrawing({
    orthogonal: true, nodes, edges: [sample, { ...sample, id: 'other', d }], labels: 0,
  }).map(({ reason }) => reason)
  for (const d of ['M30 20H110', 'M110 20H30']) assert.deepEqual(checkPair(d), ['wire overlap'])
  assert.deepEqual(checkPair('M50 0V20H120'), ['wire crossing', 'wire overlap'])
  assert.deepEqual(checkPair('M50 0V14 M50 26V40'), [])
  assert.deepEqual(checkPair('M50 0V10', [[65, 10, 88, 30]]), ['wire through node'])
})

test('斜线和阶梯线穿卡片时绕开障碍，保留端点和已有安全路线', () => {
  const start = { x: 0, y: 0 }
  const end = { x: 180, y: 90 }
  const cards = [
    { left: 30, top: 5, right: 75, bottom: 65 },
    { left: 95, top: 30, right: 155, bottom: 100 },
  ]
  const nodes = cards.map(({ left, right, top, bottom }) => [left, top, right, bottom])
  const route = (points) => routeAroundCards(start, end, points.slice(1).map((p, i) => ({ start: points[i], end: p })), cards)
  for (const path of [[start, end], [start, { x: 60, y: 0 }, { x: 60, y: 90 }, end]]) {
    const points = route(path)
    assert.deepEqual([points[0], points.at(-1)], [start, end])
    assert.deepEqual(check({ d: `M${points.map(({ x, y }) => `${x} ${y}`).join(' L')}` }, nodes), [])
  }
  assert.equal(route([start, { x: 180, y: 0 }, end]), null)
  assert.equal(routeAroundCards(start, end, [{ start, end }], [{ left: 5, right: 40, top: 45, bottom: 80 }]), null)
})

test('项目关系实图静态检查两种方向、宽度与引用状态', async () => {
  const { projectCases } = await import('./diagramNativeInventory.mjs')
  const cases = projectCases()
  assert(cases.length > 0)
  for (const graph of cases) assert.deepEqual(inspectDrawing(graph), [], graph.key)
})

test('绘图入口与浏览器场景双向核对，别名、新增调用和失效登记都阻断', async () => {
  const { getScenarios } = await import('../styleL1.mjs')
  const names = new Set(getScenarios().map((scenario) => scenario.name))
  const sites = diagramSourceInventory()
  assertDiagramSources(names, sites)
  const addition = diagramSites('dev-workbench/components/NewGraph.jsx',
    "import { DiagramViewer as Chart } from '@/common/components/diagram/DiagramViewer.jsx'; <Chart notation='dependency' graph={graph} />")
  for (const source of [
    '<DiagramViewer renderer={Canvas} connectionLegend={legend} />',
    'React.createElement(DiagramViewer, { graph })',
    '<DiagramViewer graph={graph} notation={null} />',
    '<DiagramViewer notation="relations" />',
  ]) assert.throws(() => diagramSites('new.jsx', source), /记法/u)
  assert.throws(() => assertDiagramSources(names, [...sites, ...addition]), /缺少验证 NewGraph/u)
  assert.throws(() => assertDiagramSources(names, [...sites, sites[0]]), /缺少验证/u)
  assert.throws(() => assertDiagramSources(names, sites.slice(1)), /已经移除/u)
  names.delete('dev-diagram-geometry')
  assert.throws(() => assertDiagramSources(names, sites), /场景已失效/u)
})

test('未声明正交布局也阻断十字交叉、斜线、曲线和重合，按钮完整外框不得侵入卡片', () => {
  const inspect = (d) => inspectDrawing({
    nodes: [], labels: 0, edges: [sample, { ...sample, id: 'peer', d }],
  }).map(({ reason }) => reason)
  for (const d of ['M50 0 V40', 'M10 0 L90 40', 'M10 0 Q50 80 90 0', 'M10 0 C10 80 90 80 90 0']) {
    assert.deepEqual(inspect(d), ['wire crossing'])
  }
  assert.deepEqual(inspect('M90 20 H20'), ['wire overlap'])
  assert.deepEqual(inspect('M50 0 V14 M50 26 V40'), [])
  assert.throws(() => inspect('M50 0 A10 10 0 0 1 50 40'), /无法核对/u)
  const label = [26, 10, 66, 30]
  const graph = { nodes: [[70, 0, 110, 9]], edges: [{ ...sample, label }], labels: 1 }
  assert.deepEqual(inspectDrawing(graph), [])
  assert.deepEqual(inspectDrawing({ ...graph, controls: [{ id: '核对', box: [18, 4, 74, 36] }] }),
    [{ id: '核对', reason: 'control on node' }])
})

test('任务泳道图横纵布局保留登记的端点和顺序流，覆盖工程用料和全部审批出口', async () => {
  const { DEV_FLOW_STATE_CATALOG: catalog } = await import('../../src/dev-workbench/config/devFlowStateCatalog.mjs')
  const { materialApprovalFlow, processRoutes } = await import('../../src/dev-workbench/config/devTaskFlow.mjs')
  const { bpmnPathTypes } = await import('../../src/dev-workbench/config/devBpmn.mjs')
  const { taskLaneDiagram } = await import('../../src/dev-workbench/config/devTaskSwimlanes.mjs')
  const { connectionIndex } = await import('../../src/common/components/diagram/diagramConnections.mjs')
  const flow = materialApprovalFlow(catalog)
  const cases = [
    ...flow.paths.map((_, index) => ({ flow, index })),
    ...catalog.processDefinitions.flatMap(processRoutes).map((route) => ({ route, catalog })),
  ]
  for (const source of cases) {
    const horizontal = taskLaneDiagram(source, 'LR')
    const vertical = taskLaneDiagram(source, 'TB')
    const entries = (diagram) => diagram.edges.map(({ key, from, to, kind, label }) => [key, from, to, kind, label])
    assert.deepEqual(entries(horizontal), entries(vertical))
    assert.notDeepEqual(horizontal.edges.map(({ d }) => d), vertical.edges.map(({ d }) => d))
    for (const diagram of [horizontal, vertical]) {
      const index = connectionIndex({ ...diagram, notation: 'bpmn', pathTypes: bpmnPathTypes })
      assert.deepEqual(index.kinds, ['main'])
      assert.equal(index.groups.get('main').length, diagram.edges.length)
      assert.equal(index.paths.reduce((sum, [type]) => sum + index.groups.get(`path/${type}`).length, 0), diagram.edges.length)
      if (source.flow && source.index) {
        assert.equal(index.groups.get('path/return').length, 2)
        assert.deepEqual(index.groups.get('path/recovery').map((edge) => edge.key), ['revise>boss_review'])
      }
      const definition = source.route?.definition
      const splits = definition?.nodes.filter((node) => definition.edges.filter((edge) => edge.from === node.key).length > 1)
      assert.equal(index.byId.size, definition ? definition.edges.length + splits.length + 1 : 10)
      assert.equal(diagram.nodes.filter((node) => node.kind === 'end').length, definition?.nodes.filter((node) => node.type === 'end').length ?? 1)
      if (definition) {
        assert.deepEqual(diagram.nodes.filter((n) => n.selectable).map((n) => n.key), definition.nodes.map((n) => n.key))
        for (const edge of definition.edges) {
          const from = splits.some((n) => n.key === edge.from) ? `@split/${edge.from}` : edge.from
          const wire = diagram.edges.find((e) => e.from === from && e.to === edge.to)
          assert.equal(wire.label, edge.branchLabel)
          assert.equal(wire.tone !== 'idle', source.route.edges.includes(edge))
        }
      }
      for (const node of diagram.nodes) {
        assert(node.x > 0 && node.y > 0 && node.x < diagram.width && node.y < diagram.height)
      }
    }
  }
})
