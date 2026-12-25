import { downloadDiagramSvg } from './mermaidSvg.mjs'

const namespace = 'http://www.w3.org/2000/svg'
const properties = [
  'display', 'box-sizing', 'position', 'inset', 'width', 'height', 'min-width', 'min-height',
  'padding', 'margin', 'overflow', 'grid-template-columns', 'grid-template-rows', 'grid-template-areas',
  'grid-auto-flow', 'grid-area', 'gap', 'align-content', 'align-items', 'align-self', 'justify-self',
  'justify-content', 'justify-items', 'flex-flow', 'flex', 'order', 'background-color', 'border-top', 'border-right', 'border-bottom', 'border-left',
  'border-radius', 'color', 'font', 'text-align', 'line-height', 'white-space', 'overflow-wrap',
  'letter-spacing', 'list-style-type', 'visibility', 'opacity', 'z-index', 'clip-path',
  'transform', 'transform-origin', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray',
  'stroke-linejoin', 'stroke-linecap', 'paint-order', 'text-anchor', 'dominant-baseline',
]

function copyStyle(style, target) {
  for (const key of properties) {
    const value = style.getPropertyValue(key)
    if (value) target.style.setProperty(key, value)
  }
}

// CSS-generated arrows, branch lines and selection marks have no DOM node to clone.
function copyDecoration(element, target, pseudo) {
  const style = getComputedStyle(element, pseudo)
  if (!style.content.startsWith('"')) return
  const decoration = document.createElement('span')
  decoration.textContent = style.content.slice(1, -1)
  copyStyle(style, decoration)
  if (pseudo === '::before') target.prepend(decoration)
  else target.append(decoration)
}

// Keep HTML cards and their SVG wires in the same coordinate space, outside the scrolling viewport.
export function downloadDiagramCanvas(drawing, title) {
  const width = Math.ceil(parseFloat(getComputedStyle(drawing).width))
  const height = Math.ceil(parseFloat(getComputedStyle(drawing).height))
  if (!width || !height) throw new Error('图形尚未完成布局')
  const root = document.createElementNS(namespace, 'svg')
  root.setAttribute('viewBox', `0 0 ${width} ${height}`)
  root.setAttribute('width', width)
  root.setAttribute('height', height)
  const sheet = document.createElementNS(namespace, 'foreignObject')
  sheet.setAttribute('width', '100%')
  sheet.setAttribute('height', '100%')
  // A local inspection is transient. Sample the base rendering before restoring the same focus.
  const focus = [...drawing.querySelectorAll('[data-connection-focus]')].map((element) => [element, element.dataset.connectionFocus])
  for (const [element] of focus) delete element.dataset.connectionFocus
  const copy = drawing.cloneNode(true)
  const targets = [copy, ...copy.querySelectorAll('*')]
  const originals = [drawing, ...drawing.querySelectorAll('*')]
  try {
    originals.forEach((element, index) => {
      const target = targets[index]
      copyStyle(getComputedStyle(element), target)
      if (element instanceof HTMLElement) {
        copyDecoration(element, target, '::before')
        copyDecoration(element, target, '::after')
        target.removeAttribute('aria-controls')
        target.removeAttribute('aria-describedby')
        target.removeAttribute('tabindex')
      }
    })
  } finally {
    for (const [element, value] of focus) element.dataset.connectionFocus = value
  }
  copy.querySelectorAll('[hidden], [role="tooltip"], .erp-connections__hit').forEach((node) => node.remove())
  for (const element of copy.querySelectorAll('[data-graph-edge]')) {
    element.removeAttribute('data-graph-edge')
    if (element.localName === 'path') {
      element.removeAttribute('tabindex')
      element.removeAttribute('role')
    }
  }
  copy.inert = true
  copy.style.position = 'relative'
  copy.style.inset = 'auto'
  copy.style.transform = 'none'
  copy.style.margin = '0'
  copy.style.backgroundColor = getComputedStyle(drawing).getPropertyValue('--erp-surface-bg')
  sheet.append(copy)
  root.append(sheet)
  downloadDiagramSvg(root, title)
}
