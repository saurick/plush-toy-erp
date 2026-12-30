import React, { useState } from 'react'
import { Popover } from 'antd'
import './businessProgressSummary.css'

export function ProgressHint({ label, content, children, className = '' }) {
  const [open, setOpen] = useState(false)
  // 触屏轻点可能先合成鼠标悬停，再派发点击，同一手势只能切换一次。
  const touchOnly = globalThis.matchMedia?.('(hover: none)').matches
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger={touchOnly ? 'click' : ['hover', 'click']}
      placement="top"
      content={content}
    >
      <button
        data-business-cell-interaction="metric-hint"
        type="button"
        className={className}
        aria-label={label}
        aria-expanded={open}
        onFocus={(event) => {
          // 触屏轻点由 click 处理，键盘聚焦时直接显示口径。
          if (event.currentTarget.matches(':focus-visible')) setOpen(true)
        }}
        onBlur={() => setOpen(false)}
        onClick={(event) => event.stopPropagation()}
        onKeyDownCapture={(event) => {
          if (event.key === 'Escape' && open) {
            event.preventDefault()
            event.stopPropagation()
            setOpen(false)
          }
        }}
      >
        {children}
      </button>
    </Popover>
  )
}

// 数值提示与进入明细分开，触屏点按不会在读到口径前离开当前视图。
export default function ProgressMetricHint({
  row,
  metric,
  children,
  className = '',
}) {
  return (
    <ProgressHint
      className={`erp-progress-metric-trigger ${className}`}
      label={`查看${metric.label}数值与口径`}
      content={
        <div className="erp-progress-metric-hint">
          <strong>
            {row.order_no} · {metric.label}
          </strong>
          <span>{metric.value}</span>
          {metric.percent !== undefined && (
            <span>完成比例 {Math.round(metric.percent)}%</span>
          )}
          <p>{metric.note}</p>
        </div>
      }
    >
      {children}
    </ProgressHint>
  )
}
