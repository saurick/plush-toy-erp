import React, { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpOutlined } from '@ant-design/icons'
import './mobileBackToTop.css'

const buttonSize = 44
const edgeInset = 16

function backToTopPosition(scroller, rect, viewportTop, viewportBottom, scale) {
  const inset = edgeInset * scale
  const size = buttonSize * scale
  const left = rect.right - inset - size
  const firstTop = Math.max(rect.top, viewportTop) + inset
  const lastTop = Math.min(rect.bottom, viewportBottom) - inset - size
  const baseline = { left, top: lastTop, avoidingFocus: false }
  const overlapsButton = (bounds) => bounds.right > left && bounds.left < left + size &&
    bounds.bottom > lastTop && bounds.top < lastTop + size
  const active = document.activeElement
  const editing = scroller.contains(active) && active.matches('input, textarea, select, [contenteditable]')
  const field = editing ? active.closest('.ant-input-affix-wrapper, .ant-input-number, .ant-select, .ant-picker') ?? active : null
  const focusedBounds = field?.getBoundingClientRect()
  const avoidingFocus = Boolean(focusedBounds && overlapsButton(focusedBounds))
  const more = avoidingFocus ? null : Array.from(scroller.querySelectorAll('.erp-mobile-list-continuation__more'))
    .find((button) => overlapsButton(button.getBoundingClientRect()))
  const bounds = avoidingFocus ? focusedBounds : more?.getBoundingClientRect()
  if (!bounds) return baseline
  // 续读计数与回顶共用一行，随实际行高对齐，避免浮钮上移遮住末卡。
  const count = more?.parentElement.querySelector('[role="status"]')?.getBoundingClientRect()
  const above = count ? count.top + (count.height - size) / 2 : bounds.top - inset - size
  const below = bounds.bottom + inset
  const top = above >= firstTop ? above : below <= lastTop ? below : lastTop
  return { left, top, avoidingFocus: avoidingFocus && top !== lastTop }
}

// 挂在当前滚动区的外层，让按钮随可视区域定位，不参与工具栏排版。
export default function MobileBackToTop({
  enabled = true,
  mobileOnly = false,
}) {
  const markerRef = useRef(null)
  const [position, setPosition] = useState(null)

  useLayoutEffect(() => {
    const target = markerRef.current?.parentElement
    const host = target?.parentElement
    if (!enabled || !host) {
      setPosition(null)
      return undefined
    }
    const narrow = window.matchMedia('(max-width: 767px)')
    const originalTabIndex = target.getAttribute('tabindex')
    if (originalTabIndex === null) target.tabIndex = -1
    let frame = 0
    const update = () => {
      frame = 0
      if (
        (mobileOnly && !narrow.matches) ||
        target.scrollTop < 280 ||
        !target.getClientRects().length
      ) {
        setPosition(null)
        return
      }
      const rect = target.getBoundingClientRect()
      const parent = host.getBoundingClientRect()
      const scale = parent.width / host.offsetWidth || 1
      const viewportBottom = window.visualViewport
        ? window.visualViewport.offsetTop + window.visualViewport.height
        : window.innerHeight
      const bottom = Math.min(rect.bottom, viewportBottom)
      const viewportTop = window.visualViewport?.offsetTop || 0
      // 键盘和浏览器工具栏以实际可视区域避让；保留输入焦点不代表仍在输入。
      if (bottom - Math.max(rect.top, viewportTop) < 72 || rect.width < 72) {
        setPosition(null)
        return
      }
      const { left, top, avoidingFocus } = backToTopPosition(target, rect, viewportTop, viewportBottom, scale)
      const next = {
        target,
        host,
        avoidingFocus,
        left: (left - parent.left) / scale - host.clientLeft,
        top: (top - parent.top) / scale - host.clientTop,
      }
      setPosition((previous) =>
        previous?.host === host &&
        previous.left === next.left &&
        previous.top === next.top &&
        previous.avoidingFocus === next.avoidingFocus
          ? previous
          : next
      )
    }
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    const resize = new ResizeObserver(schedule)
    resize.observe(target)
    resize.observe(host)
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    window.visualViewport?.addEventListener('resize', schedule)
    window.visualViewport?.addEventListener('scroll', schedule)
    target.addEventListener('focusin', schedule)
    target.addEventListener('focusout', schedule)
    narrow.addEventListener('change', schedule)
    update()
    return () => {
      window.cancelAnimationFrame(frame)
      resize.disconnect()
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
      window.visualViewport?.removeEventListener('resize', schedule)
      window.visualViewport?.removeEventListener('scroll', schedule)
      target.removeEventListener('focusin', schedule)
      target.removeEventListener('focusout', schedule)
      narrow.removeEventListener('change', schedule)
      if (originalTabIndex === null && target.getAttribute('tabindex') === '-1') {
        target.removeAttribute('tabindex')
      }
    }
  }, [enabled, mobileOnly])

  return (
    <>
      <span hidden ref={markerRef} />
      {enabled &&
        position &&
        createPortal(
          <button
            type="button"
            className="erp-mobile-back-top"
            data-testid="mobile-back-to-top"
            aria-label="回到顶部"
            style={{ left: position.left, top: position.top }}
            onPointerDown={(event) => {
              // Keep the button in place until the press completes.
              if (position.avoidingFocus && event.button === 0) event.preventDefault()
            }}
            onClick={() => {
              position.target.focus({ preventScroll: true })
              position.target.scrollTo({
                top: 0,
                behavior: window.matchMedia('(prefers-reduced-motion: reduce)')
                  .matches
                  ? 'instant'
                  : 'smooth',
              })
            }}
          >
            <ArrowUpOutlined aria-hidden="true" />
          </button>,
          position.host
        )}
    </>
  )
}
