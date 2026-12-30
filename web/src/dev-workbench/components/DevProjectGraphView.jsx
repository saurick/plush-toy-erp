import React, { useMemo } from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { integrationBoundaryGraph } from '../config/devProjectGraph.mjs'
import { DEV_INTEGRATION_ROUTE } from '../config/devRoutes.mjs'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'
import '../styles/dev-project-relationships.css'

export default function DevProjectGraphView({ selectedNodeId, onNodeSelect }) {
  const graph = useMemo(() => integrationBoundaryGraph(selectedNodeId), [selectedNodeId])
  const node = graph?.nodes.find(({ id }) => id === graph.focus)
  const params = new URLSearchParams({ view: 'architecture', architectureTab: 'relationships', model: 'dag', example: 'integration' })
  if (node) params.set('node', node.id)
  const to = `${DEV_INTEGRATION_ROUTE}?${params}`
  return (
    <WorkbenchSection
      className="erp-dev-project-relationships"
      title="接入边界图"
      actions={<DevReadingLink buttonType="default" to={to} fromLabel="接入指引" directoryDestination={(href) => href === to}>查看完整关系图</DevReadingLink>}
    >
      {!node ? <p role="status">该接入节点未登记，请在完整关系图中核对。</p> : (
        <>
          <section className="erp-dev-project-relationships__node" aria-label="节点关系说明" aria-live="polite">
            <h3>{node.label}</h3>
            <p>{node.description}</p>
          </section>
          <DiagramViewer
            graph={graph}
            notation={graph.notation}
            label="项目关系图"
            nativeSize
            interactiveNodes={graph.nodes}
            interactiveEdges={graph.connections.edges}
            selectedNodeId={node.id}
            onNodeSelect={(id) => { if (id && id !== node.id) onNodeSelect(id) }}
            showSourceOnError={false}
          />
          <p className="erp-dev-project-relationships__caption">点选节点查看直接来源与去向。虚线表示验证关联或尚未实施的接入。</p>
        </>
      )}
    </WorkbenchSection>
  )
}
