import React from 'react'
import { createRoot } from 'react-dom/client'
import { measureDiagramFit } from './diagramFitMeasurements.mjs'
import { readDrawing } from './diagramMeasurements.mjs'
import { DiagramViewer } from '../../src/common/components/diagram/DiagramViewer.jsx'
import { DiagramPresentationContext } from '../../src/common/components/diagram/DiagramPresentationContext.mjs'

// Mount the production renderer in the isolated browser test, without adding
// a route, persistent state or a second copy of the drawing implementation.
export async function renderBatch(items) {
  const host = document.createElement('div')
  host.style.cssText = 'position:absolute;left:0;top:0;width:1200px;background:white;z-index:1'
  document.body.append(host)
  const root = createRoot(host)
  const pending = new Set(items.map((item) => item.key))
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error([...pending].join(','))), 45000)
      const rendered = (key, state) => {
        if (state !== 'rendered' && state !== 'error') return
        pending.delete(key)
        if (!pending.size) {
          clearTimeout(timer)
          resolve()
        }
      }
      const diagrams = items.map(({ key, props }) => {
        const viewer = React.createElement(DiagramViewer, { ...props, onStatusChange: (status) => rendered(key, status) })
        return React.createElement('div', { key, 'data-geometry-case': key }, viewer)
      })
      root.render(React.createElement(DiagramPresentationContext.Provider, { value: 'workbench' }, diagrams))
    })
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return [...host.children].map((element) => ({
      ...readDrawing(element, element.dataset.geometryCase),
      fit: measureDiagramFit(element),
    }))
  } finally {
    root.unmount()
    host.remove()
  }
}
