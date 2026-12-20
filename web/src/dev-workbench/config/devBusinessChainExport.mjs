import { DIAGRAM_DOMAINS } from '../../common/components/diagram/diagramSemantics.mjs'
import { ERP_LIGHT_PALETTE } from '../../common/theme/erpThemePalette.mjs'
import { CHAIN_ARROW_SIZE, CHAIN_CONTINUATION_LEGEND, CHAIN_OUTLET_LEGEND, CHAIN_RELATION_CUES, businessChainNodeOutline, businessChainSystemOutlinePath } from './devBusinessChainDesignView.mjs'
import { businessChainLegend, readBusinessChainDiagram } from './devBusinessChainLegend.mjs'

export const CHAIN_CANVAS_OPERATIONS = '拖空白平移 · Ctrl / ⌘ + 滚轮缩放。全流程地图和阶段排布可切换横竖方向。'

const font = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
const ink = '#24302b'
const muted = '#526259'
const escape = (value) => String(value).replace(/[&<>"']/gu, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char])
const number = (value) => Math.round(value * 1000) / 1000
const styledArrows = ['known', 'exception', 'resume', 'correction', 'crossLane', ...Object.keys(CHAIN_RELATION_CUES)]
const relationStyle = (kind) => ({
  color: ({ resume: ERP_LIGHT_PALETTE.success, exception: ERP_LIGHT_PALETTE.warning, correction: ERP_LIGHT_PALETTE.info, handoff: ERP_LIGHT_PALETTE.info, crossLane: ERP_LIGHT_PALETTE.info, continuation: ERP_LIGHT_PALETTE.success })[kind] || muted,
  arrow: styledArrows.includes(kind) ? kind : 'known',
  dash: ({ exception: '8 5', correction: '9 4 2 4', unknown: '2 5', supplies: '5 4', cross_cuts: '2 4', reference: '5 4' })[kind] || '',
  width: kind === 'continuation' ? 2.2 : 1.5,
})
const exceptionNodeStroke = `stroke="${relationStyle('exception').color}" stroke-width="3" stroke-dasharray="9 6"`
const tint = (hex, amount = 0.16) => `#${hex.slice(1).match(/../gu).map((part) => Math.round(parseInt(part, 16) * amount + 255 * (1 - amount)).toString(16).padStart(2, '0')).join('')}`
const exportLabelPaint = (kind) => {
  const accent = kind === 'resume' ? ERP_LIGHT_PALETTE.success
    : kind === 'correction' ? ERP_LIGHT_PALETTE.info
    : kind === 'exception' ? ERP_LIGHT_PALETTE.warning : null
  return { fill: accent ? tint(accent, 0.08) : 'white', border: accent || ERP_LIGHT_PALETTE.border, color: accent || ink }
}

// Capture the rendered graph in its unscaled coordinates, including off-screen
// and negative positions. No camera change, re-layout or hidden node expansion.
export function captureBusinessChainExport(surface, scale) {
  const document = surface.ownerDocument
  const window = document.defaultView
  const origin = surface.getBoundingClientRect()
  const box = (rect) => ({ x: (rect.x - origin.x) / scale, y: (rect.y - origin.y) / scale, width: rect.width / scale, height: rect.height / scale })
  const bounds = []
  const textRuns = (element, color = ink, textScale = 1) => {
    const result = []
    const walker = document.createTreeWalker(element, window.NodeFilter.SHOW_TEXT)
    const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' })
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if ((!element.closest('svg') && node.parentElement.closest('svg')) || !node.textContent.trim()) continue
      const parent = node.parentElement
      const style = window.getComputedStyle(parent)
      const size = parseFloat(style.fontSize) * textScale
      const clippedRole = parent.hasAttribute('data-role-label') && parent.scrollWidth > parent.clientWidth
      const clipAt = clippedRole ? box(parent.getBoundingClientRect()).x + parent.clientWidth - size : Infinity
      let line = null
      for (const { segment, index } of segmenter.segment(node.textContent)) {
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + segment.length)
        const rect = box(range.getBoundingClientRect())
        if (!rect.width && !rect.height) continue
        if (rect.x + rect.width > clipAt) {
          if (line) {
            line.text += '…'
            line.width += size
          }
          break
        }
        if (!line || Math.abs(line.y - rect.y) > 1 || rect.x < line.x - 1) {
          line = { ...rect, text: segment, size, weight: style.fontWeight, color }
          result.push(line)
        } else {
          line.text += segment
          line.width = rect.x + rect.width - line.x
        }
      }
    }
    bounds.push(...result)
    return result
  }
  const diagram = readBusinessChainDiagram(surface)
  const nodes = diagram.nodes.map(({ element, ...semantics }) => {
    const body = element.querySelector('.erp-chain-design__node-body') || element
    const rect = box((element.hasAttribute('data-overview-card') ? element : body).getBoundingClientRect())
    bounds.push(rect)
    const texts = [...body.children].filter((child) => ['SMALL', 'STRONG'].includes(child.tagName)).flatMap((child) => textRuns(child, child.tagName === 'SMALL' ? muted : ink))
    const icons = [...body.querySelectorAll('svg:not(.erp-chain-design__system-outline)')].map((icon) => ({
      ...box(icon.getBoundingClientRect()),
      viewBox: icon.getAttribute('viewBox'),
      paths: [...icon.querySelectorAll('path')].map((path) => path.getAttribute('d')),
    }))
    return { ...rect, ...semantics, roleHighlight: element.dataset.roleHighlighted, roleLabel: body.querySelector('[data-role-label]')?.textContent, texts, icons }
  })
  const edges = diagram.edges.filter(({ path }) => path).map(({ element, path, ...semantics }) => {
    const d = path.getAttribute('d')
    const { neighbors } = semantics
    const matrix = path.getScreenCTM()
    const factor = matrix.a / scale
    const x = (matrix.e - origin.x) / scale
    const y = (matrix.f - origin.y) / scale
    bounds.push(box(path.getBoundingClientRect()))
    const group = element.querySelector('.erp-chain-design__edge-label')
    const label = group?.querySelector('text')
    const background = group?.querySelector('rect')
    const backdrop = background?.getBoundingClientRect()
    const labelBox = backdrop?.width ? box(backdrop) : null
    if (labelBox) bounds.push(labelBox)
    const borderWidth = labelBox ? factor : 0
    const leader = element.querySelector('.erp-chain-design__outlet-leader')
    const outlet = labelBox && group.dataset.labelPlacement === 'callout' ? {
      label: label.textContent,
      unit: borderWidth,
      x1: x + leader.x1.baseVal.value * factor,
      y1: y + leader.y1.baseVal.value * factor,
      x2: x + leader.x2.baseVal.value * factor,
      y2: y + leader.y2.baseVal.value * factor,
    } : null
    const pathStyle = window.getComputedStyle(path)
    const ports = [...element.querySelectorAll('.erp-chain-design__continuation circle')].map((circle) => box(circle.getBoundingClientRect()))
    bounds.push(...ports)
    return {
      ports,
      from: element.dataset.edgeFrom,
      to: element.dataset.edgeTo,
      ...semantics,
      d,
      transform: neighbors ? `translate(${number(x)} ${number(y)}) scale(${number(factor)})` : null,
      lineStyle: neighbors ? { dash: pathStyle.strokeDasharray } : null,
      title: element.querySelector('title')?.textContent || '',
      labelBox,
      labelRadius: labelBox && background.rx.baseVal.value * factor,
      borderWidth,
      outlet,
      texts: labelBox ? textRuns(label, ink, factor) : [],
    }
  })
  for (const { element: track, ...semantics } of diagram.edges.filter(({ path }) => !path)) {
    const pill = track.querySelector('.erp-chain-design__edge-pill')
    const trackBox = box(track.getBoundingClientRect())
    const labelBox = box(pill.getBoundingClientRect())
    const style = window.getComputedStyle(pill)
    const unit = 1 / scale
    const left = trackBox.x + 2 * unit
    const right = trackBox.x + trackBox.width - 2 * unit
    const y = trackBox.y + trackBox.height / 2
    const upstream = track.dataset.direction === 'upstream'
    bounds.push(trackBox, labelBox)
    edges.push({
      ...semantics,
      d: `M ${number(upstream ? right : left)} ${number(y)} H ${number(upstream ? left : right)}`,
      lineStyle: { width: number(unit), dash: `${number(4 * unit)} ${number(3 * unit)}` },
      title: track.getAttribute('aria-label'),
      labelBox,
      labelRadius: labelBox.height / 2,
      borderWidth: parseFloat(style.borderTopWidth) * unit,
      texts: textRuns(pill, ink, unit),
    })
  }
  const lanes = [...surface.querySelectorAll('.erp-chain-design__lane, [data-chain-section], [data-overview-band], [data-chain-stage-caption]')].map((element) => {
    const rect = box(element.getBoundingClientRect())
    const style = window.getComputedStyle(element)
    const section = element.dataset.chainSection
    const title = element.querySelector('strong')
    bounds.push(rect)
    return {
      ...rect,
      section,
      domain: element.dataset.domain || 'group',
      heading: element.hasAttribute('data-chain-stage-caption'),
      fill: section ? ERP_LIGHT_PALETTE.surfaceSoft : element.hasAttribute('data-chain-stage-caption') ? 'white' : style.backgroundColor,
      border: section ? ERP_LIGHT_PALETTE.border : style.borderTopColor,
      texts: section && title ? [{ x: rect.x + 12, y: rect.y + 10, text: title.textContent, size: 16, weight: '600', color: ink }]
        : textRuns(element, element.hasAttribute('data-chain-stage-caption') ? muted : window.getComputedStyle(title || element).color),
    }
  })
  const neighbors = surface.querySelector('.erp-chain-design__neighbors')
  if (neighbors) {
    const rect = box(neighbors.getBoundingClientRect())
    const style = window.getComputedStyle(neighbors)
    const textScale = new window.DOMMatrix(style.transform).a
    bounds.push(rect)
    lanes.push({
      ...rect,
      domain: 'group',
      neighbors: true,
      fill: ERP_LIGHT_PALETTE.surface,
      border: ERP_LIGHT_PALETTE.border,
      texts: [...neighbors.querySelectorAll('header strong, header p, [data-neighbor-side] > strong, [data-neighbor-current], .erp-chain-design__neighbor-exceptions > strong, .erp-chain-design__neighbor-end, [data-overview-relation], [data-neighbor-selection] [role="status"]')]
        .flatMap((element) => textRuns(element, ink, textScale)),
    })
  }
  return { nodes, edges, lanes, bounds }
}

