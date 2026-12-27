import { connectionLegendSections, connectionType, CONNECTION_TONES } from '../../common/components/diagram/diagramConnections.mjs'
import { resolveDiagramNotation } from '../../common/components/diagram/diagramNotation.mjs'
import { ERP_LIGHT_PALETTE } from '../../common/theme/erpThemePalette.mjs'
import { integrationMarks } from './devIntegrationLegend.mjs'
import { centerDiagramSvg } from '../../common/components/diagram/diagramBounds.mjs'
import { wireSegments } from '../../common/components/diagram/wireGeometry.mjs'
import { continuationBoxes, routeWires } from '../../common/components/diagram/wireRouting.mjs'
import { positionWireLabels } from '../../common/components/diagram/diagramRouting.mjs'
import { DIAGRAM_NODE_FILLS } from '../../common/components/diagram/diagramSemantics.mjs'

const escape = (value) => String(value).replace(/[&<>"']/gu, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[character])

const nodeRoles = { source: 'source', inventory: 'record', quality: 'process', finance: 'result' }
const nodeFills = Object.entries(nodeRoles).map(([tone, role]) => `
  :is(.ia-svg, .ia-symbol) .ia-${tone} { --ia-fill: ${DIAGRAM_NODE_FILLS.light[role]}; }
  :root[data-erp-theme='dark'] :is(.ia-svg, .ia-symbol) .ia-${tone} { --ia-fill: ${DIAGRAM_NODE_FILLS.dark[role]}; }`).join('')

const svgStyle = `
  .ia-svg { color: var(--integration-graph-text, #25302d); font-family: system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif; }
  .ia-svg text { fill: currentColor; font-size: 13px; }
  .ia-svg .ia-label { font-size: 14px; font-weight: 600; }
  .ia-svg .ia-minor { font-size: 12px; }
  .ia-svg .ia-code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12.5px; }
  ${nodeFills}
  :is(.ia-svg, .ia-symbol) .ia-source { --ia-stroke: var(--integration-graph-blue-line, #95b0c5); }
  :is(.ia-svg, .ia-symbol) .ia-inventory { --ia-stroke: var(--integration-graph-green-line, #a6c3b5); }
  :is(.ia-svg, .ia-symbol) .ia-quality { --ia-stroke: var(--integration-graph-purple-line, #bbabcc); }
  :is(.ia-svg, .ia-symbol) .ia-finance { --ia-stroke: var(--integration-graph-gold-line, #ccbb8a); }
  :is(.ia-svg, .ia-symbol) .ia-lane { --ia-fill: var(--integration-graph-lane, #f0f5fb); --ia-stroke: var(--integration-graph-blue-line, #a8bccc); }
  :is(.ia-svg, .ia-symbol) .ia-rect { fill: var(--ia-fill); stroke: var(--ia-stroke); }
  .ia-svg .ia-group-title { font-weight: 600; fill: var(--integration-graph-muted, #3f514b); }
  .ia-svg .ia-line { stroke: var(--integration-graph-line, #6d8078); stroke-width: 1.25; fill: none; }
  :is(.ia-svg, .ia-symbol) .ia-life { stroke: var(--integration-graph-life, #aabbb6); stroke-width: 1; stroke-dasharray: 5 4; }
  .ia-svg .ia-badge { fill: var(--integration-graph-badge, #fff); stroke: var(--integration-graph-border, #d4dfdc); }
  .ia-svg .ia-port { fill: var(--integration-graph-badge, #fff); stroke: var(--ia-stroke, #aabbb6); }
  .ia-svg .ia-transaction { fill: var(--integration-graph-activation, #d8e8f7); stroke: var(--integration-graph-blue-line, #91a9c0); }
  .ia-svg .ia-hit { fill: transparent; }
  .ia-svg .ia-edge-hit { fill: none; stroke: transparent; stroke-width: 16; }
  .ia-svg [data-architecture-item] { cursor: pointer; outline: none; }
  .ia-svg [data-architecture-item]:not([data-connection-action]):is(:focus-visible, [aria-pressed='true']) .ia-selectable { stroke: var(--integration-graph-active, #1b65ab); stroke-width: 2; }
  .ia-svg [data-architecture-item]:not([data-connection-action]):is(:hover, :focus-visible) .ia-hit { fill: var(--integration-graph-hover, #b6d1e950); }
  .ia-svg [data-connection-action] path.ia-line { stroke-width: var(--erp-wire-width, 1.25); }
  .ia-svg [data-connection-action] text { fill: var(--erp-wire-text, currentColor); }
  .ia-svg [data-connection-action] .ia-hit { fill: var(--erp-wire-bg, transparent); }
  .ia-svg [data-connection-action] .ia-badge { fill: var(--erp-wire-bg, var(--integration-graph-badge, #fff)); }
`

function rect(x, y, width, height, className, radius = 0) {
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" class="${className}"/>`
}

function text(x, y, label, className = '', anchor = 'start') {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${className}">${escape(label)}</text>`
}

function target(item, label, content, className = '', wire = null) {
  const id = escape(item.key)
  const relationMarker = wire === 'relation' ? ` data-architecture-relation="${id}"` : ''
  const action = wire ? ` data-connection-action="true" data-graph-edge="${id}"` : item.tone ? ` data-graph-node="${id}"` : ''
  return `<g role="button" tabindex="0" aria-label="${escape(label)}" aria-haspopup="dialog" class="${className}" data-architecture-item="${id}"${relationMarker}${action}><title>${escape(label)}</title>${content}</g>`
}

// 线、箭头和图例样张共用线型登记。独立 SVG 没有主题变量，使用相同的浅色值。
function lineStyle(kind, marker) {
  const { open, tone, dash } = connectionType(kind)
  const color = CONNECTION_TONES[tone].replace(')', `, ${ERP_LIGHT_PALETTE[tone]})`)
  const head = open
    ? `<path d="M1 1L7 4L1 7" fill="none" stroke="${color}" stroke-width="1.5"/>`
    : `<path d="M0 0L8 4L0 8Z" fill="${color}"/>`
  const id = `${marker}-${kind}`
  return {
    definition: `<marker id="${id}" viewBox="0 0 8 8" refX="7" refY="4" markerUnits="userSpaceOnUse" markerWidth="7.5" markerHeight="7.5" orient="auto">${head}</marker>`,
    attributes: `data-graph-edge-kind="${kind}" marker-end="url(#${id})" style="stroke:${color}"${dash ? ` stroke-dasharray="${dash}"` : ''}`,
  }
}

function arrow(d, attributes) {
  const path = escape(d)
  return `<path d="${path}" class="ia-edge-hit"/><path d="${path}" ${attributes} class="ia-line ia-selectable"/>`
}

const arrowInset = 7.5 * 7 / 8

function sequence(diagram, wires) {
  const { laneWidth, lifeEnd } = diagram
  const life = diagram.lanes.map(({ x, label }, index) => (
    `<g class="ia-lane"><path d="M${x} 65 V ${lifeEnd}" class="ia-life"/><g data-graph-node="${index}">${rect(x - laneWidth / 2, 23, laneWidth, 40, 'ia-rect', 6)}${text(x, 48, label, '', 'middle')}</g></g>`
  )).join('')
  const transaction = diagram.activation
  const activation = transaction
    ? rect(diagram.lanes[transaction.lane].x - 8, transaction.y, 16, transaction.end - transaction.y, 'ia-transaction')
    : ''
  const actions = diagram.messages.map((message) => {
    const x1 = diagram.lanes[message.from].x
    const x2 = diagram.lanes[message.to].x
    const start = Math.min(x1, x2)
    const contents = rect(start + 6, message.y - 24, Math.abs(x1 - x2) - 12, 20, 'ia-hit ia-selectable', 3) +
      arrow(`M ${x1} ${message.y} L ${x2} ${message.y}`, wires.get(message.key)) +
      text((x1 + x2) / 2, message.y - 8, `${message.number} ${message.label}`, '', 'middle')
    return target(message, `${message.number} ${message.label}`, contents, '', 'message')
  }).join('')
  const outcomes = diagram.outcomes.map(({ title, copy, x, y }) => (
    `<g class="ia-lane" data-architecture-outcome="${escape(title)}">${rect(x, y, 134, 43, 'ia-rect', 5)}${text(x + 10, y + 16, title, 'ia-minor')}${text(x + 10, y + 33, copy, 'ia-minor')}</g>`
  )).join('')
  return life + activation + actions + outcomes
}

function labelWidth(item) {
  return [...item.label].reduce((width, c) => width + (/\p{Script=Han}/u.test(c) ? 12 : 7), 14)
}

function relation(diagram, item, attributes, caption, { d, continuation }) {
  const from = diagram.nodes.find(({ key }) => key === item.from)
  const to = diagram.nodes.find(({ key }) => key === item.to)
  const [x, y] = caption?.label || item.route.at(-1)
  const lead = caption?.leader
  const leader = lead ? `<line class="ia-leader ia-line" x1="${lead[0]}" y1="${lead[1]}" x2="${lead[2]}" y2="${lead[3]}"/>` : ''
  const physical = diagram.key === 'entities'
  const label = `${from.label} → ${to.label} · ${item.fullLabel || item.label}`
  const badgeWidth = labelWidth(item)
  const badge = rect(x - badgeWidth / 2, y - 11.5, badgeWidth, 23, 'ia-badge ia-selectable', 6) + text(x, y + 4, item.label, 'ia-minor', 'middle')
  const parts = physical && !item.dashed ? wireSegments(d) : []
  const sockets = parts.length ? [parts[0].start, parts.at(-1).end]
    .map(({ x: px, y: py }) => `<circle cx="${px}" cy="${py}" r="4" class="ia-port"/>`).join('') : ''
  const line = arrow(d, attributes)
  const ports = continuation?.ports.map(({ x, y }) =>
    `<g data-wire-continuation="${escape(item.key)}" transform="translate(${x} ${y})"><circle r="11" class="ia-badge"/>${text(0, 4, continuation.number, 'ia-minor', 'middle')}</g>`).join('') || ''
  return target(item, label, sockets + line + leader + badge + ports, '', 'relation')
}

function entityCard(item) {
  const { x, y, width, height } = item
  const title = target({ key: item.key }, `${item.label}，查看详情`, `${rect(x, y, width, height, 'ia-rect ia-selectable', 2)
    }<path d="M${x} ${y + 36} H${x + width}" class="ia-rect"/>${
    text(x + width / 2, y + 24, item.label, 'ia-label', 'middle')}`)
  const rows = item.visibleFields.map((field, index) => {
    const ym = y + 51 + index * 23
    const prefix = field.primary ? 'PK ' : field.foreign ? 'FK ' : ''
    const value = `${prefix}${field.name} : ${field.type}${field.nullable ? '?' : ''}`
    const description = `${item.label} ${field.name} ${field.type}，${field.nullable ? '可空' : '非空'}，查看字段`
    return target({ key: `field:${item.key}.${field.name}` }, description, rect(x + 2, ym - 15, width - 4, 21, 'ia-hit ia-selectable', 2) + text(x + 12, ym, value, 'ia-code'))
  }).join('')
  return `<g class="ia-${item.tone}" data-architecture-entity="${escape(item.key)}" data-graph-node="${escape(item.key)}">${title}${rows}</g>`
}

function lineageCard(item) {
  const { x, y, width, height } = item
  return target(item, `${item.label}，查看详情`, rect(x, y, width, height, 'ia-rect ia-selectable', 5) +
    text(x + width / 2, y + 26, item.label, 'ia-label', 'middle') +
    text(x + width / 2, y + 48, item.copy, 'ia-minor', 'middle'), `ia-${item.tone}`)
}

function systemCard(item) {
  const { x, y, width, height } = item
  const right = x + width
  const bottom = y + height
  const shape = item.shape === 'cylinder' ? (
    `<path d="M${x} ${y + 8} C${x} ${y - 8} ${right} ${y - 8} ${right} ${y + 8} V${bottom - 8} C${right} ${bottom + 8} ${x} ${bottom + 8} ${x} ${bottom - 8} Z" class="ia-rect ia-selectable"/>` +
    `<path d="M${x} ${y + 8} C${x} ${y + 24} ${right} ${y + 24} ${right} ${y + 8}" class="ia-line"/>`
  ) : rect(x, y, width, height, 'ia-rect ia-selectable', 5)
  return target(item, `${item.label}，查看详情`, shape + text(x + width / 2, y + height / 2 + 5, item.label, 'ia-label', 'middle'), `ia-${item.tone}`)
}

export function centeredIntegrationSvg(markup) {
  const svg = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement
  centerDiagramSvg(svg, { content: svg.querySelector('[data-architecture-content]') })
  return svg.outerHTML
}

export function renderIntegrationDrawing(diagram) {
  const { legend } = diagram
  const styles = new Map(Object.keys(legend.labels).map((kind) => [kind, lineStyle(kind, `integration-${diagram.key}`)]))
  const definitions = `<defs>${[...styles.values()].map(({ definition }) => definition).join('')}</defs>`
  const wires = new Map(legend.edges.map(({ key, kind }) => [key, styles.get(kind).attributes]))
  const groups = (diagram.groups || []).map((group) => `<g class="ia-${group.tone}" data-architecture-group="${escape(group.label)}">${rect(group.x, group.y, group.width, group.height, 'ia-rect', 3)}${text(group.x + 12, group.y + 22, group.label, 'ia-group-title')}</g>`).join('')
  const items = (diagram.relations || []).map((item) => ({
    key: item.key,
    from: item.from,
    to: item.to,
    preferred: item.route.at(-1),
    continuation: item.continuation,
    width: labelWidth(item),
    height: 23,
    d: item.path || `M${item.route.slice(0, -1).map((pair) => pair.join(' ')).join(' L')}`,
    arrow: arrowInset,
  }))
  const cards = (diagram.nodes || []).map(({ x, y, width, height }) => [x, y, x + width, y + height])
  const obstacles = []
  for (const { x, y, label } of diagram.groups || []) {
    obstacles.push([x + 8, y + 4, x + 18 + label.length * 14, y + 28])
  }
  const inset = diagram.offset || 0
  const width = diagram.width - inset
  const height = diagram.height - inset
  const planned = routeWires(items, cards, { width, height, obstacles, nodeKeys: diagram.nodes?.map((node) => node.key) })
  const captions = positionWireLabels(planned, [...cards, ...obstacles, ...continuationBoxes(planned)], width, height)
  const edges = (diagram.relations || []).map((item, i) => relation(diagram, item, wires.get(item.key), captions.get(item.key), planned[i])).join('')
  const card = diagram.kind === 'system' ? systemCard : diagram.key === 'entities' ? entityCard : lineageCard
  const shapes = diagram.messages ? sequence(diagram, wires) : diagram.nodes.map(card).join('')
  const contents = diagram.offset ? `<g transform="translate(${diagram.offset} ${diagram.offset})">${groups}${edges}${shapes}</g>` : groups + edges + shapes
  const marks = integrationMarks(diagram, planned.some(({ continuation }) => continuation))
  const description = [
    ...connectionLegendSections(Object.keys(legend.labels), resolveDiagramNotation({ diagram })).flatMap(({ label, kinds }) => [
      label,
      ...kinds.map((kind) => `${connectionType(kind).dash ? '虚线' : '实线'} ${legend.labels[kind]}`),
    ]),
    ...Object.values(legend.symbolTypes).map(({ name }) => name),
    ...marks.map(([key, meaning]) => `${key} ${meaning}`),
    ...(diagram.key === 'entities' ? ['数据库约束以迁移和实库为准'] : []),
  ].join(' · ')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="ia-svg" role="group" aria-label="${escape(diagram.title)}图" viewBox="0 0 ${diagram.width} ${diagram.height}" width="${diagram.width}" height="${diagram.height}"><title>${escape(diagram.title)}</title><desc>${escape(description)}</desc>${definitions}<style>${svgStyle}</style><g data-architecture-content="">${contents}</g></svg>`
  return { svg, marks }
}

export function renderIntegrationArchitectureSvg(diagram) {
  return renderIntegrationDrawing(diagram).svg
}
