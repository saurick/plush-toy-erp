import assert from 'node:assert/strict'
import test from 'node:test'
import { buildBusinessFlowMermaid } from '../../common/components/diagram/mermaidGraph.mjs'

import {
  DEV_FLOW_PATH_KINDS,
  DEV_FLOW_STATE_CATALOG,
} from '../config/devFlowStateCatalog.mjs'
import {
  DEV_FLOW_STATE_PATH_GROUP_PRESENTATION,
  DEV_FLOW_STATE_PATH_KIND_PRESENTATION,
  buildDevFlowStateNodeSummary,
  buildDevFlowRecordRelationship,
  buildDevFlowStateRelatedViews,
  buildDevFlowStateRuleGraph,
  findDevFlowApprovalState,
  getDevFlowStateHumanActionLabel,
  getDevFlowStateTransitionDiagramLabel,
  getDevFlowStateTransitionPresentation,
  listDevFlowStatePathGroups,
} from './devFlowStateRulePresentation.mjs'

const renderStateGraph = (flow) => buildBusinessFlowMermaid(buildDevFlowStateRuleGraph(flow)).chart

test('审批定义只链接登记业务对象，出货放行与实际出货各有状态规则', () => {
  const { flows, processDefinitions } = DEV_FLOW_STATE_CATALOG
  assert.deepEqual(processDefinitions.map((definition) => findDevFlowApprovalState(flows, definition)?.key), [
    'source.sales_order',
    'source.sales_order',
    'source.purchase_order',
    'fact.shipment_finance_release',
    'fact.finance_payment',
    'fact.inventory_operation',
    'source.production_exception_decision',
  ])
  assert.equal(findDevFlowApprovalState([flow('fact.shipment')], processDefinitions[3]), undefined)
  assert.equal(findDevFlowApprovalState(flows, { ...processDefinitions[3], variantKey: 'unregistered' }), undefined)
  assert.equal(findDevFlowApprovalState([flow('source.engineering_material_request')], processDefinitions[0]), undefined)
})

test('不可变记录只投影反向记录到原记录的引用，不补造状态边', () => {
  for (const key of ['fact.finance_credit_note', 'fact.finance_allocation']) {
    const value = flow(key)
    const relation = buildDevFlowRecordRelationship(value)
    assert.deepEqual(relation.nodes.map((node) => node.key).sort(), value.states.map((state) => state.key).sort())
    assert.equal(relation.edges.length, 1)
    assert.equal(relation.edges[0].from, 'REVERSED')
    assert.equal(relation.edges[0].to, 'POSTED')
    assert.equal(relation.edges[0].label, '引用原记录')
    assert.equal(value.transitions.length, 0)
  }
  assert.equal(buildDevFlowRecordRelationship(flow('source.sales_order')), null)
})

function flow(key) {
  const value = DEV_FLOW_STATE_CATALOG.flows.find((item) => item.key === key)
  assert(value, `missing flow ${key}`)
  return value
}

function transition(value, key) {
  const item = value.transitions.find((candidate) => candidate.key === key)
  assert(item, `missing transition ${value.key}:${key}`)
  return item
}

test('state rule presentation covers every registered exceptional path kind', () => {
  assert.deepEqual(
    new Set(Object.keys(DEV_FLOW_STATE_PATH_KIND_PRESENTATION)),
    new Set(DEV_FLOW_PATH_KINDS)
  )
  for (const item of Object.values(DEV_FLOW_STATE_PATH_KIND_PRESENTATION)) {
    assert(item.label)
    assert(item.diagramLabel)
    assert(item.groupKey)
  }
  for (const group of Object.values(DEV_FLOW_STATE_PATH_GROUP_PRESENTATION)) {
    assert(group.label)
    assert(group.description)
  }
})

test('every registered transition has a plain-language action label', () => {
  const genericActions = []
  for (const item of DEV_FLOW_STATE_CATALOG.flows) {
    for (const candidate of item.transitions) {
      if (
        getDevFlowStateHumanActionLabel(candidate.action) === '按登记规则转换'
      ) {
        genericActions.push(`${item.key}:${candidate.action}`)
      }
    }
  }
  assert.deepEqual(genericActions, [])
})

