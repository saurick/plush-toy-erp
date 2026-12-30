export const DEFAULT_DIAGRAM_ZOOM_MODE = 'fit-all'
// 只有工具栏的「放大阅读」可以进入按字号取景的模式。
export const DIAGRAM_READING_MODE = 'fit-reading'

// 缩放比例以当前画布为基准。SVG 的 viewBox 和外层变换都可能改变最终字号。
export const DIAGRAM_READING = Object.freeze({ minimum: 12, target: 14 })

export function diagramReadingZoom(font, zoom) {
  if (!(font > 0 && font < DIAGRAM_READING.minimum)) return null
  return Math.ceil((zoom * DIAGRAM_READING.target / font) * 100 - 1e-6) / 100
}

// 主动放大后优先使用原生字号，重排时避免在两种比例间反复切换。
export function enlargedReadingZoom(fitted, measuredFont) {
  // 浏览器矩阵的浮点尾数不应使同一图纸在往返总览后改变倍率。
  const naturalFont = Math.round(measuredFont * 100) / 100
  if (!Number.isFinite(naturalFont) || naturalFont <= 0) return 1
  // 已是阅读目标或更小的原生文字保持原宽，避免增减条件标签引发缩放跳动。
  if (naturalFont > DIAGRAM_READING.target && fitted * naturalFont >= DIAGRAM_READING.minimum) return fitted
  const target = Math.ceil(DIAGRAM_READING.target / naturalFont * 100) / 100
  return naturalFont < DIAGRAM_READING.minimum ? target : Math.min(1, target)
}

export function preferredDiagramDirection({ LR, TB }, { width, height }) {
  if (width <= 0 || height <= 0) return 'LR'
  // Prefer horizontal flow in wide space unless the vertical fit is clearly larger.
  if (width >= height * 1.5) return TB > LR * 1.15 ? 'TB' : 'LR'
  return TB >= LR ? 'TB' : 'LR'
}

export const MERMAID_ZOOM = Object.freeze({
  min: 0.01,
  max: 2.4,
  step: 0.2,
  defaultValue: 1,
})

export function stepDiagramZoom(zoom, direction, { min, max, proportional = false }) {
  const scale = proportional
    ? zoom * (1 + MERMAID_ZOOM.step) ** direction
    : zoom + MERMAID_ZOOM.step * direction
  return Math.min(max, Math.max(min, scale))
}

export function normalizeMermaidZoom(value) {
  const zoom = Number.isFinite(value) ? value : MERMAID_ZOOM.defaultValue
  return (
    Math.round(
      Math.min(MERMAID_ZOOM.max, Math.max(MERMAID_ZOOM.min, zoom)) * 100
    ) / 100
  )
}

// Only the root flowchart declaration changes; labels and subgraph directions stay intact.
const FLOWCHART_HEADER =
  /^(\s*(?:---\s*\r?\n[\s\S]*?\r?\n---\s*)?(?:(?:%%\{[\s\S]*?\}%%|%%[^\n]*)\s*)*(?:flowchart|graph)\s+)(TB|TD|BT|LR|RL)(?=\s|;|$)/u

export function getMermaidDirection(source) {
  return String(source || '').match(FLOWCHART_HEADER)?.[2] || ''
}

export function isMermaidStateDiagram(source) {
  return /^\s*(?:---\s*\r?\n[\s\S]*?\r?\n---\s*)?(?:(?:%%\{[\s\S]*?\}%%|%%[^\n]*)\s*)*stateDiagram(?:-v2)?(?=\s|;|$)/u.test(String(source || ''))
}

export function toggleMermaidDirection(direction) {
  return { LR: 'TB', RL: 'BT', TB: 'LR', TD: 'LR', BT: 'RL' }[direction] || ''
}

export function withMermaidDirection(source, direction) {
  if (!['LR', 'RL', 'TB', 'TD', 'BT'].includes(direction)) return source
  return String(source || '').replace(
    FLOWCHART_HEADER,
    (_, prefix) => `${prefix}${direction}`
  )
}

export function fitNativeDiagramZoom({ width, height, viewportWidth, viewportHeight = Infinity }) {
  const fitted = Math.min(1, viewportWidth / width, viewportHeight / height)
  if (!Number.isFinite(fitted) || fitted <= 0) return 1
  // Round down to a displayed percentage without imposing a floor on the fit.
  return Math.floor(fitted * 100) / 100 || fitted
}

export function fitMermaidZoom({
  width,
  height,
  viewportWidth,
  viewportHeight,
  nativeSize = false,
}) {
  if (
    ![width, height, viewportWidth, viewportHeight].every(
      (value) => Number.isFinite(value) && value > 0
    )
  ) {
    return MERMAID_ZOOM.defaultValue
  }
  const baseWidth = nativeSize ? width : Math.min(width, viewportWidth)
  const baseHeight = (height * baseWidth) / width
  return Math.max(
    MERMAID_ZOOM.min,
    fitNativeDiagramZoom({ width: baseWidth, height: baseHeight, viewportWidth, viewportHeight })
  )
}
