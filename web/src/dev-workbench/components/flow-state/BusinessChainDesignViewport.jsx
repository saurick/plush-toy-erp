import React, { forwardRef, useLayoutEffect, useSyncExternalStore } from 'react'
import { CHAIN_DESIGN_NODE_SIZE, CHAIN_EDGE_LABEL_SIZE } from '../../config/devBusinessChainDesignView.mjs'
import { DEFAULT_DIAGRAM_ZOOM_MODE } from '@/common/components/diagram/mermaidViewport.mjs'

export const INITIAL_BUSINESS_CHAIN_VIEW = Object.freeze({ x: 0, y: 0, scale: 1, mode: DEFAULT_DIAGRAM_ZOOM_MODE })
export const BUSINESS_CHAIN_ZOOM = Object.freeze({ min: 0.05, max: 2 })

export function createBusinessChainViewport() {
  let view = INITIAL_BUSINESS_CHAIN_VIEW
  let snapshot = view
  let zoomState = { zoom: view.scale, zoomMode: view.mode }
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
    if (snapshot.scale !== view.scale || snapshot.mode !== view.mode || snapshot.fitSize !== view.fitSize) {
      zoomState = { zoom: view.scale, zoomMode: view.mode, fitSize: view.fitSize }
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
    flush,
    discardPending() {
      cancelFrame()
      view = snapshot
    },
  }
}

const panOffsets = {
  ArrowLeft: [40, 0],
  ArrowRight: [-40, 0],
  ArrowUp: [0, 40],
  ArrowDown: [0, -40],
}

export function businessChainLabelDetail(denseSections, scale) {
  const nodeHeight = CHAIN_DESIGN_NODE_SIZE.height * scale
  if (!denseSections || nodeHeight >= CHAIN_EDGE_LABEL_SIZE.height * 1.5) return 'full'
  return nodeHeight < CHAIN_EDGE_LABEL_SIZE.height ? 'structure' : 'inline'
}

// The scene is supplied by the parent and does not subscribe to the camera.
export const BusinessChainDesignViewport = forwardRef(({
  camera, panTarget, surface, width, height, children, style, layoutRouteLabels, denseSections, readingHint, ...regionProps
}, ref) => {
  const { x, y, scale, mode } = useSyncExternalStore(camera.subscribe, camera.getSnapshot)
  const labelDetail = businessChainLabelDetail(denseSections, scale)
  useLayoutEffect(() => {
    layoutRouteLabels(surface.current)
  }, [surface, layoutRouteLabels])
  return (
    <div
      {...regionProps}
      ref={ref}
      data-diagram-grid={labelDetail === 'structure' ? 'off' : undefined}
      style={{ ...style, '--erp-diagram-grid-scale': scale, '--erp-diagram-grid-position': `${x}px ${y}px` }}
    >
      <button
        ref={panTarget}
        type="button"
        className="erp-chain-design__pan-target"
        aria-label="平移画布，使用方向键移动视图"
        onKeyDown={(event) => {
          const offset = panOffsets[event.key]
          if (!offset) return
          event.preventDefault()
          camera.update((view) => ({ ...view, mode: 'manual', x: view.x + offset[0], y: view.y + offset[1] }))
        }}
      />
      <div
        ref={surface}
        className="erp-chain-design__surface"
        data-edge-label-detail={labelDetail}
        style={{ width, height, '--chain-view-scale': scale, transform: `translate(${x}px, ${y}px) scale(${scale})` }}
      >
        {children}
      </div>
      {labelDetail === 'structure' && (
        <span className="erp-chain-design__structure-hint">
          点链路名称查看明细，或放大查看连线条件
        </span>
      )}
      {readingHint && mode === 'fit-width' && <span className="erp-chain-design__structure-hint">在画布内向下滚动查看后续步骤</span>}
    </div>
  )
})
BusinessChainDesignViewport.displayName = 'BusinessChainDesignViewport'

export function BusinessChainDesignViewportControls({ ViewControls, camera, viewportSize, ...props }) {
  const { zoom, zoomMode, fitSize } = useSyncExternalStore(camera.subscribe, camera.getZoomSnapshot)
  // The inspector preserves the camera. Its old fit only applies at the original viewport size.
  const resized = fitSize && (fitSize.width !== viewportSize.width || fitSize.height !== viewportSize.height)
  const mode = zoomMode.startsWith('fit-') && resized ? 'manual' : zoomMode
  return <ViewControls {...props} zoom={zoom} zoomMode={mode} minZoom={BUSINESS_CHAIN_ZOOM.min} maxZoom={BUSINESS_CHAIN_ZOOM.max} />
}
