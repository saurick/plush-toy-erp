import React, { useId, useLayoutEffect, useState } from 'react'
import { Button } from 'antd'
import { CloseOutlined } from '@ant-design/icons'
import DiagramNodeIcon from '@/common/components/diagram/DiagramNodeIcon.jsx'
import { diagramDomainStyle } from '@/common/components/diagram/diagramSemantics.mjs'
import { CHAIN_CONTINUATION_LEGEND, CHAIN_OUTLET_LEGEND } from '../../config/devBusinessChainDesignView.mjs'
import { CHAIN_CANVAS_OPERATIONS } from '../../config/devBusinessChainExport.mjs'
import { businessChainLegend, readBusinessChainDiagram } from '../../config/devBusinessChainLegend.mjs'
import { BusinessChainSystemOutline } from './BusinessChainDesignCanvas.jsx'
import { BusinessConnectionRuleList } from './BusinessConnectionRules.jsx'

const emptyLegend = businessChainLegend({ nodes: [], edges: [] })
const completeLegend = businessChainLegend()
const diagramAttributes = ['d', 'data-continuation', 'data-domain', 'data-type', 'data-terminal', 'data-exception-node',
  'data-design-edge', 'data-edge-tone', 'data-relation-kind']

function NodeSample({ outline, type, terminalRecord }) {
  return (
    <span className="erp-chain-design__legend-node" data-node-outline={outline} data-terminal-record={terminalRecord || undefined} aria-hidden="true">
      {outline === 'shallow-cut' && <BusinessChainSystemOutline width={48} height={24} />}
      {type && <DiagramNodeIcon type={type} />}
      {terminalRecord && '◉'}
    </span>
  )
}

function LegendSymbols({ legend }) {
  const id = useId()
  return (
    <>
      {legend.domains.length > 0 && (
        <section className="erp-chain-design__legend-group">
          <strong className="erp-chain-design__legend-group-title">业务领域</strong>
          {legend.domains.map(([key, { label }]) => (
            <span className="erp-chain-design__legend-item" data-legend-domain={key} key={key} style={diagramDomainStyle(key)}>
              <i className="erp-chain-design__legend-swatch" aria-hidden="true" />{label}
            </span>
          ))}
        </section>
      )}
      {legend.outlines.length > 0 && (
        <section className="erp-chain-design__legend-group">
          <strong className="erp-chain-design__legend-group-title">节点类型与轮廓</strong>
          {legend.outlines.map(({ key, names }) => names.map(([type, name]) => (
            <span className="erp-chain-design__legend-item" data-type={type} data-legend-outline={key} key={type + key}>
              <NodeSample outline={key} type={type} />{name}
            </span>
          )))}
        </section>
      )}
      {legend.markers.length > 0 && (
        <section className="erp-chain-design__legend-group">
          <strong className="erp-chain-design__legend-group-title">附加标记</strong>
          {legend.markers.map(([key, label]) => (
            <span className="erp-chain-design__legend-item" key={key} data-legend-marker={key} data-exception-node={key === 'exception' || undefined}>
              <NodeSample outline={key === 'terminal' ? 'capsule' : key === 'terminal-record' ? 'double' : 'rectangular'} terminalRecord={key === 'terminal-record'} />
              {label}
            </span>
          ))}
        </section>
      )}
      {(legend.relations.length > 0 || legend.caption) && (
        <section className="erp-chain-design__legend-group">
          <strong className="erp-chain-design__legend-group-title">业务关系</strong>
          {legend.relations.map(([kind, label]) => (
            <span className="erp-chain-design__legend-item" key={kind} data-legend-edge={kind}>
              <svg className="erp-chain-design__legend-line" viewBox="0 0 64 24" aria-hidden="true">
                {kind !== 'unknown' && (
                  <defs>
                    <marker id={`${id}-${kind}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
                      <path d="M 0 0 L 10 5 L 0 10 z" />
                    </marker>
                  </defs>
                )}
                <path className="erp-chain-design__edge" d="M 3 12 H 55" markerEnd={kind === 'unknown' ? undefined : `url(#${id}-${kind})`} />
              </svg>
              {label}
            </span>
          ))}
          {legend.continuation && <span className="erp-chain-design__legend-item">{CHAIN_CONTINUATION_LEGEND}</span>}
          {legend.caption && (
            <span className="erp-chain-design__legend-item" data-legend-caption>
              <span className="erp-chain-design__legend-outlet" aria-hidden="true">条件</span>
              {CHAIN_OUTLET_LEGEND}
            </span>
          )}
        </section>
      )}
    </>
  )
}

export default function BusinessChainLegend({ open, workspaceRef, panelRef, onClose }) {
  const [legend, setLegend] = useState(emptyLegend)
  const [expanded, setExpanded] = useState(false)
  useLayoutEffect(() => {
    const surface = open && workspaceRef.current?.querySelector('.erp-chain-design__surface')
    if (!surface) return
    let previous
    const refresh = () => {
      const next = businessChainLegend(readBusinessChainDiagram(surface))
      const signature = JSON.stringify(next)
      if (signature !== previous) {
        previous = signature
        setLegend(next)
      }
    }
    refresh()
    const changes = new MutationObserver(refresh)
    changes.observe(surface, { subtree: true, childList: true, attributes: true, attributeFilter: diagramAttributes })
    // The neighbor panel switches from wires to stacked labels at narrow widths.
    const viewport = new ResizeObserver(refresh)
    viewport.observe(surface.parentElement)
    return () => {
      changes.disconnect()
      viewport.disconnect()
    }
  }, [open, workspaceRef])

  return (
    <div
      className="erp-chain-design__legend"
      aria-label="画布图例"
      role="dialog"
      ref={panelRef}
      tabIndex={-1}
      onKeyDownCapture={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
    >
      <header>
        <strong>当前图例</strong>
        <Button type="text" size="small" icon={<CloseOutlined />} aria-label="关闭图例" onClick={onClose} />
      </header>
      <div className="erp-chain-design__legend-symbols" data-current-legend>
        {legend.outlines.length || legend.relations.length
          ? <LegendSymbols legend={legend} />
          : <span>当前画布暂无可说明的图形。</span>}
      </div>
      <details className="erp-chain-design__legend-complete" onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary>查看完整图例</summary>
        {expanded && <div className="erp-chain-design__legend-symbols" data-complete-legend><LegendSymbols legend={completeLegend} /></div>}
      </details>
      <BusinessConnectionRuleList />
      <footer>
        <p>{CHAIN_CANVAS_OPERATIONS}</p>
        <p>「突出分支与回接」会加粗已显示的异常、回接和纠正连线，淡化无关内容。再次点击恢复。要查看隐藏的关系，请先展开相应图层。</p>
      </footer>
    </div>
  )
}
