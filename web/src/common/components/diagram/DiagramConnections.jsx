import React, {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  DownOutlined,
  LeftOutlined,
  RightOutlined,
  UpOutlined,
  ProfileOutlined,
} from '@ant-design/icons'
import {
  CONNECTIONS,
  CONNECTION_TONES,
  connectionIndex,
  connectionStyle,
} from './diagramConnections.mjs'
import SplitLayout from '../layout/SplitLayout.jsx'
import './diagramConnections.css'

const Context = createContext(null)

// 沿用图例原来的默认占宽，手柄占用原先的栏间留白。
const initialLegendWidth = (width) => Math.min(304, Math.max(244, width * 0.23)) - 12

export function ConnectionProvider({ legend, children }) {
  const [open, setOpen] = useState(true)
  const value = useMemo(() => ({ legend, open, setOpen }), [legend, open])
  if (!legend?.edges.length || legend.mode === 'hidden') return children
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function useConnectionLegend() {
  return useContext(Context)?.legend
}

export function ConnectionToolbar({ children }) {
  const state = useContext(Context)
  if (!state) return children
  return (
    <div className="erp-connections__toolbar">
      {children}
      <button
        type="button"
        className="erp-wire-toggle"
        data-diagram-legend-action="legend"
        aria-expanded={state.open}
        aria-label={state.open ? '收起图例栏' : '展开图例栏'}
        onClick={() => state.setOpen(!state.open)}
      >
        <ProfileOutlined aria-hidden />
        图例
      </button>
    </div>
  )
}

export function ConnectionSample({ kind, bidirectional = false }) {
  const type = CONNECTIONS[kind]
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
      style={{ color: CONNECTION_TONES[type.tone] }}
    >
      <path
        d={type.undirected ? 'M0 7H36' : 'M0 7H34'}
        stroke="currentColor"
        strokeDasharray={type.dash}
        strokeWidth="2"
      />
      {!type.undirected && <g transform="translate(27 2)">{tip}</g>}
      {bidirectional && !type.undirected && (
        <g transform="translate(9 12) rotate(180)">{tip}</g>
      )}
    </svg>
  )
}

