import React, { useLayoutEffect, useRef, useState } from 'react'
import { CONNECTIONS, connectionKinds, connectionStyle } from '@/common/components/diagram/diagramConnections.mjs'
import BusinessChainSymbol, { NotationMark } from './BusinessChainSymbol.jsx'
import { DevReferenceLink } from '../DevReadingNavigation.jsx'
import { DEV_INTEGRATION_ROUTE, DEV_TASK_HANDLING_ROUTE } from '../../config/devRoutes.mjs'
import { chainMark, notationMarks } from '../../config/devChainSymbols.mjs'
import { decisionURL, receiptStateURL } from '../../config/devModeling.mjs'
import { diagramDomainStyle } from '@/common/components/diagram/diagramSemantics.mjs'
import { ConnectionLegendPanel, nextDiagramWire, useDiagramLegendSelection } from '@/common/components/diagram/DiagramConnections.jsx'
import { CHAIN_ARROW_SIZE, businessChainSystemOutlinePath } from '../../config/devBusinessChainDesignView.mjs'
import { businessChainLegend, businessChainTypeKey, readBusinessChainDiagram, terminalRecordMark } from '../../config/devBusinessChainLegend.mjs'
import './businessChainDesigner.css'

export function BusinessChainSystemOutline({ width, height }) {
  const box = { width, height }
  return (
    <svg
      className="erp-chain-design__system-outline"
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      focusable="false"
    >
      <path className="erp-chain-design__system-face" d={businessChainSystemOutlinePath(box, 1.5)} />
      <path className="erp-chain-design__system-highlight" d={businessChainSystemOutlinePath(box, -2.5)} />
    </svg>
  )
}

const emptyLegend = businessChainLegend({ nodes: [], edges: [] })
const completeLegend = businessChainLegend()
const diagramAttributes = ['d', 'data-domain', 'data-type', 'data-terminal', 'data-exception-node',
  'data-design-edge', 'data-design-edge-key', 'data-node-outline', 'data-wire-kind', 'data-relation-kind']

function TerminalRecordMark() {
  const size = 10
  const { ringRadius, strokeWidth, dotRadius } = terminalRecordMark(size)
  return (
    <svg width={size} height={size} aria-hidden="true">
      <circle cx="50%" cy="50%" r={ringRadius} fill="none" stroke="currentColor" strokeWidth={strokeWidth} />
      <circle cx="50%" cy="50%" r={dotRadius} fill="currentColor" />
    </svg>
  )
}

function NodeSample({ outline, type, terminalRecord }) {
  return (
    <span className="erp-chain-design__legend-node" data-node-outline={outline} data-terminal-record={terminalRecord || undefined} aria-hidden="true">
      {outline === 'shallow-cut' && <BusinessChainSystemOutline width={48} height={24} />}
      {type && <BusinessChainSymbol type={type} terminal={outline === 'capsule'} />}
      {terminalRecord && <TerminalRecordMark />}
    </span>
  )
}

function LegendItem({ controls, kind, children, ...props }) {
  if (!controls) return <span {...props}>{children}</span>
  const { selection, active, focused, preview, hover, choose, groups } = controls
  const pressed = !active && selection.includes(kind)
  const count = groups.get(kind)?.length || 0
  return (
    <button
      {...props}
      type="button"
      data-count={count}
      aria-pressed={pressed}
      data-related={focused?.kind === kind || preview?.kind === kind || undefined}
      onPointerEnter={(event) => { if (event.pointerType !== 'touch') hover({ kind }) }}
      onPointerLeave={() => hover(null)}
      onFocus={(event) => { if (event.target.matches(':focus-visible')) hover({ kind }) }}
      onBlur={() => hover(null)}
      onClick={() => choose(kind)}
    >
      {children}
    </button>
  )
}

export function chainWireStyle(kind) {
  const { color, strokeDasharray } = connectionStyle(kind)
  return { '--chain-wire-color': color, '--chain-edge-dash': strokeDasharray }
}

export function BusinessChainArrows({ id }) {
  return (
    <defs>
      {Object.entries(CONNECTIONS).filter(([, type]) => !type.undirected).map(([kind, type]) => (
        <marker
          key={kind}
          id={`${id}-${kind}`}
          data-design-arrow={kind}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerUnits="userSpaceOnUse"
          markerWidth={CHAIN_ARROW_SIZE}
          markerHeight={CHAIN_ARROW_SIZE}
          orient="auto-start-reverse"
        >
          {type.open
            ? <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke={connectionStyle(kind).color} strokeWidth="1.6" />
            : <path d="M 0 0 L 10 5 L 0 10 z" fill={connectionStyle(kind).color} />}
        </marker>
      ))}
    </defs>
  )
}