const rectSvg = (box, attributes = '') => `<rect x="${number(box.x)}" y="${number(box.y)}" width="${number(box.width)}" height="${number(box.height)}" ${attributes}/>`
const textSvg = (run) => `<text x="${number(run.x)}" y="${number(run.y)}" font-size="${run.size}" font-weight="${escape(run.weight || '400')}" fill="${run.color || ink}" dominant-baseline="text-before-edge"${run.width > 0 ? ` textLength="${number(run.width)}" lengthAdjust="spacingAndGlyphs"` : ''}>${escape(run.text)}</text>`

function nodeFrameSvg(box, { outline, fill, color, exception, terminal, cornerRadius = 4 }) {
  const border = exception ? exceptionNodeStroke : `stroke="${color}"`
  if (outline === 'shallow-cut') {
    return `<path d="${businessChainSystemOutlinePath(box, 1.5)}" fill="${fill}" ${border}${exception ? '' : ' stroke-width="1.65"'} stroke-linejoin="round"/>`
  }
  const rounded = outline === 'rounded'
  if (outline === 'capsule') cornerRadius = number(Math.min(box.width, box.height) / 2)
  const outer = rectSvg(box, `rx="${rounded ? number(box.width / 8) : cornerRadius}" ry="${rounded ? number(box.height / 4) : cornerRadius}" fill="${fill}" ${border}`)
  if (outline !== 'double' || (exception && !terminal)) return outer
  const inner = { x: box.x + 3, y: box.y + 3, width: box.width - 6, height: box.height - 6 }
  return outer + rectSvg(inner, `rx="${Math.min(2, cornerRadius)}" fill="none" stroke="${color}"`)
}

