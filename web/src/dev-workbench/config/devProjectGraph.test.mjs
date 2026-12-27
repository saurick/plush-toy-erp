import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import {
  buildProjectGraph,
  buildProjectGraphChart,
  classifyProjectGraph,
  getProjectGraphNodeContext,
  getProjectGraphRelations,
  integrationBoundaryGraph,
  projectGraphEdgeKey,
  resolveProjectGraphSelection,
  resolveSystemArchitectureSelection,
  updateProjectGraphSearch,
  updateSystemArchitectureSearch,
} from './devProjectGraph.mjs'
import { DEV_PROJECT_GRAPH_EXAMPLES } from './devRelationshipPerspectives.mjs'
import { DEV_DEPLOYMENT_TOPOLOGY, DEV_SYSTEM_ARCHITECTURE_FULL, DEV_SYSTEM_ARCHITECTURE_SECTIONS } from './devSystemArchitecture.mjs'
import { layoutProjectGraph, projectGraphPreviewHeight } from './devProjectGraphLayout.mjs'

test('接入指引只画选中节点的直接关系，方向、标记和依据与项目关系图一致', () => {
  const full = buildProjectGraph('integration')
  assert.equal(integrationBoundaryGraph('').focus, 'access')
  assert.equal(integrationBoundaryGraph('missing'), null)
  for (const { id } of full.nodes) {
    const graph = integrationBoundaryGraph(id)
    assert.equal(graph.focus, id)
    const adjacent = full.edges.filter((edge) => edge.from === id || edge.to === id)
    assert.deepEqual(graph.edges, adjacent)
    assert.deepEqual(graph.nodes, full.nodes.filter((node) => adjacent.some(({ from, to }) => [from, to].includes(node.id))))
    assert(graph.nodes.length < full.nodes.length)
    assert.deepEqual(graph.connections.edges.map(({ key, kind }) => [key, kind]),
      full.connections.edges.filter(({ from, to }) => from === id || to === id).map(({ key, kind }) => [key, kind]))
  }
})

test('project graph classifies DAG merges, directed return loops and undirected adjacency independently', () => {
  const ci = buildProjectGraph('ci')
  assert.equal(ci.classification.hasCycle, false)
  assert.equal(ci.classification.isHierarchy, false)
  assert.equal(ci.classification.label, '有向 · 无环（DAG）')
  assert.equal(buildProjectGraph('workflow').classification.hasCycle, true)
  const association = buildProjectGraph('association')
  assert.equal(association.directed, false)
  assert.equal(association.classification.label, '无向 · 含环')
  assert(!association.chart.includes('-->'))
  assert.throws(() => classifyProjectGraph({ nodes: [{ id: 'a' }], edges: [{ from: 'a', to: 'missing' }], directed: true }), /未知节点/u)
})

test('project graph distinguishes rooted trees, forests and cross-directory references without mutating the example', () => {
  assert.equal(buildProjectGraph('tree').classification.label, '有根树 · DAG 特例')
  assert.equal(buildProjectGraph('forest').classification.roots.length, 2)
  assert.equal(buildProjectGraph('forest').classification.label, '有向森林 · DAG 特例')
  const referenced = buildProjectGraph('tree', { references: true })
  assert.equal(referenced.classification.hasCycle, false)
  assert.equal(referenced.classification.isHierarchy, false)
  assert.equal(referenced.classification.label, '有向 · 无环（DAG）')
  assert.match(getProjectGraphNodeContext(referenced, 'master').relationships, /产品能力、测试验证/u)
  assert.equal(buildProjectGraph('tree').edges.length, DEV_PROJECT_GRAPH_EXAMPLES.tree.edges.length)
})

test('project graph node details match direction and never reuse a missing selection', () => {
  assert.equal(getProjectGraphNodeContext(buildProjectGraph('ci'), 'missing'), null)
  assert.match(getProjectGraphNodeContext(buildProjectGraph('ci'), 'gate').relationships, /Web 检查、Go 检查/u)
  const undirected = getProjectGraphNodeContext(buildProjectGraph('association'), 'inventory')
  assert.equal(undirected.relationships, '相关模块：采购、质检、生产')
  assert(!undirected.relationships.includes('指向'))
})

test('project graph query restoration rejects incompatible examples, duplicate keys and stale nodes', () => {
  assert.deepEqual(resolveProjectGraphSelection('view=relationships'), { modelKey: 'dag', exampleKey: 'overview', nodeId: 'b', references: false, highlightReturns: true })
  const clearedOverview = updateProjectGraphSearch('view=relationships', { nodeId: '' })
  assert.equal(clearedOverview.get('example'), 'overview')
  assert.equal(resolveProjectGraphSelection(clearedOverview).nodeId, '')
  const valid = resolveProjectGraphSelection('model=tree&example=tree&node=master&references=1')
  assert.equal(valid.nodeId, 'master')
  assert.equal(valid.references, true)
  for (const query of ['model=dag&example=workflow&node=fix', 'model=dag&model=cycle&example=workflow&node=fix', 'model=__proto__&node=fix']) {
    const selection = resolveProjectGraphSelection(query)
    assert.equal(selection.modelKey, 'dag')
    assert.equal(selection.exampleKey, 'overview')
    assert.equal(selection.nodeId, '')
    assert.equal(selection.references, false)
  }
  assert.equal(resolveProjectGraphSelection('model=cycle&example=workflow&loops=0').highlightReturns, false)
  assert.equal(resolveProjectGraphSelection('model=dag&references=1&loops=0').highlightReturns, true)
})

