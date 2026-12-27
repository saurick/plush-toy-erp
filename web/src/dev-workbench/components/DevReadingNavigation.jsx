import React, { useLayoutEffect, useRef } from 'react'
import { createPath, Link, parsePath, useHref, useLinkClickHandler, useLocation, useNavigate } from 'react-router-dom'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { DEV_PAGE_TITLE_BY_ROUTE, DEV_FLOW_EXPLORER_ROUTE, isDevReadingDetail } from '../config/devRoutes.mjs'
import { isProductCoreReadingDestination } from '../config/devProductCoreRelations.mjs'
import { DOCUMENT_FIGURES, documentFigureLocation } from '../config/devDocumentFigures.mjs'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import { isDocumentReadingClick, useDevDocumentReading } from './useDevDocumentReading.js'
import '../styles/dev-reading-navigation.css'

// 只保留一个来源，继续查阅不会把整条历史递归写入浏览器状态。
export function readingSourceFor(location, returnFrame) {
  return location.state?.readingSource || { ...location, returnFrame }
}

// 独立导航保留真实地址、组合键及路由状态，查阅面板继续由 DevReadingLink 负责。
export function DevRouteAction({ to, state, children, ...props }) {
  const href = useHref(to)
  const follow = useLinkClickHandler(to, { state })
  return <ToolbarButton {...props} href={href} onClick={follow}>{children}</ToolbarButton>
}

export function DevReadingLink({ to, fromLabel, captureSourceContext, directoryDestination, onFollow, returnFocusLabel, scrollRegionId, buttonType, underline = true, children, className = '', ...props }) {
  const location = useLocation()
  const navigate = useNavigate()
  const reading = isDevReadingDetail(parsePath(to))
  const directoryReading = directoryDestination?.(to) === true
  if (!isProductCoreReadingDestination(to) && !directoryReading) return <span>{children}（关联待核对）</span>
  const follow = (event) => {
    if (!isDocumentReadingClick(event) || props.target === '_blank') return
    event.preventDefault()
    const region = scrollRegionId && document.getElementById(scrollRegionId)
    // 规范详情关闭后，焦点回到目录中的原入口。
    const drawer = returnFocusLabel ? null : event.currentTarget.closest('.app-panel-body')
    const frame = {
      pathname: location.pathname,
      search: location.search.replace(/^\?/u, ''),
      hash: location.hash,
      label: fromLabel,
      ...(location.pathname === DEV_FLOW_EXPLORER_ROUTE && !location.search
        ? { flowMode: { flowGraph: Boolean(location.state?.flowGraph), flowScene: Boolean(location.state?.flowScene) } }
        : {}),
      scroll: window.scrollY,
      ...(drawer ? { drawerTop: drawer.scrollTop } : {}),
      focus: returnFocusLabel || (event.currentTarget.getAttribute('aria-label') || event.currentTarget.textContent).trim(),
      ...(region ? { scrollRegion: { id: scrollRegionId, left: region.scrollLeft } } : {}),
      ...(directoryReading ? { sharedHeader: true } : {}),
      ...(captureSourceContext ? { sourceContext: captureSourceContext() } : {}),
    }
    onFollow?.()
    navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, {
      replace: true,
      preventScrollReset: true,
      state: { ...location.state, flowRestoreFrame: frame },
    })
    navigate(to, {
      preventScrollReset: reading,
      state: {
        ...location.state,
        readingSource: reading ? readingSourceFor(location, frame) : undefined,
        flowReturnFrames: [...(location.state?.flowReturnFrames || []), frame],
        flowRestoreFrame: null,
      },
    })
  }
  if (buttonType) return <ToolbarButton {...props} aria-haspopup={reading ? 'dialog' : undefined} type={buttonType} href={to} className={className} onClick={follow}>{children}</ToolbarButton>
  return (
    <Link
      {...props}
      aria-haspopup={reading ? 'dialog' : undefined}
      to={to}
      className={[underline && 'erp-dev-reading-link', className].filter(Boolean).join(' ')}
      onClick={follow}
    >
      {children}
    </Link>
  )
}

