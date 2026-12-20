import React from 'react'
import { CHAIN_ARROW_SIZE, CHAIN_EDGE_LABEL_SIZE, placeBusinessChainLabel, placeBusinessChainOutlet } from '../../config/devBusinessChainDesignView.mjs'

export default function BusinessChainEdgeLabel({ routeKey, outlet, children }) {
  if (!children) return null
  return (
    <>
      <line className="erp-chain-design__outlet-leader" aria-hidden="true" />
      <g className="erp-chain-design__edge-label" data-outlet-label={outlet} data-readable-label>
        <rect />
        <text data-route={routeKey}>{children}</text>
      </g>
    </>
  )
}

export function positionBusinessChainEdgeLabels(surface, routes, options = {}) {
  if (!surface) return
  const {
    cards = [...surface.querySelectorAll('[data-design-node]')].map((node) => [node.dataset.designNode, node]),
    avoid = [...surface.querySelectorAll('.erp-chain-design__port, [data-overview-band] strong, .erp-chain-design__lane strong')],
  } = options
  const svg = surface.querySelector(':scope > .erp-chain-design__lines')
  const labels = [...(svg?.querySelectorAll('text[data-route]') || [])]
  if (!labels.length) return
  const origin = surface.getBoundingClientRect()
  const scale = origin.width / surface.offsetWidth
  if (!scale) return
  const boxFor = (element) => {
    let target = element
    if (element.tagName === 'STRONG') {
      target = surface.ownerDocument.createRange()
      target.selectNodeContents(element)
    }
    const rect = target.getBoundingClientRect()
    return {
      left: (rect.left - origin.left) / scale,
      right: (rect.right - origin.left) / scale,
      top: (rect.top - origin.top) / scale,
      bottom: (rect.bottom - origin.top) / scale,
    }
  }
  const cardBoxes = new Map(cards.map(([key, element]) => [key, boxFor(element)]))
  const cardBounds = [...cardBoxes.values()]
  const endpoints = [...svg.querySelectorAll('.erp-chain-design__continuation circle')]
  const obstacles = [...cardBounds, ...avoid.map(boxFor), ...endpoints.map(boxFor)]
  const extent = {
    left: Math.min(...obstacles.map((box) => box.left)),
    right: Math.max(...obstacles.map((box) => box.right)),
    top: Math.min(...obstacles.map((box) => box.top)),
    bottom: Math.max(...obstacles.map((box) => box.bottom)),
  }
  const obstacleBetween = (start, end) => ({
    left: Math.min(start.x, end.x),
    right: Math.max(start.x, end.x),
    top: Math.min(start.y, end.y),
    bottom: Math.max(start.y, end.y),
  })
  for (const { segments, continuation } of routes) {
    segments.forEach((segment, index) => {
      obstacles.push({ ...obstacleBetween(segment.start, segment.end), segment })
      const next = segments[index + 1]
      if (next && !continuation) obstacles.push(obstacleBetween(segment.end, next.start))
    })
  }
  const byKey = new Map(routes.map((edge) => [edge.key, edge]))
  const priority = (label) => Number(Boolean(byKey.get(label.dataset.route)?.branchLabel || byKey.get(label.dataset.route)?.loopDirection))
  labels.sort((a, b) => priority(b) - priority(a))
  for (const label of labels) label.parentElement.style.removeProperty('display')
  const measured = labels.map((label) => [label, label.getBBox()])
  const place = (label, text, inlineOnly) => {
    const group = label.parentElement
    const route = byKey.get(label.dataset.route)
    if (!route) {
      group.style.display = 'none'
      return true
    }
    const { segments, from, to } = route
    const padX = CHAIN_EDGE_LABEL_SIZE.horizontalPadding
    const width = text.width + padX * 2
    const height = Math.max(CHAIN_EDGE_LABEL_SIZE.height, text.height + 4)
    const padY = (height - text.height) / 2
    const inline = placeBusinessChainLabel(segments, width, height, obstacles, route.kind === 'unknown' ? 0 : CHAIN_ARROW_SIZE * 9 / 10)
    if (inlineOnly && !inline) return false
    const callout = !inline && placeBusinessChainOutlet(segments, width, height, obstacles, {
      extent, cards: cardBounds, from: cardBoxes.get(from), to: cardBoxes.get(to),
    })
    const placed = inline || callout
    const leader = group.previousElementSibling
    leader.style.display = callout ? '' : 'none'
    group.dataset.labelPlacement = inline ? 'inline' : 'callout'
    group.parentElement.toggleAttribute('data-edge-callout', Boolean(callout))
    group.setAttribute('transform', `translate(${placed.left + padX - text.x} ${placed.top + padY - text.y})`)
    const backdrop = label.previousElementSibling
    backdrop.setAttribute('x', String(text.x - padX))
    backdrop.setAttribute('y', String(text.y - padY))
    backdrop.setAttribute('width', String(width))
    backdrop.setAttribute('height', String(height))
    backdrop.setAttribute('rx', String(height / 2))
    if (callout) {
      leader.setAttribute('x1', String(callout.anchor.x))
      leader.setAttribute('y1', String(callout.anchor.y))
      leader.setAttribute('x2', String(callout.x))
      leader.setAttribute('y2', String(callout.y))
    }
    obstacles.push(placed)
    return true
  }
  const contextual = ([label]) => label.closest('[data-contextual-label]') !== null
  // Reserve positions for the labels that persist on the map before placing
  // explanatory text that appears while inspecting a relation.
  for (const group of [measured.filter((item) => !contextual(item)), measured.filter(contextual)]) {
    const deferred = group.filter(([label, text]) => !place(label, text, true))
    for (const [label, text] of deferred) place(label, text, false)
  }
}
