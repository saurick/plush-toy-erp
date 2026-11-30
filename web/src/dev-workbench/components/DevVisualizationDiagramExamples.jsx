import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { getDevFlowStateMachine } from '../config/devFlowStateCatalog.mjs'
import { DEV_DEVELOPMENT_RESOURCES_ROUTE } from '../config/devRoutes.mjs'
import { DEV_SYSTEM_ARCHITECTURE_SUMMARY } from '../config/devSystemArchitecture.mjs'
import { buildDevFlowStateRuleGraph } from '../pages/devFlowStateRulePresentation.mjs'
import GraphExample from './DevVisualizationGraphExample.jsx'
import DevVisualizationMermaid from './DevVisualizationMermaid.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'

const productionOrder = getDevFlowStateMachine('source.production_order')
const productionGraph = buildDevFlowStateRuleGraph(productionOrder)
const cancellationReceipt = '取消须填写原因，成功后保存操作回执。'
const productionRuleCopy = new Map([
  ['取消必须提供正式原因并走生产订单 receipt。', `${cancellationReceipt}已有未取消的生产事实时，尚未满足取消条件。`],
  ['存在生效事实、WIP 或关联任务时失败关闭。', `${cancellationReceipt}已有未取消的生产事实、尚未结束的排产任务、未结异常处置或活动中的在制品时，尚未满足取消条件。`],
  ['关闭前校验 WIP、事实和关联任务门禁。', '关闭前核对排产任务、未结异常、在制品和待处理的生产记录。仍有未完成的成品数量时须填写关闭原因。'],
])
const productionEdges = productionGraph.edges.map((edge) => ({
  ...edge,
  condition: productionRuleCopy.get(edge.condition) ?? edge.condition,
}))
const PRODUCTION_ORDER = {
  ...productionGraph,
  edges: productionEdges,
  nodes: productionGraph.nodes.map((state) => ({
    ...state,
    description: [
      state.summary,
      ...productionEdges.filter(({ to }) => to === state.key).map(({ from, condition }) =>
        `${productionGraph.nodes.find(({ key }) => key === from).label}转入时，${condition}`
      ),
    ].join(' '),
  })),
}

export function ProductionStateExample({ title }) {
  return (
    <GraphExample
      flow={PRODUCTION_ORDER}
      initial={productionOrder.initialStates[0]}
      title={title}
      description="规则示例"
      legend="点状态查看含义，点连线标签查看转换条件。"
      relationships
    />
  )
}

const dependencyKeys = new Set(['desktop', 'application', 'postgres', 'attachments'])
const ARCHITECTURE_DEPENDENCIES = {
  direction: DEV_SYSTEM_ARCHITECTURE_SUMMARY.direction,
  nodes: DEV_SYSTEM_ARCHITECTURE_SUMMARY.nodes
    .filter(({ id }) => dependencyKeys.has(id))
    .map(({ id, ...node }) => ({ ...node, key: id })),
  edges: DEV_SYSTEM_ARCHITECTURE_SUMMARY.edges
    .filter(({ from, to }) => dependencyKeys.has(from) && dependencyKeys.has(to))
    .map((edge) => ({ ...edge, description: DEV_SYSTEM_ARCHITECTURE_SUMMARY.nodes.find(({ id }) => id === edge.to).description })),
}

export function ArchitectureDependencyExample({ title }) {
  return (
    <GraphExample
      flow={ARCHITECTURE_DEPENDENCIES}
      initial="application"
      title={title}
      description="架构示例"
      legend="箭头指向被调用、读写的一方，圆柱表示数据库或附件存储。"
      footer={<Link to={`${DEV_DEVELOPMENT_RESOURCES_ROUTE}?view=relationships&example=architecture`}>查看系统架构总览</Link>}
      relationships
    />
  )
}

const PURCHASE_ENTITIES = [
  { id: 'PurchaseOrder', label: '采购单', description: '一张采购单可包含多条采购明细。' },
  { id: 'PurchaseItem', label: '采购明细', description: '同一条采购明细可以分批到货，关联多条入库明细。' },
  { id: 'ReceiptItem', label: '入库明细', description: '每条入库明细属于一张采购入库单。存储允许采购来源为空，从采购订单登记时必须指定来源采购行。' },
  { id: 'PurchaseReceipt', label: '采购入库单', description: '一张采购入库单可包含多条入库明细。' },
]
const PURCHASE_ENTITY_GRAPH = [
  'erDiagram',
  '  direction LR',
  ...PURCHASE_ENTITIES.map(({ id, label }) => `  ${id}["${label}"]`),
  '  PurchaseOrder ||--o{ PurchaseItem : 包含',
  '  PurchaseItem |o..o{ ReceiptItem : 采购来源',
  '  PurchaseReceipt ||--o{ ReceiptItem : 包含',
].join('\n')

export function PurchaseEntityExample({ title }) {
  const [selected, setSelected] = useState(PURCHASE_ENTITIES[0].id)
  const node = PURCHASE_ENTITIES.find(({ id }) => id === selected)
  return (
    <WorkbenchSection flat description="数据关系示例">
      <DevVisualizationMermaid
        chart={PURCHASE_ENTITY_GRAPH}
        label={title}
        interactiveNodes={PURCHASE_ENTITIES}
        selectedNodeId={selected}
        onNodeSelect={setSelected}
      />
      <p>短竖线表示一，分叉端表示多，圆圈表示关联可以为空。</p>
      <p>一张采购单包含多条采购明细。一张采购入库单包含多条入库明细。一个采购明细可以分批到货，关联多条入库明细。</p>
      <p className="erp-dev-visualization__readout" role="status"><strong>{node.label}</strong>：{node.description}</p>
    </WorkbenchSection>
  )
}
