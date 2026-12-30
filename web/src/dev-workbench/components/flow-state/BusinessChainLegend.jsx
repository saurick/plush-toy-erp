import React from 'react'
import { CONNECTIONS, CONNECTION_TONES } from '@/common/components/diagram/diagramConnections.mjs'
import BusinessChainSymbol, { NotationMark } from './BusinessChainSymbol.jsx'
import { WorkflowTaskDiscoveryCatalog } from '@/common/consts/workflowTaskDiscovery.generated.mjs'
import { useReferenceLegend } from './useChainLegend.mjs'
import { CHAIN_RELATION_LAYERS } from '../../config/devBusinessChainReading.mjs'
import source from '../../../../../docs/design/可视化表达规范.md?raw'
import { readVisualizationRows } from '../../config/devVisualization.mjs'
import { VISUALIZATION_DOCUMENT } from '../../config/devWorkspaceDocumentViews.mjs'
import { DevDocumentReferenceLink, DevReferenceLink } from '../DevReadingNavigation.jsx'
import { DEV_INTEGRATION_ROUTE, DEV_TASK_HANDLING_ROUTE } from '../../config/devRoutes.mjs'
import { chainMark, notationMarks } from '../../config/devChainSymbols.mjs'
import { decisionURL, receiptStateURL } from '../../config/devModeling.mjs'
import { DIAGRAM_DOMAINS, diagramDomainStyle } from '@/common/components/diagram/diagramSemantics.mjs'
import { ProjectConvention } from '../LegendPurpose.jsx'
import { ConnectionLegendGroup, ConnectionLegendPanel, ConnectionSample } from '@/common/components/diagram/DiagramConnections.jsx'
import { CHAIN_ARROW_SIZE, businessChainDataOutlinePath } from '../../config/devBusinessChainDesignView.mjs'
import { businessChainLegend, chainArrowTypes, chainLegendExamples } from '../../config/devBusinessChainLegend.mjs'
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

function LegendGroup({ controls, label, entries }) {
  if (!controls.reference) return <ConnectionLegendGroup {...{ controls, label, entries }} />
  const { selection, preview, hover, choose, groups } = controls
  const routes = entries.some(({ kind }) => kind.startsWith('route:'))
  return (
    <section className={`erp-chain-design__legend-group${routes ? ' erp-chain-route__choices' : ''}`} aria-label={label}>
      <strong className="erp-chain-design__legend-group-title">{label}</strong>
      {entries.map(({ kind, attributes, name, sample, hint }) => (
        <button
          {...attributes}
          key={kind}
          type="button"
          className="erp-chain-design__legend-item"
          data-count={groups.get(kind).length}
          data-legend-kind={kind}
          aria-pressed={selection.includes(kind)}
          data-related={preview?.kind === kind || undefined}
          onPointerEnter={(event) => { if (event.pointerType !== 'touch') hover({ kind }) }}
          onPointerLeave={() => hover(null)}
          onFocus={(event) => { if (event.target.matches(':focus-visible')) hover({ kind }) }}
          onBlur={() => hover(null)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && controls.reset()) event.stopPropagation()
          }}
          onClick={() => choose(kind)}
        >
          {sample}
          <span>{name}</span>
          {hint && <small>{hint}</small>}
        </button>
      ))}
    </section>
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
  const entries = items.map(({ key, outline, name, type, terminal, exception }) => ({
    kind: key,
    name: controls.reference ? `${notationMarks[chainMark(type, terminal)].label} · ${name}` : name,
    sample: <NodeSample outline={outline} type={type} terminal={terminal} />,
    hint: exception ? '此类节点均位于异常分支' : undefined,
    attributes: {
      'data-type': type,
      'data-end-sample': terminal || undefined,
      'data-legend-outline': outline,
      'data-exception-node': exception || undefined,
    },
  }))
  return <LegendGroup {...{ controls, label, entries }} />
}

const routeRoles = WorkflowTaskDiscoveryCatalog.route_roles
const routeHints = new Map(readVisualizationRows(source, '任务主线与支线适用边界及静态门禁')
  .map(([label, tone, hint]) => [label, `${tone} · ${hint}`]))

function RouteSample({ role }) {
  return <span className="erp-chain-route__sample" data-route-role={role} aria-hidden="true" />
}

export function TaskRouteGuide({ reference = false }) {
  return (
    <div className="erp-chain-route__guide">
      {!reference && <strong>任务路线 · 项目约定</strong>}
      {!reference && routeRoles.map(({ key, label }) => (
        <span key={key}><RouteSample role={key} /><b>{label}</b> {routeHints.get(label)}</span>
      ))}
      <p>
        <DevDocumentReferenceLink path={VISUALIZATION_DOCUMENT} headingId="task-route-boundaries">三做四不做</DevDocumentReferenceLink>
        {' '}路线只用于 L1 阶段与岗位分工（含单链拓扑）、电脑与手机任务入口、具有办理依据的工作跟踪与任务处理链。
        单对象状态机、决策与公式、L2 节点血缘、单次审批泳道保留原有记法。任务受阻、关键路径和事实过账各查自身依据。
      </p>
    </div>
  )
}

function RouteLegend({ controls }) {
  const entries = routeRoles.filter(({ key }) => controls.groups.has(`route:${key}`)).map(({ key, label }) => ({
    kind: `route:${key}`,
    name: label,
    sample: <RouteSample role={key} />,
    color: 'var(--chain-route-color)',
    hint: routeHints.get(label),
    attributes: { 'data-legend-route': key },
  }))
  return <LegendGroup controls={controls} label="任务路线" entries={entries} />
}

