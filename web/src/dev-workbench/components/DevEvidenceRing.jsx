import React, { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { Tooltip } from 'antd'
import '../styles/dev-evidence-ring.css'

export default function DevEvidenceRing({ unit, items, note, label, selected, onSelect }) {
  const total = items.reduce((sum, item) => sum + item.count, 0)
  let angle = 0
  const arcs = items.filter((item) => item.count).map(({ count, color }) => {
    const start = angle
    angle += count * 360 / total
    return `${color} ${start}deg ${angle}deg`
  })
  return (
    <div className="erp-dev-evidence-ring">
      <div className="erp-dev-evidence-ring__plot" style={{ background: arcs.length ? `conic-gradient(${arcs.join(', ')})` : undefined }}>
        <span><strong>{total}</strong>{unit}</span>
      </div>
      <div className="erp-dev-evidence-ring__legend" role="group" aria-label={label}>
        {items.map(({ key, label: title, count, color }) => (
          <button
            type="button"
            key={key}
            disabled={!count}
            aria-pressed={selected === undefined ? undefined : selected === key}
            onClick={() => onSelect(key)}
          >
            <i aria-hidden="true" style={{ background: color }} />
            {title} <strong>{count}</strong>
          </button>
        ))}
      </div>
      <span className="erp-dev-evidence-ring__note">{note}</span>
    </div>
  )
}

// 分母只计算当前列表中的互斥分类。点击同一段恢复全部，不能把报告数量当成验证通过率。
export function EvidenceBreakdown({ label, unit, rows, groups, children, onFilterChange, controlsHost }) {
  const prefix = useId()
  const [filter, setFilter] = useState('')
  const choose = (next) => {
    setFilter(next)
    if (filter !== next) onFilterChange?.(next)
  }
  const counts = new Map()
  for (const { group } of rows) counts.set(group, (counts.get(group) || 0) + 1)
  const segments = Object.entries(groups).flatMap(([key, [name, tone]]) =>
    counts.has(key) ? [{ key, name, tone, count: counts.get(key) }] : [])
  const selected = segments.length > 1 && segments.find(({ key }) => key === filter)
  if (!rows.length) return children(rows)
  const describe = ({ name, count }) => `${name} · ${count} / ${rows.length} ${unit} · ${Number((100 * count / rows.length).toFixed(1))}%`
  const controls = (
    <div role="group" aria-label={label} className="erp-dev-breakdown">
      <button className="erp-dev-breakdown__option" type="button" aria-pressed={!selected} onClick={() => choose('')}>
        全部 <b>{rows.length}</b> {unit}
      </button>
      <div className="erp-dev-breakdown__bar" aria-hidden="true">
        {segments.map((segment) => (
          <Tooltip key={segment.key} title={describe(segment)}>
            <label
              htmlFor={prefix + segment.key}
              data-tone={segment.tone}
              style={{ flexGrow: segment.count }}
              data-muted={Boolean(selected && segment.key !== filter)}
            />
          </Tooltip>
        ))}
      </div>
      {segments.map((segment) => {
        const { key, name, count, tone } = segment
        const detail = describe(segment)
        return (
          <Tooltip key={key} title={detail} trigger={['hover', 'focus']}>
            <button
              id={prefix + key}
              aria-label={`${name} ${count} ${unit}`}
              type="button"
              className="erp-dev-breakdown__option"
              data-tone={tone}
              aria-pressed={selected?.key === key}
              onClick={() => choose(selected?.key === key || segments.length === 1 ? '' : key)}
            >
              <i aria-hidden="true" />{name} <b>{count}</b>
            </button>
          </Tooltip>
        )
      })}
    </div>
  )
  return (
    <>
      {controlsHost ? createPortal(controls, controlsHost) : controls}
      {children(selected ? rows.filter(({ group }) => group === filter) : rows)}
    </>
  )
}
