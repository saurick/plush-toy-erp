import React, { useMemo } from 'react'
import { Tag } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'
import { PermissionLabel } from '@/common/consts/permissions.generated.mjs'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { ConnectionStroke, ConnectionTarget } from '@/common/components/diagram/DiagramConnections.jsx'
import { WorkbenchDiagramCanvas } from '../../components/WorkbenchDiagramCanvas.jsx'

const splitText = (text, limit) =>
  Array.from({ length: Math.ceil([...text].length / limit) }, (_, i) =>
    [...text].slice(i * limit, i * limit + limit).join('')
  )
const tone = (t) => (t.info.isExceptional ? 'exception' : t.info.conditional ? 'condition' : 'main')
const ctrl = (fn, label) => ({
  role: 'button',
  'aria-label': label,
  tabIndex: 0,
  onClick: fn,
  onKeyDown: (e) => {
    if (['Enter', ' '].includes(e.key)) {
      e.preventDefault()
      fn()
    }
  },
})
function Caption({ x, y, text, limit = 10 }) {
  const lines = splitText(text, limit)
  return (
    <text x={x} y={y} textAnchor="middle" fill="currentColor" fontSize="15" fontWeight="550">
      {lines.map((line, i) => (
        <tspan key={i} x={x} y={y + 5 + (i - (lines.length - 1) / 2) * 18}>
          {line}
        </tspan>
      ))}
    </text>
  )
}
// 每一行是对同一个对象的一条转换的引用。状态相同时也保留动作，避免省略继续办理。
function Plot({ rows, active, onPick, vertical }) {
  const pitch = vertical ? 196 : 86
    const w = vertical ? rows.length * 202 : 570
    const h = vertical ? pitch : rows.length * pitch
  return (
    <svg
      className="erp-model-paths"
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      aria-label="起点、动作与目标状态"
      role="group"
    >
      {rows.map((t, i) => {
        const picked = active.uid === t.uid
        const pick = () => onPick(t)
        const positions = vertical
          ? [
              [101, 33],
              [101, 163],
            ]
          : [
              [90, 43],
              [480, 43],
            ]
        const [cx, cy] = vertical ? [101, 98] : [285, 43]
        const act = vertical ? 174 : 178
        return (
          <g
            key={t.uid}
            data-current={picked}
            data-tone={tone(t)}
            transform={vertical ? `translate(${i * 202},0)` : `translate(0,${i * pitch})`}
          >
            {positions.map(([x, y], j) => (
              <g
                key={j}
                data-map-node={`${t.uid}/${j}`}
                data-graph-node={`${t.uid}/${j}`}
                className="erp-model-state"
                {...ctrl(pick, `${j ? '目标' : '起始'}状态 ${j ? t.end : t.start} · ${t.label}`)}
              >
                <rect x={x - 78} y={y - 27} width={156} height={54} rx={9} />
                <Caption x={x} y={y} text={j ? t.end : t.start} />
              </g>
            ))}
            <ConnectionTarget edgeKey={t.uid} onActivate={pick}>
              <ConnectionStroke
                edgeKey={t.uid}
                d={vertical ? 'M101 60V136' : 'M168 43H402'}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
              />
              <path
                d={vertical ? 'M96 129l5 7 5 -7' : 'M395 38l7 5 -7 5'}
                stroke="currentColor"
                strokeWidth="1.7"
                fill="none"
              />
              <g
                data-map-node={`${t.uid}/action`}
                data-readable-label={t.uid}
                className="erp-model-trigger"
                {...ctrl(
                  (event) => {
                    event?.stopPropagation()
                    pick()
                  },
                  `${t.label} · ${t.start}到${t.end}`
                )}
                aria-pressed={picked}
              >
                <rect x={cx - act / 2} y={cy - 21} width={act} height={42} rx="21" />
                <Caption text={t.label} x={cx} y={cy} limit={11} />
              </g>
            </ConnectionTarget>
          </g>
        )
      })}
    </svg>
  )
}
export function Paths({ rows, title, current, onPick, more }) {
  const active = rows.find((t) => t.uid === current) || rows[0]
  const scope = JSON.stringify(rows.map((t) => t.uid))
  const legend = useMemo(
    () => ({
      nodes: rows.flatMap((t) => [t.start, t.end].map((label, i) => ({ key: `${t.uid}/${i}`, label }))),
      edges: rows.map((t) => ({
        key: t.uid,
        from: `${t.uid}/0`,
        to: `${t.uid}/1`,
        kind: tone(t),
        label: t.label,
        accessibleLabel: `${t.start} · ${t.label} · ${t.end}`,
      })),
    }),
    [rows]
  )
  if (!active) return null
  return (
    <div className="erp-model-state-view">
      <DiagramViewer
        key={scope}
        notation="state"
        renderer={WorkbenchDiagramCanvas}
        title={title}
        layout="transition-rows"
        heading={{ counts: `${rows.length} 条转换` }}
        connectionScope={scope}
        connectionLegend={legend}
        layoutSizes={
          rows.length === 1 ? { LR: { width: 570, height: 86 }, TB: { width: 202, height: 196 } } : undefined
        }
      >
        {(d) => <Plot rows={rows} vertical={d === 'TB'} active={active} onPick={onPick} />}
      </DiagramViewer>
      <div className="erp-model-guard" aria-live="polite">
        <div className="erp-model-row erp-model-apart">
          <strong>
            {active.start} {active.label} <ArrowRightOutlined /> {active.end}
          </strong>
          {more}
        </div>
        <p>{active.guard}</p>
        {active.info.condition && <p>{active.info.condition}</p>}
        <div className="erp-model-row">
          <small>办理权限</small>
          {active.permission.length ? (
            active.permission.map((p) => (
              <Tag key={p} title={p}>
                {PermissionLabel[p] || p}
              </Tag>
            ))
          ) : (
            <span>{active.systemOnly ? '系统处理' : '按领域规则办理'}</span>
          )}
        </div>
      </div>
    </div>
  )
}