function LegendSymbols({ legend, controls }) {
  const domains = legend.domains.map(([key, { label }]) => ({
    kind: `domain:${key}`,
    name: label,
    sample: <span className="erp-chain-design__legend-swatch" style={diagramDomainStyle(key)} aria-hidden="true" />,
    attributes: { 'data-legend-domain': key },
  }))
  return (
    <>
      {legend.meanings.map(({ label, items }) => (
        <ConnectionLegendGroup
          key={label}
          label={label}
          controls={controls}
          entries={items.map(({ kind, samples }) => {
            const { name, tone, hint } = CONNECTIONS[kind]
            const color = CONNECTION_TONES[tone]
            return {
              kind: `path/${kind}`,
              path: kind,
              name,
              hint,
              color,
              sample: (
                <span className="erp-chain-design__legend-lines">
                  {samples.map((sample) => (
                    <ConnectionSample
                      key={`${sample.kind}-${sample.flowOrigin}`}
                      kind={sample.kind}
                      notation={controls.notation}
                      marker={sample.flowOrigin}
                      color={color}
                    />
                  ))}
                </span>
              ),
            }
          })}
        />
      ))}
      <LegendGroup controls={controls} label={controls.reference ? 'ERP 业务领域' : '业务领域'} entries={domains} />
      {controls.reference ? (
        <div className="erp-chain-symbol-groups">
          <LegendNodes items={legend.nodes} controls={controls} label="BPMN 对照" />
        </div>
      ) : <LegendNodes items={legend.nodes} controls={controls} label="节点类型" />}
    </>
  )
}

function RouteExample({ controls }) {
  const { nodes, preview, clear } = controls
  return (
    <div className="erp-chain-route__example">
      <header>
        <strong>业务示例 · 同一订单的办理片段</strong>
        <span role="status">{nodes.size ? `${preview ? '预览' : '已选'} ${nodes.size} 个节点` : '悬停预览，点击可多选，Esc 清除'}</span>
        <button type="button" className="erp-chain-route__clear" disabled={!nodes.size} onClick={clear}>清除</button>
      </header>
      {routeRoles.map(({ key, label }) => {
        const row = chainLegendExamples.filter((node) => node.routeRole === key)
        return (
          <div className="erp-chain-route__row" key={key}>
            <b>{label}</b>
            {row.map(({ id, domain, type, terminal, wire }, index) => (
              <React.Fragment key={id}>
                {wire && (
                  <span data-related={nodes.size ? nodes.has(id) || nodes.has(row[index - 1].id) : undefined}>
                    <ConnectionSample kind={wire} notation="bpmn" />
                  </span>
                )}
                <span
                  data-example-node={id}
                  data-route-role={key}
                  style={diagramDomainStyle(domain)}
                  data-related={nodes.size ? nodes.has(id) : undefined}
                >
                  <BusinessChainSymbol type={type} terminal={terminal} />
                  <span>{DIAGRAM_DOMAINS[domain].label} · {id}</span>
                </span>
              </React.Fragment>
            ))}
          </div>
        )
      })}
    </div>
  )
}

export function BusinessChainLegendReference() {
  const controls = useReferenceLegend(chainLegendExamples)
  return (
    <section className="erp-wire-legend erp-chain-symbols" aria-label="链路图符号">
      <header>
        <strong>按用途看图</strong>
        <ProjectConvention>任务路线与节点标记</ProjectConvention>
        <nav className="erp-notation-examples" aria-label="标准图例与实例">
          <DevReferenceLink to={`${DEV_TASK_HANDLING_ROUTE}?view=flow`}><NotationMark kind="user" />BPMN 流程</DevReferenceLink>
          <DevReferenceLink to={decisionURL}><NotationMark kind="decision" />DMN 决策表</DevReferenceLink>
          <DevReferenceLink to={receiptStateURL}><NotationMark kind="state" />UML 状态</DevReferenceLink>
          <DevReferenceLink to={`${DEV_INTEGRATION_ROUTE}?view=architecture&architecture=sequence&chain=purchase_to_inventory`}><NotationMark kind="sequence" />UML 时序</DevReferenceLink>
          <DevReferenceLink to={`${DEV_INTEGRATION_ROUTE}?view=architecture&architecture=entities&chain=purchase_to_inventory`}><NotationMark kind="erd" />ERD 实体关系</DevReferenceLink>
        </nav>
      </header>
      <TaskRouteGuide reference />
      <p>
        节点拓扑工具栏切换范围（{CHAIN_RELATION_LAYERS.map(({ label }) => label).join(' / ')}）。
        右侧图例只在当前范围内追踪路线。泳道和图标色标看业务领域，图标形状看节点类型，悬停或多选看路线外框和关联线。
      </p>
      <div className="erp-chain-design__legend" data-complete-legend>
        <RouteLegend controls={controls} />
        <LegendSymbols legend={completeLegend} controls={controls} />
      </div>
      <RouteExample controls={controls} />
    </section>
  )
}

export default function BusinessChainLegend({ controls }) {
  return (
    <div data-current-legend>
      <ConnectionLegendPanel index={controls} controls={controls} beforeLines={<RouteLegend controls={controls} />}>
        <LegendSymbols legend={controls.legend} controls={controls} />
      </ConnectionLegendPanel>
    </div>
  )
}
