import assert from 'node:assert/strict'
import test from 'node:test'
import { ERP_DARK_PALETTE, ERP_LIGHT_PALETTE } from '../../theme/erpThemePalette.mjs'
import { diagramIconLabel, diagramNodeType } from './diagramSemantics.mjs'
import { buildBusinessFlowMermaid, formatBusinessGraphLabel } from './mermaidGraph.mjs'
import { prepareMermaidSource } from './mermaidSemantics.mjs'

test('业务图短缩写整体换行，超长标识、字素和转义仍按原文保留', () => {
  for (const label of ['有效 BOM 版本', '审批、工程与 PMC 任务', 'PMC 建单并显式发布，冻结 BOM 与路线']) {
    const wrapped = formatBusinessGraphLabel(label)
    assert.doesNotMatch(wrapped, /[A-Z]<br\/>[A-Z]/u)
    assert.equal(wrapped.replaceAll('<br/>', ''), label)
  }
  assert.equal(formatBusinessGraphLabel('ABCDEFGHI', 4), 'ABCD<br/>EFGH<br/>I')
  assert.equal(formatBusinessGraphLabel('👨‍👧&', 2), '👨‍👧<br/>#38;')
})

test('object types use icons without inventing states from labels', () => {
  const graph = buildBusinessFlowMermaid({
    nodes: [
      { key: 'doc', label: '已完成订单', layer: 'source_document', domain: 'sales' },
      { key: 'task', label: '待确认', layer: 'workflow_task', diagramEmphasis: 'focus' },
      { key: 'branch', label: '退回核对', diagramType: 'rule', risk: true, domain: 'sales', diagramEmphasis: 'focus' },
      { key: 'state', label: '已完成', kind: 'state' },
      { key: 'unverified', label: '依赖待核对', diagramEmphasis: 'muted' },
    ],
    edges: [
      { from: 'doc', to: 'task', label: '发起' },
      { from: 'task', to: 'branch', label: '退回', kind: 'returns' },
    ],
  })
  assert.deepEqual(graph.types, ['document', 'task', 'rule'])
  assert.deepEqual(graph.domains, ['sales'])
  assert.match(graph.chart, /fa:fa-erp-document/u)
  assert.match(graph.chart, /class N0 diagramDomain_sales/u)
  assert.match(graph.chart, /class N1 diagramFocus/u)
  assert.match(graph.chart, /class N2 diagramBranch/u)
  assert.match(graph.chart, /class N4 diagramMuted/u)
  assert.doesNotMatch(graph.chart, /class N2 diagramDomain|diagramSuccess/u)
  assert.deepEqual(graph.edges.map(({ branch }) => branch), [false, true])
  assert.equal(diagramNodeType({ kind: 'terminal', label: '完成' }), null)
  assert.equal(diagramNodeType({ kind: 'step', label: '1. 核对' }), null)
  assert.throws(() => diagramNodeType({ diagramType: 'inferred' }), /Unknown diagram node type/u)
  assert.throws(() => diagramIconLabel('对象', 'inferred'), /Unknown diagram icon/u)
})