test('sales order state conditions distinguish normal progress and cancellation exits', () => {
  const salesOrder = flow('source.sales_order')
  assert.deepEqual(
    listDevFlowStatePathGroups(salesOrder).map((item) => item.key),
    ['normal', 'stop']
  )

  const submitted = salesOrder.states.find((item) => item.key === 'submitted')
  assert.deepEqual(
    {
      incoming: buildDevFlowStateNodeSummary(salesOrder, submitted).incoming
        .length,
      outgoing: buildDevFlowStateNodeSummary(salesOrder, submitted).outgoing
        .length,
      incomingExceptionalCount: buildDevFlowStateNodeSummary(
        salesOrder,
        submitted
      ).incomingExceptionalCount,
      outgoingExceptionalCount: buildDevFlowStateNodeSummary(
        salesOrder,
        submitted
      ).outgoingExceptionalCount,
      positionLabel: buildDevFlowStateNodeSummary(salesOrder, submitted)
        .positionLabel,
    },
    {
      incoming: 1,
      outgoing: 2,
      incomingExceptionalCount: 0,
      outgoingExceptionalCount: 1,
      positionLabel: '中间状态',
    }
  )
})

test('diagram labels stay short while preserving cancellation, reversal, and conditional rework semantics', () => {
  const salesOrder = flow('source.sales_order')
  const submit = transition(salesOrder, 'draft->submitted')
  assert.equal(submit.action, 'execute_sales_order_acceptance_submit')
  assert.equal(getDevFlowStateTransitionDiagramLabel(submit), '提交')
  assert.equal(
    getDevFlowStateTransitionDiagramLabel(
      transition(salesOrder, 'submitted->canceled')
    ),
    '取消 · 终止'
  )

  const shipment = flow('fact.shipment')
  const reversedShipment = transition(shipment, 'SHIPPED->CANCELLED')
  assert.equal(
    getDevFlowStateTransitionDiagramLabel(reversedShipment),
    '取消 · 终止 · 冲正'
  )
  assert.equal(
    getDevFlowStateTransitionPresentation(shipment, reversedShipment).groupKey,
    'correction'
  )

  const production = flow('fact.production')
  const rework = transition(production, 'DRAFT->POSTED')
  assert.equal(
    getDevFlowStateTransitionDiagramLabel(rework),
    '过账（返工按条件）'
  )
  assert.equal(
    getDevFlowStateTransitionPresentation(production, rework).conditional,
    true
  )
  assert.equal(
    getDevFlowStateTransitionPresentation(production, rework).condition,
    '仅当本次生产事实登记为“返工”时；其他类型仍按正常过账路径理解。'
  )
  assert.doesNotMatch(
    getDevFlowStateTransitionPresentation(production, rework).condition,
    /[_=]/u
  )
})