// Direction is declared by the source. Only reciprocal relations share an arrow at both ends.
export function ConnectionPath({ edge, d, size = 8, ...props }) {
  const id = useId().replaceAll(':', '')
  const { kind, key, bidirectional, accessibleLabel } = edge
  const type = CONNECTIONS[kind]
  const marker = type.undirected ? undefined : `url(#${id})`
  const viewer = useContext(Context)
  const interactive = viewer && viewer.legend.mode !== 'readonly'
  return (
    <g>
      {marker && (
        <defs>
          <marker
            id={id}
            viewBox="0 0 8 8"
            style={{ color: CONNECTION_TONES[type.tone] }}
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
      {interactive && (
        <path
          d={d}
          data-graph-edge={key}
          className="erp-connections__hit"
          aria-hidden="true"
        />
      )}
      <path
        {...props}
        d={d}
        role={interactive ? 'button' : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={accessibleLabel}
        data-graph-edge={key}
        data-connection-kind={kind}
        fill="none"
        stroke="currentColor"
        style={connectionStyle(kind)}
        markerStart={bidirectional ? marker : undefined}
        markerEnd={marker}
      />
    </g>
  )
}

const terminal = 'terminal'
const edgeKey = (target) =>
  target.closest?.('[data-graph-edge]')?.dataset.graphEdge

// Bind only registered identities. SVG and HTML renderers keep their own camera and node actions.
function Inspector({ legend, open, children }) {
  const index = useMemo(() => connectionIndex(legend), [legend])
  const { byId, names, groups, kinds, terminals } = index
  const root = useRef(null)
  const legendId = useId()
  const [selection, select] = useState([])
  const [single, inspect] = useState(null)
  const [preview, hover] = useState(null)
  const [expanded, expand] = useState(false)
  const [example, explain] = useState(null)
  const [position, move] = useState(0)
  const interactive = legend.mode !== 'readonly'
  const active = byId.get(single)
  const focused = byId.get(preview?.key) || (!preview?.kind && active)
  const chosen = new Set(active ? [] : selection)
  if (preview?.kind) chosen.add(preview.kind)
  const hits = focused
    ? [focused]
    : legend.edges.filter((edge) => chosen.has(edge.kind))
  const ends = !focused && chosen.has(terminal)
  const enabled = hits.length || ends
  const counts = [
    hits.length ? `${preview ? '预览' : '已选'} ${hits.length} 条` : '',
    ends ? `${terminals.length} 个终态` : '',
  ]
  const status = focused
    ? (preview ? '预览 1 条' : '单条高亮')
    : counts.filter(Boolean).join(' · ') || '可多选'
  const highlight = new Set(hits.map((edge) => edge.key))
  const endpoints = new Set(hits.flatMap((edge) => [edge.from, edge.to]))
  if (ends) terminals.forEach((node) => endpoints.add(node.key))
  useLayoutEffect(() => {
    if (!enabled) return
    const elements = root.current.querySelectorAll(
      '[data-graph-edge], [data-graph-node]'
    )
    for (const element of elements) {
      const { graphEdge, graphNode } = element.dataset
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

  const choose = (kind) => {
    hover(null)
    explain(null)
    move(0)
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
    explain(null)
    hover(null)
    inspect((current) => (current === key ? null : key))
  }
  const clear = () => {
    hover(null)
    inspect(null)
    select([])
    explain(null)
    move(0)
  }
  const reset = () => {
    hover(null)
    if (example) explain(null)
    else if (single) inspect(null)
    else if (selection.length) clear()
    else if (expanded) expand(false)
    else return false
    return true
  }
  const kind = example || active?.kind || selection.at(-1)
  const type = CONNECTIONS[kind]
  const rows = groups.get(kind) || []
  const row = example ? null : active || rows[position]
  const available = terminals.length ? [...kinds, terminal] : kinds
  const activate = (event) => {
    const key = edgeKey(event.target)
    if (key) focus(key)
    else if (event.target.closest('[data-graph-node]')) clear()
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
            if (
              !event.repeat &&
              ['Enter', ' '].includes(event.key) &&
              edgeKey(event.target)
            ) {
              event.preventDefault()
              activate(event)
            }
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
    <SplitLayout
      className="erp-connections"
      data-open={open}
      ref={root}
      resizable
      resizeRight
      label="调整图例宽度"
      controls={legendId}
      storageKey={legend.rememberWidth === false ? undefined : `plush_diagram_legend_width_${legend.scope}`}
      initial={initialLegendWidth}
      min={184}
      max={460}
      minOther={640}
      stackAt={960}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && reset()) event.stopPropagation()
      }}
    >
      <div className="erp-connections__plot" {...bindings}>
        {children}
      </div>
      {open && (
        <aside id={legendId} className="erp-connections__legend" aria-label="画布图例">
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
            {available.map((key) => {
              const item = CONNECTIONS[key]
              const related = focused?.kind === key || preview?.kind === key
              const pressed = !active && selection.includes(key)
              return (
                <button
                  key={key}
                  type="button"
                  className="erp-connections__key"
                  data-line-kind={key}
                  style={{
                    '--wire-tone': CONNECTION_TONES[item?.tone || 'textMuted'],
                  }}
                  aria-pressed={interactive ? pressed : example === key}
                  data-related={related || undefined}
                  onPointerEnter={(event) => {
                    if (interactive && event.pointerType !== 'touch') hover({ kind: key })
                  }}
                  onPointerLeave={() => hover(null)}
                  onFocus={(event) => {
                    if (interactive && event.target.matches(':focus-visible')) hover({ kind: key })
                  }}
                  onBlur={() => hover(null)}
                  onClick={() => (interactive ? choose(key) : explain(key))}
                >
                  {interactive && (
                    <i aria-hidden="true">{pressed ? '✓' : ''}</i>
                  )}
                  {item ? (
                    <ConnectionSample kind={key} />
                  ) : (
                    <span className="erp-connections__terminal" />
                  )}
                  {item?.name || '终态'}{' '}
                  <b>{groups.get(key)?.length ?? terminals.length}</b>
                </button>
              )
            })}
          </div>
          <button
            type="button"
            className="erp-connections__more"
            aria-expanded={expanded}
            onClick={() => {
              expand(!expanded)
              explain(null)
            }}
          >
            {expanded ? (
              <>
                收起其他图例 <UpOutlined />
              </>
            ) : (
              <>
                全部图例 <DownOutlined />
              </>
            )}
          </button>
          {expanded && (
            <div className="erp-connections__other">
              <small>本图未使用 · 点选查看示例</small>
              {Object.entries(CONNECTIONS)
                .filter(([key]) => !groups.has(key))
                .map(([key, item]) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={key === example}
                    onClick={() => explain(key === example ? null : key)}
                  >
                    <ConnectionSample kind={key} />
                    {item.name}
                  </button>
                ))}
            </div>
          )}
          {kind && (
            <div className="erp-connections__detail" aria-live="polite">
              <div className="erp-connections__head">
                <strong>
                  {active && !example
                    ? `${type.name} · 详情`
                    : (type?.name || '终态') + (example ? ' · 示例' : '')}
                </strong>
                {!active && !example && rows.length > 1 && (
                  <>
                    <span>
                      {position + 1} / {rows.length}
                    </span>
                    <button
                      type="button"
                      aria-label="上一条"
                      onClick={() =>
                        move((position + rows.length - 1) % rows.length)
                      }
                    >
                      <LeftOutlined />
                    </button>
                    <button
                      type="button"
                      aria-label="下一条"
                      onClick={() => move((position + 1) % rows.length)}
                    >
                      <RightOutlined />
                    </button>
                  </>
                )}
              </div>
              {type ? (
                <>
                  <p>{(active && !example && row.description) || type.hint}</p>
                  <div className="erp-connections__example">
                    <span>{row ? names.get(row.from) : type.example[0]}</span>
                    <ConnectionSample
                      kind={kind}
                      bidirectional={row?.bidirectional}
                    />
                    <span>{row ? names.get(row.to) : type.example[1]}</span>
                  </div>
                  {row?.label && !(active && row.description?.includes(row.label)) && (
                    <small>{row.label}</small>
                  )}
                </>
              ) : (
                <p>
                  {terminals.map((node) => node.label).join('、')} ·
                  本次流转到此结束
                </p>
              )}
              {example ? (
                <button type="button" onClick={() => explain(null)}>
                  关闭示例
                </button>
              ) : active ? (
                <button type="button" onClick={() => inspect(null)}>
                  {selection.length ? '恢复图例选择' : '取消单条高亮'}
                </button>
              ) : (
                row && (
                  <button type="button" onClick={() => focus(row.key)}>
                    单独高亮这条线
                  </button>
                )
              )}
            </div>
          )}
        </aside>
      )}
    </SplitLayout>
  )
}

export function ConnectionSurface({ children }) {
  const state = useContext(Context)
  if (!state) return children
  const { legend } = state
  const scope = JSON.stringify([
    legend.scope,
    legend.mode,
    legend.edges.map(({ key, kind, from, to }) => [key, kind, from, to]),
  ])
  return (
    <div className="erp-connections__frame">
      <Inspector key={scope} {...state}>
        {children}
      </Inspector>
    </div>
  )
}
