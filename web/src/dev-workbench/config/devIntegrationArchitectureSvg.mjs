import { centerDiagramSvg } from '../../common/components/diagram/diagramBounds.mjs'
import { separatedWires } from '../../common/components/diagram/wireGeometry.mjs'
import { positionWireLabels } from '../../common/components/diagram/diagramRouting.mjs'
import { DIAGRAM_NODE_FILLS } from '../../common/components/diagram/diagramSemantics.mjs'

const escape = (value) => String(value).replace(/[&<>"']/gu, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[character])

const nodeRoles = { source: 'source', inventory: 'record', quality: 'process', finance: 'result' }
const nodeFills = Object.entries(nodeRoles).map(([tone, role]) => `
  .ia-svg .ia-${tone} { --ia-fill: ${DIAGRAM_NODE_FILLS.light[role]}; }
  :root[data-erp-theme='dark'] .ia-svg .ia-${tone} { --ia-fill: ${DIAGRAM_NODE_FILLS.dark[role]}; }`).join('')

const svgStyle = `
  .ia-svg { color: var(--integration-graph-text, #25302d); font-family: system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif; }
  .ia-svg text { fill: currentColor; font-size: 13px; }
  .ia-svg .ia-label { font-size: 14px; font-weight: 600; }
  .ia-svg .ia-minor { font-size: 12px; }
  .ia-svg .ia-code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12.5px; }
  ${nodeFills}
  .ia-svg .ia-source { --ia-stroke: var(--integration-graph-blue-line, #95b0c5); }
  .ia-svg .ia-inventory { --ia-stroke: var(--integration-graph-green-line, #a6c3b5); }
  .ia-svg .ia-quality { --ia-stroke: var(--integration-graph-purple-line, #bbabcc); }
  .ia-svg .ia-finance { --ia-stroke: var(--integration-graph-gold-line, #ccbb8a); }
  .ia-svg .ia-lane { --ia-fill: var(--integration-graph-lane, #f0f5fb); --ia-stroke: var(--integration-graph-blue-line, #a8bccc); }
  .ia-svg .ia-rect { fill: var(--ia-fill); stroke: var(--ia-stroke); }
  .ia-svg .ia-group-title { font-weight: 600; fill: var(--integration-graph-muted, #3f514b); }
  .ia-svg .ia-line { stroke: var(--integration-graph-line, #6d8078); stroke-width: 1.25; fill: none; }
  .ia-svg .ia-life { stroke: var(--integration-graph-life, #aabbb6); stroke-width: 1; stroke-dasharray: 5 4; }
  .ia-svg .ia-dashed { stroke-dasharray: 5 4; }
  .ia-svg .ia-edge-quality .ia-line { stroke: var(--integration-graph-purple-line, #8f7aa6); }
  .ia-svg .ia-edge-finance .ia-line { stroke: var(--integration-graph-gold-line, #a58f5e); }
  .ia-svg .ia-badge { fill: var(--integration-graph-badge, #fff); stroke: var(--integration-graph-border, #d4dfdc); }
  .ia-svg .ia-arrow { fill: var(--integration-graph-line, #6d8078); }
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
  const action = wire ? ' data-connection-action="true"' : ''
  return `<g role="button" tabindex="0" aria-label="${escape(label)}" aria-haspopup="dialog" class="${className}" data-architecture-item="${id}"${relationMarker}${action}><title>${escape(label)}</title>${content}</g>`
}

function arrow(points, marker, className = '') {
  const path = points.map(([x, y], index) => `${index ? 'L' : 'M'} ${x} ${y}`).join(' ')
  return `<path d="${path}" class="ia-edge-hit"/><path d="${path}" marker-end="url(#${marker})" class="ia-line ia-selectable ${className}"/>`
}

const arrowInset = 7.5 * 7 / 8

function sequence(diagram, marker) {
  const { laneWidth, lifeEnd } = diagram
  const life = diagram.lanes.map(({ x, label }) => (
    `<g class="ia-lane"><path d="M${x} 65 V ${lifeEnd}" class="ia-life"/>${rect(x - laneWidth / 2, 23, laneWidth, 40, 'ia-rect', 6)}${text(x, 48, label, '', 'middle')}</g>`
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
      arrow([[x1, message.y], [x2, message.y]], marker, message.returned ? 'ia-dashed' : '') +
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

function relation(diagram, item, marker, caption, route, paint) {
  const from = diagram.nodes.find(({ key }) => key === item.from)
  const to = diagram.nodes.find(({ key }) => key === item.to)
  const [x, y] = caption?.label || item.route.at(-1)
  const lead = caption?.leader
  const leader = lead ? `<line class="ia-leader ia-line" x1="${lead[0]}" y1="${lead[1]}" x2="${lead[2]}" y2="${lead[3]}"/>` : ''
  const points = item.route.slice(0, -1)
  const physical = diagram.key === 'entities'
  const label = `${from.label} → ${to.label} · ${item.fullLabel || item.label}`
  const badgeWidth = labelWidth(item)
  const badge = rect(x - badgeWidth / 2, y - 11.5, badgeWidth, 23, 'ia-badge ia-selectable', 6) + text(x, y + 4, item.label, 'ia-minor', 'middle')
  const sockets = physical && !item.dashed ? [points[0], points.at(-1)]
    .map(([px, py]) => `<circle cx="${px}" cy="${py}" r="4" class="ia-port"/>`).join('') : ''
  const line = `<path d="${escape(route)}" class="ia-edge-hit"/><path d="${escape(paint)}" marker-end="url(#${marker})" class="ia-line ia-selectable${item.dashed ? ' ia-dashed' : ''}"/>`
  return target(item, label, line + sockets + leader + badge, `ia-edge-${item.tone}`, 'relation')
}

function entityCard(item) {
  const { x, y, width, height } = item
  const title = target(item, `${item.label}，查看详情`, `${rect(x, y, width, height, 'ia-rect ia-selectable', 2)
    }<path d="M${x} ${y + 36} H${x + width}" class="ia-rect"/>${
    text(x + width / 2, y + 24, item.label, 'ia-label', 'middle')}`)
  const rows = item.visibleFields.map((field, index) => {
    const ym = y + 51 + index * 23
    const prefix = field.primary ? 'PK ' : field.foreign ? 'FK ' : ''
    const value = `${prefix}${field.name} : ${field.type}${field.nullable ? '?' : ''}`
    const description = `${item.label} ${field.name} ${field.type}，${field.nullable ? '可空' : '非空'}，查看字段`
    return target({ key: `field:${item.key}.${field.name}` }, description, rect(x + 2, ym - 15, width - 4, 21, 'ia-hit ia-selectable', 2) + text(x + 12, ym, value, 'ia-code'))
  }).join('')
  return `<g class="ia-${item.tone}" data-architecture-entity="${item.key}">${title}${rows}</g>`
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

export function renderIntegrationArchitectureSvg(diagram) {
  const marker = `integration-${diagram.key}-arrow`
  const definitions = `<defs><marker id="${marker}" viewBox="0 0 8 8" refX="7" refY="4" markerUnits="userSpaceOnUse" markerWidth="7.5" markerHeight="7.5" orient="auto"><path d="M0 0 L8 4 L0 8 Z" class="ia-arrow"/></marker></defs>`
  const groups = (diagram.groups || []).map((group) => `<g class="ia-${group.tone}" data-architecture-group="${escape(group.label)}">${rect(group.x, group.y, group.width, group.height, 'ia-rect', 3)}${text(group.x + 12, group.y + 22, group.label, 'ia-group-title')}</g>`).join('')
  const items = (diagram.relations || []).map((item) => ({
    key: item.key,
    preferred: item.route.at(-1),
    width: labelWidth(item),
    height: 23,
    d: item.path || `M${item.route.slice(0, -1).map((pair) => pair.join(' ')).join(' L')}`,
    arrow: arrowInset,
  }))
  const cards = (diagram.nodes || []).map(({ x, y, width, height }) => [x, y, x + width, y + height])
  for (const { x, y, label } of diagram.groups || []) {
    cards.push([x + 8, y + 4, x + 18 + label.length * 14, y + 28])
  }
  const inset = diagram.offset || 0
  const captions = positionWireLabels(items, cards, diagram.width - inset, diagram.height - inset)
  const strokes = separatedWires(items)
  const edges = (diagram.relations || []).map((item, i) => relation(diagram, item, marker, captions.get(item.key), items[i].d, strokes[i])).join('')
  const card = diagram.kind === 'system' ? systemCard : diagram.key === 'entities' ? entityCard : lineageCard
  const shapes = diagram.messages ? sequence(diagram, marker) : diagram.nodes.map(card).join('')
  const contents = diagram.offset ? `<g transform="translate(${diagram.offset} ${diagram.offset})">${groups}${edges}${shapes}</g>` : groups + edges + shapes
  return `<svg xmlns="http://www.w3.org/2000/svg" class="ia-svg" role="group" aria-label="${escape(diagram.title)}图" viewBox="0 0 ${diagram.width} ${diagram.height}" width="${diagram.width}" height="${diagram.height}"><title>${escape(diagram.title)}</title><desc>${escape(diagram.legend)}</desc>${definitions}<style>${svgStyle}</style><g data-architecture-content="">${contents}</g></svg>`
}