test('project graph switches clear node/reference residue and preserve peer view and unrelated URL state', () => {
  const start = new URLSearchParams('view=relationships&model=tree&example=tree&node=master&references=1&customer=yoyoosun')
  const switched = updateProjectGraphSearch(start, { modelKey: 'dag' })
  assert.equal(switched.get('view'), 'relationships')
  assert.equal(switched.get('customer'), 'yoyoosun')
  assert.equal(switched.get('example'), 'overview')
  assert.equal(switched.has('node'), false)
  assert.equal(switched.has('references'), false)
  assert.equal(start.get('node'), 'master')
  const node = updateProjectGraphSearch(switched, { exampleKey: 'ci', nodeId: 'gate' })
  assert.equal(resolveProjectGraphSelection(node).nodeId, 'gate')
  const nextExample = updateProjectGraphSearch(node, { exampleKey: 'access' })
  assert.equal(nextExample.has('node'), false)
  const cleared = updateProjectGraphSearch(start, { exampleKey: '' })
  assert.equal(cleared.get('example'), '')
  assert.deepEqual(resolveProjectGraphSelection(cleared), { modelKey: 'tree', exampleKey: '', nodeId: '', references: false, highlightReturns: true })
  const restored = updateProjectGraphSearch(cleared, { exampleKey: 'tree' })
  assert.equal(resolveProjectGraphSelection(restored).exampleKey, 'tree')
})

test('项目关系图由图源声明记法，切换高亮不能改变状态箭头', () => {
  for (const key of Object.keys(DEV_PROJECT_GRAPH_EXAMPLES)) {
    const graph = buildProjectGraph(key)
    assert.ok(graph.notation, key)
    assert.equal(graph.connections.notation, graph.notation, key)
  }
  for (const highlightReturns of [true, false]) {
    const graph = buildProjectGraph('workflow', { highlightReturns })
    assert.equal(graph.connections.notation, 'state')
    assert.doesNotMatch(graph.chart, /-\.->/u)
  }
  assert.equal(buildProjectGraph('ci').notation, 'dependency')
  assert.equal(buildProjectGraph('association').notation, 'association')
  assert.equal(buildProjectGraph('forest').notation, 'structure')
  assert.equal(buildProjectGraph('architecture').notation, 'c4Container')
  for (const graph of [DEV_SYSTEM_ARCHITECTURE_FULL, ...DEV_SYSTEM_ARCHITECTURE_SECTIONS]) {
    assert.equal(graph.notation, 'c4Container')
  }
  assert.equal(DEV_DEPLOYMENT_TOPOLOGY.notation, 'c4Deployment')
})

test('project graph return highlighting changes presentation without removing edges or outcomes', () => {
  const highlighted = buildProjectGraph('workflow')
  const plain = buildProjectGraph('workflow', { highlightReturns: false })
  assert.deepEqual(highlighted.edges, plain.edges)
  assert.equal(highlighted.classification.hasCycle, plain.classification.hasCycle)
  assert.match(highlighted.chart, /linkStyle/u)
  assert(!plain.chart.includes('linkStyle'))
})

test('project graph SVG layouts include every registered node and edge in both directions', () => {
  const examples = Object.keys(DEV_PROJECT_GRAPH_EXAMPLES).map((key) => [key, buildProjectGraph(key)])
  const sections = DEV_SYSTEM_ARCHITECTURE_SECTIONS.map((section) => [section.id, { ...section, directed: true }])
  for (const [key, graph] of [...examples, ...sections]) {
    for (const viewport of [322, 1160]) {
      for (const direction of ['TB', 'LR']) {
        const { width, height, nodes, edges } = layoutProjectGraph(graph, key, viewport, direction)
        assert.deepEqual(Object.keys(nodes).sort(), graph.nodes.map(({ id }) => id).sort(), key)
        for (const node of Object.values(nodes)) {
          assert(node.x - node.width / 2 >= 0 && node.x + node.width / 2 <= width, key)
          assert(node.y - node.height / 2 >= 0 && node.y + node.height / 2 <= height, key)
        }
        for (const edge of graph.edges) {
          const path = edges[projectGraphEdgeKey(edge)]?.path
          assert.match(path, /^M [\d.]/u, `${key} ${projectGraphEdgeKey(edge)}`)
          assert.doesNotMatch(path, /NaN|Infinity/u)
        }
      }
    }
  }
  const plain = layoutProjectGraph(buildProjectGraph('tree'), 'tree', 560, 'TB')
  const linked = layoutProjectGraph(buildProjectGraph('tree', { references: true }), 'tree', 560, 'TB')
  assert.deepEqual(plain, linked, '树的引用开关复用固定几何，添加的线由关系定义决定')
})

