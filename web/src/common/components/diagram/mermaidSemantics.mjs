import { ERP_DARK_PALETTE, ERP_LIGHT_PALETTE } from '../../theme/erpThemePalette.mjs'
import { DIAGRAM_DOMAINS, DIAGRAM_NODE_FILL_CLASSES, DIAGRAM_NODE_FILLS, DIAGRAM_NODE_TYPES } from './diagramSemantics.mjs'
import { CONNECTIONS, MERMAID_WIRE_CLASSES } from './diagramConnections.mjs'
import { getMermaidDirection } from './mermaidViewport.mjs'

export function prepareMermaidSource(source, { mode, htmlLabels = true, detailed = false, workbenchFlow = false } = {}) {
  if (!getMermaidDirection(source)) return source
  const palette = mode === 'dark' ? ERP_DARK_PALETTE : ERP_LIGHT_PALETTE
  const styles = {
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
    const type = CONNECTIONS[kind]
    if (used(name)) definitions.push(`classDef ${name} stroke:${palette[type.tone]},stroke-dasharray:${type.dash || '0'}`)
  }
  // SVG text labels (paper/export) retain the written type without icon-font syntax.
  const chart = htmlLabels ? source : source.replace(/fa:fa-erp-([a-z-]+)\s*/gu, (match, name) =>
    Object.hasOwn(DIAGRAM_NODE_TYPES, name.replaceAll('-', '_')) ? '' : match)
  return [chart, ...definitions].join('\n')
}
