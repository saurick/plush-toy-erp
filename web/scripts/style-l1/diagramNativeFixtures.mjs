import { measureDiagramFit } from './diagramFitMeasurements.mjs'
import { centeredIntegrationSvg } from '../../src/dev-workbench/config/devIntegrationArchitectureSvg.mjs'
import { positionBusinessChainEdgeLabels } from '../../src/dev-workbench/components/flow-state/BusinessChainEdgeLabel.jsx'
import '../../src/dev-workbench/components/flow-state/businessChainDesigner.css'

function endpoints(line) {
  return ['x1', 'y1', 'x2', 'y2'].map((attr) => line[attr].baseVal.value)
}

function bounds(element) {
  const { x, y, width, height } = element.getBBox()
  const matrix = element.getScreenCTM()
  const local = element.closest('svg').getScreenCTM().inverse().multiply(matrix)
  return [x + local.e, y + local.f, x + local.e + width, y + local.f + height]
}

export function readArchitecture({ svg, nodes, key, count, offset }) {
  const root = new DOMParser().parseFromString(centeredIntegrationSvg(svg), 'image/svg+xml').documentElement
  document.body.append(root)
  try {
    const shift = root.querySelector('[data-architecture-content]').transform.baseVal.consolidate().matrix
    const paths = [...root.querySelectorAll('path.ia-line[marker-end]')]
    if (paths.length !== count) throw new Error(`${key} 连线数与登记不一致`)
    const edges = paths.map((path) => {
      const g = path.parentElement
      const sequence = !g.hasAttribute('data-architecture-relation')
      const label = g.querySelector(sequence ? 'text' : 'rect.ia-badge')
      const leader = g.querySelector('line.ia-leader')
      const marks = [...g.querySelectorAll('[data-wire-continuation]')]
      const number = Number(marks[0]?.textContent)
      const ports = marks.flatMap((mark) => {
        const circle = mark.querySelector('circle')
        if (marks.length !== 2 || Number(mark.textContent) !== number || circle?.r.baseVal.value !== 11 ||
          !circle.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return []
        const { x, y } = new DOMPoint(circle.cx.baseVal.value, circle.cy.baseVal.value)
          .matrixTransform(path.getScreenCTM().inverse().multiply(circle.getScreenCTM()))
        return [{ x, y }]
      })
      return {
        id: g.dataset.architectureItem,
        d: g.querySelector('.ia-edge-hit').getAttribute('d'),
        paintD: path.getAttribute('d'),
        continuation: marks.length ? { number, ports } : undefined,
        text: g.querySelector('text')?.textContent,
        marker: [0, sequence ? 0 : 7 / 8 * root.querySelector('marker').markerWidth.baseVal.value],
        label: label && bounds(label).map((n, i) => n - offset - (i % 2 ? shift.f : shift.e)),
        placement: sequence ? 'above' : leader && 'callout',
        leader: leader && endpoints(leader),
      }
    })
    return { key, edges, nodes, fit: measureDiagramFit(root), labels: edges.filter((e) => e.label).length }
  } finally {
    root.remove()
  }
}

export function readChain({ key, cards, routes, scopeEmpty }) {
  const surface = document.createElement('div')
  surface.style.cssText = 'width:1600px;position:absolute;top:0;left:0'
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.classList.add('erp-chain-design__lines')
  surface.append(svg)
  const nodes = cards.map(({ id, x, y, width, height }) => {
    const node = document.createElement('div')
    node.dataset.designNode = id
    node.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${width}px;height:${height}px`
    surface.append(node)
    return [x, y, x + width, y + height]
  })
  const targets = new Map()
  for (const route of routes) {
    for (const { x, y } of route.continuation?.ports || []) {
      const mark = document.createElementNS(svg.namespaceURI, 'g')
      mark.setAttribute('class', 'erp-chain-design__continuation')
      mark.innerHTML = `<circle r="11" cx="${x}" cy="${y}"/>`
      svg.append(mark)
    }
    if (!route.label) continue
    const g = document.createElementNS(svg.namespaceURI, 'g')
    g.innerHTML = '<line/><g class="erp-chain-design__edge-label"><rect/><text/></g>'
    const text = g.querySelector('text')
    text.dataset.route = route.key
    text.textContent = route.label
    svg.append(g)
    targets.set(route.key, g)
  }
  document.body.append(surface)
  try {
    positionBusinessChainEdgeLabels(surface, routes)
    const edges = routes.map((item) => {
      const g = targets.get(item.key)
      const leader = g?.querySelector('line')
      return {
        id: item.key,
        d: item.d,
        continuation: item.continuation,
        text: item.label,
        label: g && bounds(g.querySelector('rect')),
        placement: g?.querySelector('g').dataset.labelPlacement,
        leader: leader && leader.style.display !== 'none' && endpoints(leader),
        marker: [0, item.kind === 'unknown' ? 0 : 9.45],
      }
    })
    return { key, scopeEmpty, nodes, edges, labels: targets.size }
  } finally {
    surface.remove()
  }
}
