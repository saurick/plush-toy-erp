import assert from 'node:assert/strict'
import test from 'node:test'
import { WorkflowTaskDiscoveryCatalog as discovery } from '../../common/consts/workflowTaskDiscovery.generated.mjs'
import { bpmnPathTypes, connectionIndex, CONNECTIONS, CONNECTION_TONES } from '../../common/components/diagram/diagramConnections.mjs'
import { straightRuns } from '../../common/components/diagram/diagramRouting.mjs'
import { inspectDrawing } from '../../../scripts/style-l1/diagramGeometryChecks.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import { TASK_HANDLING_ROWS, taskHandlingActions } from './devTaskHandling.mjs'
import { taskExceptionGuide, taskFlowGroups, taskFlowLabel } from './devTaskFlow.mjs'
import { buildFulfillmentExceptionGraph } from './devFulfillmentExceptionGraph.mjs'
import { selectFulfillmentException } from './devFulfillmentPresentation.mjs'
import { buildFulfillmentSubflow } from './devFulfillmentSubflow.mjs'
import { approvalGraph, bpmnGraph, handoffGraph } from './devBpmn.mjs'
import { layoutBpmn } from './devBpmnLayout.mjs'

const subflows = discovery.fulfillment_flow.filter((s) => s.subflow).map((s) => handoffGraph(buildFulfillmentSubflow(s), s.stage))

test('BPMN 路径与拓扑共用分类和色义，箭头始终由顺序流决定', () => {
  for (const [key, tone] of Object.entries({ condition: 'warning', exception: 'danger', return: 'success', handoff: 'success' })) {
    assert.equal(bpmnPathTypes[key].name, CONNECTIONS[key].name)
    assert.equal(bpmnPathTypes[key].color, CONNECTION_TONES[tone])
    assert.equal(CONNECTIONS[key].tone, tone)
    assert.equal(bpmnPathTypes[key].open, undefined)
    assert.equal(bpmnPathTypes[key].dash, undefined)
  }
  assert.equal(bpmnPathTypes.otherwise.flowOrigin, 'default')
  assert.equal(bpmnPathTypes.handoff.name, '业务移交')
  assert.equal(bpmnPathTypes.return.name, '恢复与回接')
  assert.equal(bpmnPathTypes.exception.name, '异常分支')
})

test('办理事项同名可区分，异常入口只引用可核对的责任节点和方案', () => {
  const labels = taskFlowGroups.flatMap((group) => group.options.map((item) => item.businessLabel))
  assert.equal(new Set(labels).size, TASK_HANDLING_ROWS.length)
  const distribution = {}
  for (const row of TASK_HANDLING_ROWS) {
    assert(labels.includes(taskFlowLabel(row)))
    const reference = taskExceptionGuide(row.key)
    const kind = row.relationRef ? 'material' : row.processRefs?.length ? 'approval'
      : row.flows?.some((s) => s.subflow) ? 'subflow' : reference ? 'exception'
        : taskHandlingActions(catalog, row.key).length ? 'relation' : 'description'
    distribution[kind] = (distribution[kind] || 0) + 1
    if (!reference) continue
    assert.equal(kind, 'exception')
    const { guide, plans, originStage, node } = reference
    assert(plans.length)
    for (const plan of plans) {
      const flow = buildFulfillmentExceptionGraph(guide, { planKey: plan.key, originStage, overview: !originStage })
      assert.equal(flow.invalid, false)
      assert(flow.nodes.some((item) => item.key === node))
    }
  }
  assert.deepEqual(distribution, { material: 2, approval: 11, subflow: 29, exception: 6, relation: 4, description: 11 })
  assert.equal(taskExceptionGuide('unclassified'), null)
  assert.equal(taskExceptionGuide('production_exception').originStage, undefined)
})

test('分流与汇合区分排他、并行和包容，回接不重走前置条件', () => {
  const graph = (key) => bpmnGraph(subflows.find((flow) => flow.key === key))
  const gateway = (stage, key) => graph(stage).nodes.find((n) => n.key === key).gateway
  assert.equal(gateway('sales_order', '@split/prepare'), 'parallel')
  assert.equal(gateway('sales_order', '@join/ready'), 'parallel')
  assert.equal(gateway('sales_order', '@split/boss_review'), 'exclusive')
  assert.equal(gateway('purchasing', '@split/generated'), 'inclusive')
  assert.equal(gateway('financial_settlement', '@join/follow'), 'inclusive')
  assert.equal(gateway('packaging', '@join/pack'), 'parallel')
  assert(graph('packaging').edges.some((e) => e.from === 'exception' && e.to === 'pack' && e.loop))
  assert.throws(() => bpmnGraph({ ...subflows[0], edges: [{ from: 'unknown', to: 'missing' }] }), /端点/u)
})

