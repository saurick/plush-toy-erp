import React from 'react'
import { CONNECTIONS, CONNECTION_TONES } from '@/common/components/diagram/diagramConnections.mjs'
import BusinessChainSymbol, { NotationMark } from './BusinessChainSymbol.jsx'
import { DevReferenceLink } from '../DevReadingNavigation.jsx'
import { DEV_INTEGRATION_ROUTE, DEV_TASK_HANDLING_ROUTE } from '../../config/devRoutes.mjs'
import { chainMark, notationMarks } from '../../config/devChainSymbols.mjs'
import { decisionURL, receiptStateURL } from '../../config/devModeling.mjs'
import { diagramDomainStyle } from '@/common/components/diagram/diagramSemantics.mjs'
import { ProjectConvention } from '../LegendPurpose.jsx'
import { ConnectionLegendPanel, ConnectionSample } from '@/common/components/diagram/DiagramConnections.jsx'
import { CHAIN_ARROW_SIZE, businessChainDataOutlinePath } from '../../config/devBusinessChainDesignView.mjs'
import { businessChainLegend, chainArrowTypes } from '../../config/devBusinessChainLegend.mjs'
import './businessChainDesigner.css'

export function BusinessChainDataOutline({ width, height, outline }) {
  const box = { width, height }
  return (
    <svg
      className="erp-chain-design__data-outline"
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      focusable="false"
    >
      <path className="erp-chain-design__data-face" d={businessChainDataOutlinePath(outline, box, 1.5)} />
      <path className="erp-chain-design__data-highlight" d={businessChainDataOutlinePath(outline, box, -2.5)} />
    </svg>
  )
}

const completeLegend = businessChainLegend()
function NodeSample({ outline, type, terminal }) {
  return (
    <span className="erp-chain-design__legend-node" data-node-outline={outline} aria-hidden="true">
      {['object', 'store'].includes(outline) && <BusinessChainDataOutline outline={outline} width={48} height={24} />}
      <BusinessChainSymbol type={type} terminal={terminal} />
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
      data-related={groups.get(kind)?.includes(focused) || preview?.kind === kind || undefined}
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

export function BusinessChainArrows({ id, routes = [] }) {
  const arrows = chainArrowTypes(routes.map(({ wireKind, pathKind }) => ({ kind: wireKind, pathKind })))
  return (
    <defs>
      {routes.some((edge) => edge.flowOrigin) && (
        <marker id={`${id}-conditional`} viewBox="0 0 14 14" markerWidth="14" markerHeight="14" markerUnits="userSpaceOnUse" refX="0" refY="7" orient="auto">
          <path d="M0 7L6 3L12 7L6 11Z" stroke={CONNECTION_TONES.textMuted} strokeWidth="1.5" fill="var(--erp-surface-bg)" />
        </marker>
      )}
      {[...arrows].map(([kind, type]) => (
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
            ? <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke={CONNECTION_TONES[type.tone]} strokeWidth="1.6" />
            : <path d="M 0 0 L 10 5 L 0 10 z" fill={CONNECTION_TONES[type.tone]} />}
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
      {items.map(({ key, outline, name, type, terminal, exception }) => {
        const mark = chainMark(type, terminal)
        const identity = notationMarks[mark].label
        return (
          <LegendItem
            controls={controls}
            kind={key}
            className="erp-chain-design__legend-item"
            data-type={type}
            data-end-sample={terminal || undefined}
            data-legend-outline={outline}
            data-exception-node={exception || undefined}
            title={exception ? '此类节点均位于异常分支' : undefined}
            key={key}
          >
            <NodeSample outline={outline} type={type} terminal={terminal} />
            {controls ? name : `${identity} · ${name}`}
          </LegendItem>
        )
      })}
    </section>
  )
}

function LegendSymbols({ legend, controls }) {
  return (
    <>
      {controls && legend.meanings.map(({ label, items }) => (
        <section key={label} className="erp-chain-design__legend-group erp-chain-design__legend-paths" aria-label={label}>
          <strong className="erp-chain-design__legend-group-title">{label}</strong>
          {items.map(({ kind, samples }) => {
            const { name, tone, hint } = CONNECTIONS[kind]
            return (
              <LegendItem
                key={kind}
                kind={`path/${kind}`}
                data-path-meaning={kind}
                controls={controls}
                className="erp-chain-design__legend-item"
                title={hint}
              >
                <span className="erp-chain-design__legend-lines">
                  {samples.map((sample) => (
                    <ConnectionSample
                      key={`${sample.kind}-${sample.flowOrigin}`}
                      kind={sample.kind}
                      notation={controls.notation}
                      marker={sample.flowOrigin}
                      color={CONNECTION_TONES[tone]}
                    />
                  ))}
                </span>
                {name}
              </LegendItem>
            )
          })}
        </section>
      ))}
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
          <LegendNodes items={legend.nodes} label="BPMN 对照" />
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
        <ProjectConvention>领域色与节点映射</ProjectConvention>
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
