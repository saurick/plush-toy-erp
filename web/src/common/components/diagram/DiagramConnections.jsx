import React, {
  createContext,
  useContext,
  useId,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  CONNECTIONS,
  CONNECTION_TONES,
  connectionIndex,
  connectionStyle,
  connectionType,
} from './diagramConnections.mjs'
import SplitLayout from '../layout/SplitLayout.jsx'
import './diagramConnections.css'

const Context = createContext(null)
const Plot = createContext(null)
const Visibility = createContext(null)

// 可见性属于查看器，同一张图的节点图例、连线栏和全屏视图共用一次选择。
export function DiagramLegendProvider({ children, notation }) {
  const [visible, setVisible] = useState(true)
  const value = useMemo(() => ({ visible, setVisible, notation }), [visible, notation])
  return <Visibility.Provider value={value}>{children}</Visibility.Provider>
}

export function useDiagramLegendVisibility() {
  return useContext(Visibility)
}

// 沿用图例原来的默认占宽，手柄占用原先的栏间留白。
const initialLegendWidth = (width) => Math.min(304, Math.max(244, width * 0.23)) - 12

// 专用图例与通用连线图共用分栏、显隐和宽度偏好，画布仍负责取景与选中状态。
export function DiagramLegendLayout({
  legendId, scope, rememberWidth = true, minPlotWidth, layoutRef, className = '', plot, children, ...props
}) {
  const visible = useDiagramLegendVisibility()?.visible ?? true
  return (
    <SplitLayout
      {...props}
      className={`erp-connections ${className}`.trim()}
      ref={layoutRef}
      resizable
      active={visible}
      resizeRight
      label="调整图例宽度"
      controls={legendId}
      storageKey={rememberWidth ? `plush_diagram_legend_width_${scope}` : undefined}
      initial={initialLegendWidth}
      min={184}
      max={460}
      minOther={minPlotWidth}
      stackAt={0}
    >
      {plot}
      <aside id={legendId} data-diagram-legend-target hidden={!visible} className="erp-connections__legend" aria-label="画布图例">
        {children}
      </aside>
    </SplitLayout>
  )
}