function exportGraph(snapshot) {
  const graph = []
  for (const lane of snapshot.lanes) {
    graph.push(
      `<g data-export-lane="${escape(lane.domain)}"${lane.section ? ` data-export-chain-section="${escape(lane.section)}"` : ''}${lane.neighbors ? ' data-export-neighbors="true"' : ''}${lane.heading ? ' data-export-stage-caption="true"' : ''}>`,
      rectSvg(lane, `fill="${escape(lane.fill)}" stroke="${escape(lane.heading ? 'none' : lane.border)}"`),
      ...lane.texts.map(textSvg),
      '</g>'
    )
  }
  for (const edge of snapshot.edges) {
    const style = relationStyle(edge.kind)
    const { width = style.width, dash = style.dash } = edge.lineStyle || {}
    const type = edge.neighbors ? 'data-export-neighbor-edge' : 'data-export-edge'
    const transform = edge.transform ? ` transform="${edge.transform}"` : ''
    graph.push(`<g ${type}="${escape(edge.kind)}"><title>${escape(edge.title)}</title><path d="${escape(edge.d)}"${transform} fill="none" stroke="${style.color}" stroke-width="${escape(width)}" stroke-dasharray="${escape(dash || 'none')}" stroke-linecap="round" stroke-linejoin="round"${edge.kind !== 'unknown' ? ` marker-end="url(#export-arrow-${style.arrow})"` : ''}/>`)
    for (const port of edge.ports || []) {
      const cx = number(port.x + port.width / 2)
      const cy = number(port.y + port.height / 2)
      graph.push(`<circle cx="${cx}" cy="${cy}" r="11" fill="white" stroke="${style.color}" stroke-width="1.5"/>`,
        `<text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" fill="${style.color}" font-size="12" font-weight="600">${escape(edge.continuation)}</text>`)
    }
    if (edge.labelBox) {
      const paint = exportLabelPaint(edge.kind)
      const { outlet } = edge
      graph.push(`<g data-export-label="true"${outlet ? ` data-export-outlet="${escape(outlet.label)}"` : ''}>`)
      if (outlet) {
        const { unit, x1, y1, x2, y2 } = outlet
        graph.push(`<line x1="${number(x1)}" y1="${number(y1)}" x2="${number(x2)}" y2="${number(y2)}" stroke="${style.color}" stroke-width="${number(unit)}"/>`)
      }
      graph.push(
        rectSvg(edge.labelBox, `rx="${number(edge.labelRadius || edge.labelBox.height / 2)}" fill="${paint.fill}" stroke="${paint.border}" stroke-width="${number(edge.borderWidth || 1)}"`),
        ...edge.texts.map((run) => textSvg({ ...run, color: paint.color })),
        '</g>'
      )
    } else {
      graph.push(...edge.texts.map(textSvg))
    }
    graph.push('</g>')
  }
  for (const node of snapshot.nodes) {
    const color = DIAGRAM_DOMAINS[node.domain]?.color || muted
    const fill = node.roleHighlight ? tint(ERP_LIGHT_PALETTE.info, node.roleHighlight === 'shared' ? 0.21 : 0.10) : tint(color)
    graph.push(`<g data-export-node="${escape(node.id)}">`)
    if (node.roleLabel) graph.push(`<title>${escape(node.roleLabel)}</title>`)
    graph.push(nodeFrameSvg(node, { outline: businessChainNodeOutline(node.type, node.terminal), fill, color, exception: node.exception, terminal: node.terminal }))
    for (const icon of node.icons) graph.push(`<svg x="${number(icon.x)}" y="${number(icon.y)}" width="${number(icon.width)}" height="${number(icon.height)}" viewBox="${escape(icon.viewBox)}" fill="${muted}">${icon.paths.map((d) => `<path d="${escape(d)}"/>`).join('')}</svg>`)
    graph.push(...node.texts.map(textSvg), '</g>')
  }
  return graph.join('')
}

