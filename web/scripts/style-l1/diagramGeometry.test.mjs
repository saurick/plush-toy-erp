import assert from 'node:assert/strict'
import test from 'node:test'
import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'
import selectorParser from 'postcss-selector-parser'
import { selectionLayoutChanges } from './diagramSelectionStyles.mjs'
import { assertDiagramSources, diagramSites, diagramSourceInventory } from './diagramGeometrySources.mjs'
import { resolveDiagramNotation } from '../../src/common/components/diagram/diagramNotation.mjs'
import { bpmnPathTypes, connectionIndex, connectionType, viewerConnectionLegend } from '../../src/common/components/diagram/diagramConnections.mjs'
import { CHAIN_DISPLAY_OPTIONS } from '../../src/dev-workbench/config/devBusinessChainDesignView.mjs'
import { businessChainDrawing, singleChainDrawing } from '../../src/dev-workbench/config/devBusinessChainNotation.mjs'
import { chainMark } from '../../src/dev-workbench/config/devChainSymbols.mjs'
import { buildBusinessChainDesignLibrary, emptyBusinessChainDraft } from '../../src/dev-workbench/config/devBusinessChainDesign.mjs'
import { projectBusinessChainMap, showBusinessChainWhole } from '../../src/dev-workbench/config/devBusinessChainMap.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { sharedTargetLayout } from '../../src/common/components/diagram/sharedTargetLayout.mjs'
import { buildPermissionRelationshipModel } from '../../src/dev-workbench/config/devPermissionRelationshipGraph.mjs'
import { inspectDrawing } from './diagramGeometryChecks.mjs'
import { centerSvgCaption } from '../../src/common/components/diagram/diagramBounds.mjs'
import { positionWireLabels, routeAroundCards } from '../../src/common/components/diagram/diagramRouting.mjs'
import { checkTopologies, topologyWire, DEFAULT_TOPOLOGY_COLUMNS } from '../../src/dev-workbench/config/devWorkbenchTopology.mjs'
import { infrastructureGraphs } from '../../src/dev-workbench/config/devInfrastructure.mjs'
import { DEV_DELIVERY_ROUTE } from '../../src/dev-workbench/config/devRoutes.mjs'

import { contractGraph } from '../../src/dev-workbench/config/devContractGraph.mjs'

