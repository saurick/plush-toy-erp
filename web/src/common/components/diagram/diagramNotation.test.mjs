import assert from 'node:assert/strict'
import test from 'node:test'
import { connectionIndex, connectionStyle, connectionType } from './diagramConnections.mjs'
import { diagramNotations, mermaidSourceType, resolveDiagramNotation } from './diagramNotation.mjs'
import { buildBusinessFlowMermaid } from './mermaidGraph.mjs'
import { prepareMermaidSource } from './mermaidSemantics.mjs'

const nodes = [{ key: 'a', label: '待审核' }, { key: 'b', label: '已退回' }]
const decline = { key: 'decline', label: '退回', from: 'a', to: 'b', warning: true }

test('图形按来源选择读法，不从业务标题推断规范', () => {
  for (const [input, type] of [
    [{ legend: { notation: 'bpmn' } }, 'bpmn'],
    [{ notation: 'state' }, 'state'],
    [{ notation: 'dependency', diagramKind: 'editor' }, 'dependency'],
    [{ notation: 'association' }, 'association'],
    [{ notation: 'decision' }, 'decision'],
    [{ diagram: { key: 'entities' } }, 'entities'],
    [{ diagram: { key: 'sequence' } }, 'sequence'],
    [{ diagram: { key: 'lineage' } }, 'lineage'],
    [{ sourceType: 'sequence' }, 'sequence'],
    [{ sourceType: 'er' }, 'entities'],
    [{ diagramKind: 'mindmap' }, 'mindmap'],
    [{ diagram: { kind: 'system' } }, 'structure'],
    [{ notation: 'c4Container', diagram: { kind: 'system' } }, 'c4Container'],
    [{ notation: 'c4Deployment', sourceType: 'flowchart' }, 'c4Deployment'],
    [{ notation: 'topology', legend: { edges: [] } }, 'topology'],
    [{ notation: 'dependency' }, 'dependency'],
    [{ sourceType: 'stateDiagram' }, 'state'],
    [{ sourceType: 'mindmap' }, 'mindmap'],
    [{ label: '审批 BPMN', sourceType: 'flowchart' }, 'flowchart'],
  ]) {
    assert.equal(resolveDiagramNotation(input), type)
    for (const field of ['badge', 'read', 'scope', 'source', 'title']) assert.ok(diagramNotations[type][field])
  }
  for (const missing of [{}, { diagramKind: 'editor' }, { legend: { edges: [decline] } }, { notation: 'relations' }]) {
    assert.throws(() => resolveDiagramNotation(missing), /记法/u)
  }
  for (const [source, type] of [['flowchart LR', 'flowchart'], ['sequenceDiagram', 'sequence'], ['erDiagram', 'entities'], ['stateDiagram-v2', 'state']]) {
    assert.equal(resolveDiagramNotation({ sourceType: mermaidSourceType(`%% 标题\n${source}`) }), type)
  }
  assert.throws(() => resolveDiagramNotation({ notation: 'unknown' }), /未登记/u)
  assert.throws(() => resolveDiagramNotation({ notation: 'state', legend: { notation: 'bpmn' } }), /不一致/u)
})

test('图形标识直接写明所用记法，项目图不借用正式标准名', () => {
  const standards = { bpmn: 'BPMN 2.0', decision: 'DMN 决策表', drd: 'DMN 决策需求图', state: 'UML 状态机', sequence: 'UML 时序图', entities: 'ERD', c4Container: 'C4 容器图（参考）', c4Deployment: 'C4 部署图（参考）' }
  for (const [key, { badge }] of Object.entries(diagramNotations)) {
    assert.ok(badge.trim())
    if (standards[key]) assert.ok(badge.startsWith(standards[key]))
    else assert.doesNotMatch(badge, /BPMN|UML|DMN|ERD|C4/u)
  }
})

test('流程用顺序流表达办理，状态用开放箭头，业务关系保留原线型', () => {
  const line = connectionType('main', 'bpmn')
  assert.equal(line.name, '顺序流')
  assert.ok(!line.open && !line.dash)
  const index = (notation, kind) => connectionIndex({
    notation,
    nodes: notation === 'bpmn' ? nodes.map((node) => ({ ...node, symbol: 'user' })) : nodes,
    edges: [{ ...decline, kind }],
  })
  assert.equal(connectionType('main', 'drd').name, '信息需求')
  assert.deepEqual(index('drd', 'main').kinds, ['main'])
  assert.throws(() => index('drd', 'condition'), /信息需求/u)
  assert.throws(() => index('bpmn', 'exception'), /顺序流/u)
  assert.throws(() => index('state', 'supply'), /业务关系线/u)
  assert.deepEqual(index('bpmn', 'main').kinds, ['main'])
  for (const kind of ['main', 'condition', 'exception', 'return', 'correction']) {
    assert.equal(connectionType(kind, 'state').open, true)
    assert.equal(connectionStyle(kind, 'state').strokeDasharray, 'none')
    assert.equal(connectionStyle(kind, 'state').color, connectionStyle(kind).color)
    assert.deepEqual(index('state', kind).kinds, [kind])
  }
  assert.equal(connectionStyle('exception').strokeDasharray, '8 3 3 3')
})

test('同一退回动作的状态转换与关系图保留相同端点和含义，制图区分笔画', () => {
  const build = (notation) => buildBusinessFlowMermaid({ nodes, edges: [decline], notation })
  const state = build('state')
  const relation = build()
  assert.equal(state.connections.notation, 'state')
  assert.deepEqual(state.connections.edges, relation.connections.edges)
  assert.equal(state.connections.edges[0].kind, 'exception')
  assert.match(state.chart, /E0@-->/u)
  assert.match(relation.chart, /E0@-\.->/u)
  for (const mode of ['dark', 'light']) {
    assert.match(prepareMermaidSource(state.chart, { mode, notation: 'state' }), /diagramWarningWire stroke:[^,]+,stroke-dasharray:0/u)
    assert.match(prepareMermaidSource(relation.chart, { mode }), /diagramWarningWire stroke:[^,]+,stroke-dasharray:8 3 3 3/u)
  }
})