function graphBounds(snapshot) {
  const left = Math.min(...snapshot.bounds.map((box) => box.x))
  const top = Math.min(...snapshot.bounds.map((box) => box.y))
  return {
    left,
top,
    width: Math.max(...snapshot.bounds.map((box) => box.x + box.width)) - left,
    height: Math.max(...snapshot.bounds.map((box) => box.y + box.height)) - top,
  }
}

export function renderBusinessChainExport(snapshot, { title, context, exportedAt, includeLegend = true, includeOperations = true }, measureText) {
  const main = snapshot.nodes.length ? graphBounds(snapshot) : null
  const padding = 28
  const width = Math.ceil(Math.max(720, (main?.width || 0) + padding * 2))
  const blocks = []
  let cursor = padding
  const paragraph = (text, size = 14, weight = '400', color = muted, inset = 0) => {
    let line = ''
    for (const char of new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(text)) {
      if (line && measureText(line + char.segment, size, weight) > width - padding * 2 - inset) {
        blocks.push(textSvg({ x: padding + inset, y: cursor, text: line, size, weight, color }))
        cursor += size * 1.55
        line = ''
      }
      line += char.segment
    }
    if (line) blocks.push(textSvg({ x: padding + inset, y: cursor, text: line, size, weight, color }))
    cursor += size * 1.55
  }
  paragraph(title || '流程探索', 22, '600', ink)
  paragraph(context)
  paragraph(`规则示意 · ${snapshot.nodes.length} 个节点 · ${snapshot.edges.length} 条关系 · ${exportedAt}`, 12)
  cursor += 22
  if (main) blocks.push(`<g data-export-graph="true" transform="translate(${number(padding - main.left)} ${number(cursor - main.top)})">${exportGraph(snapshot)}</g>`)
  cursor += (main?.height || 0) + 30
  if (snapshot.related?.rows.length) {
    const { title: relatedTitle, rows } = snapshot.related
    blocks.push('<g data-export-related="true">')
    paragraph(`${relatedTitle}（${rows.length}）`, 16, '600', ink)
    for (const { key, direction, label } of rows) {
      blocks.push(`<g data-export-relation="${escape(key)}">`)
      paragraph(`${direction}：${label}`)
      blocks.push('</g>')
    }
    blocks.push('</g>')
  }
  if (includeLegend || includeOperations) {
    blocks.push(`<path d="M ${padding} ${cursor} H ${width - padding}" stroke="#d5dfda"/>`)
    cursor += 18
  }
  if (includeLegend) {
    const legend = businessChainLegend(snapshot)
    paragraph('图例', 16, '600', ink)
    for (const [key, entry] of legend.domains) {
      blocks.push(rectSvg({ x: padding, y: cursor + 3, width: 12, height: 12 }, `data-export-legend-domain="${key}" rx="2" fill="${entry.color}"`))
      paragraph(entry.label, 13, '400', muted, 22)
    }
    if (legend.outlines.length) paragraph('节点类型与轮廓', 13, '600', ink)
    for (const { key, label, names } of legend.outlines) {
      const box = { x: padding, y: cursor + 1, width: 42, height: 16 }
      blocks.push(`<g data-export-legend-outline="${key}">${nodeFrameSvg(box, { outline: key, fill: 'none', color: muted, cornerRadius: 1 })}</g>`)
      paragraph(`${label} · ${names.map(([, name]) => name).join('、')}`, 13, '400', muted, 62)
    }
    if (legend.markers.length) paragraph('附加标记', 13, '600', ink)
    for (const [key, label] of legend.markers) {
      const box = { x: padding, y: cursor + 1, width: 42, height: 16 }
      blocks.push(`<g data-export-legend-marker="${key}">`)
      if (key === 'exception') blocks.push(rectSvg(box, `rx="3" fill="none" ${exceptionNodeStroke}`))
      else blocks.push(nodeFrameSvg(box, { outline: key === 'terminal' ? 'capsule' : 'double', fill: 'none', color: muted }))
      if (key === 'terminal-record') blocks.push(textSvg({ x: padding + 16, y: cursor + 1, text: '◉', size: 12 }))
      blocks.push('</g>')
      paragraph(label, 13, '400', muted, 62)
    }
    if (legend.relations.length || legend.caption) paragraph('业务关系', 13, '600', ink)
    if (legend.continuation) paragraph(CHAIN_CONTINUATION_LEGEND, 13, '400', muted)
    if (legend.caption) {
      blocks.push(rectSvg({ x: padding, y: cursor, width: 40, height: 18 }, `data-export-legend-caption="true" rx="9" fill="white" stroke="${muted}"`),
        textSvg({ x: padding + 8, y: cursor + 1, text: '条件', size: 12, weight: '600' }))
      paragraph(CHAIN_OUTLET_LEGEND, 13, '400', muted, 62)
    }
    for (const [kind, label] of legend.relations) {
      const style = relationStyle(kind)
      blocks.push(`<path data-export-legend-edge="${kind}" d="M ${padding} ${cursor + 10} h 48" fill="none" stroke="${style.color}" stroke-width="${style.width}" stroke-dasharray="${style.dash || 'none'}"${kind !== 'unknown' ? ` marker-end="url(#export-arrow-${style.arrow})"` : ''}/>`)
      paragraph(label, 13, '400', style.color, 62)
    }
    cursor += 10
  }
  if (includeOperations) {
    paragraph('操作说明（在流程探索页面使用）', 16, '600', ink)
    paragraph('点击节点或连线查看说明。可展开分支或切换展示粒度。', 13)
    paragraph(CHAIN_CANVAS_OPERATIONS, 13)
    paragraph('适应全图可查看当前范围；跨链查看后，使用浏览器后退恢复原有选择和画布位置。', 13)
  }
  const height = Math.ceil(cursor + padding)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${escape(font)}"><title>${escape(title || '流程探索')}</title><desc>当前范围的规则示意，保留排布；不代表某笔业务的实际进度。</desc><defs>${styledArrows.map((kind) => `<marker id="export-arrow-${kind}" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="${CHAIN_ARROW_SIZE}" markerHeight="${CHAIN_ARROW_SIZE}" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${relationStyle(kind).color}"/></marker>`).join('')}</defs><rect width="100%" height="100%" fill="white"/>${blocks.join('')}</svg>`
  return { svg, width, height }
}