test('图形选择和分支加载不能靠改轨道或节点尺寸切换状态', () => {
  const changes = (css) => {
    const issues = []
    postcss.parse(css).walkRules((rule) => {
      if (!/:(?:has|where|is)\(|aria-|data-/u.test(rule.selector)) return
      for (const decl of selectionLayoutChanges(rule, selectorParser().astSync(rule.selector))) {
        issues.push([decl.source.start.line, rule.selector, decl.prop])
      }
    })
    return issues
  }
  for (const css of [
    '.tree:not(:has([data-map-branch="process"])) { grid-template-columns: 1fr 1fr }',
    '.tree:where(:has([data-map-node])) { grid-template-areas: "root group" }',
    '[data-map-active=true] { padding: 8px }',
    '[data-graph-node]:is([aria-pressed=true]) { border: 2px solid }',
    '.erp-chart__node[data-selected] { transform: scale(1.1) }',
  ]) assert.equal(changes(css).length, 1, css)
  assert.deepEqual(changes('.tree[data-layout=wide] { grid: auto / 1fr 2fr } [data-map-active=true] { border-color: blue } .field:has(input) { gap: 8px }'), [])
  const cwd = fileURLToPath(new URL('../../src/', import.meta.url))
  for (const file of globSync('**/*.css', { cwd })) {
    const css = readFileSync(cwd + file, 'utf8')
    if (/data-|aria-/u.test(css)) assert.deepEqual(changes(css), [], file)
  }
})

test('五元组契约图两种方向端口一致，三条并列路径无交叉和重合', () => {
  const graph = contractGraph({ id: 'receipt', label: '合格行入库' })
  const index = connectionIndex(graph)
  assert.equal(index.byId.size, 6)
  assert.equal(graph.notation, 'lineage')
  assert.equal(graph.labels.main, '契约流向')
  for (const { boxes, paths } of Object.values(graph.layouts)) {
    const nodes = boxes.map(([x, y, w, h]) => [x, y, x + w, y + h])
    const edges = paths.map((d, i) => ({ id: graph.edges[i].key, d, marker: [0, 8] }))
    assert.deepEqual(inspectDrawing({ nodes, edges, labels: 0, orthogonal: true }), [])
  }
})

const sample = { id: 'edge', d: 'M0 20 H100', marker: [0, 8] }

test('链路概览用依赖图，全部链路的办理顺序、数据关联与过账纠正不可混用', () => {
  const library = buildBusinessChainDesignLibrary(DEV_FLOW_STATE_CATALOG)
  assert.equal(CHAIN_DISPLAY_OPTIONS.overview.notation, 'dependency')
  for (const mode of ['mainline', 'exception', 'all']) {
    assert.equal(CHAIN_DISPLAY_OPTIONS[mode].notation, 'bpmn')
    for (const { value: chain } of library.chains) {
      const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, chain)
      const source = projectBusinessChainMap(draft, library, mode, { automaticLayout: true })
      const { nodes, edges } = singleChainDrawing(draft, library, mode)
      if (mode === 'all') assert.deepEqual(nodes, source.nodes)
      const index = connectionIndex({
        notation: CHAIN_DISPLAY_OPTIONS[mode].notation,
        nodes: nodes.map(({ id }) => {
          const node = library.byId.get(id)
          return { key: id, label: node.label, symbol: chainMark(node.type, node.terminal) }
        }),
        edges: edges.map((edge) => ({ ...edge, kind: edge.wireKind })),
      })
      for (const { key } of edges) assert(index.byId.has(key), key)
      if (mode === 'all') for (const { key } of source.edges) assert(index.byId.has(key), key)
      for (const edge of edges) {
        const from = library.byId.get(edge.from)
        const to = library.byId.get(edge.to)
        const activity = (node) => ['business_action', 'task', 'system'].includes(node.type)
        if (edge.wireKind === 'main') {
          assert(activity(from) && !from.terminal, edge.key)
          assert(activity(to) || (to.type === 'result' && to.terminal), edge.key)
          assert.notEqual(edge.kind, 'correction')
        }
        if (edge.wireKind === 'dataAssociation') assert.notEqual(activity(from), activity(to), edge.key)
        if (edge.flowOrigin === 'conditional') assert.notEqual(edge.pathKind, 'main', edge.key)
        if (edge.branchLabel) {
          assert.equal(edge.flowOrigin, 'conditional', edge.key)
          const focused = businessChainDrawing({ ...source, edges: [edge] }, library, mode)
          assert.equal(focused.edges[0].flowOrigin, 'conditional', edge.key)
        }
      }
      const wire = (from, to) => edges.find((edge) =>
        library.byId.get(edge.from).label === from && library.byId.get(edge.to).label === to)
      if (chain === 'outsourcing_to_inventory') {
        const quality = wire('接收委外工序回货', '判定委外工序质量')
        assert.equal(quality.flowOrigin, 'conditional')
        assert.equal(quality.pathKind, 'condition')
        assert.equal(businessChainDrawing({ ...source, edges: [quality] }, library, mode).edges[0].pathKind, 'condition')
        assert.equal(quality.readingLabel, '需质检')
        if (mode === 'all') {
          const direct = wire('接收委外工序回货', '已验收委外工序')
          assert.equal(direct.readingLabel, '免检接收')
          assert.equal(direct.wireKind, 'dataAssociation')
          assert.equal(direct.flowOrigin, undefined)
        }
      }
      if (chain !== 'production_to_inventory') continue
      if (mode === 'mainline') {
        assert(!edges.some(({ pathKind }) => pathKind === 'correction'))
        continue
      }
      const order = wire('登记余料退仓', '确认余料入库')
      assert.equal(order.wireKind, 'main')
      assert.equal(order.paths[0][0].to, 'node:production_material_return')
      const correction = edges.filter(({ pathKind }) => pathKind === 'correction')
      assert.equal(correction.length, 2)
      assert(correction.every(({ wireKind }) => wireKind === (mode === 'all' ? 'dataAssociation' : 'directedAssociation')))
      if (mode === 'all') {
        assert.equal(wire('核对质量放行条件', '查货包装结果').wireKind, 'directedAssociation')
        assert.equal(wire('完成查货包装工序', '查货包装结果').wireKind, 'dataAssociation')
        assert.equal(wire('登记余料退仓', '余料退仓记录').wireKind, 'dataAssociation')
        assert.equal(wire('余料退仓记录', '确认余料入库').wireKind, 'dataAssociation')
        const filtered = { ...source, edges: source.edges.filter((edge) => edge.to !== 'node:production_material_return') }
        assert(!businessChainDrawing(filtered, library, mode).edges.some((edge) => edge.key === order.key))
      } else {
        const expanded = { ...draft, map: { ...draft.map, expandedNodes: ['node:production_material_return'] } }
        const graph = projectBusinessChainMap(expanded, library, mode, { automaticLayout: true })
        const shown = businessChainDrawing(graph, library, mode)
        assert.equal(shown.edges.filter((edge) => edge.key === order.key && edge.wireKind === 'main').length, 1)
        assert.equal(shown.edges.filter(({ from, to, wireKind }) => wireKind === 'dataAssociation' &&
          ((from === order.from && to === 'node:production_material_return') ||
            (from === 'node:production_material_return' && to === order.to))).length, 2)
      }
    }
  }
})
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

