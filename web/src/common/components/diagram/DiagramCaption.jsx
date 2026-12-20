import { useLayoutEffect, useRef } from 'react'
import { centerSvgCaption } from './diagramBounds.mjs'

export default function DiagramCaption({ x, y, children, ...props }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const label = ref.current
    const center = () => centerSvgCaption(label, x, y)
    center()
    const { fonts } = label.ownerDocument
    fonts.addEventListener('loadingdone', center)
    return () => fonts.removeEventListener('loadingdone', center)
  }, [x, y, children])
  return (
    <text {...props} ref={ref} x={x} y={y} textAnchor="middle" dominantBaseline="central" textRendering="geometricPrecision">
      {children}
    </text>
  )
}
