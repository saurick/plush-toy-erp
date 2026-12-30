import React from 'react'
import { BranchesOutlined, InboxOutlined, ProfileOutlined, ToolOutlined } from '@ant-design/icons'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { ConnectionPath } from '@/common/components/diagram/DiagramConnections.jsx'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import { WorkbenchDiagramCanvas } from '../WorkbenchDiagramCanvas.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { businessChainRoleLabel } from '../../config/devBusinessChainNodeCatalog.mjs'
import { WorkflowTaskDiscoveryCatalog as catalog } from '../../../common/consts/workflowTaskDiscovery.generated.mjs'
import { fulfillmentStepMatchesRole } from '../../../erp/utils/workflowFulfillment.mjs'
import { buildFulfillmentChain, buildFulfillmentChainWires, fulfillmentPositions, fulfillmentConnections, fulfillmentWideWidth, fulfillmentSingleRowWidth } from '../../config/devFulfillmentChain.mjs'
import { MapSignal } from './BusinessMapLenses.jsx'
import { spotlight } from '../../config/devNodeTaskPackage.mjs'
import './fulfillmentChain.css'

const model = buildFulfillmentChain()
const connections = fulfillmentConnections(model)
const positions = fulfillmentPositions(model)
const phaseIcons = { preparation: ProfileOutlined, production: ToolOutlined, delivery: InboxOutlined }

function revealSelectedStage(map) {
  const target = map?.querySelector('[data-stage-exception][aria-pressed="true"]')
    || map?.querySelector('[data-stage-card][data-selected]')
  const viewport = map?.closest('.erp-diagram-canvas')
  if (!viewport || !target?.getClientRects().length) return
  revealChildInScrollContainer(viewport, target, 'inline')
  revealChildInScrollContainer(viewport, target)
  // 文档流分栏时图纸随内容增高，画布内平移仍可能让所选卡片留在屏外。
  if (map.closest('.app-side-layout[data-document-flow][data-split-layout="right"]')) {
    const box = target.getBoundingClientRect()
    if (box.top < 0 || box.bottom > window.innerHeight) {
      target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    }
  }
}

function PhaseTitle({ phase }) {
  const Icon = phaseIcons[phase.key] || ProfileOutlined
  return (
    <div className="erp-dev-chain__phase-heading">
      <Icon aria-hidden="true" /><h3>{phase.label}</h3>
      <span>{phase.entries.length} 个环节</span>
    </div>
  )
}

function wiresForStage(chain, active) {
  return [...chain.readingEdges, ...chain.conditionalEdges]
    .filter((wire) => wire.from === active || wire.to === active)
    .flatMap(({ from, to }) => [from, to])
}

const relativeRect = (node, base, scale) => {
  const box = node.getBoundingClientRect()
  return { x: (box.left - base.left) / scale, y: (box.top - base.top) / scale, width: box.width / scale, height: box.height / scale }
}