// A bounded 2x raster avoids silent quality loss and unbounded canvas allocations.
// SVG has no raster allocation and remains available when this budget is exceeded.
export function businessChainPngSize({ width, height }) {
  const size = { width: Math.ceil(width * 2), height: Math.ceil(height * 2) }
  if (size.width > 16384 || size.height > 16384 || size.width * size.height > 32_000_000) {
    throw new Error('当前图过大，无法在保持清晰度的情况下导出 PNG。请导出 SVG，或缩小探索范围后重试。')
  }
  return size
}

export async function businessChainExportBlob(artifact, format) {
  const svgBlob = new Blob([artifact.svg], { type: 'image/svg+xml;charset=utf-8' })
  if (format === 'svg') return svgBlob
  const size = businessChainPngSize(artifact)
  const source = URL.createObjectURL(svgBlob)
  const canvas = document.createElement('canvas')
  try {
    const image = new Image()
    image.src = source
    await image.decode()
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('图像生成失败，请重试或导出 SVG。')
    context.drawImage(image, 0, 0, size.width, size.height)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('图像生成失败，请重试或导出 SVG。')
    return blob
  } finally {
    URL.revokeObjectURL(source)
    canvas.width = 0
    canvas.height = 0
  }
}

export function createBusinessChainExport(surface, scale, { related, ...options }) {
  const context = document.createElement('canvas').getContext('2d')
  const snapshot = { ...captureBusinessChainExport(surface, scale), related }
  if (!snapshot.nodes.length && !related?.rows.length) throw new Error('当前筛选没有可导出的内容。')
  return renderBusinessChainExport(snapshot, options, (text, size, weight) => {
    context.font = `${weight} ${size}px ${font}`
    return context.measureText(text).width
  })
}
