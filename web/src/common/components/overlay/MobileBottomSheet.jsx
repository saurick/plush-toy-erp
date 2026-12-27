import React, { useCallback, useLayoutEffect, useRef } from 'react'
import { CloseOutlined } from '@ant-design/icons'
import AppPanel from '../layout/AppPanel.jsx'
import './mobileBottomSheet.css'

// 短面板也要留出防误触距离，长列表不要求手指滑过大半个屏幕。
function shouldDismiss({ height, distance, speed, time }, releasedAt) {
  const threshold = Math.min(108, Math.max(56, height / 4))
  return distance >= threshold || (distance > 36 && speed > 0.65 && releasedAt - time < 90)
}

function resetPosition(root) {
  root?.style.removeProperty('--app-panel-offset')
  root?.style.removeProperty('--app-panel-dim')
}

export default function MobileBottomSheet({ title, open, onClose, afterOpenChange, focusTriggerAfterClose, children }) {
  const panel = useRef(null)
  const drag = useRef(null)
  const closing = useRef(false)
  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const cancel = useCallback(() => {
    const { current } = drag
    if (!current) return
    drag.current = null
    if (!reducedMotion) current.root.style.setProperty('--app-panel-snap', '220ms')
    resetPosition(current.root)
  }, [reducedMotion])

  useLayoutEffect(() => {
    drag.current = null
    if (panel.current) panel.current.inert = !open
    if (!open) return undefined
    closing.current = false
    resetPosition(panel.current?.closest('.mobile-bottom-sheet'))
    const interrupt = (event) => {
      if (drag.current && event.pointerId !== drag.current.id) cancel()
    }
    window.addEventListener('pointerdown', interrupt, true)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('pointerdown', interrupt, true)
      window.removeEventListener('blur', cancel)
    }
  }, [open, cancel])

  const close = () => {
    if (!open || closing.current) return
    // 岗位入口通过历史返回异步关闭。松手和关闭按钮都只请求一次，交给入口恢复。
    closing.current = true
    drag.current = null
    if (panel.current) panel.current.inert = true
    onClose()
  }

  function start(event) {
    if (!event.isPrimary || event.button !== 0 || closing.current) return
    // 拖动标题时保留选中项的键盘焦点，正文和关闭按钮不接管指针。
    event.preventDefault()
    const root = panel.current.closest('.mobile-bottom-sheet')
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      time: event.timeStamp,
      root,
      height: panel.current.offsetHeight,
      distance: 0,
      speed: 0,
    }
  }

  function move(event) {
    const { current } = drag
    if (!current || current.id !== event.pointerId) return
    const dx = Math.abs(event.clientX - current.x)
    const dy = event.clientY - current.y
    if (!current.distance) {
      if (Math.max(dx, Math.abs(dy)) < 5) return
      if (dy <= dx) return cancel()
      current.root.style.removeProperty('--app-panel-snap')
    }
    const distance = Math.min(current.height, Math.max(0, dy))
    const elapsed = event.timeStamp - current.time
    if (elapsed > 0) current.speed = (distance - current.distance) / elapsed
    current.time = event.timeStamp
    current.distance = distance
    current.root.style.setProperty('--app-panel-offset', `${distance}px`)
    current.root.style.setProperty('--app-panel-dim', String(1 - distance / current.height))
  }

  function finish(event) {
    const { current } = drag
    if (!current || current.id !== event.pointerId) return
    if (event.clientY - current.y !== current.distance) move(event)
    if (drag.current && shouldDismiss(current, event.timeStamp)) close()
    else cancel()
  }

  return (
    <AppPanel
      standalone
      placement="bottom"
      width={560}
      rootClassName="mobile-bottom-sheet"
      panelRef={panel}
      open={open}
      onClose={close}
      afterOpenChange={afterOpenChange}
      focusTriggerAfterClose={focusTriggerAfterClose}
      suppressOpenMotion={reducedMotion}
      destroyOnHidden
      title={(
        <div
          className="mobile-bottom-sheet-handle"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={finish}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
        >
          {title}
        </div>
      )}
      closeIcon={false}
      extra={<button type="button" className="mobile-bottom-sheet-close" aria-label="关闭" onClick={close}><CloseOutlined /></button>}
      styles={{
        header: { position: 'relative', padding: 0, gap: 0 },
        body: {
          padding: '6px 12px max(12px, env(safe-area-inset-bottom))',
          scrollPaddingBlock: '6px max(12px, env(safe-area-inset-bottom))',
        },
      }}
    >
      {children}
    </AppPanel>
  )
}