test('detailed labels preserve authored names, types and warning outlines', () => {
  const flow = {
    nodes: [
      { key: 'doc', label: '采购<确认>', layer: 'source_document' },
      { key: 'review', label: '核对单据', layer: 'workflow_task', role: '财务', risk: true },
      { key: 'done', label: '结束', terminal: true },
    ],
    edges: [{ from: 'doc', to: 'review', label: '需核对', warning: true }],
  }
  const plain = buildBusinessFlowMermaid(flow, { nodeLabelWidth: 40 })
  const detailed = buildBusinessFlowMermaid(flow, { detailed: true, nodeLabelWidth: 40 })
  assert.doesNotMatch(plain.chart, /erp-mermaid-node-caption/u)
  assert.match(plain.chart, /class N0 diagramSource/u, 'typed nodes keep their semantic classes before a viewer chooses the theme')
  assert.match(detailed.chart, /采购#60;确认#62;<br\/><span class='erp-mermaid-node-caption'>业务单据<\/span>/u)
  assert.match(detailed.chart, /核对单据<br\/><span class='erp-mermaid-node-caption'>协同任务 · 财务<\/span>/u)
  assert.match(detailed.chart, /N2\(\["结束"\]\)/u)
  assert.deepEqual(detailed.edges, plain.edges)
  assert.match(detailed.chart, /class N1 diagramBranch\n\s*class N1 diagramProcess/u)
  const rendered = prepareMermaidSource(detailed.chart, { mode: 'dark', detailed: true })
  assert.match(rendered, /classDef diagramProcess fill:#42334e/u)
  assert.match(rendered, /classDef diagramBranch color:[^,]+,stroke:[^,]+,stroke-dasharray:6 4/u)
  assert.doesNotMatch(prepareMermaidSource(plain.chart), /classDef diagram(?:Source|Process) /u)
  assert.match(prepareMermaidSource(plain.chart, { detailed: true }), /classDef diagramSource fill:#e9f2fa/u)
})

test('an explicit fill role uses the shared palette without changing the node label', () => {
  const nodes = [
    { key: 'candidate', label: '配置候选', diagramFillRole: 'source' },
    { key: 'verification', label: '验证与交接', diagramFillRole: 'result' },
  ]
  const graph = buildBusinessFlowMermaid({ nodes, edges: [{ from: 'candidate', to: 'verification' }] })
  assert.deepEqual(graph.types, [])
  assert.deepEqual(graph.nodes.map(({ label }) => label), ['配置候选', '验证与交接'])
  assert.match(graph.chart, /N0\["配置候选"\]/u)
  assert.match(graph.chart, /class N0 diagramSource/u)
  assert.match(graph.chart, /class N1 diagramResult/u)
  assert.doesNotMatch(prepareMermaidSource(graph.chart), /classDef diagram(?:Source|Result) /u)
  assert.match(prepareMermaidSource(graph.chart, { mode: 'dark', detailed: true }), /classDef diagramResult fill:#443a28/u)
  assert.throws(() => buildBusinessFlowMermaid({
    nodes: [{ ...nodes[0], diagramFillRole: '#ffffff' }],
    edges: [],
  }), /Unknown diagram fill role/u)
})

for (const [mode, palette] of Object.entries({ light: ERP_LIGHT_PALETTE, dark: ERP_DARK_PALETTE })) {
  test(`${mode} diagram semantics preserve readable labels, branch dashes and result colors`, () => {
    const chart = 'flowchart LR\nA["业务记录"]:::diagramSuccess --> B["需核对"]:::diagramBranch\nC["事实来源"]:::diagramFocus --> A'
    const source = prepareMermaidSource(chart, { mode })
    assert(source.includes(`classDef diagramFocus fill:${palette.surfaceSoft},color:${palette.text},stroke:${palette.info}`))
    assert(source.includes(`classDef diagramSuccess fill:${palette.surfaceSoft},color:${palette.text},stroke:${palette.success}`))
    assert(source.includes(`classDef diagramBranch fill:${palette.surfaceSoft},color:${palette.text},stroke:${palette.warning},stroke-dasharray:6 4`))
    assert.doesNotMatch(source, /classDef diagramDanger/u, '只输出当前图实际使用的类别')
  })

  test(`${mode} exception terminals keep a closed border while incoming warning links are dashed`, () => {
    const graph = buildBusinessFlowMermaid({
      nodes: [
        { key: 'review', label: '审核' },
        { key: 'rejected', label: '已退回', kind: 'terminal', risk: true },
        { key: 'approved', label: '已批准', terminal: true },
      ],
      edges: [
        { from: 'review', to: 'rejected', label: '退回', warning: true },
        { from: 'review', to: 'approved', label: '批准' },
      ],
    })
    assert.match(graph.chart, /class N1 diagramBranchTerminal/u)
    assert.doesNotMatch(graph.chart, /class N2 /u)
    assert.match(graph.chart, /E0@-\.->[^\n]+\n\s*class E0 diagramWarningWire/u)
    assert.match(graph.chart, /E1@-->/u)
    const source = prepareMermaidSource(graph.chart, { mode })
    assert(source.includes(`stroke:${palette.warning},stroke-width:2px,stroke-dasharray:0`))
    assert(source.includes(`classDef diagramWarningWire stroke:${palette.danger},stroke-dasharray:8 3 3 3`))
    assert.doesNotMatch(source, /classDef diagramBranch /u)
  })
}

test('paper labels keep written types, relations and conditions without icon font syntax', () => {
  const graph = buildBusinessFlowMermaid({
    nodes: [{ key: 'a', label: '采购单', layer: 'source_document' }, { key: 'b', label: '核对', diagramType: 'rule' }],
    edges: [{ from: 'a', to: 'b', label: '退回', condition: '实收不符', branch: true }],
  })
  const paper = prepareMermaidSource(graph.chart, { mode: 'light', htmlLabels: false })
  assert.doesNotMatch(paper, /fa:fa-erp/u)
  assert.match(paper, /业务单据/u)
  assert.match(paper, /接入条件/u)
  assert.match(paper, /E0@-\.->/u)
  assert.equal(graph.edges[0].description, '实收不符')
  const sequence = 'sequenceDiagram\nA->>B: diagramSuccess'
  assert.equal(prepareMermaidSource(sequence, { mode: 'dark' }), sequence)
})
