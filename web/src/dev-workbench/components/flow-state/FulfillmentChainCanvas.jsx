import React from 'react'
import { flushSync } from 'react-dom'
import { BranchesOutlined, InboxOutlined, ProfileOutlined, ToolOutlined } from '@ant-design/icons'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { ConnectionPath, StaticConnectionPath } from '@/common/components/diagram/DiagramConnections.jsx'
import { WorkbenchDiagramCanvas } from '../WorkbenchDiagramCanvas.jsx'
import { FlowDiagramPrintContext } from './FlowDiagramPrintContext.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { businessChainRoleLabel } from '../../config/devBusinessChainNodeCatalog.mjs'
import { WorkflowTaskDiscoveryCatalog as catalog } from '../../../common/consts/workflowTaskDiscovery.generated.mjs'
import { fulfillmentStepMatchesRole } from '../../../erp/utils/workflowFulfillment.mjs'
import { buildFulfillmentChain, buildFulfillmentChainWires, fulfillmentChainColumns, fulfillmentConnections, fulfillmentWideWidth } from '../../config/devFulfillmentChain.mjs'
import './fulfillmentChain.css'

const model = buildFulfillmentChain()
const connections = fulfillmentConnections(model)
const phaseIcons = { preparation: ProfileOutlined, production: ToolOutlined, delivery: InboxOutlined }

