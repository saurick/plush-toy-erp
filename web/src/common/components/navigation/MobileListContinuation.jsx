import { ReloadOutlined, DownOutlined } from '@ant-design/icons'
import React, { useLayoutEffect, useRef } from 'react'
import { Alert, Button } from 'antd'
import './mobileListContinuation.css'

function enclosingScroller(node) {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (['auto', 'scroll'].includes(getComputedStyle(parent).overflowY)) return parent
  }
  return null
}

export default function MobileListContinuation({
  scrollRef,
  active = true,
  waiting = false,
  loading = false,
  hasMore = false,
  error = '',
  loaded = 0,
  total,
  unit = '条',
  batchSize,
  onMore,
  onRetry = onMore,
  showCount = true,
}) {
  const tail = useRef(null)
  const unavailable = !active || waiting || loading
  const nextCount = Math.min(batchSize, total - loaded)
  const nextLabel = nextCount > 0 ? `再显示 ${nextCount} ${unit}` : '再显示更多'
  useLayoutEffect(() => {
    const node = tail.current
    if (!error || !node?.getClientRects().length) return
    const root = scrollRef?.current || enclosingScroller(node)
    if (!root) return
    const viewport = root.getBoundingClientRect()
    const footer = node.getBoundingClientRect()
    // When the reader is already at the tail, make room for the retry row.
    if (footer.top >= viewport.top && footer.top < viewport.bottom && footer.bottom > viewport.bottom) {
      root.scrollTop += footer.bottom - viewport.bottom
    }
  }, [error, scrollRef])
  if (!loaded && !hasMore && !loading && !error) return null
  return (
    <div className="erp-mobile-list-continuation" ref={tail} aria-busy={loading}>
      {showCount && loaded > 0 && (
        <span role="status">已显示 {loaded}{total == null ? '' : ` / 共 ${total}`} {unit}</span>
      )}
      {error ? (
        <div className="erp-mobile-list-continuation__retry">
          <Alert
            type={loading ? 'info' : 'error'}
            showIcon
            message={<><strong>{loading ? '正在重试加载' : '继续加载失败'}</strong> · {error}</>}
          />
          <Button className="erp-icon-action" icon={<ReloadOutlined aria-hidden="true" />} onClick={onRetry} disabled={unavailable}>重试</Button>
        </div>
      ) : hasMore || loading ? (
        <button
          type="button"
          className="erp-icon-action erp-mobile-list-continuation__more"
          aria-disabled={unavailable}
          disabled={!active}
          onClick={() => { if (!unavailable) onMore?.() }}
        >
          <DownOutlined aria-hidden="true" />
          {loading ? '正在加载更多…' : nextLabel}
        </button>
      ) : <span>{total != null && loaded === total ? '已全部显示' : '已到末尾'}</span>}
    </div>
  )
}
