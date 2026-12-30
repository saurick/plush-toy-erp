import React, { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { InfoCircleOutlined } from '@ant-design/icons'
import { Button, ConfigProvider, Popover, theme } from 'antd'
import { canRestoreOverlayFocus, OverlayDialogOpenContext, useOverlayPopupAlign, useOverlayScope } from '../overlay/OverlayScopeContext.mjs'
import { ToolbarButton } from '../ToolbarButton.jsx'
import './supplementalHelp.css'

// 每个文档只保留一处补充说明；不让已固定的旧气泡遮住新说明。
let activeHelp = null
const POPOVER_INSET = 8

function clipToAncestors(start, bounds) {
  const clipped = { ...bounds }
  for (let node = start; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node)
    const rect = node.getBoundingClientRect()
    if (/^(auto|scroll|hidden|clip)$/u.test(style.overflowX)) {
      const left = rect.left + node.clientLeft
      clipped.left = Math.max(clipped.left, left)
      clipped.right = Math.min(clipped.right, left + node.clientWidth)
    }
    if (/^(auto|scroll|hidden|clip)$/u.test(style.overflowY)) {
      const top = rect.top + node.clientTop
      clipped.top = Math.max(clipped.top, top)
      clipped.bottom = Math.min(clipped.bottom, top + node.clientHeight)
    }
    // 顶层画布已脱离文档分栏，外层滚动容器不再裁剪画布内的提示。
    if (node === node.ownerDocument.fullscreenElement || (node.hasAttribute('popover') && node.matches(':popover-open'))) break
  }
  return clipped
}

function choosePlacementOutsideHelpGroup(group, trigger, box, { space, maxWidth, arrowGap }) {
  if (!group) return null
  const peers = [...group.querySelectorAll('.erp-supplemental-help-trigger')]
    .filter((node) => node !== trigger)
    .map((node) => node.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0)
  const sameRow = peers.find((rect) => rect.top < box.bottom && rect.bottom > box.top)
  if (!sameRow) return null

  const horizontal = sameRow.left > box.left ? 'left' : 'right'
  const extraOffset = Math.max(0, ...peers.map((rect) => horizontal === 'left'
    ? box.left - arrowGap - rect.left
    : rect.right - box.right - arrowGap))
  if (space[horizontal] >= maxWidth + extraOffset) return { side: horizontal, extraOffset }

  // Leave the other row reachable when the popup needs to scroll above or below the group.
  return { side: peers.some((rect) => rect.bottom <= box.top) ? 'bottom' : 'top', extraOffset: 0 }
}

