import { ERP_DARK_PALETTE, ERP_LIGHT_PALETTE } from '../../theme/erpThemePalette.mjs'

export function parseMermaidSvg(markup) {
  // Mermaid's HTML labels can contain void elements such as <br>.
  return new DOMParser().parseFromString(markup, 'text/html').querySelector('svg')
}

export function downloadMermaidSvg(markup, title, mode) {
  const svg = parseMermaidSvg(markup)
  const bounds = svg?.viewBox.baseVal
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
    throw new Error('Invalid Mermaid SVG viewBox')
  }

  svg.setAttribute('width', bounds.width)
  svg.setAttribute('height', bounds.height)
  svg.style.removeProperty('max-width')

  const palette = mode === 'dark' ? ERP_DARK_PALETTE : ERP_LIGHT_PALETTE
  const background = svg.ownerDocument.createElementNS(svg.namespaceURI, 'rect')
  for (const attribute of ['x', 'y', 'width', 'height']) {
    background.setAttribute(attribute, bounds[attribute])
  }
  background.setAttribute('fill', palette.surfaceSoft)
  background.setAttribute('aria-hidden', 'true')
  svg.prepend(background)

  // XML preserves the XHTML labels and the nested SVG icons in a standalone file.
  const xml = new XMLSerializer().serializeToString(svg)
  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' })
  const filename = [...title.replace(/[\\/:*?"<>|\p{Cc}]/gu, '-')].slice(0, 60).join('')
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = `${filename}.svg`
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