// 只接收控制台已登记的内部地址。外部链接、下载与 ERP 办理保留各自的边界。
export function DevReferenceLink({ to, ...props }) {
  const href = typeof to === 'string' ? to : createPath(to)
  const location = useLocation()
  const path = href.split(/[?#]/u, 1)[0]
  return (
    <DevReadingLink
      fromLabel={DEV_PAGE_TITLE_BY_ROUTE[location.pathname]}
      underline={false}
      {...props}
      to={href}
      directoryDestination={() => Object.hasOwn(DEV_PAGE_TITLE_BY_ROUTE, path)}
    />
  )
}

export function DevDocumentReferenceLink({ path, headingId, ...props }) {
  const { pathname, search, hash } = buildDevDocsLocation({ path, headingId })
  const to = pathname + search + hash
  return <DevReadingLink {...props} to={to} directoryDestination={(href) => href === to} underline={false} />
}

export function DevDocumentFigureLink({ figureKey, toSource = false, source, capture, ...props }) {
  const { open } = useDevDocumentReading()
  const figure = DOCUMENT_FIGURES.find(({ key }) => key === figureKey)
  if (!figure) return null
  const reference = toSource ? { path: figure.path, headingId: figure.anchor } : source
  const to = reference
    ? buildDevDocsLocation(reference)
    : documentFigureLocation(figure)
  const follow = (event) => {
    if (!isDocumentReadingClick(event)) return
    event.preventDefault()
    open(to, reference ? 'figure' : 'document', capture?.(event))
  }
  return <Link {...props} to={to} onClick={follow} />
}

export function restoreDevReadingPosition({ scroll, focus, scrollRegion, drawerTop }) {
  const region = scrollRegion && document.getElementById(scrollRegion.id)
  if (scrollRegion && !region) return false
  const scrollRoot = document.scrollingElement || document.documentElement
  const top = Math.min(scroll, Math.max(0, scrollRoot.scrollHeight - scrollRoot.clientHeight))
  window.scrollTo({ top, behavior: 'instant' })
  if (Math.abs(window.scrollY - top) > 1) return false
  const target = focus ? [...document.querySelectorAll('button,a,tr[data-row-action]')].find((element) =>
    element.getClientRects().length &&
    (element.matches('tr') ? element.title : (element.getAttribute('aria-label') || element.textContent).trim()) === focus
  ) : null
  if (focus && !target) return false
  if (Number.isFinite(drawerTop)) {
    const drawer = target?.closest('.app-panel-body')
    if (!drawer) return false
    drawer.scrollTo({ top: drawerTop, behavior: 'instant' })
  }
  if (region) region.scrollTo({ left: scrollRegion.left, behavior: 'instant' })
  target?.focus({ preventScroll: true })
  return true
}

export function leaveFlowReading(state) {
  const next = { ...state }
  for (const key of ['flowReturnFrames', 'flowRestoreFrame', 'readingSource']) delete next[key]
  return next
}

export function closeDevReading(navigate, source) {
  const { pathname, search, hash, state, returnFrame } = source
  navigate({ pathname, search, hash }, {
    replace: true,
    preventScrollReset: true,
    state: returnFrame ? { ...state, flowRestoreFrame: returnFrame } : state,
  })
}

export function returnToDevReadingSource(navigate, state) {
  const frames = state?.flowReturnFrames || []
  const previous = frames.at(-1)
  if (!previous) return
  const source = state?.readingSource
  if (source && frames.length === (source.state?.flowReturnFrames?.length || 0) + 1) {
    closeDevReading(navigate, source)
    return
  }
  navigate({ pathname: previous.pathname, search: previous.search ? `?${previous.search}` : '', hash: previous.hash || '' }, {
    state: {
      ...state,
      ...previous.flowMode,
      flowReturnFrames: frames.slice(0, -1),
      flowRestoreFrame: previous,
    },
  })
}

export function DevReadingReturn({ ready = true, restoreBeforeReady = false, sharedHeader = false }) {
  const location = useLocation()
  const navigate = useNavigate()
  const handledFrame = useRef('')
  useLayoutEffect(() => {
    const frame = location.state?.flowRestoreFrame
    if ((!ready && !restoreBeforeReady) || !frame || frame.pathname !== location.pathname || Boolean(frame.sharedHeader) !== sharedHeader) return undefined
    const identity = location.key
    if (handledFrame.current === identity) return undefined
    const observer = new ResizeObserver(restore)
    const contentObserver = new MutationObserver(restore)
    const inputs = ['wheel', 'pointerdown', 'keydown']
    let disposed = false
    const firstRestore = window.requestAnimationFrame(restore)
    const expiry = ready ? window.setTimeout(stop, 5000) : undefined
    function dispose() {
      disposed = true
      observer.disconnect()
      contentObserver.disconnect()
      window.cancelAnimationFrame(firstRestore)
      window.clearTimeout(expiry)
      inputs.forEach((event) => window.removeEventListener(event, stop, true))
    }
    // 浏览器可能已经写入下一次筛选，旧页的恢复回调不能覆盖新地址或抢回焦点。
    const isCurrent = () => window.location.pathname === location.pathname &&
      window.location.search === location.search && window.location.hash === location.hash
    function stop() {
      if (disposed) return
      handledFrame.current = identity
      dispose()
      if (!isCurrent()) return
      navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, {
        replace: true,
        preventScrollReset: true,
        state: { ...location.state, flowRestoreFrame: null },
      })
    }
    function restore() {
      if (disposed) return
      if (!isCurrent()) return dispose()
      const pending = [...document.querySelectorAll('[data-mermaid-status="loading"], [data-graph-status="loading"]')]
        .some((element) => element.getClientRects().length)
      if (pending || !restoreDevReadingPosition(frame)) return
      if (ready) stop()
      else {
        // Restore the first render without consuming the position before its async content settles.
        observer.disconnect()
        contentObserver.disconnect()
      }
    }
    observer.observe(document.body)
    contentObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-mermaid-status', 'data-graph-status'] })
    inputs.forEach((event) => window.addEventListener(event, stop, true))
    return dispose
  }, [ready, restoreBeforeReady, sharedHeader, location.key, location.pathname, location.search, location.hash, location.state, navigate])
  return null
}
