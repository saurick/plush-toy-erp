import React from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import purchaseSchema from '../../../../server/docs/database/销售与采购.md?raw'
import inventorySchema from '../../../../server/docs/database/库存与质检.md?raw'
import financeSchema from '../../../../server/docs/database/出货与财务.md?raw'
import { databaseDictionaryTable, documentedRelationshipGraph } from '../config/devDatabaseDictionary.mjs'
import { getDevFlowStateMachine } from '../config/devFlowStateCatalog.mjs'
import { DEV_DEVELOPMENT_RESOURCES_ROUTE } from '../config/devRoutes.mjs'
import { DEV_SYSTEM_ARCHITECTURE_SUMMARY } from '../config/devSystemArchitecture.mjs'
import { buildDevFlowStateRuleGraph } from '../pages/devFlowStateRulePresentation.mjs'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import GraphExample from './DevVisualizationGraphExample.jsx'
import DevVisualizationMermaid from './DevVisualizationMermaid.jsx'
import { WorkbenchNotice, WorkbenchSection } from './WorkbenchPattern.jsx'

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

const purchaseEntities = (names) => names
  .map(databaseDictionaryTable)
  .map((table) => ({ ...table, id: table.name, label: table.title, description: table.purpose }))
const PROCUREMENT_TABLES = ['purchase_orders', 'purchase_order_items', 'purchase_receipt_items', 'purchase_receipts']
const PURCHASE_ENTITIES = purchaseEntities(PROCUREMENT_TABLES)
const EXTENDED_PURCHASE_ENTITIES = purchaseEntities([...PROCUREMENT_TABLES, 'quality_inspections', 'inventory_lots', 'inventory_txns', 'finance_facts'])
const entitySources = {
  'server/docs/database/销售与采购.md': purchaseSchema,
  'server/docs/database/库存与质检.md': inventorySchema,
  'server/docs/database/出货与财务.md': financeSchema,
}
const PURCHASE_ENTITY_GRAPH = documentedRelationshipGraph(PURCHASE_ENTITIES, entitySources)
const EXTENDED_PURCHASE_ENTITY_GRAPH = documentedRelationshipGraph(EXTENDED_PURCHASE_ENTITIES, entitySources)

export function PurchaseEntityExample({ title, rememberReadingPosition, extended = false }) {
  const location = useLocation()
  const navigate = useNavigate()
  const search = new URLSearchParams(location.search)
  const entities = extended ? EXTENDED_PURCHASE_ENTITIES : PURCHASE_ENTITIES
  const graph = extended ? EXTENDED_PURCHASE_ENTITY_GRAPH : PURCHASE_ENTITY_GRAPH
  const node = entities.find(({ id }) => id === search.get('table')) || entities[0]
  const select = (id) => {
    if (id === node.id) return
    search.set('table', id)
    navigate({ pathname: location.pathname, search: search.toString(), hash: location.hash }, {
      replace: true, state: location.state, preventScrollReset: true,
    })
  }
  if (!graph) return <WorkbenchNotice tone="error" title="采购表关系待核对" description="当前生成的数据库说明缺少字段或外键定义。" />
  return (
    <WorkbenchSection flat description="采购表关系 · Ent 生成结构">
      <DevVisualizationMermaid
        chart={graph}
        label={title}
        interactiveNodes={entities}
        selectedNodeId={node.id}
        onNodeSelect={select}
      />
      <p>短竖线表示一，分叉端表示多，圆圈表示关联可以为空。</p>
      <p className="erp-dev-visualization__readout" role="status"><strong>{node.label}</strong> {node.description}</p>
      <Link
        to={buildDevDocsLocation({ path: node.document, headingId: node.anchor })}
        data-visualization-focus={`table-fields-${node.id}`}
        onClick={rememberReadingPosition}
      >
        查看{node.label}字段与约束
      </Link>
    </WorkbenchSection>
  )
}