function FulfillmentMap({ lenses, businessCatalog, direction, role, matchingStages, selectedStage, handling, detailID, overviewRef, onSelectStage, onOpenException }) {
  const mapRef = React.useRef(null)
  const [geometry, setGeometry] = React.useState({ width: 0, height: 0, stages: {} })
  const vertical = direction === 'TB' || (geometry.width > 0 && geometry.width < fulfillmentWideWidth)
  const singleRow = !vertical && geometry.width >= fulfillmentSingleRowWidth
  const [preview, setPreview] = React.useState(null)
  const active = preview || selectedStage
  const lit = spotlight(connections.edges, active)
  const connected = new Set(wiresForStage(model, active))
  const markerID = React.useId().replaceAll(':', '')
  const wires = React.useMemo(() => buildFulfillmentChainWires(connections, geometry), [geometry])
  const bindMap = React.useCallback((node) => {
    mapRef.current = node
    if (overviewRef) overviewRef.current = node
  }, [overviewRef])
  React.useLayoutEffect(() => {
    const map = mapRef.current
    if (!map) return undefined
    const viewport = map.closest('.erp-dev-visualization__figure-viewport')
    let frame
    const measure = () => {
      const base = map.getBoundingClientRect()
      // Use sheet coordinates even when the viewer scales the rendered cards.
      const scale = base.width / parseFloat(getComputedStyle(map).width)
      if (!scale || !map.clientWidth) return
      const next = {
        viewportWidth: viewport.clientWidth,
        width: map.clientWidth,
        height: map.clientHeight,
        vertical,
        stages: Object.fromEntries([...map.querySelectorAll('[data-chain-stage]')].map((node) => [node.dataset.chainStage, { ...relativeRect(node, base, scale), phase: node.closest('[data-chain-phase]').dataset.chainPhase }])),
      }
      setGeometry((previous) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure) }
    measure()
    const observer = new ResizeObserver(schedule)
    observer.observe(viewport)
    observer.observe(map)
    map.querySelectorAll('[data-chain-stage]').forEach((node) => observer.observe(node))
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [vertical, singleRow, matchingStages])
  React.useLayoutEffect(() => {
    if (!selectedStage || !geometry.width) return undefined
    const frame = requestAnimationFrame(() => revealSelectedStage(mapRef.current))
    return () => cancelAnimationFrame(frame)
  }, [geometry.viewportWidth, geometry.width, geometry.height, selectedStage, handling])

  return (
    <div
      className="erp-dev-chain__map"
      data-panel-reveal="local"
      ref={bindMap}
      data-orientation={vertical ? 'vertical' : 'horizontal'}
      data-single-row={singleRow || undefined}
    >
      <svg className="erp-dev-chain__wires" width={geometry.width || '100%'} height={geometry.height || '100%'} role="group" aria-label={`${catalog.fulfillment_flow.length}环节总链与约定分支`}>
        {wires.paths.map((wire) => (
          <ConnectionPath
            key={wire.key}
            edge={wire}
            d={wire.d}
            data-chain-wire={wire.key}
            data-active={active === wire.from || active === wire.to || undefined}
            data-map-muted={lit && (!lit.has(wire.from) || !lit.has(wire.to)) || undefined}
            data-wire-from={wire.from}
            data-wire-to={wire.to}
            data-conditional-wire={wire.kind === 'condition' || undefined}
          />
        ))}
      </svg>
      {model.phases.map((phase) => (
        <section className="erp-dev-chain__phase" key={phase.key} aria-label={phase.label} data-chain-phase={phase.key} style={{ '--main-count': phase.stages.length }}>
          <PhaseTitle phase={phase} />
          {phase.entries.map(({ step, number, label, hint }) => {
              const card = lenses?.cards.get(step.stage)
              const roles = step.role_keys.map((key) => businessChainRoleLabel(businessCatalog, key))
              const firstRole = step.role_keys[0] === 'pmc' ? 'PMC' : roles[0]
              const owners = roles.length > 2 ? `${firstRole}等 ${roles.length} 岗` : roles.join('、')
              return (
                <div
                  className="erp-dev-chain__stage"
                  data-connected={connected.has(step.stage) || undefined}
                  key={step.stage}
                  data-chain-stage={step.stage}
                  data-map-tone={card?.signal}
                  data-map-muted={(lit && !lit.has(step.stage)) || card?.match === false || undefined}
                  data-fulfillment-stage={step.stage}
                  data-role-match={matchingStages ? matchingStages.has(step.stage) : role === 'all' ? undefined : fulfillmentStepMatchesRole(step, role)}
                  data-conditional={step.branch || undefined}
                  data-selected={selectedStage === step.stage || undefined}
                  style={{ '--stage-position': positions.get(step.stage) }}
                >
                  <button
                    className="erp-dev-chain__stage-card erp-dev-chain__stage-main"
                    data-stage-card
                    data-graph-node={step.stage}
                    data-selected={selectedStage === step.stage || undefined}
                    type="button"
                    onMouseEnter={() => setPreview(step.stage)}
                    onMouseLeave={() => setPreview(null)}
                    onFocus={() => setPreview(step.stage)}
                    onBlur={() => setPreview(null)}
                    title={`${step.label} · ${roles.join('、')}`}
                    aria-describedby={markerID + step.stage}
                    aria-label={`${number} ${step.label}`}
                    aria-pressed={selectedStage === step.stage}
                    aria-controls={selectedStage === step.stage ? detailID : undefined}
                    onClick={() => onSelectStage(step.stage)}
                  >
                    <span>{String(number).padStart(2, '0')}</span><strong>{label}</strong>
                    <small id={markerID + step.stage}>
                      {step.branch ? <b>{hint}</b> : owners}
                      {matchingStages && (matchingStages.has(step.stage) ? ' · 匹配' : ' · 无匹配')}
                    </small>
                    <MapSignal card={card} />
                  </button>
                  <button
                    className="erp-dev-chain__exception-trigger"
                    data-stage-exception={step.stage}
                    type="button"
                    aria-label={`${number} ${label} · 异常处理`}
                    aria-pressed={selectedStage === step.stage && handling}
                    aria-controls={selectedStage === step.stage && handling ? detailID : undefined}
                    onClick={() => onOpenException(step)}
                  >
                    <BranchesOutlined aria-hidden="true" /> 异常处理
                  </button>
                </div>
              )
          })}
        </section>
      ))}
    </div>
  )
}

export default function FulfillmentChainCanvas({ onSelectStage, onOpenException, onHandling, ...props }) {
  const { overviewRef } = props
  const revealSelection = React.useCallback(() => revealSelectedStage(overviewRef.current), [overviewRef])
  const inspect = (open) => (...args) => {
    if (document.fullscreenElement?.contains(overviewRef.current)) document.exitFullscreen()
    open(...args)
  }
  const map = (direction) => <FulfillmentMap {...props} direction={direction} onSelectStage={inspect(onSelectStage)} onOpenException={inspect(onHandling)} />
  return (
    <div className="erp-dev-chain" data-fulfillment-chain>
      <DiagramViewer
        onZoomChange={revealSelection}
        renderer={WorkbenchDiagramCanvas}
        notation="dependency"
        connectionLegend={connections}
        title="订单履约总图"
        heading={{ children: props.lenses.summary, counts: `${connections.nodes.length - model.conditionalEdges.length} 个主线环节 · ${model.conditionalEdges.length} 个约定分支` }}
        layout="fluid"
        directionBreakpoint={fulfillmentWideWidth}
      >
        {map}
      </DiagramViewer>
      <div className="erp-dev-chain__independent"><span>独立业务</span>{model.independent.map((guide) => <ToolbarButton size="small" key={guide.key} aria-pressed={props.selectedGuide === guide.key} onClick={() => onOpenException(guide)}>{guide.label}</ToolbarButton>)}</div>
    </div>
  )
}
