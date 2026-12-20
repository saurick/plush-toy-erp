import React, { useLayoutEffect, useRef } from 'react'
import { Button } from 'antd'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { isProductCoreReadingDestination } from '../config/devProductCoreRelations.mjs'
import { DOCUMENT_FIGURES, documentFigureLocation } from '../config/devDocumentFigures.mjs'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import { isDocumentReadingClick, useDevDocumentReading } from './useDevDocumentReading.js'
import '../styles/dev-reading-navigation.css'

// Use the flow reader's existing history frames, including its scroll and focus contract.
export function DevReadingLink({ to, fromLabel, explorerPurpose, captureSourceContext, directoryDestination, onFollow, returnFocusLabel, scrollRegionId, buttonType, underline = true, children, className = '', ...props }) {
  const location = useLocation()
  const navigate = useNavigate()
  const directoryReading = directoryDestination?.(to) === true
  if (!isProductCoreReadingDestination(to) && !directoryReading) return <span>{children}（关联待核对）</span>
  const follow = (event) => {
    if (!isDocumentReadingClick(event) || props.target === '_blank') return
    event.preventDefault()
    const region = scrollRegionId && document.getElementById(scrollRegionId)
    // A specification link returns to its directory trigger after the drawer unmounts.
    const drawer = returnFocusLabel ? null : event.currentTarget.closest('.ant-drawer-body')
    const frame = {
      pathname: location.pathname,
      search: location.search.replace(/^\?/u, ''),
      hash: location.hash,
      label: fromLabel,
      scroll: window.scrollY,
      ...(drawer ? { drawerTop: drawer.scrollTop } : {}),
      focus: returnFocusLabel || (event.currentTarget.getAttribute('aria-label') || event.currentTarget.textContent).trim(),
      taskScoped: false,
      ...(region ? { scrollRegion: { id: scrollRegionId, left: region.scrollLeft } } : {}),
      ...(directoryReading ? { sharedHeader: true } : {}),
      ...(explorerPurpose ? { explorerPurpose } : {}),
      ...(captureSourceContext ? { sourceContext: captureSourceContext() } : {}),
    }
    onFollow?.()
    navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, {
      replace: true,
      preventScrollReset: true,
      state: { ...location.state, flowRestoreFrame: frame },
    })
    navigate(to, { state: {
      ...location.state,
      flowReturnFrames: [...(location.state?.flowReturnFrames || []), frame],
      flowRestoreFrame: null,
      flowTaskContext: false,
    } })
  }
  if (buttonType) return <Button {...props} type={buttonType} href={to} className={className} onClick={follow}>{children}</Button>
  return (
    <Link
      {...props}
      to={to}
      className={[underline && 'erp-dev-reading-link', className].filter(Boolean).join(' ')}
      onClick={follow}
    >
      {children}
    </Link>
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
  const target = focus ? [...document.querySelectorAll('button,a')].find((element) =>
    element.getClientRects().length &&
    (element.getAttribute('aria-label') || element.textContent).trim() === focus
  ) : null
  if (focus && !target) return false
  if (Number.isFinite(drawerTop)) {
    const drawer = target?.closest('.ant-drawer-body')
    if (!drawer) return false
    drawer.scrollTo({ top: drawerTop, behavior: 'instant' })
  }
  if (region) region.scrollTo({ left: scrollRegion.left, behavior: 'instant' })
  target?.focus({ preventScroll: true })
  return true
}

export function leaveFlowReading(state) {
  const next = { ...state }
  for (const key of ['flowReturnFrames', 'flowRestoreFrame', 'flowTaskContext', 'sceneReturn']) delete next[key]
  return next
}

export function returnToDevReadingSource(navigate, state) {
  const frames = state?.flowReturnFrames || []
  const previous = frames.at(-1)
  if (!previous) return
  navigate({ pathname: previous.pathname, search: previous.search ? `?${previous.search}` : '', hash: previous.hash || '' }, {
    state: {
      ...state,
      flowReturnFrames: frames.slice(0, -1),
      flowRestoreFrame: previous,
      flowTaskContext: previous.taskScoped,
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
    function stop() {
      if (disposed) return
      handledFrame.current = identity
      dispose()
      navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, {
        replace: true,
        preventScrollReset: true,
        state: { ...location.state, flowRestoreFrame: null },
      })
    }
    function restore() {
      if (disposed) return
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
