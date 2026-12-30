import React from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { WorkbenchDiagramCanvas } from '../WorkbenchDiagramCanvas.jsx'

// 只对实际有向连线生成图例，分段条与金额增减线不表示业务流转。
export function stepLegend(labels, relation, links = []) {
  const nodes = labels.map((label, index) => ({ key: String(index), label }))
  return {
    nodes,
    labels: { main: relation },
    edges: nodes.slice(1).flatMap((node, i) => links[i]?.tone === 'blocked' ? [] : [{
      key: String(i),
      from: nodes[i].key,
      to: node.key,
      kind: 'main',
      label: links[i]?.label || relation,
      accessibleLabel: `${nodes[i].label} → ${node.label}`,
    }]),
  }
}

// 算例和当前对象的原图共用取景、全屏与导出。数轴、日期及计算步骤保留原有阅读方向。
export default function FormulaDiagram({ title, notation, connections, legendItems, formulaSlot, children }) {
  return (
    <DiagramViewer
      title={title}
      heading={{ section: true }}
      formulaSlot={formulaSlot}
      connectionLegend={connections}
      legendItems={legendItems}
      connectionScope={title}
      diagramKind="illustration"
      notation={notation}
      renderer={WorkbenchDiagramCanvas}
      layout="fluid"
      fixedLayoutReason="按图中刻度或步骤顺序阅读"
    >
      {children}
    </DiagramViewer>
  )
}
