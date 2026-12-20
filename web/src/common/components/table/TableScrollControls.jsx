import React, { useLayoutEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import { Button, Space } from 'antd'
import './table-scroll-controls.css'
import { findTableScrollToolbar } from './tableScrollToolbar.mjs'
import { useOverlayScope } from '../overlay/OverlayScopeContext.mjs'

export default function TableScrollControls({
  tableRef,
  revision,
  loading = false,
  hasRows,
  useToolbar = false,
  allowEmpty = false,
}) {
  const id = useId()
  const visible = useOverlayScope()?.visible !== false
  const visibleRef = useRef(visible)
  const [hosts, setHosts] = useState(null)
  const [position, setPosition] = useState(null)
  const [verticalScrolling, setVerticalScrolling] = useState(false)
  const scrollerRef = useRef(null)
  const bindingRef = useRef(null)
  const columnPosition = useRef(0)
  const loadingRef = useRef(false)
  const busy =
    typeof loading === 'object' ? Boolean(loading?.spinning) : Boolean(loading)

  // Row and loading updates reuse the same hosts. Rebind only when React
  // replaces the actual table or its toolbar, and measure before painting.
  useLayoutEffect(() => {
    visibleRef.current = visible
    loadingRef.current = busy
    const wrapper = tableRef.current?.nativeElement || tableRef.current
    const isAntTable = wrapper?.matches('.ant-table-wrapper')
    const scroller = isAntTable
      ? Array.from(
          wrapper.querySelectorAll('.ant-table-content, .ant-table-body')
        ).find((node) => node.closest('.ant-table-wrapper') === wrapper)
      : wrapper
    const table = scroller?.querySelector('table')
    const toolbar = useToolbar ? findTableScrollToolbar(wrapper) : null
    const rememberColumns = isAntTable && Boolean(wrapper.closest('[data-table-scroll-scope], [data-page-table-region]'))
    const binding = bindingRef.current
    if (
      binding &&
      binding.wrapper === wrapper &&
      binding.scroller === scroller &&
      binding.table === table &&
      binding.toolbar === toolbar &&
      binding.rememberColumns === rememberColumns &&
      binding.allowEmpty === allowEmpty
    ) {
      binding.refresh()
      return
    }
    binding?.dispose()
    bindingRef.current = null
    if (!table) {
      setHosts(null)
      setPosition(null)
      return
    }

    // 显式接入的表格只使用所属工具栏，嵌套表格不能借用外层或其他明细的入口。
    const topHost = toolbar || document.createElement('div')
    if (!toolbar) {
      topHost.className = 'app-table-scroll-top'
      wrapper.prepend(topHost)
    }
    const bottomHost = document.createElement('div')
    bottomHost.className = 'app-table-scroll-bottom'
    if (isAntTable) scroller.after(bottomHost)
    else wrapper.append(bottomHost)
    wrapper.dataset.tableScrollId = id
    setHosts({ top: topHost, bottom: bottomHost })
    setVerticalScrolling(false)
    scrollerRef.current = scroller
    scroller.classList.add('app-table-scroll-enhanced')

    const ancestors = []
    for (let node = scroller; node; node = node.parentElement) {
      // 分栏切换会改变现有祖先的滚动方式，监听随页面保留的全部祖先。
      ancestors.push(node)
    }
    const scrollTops = new Map(
      ancestors.map((node) => [node, node.scrollTop])
    )
    scrollTops.set(window, window.scrollY)
    let frame = 0
    let settleTimer = 0
    const loadingContainer = isAntTable
      ? wrapper.querySelector('.ant-spin-container')
      : null
    const originalMinHeight = loadingContainer?.style.minHeight
    let contentHeight = 0
    const syncLoadingHeight = () => {
      if (!loadingContainer) return
      // Some lists clear rows while fetching. Keep their scroll extent until
      // the response arrives so the browser does not clamp the page to the top.
      const height =
        loadingRef.current && contentHeight
          ? `${contentHeight}px`
          : originalMinHeight
      if (loadingContainer.style.minHeight !== height) loadingContainer.style.minHeight = height
    }
    const syncHeaderGap = (gap) => {
      if (gap !== undefined && wrapper.style.getPropertyValue('--app-table-header-scroll-gap') !== `${gap}px`) {
        wrapper.style.setProperty('--app-table-header-scroll-gap', `${gap}px`)
      }
    }
    // A wider list can temporarily clamp scrollLeft, even to zero. Restore the
    // requested column when it fits again, unless the user has scrolled since.
    let lastWidth = 0
    const restoreColumns = () => {
      if (!rememberColumns || !visibleRef.current) return
      const width = scroller.clientWidth
      if (width === lastWidth) return
      lastWidth = width
      if (!width || !columnPosition.current) return
      const left = Math.min(columnPosition.current, scroller.scrollWidth - width)
      const header = scroller.parentElement?.querySelector(':scope > .ant-table-header')
      if (scroller.scrollLeft !== left) scroller.scrollLeft = left
      if (header && header.scrollLeft !== left) header.scrollLeft = left
    }
    const measure = () => {
      frame = 0
      if (loadingRef.current || !visibleRef.current) return
      // Keep the separate header's scroll range equal to the body. WebKit can
      // reserve native scrollbar space that Ant's mount-time probe omits.
      let headerGap
      if (isAntTable) {
        const header = scroller.parentElement?.querySelector(':scope > .ant-table-header')
        const reserved = header?.querySelector('.ant-table-cell-scrollbar')?.getBoundingClientRect().width || 0
        const style = getComputedStyle(scroller)
        const gutter = scroller.offsetWidth - scroller.clientWidth - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth)
        const gap = header ? Math.max(0, gutter - reserved) : 0
        headerGap = gap
      }
      const maxLeft = scroller.scrollWidth - scroller.clientWidth
      const row = table.querySelector(
        isAntTable ? 'tbody > tr.ant-table-row' : 'tbody > tr'
      )
      const enabled = maxLeft > 2 && (row || allowEmpty) && scroller.clientWidth
      contentHeight = loadingContainer?.scrollHeight || 0
      if (!enabled) {
        syncHeaderGap(headerGap)
        setPosition(null)
        return
      }

      const box = scroller.getBoundingClientRect()
      const tableBox = table.getBoundingClientRect()
      const dockHeight = bottomHost.offsetHeight || 24
      let top = Math.max(0, box.top)
      let bottom = Math.min(
        innerHeight,
        box.top + scroller.clientHeight + (isAntTable ? dockHeight : 0),
        tableBox.bottom + dockHeight
      )
      let left = Math.max(0, box.left)
      let right = Math.min(innerWidth, box.left + scroller.clientWidth)
      ancestors.forEach((node) => {
        // The dock sits outside Ant's horizontal scroller, inside the same card.
        if (node === scroller && isAntTable) return
        const style = getComputedStyle(node)
        if (style.display === 'contents') return
        const clipX = /auto|scroll|hidden|clip/.test(style.overflowX)
        const clipY = /auto|scroll|hidden|clip/.test(style.overflowY)
        if (!clipX && !clipY) return
        const rect = node.getBoundingClientRect()
        if (clipY) {
          top = Math.max(top, rect.top + node.clientTop)
          bottom = Math.min(
            bottom,
            rect.top + node.clientTop + node.clientHeight
          )
        }
        if (clipX) {
          left = Math.max(left, rect.left + node.clientLeft)
          right = Math.min(
            right,
            rect.left + node.clientLeft + node.clientWidth
          )
        }
      })
      let fixedWidth = 0
      Array.from(row?.cells || wrapper.querySelector('thead tr')?.cells || []).forEach((cell) => {
        if (getComputedStyle(cell).position === 'sticky') {
          fixedWidth += cell.getBoundingClientRect().width
        }
      })
      const next = {
        left: Math.max(0, Math.min(maxLeft, scroller.scrollLeft)),
        maxLeft,
        width: scroller.clientWidth,
        step: Math.min(
          240,
          Math.max(80, (scroller.clientWidth - fixedWidth) * 0.8)
        ),
        thumb: Math.max(32, scroller.clientWidth ** 2 / scroller.scrollWidth),
        dockOffset: Math.min(
          0,
          bottom - dockHeight - bottomHost.getBoundingClientRect().top
        ),
        dockVisible: bottom - top > dockHeight + 16 && right - left > 80,
      }
      syncHeaderGap(headerGap)
      setPosition((previous) =>
        previous &&
        Object.keys(next).every((key) => previous[key] === next[key])
          ? previous
          : next
      )
    }
    const schedule = () => {
      if (visibleRef.current && !frame && !settleTimer) frame = requestAnimationFrame(measure)
    }
    const refresh = () => {
      if (!visibleRef.current) {
        // A hidden split pane can reopen at the same width after briefly
        // rendering without its rail, which clamps the rightmost column.
        lastWidth = 0
        cancelAnimationFrame(frame)
        frame = 0
        return
      }
      syncLoadingHeight()
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const onScroll = (event) => {
      if (!visibleRef.current) return
      const node = event.currentTarget
      if (rememberColumns && node === scroller) {
        const width = node.clientWidth
        const limit = node.scrollWidth - width
        const left = Math.min(limit, Math.max(0, node.scrollLeft))
        // WebKit can dispatch a clamped scroll before reporting the new width.
        if (left > columnPosition.current || (width === lastWidth && left < limit)) columnPosition.current = left
      }
      const top = node === window ? window.scrollY : node.scrollTop
      if (top !== scrollTops.get(node)) {
        scrollTops.set(node, top)
        setVerticalScrolling(true)
        cancelAnimationFrame(frame)
        frame = 0
        clearTimeout(settleTimer)
        // Reveal together with the settled geometry; horizontal scrolling keeps
        // updating the thumb without hiding the control being dragged.
        settleTimer = window.setTimeout(() => {
          settleTimer = 0
          measure()
          setVerticalScrolling(false)
        }, 180)
      }
      schedule()
    }
    const observer = new ResizeObserver((entries) => {
      if (entries.some(({ target }) => target === scroller)) restoreColumns()
      schedule()
    })
    restoreColumns()
    ;[wrapper, scroller, table, bottomHost, topHost].forEach((node) =>
      observer.observe(node)
    )
    ancestors.forEach((node) =>
      node.addEventListener('scroll', onScroll, { passive: true })
    )
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', schedule)
    const dispose = () => {
      cancelAnimationFrame(frame)
      clearTimeout(settleTimer)
      observer.disconnect()
      ancestors.forEach((node) =>
        node.removeEventListener('scroll', onScroll)
      )
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', schedule)
      scroller.classList.remove('app-table-scroll-enhanced')
      wrapper.style.removeProperty('--app-table-header-scroll-gap')
      delete wrapper.dataset.tableScrollId
      if (!toolbar) topHost.remove()
      bottomHost.remove()
      if (loadingContainer) loadingContainer.style.minHeight = originalMinHeight
      scrollerRef.current = null
    }
    bindingRef.current = {
      wrapper,
      scroller,
      table,
      toolbar,
      rememberColumns,
      allowEmpty,
      dispose,
      // Preserve loading height immediately; coalesce data and observer updates
      // after the table's DOM and layout effects have finished changing it.
      refresh,
    }
    refresh()
  }, [tableRef, revision, useToolbar, allowEmpty, id, busy, visible])

  useLayoutEffect(
    () => () => {
      bindingRef.current?.dispose()
      bindingRef.current = null
    },
    []
  )

  if (!visible || !hosts || !position || (!busy && hasRows === false && !allowEmpty)) return null
  const scroll = (direction) =>
    scrollerRef.current?.scrollBy({
      left: direction * position.step,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
    })
  return (
    <>
      {createPortal(
        <Space.Compact
          className="app-table-scroll-buttons"
          role="group"
          aria-label="表格横向查看"
          data-table-scroll-for={id}
        >
          <Button
            aria-label="向左查看列"
            title="向左查看列"
            icon={<LeftOutlined aria-hidden="true" />}
            disabled={busy || position.left <= 1}
            onClick={() => scroll(-1)}
          />
          <Button
            aria-label="向右查看列"
            title="向右查看列"
            icon={<RightOutlined aria-hidden="true" />}
            disabled={busy || position.left >= position.maxLeft - 1}
            onClick={() => scroll(1)}
          />
        </Space.Compact>,
        hosts.top
      )}
      {createPortal(
        <div
          className="app-table-scroll-dock"
          style={{
            width: position.width,
            transform: `translateY(${position.dockOffset}px)`,
            visibility:
              position.dockVisible && !verticalScrolling && !busy
                ? 'visible'
                : 'hidden',
          }}
        >
          <input
            className="app-table-scroll-range"
            type="range"
            disabled={busy}
            aria-label="横向滚动位置"
            aria-valuetext={`${Math.round((position.left / position.maxLeft) * 100)}%`}
            min={0}
            max={position.maxLeft}
            step="any"
            value={position.left}
            style={{ '--table-scroll-thumb': `${position.thumb}px` }}
            onChange={(event) => {
              if (scrollerRef.current) {
                scrollerRef.current.scrollLeft = Number(event.target.value)
              }
            }}
          />
        </div>,
        hosts.bottom
      )}
    </>
  )
}
