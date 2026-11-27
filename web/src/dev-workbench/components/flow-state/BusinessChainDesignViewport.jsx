import React, { forwardRef, useLayoutEffect, useSyncExternalStore } from 'react'
import DiagramViewControls from '@/common/components/diagram/DiagramViewControls.jsx'

export const INITIAL_BUSINESS_CHAIN_VIEW = Object.freeze({ x: 0, y: 0, scale: 1, mode: 'fit-all' })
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
    if (snapshot.scale !== view.scale || snapshot.mode !== view.mode) {
      zoomState = { zoom: view.scale, zoomMode: view.mode }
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

// The scene is supplied by the parent and does not subscribe to the camera.
export const BusinessChainDesignViewport = forwardRef(({
  camera, panTarget, surface, width, height, children, style, layoutRouteLabels, hasOutlets, ...regionProps
}, ref) => {
  const { x, y, scale } = useSyncExternalStore(camera.subscribe, camera.getSnapshot)
  const labelScale = hasOutlets ? scale : 1
  useLayoutEffect(() => {
    layoutRouteLabels(surface.current)
  }, [surface, layoutRouteLabels, labelScale])
  return (
    <div
      {...regionProps}
      ref={ref}
      style={{ ...style, backgroundSize: `${20 * scale}px ${20 * scale}px`, backgroundPosition: `${x}px ${y}px` }}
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
        style={{ width, height, '--chain-view-scale': scale, transform: `translate(${x}px, ${y}px) scale(${scale})` }}
      >
        {children}
      </div>
    </div>
  )
})
BusinessChainDesignViewport.displayName = 'BusinessChainDesignViewport'

export function BusinessChainDesignViewportControls({ camera, ...props }) {
  const zoom = useSyncExternalStore(camera.subscribe, camera.getZoomSnapshot)
  return <DiagramViewControls {...props} {...zoom} minZoom={BUSINESS_CHAIN_ZOOM.min} maxZoom={BUSINESS_CHAIN_ZOOM.max} />
}