export default function SupplementalHelp({
  label,
  toolbar = false,
  disabled = false,
  title,
  content,
  renderContent,
  children,
  open: controlledOpen,
  onOpenChange,
  placement = 'top',
  triggerGroupRef,
  iconPosition = 'start',
  width,
  className = '',
  popoverClassName = '',
  contentClassName = '',
  'aria-label': ariaLabel,
}) {
  const Trigger = toolbar ? ToolbarButton : Button
  const [localOpen, setLocalOpen] = useState(false)
  const { getPopupContainer } = useContext(ConfigProvider.ConfigContext)
  const dialogOpen = useContext(OverlayDialogOpenContext)
  const scope = useOverlayScope()
  const open = (controlledOpen ?? localOpen) && !disabled && dialogOpen !== false && scope?.visible !== false
  const triggerRef = useRef(null)
  const contentRef = useRef(null)
  const pinned = useRef(false)
  const explicitlyClosed = useRef(false)
  const restoringFocus = useRef(false)
  const onChangeRef = useRef(onOpenChange)
  onChangeRef.current = onOpenChange
  const controlled = controlledOpen !== undefined
  const id = useId()
  const { token } = theme.useToken()
  const arrowGap = token.marginXXS + token.sizePopupArrow / 2
  const preferredSide = placement.match(/^(top|bottom|left|right)/u)?.[0] || 'top'
  const [layout, setLayout] = useState({ side: preferredSide, maxHeight: 400, maxWidth: 420, crossOffset: 0, extraOffset: 0 })

  const changeOpen = useCallback((nextOpen) => {
    if (!controlled) setLocalOpen(nextOpen)
    onChangeRef.current?.(nextOpen)
  }, [controlled])
  const close = useCallback(({ restoreFocus = true } = {}) => {
    explicitlyClosed.current = true
    pinned.current = false
    if (restoreFocus && canRestoreOverlayFocus(scope)) {
      restoringFocus.current = true
      triggerRef.current?.focus({ preventScroll: true })
      restoringFocus.current = false
    }
    changeOpen(false)
  }, [changeOpen, scope])
  const closeRef = useRef(close)
  closeRef.current = close
  const dismiss = useCallback(() => closeRef.current({ restoreFocus: false }), [])

  const updateLayout = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const box = trigger.getBoundingClientRect()
    const pane = scope?.enabled ? scope.host.getBoundingClientRect() : null
    const viewport = {
      left: Math.max(0, pane?.left || 0),
      right: Math.min(window.innerWidth, pane?.right ?? window.innerWidth),
      top: Math.max(0, pane?.top || 0),
      bottom: Math.min(window.innerHeight, pane?.bottom ?? window.innerHeight),
    }
    const bounds = clipToAncestors(getPopupContainer?.(trigger), viewport)
    const availableWidth = bounds.right - bounds.left
    if (box.width > 0 && box.height > 0 &&
      (box.right <= bounds.left || box.left >= bounds.right || box.bottom <= bounds.top || box.top >= bounds.bottom)) {
      dismiss()
      return
    }

    const requiredClearance = arrowGap + POPOVER_INSET
    const space = {
      top: box.top - bounds.top - requiredClearance,
      bottom: bounds.bottom - box.bottom - requiredClearance,
      left: box.left - bounds.left - requiredClearance,
      right: bounds.right - box.right - requiredClearance,
    }
    const maxWidth = Math.max(1, Math.min(width || 420, availableWidth - 32))
    const content = contentRef.current
    const popup = content?.closest('.ant-popover')
    const frameHeight = popup ? popup.offsetHeight - content.offsetHeight : 64
    const contentHeight = (content?.scrollHeight ?? 400) + frameHeight
    const roomyVerticalSide = space.top > space.bottom ? 'top' : 'bottom'
    const groupedPlacement = choosePlacementOutsideHelpGroup(triggerGroupRef?.current, trigger, box, { space, maxWidth, arrowGap })
    const extraOffset = groupedPlacement?.extraOffset ?? 0

    // Choose the side before alignment so shifting cannot move the surface across its trigger.
    let side = groupedPlacement?.side ?? roomyVerticalSide
    if (!groupedPlacement && availableWidth > 767) {
      if (preferredSide === 'left' || preferredSide === 'right') {
        const opposite = preferredSide === 'left' ? 'right' : 'left'
        if (space[preferredSide] >= maxWidth) side = preferredSide
        else if (space[opposite] >= maxWidth) side = opposite
      } else if (space[preferredSide] >= contentHeight) {
        side = preferredSide
      }
    }
    const horizontal = side === 'left' || side === 'right'
    const horizontalBottom = horizontal && groupedPlacement ? clipToAncestors(trigger, bounds).bottom : bounds.bottom
    const height = horizontal
      ? horizontalBottom - bounds.top - 2 * POPOVER_INSET
      : space[side]
    const maxHeight = Math.max(1, Math.min(500, Math.floor(height - frameHeight)))
    const crossSize = horizontal
      ? Math.min(contentHeight, maxHeight + frameHeight)
      : Math.min(maxWidth, popup?.offsetWidth || maxWidth)
    const center = horizontal ? box.top + box.height / 2 : box.left + box.width / 2
    const start = center - crossSize / 2
    const minStart = (horizontal ? bounds.top : bounds.left) + POPOVER_INSET
    const maxStart = (horizontal ? horizontalBottom : bounds.right) - POPOVER_INSET - crossSize
    const crossOffset = Math.min(Math.max(start, minStart), maxStart) - start
    setLayout((previous) => previous.side === side && previous.maxHeight === maxHeight && previous.maxWidth === maxWidth && previous.crossOffset === crossOffset && previous.extraOffset === extraOffset
      ? previous
      : { side, maxHeight, maxWidth, crossOffset, extraOffset })
  }, [arrowGap, dismiss, getPopupContainer, preferredSide, scope?.enabled, scope?.host, triggerGroupRef, width])
  const show = () => {
    updateLayout()
    changeOpen(true)
  }

  useEffect(() => {
    if (disabled || dialogOpen === false || scope?.visible === false) dismiss()
  }, [disabled, dialogOpen, scope?.visible, dismiss])

  useLayoutEffect(() => {
    if (!open) {
      pinned.current = false
      if (activeHelp === dismiss) activeHelp = null
      return undefined
    }
    if (activeHelp !== dismiss) activeHelp?.()
    activeHelp = dismiss
    updateLayout()
    window.addEventListener('resize', updateLayout)
    window.addEventListener('scroll', updateLayout, true)
    const observer = new ResizeObserver(updateLayout)
    const trigger = triggerRef.current
    // The trigger can be clipped by a scroll container that does not contain the popup.
    const visibilityObserver = typeof window.IntersectionObserver === 'function'
      ? new window.IntersectionObserver(([entry]) => {
        if (entry && (!entry.isIntersecting || entry.intersectionRatio === 0)) dismiss()
      })
      : null
    if (trigger) visibilityObserver?.observe(trigger)
    const portalContainer = getPopupContainer?.(trigger)
    for (const node of new Set([contentRef.current, portalContainer, scope?.host])) {
      if (node) observer.observe(node)
    }
    return () => {
      window.removeEventListener('resize', updateLayout)
      window.removeEventListener('scroll', updateLayout, true)
      observer.disconnect()
      visibilityObserver?.disconnect()
      if (activeHelp === dismiss) activeHelp = null
    }
  }, [open, updateLayout, dismiss, getPopupContainer, scope?.host])

  useEffect(() => {
    if (!open) return undefined
    const outside = (event) => {
      if (triggerRef.current?.contains(event.target) || contentRef.current?.closest('.ant-popover')?.contains(event.target)) return
      dismiss()
    }
    const escape = (event) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      close({ restoreFocus: contentRef.current?.contains(document.activeElement) })
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open, close, dismiss])

  const horizontalSide = layout.side === 'left' || layout.side === 'right'
  const mainGap = arrowGap + layout.extraOffset
  const mainOffset = layout.side === 'left' || layout.side === 'top' ? -mainGap : mainGap
  const align = useOverlayPopupAlign({
    offset: horizontalSide ? [mainOffset, layout.crossOffset] : [layout.crossOffset, mainOffset],
    overflow: { adjustX: false, adjustY: false, shiftX: !horizontalSide, shiftY: horizontalSide },
  })
  return (
    <Popover
      open={open}
      trigger="hover"
      destroyOnHidden
      placement={layout.side}
      align={align}
      classNames={{ root: `erp-supplemental-help-popover ${popoverClassName}`.trim() }}
      styles={{ root: { width, maxWidth: layout.maxWidth } }}
      title={title}
      onOpenChange={(nextOpen) => {
        if (nextOpen && explicitlyClosed.current) return
        if (!nextOpen && (pinned.current || contentRef.current?.contains(document.activeElement) || triggerRef.current === document.activeElement && triggerRef.current.matches(':focus-visible'))) return
        if (nextOpen) show()
        else changeOpen(false)
      }}
      content={
        <div
          ref={contentRef}
          id={id}
          tabIndex={-1}
          aria-label={ariaLabel || label}
          className={`erp-supplemental-help-content ${contentClassName}`.trim()}
          style={{ maxHeight: layout.maxHeight }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== triggerRef.current) dismiss()
          }}
          onKeyDown={(event) => {
            const first = event.currentTarget.querySelector('a[href], button:not(:disabled), [tabindex="0"]')
            if (event.key === 'Tab' && event.shiftKey && (event.target === first || event.target === event.currentTarget)) {
              event.preventDefault()
              event.stopPropagation()
              triggerRef.current?.focus({ preventScroll: true })
            }
          }}
        >
          {renderContent ? renderContent(close) : content}
        </div>
      }
    >
      <Trigger
        ref={triggerRef}
        type={toolbar ? 'default' : 'text'}
        size={toolbar ? 'middle' : 'small'}
        className={toolbar ? className : `erp-supplemental-help-trigger ${className}`.trim()}
        icon={<InfoCircleOutlined aria-hidden="true" />}
        iconPosition={iconPosition}
        disabled={disabled}
        aria-label={ariaLabel || `查看${label}说明`}
        aria-expanded={Boolean(open)}
        aria-controls={open ? id : undefined}
        onMouseEnter={() => { explicitlyClosed.current = false }}
        onPointerDown={() => { explicitlyClosed.current = false }}
        onFocus={(event) => {
          if (!restoringFocus.current && event.currentTarget.matches(':focus-visible')) {
            explicitlyClosed.current = false
            show()
          }
        }}
        onBlur={(event) => {
          explicitlyClosed.current = false
          if (!contentRef.current?.contains(event.relatedTarget)) dismiss()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            explicitlyClosed.current = false
            event.stopPropagation()
          } else if (event.key === 'Tab' && !event.shiftKey && open) {
            const content = contentRef.current
            const next = content && content.scrollHeight > content.clientHeight + 1
              ? content
              : content?.querySelector('a[href], button:not(:disabled), [tabindex="0"]')
            if (next) {
              event.preventDefault()
              next.focus({ preventScroll: true })
            }
          }
        }}
        onClick={(event) => {
          event.stopPropagation()
          const nextOpen = !open || !pinned.current
          explicitlyClosed.current = !nextOpen
          pinned.current = nextOpen
          if (nextOpen) show()
          else changeOpen(false)
        }}
      >
        {children}
      </Trigger>
    </Popover>
  )
}
