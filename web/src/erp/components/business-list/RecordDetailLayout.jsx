import React, { useCallback, useId, useLayoutEffect, useState } from 'react'
import { CloseOutlined, DownOutlined, UpOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import SplitDivider, { useSplitWidth } from '@/common/components/layout/SplitDivider.jsx'
import './recordDetailLayout.css'

// 给表格留出至少 680px，并为详情保留单列字段和操作空间。
const DETAIL_MIN = 350
const DIVIDER_WIDTH = 10

export function useRecordDetailLayout(storageKey, minListWidth = 680) {
  const [root, setRoot] = useState(null)
  const [width, setWidth] = useState(0)
  const id = useId()
  useLayoutEffect(() => {
    if (!root) return undefined
    const scroller = root.closest('.erp-split-pane, .erp-admin-content')
    const page = root.closest('[data-page-table-region], .erp-business-page-layout')
    const toolbar = page?.querySelector('[data-page-table-toolbar], .erp-business-operation-panel')
    const measure = () => {
      if (!root.clientWidth) return
      setWidth(root.clientWidth)
      const top = toolbar && !toolbar.closest('[data-erp-list-operation-rail]')
        ? toolbar.offsetHeight : 0
      const height = scroller?.clientHeight || window.innerHeight
      const inset = height - top >= 260 ? top : 0
      const start = scroller
        ? root.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
        : root.getBoundingClientRect().top + window.scrollY
      root.style.setProperty('--record-inset', `${inset}px`)
      root.style.setProperty('--record-height', `${height - Math.max(start, inset)}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const element of [root, toolbar, scroller]) {
      if (element) observer.observe(element)
    }
    return () => observer.disconnect()
  }, [root])
  const wide = width >= minListWidth + DETAIL_MIN + DIVIDER_WIDTH
  const size = useSplitWidth({
    storageKey,
    initial: Math.round((width - DIVIDER_WIDTH) * 0.35),
    min: DETAIL_MIN,
    max: width - minListWidth - DIVIDER_WIDTH,
    right: true,
  })
  return { ref: setRoot, root, wide, id, size }
}

// 记录本身是查阅入口。复制、单选和链接仍由各自控件处理。
export function recordDetailRow(layout, expanded, open) {
  return {
    tabIndex: 0,
    title: '单击或按 Enter 查看详情',
    'aria-expanded': expanded,
    'aria-controls': expanded && layout.wide ? layout.id : undefined,
    'aria-haspopup': layout.wide ? undefined : 'dialog',
    onClick: (event) => {
      if (event.target.closest('button, a, input, label, [role="button"], .ant-table-selection-column') ||
        window.getSelection()?.toString()) return
      open(event.currentTarget)
    },
    onKeyDown: (event) => {
      if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return
      event.preventDefault()
      open(event.currentTarget)
    },
  }
}

export default function RecordDetailLayout({
  layout, rows, selected, rowKey, onSelect, onClose, title, detail, footer, children,
}) {
  const { root, wide, id } = layout
  const [sort, setSort] = useState(null)
  const onChange = useCallback((_pagination, _filters, _sorter, extra) => {
    if (extra.action === 'sort') setSort({ rows, ordered: extra.currentDataSource })
  }, [rows])
  const ordered = sort?.rows === rows ? sort.ordered : rows
  const index = wide && selected ? ordered.findIndex((item) => rowKey(item) === rowKey(selected)) : -1
  const visible = index >= 0
  const move = (delta) => {
    const record = ordered[index + delta]
    if (!record) return
    const row = [...root.querySelectorAll('.ant-table-tbody > tr[data-row-key]')]
      .find((node) => node.dataset.rowKey === String(rowKey(record)))
    onSelect(record, row)
    const header = root.querySelector('.ant-table-sticky-holder')
    const scroller = root.closest('.erp-split-pane, .erp-admin-content')
    if (!row || !scroller) return
    const bounds = row.getBoundingClientRect()
    const top = header?.getBoundingClientRect().bottom ?? scroller.getBoundingClientRect().top
    const { bottom } = scroller.getBoundingClientRect()
    if (bounds.top < top) scroller.scrollTop += bounds.top - top
    else if (bounds.bottom > bottom) scroller.scrollTop += bounds.bottom - bottom
  }
  const handleKey = (event) => {
    if (!visible || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
      event.shiftKey || !root.contains(event.target) || event.target.closest('input, textarea, select, [contenteditable=true], [role=combobox]')) return
    if (event.key === 'Escape') onClose()
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      if (!event.target.closest('[data-record-controls], [data-row-key]')) return
      move(event.key === 'ArrowUp' ? -1 : 1)
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div
      ref={layout.ref}
      className="erp-record-layout"
      data-preview={visible || undefined}
      onKeyDown={handleKey}
      style={{ '--app-split-width': `${layout.size.value}px`, '--record-divider-width': `${DIVIDER_WIDTH}px` }}
    >
      {children(onChange)}
      {visible && (
        <SplitDivider size={layout.size} label="调整记录详情宽度" controls={id} />
      )}
      {visible && (
        <aside id={id} tabIndex={-1} className="erp-record-preview" aria-label={title}>
          <header data-record-controls>
            <strong>{title}</strong>
            <span aria-live="polite">{index + 1} / {ordered.length}</span>
            <Button type="text" aria-label="上一条" icon={<UpOutlined />} disabled={!index} onClick={() => move(-1)} />
            <Button type="text" aria-label="下一条" icon={<DownOutlined />} disabled={index === ordered.length - 1} onClick={() => move(1)} />
            <Button type="text" aria-label="关闭详情" icon={<CloseOutlined />} onClick={onClose} />
          </header>
          <div className="erp-record-preview__body" key={rowKey(selected)}>{detail}</div>
          {footer && <footer>{footer}</footer>}
        </aside>
      )}
    </div>
  )
}