test('state rules distinguish branches without implying a completed execution', () => {
  for (const source of [flow('source.sales_order'), flow('workflow.task'), flow('fact.production')]) {
    const model = buildDevFlowStateRuleGraph(source)
    const graph = buildBusinessFlowMermaid(model)
    assert.equal(graph.edges.length, source.transitions.length)
    assert(model.edges.some((edge) => edge.branch), source.key)
    assert.doesNotMatch(graph.chart, /fa:|diagramSuccess|diagramDanger|stroke:#/u)
    for (const edge of model.edges) {
      assert.equal(edge.branch, getDevFlowStateTransitionPresentation(source, source.transitions.find((item) => item.key === edge.key)).isExceptional)
    }
  }
})

test('状态图只给明确的异常路径和专属目标加色', () => {
  const engineering = buildDevFlowStateRuleGraph(flow('source.engineering_material_request'))
  assert.deepEqual(engineering.edges.filter(({ warning }) => warning).map(({ to }) => to), ['REJECTED', 'REJECTED'])
  assert.deepEqual(engineering.nodes.filter(({ risk }) => risk).map(({ key }) => key), ['REJECTED'])
  const { chart } = buildBusinessFlowMermaid(engineering)
  assert.match(chart, /class E1 diagramWarningWire/u)
  assert.match(chart, /class E3 diagramWarningWire/u)
  assert.doesNotMatch(chart, /class E[02] |class N2 diagramBranch/u)

  const finance = buildDevFlowStateRuleGraph(flow('fact.finance'))
  assert(finance.edges.some((edge) => edge.to === 'POSTED' && edge.warning))
  assert.equal(finance.nodes.find(({ key }) => key === 'POSTED').risk, false)
  const production = buildDevFlowStateRuleGraph(flow('fact.production'))
  const conditional = production.edges.find(({ from, to }) => from === 'DRAFT' && to === 'POSTED')
  assert.equal(conditional.branch, true)
  assert.equal(conditional.warning, false)
})

test('用料退回保留异常分类，同接口下的业务动作仍可区分', () => {
  const materials = flow('source.engineering_material_request')
  const rejections = materials.transitions.filter((item) => getDevFlowStateTransitionPresentation(materials, item).isExceptional)
  assert.deepEqual(rejections.map((item) => item.key), ['SUBMITTED->REJECTED', 'BOSS_APPROVED->REJECTED'])
  assert.deepEqual(rejections.map(getDevFlowStateTransitionDiagramLabel), ['老板退回用料 · 不通过', '财务退回用料 · 不通过'])
  assert.equal(new Set(materials.transitions.map(getDevFlowStateTransitionDiagramLabel)).size, 4)
  const graph = buildBusinessFlowMermaid(buildDevFlowStateRuleGraph(materials), { detailed: true })
  assert.match(graph.chart, /已批准采购<br\/><span class='erp-mermaid-node-caption'>按供应商生成采购单<\/span>/u)
  assert.match(graph.chart, /已退回<br\/><span class='erp-mermaid-node-caption'>工程修改后重提<\/span>/u)
  assert.deepEqual(graph.nodes.map((node) => node.description), materials.states.map((item) => item.summary))
  assert.equal(graph.edges.filter((edge) => edge.from === 'REJECTED').length, 0)
})

test('有条件的返工保留正常过账与条件异常说明', () => {
  const production = flow('fact.production')
  const post = transition(production, 'DRAFT->POSTED')
  assert.equal(getDevFlowStateTransitionPresentation(production, post).isExceptional, true)
  assert.equal(getDevFlowStateTransitionPresentation(production, post).groupKey, 'normal')
  assert.equal(getDevFlowStateTransitionPresentation(production, post).conditional, true)
  assert(listDevFlowStatePathGroups(production).some((item) => item.key === 'normal'))
  assert.match(renderStateGraph(production), /过账/u)
  const adjustment = flow('fact.inventory_operation')
  assert.equal(getDevFlowStateTransitionPresentation(adjustment, transition(adjustment, 'DRAFT->SUBMITTED')).groupKey, 'correction')
})

test('流程结束使用中性结果维度，补偿结束不冒充成功或单一取消', () => {
  const runtime = flow('process.instance')
  const complete = transition(runtime, 'active->completed')
  const stopped = transition(runtime, 'blocked->completed')
  assert.equal(runtime.states.find((item) => item.key === 'completed').label, '已结束')
  assert.deepEqual(complete.outcomeKeys, ['succeeded', 'rejected', 'cancelled', 'compensated'])
  assert.deepEqual(stopped.outcomeKeys, ['cancelled', 'compensated'])
  for (const edge of [complete, stopped]) {
    const presentation = getDevFlowStateTransitionPresentation(runtime, edge)
    assert.equal(presentation.groupKey, 'outcome')
    assert.match(presentation.condition, /补偿结束/u)
    assert.match(presentation.condition, /结束不代表成功/u)
    assert.equal(presentation.isExceptional, true)
  }
  assert.equal(getDevFlowStateTransitionPresentation(runtime, transition(runtime, 'blocked->active')).groupKey, 'pause_restore')
})

test('state rule Mermaid fails closed when catalog transitions reference an unknown state', () => {
  const salesOrder = flow('source.sales_order')
  assert.throws(
    () =>
      renderStateGraph({
        ...salesOrder,
        transitions: [
          ...salesOrder.transitions,
          { ...salesOrder.transitions[0], key: 'unknown-endpoint', from: 'missing-state' },
        ],
      }),
    /Unknown business graph endpoint/u
  )
})

test('related-view projection only creates exact catalog-backed destinations', () => {
  const salesTargets = buildDevFlowStateRelatedViews(
    DEV_FLOW_STATE_CATALOG,
    flow('source.sales_order')
  )
  assert.deepEqual(
    salesTargets.chains.map((item) => [item.chainKey, item.nodeKey]),
    [
      ['sales_to_production', 'sales_order'],
      ['finance_payment_and_reversal', 'payment_order'],
    ]
  )
  assert.deepEqual(salesTargets.facts, [])
  assert.deepEqual(Object.keys(salesTargets), ['chains', 'facts'])

  const shipmentTargets = buildDevFlowStateRelatedViews(
    DEV_FLOW_STATE_CATALOG,
    flow('fact.shipment')
  )
  assert.deepEqual(
    shipmentTargets.facts.map((item) => item.factKey),
    ['fact.shipment']
  )
  assert.deepEqual(
    shipmentTargets.chains.map((item) => [item.chainKey, item.nodeKey]),
    [
      ['delivery_to_settlement', 'shipment_draft'],
      ['delivery_to_settlement', 'shipped'],
      ['delivery_to_settlement', 'shipment_cancelled'],
    ]
  )
})

test('继续入库仍为已过账，原状态内的动作不重复计入进入与离开', () => {
  const receipt = flow('fact.purchase_receipt')
  const summary = buildDevFlowStateNodeSummary(receipt, receipt.states.find(({ key }) => key === 'POSTED'))
  assert.deepEqual(summary.incoming.map((item) => item.from), ['DRAFT'])
  assert.deepEqual(summary.outgoing.map((item) => item.to), ['CANCELLED'])
  assert.deepEqual(summary.retained.map((item) => item.key), ['POSTED->POSTED'])
})

test('业务进度分组覆盖全部状态且不添加跨来源转换', () => {
  const projection = flow('workflow.business_projection')
  const graph = buildDevFlowStateRuleGraph(projection)
  assert.deepEqual(graph.groups.flatMap((group) => group.nodeKeys).sort(), projection.states.map((item) => item.key).sort())
  assert.equal(graph.edges.length, 0)
  assert.doesNotMatch(buildBusinessFlowMermaid(graph).chart, /-->|-\.->/u)
})

test('state diagrams retain disconnected states, terminals and every registered transition', () => {
  for (const source of DEV_FLOW_STATE_CATALOG.flows) {
    const model = buildDevFlowStateRuleGraph(source)
    const graph = buildBusinessFlowMermaid(model)
    assert.deepEqual(graph.nodes.map((node) => node.key), source.states.map((state) => state.key))
    assert.deepEqual(graph.edges.map(({ from, to }) => [from, to]), source.transitions.map(({ from, to }) => [from, to]))
    assert.deepEqual(model.nodes.filter((node) => node.kind === 'terminal').map((node) => node.key).sort(), [...source.terminalStates].sort())
  }
})

test('独立冲正按纠正转换画线，混合取消与冲正仍保留终止含义，重开不染成异常', () => {
  const kind = (source, key) => buildBusinessFlowMermaid(buildDevFlowStateRuleGraph(flow(source)))
    .connections.edges.find((edge) => edge.key === key).kind
  assert.equal(kind('source.production_exception_execution', 'APPLIED->REVERSED'), 'correction')
  assert.equal(kind('fact.finance_payment', 'POSTED->REVERSED'), 'correction')
  assert.equal(kind('fact.production', 'POSTED->CANCELLED'), 'exception')
  assert.equal(kind('fact.finance', 'SETTLED->POSTED'), 'return')
})