function checkDrawing(layout, title) {
  const nodes = layout.nodes.map(({ x, y, halfWidth: w, halfHeight: h }) => [x - w, y - h, x + w, y + h])
  const edges = layout.edges.map(({ key, d, continuation, caption, width, leader }) => {
    for (const { start, end } of straightRuns(d)) {
      assert(start.x === end.x || start.y === end.y)
      for (const [l, t, r, b] of nodes) {
        assert(Math.min(start.x, end.x) >= r || Math.max(start.x, end.x) <= l ||
          Math.min(start.y, end.y) >= b || Math.max(start.y, end.y) <= t, title + key)
      }
    }
    const label = caption && [caption[0] - width / 2, caption[1] - 11, caption[0] + width / 2, caption[1] + 11]
    return { id: key, d, continuation, label, marker: [0, 10], leader, placement: leader ? 'callout' : undefined }
  })
  assert.deepEqual(inspectDrawing({ nodes, edges, labels: edges.filter((e) => e.label).length }), [], title)
}

test('跨岗单路沿端点顺序紧凑排列，换向仍保留完整文字，带条件时留出走线空间', () => {
  const nodes = ['甲', '甲', '乙', '丙', '乙', '甲', '甲'].map((role, i) => ({
    key: String(i), label: i === 2 ? '确认返工并建立补制批' : '复查齐套', role, kind: 'user',
  }))
  const edges = nodes.slice(1).map(({ key }, i) => ({ from: nodes[i].key, to: key }))
  const graph = bpmnGraph({ nodes: nodes.toReversed(), initial: '0', edges: edges.toReversed() })
  for (const vertical of [false, true]) {
    const layout = layoutBpmn(graph, vertical)
    const tasks = nodes.map((item) => layout.nodes.find((n) => n.key === item.key))
    const axis = vertical ? 'y' : 'x'
    assert.equal(tasks[1][axis], tasks[3][axis])
    assert(tasks[4][axis] > tasks[3][axis])
    assert.deepEqual(tasks.map((n) => n.lines.join('')), nodes.map((n) => n.label))
    assert.deepEqual(layout.edges.map((e) => e.key), graph.edges.map((e) => e.key))
    checkDrawing(layout, '单路交接')
  }
  const labelled = bpmnGraph({ nodes, initial: '0', edges: edges.map((e, i) => i === 1 ? { ...e, label: '确认后' } : e) })
  const layout = layoutBpmn(labelled, true)
  assert(layout.edges.find((e) => e.label).caption)
  checkDrawing(layout, '条件交接')
})

test('异常总览从触发点经排他网关指向所有登记方案，横纵布局保留方案入口', () => {
  for (const guide of discovery.exception_guides.filter((item) => item.plans.length > 1)) {
    const selection = selectFulfillmentException({ guideKey: guide.key })
    const graph = bpmnGraph(handoffGraph(selection.graph, guide.key))
    const [source, fork, ...plans] = graph.nodes
    assert.equal(source.label, guide.diagram.branch_label)
    assert.equal(fork.gateway, 'exclusive')
    assert.deepEqual(plans.map(({ key, label }) => [key, label]), guide.plans.map(({ key, label }) => [key, label]))
    assert.deepEqual(graph.edges.map(({ from, to, label }) => [from, to, label]), [
      [source.key, fork.key, undefined],
      ...guide.plans.map(({ key, label }) => [fork.key, key, label]),
    ])
    assert(graph.edges.every((edge) => edge.kind === 'main'))
    for (const vertical of [false, true]) checkDrawing(layoutBpmn(graph, vertical), guide.key)
  }
})

test('全部审批、履约子流程及异常方案横纵布局保留原始端点、条件、箭头和选线索引', () => {
  const exceptions = discovery.exception_guides.flatMap((guide) => guide.plans.flatMap((plan) =>
    [...guide.entry_stages, undefined].map((originStage) => handoffGraph(
      buildFulfillmentExceptionGraph(guide, { planKey: plan.key, originStage, overview: !originStage }), guide.key
    ))
  ))
  for (const model of [...subflows, ...catalog.processDefinitions.map((d) => approvalGraph(d)), ...exceptions]) {
    const graph = bpmnGraph(model)
    assert.deepEqual(graph.nodes.filter((node) => node.selectable).map((node) => node.key), model.nodes.map((n) => n.key))
    for (const edge of model.edges) {
      const wires = graph.edges.filter((wire) => [edge.from, `@split/${edge.from}`].includes(wire.from) &&
        [edge.to, `@join/${edge.to}`].includes(wire.to))
      assert.equal(wires.length, 1)
      assert.equal(wires[0].label, edge.label)
    }
    for (const vertical of [false, true]) {
      const layout = layoutBpmn(graph, vertical)
      assert.deepEqual(connectionIndex({ ...layout, pathTypes: bpmnPathTypes }).kinds, ['main'])
      assert.deepEqual(layout.edges.map((e) => e.key), graph.edges.map((e) => e.key))
      checkDrawing(layout, model.key)
    }
  }
})
