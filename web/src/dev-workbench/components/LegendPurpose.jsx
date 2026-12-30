import { diagramNotations } from '@/common/components/diagram/diagramNotation.mjs'
import { BUSINESS_EXAMPLE } from '../config/devVisualization.mjs'
import { figureKinds } from '../config/devFigureUsage.mjs'

// 架构专题也演示依赖图、脑图和流程图，选中示例时按其记法显示图种。
const systemKinds = {
  dependency: figureKinds.relations,
  structure: figureKinds.relations,
  mindmap: figureKinds.hierarchy,
  flowchart: figureKinds.flow,
}

function guideTitle(topic, notation) {
  if (topic.value === 'symbols') return topic.label
  if (topic.value === 'system') return systemKinds[notation] ?? topic.kind
  return `${topic.kind} · ${topic.label}`
}

// 标准名称和参考范围沿用当前记法，项目自行约定的读法单独标注。
export function ProjectConvention({ children }) {
  if (!children) throw new Error('图例主题缺少项目约定说明')
  return <span className="erp-legend-purpose" data-legend-purpose="project">项目约定 · {children}</span>
}

export function LegendGuideHeading({ topic, notation, children }) {
  const badge = diagramNotations[notation]?.badge
  return (
    <header>
      {children || <h3>{guideTitle(topic, notation)}</h3>}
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