test('full architecture node lists account for every actual edge and evidence source', () => {
  const full = DEV_SYSTEM_ARCHITECTURE_FULL
  const visited = full.nodes.flatMap(({ id }) => getProjectGraphRelations(full, id)[1].entries)
  assert.equal(full.nodes.length, 31)
  assert.deepEqual(new Set(visited.map(({ edge }) => projectGraphEdgeKey(edge))), new Set(full.edges.map(projectGraphEdgeKey)))
  assert.equal(visited.length, 32)
  assert.equal(full.nodes.reduce((sum, node) => sum + node.sources.length, 0), 60)
})

test('system architecture keeps summary selection and evidence while drilling into a separate full node', () => {
  const summary = 'view=relationships&example=architecture&node=application&architectureEvidence=1'
  assert.deepEqual(resolveSystemArchitectureSelection(summary), { full: false, nodeId: 'application', evidenceOpen: true })

  const expanded = updateSystemArchitectureSearch(summary, { full: true })
  assert.deepEqual(resolveSystemArchitectureSelection(expanded), { full: true, nodeId: '', evidenceOpen: false })
  const selected = updateSystemArchitectureSearch(expanded, { nodeId: 'workflow', evidenceOpen: true })
  assert.deepEqual(resolveSystemArchitectureSelection(selected), { full: true, nodeId: 'workflow', evidenceOpen: true })
  assert.equal(selected.get('node'), 'application')
  assert.equal(selected.get('architectureEvidence'), '1')

  const returned = updateSystemArchitectureSearch(selected, { full: false })
  assert.deepEqual(resolveSystemArchitectureSelection(returned), { full: false, nodeId: 'application', evidenceOpen: true })
  assert.equal(returned.has('architectureNode'), false)
  assert.equal(returned.has('architectureFullEvidence'), false)
})

test('system architecture rejects stale ids and removes view state when leaving the example', () => {
  const stale = 'example=architecture&node=application&architecture=full&architectureNode=workflow&architectureNode=inventory&architectureFullEvidence=1'
  assert.deepEqual(resolveSystemArchitectureSelection(stale), { full: true, nodeId: '', evidenceOpen: false })
  const unknown = updateSystemArchitectureSearch(stale, { nodeId: 'missing', evidenceOpen: true })
  assert.equal(unknown.has('architectureNode'), false)
  assert.equal(unknown.has('architectureFullEvidence'), false)
  const changed = updateProjectGraphSearch(stale, { exampleKey: 'ci' })
  assert.equal(changed.has('architecture'), false)
  assert.equal(changed.has('node'), false)
  assert.equal(resolveSystemArchitectureSelection(changed), null)
})

test('projectGraphPreviewHeight keeps readable height when only a thin first-screen sliver remains', () => {
  assert.equal(projectGraphPreviewHeight(420, 260, 900, 12), 'min(420px, 60dvh, 640px)')
  assert.equal(projectGraphPreviewHeight(420, 910, 1080, 12), 'min(420px, 60dvh, 170px)')
  assert.equal(projectGraphPreviewHeight(420, 1046, 1080, 12), 'min(420px, 60dvh)')
  assert.equal(projectGraphPreviewHeight(420, 1200, 1080, 12), 'min(420px, 60dvh)')
})

test('project graph examples and display variants produce valid bounded Mermaid diagrams', async () => {
  const require = createRequire(new URL('../../../package.json', import.meta.url))
  const { Window } = require('happy-dom')
  const window = new Window()
  Object.assign(globalThis, { window, document: window.document, Element: window.Element, SVGElement: window.SVGElement })
  try {
    const { default: mermaid } = await import(pathToFileURL(require.resolve('mermaid')).href)
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
    const graphs = [
      ...Object.keys(DEV_PROJECT_GRAPH_EXAMPLES).map((key) => buildProjectGraph(key)),
      ...DEV_SYSTEM_ARCHITECTURE_SECTIONS.map((section) => ({
        ...section,
        chart: buildProjectGraphChart({ ...section, directed: true }),
      })),
      buildProjectGraph('tree', { references: true }),
      buildProjectGraph('workflow', { highlightReturns: false }),
    ]
    for (const graph of graphs) {
      await assert.doesNotReject(() => mermaid.parse(graph.chart), graph.name)
      const parsed = await mermaid.mermaidAPI.getDiagramFromText(graph.chart)
      assert.equal(parsed.db.getVertices().size, graph.nodes.length)
      assert.equal(parsed.db.getEdges().length, graph.edges.length)
    }
  } finally {
    await window.happyDOM.close()
  }
})
