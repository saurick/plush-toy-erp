import React, { forwardRef, useLayoutEffect, useSyncExternalStore } from 'react'
import { CHAIN_DESIGN_NODE_SIZE, CHAIN_EDGE_LABEL_SIZE } from '../../config/devBusinessChainDesignView.mjs'
import { DEFAULT_DIAGRAM_ZOOM_MODE } from '@/common/components/diagram/mermaidViewport.mjs'

export const INITIAL_BUSINESS_CHAIN_VIEW = Object.freeze({ x: 0, y: 0, scale: 1, mode: DEFAULT_DIAGRAM_ZOOM_MODE })
export const BUSINESS_CHAIN_ZOOM = Object.freeze({ min: 0.05, max: 2 })

export function createBusinessChainViewport() {
  let view = INITIAL_BUSINESS_CHAIN_VIEW
  let snapshot = view
  let zoomState = { zoom: view.scale, zoomMode: view.mode, measured: false }
  let frame = null
  const listeners = new Set()

  const cancelFrame = () => {
    if (frame === null) return
    cancelAnimationFrame(frame)
    frame = null
  }
  const flush = () => {
    cancelFrame()
    if (snapshot === view) return
    const measured = view.mode !== DEFAULT_DIAGRAM_ZOOM_MODE || Boolean(view.fitSize)
    if (snapshot.scale !== view.scale || snapshot.mode !== view.mode || zoomState.measured !== measured) {
      zoomState = { zoom: view.scale, zoomMode: view.mode, measured }
    }
    snapshot = view
    listeners.forEach((notify) => notify())
  }

  return {
    getView: () => view,
    getSnapshot: () => snapshot,
    getZoomSnapshot: () => zoomState,
    subscribe(notify) {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    update(next, { defer = false } = {}) {
      view = typeof next === 'function' ? next(view) : next
      if (!defer) {
        flush()
        return
      }
      frame ??= requestAnimationFrame(() => {
        frame = null
        flush()
      })
    },
    discardPending() {
      cancelFrame()
      view = snapshot
    },
  }
}

export function businessChainLabelDetail(denseSections, scale) {
  const nodeHeight = CHAIN_DESIGN_NODE_SIZE.height * scale
  if (!denseSections || nodeHeight >= CHAIN_EDGE_LABEL_SIZE.height * 1.5) return 'full'
  return nodeHeight < CHAIN_EDGE_LABEL_SIZE.height ? 'structure' : 'inline'
}

// The scene is supplied by the parent and does not subscribe to the camera.
export const BusinessChainDesignViewport = forwardRef(({
  camera, viewportSize, panelVisible, surface, width, height, children, layoutRouteLabels, denseSections, readingHint, ...regionProps
}, ref) => {
  const view = useSyncExternalStore(camera.subscribe, camera.getSnapshot)
  const { x, y, scale, mode, bounds } = view
  const labelDetail = businessChainLabelDetail(denseSections, scale)
  // 滚动纸面沿用取景时测得的节点、泳道、连线和标注边界，包含负坐标。
  const { left, top, right, bottom } = bounds ?? { left: 0, top: 0, right: width, bottom: height }
  const padding = 10
  const extendPanel = panelVisible && mode !== DEFAULT_DIAGRAM_ZOOM_MODE
  const sheetWidth = ((extendPanel ? Math.max(width, right) : right) - left) * scale + padding * 2
  const sheetHeight = ((extendPanel ? Math.max(height, bottom) : bottom) - top) * scale + padding * 2
  const frame = mode === 'manual' ? view.manualSize : viewportSize
  const insetX = Math.max(0, (frame.width - sheetWidth) / 2)
  const insetY = mode === 'fit-width' ? 0 : Math.max(0, (frame.height - sheetHeight) / 2)
  const originX = insetX + padding - left * scale
  const originY = insetY + padding - top * scale

  useLayoutEffect(() => {
    layoutRouteLabels(surface.current)
  }, [surface, layoutRouteLabels])
  // 取景和历史记录用图纸原点相对视口的位置。普通滚动由浏览器处理。
  useLayoutEffect(() => {
    const area = ref.current
    if (!area.clientWidth || !area.clientHeight || camera.getView() !== view) return
    if (Math.abs(area.scrollLeft - (originX - x)) > 0.5) area.scrollLeft = originX - x
    if (Math.abs(area.scrollTop - (originY - y)) > 0.5) area.scrollTop = originY - y
    const actualX = originX - area.scrollLeft
    const actualY = originY - area.scrollTop
    if (Math.abs(actualX - x) > 0.5 || Math.abs(actualY - y) > 0.5) {
      camera.update({ ...view, x: actualX, y: actualY })
    }
  }, [ref, camera, view, originX, originY, x, y])
  const rememberScroll = ({ currentTarget: area }) => {
    if (!area.clientWidth || !area.clientHeight || camera.getView() !== view) return
    const nextX = originX - area.scrollLeft
    const nextY = originY - area.scrollTop
    if (Math.abs(nextX - x) <= 0.5 && Math.abs(nextY - y) <= 0.5) return
    camera.update({ ...view, x: nextX, y: nextY })
  }
  return (
    <>
      <div {...regionProps} ref={ref} data-diagram-grid="off" onScroll={rememberScroll}>
        {/* 资料栏缩窄视口后，左上留白仍属于图纸，否则右下端点会被裁掉。 */}
        <div className="erp-chain-design__sheet" style={{ width: sheetWidth + insetX, height: sheetHeight + insetY }}>
          <div
            ref={surface}
            className="erp-chain-design__surface"
            data-edge-label-detail={labelDetail}
            style={{ width, height, '--chain-view-scale': scale, transform: `translate(${originX}px, ${originY}px) scale(${scale})` }}
          >
            {children}
          </div>
        </div>
      </div>
      {labelDetail === 'structure' && (
        <span className="erp-chain-design__structure-hint">
          点链路名称查看明细，或放大查看连线条件
        </span>
      )}
      {readingHint && mode === 'fit-width' && <span className="erp-chain-design__structure-hint">在图内向下滚动查看后续步骤</span>}
    </>
  )
})
BusinessChainDesignViewport.displayName = 'BusinessChainDesignViewport'

export function BusinessChainDesignViewportControls({ ViewControls, camera, onZoom, onZoomChange, readingViewport, fullscreenControl, ...props }) {
  const { zoom, zoomMode, measured } = useSyncExternalStore(camera.subscribe, camera.getZoomSnapshot)
  useLayoutEffect(() => {
    if (measured) onZoomChange?.(zoom, zoomMode)
  }, [measured, onZoomChange, zoom, zoomMode])
  return (
    <ViewControls
      {...props}
      fullscreenControl={fullscreenControl}
      readingViewport={readingViewport}
      onZoom={onZoom}
      zoom={zoom}
      zoomMode={zoomMode}
      minZoom={BUSINESS_CHAIN_ZOOM.min}
      maxZoom={BUSINESS_CHAIN_ZOOM.max}
    />
  )
}
