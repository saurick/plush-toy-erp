import React, { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { InfoCircleOutlined } from '@ant-design/icons'
import { Button, ConfigProvider, Popover, theme } from 'antd'
import { canRestoreOverlayFocus, OverlayDialogOpenContext, useOverlayPopupAlign, useOverlayScope } from '../overlay/OverlayScopeContext.mjs'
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

function measureGroupedHelp({ group, trigger, box, bounds, maxWidth, arrowGap, content }) {
  if (!group) return null
  const clearance = arrowGap + POPOVER_INSET
  const space = {
    top: box.top - bounds.top - clearance,
    bottom: bounds.bottom - box.bottom - clearance,
    left: box.left - bounds.left - clearance,
    right: bounds.right - box.right - clearance,
  }
  const grouped = choosePlacementOutsideHelpGroup(group, trigger, box, { space, maxWidth, arrowGap })
  if (!grouped) return null

  const { side, extraOffset } = grouped
  const horizontal = side === 'left' || side === 'right'
  const horizontalBottom = horizontal ? clipToAncestors(trigger, bounds).bottom : bounds.bottom
  const popup = content?.closest('.ant-popover')
  const frameHeight = popup ? popup.offsetHeight - content.offsetHeight : 64
  const height = horizontal ? horizontalBottom - bounds.top - 2 * POPOVER_INSET : space[side]
  const maxHeight = Math.max(1, Math.min(500, Math.floor(height - frameHeight)))
  const crossSize = horizontal
    ? Math.min((content?.scrollHeight ?? 400) + frameHeight, maxHeight + frameHeight)
    : Math.min(maxWidth, popup?.offsetWidth || maxWidth)
  const center = horizontal ? box.top + box.height / 2 : box.left + box.width / 2
  const start = center - crossSize / 2
  const minStart = (horizontal ? bounds.top : bounds.left) + POPOVER_INSET
  const maxStart = (horizontal ? horizontalBottom : bounds.right) - POPOVER_INSET - crossSize
  const crossOffset = Math.min(Math.max(start, minStart), maxStart) - start
  const gap = arrowGap + extraOffset
  const mainOffset = side === 'left' || side === 'top' ? -gap : gap
  return { side, maxHeight, offset: horizontal ? [mainOffset, crossOffset] : [crossOffset, mainOffset] }
}

export default function SupplementalHelp({
  label,
  disabled = false,
  title,
  content,
  renderContent,
  children,
  open: controlledOpen,
  onOpenChange,
  placement = 'top',
  triggerGroupRef,
  width,
  className = '',
  popoverClassName = '',
  contentClassName = '',
  'aria-label': ariaLabel,
}) {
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
  const [layout, setLayout] = useState({ placement, maxHeight: 400, maxWidth: 420, narrow: false, groupOffset: null })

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
    const bounds = clipToAncestors(getPopupContainer?.(trigger), {
      left: Math.max(0, pane?.left || 0),
      right: Math.min(window.innerWidth, pane?.right ?? window.innerWidth),
      top: Math.max(0, pane?.top || 0),
      bottom: Math.min(window.innerHeight, pane?.bottom ?? window.innerHeight),
    })
    const narrow = bounds.right - bounds.left <= 767
    const below = bounds.bottom - box.bottom - 16
    const above = box.top - bounds.top - 16
    const maxWidth = Math.max(160, Math.min(width || 420, bounds.right - bounds.left - 32))
    const grouped = measureGroupedHelp({
      group: triggerGroupRef?.current, trigger, box, bounds, maxWidth, arrowGap, content: contentRef.current,
    })
    const next = {
      placement: grouped?.side ?? (narrow ? (below >= above ? 'bottom' : 'top') : placement),
      maxHeight: grouped?.maxHeight ?? Math.max(80, Math.min(500, (narrow ? Math.max(above, below) : bounds.bottom - bounds.top - 32) - 64)),
      maxWidth,
      narrow,
      groupOffset: grouped?.offset ?? null,
    }
    setLayout((previous) => previous.placement === next.placement && previous.maxHeight === next.maxHeight
      && previous.maxWidth === next.maxWidth && previous.narrow === next.narrow
      && previous.groupOffset?.[0] === next.groupOffset?.[0] && previous.groupOffset?.[1] === next.groupOffset?.[1]
      ? previous
      : next)
  }, [arrowGap, getPopupContainer, placement, scope?.enabled, scope?.host, triggerGroupRef, width])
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
    if (contentRef.current) observer.observe(contentRef.current)
    return () => {
      window.removeEventListener('resize', updateLayout)
      window.removeEventListener('scroll', updateLayout, true)
      observer.disconnect()
      if (activeHelp === dismiss) activeHelp = null
    }
  }, [open, updateLayout, dismiss])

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

  const horizontal = layout.placement === 'left' || layout.placement === 'right'
  const align = useOverlayPopupAlign(layout.groupOffset ? {
    offset: layout.groupOffset,
    overflow: { adjustX: false, adjustY: false, shiftX: !horizontal, shiftY: horizontal },
  } : layout.narrow ? {
    offset: [0, arrowGap * (layout.placement === 'top' ? -1 : 1)],
    overflow: { shiftX: true, shiftY: true },
  } : undefined)
  return (
    <Popover
      open={open}
      trigger="hover"
      destroyOnHidden
      placement={layout.placement}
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
          className={`erp-supplemental-help-content ${contentClassName}`.trim()}
          style={{ maxHeight: layout.maxHeight }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== triggerRef.current) dismiss()
          }}
          onKeyDown={(event) => {
            const first = event.currentTarget.querySelector('a[href], button:not(:disabled), [tabindex="0"]')
            if (event.key === 'Tab' && event.shiftKey && event.target === first) {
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
      <Button
        ref={triggerRef}
        type="text"
        size="small"
        className={`erp-supplemental-help-trigger ${className}`.trim()}
        icon={<InfoCircleOutlined aria-hidden="true" />}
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
            const first = contentRef.current?.querySelector('a[href], button:not(:disabled), [tabindex="0"]')
            if (first) { event.preventDefault(); first.focus() }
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
      </Button>
    </Popover>
  )
}
