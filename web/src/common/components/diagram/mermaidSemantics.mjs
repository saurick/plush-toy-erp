import { ERP_DARK_PALETTE, ERP_LIGHT_PALETTE } from '../../theme/erpThemePalette.mjs'
import { DIAGRAM_DOMAINS, DIAGRAM_NODE_FILL_CLASSES, DIAGRAM_NODE_FILLS, DIAGRAM_NODE_TYPES } from './diagramSemantics.mjs'
import { connectionType, MERMAID_WIRE_CLASSES } from './diagramConnections.mjs'
import { getMermaidDirection } from './mermaidViewport.mjs'

export function prepareMermaidSource(source, { mode, htmlLabels = true, detailed = false, workbenchFlow = false, notation } = {}) {
  if (!getMermaidDirection(source)) return source
  const palette = mode === 'dark' ? ERP_DARK_PALETTE : ERP_LIGHT_PALETTE
  const styles = {
    bpmnEnd: `stroke:${palette.textMuted},stroke-width:3.5px`,
    diagramFocus: `stroke:${palette.info},stroke-width:2px`,
    diagramSuccess: `stroke:${palette.success},stroke-width:2px`,
    diagramWarning: `stroke:${palette.warning},stroke-width:2px`,
    diagramDanger: `stroke:${palette.danger},stroke-width:2px`,
    diagramMuted: `stroke:${palette.textMuted},stroke-dasharray:2 4`,
    diagramBranch: `stroke:${palette.warning},stroke-dasharray:6 4`,
    // Stadiums paint overlapping paths, so a single closed outline keeps their shape legible.
    diagramBranchTerminal: `stroke:${palette.warning},stroke-width:2px,stroke-dasharray:0`,
  }
  for (const [domain, { color }] of Object.entries(DIAGRAM_DOMAINS)) {
    styles[`diagramDomain_${domain}`] = `stroke:${color},stroke-width:1.5px`
  }
  const used = (name) => new RegExp(`\\b${name}\\b`, 'u').test(source)
  const neutralFill = detailed || workbenchFlow ? '' : `fill:${palette.surfaceSoft},`
  const definitions = Object.entries(styles)
    .filter(([name]) => used(name))
    .map(([name, style]) => `classDef ${name} ${neutralFill}color:${palette.text},${style}`)
  if (detailed) {
    const fills = DIAGRAM_NODE_FILLS[mode === 'dark' ? 'dark' : 'light']
    for (const [role, name] of Object.entries(DIAGRAM_NODE_FILL_CLASSES)) {
      if (used(name)) definitions.push(`classDef ${name} fill:${fills[role]}`)
    }
  }
  for (const [kind, name] of Object.entries(MERMAID_WIRE_CLASSES)) {
    const type = connectionType(kind, notation)
    if (used(name)) definitions.push(`classDef ${name} stroke:${palette[type.tone]},stroke-dasharray:${notation === 'bpmn' ? '0' : type.dash || '0'}`)
  }
  // SVG text labels (paper/export) retain the written type without icon-font syntax.
  const chart = htmlLabels ? source : source.replace(/fa:fa-erp-([a-z-]+)\s*/gu, (match, name) =>
    Object.hasOwn(DIAGRAM_NODE_TYPES, name.replaceAll('-', '_')) ? '' : match)
  return [chart, ...definitions].join('\n')
}

// Mermaid 原生状态图的箭头以尖端定位，流程图的箭头以 viewBox 中心定位。
// 先按各自的坐标系画开放箭头，让标签避让和导出都使用实际笔画。
export function applyStateArrowheads(svg, palette) {
  const markers = new Map([...svg.querySelectorAll('marker[id]')].map((marker) => [marker.id, marker]))
  for (const edge of svg.querySelectorAll('path[marker-end]')) {
    const id = edge.getAttribute('marker-end').match(/#([^)"']+)/u)?.[1]
    const marker = markers.get(id)
    const head = marker?.querySelector('path')
    if (!head) continue
    edge.style.strokeDasharray = 'none'
    const frame = marker.viewBox.baseVal
    const y = marker.refY.baseVal.value
    const tip = frame.width ? frame.x + frame.width - 1 : marker.refX.baseVal.value
    const tail = frame.width ? frame.x + 1 : tip - marker.markerWidth.baseVal.value / 2
    head.setAttribute('d', `M${tail} 1 L${tip} ${y} L${tail} ${2 * y - 1}`)
    head.setAttribute('fill', 'none')
    head.style.fill = 'none'
    head.style.stroke = head.getAttribute('stroke') || edge.style.stroke || palette.textMuted
    head.style.strokeWidth = '1.6'
    head.style.strokeDasharray = 'none'
  }
}