function PhaseTitle({ phase }) {
  const Icon = phaseIcons[phase.key] || ProfileOutlined
  return (
    <div className="erp-dev-chain__phase-heading">
      <h3><Icon aria-hidden="true" /> {phase.label}<small>{phase.entries[0].number}—{phase.entries.at(-1).number}</small></h3>
      {phase.branches.length > 0 && <span>按约定办理 {phase.branches.length} 项</span>}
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

function FulfillmentMap({ businessCatalog, relationByStage, role, matchingStages, selectedStage, selectedGuide, detailID, overviewRef, onSelectStage, onOpenException }) {
  const Wire = React.useContext(FlowDiagramPrintContext) ? StaticConnectionPath : ConnectionPath
  const mapRef = React.useRef(null)
  const [geometry, setGeometry] = React.useState({ width: 0, height: 0, stages: {} })
  const columns = fulfillmentChainColumns(geometry.width || fulfillmentWideWidth)
  const [preview, setPreview] = React.useState(null)
  const active = preview || selectedStage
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
    let frame
    const measure = () => {
      const base = map.getBoundingClientRect()
      // Use sheet coordinates even when the viewer scales the rendered cards.
      const scale = base.width / parseFloat(getComputedStyle(map).width)
      if (!scale || !map.clientWidth) return
      const next = {
        width: map.clientWidth,
        height: map.clientHeight,
        stages: Object.fromEntries([...map.querySelectorAll('[data-chain-stage]')].map((node) => [node.dataset.chainStage, relativeRect(node.querySelector('[data-stage-card]'), base, scale)])),
      }
      setGeometry((previous) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure) }
    // Printing changes layout without waiting for a ResizeObserver animation frame.
    const preparePrint = () => flushSync(measure)
    measure()
    const observer = new ResizeObserver(schedule)
    observer.observe(map)
    window.addEventListener('beforeprint', preparePrint)
    window.addEventListener('afterprint', schedule)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('beforeprint', preparePrint)
      window.removeEventListener('afterprint', schedule)
    }
  }, [columns])
  React.useLayoutEffect(() => {
    if (!selectedStage || !geometry.width) return undefined
    // Splitting the workspace can move a visible stage into a later row.
    const frame = requestAnimationFrame(() => {
      const map = mapRef.current
      const target = map?.querySelector('[data-stage-exception][aria-pressed="true"]')
        || map?.querySelector('[data-stage-card][data-selected]')
      if (target?.getClientRects().length) target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [geometry.width, selectedStage, selectedGuide])

  return (
    <div className="erp-dev-chain__map" ref={bindMap}>
      <svg className="erp-dev-chain__wires" width={geometry.width || '100%'} height={geometry.height || '100%'} role="group" aria-label={`${catalog.fulfillment_flow.length}环节总链与约定分支`}>
        {wires.paths.map((wire) => (
          <Wire
            key={wire.key}
            edge={wire}
            d={wire.d}
            data-chain-wire={wire.key}
            data-active={active === wire.from || active === wire.to || undefined}
            data-wire-from={wire.from}
            data-wire-to={wire.to}
            data-conditional-wire={wire.kind === 'condition' || undefined}
          />
        ))}
      </svg>
      {model.phases.map((phase) => (
        <section className="erp-dev-chain__phase" key={phase.key} aria-label={phase.label} data-chain-phase={phase.key}>
          <PhaseTitle phase={phase} />
          <div className="erp-dev-chain__grid" style={{ '--chain-columns': columns }}>
            {phase.entries.map(({ step, number, label }) => {
              const roles = step.role_keys.map((key) => businessChainRoleLabel(businessCatalog, key))
              const actions = relationByStage.get(step.stage).actions.length
              const owners = roles.length > 2 ? `${roles[0]}等 ${roles.length} 岗` : roles.join('、')
              return (
                <div className="erp-dev-chain__stage" data-connected={connected.has(step.stage) || undefined} key={step.stage} data-chain-stage={step.stage} data-fulfillment-stage={step.stage} data-role-match={matchingStages ? matchingStages.has(step.stage) : role === 'all' ? undefined : fulfillmentStepMatchesRole(step, role)} data-conditional={step.branch || undefined} data-related={selectedGuide && step.handling?.guides.includes(selectedGuide) || undefined}>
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
                    <span>{number}</span><strong>{label}</strong>
                    <small id={markerID + step.stage}>
                      {step.branch && <b>按约定 · </b>}{owners} · <span>{actions} 项</span>
                    </small>
                  </button>
                  {step.handling?.guides.map((key) => {
                    const guide = catalog.exception_guides.find((item) => item.key === key)
                    return (
                      <div className="erp-dev-chain__stage-branch" key={key}>
                        <button
                          className="erp-dev-chain__exception-trigger"
                          data-stage-exception={step.stage}
                          data-stage-guide={key}
                          type="button"
                          aria-label={`${number} · ${guide.diagram.branch_label}`}
                          aria-pressed={selectedStage === step.stage && selectedGuide === key}
                          onClick={() => onOpenException(guide, step.stage)}
                        >
                          <BranchesOutlined aria-hidden="true" /> {guide.diagram.branch_label}
                        </button>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

export default function FulfillmentChainCanvas({ onSelectStage, onOpenException, ...props }) {
  const printing = React.useContext(FlowDiagramPrintContext)
  const viewport = React.useRef(null)
  const saved = React.useRef(null)
  const bindViewport = React.useCallback((next) => {
    if (!next && viewport.current) saved.current = viewport.current.readViewport()
    viewport.current = next
  }, [])
  const inspect = (open) => (...args) => {
    if (document.fullscreenElement?.contains(props.overviewRef.current)) document.exitFullscreen()
    open(...args)
  }
  const map = <FulfillmentMap {...props} onSelectStage={inspect(onSelectStage)} onOpenException={inspect(onOpenException)} />
  return (
    <div className="erp-dev-chain" data-fulfillment-chain>
      {printing ? map : (
        <DiagramViewer
          renderer={WorkbenchDiagramCanvas}
          notation="dependency"
          connectionLegend={connections}
          title="订单履约总图"
          heading={{ counts: `${connections.nodes.length} 个环节 · ${connections.edges.length} 条关系` }}
          layout="fluid"
          directionBreakpoint={fulfillmentWideWidth}
          initialViewport={saved.current}
          viewportRef={bindViewport}
        >
          {map}
        </DiagramViewer>
      )}
      {printing && (
        <p className="erp-dev-chain__legend">
          <span>实线为阅读顺序 · 虚线为约定分支</span>
          <span><BranchesOutlined /> 异常按来源处理 · 环节内计关联动作，不代表实际进度</span>
        </p>
      )}
      <div className="erp-dev-chain__independent"><span>独立业务</span>{model.independent.map((guide) => <ToolbarButton size="small" key={guide.key} onClick={() => onOpenException(guide)}>{guide.label}</ToolbarButton>)}</div>
    </div>
  )
}
