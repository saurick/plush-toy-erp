import { useLayoutEffect, useRef, useState } from 'react'
import { connectionKinds, nextDiagramWire } from '@/common/components/diagram/diagramConnections.mjs'
import { useDiagramLegendSelection } from '@/common/components/diagram/useDiagramLegend.mjs'
import { businessChainLegend, businessChainTypeKey, readBusinessChainDiagram } from '../../config/devBusinessChainLegend.mjs'

const emptyLegend = businessChainLegend({ nodes: [], edges: [] })
const diagramAttributes = ['d', 'data-domain', 'data-type', 'data-terminal', 'data-exception-node',
  'data-design-edge', 'data-path-kind', 'data-flow-origin', 'data-design-edge-key', 'data-node-outline', 'data-wire-kind', 'data-relation-kind']

function legendIndex(surface) {
  const diagram = readBusinessChainDiagram(surface)
  const items = []
  for (const { id, domain, type, terminal } of diagram.nodes) {
    for (const kind of [`domain:${domain}`, businessChainTypeKey(type, terminal)]) {
      items.push({ key: JSON.stringify([id, kind]), kind, node: id })
    }
  }
  for (const { element, kind, pathKind, neighbors } of diagram.edges) {
    const { designEdgeKey, edgeFrom, edgeTo, neighborWire, overviewRelation } = element.dataset
    const neighbor = neighborWire || overviewRelation
    const heading = element.querySelector('title')?.textContent || element.getAttribute('aria-label')
    items.push({ key: neighbors ? `peer:${neighbor}` : designEdgeKey, kind, pathKind, from: edgeFrom, to: edgeTo, neighbor, heading })
  }
  const groups = new Map()
  for (const item of items) {
    for (const key of [item.kind, ...(item.pathKind ? [`path/${item.pathKind}`] : [])]) {
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(item)
    }
  }
  return {
    ...connectionKinds(groups),
    notation: diagram.notation,
    legend: businessChainLegend(diagram),
    items,
    byId: new Map(items.map((item) => [item.key, item])),
    groups,
  }
}

export function useChainLegend(surfaceRef, scope, selectedEdgeKey, reveal, routes) {
  const [index, setIndex] = useState(() => ({ legend: emptyLegend, items: [], byId: new Map(), groups: new Map(), ...connectionKinds(new Map()) }))
  const controls = useDiagramLegendSelection(index.groups, index.byId, selectedEdgeKey)
  const { hover, inspect, select, active, hits } = controls
  const update = useRef(null)
  // 在 React 提交时同步取数。观察器只补充邻接图二次排线和视口变化。
  useLayoutEffect(() => { update.current?.() }, [routes])
  useLayoutEffect(() => {
    const surface = surfaceRef.current
    let previous
    const refresh = () => {
      const next = legendIndex(surface)
      const signature = JSON.stringify([next.items, next.legend])
      if (signature === previous) return
      previous = signature
      setIndex(next)
      select((keys) => keys.filter((key) => next.groups.has(key)))
      inspect((key) => next.byId.has(key) ? key : null)
      hover(null)
    }
    update.current = refresh
    refresh()
    const changes = new MutationObserver(refresh)
    changes.observe(surface, { subtree: true, childList: true, attributes: true, attributeFilter: diagramAttributes })
    const viewport = new ResizeObserver(refresh)
    viewport.observe(surface.parentElement)
    return () => {
      update.current = null
      changes.disconnect()
      viewport.disconnect()
    }
  }, [surfaceRef, select, hover, inspect])
  useLayoutEffect(() => {
    select([])
    hover(null)
    inspect(null)
  }, [scope, select, hover, inspect])
  const nodes = new Set()
  const wires = new Set()
  const peers = new Set()
  for (const item of hits) {
    if (item.node) nodes.add(item.node)
    else if (item.neighbor) peers.add(item.neighbor)
    else {
      wires.add(item.key)
      nodes.add(item.from)
      nodes.add(item.to)
    }
  }
  const onKeyDown = (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key === 'Escape') {
      if (controls.reset()) event.stopPropagation()
      return
    }
    const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    const { pathMeaning, designEdgeKey } = event.target.dataset
    const lineKind = pathMeaning ? `path/${pathMeaning}` : event.target.dataset.lineKind
    if (!direction || (!lineKind && !designEdgeKey)) return
    const choices = lineKind ? index.groups.get(lineKind) : index.items.filter((item) => item.from)
    const next = nextDiagramWire(choices, index.byId.get(designEdgeKey) || active, direction)
    if (!next) return
    const selector = next.neighbor ? `[data-overview-relation="${CSS.escape(next.neighbor)}"]` : `[data-design-edge-key="${CSS.escape(next.key)}"]`
    const target = surfaceRef.current.querySelector(selector)
    if (!target) return
    event.preventDefault()
    event.stopPropagation()
    if (!lineKind) target.focus({ preventScroll: true })
    hover(null)
    inspect(next.key)
    reveal(target)
  }
  return { ...index, ...controls, nodes, wires, peers, onKeyDown }
}
