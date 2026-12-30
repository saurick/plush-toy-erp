import { useEffect, useState } from 'react'
import { smallestDiagramFont } from './diagramBounds.mjs'
import { DIAGRAM_READING_MODE, enlargedReadingZoom } from './mermaidViewport.mjs'

// 首帧、图纸重排以及弹窗入场结束都要实测。仅监听尺寸无法发现透明弹窗变为可见。
export function useDiagramFont(canvasRef, drawing, enabled, requested, fullscreen, enlarge = false) {
  const [font, setFont] = useState(null)
  const zoom = enlarge ? enlargedReadingZoom(requested, font) : requested
  // 工具栏可能先于同级画布挂载，等本次提交的 ref 全部绑定后再测量。
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !enabled) return undefined
    const dialog = canvas.closest('[role="dialog"]')
    const measure = () => {
      if (dialog?.getAnimations().some((animation) => animation.playState === 'running')) return
      const size = smallestDiagramFont(canvas)
      if (Number.isFinite(size) && zoom > 0) setFont(size / zoom)
    }
    const afterMotion = (event) => {
      if (event.target === dialog) measure()
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(canvas)
    dialog?.addEventListener('animationend', afterMotion)
    dialog?.addEventListener('transitionend', afterMotion)
    return () => {
      observer.disconnect()
      dialog?.removeEventListener('animationend', afterMotion)
      dialog?.removeEventListener('transitionend', afterMotion)
    }
  }, [canvasRef, drawing, enabled, zoom, fullscreen])
  return { zoom, font }
}

export default function useDiagramReadingZoom(mode, requested, canvas, drawing, fullscreen) {
  const enlarge = mode === DIAGRAM_READING_MODE
  return useDiagramFont(canvas, drawing, enlarge, requested, fullscreen, enlarge).zoom
}
