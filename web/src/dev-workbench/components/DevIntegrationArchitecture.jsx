import React, { lazy, Suspense } from 'react'
import { Button } from 'antd'
import { Link } from 'react-router-dom'
import DevTaskNav from './DevTaskNav.jsx'
import DevSourceReferences from './DevSourceReferences.jsx'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'
import { PurchaseEntityExample } from './DevVisualizationDiagramExamples.jsx'
import BusinessFlowDiagram from './flow-state/BusinessFlowDiagram.jsx'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { DEV_DEVELOPMENT_RESOURCES_ROUTE, devFlowExplorerChainURL } from '../config/devRoutes.mjs'

const PurchaseSequence = lazy(() => import('./DevVisualizationSequenceExample.jsx'))
const ARCHITECTURE_TABS = [
  { value: 'sequence', label: '请求时序' },
  { value: 'entities', label: 'ERD 实体关系' },
  { value: 'lineage', label: '数据血缘' },
]
const PURCHASE_CHAIN = DEV_FLOW_STATE_CATALOG.businessChains.find(({ key }) => key === 'purchase_to_inventory')
const SOURCE_TYPES = {
  source_document: 'document',
  process_definition: 'business_action',
  workflow_task: 'task',
  fact_ledger: 'result',
}
const PURCHASE_LINEAGE = {
  direction: 'LR',
  nodes: PURCHASE_CHAIN.nodes.map(({ key, label, layer }) => ({ key, label, type: SOURCE_TYPES[layer] || 'document' })),
  edges: PURCHASE_CHAIN.edges.map(({ key, from, to, label, kind }) => ({
    key, from, to, label, kind: kind === 'returns' ? 'rejected' : 'default',
  })),
}

function PurchaseLineage({ selectedKey, onSelect }) {
  const node = PURCHASE_CHAIN.nodes.find(({ key }) => key === selectedKey) || PURCHASE_CHAIN.nodes[0]
  const input = PURCHASE_CHAIN.edges.filter(({ to }) => to === node.key)
  const output = PURCHASE_CHAIN.edges.filter(({ from }) => from === node.key)
  const sources = [node, ...PURCHASE_CHAIN.steps.filter(({ fromNodeKey, toNodeKey }) => [fromNodeKey, toNodeKey].includes(node.key))]
    .flatMap(({ sourceRefs }) => sourceRefs)
  return (
    <WorkbenchSection flat title="采购入库与应付 · 来源与事实">
      <BusinessFlowDiagram flow={PURCHASE_LINEAGE} label="采购入库与应付的数据来源" selectedKey={node.key} onSelect={onSelect} relationships />
      <h3>{node.label}</h3>
      {[['从哪里来', input], ['形成什么', output]].map(([label, items]) => items.length ? (
        <section key={label} aria-label={label}>
          <strong>{label}</strong>
          <ul>{items.map(({ key, label: relation }) => <li key={key}>{relation}</li>)}</ul>
        </section>
      ) : null)}
      <DevSourceReferences references={sources} />
      <DevReadingLink to={devFlowExplorerChainURL(PURCHASE_CHAIN.key, node.key)} fromLabel="数据血缘">在采购链中定位本节点</DevReadingLink>
    </WorkbenchSection>
  )
}

export default function DevIntegrationArchitecture({ requestedView, selectedLineage, onPatch, onReturnToMethod }) {
  const view = ARCHITECTURE_TABS.find(({ value }) => value === requestedView)?.value || 'sequence'
  return (
    <>
      <div className="erp-dev-overview-library__subnav">
        <DevTaskNav ariaLabel="架构与数据内容" idPrefix="dev-integration-architecture" items={ARCHITECTURE_TABS} value={view} onChange={(value) => { if (value !== view) onPatch({ architecture: value }) }} compact />
        <Link to={`${DEV_DEVELOPMENT_RESOURCES_ROUTE}?view=relationships&example=architecture`}>项目关系图</Link>
        {onReturnToMethod ? <Button type="link" size="small" onClick={onReturnToMethod}>返回所选接口</Button> : null}
      </div>
      <section id={`dev-integration-architecture-panel-${view}`} role="tabpanel" aria-labelledby={`dev-integration-architecture-tab-${view}`}>
        {view === 'sequence' ? (
          <Suspense fallback={<p role="status">正在读取采购入库请求时序…</p>}>
            <PurchaseSequence contract title="采购入库请求时序" />
          </Suspense>
        ) : view === 'entities' ? <PurchaseEntityExample extended title="采购、质量、库存与财务表关系" />
          : <PurchaseLineage selectedKey={selectedLineage} onSelect={(key) => onPatch({ lineage: key }, true)} />}
      </section>
    </>
  )
}
