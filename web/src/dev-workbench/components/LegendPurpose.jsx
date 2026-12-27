import { diagramNotations } from '@/common/components/diagram/diagramNotation.mjs'
import { BUSINESS_EXAMPLE } from '../config/devVisualization.mjs'

// 标准名称和参考范围沿用当前记法，项目自行约定的读法单独标注。
export function ProjectConvention({ children }) {
  if (!children) throw new Error('图例主题缺少项目约定说明')
  return <span className="erp-legend-purpose" data-legend-purpose="project">项目约定 · {children}</span>
}

export function LegendGuideHeading({ topic, notation, children }) {
  const badge = diagramNotations[notation]?.badge
  return (
    <header>
      {children || <h3>{topic.label} · 图例说明</h3>}
      {badge && <span className="erp-legend-notation">{badge}</span>}
      <ProjectConvention>{topic.convention}</ProjectConvention>
      {!children && <span>{topic.hint}</span>}
    </header>
  )
}

export function ExampleLabel() {
  return <span className="erp-legend-purpose" data-legend-purpose="example">{BUSINESS_EXAMPLE}</span>
}

export function ExampleHeading({ children }) {
  return <><ExampleLabel /><h3>{children}</h3></>
}
