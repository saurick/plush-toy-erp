import React, { useLayoutEffect, useRef } from 'react'
import { alignedTrack } from '@/common/components/diagram/diagramRouting.mjs'
import { groupBusinessChainHandoffs } from '../../config/devBusinessChainReading.mjs'
import { CHAIN_ARROW_SIZE, roundedBusinessChainRoute } from '../../config/devBusinessChainDesignView.mjs'
import BusinessChainEdgeLabel, { positionBusinessChainEdgeLabels } from './BusinessChainEdgeLabel.jsx'

const relationLabels = {
  supplies: '供给',
  cross_cuts: '横切影响',
  corrects: '过账后纠正',
  branches_to: '异常去程',
  returns_to: '条件回接',
  reworks: '返工',
}

function positionNeighborWires(graph, center, ports) {
  if (graph.ownerDocument.defaultView.getComputedStyle(graph).display !== 'grid') return
  const wires = new Map([...graph.querySelectorAll('[data-neighbor-wire]')].map((wire) => [wire.dataset.neighborWire, wire]))
  const routes = []
  for (const direction of ['upstream', 'downstream']) {
    const group = ports.filter((port) => port.closest('[data-neighbor-side]').dataset.neighborSide === direction)
    group.forEach((port, index) => {
      // These offsets are relative to the graph and stay stable when the canvas pans or zooms.
      const incoming = direction === 'upstream'
      const peerY = port.offsetTop + port.offsetHeight / 2
      const pinY = center.offsetTop + center.offsetHeight * (index + 1) / (group.length + 1)
      const fromX = incoming ? port.offsetLeft + port.offsetWidth : center.offsetLeft + center.offsetWidth
      const toX = (incoming ? center.offsetLeft : port.offsetLeft) - 1
      const track = alignedTrack(peerY, pinY, center.offsetTop + 6, center.offsetTop + center.offsetHeight - 6)
      const fromY = track ?? (incoming ? peerY : pinY)
      const toY = track ?? (incoming ? pinY : peerY)
      // Turn near the central card and keep one full run for the condition.
      const turn = 12 + index * 6
      const midX = incoming ? toX - turn : fromX + turn
      const route = roundedBusinessChainRoute([
        { x: fromX, y: fromY }, { x: midX, y: fromY }, { x: midX, y: toY }, { x: toX, y: toY },
      ])
      const key = port.dataset.overviewRelation
      wires.get(key)?.querySelectorAll('path').forEach((shape) => shape.setAttribute('d', route.d))
      routes.push({ ...route, key, from: incoming ? key : 'current', to: incoming ? 'current' : key })
    })
  }
  positionBusinessChainEdgeLabels(graph, routes, {
    cards: [['current', center], ...ports.map((port) => [port.dataset.overviewRelation, port])],
    avoid: [...graph.querySelectorAll('[data-neighbor-side] > strong')],
  })
}

