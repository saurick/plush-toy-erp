import { createElement, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MenuFoldOutlined, MenuUnfoldOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { useOverlayScope } from '@/common/components/overlay/OverlayScopeContext.mjs'
import { ERPThemeContext } from '@/common/theme/erpThemeContext.jsx'
import { useBusinessSplit } from './BusinessSplitContext.jsx'

const DESKTOP_QUERY = 'screen and (min-width: 761px) and (min-height: 501px)'
const RAIL_MIN_WIDTH = 1040
const RAIL_MIN_HEIGHT = 640
const ROW_SELECTOR = '.ant-table-tbody > tr[data-row-key]'
const HEADER_SELECTOR = '.ant-table-sticky-holder, .ant-table-header, .ant-table-thead'

function findListOperationRail(page, toolbar, card) {
  const table = card.contains(toolbar) ? card.querySelector('.ant-table-wrapper') : card
  if (!table) return null
  for (let rail = toolbar; rail !== page && rail.parentElement; rail = rail.parentElement) {
    const scope = rail.parentElement
    if (scope.contains(table) && !rail.contains(table)) return { rail, scope }
  }
  return null
}

function getReadingArea(card, container) {
  // Cached list tabs can keep several tables mounted in the same card.
  const header = [...card.querySelectorAll(HEADER_SELECTOR)].find((node) => node.offsetHeight)
  const table = header?.closest('.ant-table-container') || card
  // At phone widths the table wrapper takes over vertical scrolling.
  const wrapper = table.closest('.ant-table-wrapper')
  const scroller = wrapper && wrapper.scrollHeight > wrapper.clientHeight + 1 && getComputedStyle(wrapper).overflowY === 'auto'
    ? wrapper : container
  return { header, table, scroller }
}

function getReadingEdge(header, scroller) {
  const top = scroller.getBoundingClientRect().top + scroller.clientTop
  const bottom = header?.getBoundingClientRect().bottom ?? top
  return bottom < top + scroller.clientHeight ? Math.max(top, bottom) : top
}

function captureReadingPosition(card, container) {
  const { header, table, scroller } = getReadingArea(card, container)
  if (scroller.scrollTop <= 1) return null
  const edge = getReadingEdge(header, scroller)
  const firstRow = [...table.querySelectorAll(ROW_SELECTOR)].find((row) => row.getBoundingClientRect().bottom > edge + 1)
  return {
    scrollTop: scroller.scrollTop,
    rowKey: firstRow?.dataset.rowKey,
    offset: firstRow ? firstRow.getBoundingClientRect().top - edge : 0,
  }
}

function restoreReadingPosition(position, card, container) {
  const { header, table, scroller } = getReadingArea(card, container)
  // Re-enter the scrolled state before measuring the sticky header. A layout
  // reflow can reset the pane's scroll position, particularly in WebKit.
  scroller.scrollTop = position.scrollTop
  if (!position.rowKey) return
  const edge = getReadingEdge(header, scroller)
  const row = [...table.querySelectorAll(ROW_SELECTOR)].find((entry) => entry.dataset.rowKey === position.rowKey)
  if (!row) return
  const { top, height } = row.getBoundingClientRect()
  // Keep the anchor visible if expanding the pane makes a wrapped row shorter.
  const offset = Math.max(position.offset, 2 - height)
  scroller.scrollTop += top - edge - offset
}

// Desktop lists scroll on the page or split pane. Dialog and bounded tables stay local.
export default function useBusinessListStickyHeader(cardRef, enabled, toolbarRef) {
  const visible = useOverlayScope()?.visible !== false
  const split = useBusinessSplit()
  const splitOpen = split?.open === true
  const registerBeforeCollapse = splitOpen ? split.registerBeforeCollapse : undefined
  const preferSide = useContext(ERPThemeContext)?.appearance?.listOperationLayout === 'side'
  const preferSideRef = useRef(preferSide)
  const scheduleRef = useRef(null)
  const restoreAfterCommit = useRef(null)
  const lastReadingPosition = useRef(null)
  const [railCollapsed, setRailCollapsed] = useState(false)
  const [railControl, setRailControl] = useState(null)
  const getContainer = useCallback(
    () => cardRef.current?.closest(splitOpen ? '.erp-split-pane' : '.erp-admin-content') || window,
    [cardRef, splitOpen]
  )
  // Establish the header structure once; measuring its offset must not replace
  // the table body and mount every row again on desktop entry.
  const [sticky, setSticky] = useState(() => enabled && typeof window !== 'undefined' && window.matchMedia(DESKTOP_QUERY).matches
    ? { offsetHeader: 0, getContainer }
    : false)
  const committedSticky = useRef(sticky)

  useLayoutEffect(() => {
    committedSticky.current = sticky
    restoreAfterCommit.current?.()
    restoreAfterCommit.current = null
  }, [sticky])

  useLayoutEffect(() => {
    preferSideRef.current = preferSide
    scheduleRef.current?.()
  }, [preferSide])

  useLayoutEffect(() => {
    if (!visible) return undefined
    const card = cardRef.current
    const scope = card?.closest('[data-table-scroll-scope]')
    const workspace = scope?.matches('.erp-business-toolbar-workspace') ? scope : null
    const sharedToolbar = workspace && toolbarRef?.current
    const page = sharedToolbar ? workspace : card?.closest('[data-page-table-region], .erp-business-page-layout')
    const toolbar = sharedToolbar || page?.querySelector('[data-page-table-toolbar], :scope > .erp-business-operation-panel')
    const container = getContainer()
    if (!enabled || !toolbar || container === window) {
      setSticky((current) => current === false ? current : false)
      return
    }

    const desktop = window.matchMedia(DESKTOP_QUERY)
    const operationRail = findListOperationRail(page, toolbar, card)
    let frame = 0
    let readingFrame = 0
    let side = false
    let mountedControl = null
    const previousReading = lastReadingPosition.current
    let changedContainer = previousReading?.card === card && previousReading.container !== container
    let readingPosition = changedContainer ? previousReading.position : null
    let measuredWidth
    let measuredHeight
    const saveReadingPosition = () => {
      lastReadingPosition.current = { card, container, position: captureReadingPosition(card, container) }
    }
    const rememberReadingPosition = ({ target }) => {
      if (target !== container && !(target.matches('.ant-table-wrapper') && card.contains(target))) return
      if (readingFrame) return
      readingFrame = requestAnimationFrame(() => {
        readingFrame = 0
        if (!readingPosition && !changedContainer && measuredWidth === operationRail?.scope.clientWidth && measuredHeight === container.clientHeight) {
          saveReadingPosition()
        }
      })
    }
    const restorePosition = () => {
      if (readingPosition) restoreReadingPosition(readingPosition, card, container)
      else if (changedContainer) container.scrollTop = 0
      readingPosition = null
      changedContainer = false
      saveReadingPosition()
    }
    const syncRailCollapsed = (collapsed) => {
      if (mountedControl.host.parentElement !== operationRail.rail ||
        operationRail.scope.hasAttribute('data-erp-list-operation-collapsed') === collapsed) return
      if (side && !changedContainer) readingPosition ??= captureReadingPosition(card, container)
      operationRail.scope.toggleAttribute('data-erp-list-operation-collapsed', collapsed)
      if (side && readingPosition && !restoreAfterCommit.current) {
        restorePosition()
      }
    }
    const measure = () => {
      frame = 0
      const paneHeight = container.clientHeight
      const paddingTop = Number.parseFloat(getComputedStyle(container).paddingTop) || 0
      const listWidth = operationRail?.scope.clientWidth
      const previous = lastReadingPosition.current
      if (preferSideRef.current && (listWidth !== measuredWidth || paneHeight !== measuredHeight)) {
        // A resize can rewrap rows before ResizeObserver runs. Use the viewport position from before that reflow.
        if (previous?.card === card && previous.container === container) readingPosition ??= previous.position
      }
      measuredWidth = listWidth
      measuredHeight = paneHeight
      const nextSide = Boolean(preferSideRef.current && operationRail && desktop.matches &&
        paneHeight >= RAIL_MIN_HEIGHT && listWidth >= RAIL_MIN_WIDTH)
      if (side !== nextSide) {
        if (!changedContainer) readingPosition ??= captureReadingPosition(card, container)
        restoreAfterCommit.current = null
        side = nextSide
        if (side) {
          operationRail.scope.dataset.erpListOperationLayout = 'side'
          operationRail.rail.dataset.erpListOperationRail = ''
          if (!mountedControl) {
            const host = document.createElement('div')
            host.className = 'erp-list-operation-rail__control'
            operationRail.rail.prepend(host)
            mountedControl = { host, syncRailCollapsed }
            setRailControl(mountedControl)
          }
        } else {
          delete operationRail.scope.dataset.erpListOperationLayout
          delete operationRail.rail.dataset.erpListOperationRail
          operationRail.scope.style.removeProperty('--erp-list-rail-height')
        }
      }
      const height = Math.ceil(toolbar.getBoundingClientRect().height)
      const offsetHeader = (side ? 0 : height) - paddingTop
      // Short windows and unusually tall toolbars must leave room to read rows.
      const active = desktop.matches && height > 0 && (side || paneHeight - height >= 240)
      if (!changedContainer && previous?.card !== card) saveReadingPosition()
      if (page.style.getPropertyValue('--erp-list-scroll-padding') !== `${paddingTop}px`) {
        page.style.setProperty('--erp-list-scroll-padding', `${paddingTop}px`)
      }
      if (side) {
        const railHeight = `${paneHeight - paddingTop}px`
        if (operationRail.scope.style.getPropertyValue('--erp-list-rail-height') !== railHeight) {
          operationRail.scope.style.setProperty('--erp-list-rail-height', railHeight)
        }
      }
      if (readingPosition || changedContainer) {
        const committed = committedSticky.current
        const unchanged = active
          ? committed?.offsetHeader === offsetHeader && committed.getContainer === getContainer
          : !committed
        // Restore in the same layout pass as the new header so an intermediate
        // scroll position is never painted after the layout has switched.
        if (unchanged) restorePosition()
        else restoreAfterCommit.current = restorePosition
      }
      setSticky((current) => {
        if (!active) return current === false ? current : false
        return current && current.offsetHeader === offsetHeader && current.getContainer === getContainer
          ? current
          : { offsetHeader, getContainer }
      })
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(toolbar)
    observer.observe(container)
    if (operationRail) observer.observe(operationRail.scope)
    container.addEventListener('scroll', rememberReadingPosition, { capture: true, passive: true })
    const unregisterBeforeCollapse = registerBeforeCollapse?.(saveReadingPosition)
    desktop.addEventListener('change', schedule)
    scheduleRef.current = schedule
    measure()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      cancelAnimationFrame(readingFrame)
      container.removeEventListener('scroll', rememberReadingPosition, true)
      unregisterBeforeCollapse?.()
      desktop.removeEventListener('change', schedule)
      scheduleRef.current = null
      restoreAfterCommit.current = null
      if (mountedControl) {
        mountedControl.host.remove()
        operationRail.scope.removeAttribute('data-erp-list-operation-collapsed')
        setRailControl((current) => current === mountedControl ? null : current)
      }
      if (side) {
        delete operationRail.scope.dataset.erpListOperationLayout
        delete operationRail.rail.dataset.erpListOperationRail
        operationRail.scope.style.removeProperty('--erp-list-rail-height')
      }
      page.style.removeProperty('--erp-list-scroll-padding')
    }
  }, [cardRef, enabled, toolbarRef, getContainer, registerBeforeCollapse, visible])

  useLayoutEffect(() => {
    railControl?.syncRailCollapsed(railCollapsed)
  }, [railControl, railCollapsed])

  const label = railCollapsed ? '展开操作区' : '收起操作区'
  const railToggle = railControl ? createPortal(createElement(Button, {
    type: 'text',
    icon: createElement(railCollapsed ? MenuUnfoldOutlined : MenuFoldOutlined, { 'aria-hidden': true }),
    'aria-label': label,
    'aria-expanded': !railCollapsed,
    title: label,
    onClick: () => setRailCollapsed((current) => !current),
  }), railControl.host) : null
  return { sticky, railToggle }
}
