import React from 'react'
import { Tooltip } from 'antd'
import './quantityCharts.css'

export function stackPercent({ value, percent }) {
  if (Number(value) === 0) return '0%'
  return percent > 0 ? `${percent}%` : '<0.01%'
}

// 筛选模式下，外部的阶段按钮兼作图例，零项也能选中和取消。
export default function PercentageStackBar({ name, parts, total, unit, onSelect, filterValue }) {
  const filtering = filterValue !== undefined
  const visible = parts.filter((part) => Number(part.value) > 0)
  if (!visible.length || Number(total) === 0) return <span>合计 {total} {unit} · 暂无占比</span>
  const maximum = Math.max(...visible.map(({ value }) => Number(value)))
  const segments = visible.map((part) => {
    const percent = stackPercent(part)
    const hint = `${name} · ${part.label} ${percent} · ${part.text} / 合计 ${total} ${unit}`
    return { ...part, percent, hint }
  })
  return (
    <div className="erp-percentage-stack" data-filtering={filtering || undefined} role="group" aria-label={`${name} · 合计 ${total} ${unit}`}>
      <div className="erp-percentage-stack__track">
        {segments.map(({ key, value, hint, tone }) => (
          <Tooltip key={key} title={hint} trigger={['hover', 'focus']}>
            <button
              type="button"
              className={tone}
              style={{ flexGrow: Number(value) / maximum }}
              aria-label={hint}
              aria-pressed={filtering ? filterValue === key : undefined}
              onClick={() => onSelect(key)}
            />
          </Tooltip>
        ))}
      </div>
      {!filtering && (
        <div className="erp-percentage-stack__values">
          {segments.map(({ key, label, percent, text, hint, tone }) => (
            <button key={key} type="button" title={hint} onClick={() => onSelect(key)}>
              <i className={tone} aria-hidden="true" />{label} {percent}（{text} {unit}）
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