export default function BusinessChainHandoffMap({ id, chainKey, label, directionText, relations, relationKey, branchKeys, onRelation }) {
  const graph = useRef(null)
  const { upstream, downstream, branches } = groupBusinessChainHandoffs(relations, chainKey)
  const ordinary = [...upstream, ...downstream]

  useLayoutEffect(() => {
    const surface = graph.current
    if (!surface) return
    const center = surface.querySelector('[data-neighbor-current]')
    const ports = [...surface.querySelectorAll('[data-overview-relation]')]
    const measure = () => positionNeighborWires(surface, center, ports)
    measure()
    const observer = new ResizeObserver(measure)
    for (const element of [surface, center, ...ports]) observer.observe(element)
    return () => observer.disconnect()
  }, [relations])

  const relationProps = (relation) => ({
    'data-overview-relation': relation.key,
    'data-branch-emphasis': branchKeys?.has(relation.key) || undefined,
    'data-dimmed': (branchKeys && !branchKeys.has(relation.key) && relationKey !== relation.key) || undefined,
    'aria-label': `${directionText(relation)}，${relation.label}`,
    'aria-pressed': relationKey === relation.key,
    onClick: () => onRelation(relation.key),
  })
  const renderSide = (entries, incoming) => {
    const title = incoming ? '上游' : '下游'
    return (
      <section className="erp-chain-design__neighbor-group" aria-label={title} data-neighbor-side={incoming ? 'upstream' : 'downstream'}>
        <strong>{title}（{entries.length}）</strong>
        {entries.map((relation) => (
          <button type="button" key={relation.key} className="erp-chain-design__neighbor-relation" {...relationProps(relation)}>
            <strong>{label(incoming ? relation.fromChainKey : relation.toChainKey)}</strong>
            <small className="erp-chain-design__neighbor-narrow-label erp-chain-design__edge-pill">{relation.readingLabel || relationLabels[relation.kind]}</small>
          </button>
        ))}
      </section>
    )
  }

  return (
    <div className="erp-chain-design__neighbors-content">
      {ordinary.length > 0 && (
        <div
          className="erp-chain-design__neighbor-graph"
          data-single-side={upstream.length === 0 || downstream.length === 0 || undefined}
          ref={graph}
        >
          <svg className="erp-chain-design__lines erp-chain-design__neighbor-lines" aria-hidden="true" focusable="false">
            <defs>
              {['known', 'correction', 'highlighted'].map((kind) => (
                <marker key={kind} id={`${id}-${kind}`} data-design-arrow={kind} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth={CHAIN_ARROW_SIZE} markerHeight={CHAIN_ARROW_SIZE} orient="auto">
                  <path d="M 0 0 L 10 5 L 0 10 z" />
                </marker>
              ))}
            </defs>
            {ordinary.map((relation) => {
              const selected = relation.key === relationKey
              const marker = selected ? 'highlighted' : relation.kind === 'corrects' ? 'correction' : 'known'
              return (
                <g
                  key={relation.key}
                  data-neighbor-wire={relation.key}
                  data-relation-kind={relation.kind}
                  data-selected={selected || undefined}
                  data-highlighted={selected || undefined}
                  data-branch-emphasis={branchKeys?.has(relation.key) || undefined}
                  data-muted={((relationKey || branchKeys) && !selected && !branchKeys?.has(relation.key)) || undefined}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => onRelation(relation.key)}
                >
                  <title>{directionText(relation)}：{relation.label}</title>
                  <path className="erp-chain-design__edge-hit" />
                  <path className="erp-chain-design__edge" markerEnd={`url(#${id}-${marker})`} />
                  <BusinessChainEdgeLabel routeKey={relation.key}>{relation.readingLabel || relationLabels[relation.kind]}</BusinessChainEdgeLabel>
                </g>
              )
            })}
          </svg>
          {upstream.length > 0 && (
            <>
              {renderSide(upstream, true)}
              <span data-neighbor-direction-arrow aria-hidden="true">↓</span>
            </>
          )}
          <div className="erp-chain-design__neighbor-current" data-neighbor-current>
            <small>当前链路</small>
            <strong>{label(chainKey)}</strong>
          </div>
          {downstream.length > 0 && (
            <>
              <span data-neighbor-direction-arrow aria-hidden="true">↓</span>
              {renderSide(downstream, false)}
            </>
          )}
        </div>
      )}
      {branches.size > 0 && (
        <div className="erp-chain-design__neighbor-exceptions">
          <strong>异常与回接</strong>
          {[...branches].map(([peer, entries]) => (
            <section className="erp-chain-design__neighbor-branch" key={peer} aria-label={`${label(peer)}的异常与回接`}>
              <span className="erp-chain-design__neighbor-end">本链</span>
              <div className="erp-chain-design__neighbor-tracks">
                {entries.map((relation) => (
                  <button
                    type="button"
                    key={relation.key}
                    className="erp-chain-design__neighbor-track"
                    data-direction={relation.toChainKey === chainKey ? 'upstream' : 'downstream'}
                    {...relationProps(relation)}
                  >
                    <span className="erp-chain-design__edge-pill">{relation.readingLabel || relationLabels[relation.kind]}</span>
                  </button>
                ))}
              </div>
              <strong className="erp-chain-design__neighbor-end">{label(peer)}</strong>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
