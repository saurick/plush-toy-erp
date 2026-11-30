import React, { useMemo, useState } from 'react'
import DiagramTypeLegend from '@/common/components/diagram/DiagramTypeLegend.jsx'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import DevVisualizationMermaid from './DevVisualizationMermaid.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'

export default function GraphExample({ flow, initial, title, description, legend, actions, footer, relationships = false }) {
  const graph = useMemo(() => {
    const result = buildBusinessFlowMermaid({
      ...flow,
      nodes: flow.nodes.map((node) => ({ ...node, summary: node.description || node.summary })),
    })
    const labels = new Map(flow.nodes.map(({ key, label }) => [key, label]))
    const edges = result.edges.map((edge, index) => {
      const source = flow.edges[index]
      const from = labels.get(edge.from)
      const to = labels.get(edge.to)
      return {
        ...edge,
        label: `${from} → ${to}${source.label ? ` · ${source.label}` : ''}`,
        description: source.condition || source.description || `从${from}指向${to}。`,
        selectId: edge.id,
      }
    })
    return { ...result, edges }
  }, [flow])
  const [selected, setSelected] = useState(() => graph.ids.get(initial))
  const item = graph.nodes.find(({ id }) => id === selected) ?? graph.edges.find(({ id }) => id === selected)
  return (
    <WorkbenchSection flat description={description} actions={actions} footer={footer}>
      <section aria-label={title} data-relationships={relationships || undefined}>
        <DevVisualizationMermaid
          chart={graph.chart}
          label={title}
          interactiveNodes={graph.nodes}
          interactiveEdges={graph.edges}
          selectedNodeId={selected}
          onNodeSelect={setSelected}
        />
        <DiagramTypeLegend types={graph.types} domains={graph.domains} />
        <p>{legend}</p>
      </section>
      {item ? <p className="erp-dev-visualization__readout" role="status"><strong>{item.label}</strong>{item.description && <>：{item.description}</>}</p> : null}
    </WorkbenchSection>
  )
}