export function ConnectionProvider({ legend, native, children }) {
  const legendId = useId()
  const toolbar = useRef(null)
  const frame = useRef(null)
  const { notation } = useDiagramLegendVisibility() ?? {}
  const index = useMemo(() => legend?.edges.length
    ? connectionIndex({ ...legend, notation: legend.notation ?? notation })
    : null, [legend, notation])
  const value = useMemo(() => ({ legend, index, toolbar, frame, legendId }), [legend, index, legendId])
  useLayoutEffect(() => {
    if (native && index && (!toolbar.current || !frame.current)) {
      throw new Error('自定义连线图必须接入查看器工具栏和图例画布')
    }
  }, [native, index])
  if (!legend?.edges.length) return children
  if (legend.mode === 'hidden') return <Plot.Provider value={index}>{children}</Plot.Provider>
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function useConnectionLegend() {
  return useContext(Context)?.legend
}

export function useConnectionLegendId() {
  return useContext(Context)?.legendId
}

export function ConnectionToolbar({ children }) {
  const state = useContext(Context)
  if (!state) return children
  return (
    <div ref={state.toolbar} className="erp-connections__toolbar">
      {children}
    </div>
  )
}

export function ConnectionSample({ kind, notation, bidirectional = false, color, weight = 2, marker }) {
  const type = connectionType(kind, notation)
  const head = type.open ? 'M1 1L8 5L1 9' : 'M0 1L8 5L0 9Z'
  const tip = (
    <path
      d={head}
      fill={type.open ? 'none' : 'currentColor'}
      stroke="currentColor"
      strokeWidth={type.open ? 1.6 : 0}
    />
  )
  return (
    <svg
      width="36"
      height="14"
      viewBox="0 0 36 14"
      aria-hidden="true"
      style={{ color: color || CONNECTION_TONES[type.tone] }}
    >
      <path
        d={type.undirected ? 'M0 7H36' : 'M0 7H34'}
        stroke="currentColor"
        strokeDasharray={type.dash}
        strokeWidth={weight}
      />
      {marker && <FlowOrigin marker={marker} />}
      {!type.undirected && <g transform="translate(27 2)">{tip}</g>}
      {bidirectional && !type.undirected && (
        <g transform="translate(9 12) rotate(180)">{tip}</g>
      )}
    </svg>
  )
}

// 连线只能绑定所在画布登记的关系。静态样例与打印不创建可聚焦的命中区。
function usePlotEdge(key, required = true) {
  const viewer = useContext(Context)
  const plot = useContext(Plot)
  if (!viewer && !plot && !required) return undefined
  if (!plot || (viewer && plot !== viewer.index)) throw new Error('交互连线必须放在对应的 ConnectionSurface 内')
  const edge = plot.byId.get(key)
  if (!edge) throw new Error('画布连线未在当前图例登记')
  return edge
}

// 分离绘制的标签和窄屏按钮也用同一条边。编辑器和示例保留业务动作及方向键。
export function ConnectionTarget({ as: Tag = 'g', edgeKey, onActivate, onKeyDown, ...props }) {
  const edge = usePlotEdge(edgeKey, edgeKey != null)
  const action = Tag === 'g' && onActivate && !edge
  return (
    <Tag
      {...props}
      data-graph-edge={edge?.key}
      data-connection-action={edge ? undefined : true}
      role={action ? 'button' : undefined}
      tabIndex={action ? 0 : undefined}
      onClick={onActivate}
      onKeyDown={onActivate && Tag === 'g' ? (event) => {
        if (!['Enter', ' '].includes(event.key)) return onKeyDown?.(event)
        if (edge && !event.target.matches('path[role="button"]')) return
        event.preventDefault()
        if (!event.repeat) onActivate(event)
      } : onKeyDown}
    />
  )
}

function Stroke({ edge, d, ...props }) {
  const viewer = useContext(Context)
  const interactive = edge && viewer && viewer.legend.mode !== 'readonly'
  return (
    <>
      {interactive && <path d={d} data-graph-edge={edge.key} className="erp-connections__hit" aria-hidden="true" />}
      <path
        {...props}
        d={d}
        role={interactive ? 'button' : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={edge?.accessibleLabel || edge?.label}
        data-graph-edge={interactive ? edge.key : undefined}
      />
    </>
  )
}

export function ConnectionStroke({ edgeKey, ...props }) {
  const edge = usePlotEdge(edgeKey)
  return <Stroke {...props} edge={edge} />
}

export function ConnectionPath({ edge, ...props }) {
  const registered = usePlotEdge(edge.key)
  if (['from', 'to', 'kind'].some((field) => edge[field] !== registered[field])) {
    throw new Error('画布路径的端点或线型与图例不一致')
  }
  return <WirePath {...props} edge={registered} interactive />
}

export function StaticConnectionPath(props) {
  return <WirePath {...props} interactive={false} />
}

// 活动直接引出的条件流用空心菱形，默认流用斜线。网关的出口不加起点标记。
function FlowOrigin({ marker }) {
  return marker === 'conditional'
    ? <path d="M0 7L6 3L12 7L6 11Z" stroke="currentColor" strokeWidth="1.5" fill="var(--erp-surface-bg)" />
    : <path d="M3 12L9 2" stroke="currentColor" strokeWidth="1.7" />
}

// Direction is declared by the source. Only reciprocal relations share an arrow at both ends.
function WirePath({ edge, d, size = 8, interactive = false, ...props }) {
  const id = useId().replaceAll(':', '')
  const { kind, bidirectional } = edge
  const notation = useContext(Plot)?.notation
  const type = connectionType(kind, notation)
  const marker = type.undirected ? undefined : `url(#${id})`
  const origin = notation === 'bpmn' && edge.flowOrigin
  const style = connectionStyle(kind, notation)
  if (edge.pathColor) style.color = edge.pathColor
  return (
    <g>
      {origin && (
        <defs>
          <marker id={`${id}-origin`} markerUnits="userSpaceOnUse" orient="auto" markerWidth="14" markerHeight="14" refX="0" refY="7" style={{ color: style.color }}>
            <FlowOrigin marker={origin} />
          </marker>
        </defs>
      )}
      {marker && (
        <defs>
          <marker
            id={id}
            viewBox="0 0 8 8"
            style={{ color: style.color }}
            markerUnits="userSpaceOnUse"
            markerWidth={size}
            markerHeight={size}
            refX="8"
            refY="4"
            orient="auto-start-reverse"
          >
            {type.open ? (
              <path
                d="M1 1L7 4L1 7"
                stroke="currentColor"
                strokeWidth="1.6"
                fill="none"
              />
            ) : (
              <path d="M0 0L8 4L0 8Z" fill="currentColor" />
            )}
          </marker>
        </defs>
      )}
      <Stroke
        {...props}
        d={d}
        edge={interactive ? edge : undefined}
        data-connection-kind={kind}
        fill="none"
        stroke="currentColor"
        style={style}
        markerStart={origin ? `url(#${id}-origin)` : bidirectional ? marker : undefined}
        markerEnd={marker}
      />
    </g>
  )
}

const edgeKey = (target) =>
  target.closest?.('[data-graph-edge]')?.dataset.graphEdge

// 专用图形保留自己的关系语义，复用预览、多选、逐条查看和返回行为。
export function useDiagramLegendSelection(groups, byId, selectedEdgeKey) {
  const [selection, select] = useState([])
  const [single, inspect] = useState(selectedEdgeKey ?? null)
  // 外部切换或清除转换时同步图例，保留此前勾选的线型和独立的临时查阅。
  useLayoutEffect(() => {
    inspect(selectedEdgeKey ?? null)
  }, [selectedEdgeKey])
  const [preview, hover] = useState(null)
  const active = byId.get(single)
  const focused = byId.get(preview?.key) || (!preview?.kind && active)
  const chosen = new Set(active ? [] : selection)
  if (preview?.kind) chosen.add(preview.kind)
  const hits = focused
    ? [focused]
    : [...new Set([...chosen].flatMap((kind) => groups.get(kind) || []))]
  const choose = (kind) => {
    hover(null)
    inspect(null)
    select(
      active
        ? [kind]
        : selection.includes(kind)
          ? selection.filter((k) => k !== kind)
          : [...selection, kind]
    )
  }
  const focus = (key) => {
    if (!byId.has(key)) return
    hover(null)
    inspect((current) => (current === key ? null : key))
  }
  const clear = () => {
    hover(null)
    inspect(null)
    select([])
  }
  const reset = () => {
    hover(null)
    if (single) inspect(null)
    else if (selection.length) clear()
    else return false
    return true
  }
  return { selection, select, active, preview, hover, inspect, hits, focused, choose, focus, clear, reset }
}

export function nextDiagramWire(choices, current, direction) {
  if (!choices?.length) return null
  const index = choices.indexOf(current)
  const start = index < 0 && direction < 0 ? 0 : index
  return choices[(start + direction + choices.length) % choices.length]
}

function ConnectionLegendKey({ kind: type, name, count, controls, interactive, path, symbol, notation }) {
  const kind = path ? `path/${type}` : symbol ? `symbol/${type}` : type
  const item = connectionType(kind, notation)
  const color = path?.color || CONNECTION_TONES[item?.tone || 'textMuted']
  const step = interactive && !symbol
  const { selection, active, focused, preview, hover, choose } = controls
  const [expanded, setExpanded] = useState(false)
  const pressed = interactive ? !active && selection.includes(kind) : expanded
  return (
    <button
      type="button"
      className="erp-connections__key"
      data-line-kind={item ? kind : undefined}
      data-path-meaning={path && type}
      data-symbol-kind={symbol && type}
      aria-keyshortcuts={step ? 'ArrowLeft ArrowRight' : undefined}
      title={step ? `${name === item?.name ? item.hint : name} 用 ← → 逐条选线，Esc 返回。` : symbol?.hint}
      style={{ '--wire-tone': color }}
      aria-pressed={pressed}
      data-related={focused?.kind === kind || (path && focused?.tone === type) || preview?.kind === kind || undefined}
      onPointerEnter={(event) => {
        if (interactive && event.pointerType !== 'touch') hover({ kind })
      }}
      onPointerLeave={() => hover(null)}
      onFocus={(event) => {
        if (interactive && event.target.matches(':focus-visible')) hover({ kind })
      }}
      onBlur={() => hover(null)}
      disabled={!interactive && !item}
      onClick={() => interactive ? choose(kind) : setExpanded(!expanded)}
    >
      {interactive && <i aria-hidden="true">{pressed ? '✓' : ''}</i>}
      {symbol?.sample || <ConnectionSample notation={notation} kind={path ? 'main' : kind} color={color} weight={path?.weight} marker={path?.flowOrigin} />}
      <span>{name}</span> <b>{count}</b>
      {expanded && !interactive && <span className="erp-connections__detail">{item.name} · {item.hint}</span>}
    </button>
  )
}

// 仅展示当前画布实际登记的连线和节点，图例选择只负责高亮。
export function ConnectionLegendPanel({ index, controls, labels, interactive = true }) {
  const { names, groups, kinds } = index
  const { selection, active, preview, inspect, hits, focused, clear } = controls
  const nodeCount = hits.filter((item) => item.nodeKey != null).length
  const lineCount = hits.length - nodeCount
  const counts = [lineCount && `${lineCount} 条`, nodeCount && `${nodeCount} 个节点`].filter(Boolean).join(' · ')
  const status = focused
    ? (preview ? '预览 1 条' : '单条高亮')
    : hits.length ? `${preview ? '预览' : '已选'} ${counts}` : '可多选'
  const kind = active?.kind
  const type = CONNECTIONS[kind]
  const row = active
  return (
    <>
      <div className="erp-connections__head">
        <strong>图例</strong>
        {interactive && (
          <>
            <span role="status">{status}</span>
            <button
              type="button"
              disabled={!active && !selection.length}
              onClick={clear}
            >
              清除
            </button>
          </>
        )}
      </div>
      <div className="erp-connections__keys">
        {kinds.map((key) => (
          <ConnectionLegendKey
            key={key}
            kind={key}
            notation={index.notation}
            name={labels?.[key] || connectionType(key, index.notation).name}
            count={groups.get(key).length}
            controls={controls}
            interactive={interactive}
          />
        ))}
      </div>
      {index.paths && (
        <div className="erp-connections__keys" role="group" aria-label="路径含义">
          <strong>路径含义</strong>
          {index.paths.map(([key, path]) => (
            <ConnectionLegendKey
              key={key}
              kind={key}
              path={path}
              name={path.name}
              count={groups.get(`path/${key}`).length}
              controls={controls}
              interactive={interactive}
            />
          ))}
        </div>
      )}
      {index.symbols && (
        <div className="erp-connections__keys erp-connections__symbols" role="group" aria-label="节点符号">
          <strong>节点符号</strong>
          {index.symbols.map(([key, symbol]) => (
            <ConnectionLegendKey
              key={key}
              kind={key}
              symbol={symbol}
              name={symbol.name}
              count={groups.get(`symbol/${key}`).length}
              controls={controls}
              interactive={interactive}
            />
          ))}
        </div>
      )}
      {row && (
        <div className="erp-connections__detail" aria-live="polite">
          <strong>{row.heading || <>{names.get(row.from)} {type.undirected ? '与' : row.bidirectional ? '↔' : '→'} {names.get(row.to)}</>}</strong>
          {row.label && !row.description?.includes(row.label) && <small>{row.label}</small>}
          {row.description && <small>{row.description}</small>}
          <button type="button" onClick={() => inspect(null)}>
            {selection.length ? '恢复图例选择' : '取消单条高亮'}
          </button>
        </div>
      )}
    </>
  )
}

// Bind only registered identities. SVG and HTML renderers keep their own camera and node actions.
function Inspector({ legend, legendId, index, minPlotWidth, selectedEdgeKey, children }) {
  const { byId, groups } = index
  const root = useRef(null)
  const interactive = legend.mode !== 'readonly'
  const controls = useDiagramLegendSelection(groups, byId, selectedEdgeKey)
  const { active, hover, inspect, hits, focus, clear, reset } = controls
  // 切换模拟路径只重置图例，不重建画布或改变取景。
  const previousPath = useRef(index.pathScope)
  useLayoutEffect(() => {
    if (previousPath.current !== index.pathScope) {
      previousPath.current = index.pathScope
      clear()
    }
  }, [index.pathScope, clear])
  const highlight = new Set(hits.map((edge) => edge.key))
  const endpoints = new Set(hits.flatMap((item) => item.nodeKey != null ? [item.nodeKey] : [item.from, item.to]))
  useEffect(() => {
    if (!hits.length) return
    const elements = root.current.querySelectorAll(
      '[data-graph-edge], [data-connection-label], [data-graph-node]'
    )
    for (const element of elements) {
      const { graphEdge = element.dataset.connectionLabel, graphNode } = element.dataset
      const lit = graphEdge
        ? highlight.has(graphEdge)
        : endpoints.has(graphNode)
      element.dataset.connectionFocus = lit ? 'lit' : 'muted'
    }
    return () =>
      elements.forEach((element) => {
        delete element.dataset.connectionFocus
      })
  })

  const wireFor = (key) => {
    // 窄屏交接图把路径换成同一关系的按钮，异常回接也可用按钮绘制。
    const targets = Array.from(root.current.querySelectorAll('path[data-graph-edge]:not(.erp-connections__hit), button[data-graph-edge]'))
      .filter((element) => element.dataset.graphEdge === key)
    return targets.find((element) => element.getClientRects().length) ?? targets[0]
  }
  const stepWire = (event) => {
    if (!interactive || event.defaultPrevented || event.altKey || event.ctrlKey ||
      event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return
    const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!direction) return
    const { target } = event
    const group = target.dataset.lineKind || (target.dataset.pathMeaning && `path/${target.dataset.pathMeaning}`)
    const wire = edgeKey(target)
    // 只在图例项或连线上接管方向键，画布滚动、分隔条调宽和节点操作保持原样。
    if (!group && !byId.has(wire)) return
    const choices = group ? groups.get(group) : legend.edges
    const next = nextDiagramWire(choices, byId.get(wire) || active, direction)
    if (!next) return
    const path = wireFor(next.key)
    if (!path) return
    event.preventDefault()
    event.stopPropagation()
    // 图例保留焦点可连续查看同类。画布只移动焦点，不触发条件标签的选路动作。
    if (!group) path.focus({ preventScroll: true })
    path.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    hover(null)
    inspect(next.key)
  }
  const activate = (event) => {
    const key = edgeKey(event.target)
    if (key) {
      if (event.target.matches('.erp-connections__hit')) wireFor(key)?.focus({ preventScroll: true })
      focus(key)
    } else if (event.target.closest('[data-graph-node]')) clear()
    else if (
      !event.target.closest('button,a,[role="button"]') &&
      event.type === 'click'
    ) {
      clear()
    }
  }
  const bindings =
    interactive
      ? {
          onClickCapture: activate,
          onKeyDownCapture: (event) => {
            if (event.repeat || !['Enter', ' '].includes(event.key)) return
            if (event.target.closest('button')) return
            if (edgeKey(event.target)) {
              event.preventDefault()
              activate(event)
            } else if (event.target.closest('[data-graph-node]')) clear()
          },
          onPointerOver: (event) => {
            const key = edgeKey(event.target)
            if (key && event.pointerType !== 'touch') hover({ key })
          },
          onPointerOut: (event) => {
            if (edgeKey(event.target)) hover(null)
          },
          onFocus: (event) => {
            const key = edgeKey(event.target)
            if (key && event.target.matches(':focus-visible')) hover({ key })
          },
          onBlur: () => hover(null),
        }
      : {}
  return (
    <DiagramLegendLayout
      legendId={legendId}
      scope={legend.scope}
      rememberWidth={legend.rememberWidth}
      minPlotWidth={minPlotWidth}
      data-wire-selected={active ? 'true' : undefined}
      layoutRef={root}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && reset()) event.stopPropagation()
        else stepWire(event)
      }}
      plot={(
        <div className="erp-connections__plot" {...bindings}>
          <Plot.Provider value={index}>{children}</Plot.Provider>
        </div>
      )}
    >
      <ConnectionLegendPanel index={index} controls={controls} labels={legend.labels} interactive={interactive} />
    </DiagramLegendLayout>
  )
}

export function ConnectionSurface({ intrinsicWidth, preserveNaturalWidth = false, selectedEdgeKey, children }) {
  const state = useContext(Context)
  if (!state) return children
  const { legend } = state
  // 只使用不受分栏和缩放影响的原图宽度。自适应画布沿用阅读下限，文档图保留原宽。
  const readingWidth = 640
  const naturalWidth = Number.isFinite(intrinsicWidth) && intrinsicWidth > 0
    ? Math.ceil(intrinsicWidth) + 32
    : readingWidth
  const minPlotWidth = legend.minPlotWidth ?? (preserveNaturalWidth ? naturalWidth : Math.min(readingWidth, naturalWidth))
  const scope = JSON.stringify([
    legend.scope,
    legend.mode,
    legend.edges.map(({ key, kind, from, to }) => [key, kind, from, to]),
  ])
  return (
    <div ref={state.frame} className="erp-connections__frame">
      <Inspector key={scope} {...state} minPlotWidth={minPlotWidth} selectedEdgeKey={selectedEdgeKey}>
        {children}
      </Inspector>
    </div>
  )
}