function LegendNodes({ items, controls, label }) {
  if (!items.length) return null
  return (
    <section className="erp-chain-design__legend-group">
      <strong className="erp-chain-design__legend-group-title">{label}</strong>
      {items.map(({ key, outline, name, type, terminalRecord, exception }) => {
        const mark = chainMark(type, outline === 'capsule')
        const identity = mark && notationMarks[mark].label
        return (
          <LegendItem
            controls={controls}
            kind={key}
            className="erp-chain-design__legend-item"
            data-type={type}
            data-end-sample={terminalRecord || outline === 'capsule' || undefined}
            data-legend-outline={outline}
            data-exception-node={exception || undefined}
            title={exception ? '虚线边框表示异常分支节点' : undefined}
            key={key}
          >
            <NodeSample outline={outline} type={terminalRecord ? null : type} terminalRecord={terminalRecord} />
            {controls || !identity ? name : `${identity} · ${type === 'result' ? '本次流程结束' : name}`}
          </LegendItem>
        )
      })}
    </section>
  )
}

function LegendSymbols({ legend, controls }) {
  const standard = ({ type, outline }) => chainMark(type, outline === 'capsule')
  return (
    <>
      {legend.domains.length > 0 && (
        <section className="erp-chain-design__legend-group">
          <strong className="erp-chain-design__legend-group-title">{controls ? '业务领域' : 'ERP 业务领域'}</strong>
          {legend.domains.map(([key, { label }]) => (
            <LegendItem controls={controls} kind={`domain:${key}`} className="erp-chain-design__legend-item" data-legend-domain={key} key={key} style={diagramDomainStyle(key)}>
              <i className="erp-chain-design__legend-swatch" aria-hidden="true" />{label}
            </LegendItem>
          ))}
        </section>
      )}
      {controls ? <LegendNodes items={legend.nodes} controls={controls} label="节点类型" /> : (
        <div className="erp-chain-symbol-groups">
          <LegendNodes items={legend.nodes.filter(standard)} label="BPMN 对照" />
          <LegendNodes items={legend.nodes.filter((item) => !standard(item))} label="ERP 专用标记" />
        </div>
      )}
    </>
  )
}

export function BusinessChainLegendReference() {
  return (
    <section className="erp-wire-legend erp-chain-symbols" aria-label="链路图符号">
      <header>
        <strong>按用途看图</strong>
        <nav className="erp-notation-examples" aria-label="标准图例与实例">
          <DevReferenceLink to={`${DEV_TASK_HANDLING_ROUTE}?view=flow`}><NotationMark kind="user" />BPMN 流程</DevReferenceLink>
          <DevReferenceLink to={decisionURL}><NotationMark kind="decision" />DMN 决策表</DevReferenceLink>
          <DevReferenceLink to={receiptStateURL}><NotationMark kind="state" />UML 状态</DevReferenceLink>
          <DevReferenceLink to={`${DEV_INTEGRATION_ROUTE}?view=architecture&architecture=sequence&chain=purchase_to_inventory`}><NotationMark kind="sequence" />UML 时序</DevReferenceLink>
          <DevReferenceLink to={`${DEV_INTEGRATION_ROUTE}?view=architecture&architecture=entities&chain=purchase_to_inventory`}><NotationMark kind="erd" />ERD 实体关系</DevReferenceLink>
        </nav>
      </header>
      <div className="erp-chain-design__legend" data-complete-legend>
        <LegendSymbols legend={completeLegend} />
      </div>
    </section>
  )
}

function legendIndex(surface) {
  const diagram = readBusinessChainDiagram(surface)
  const items = []
  for (const { id, domain, type, terminal } of diagram.nodes) {
    for (const kind of [`domain:${domain}`, businessChainTypeKey(type, terminal)]) {
      items.push({ key: JSON.stringify([id, kind]), kind, node: id })
    }
  }
  for (const { element, kind, neighbors } of diagram.edges) {
    const { designEdgeKey, edgeFrom, edgeTo, neighborWire, overviewRelation } = element.dataset
    const neighbor = neighborWire || overviewRelation
    const heading = element.querySelector('title')?.textContent || element.getAttribute('aria-label')
    items.push({ key: neighbors ? `peer:${neighbor}` : designEdgeKey, kind, from: edgeFrom, to: edgeTo, neighbor, heading })
  }
  const groups = new Map()
  for (const item of items) {
    if (!groups.has(item.kind)) groups.set(item.kind, [])
    groups.get(item.kind).push(item)
  }
  return {
    ...connectionKinds(groups),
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
    const { lineKind, designEdgeKey } = event.target.dataset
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

export default function BusinessChainLegend({ controls }) {
  return (
    <div data-current-legend>
      <ConnectionLegendPanel index={controls} controls={controls} />
      {controls.legend.nodes.length > 0 && (
        <div className="erp-chain-design__legend">
          <LegendSymbols legend={controls.legend} controls={controls} />
        </div>
      )}
    </div>
  )
}