test('固定走线检查同向和反向重合、穿节点、转角和断线', () => {
  const checkPair = (d, nodes = []) => inspectDrawing({
    orthogonal: true, nodes, edges: [sample, { ...sample, id: 'other', d }], labels: 0,
  }).map(({ reason }) => reason)
  for (const d of ['M30 20H110', 'M110 20H30']) assert.deepEqual(checkPair(d), ['wire overlap'])
  assert.deepEqual(checkPair('M50 0V20H120'), ['wire crossing', 'wire overlap'])
  assert.deepEqual(checkPair('M50 0V14 M50 26V40'), ['invalid continuation'])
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

test('专业图按全部实际布局核对图例、端点、图形标记与导出线型', async (t) => {
  const { Window } = await import('happy-dom')
  const { architectureDiagrams } = await import('./diagramNativeInventory.mjs')
  const { renderIntegrationDrawing } = await import('../../src/dev-workbench/config/devIntegrationArchitectureSvg.mjs')
  const window = new Window()
  t.after(() => window.close())
  const parser = new window.DOMParser()
  const cases = architectureDiagrams()
  assert(cases.length > 0)
  for (const { key, data: diagram } of cases) {
    const legend = viewerConnectionLegend({ diagram })
    const index = connectionIndex({ ...legend, notation: resolveDiagramNotation({ diagram }) })
    const { svg, marks } = renderIntegrationDrawing(diagram)
    const root = parser.parseFromString(svg, 'image/svg+xml')
    const identifiers = (attribute) => Array.from(root.querySelectorAll(`[${attribute}]`), (n) => n.getAttribute(attribute))
    assert.deepEqual(identifiers('data-graph-node'), [...index.names.keys()], key)
    assert.deepEqual(identifiers('data-graph-edge'), [...index.byId.keys()], key)
    assert.deepEqual(Object.keys(legend.labels).sort(), [...index.kinds].sort(), key)
    assert.deepEqual(Object.keys(legend.symbolTypes), index.symbols.map(([id]) => id), key)
    for (const node of diagram.nodes ?? []) {
      if (!node.domain) continue
      const symbol = legend.symbolTypes[legend.nodes.find(({ key }) => key === node.key).symbol]
      assert.equal(symbol.name, node.domainTitle)
      if (node.domain === 'workflow-runtime') assert.equal(symbol.tone, 'quality')
      if (node.domain === 'shipping-finance') assert.equal(symbol.tone, 'finance')
    }
    const wires = root.querySelectorAll('[data-graph-edge]')
    for (const [i, item] of (diagram.messages || diagram.relations).entries()) {
      const path = wires[i].querySelector('path[marker-end]')
      const kind = item.kind === 'conditional' ? 'condition' : item.kind === 'reverses' ? 'correction'
        : item.dashed || item.returned ? 'reference' : 'main'
      const type = connectionType(kind)
      assert.equal(index.byId.get(item.key).kind, kind, key)
      assert.equal(path.getAttribute('data-graph-edge-kind'), kind, key)
      assert.equal(path.getAttribute('stroke-dasharray'), type.dash ?? null, key)
      const marker = root.getElementById(path.getAttribute('marker-end').slice(5, -1))
      assert.equal(marker.querySelector('path').getAttribute('fill') === 'none', Boolean(type.open), key)
      assert(root.querySelector('desc').textContent.includes(legend.labels[kind]), key)
    }
    const hasMark = (name) => marks.some(([label]) => label === name)
    const fields = Array.from(root.querySelectorAll('.ia-code'), (n) => n.textContent)
    for (const token of ['PK', 'FK']) assert.equal(hasMark(token), fields.some((value) => value.startsWith(`${token} `)), key)
    assert.equal(hasMark('?'), fields.some((value) => value.endsWith('?')), key)
    assert.equal(hasMark('事务'), Boolean(root.querySelector('.ia-transaction')), key)
    assert.equal(hasMark('结果'), Boolean(root.querySelector('[data-architecture-outcome]')), key)
    assert.equal(hasMark('接续'), Boolean(root.querySelector('[data-wire-continuation]')), key)
    if (diagram.key === 'entities') {
      const cardinalities = diagram.relations.filter((edge) => !edge.dashed).flatMap((edge) => edge.label.split(' : '))
      for (const value of new Set(cardinalities)) assert(hasMark(value), `${key} 缺少基数 ${value}`)
    }
  }
  t.diagnostic(`核对 ${cases.length} 张架构、实体关系、血缘和时序图`)
})

test('专业图不得用文本、漏项、错向或错型的图例通过门禁', async () => {
  const { buildIntegrationSystemDiagram } = await import('../../src/dev-workbench/config/devIntegrationSystemViews.mjs')
  const diagram = buildIntegrationSystemDiagram('business')
  const { legend } = diagram
  const [first, ...rest] = legend.edges
  const read = (model) => viewerConnectionLegend({ diagram: { ...diagram, legend: model } })
  assert.throws(() => read('实线表示调用，虚线表示引用'), /专用图例/u)
  for (const patch of [
    { edges: rest }, { edges: [first, first, ...rest] }, { nodes: legend.nodes.slice(1) },
    { symbolTypes: {} }, { labels: {} }, { labels: { ...legend.labels, extra: '无关线型' } }, { edges: [{ ...first, to: first.from }, ...rest] },
    { edges: [{ ...first, kind: 'reference' }, ...rest] },
  ]) assert.throws(() => read({ ...legend, ...patch }), /专业图图例/u)
  assert.throws(() => viewerConnectionLegend({ diagram, connectionLegend: { edges: [] } }), /专用图例/u)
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
  assert.equal(sites.filter((site) => site === 'flow-state/FormulaDiagram#WorkbenchDiagramCanvas').length, 1)
  assert.equal(sites.filter((site) => site === 'flow-state/BusinessFormulaCharts#svg').length, 4)
  assert.equal(sites.filter((site) => site === 'modeling/ModelChart#svg').length, 1)
  assert.equal(sites.filter((site) => site === 'FormulaMiniDiagram#svg').length, 1)
  const addition = diagramSites('dev-workbench/components/NewGraph.jsx',
    "import { DiagramViewer as Chart } from '@/common/components/diagram/DiagramViewer.jsx'; <Chart notation='dependency' graph={graph} />")
  for (const source of [
    '<DiagramViewer renderer={Canvas} connectionLegend={legend} />',
    'React.createElement(DiagramViewer, { graph })',
    '<DiagramViewer graph={graph} notation={null} />',
    '<DiagramViewer notation="relations" />',
    '<DiagramViewer chart={null} />',
    '<DiagramViewer diagram={false} />',
    '<DiagramViewer notation={123} />',
    '<DiagramViewer notation="bpmn" chart="sequenceDiagram" />',
    '<DiagramViewer notation="dependency" chart="erDiagram" />',
    '<DiagramHeading notation="unregistered" />',
    '<DiagramNotationHelp notation={`relations`} />',
    'React.createElement(DiagramViewer, { chart: "stateDiagram-v2", notation: "flowchart" })',
  ]) assert.throws(() => diagramSites('new.jsx', source), /记法/u)
  for (const source of [
    '<ViewControls zoom={zoom} />',
    '<ViewControls onZoom={zoomTo} readingViewport={null} />',
    'React.createElement(ViewControls, { readingViewport: viewport })',
    '<BusinessChainDesignViewportControls onZoom={zoomTo} />',
  ]) assert.throws(() => diagramSites('new.jsx', source), /标准缩放/u)
  for (const source of [
    '<DiagramViewer renderer={WorkbenchDiagramCanvas} notation="bars" diagramKind="illustration" />',
    '<DiagramViewer notation="waterfall" renderer={WorkbenchDiagramCanvas} legendItems={[]} />',
    '<FormulaDiagram title="冲回" notation="waterfall" />',
    '<WorkbenchDiagramCanvas legendItems={null} />',
    '<aside data-diagram-legend-target />',
    'React.createElement("button", { "data-diagram-legend-action": "legend" })',
    '<ViewControls onZoom={zoomTo} readingViewport={viewport} legendId="outside" />',
    '<ViewControls onZoom={zoomTo} readingViewport={viewport} legendItems={items} />',
    '<ConnectionSurface standaloneLegendId="outside" />',
    "import { DiagramLegendLayout as Panel } from './DiagramConnections.jsx'; <Panel legendId={id} />",
  ]) assert.throws(() => diagramSites('new.jsx', source), /图例/u)
  assert.throws(() => assertDiagramSources(names, [...sites, ...addition]), /缺少验证 NewGraph/u)
  assert.throws(() => assertDiagramSources(names, [...sites, sites[0]]), /缺少验证/u)
  assert.throws(() => assertDiagramSources(names, sites.slice(1)), /已经移除/u)
  names.delete('dev-diagram-geometry')
  assert.throws(() => assertDiagramSources(names, sites), /场景已失效/u)
})

test('明确的图源、组件、图例与专业连线必须一致，打印和空图也不能覆盖图源记法', () => {
  for (const conflict of [
    { sourceType: 'sequence' }, { diagram: { key: 'entities' } }, { diagramKind: 'mindmap' },
    { graph: { notation: 'lineage' } }, { graph: { connections: { notation: 'state', edges: [] } } },
    { legend: { notation: 'drd' } },
  ]) assert.throws(() => resolveDiagramNotation({ notation: 'bpmn', ...conflict }), /记法不一致/u)
  assert.equal(resolveDiagramNotation({ sourceType: 'flowchart', graph: { notation: 'c4Container' } }), 'c4Container')
  const index = (notation, edge) => connectionIndex({
    notation,
    nodes: [{ key: 'a', label: '甲', symbol: 'user' }, { key: 'b', label: '乙', symbol: 'service' }],
    edges: [{ key: 'edge', from: 'a', to: 'b', kind: 'main', ...edge }],
  })
  for (const notation of ['state', 'drd', 'bpmn', 'lineage']) {
    assert.throws(() => index(notation, { bidirectional: true }), /方向/u)
  }
  assert.throws(() => index('state', { flowOrigin: 'conditional' }), /起点标记/u)
  assert.throws(() => index('bpmn', { flowOrigin: 'unknown' }), /起点标记/u)
  assert.equal(index('bpmn', { flowOrigin: 'conditional' }).byId.get('edge').from, 'a')
  for (const marker of ['default', undefined, 'unknown']) {
    assert.throws(() => connectionIndex({
      nodes: [{ key: 'a', label: '审批', symbol: 'user' }, { key: 'b', label: '通过', symbol: 'service' }],
      edges: [{ key: 'ok', from: 'a', to: 'b', kind: 'main', tone: 'approved', flowOrigin: 'conditional' }],
      notation: 'bpmn',
      pathTypes: { approved: { flowOrigin: marker } },
    }), /起点标记不一致/u)
  }
  assert.equal(index('association', { bidirectional: true }).byId.size, 1)
  const link = (from, to, kind, flowOrigin) => connectionIndex({
    notation: 'bpmn',
    nodes: [{ key: 'a', label: '甲', symbol: from }, { key: 'b', label: '乙', symbol: to }],
    edges: [{ key: 'test', from: 'a', to: 'b', kind, flowOrigin }],
  })
  for (const kind of ['pool', 'lane', 'sequence', 'unknown', undefined]) {
    assert.throws(() => link(kind, 'user', 'main'), /节点缺少已登记的符号/u)
  }
  for (const kind of ['start', 'exclusive']) {
    assert.throws(() => link(kind, 'user', 'main', 'conditional'), /起点标记/u)
  }
  for (const kind of ['object', 'store', 'annotation', 'end']) assert.throws(() => link(kind, 'user', 'main'), /顺序流端点/u)
  assert.throws(() => link('service', 'start', 'main'), /顺序流端点/u)
  assert.throws(() => link('user', 'service', 'dataAssociation'), /数据关联/u)
  assert.equal(link('object', 'service', 'dataAssociation').byId.size, 1)
})

test('未声明正交布局也阻断十字交叉、斜线、曲线和重合，按钮完整外框不得侵入卡片', () => {
  const inspect = (d) => inspectDrawing({
    nodes: [], labels: 0, edges: [sample, { ...sample, id: 'peer', d }],
  }).map(({ reason }) => reason)
  for (const d of ['M50 0 V40', 'M10 0 L90 40', 'M10 0 Q50 80 90 0', 'M10 0 C10 80 90 80 90 0']) {
    assert.deepEqual(inspect(d), ['wire crossing'])
  }
  assert.deepEqual(inspect('M90 20 H20'), ['wire overlap'])
  assert.deepEqual(inspect('M50 0 V14 M50 26 V40'), ['invalid continuation'])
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
  const { taskLaneDiagram } = await import('../../src/dev-workbench/config/devTaskSwimlanes.mjs')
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
        const gate = source.index === 1 ? 'boss_gate' : 'finance_gate'
        assert.deepEqual(index.groups.get('path/exception').map((edge) => edge.key), [`${gate}>merge`, 'merge>revise'])
        assert.deepEqual(index.groups.get('path/return').map((edge) => edge.key), ['revise>boss_review'])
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

test('断开显示笔画不能掩盖原始交叉，命中路径与显示路径必须一致', () => {
  const d = 'M50 0V40'
  const paintD = 'M50 0V14 M50 26V40'
  const inspect = (other) => inspectDrawing({
    nodes: [], labels: 0, edges: [sample, { ...sample, id: 'peer', ...other }],
  }).map(({ reason }) => reason)
  assert.deepEqual(inspect({ d, paintD }), ['route mismatch', 'wire crossing'])
  assert.deepEqual(inspect({ d: paintD, hitD: d }), ['route mismatch', 'invalid continuation'])
  const pair = { d: 'M50 -50V-25 M50 60V90', continuation: { number: 1, ports: [{ x: 50, y: -25 }, { x: 50, y: 60 }] } }
  assert.deepEqual(inspect(pair), [])
  assert.deepEqual(inspect({ ...pair, continuation: { number: 1, ports: pair.continuation.ports.toReversed() } }), ['invalid continuation'])
  assert.deepEqual(inspect({ ...pair, d: 'M50 0V14 M50 26V40' }), ['invalid continuation'])
})

test('财务岗位销售订单的两个功能共用四个页面，八条影响关系连续且横竖方向零交叉', async () => {
  const { financeSalesOrderSnapshot } = await import('./permissionRelationshipScenarios.mjs')
  const snapshot = financeSalesOrderSnapshot()
  const { nodes, edges, resolveFocus } = buildPermissionRelationshipModel({
    ...snapshot,
    targetKey: 'finance',
    moduleKey: 'sales_order',
    accessByRoleKey: snapshot.access_by_role_key,
    approvalSettings: snapshot.approval_settings,
  })
  assert.equal(nodes.length, 11)
  assert.equal(edges.length, 14)
  const impact = edges.filter((edge) => edge.description === '影响')
  assert.equal(impact.length, 8)
  assert.equal(new Set(impact.map((e) => resolveFocus(e).permissionKey)).size, 2)
  assert.equal(new Set(impact.map((e) => e.to)).size, 4)
  const boxes = new Map(nodes.map(({ id, label }) => [id, { width: 100 + label.length * 5, height: 76 }]))
  for (const vertical of [false, true]) {
    const layout = sharedTargetLayout(edges, boxes, vertical)
    assert.equal(layout.routes.size, edges.length)
    const cards = [...boxes].map(([id, { width, height }]) => {
      const { x, y } = layout.nodes.get(id)
      return [x - width / 2, y - height / 2, x + width / 2, y + height / 2]
    })
    const wires = edges.map(({ id, from, to }) => {
      const points = layout.routes.get(id)
      for (const [key, port] of [[from, points[0]], [to, points.at(-1)]]) {
        const { width, height } = boxes.get(key)
        const { x, y } = layout.nodes.get(key)
        assert.equal(Math.max(Math.abs(x - port.x) * 2 / width, Math.abs(y - port.y) * 2 / height), 1, id)
      }
      return { id, d: points.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' '), marker: [0, 4] }
    })
    assert.deepEqual(inspectDrawing({ nodes: cards, edges: wires, labels: 0, orthogonal: true }), [])
  }
  assert.equal(sharedTargetLayout(edges.filter((e) => e !== impact[0]), boxes, false), undefined)
  assert.equal(sharedTargetLayout([...edges, impact[0]], boxes, false), undefined)
})
