import React, { useLayoutEffect, useRef, useState } from 'react'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import { layoutDocumentGuideCallouts } from './documentGuideGeometry.mjs'
import './documentGuide.css'

export default function DocumentGuide({
  children,
  parts,
  figureRef,
  caption,
  summary,
  fill = false,
  fitLayout,
  onPartSelect,
}) {
  const detailsRef = useRef(null)
  const [offsets, setOffsets] = useState(null)
  useLayoutEffect(() => {
    if (!fitLayout) {
      setOffsets(null)
      return
    }
    const details = detailsRef.current
    const buttons = [...details.querySelectorAll('button')]
    const align = () => {
      const figure = details.previousElementSibling
      const paper = figure.querySelector('.erp-document-guide__annotations')
      if (!paper || details.offsetTop >= figure.offsetTop + figure.offsetHeight) {
        setOffsets(null)
        return
      }
      const markers = layoutDocumentGuideCallouts(fitLayout.regions, paper.clientHeight)
      const start = paper.getBoundingClientRect().top - figure.getBoundingClientRect().top
      let end = 0
      const positions = buttons.map((button, index) => {
        if (!markers[index]) return -1
        const { height } = button.getBoundingClientRect()
        const top = start + markers[index].markerY - height / 2
        const gap = top - end
        end = top + height
        return gap
      })
      // Narrow or short views use the normal reading order without overlapping labels.
      const fits = positions.every((gap, index) => gap >= (index ? 8 : 0)) && end <= figure.clientHeight
      setOffsets(fits ? positions : null)
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(details.previousElementSibling)
    buttons.forEach((button) => observer.observe(button))
    return () => observer.disconnect()
  }, [fitLayout, parts])
  const [selection, setSelection] = useState(() => new Map())
  const activeIndex = selection.get(parts) ?? 0
  const onSelect = (index) => {
    setSelection((previous) => new Map(previous).set(parts, index))
  }
  const selectMarker = (index) => {
    onSelect(index)
    const details = detailsRef.current
    if (fill) revealChildInScrollContainer(details, details.querySelectorAll('button')[index])
  }
  return (
    <div
      className={`erp-document-guide${fill ? ' erp-document-guide--fill' : ''}`}
    >
      <div
        className="erp-document-guide__body"
        style={fitLayout ? {
          '--guide-fit-width': `${Math.ceil(fitLayout.fitWidth)}px`,
        } : undefined}
      >
        <figure className="erp-document-guide__figure" ref={figureRef}>
          {children({ activeIndex, onSelect: selectMarker })}
          {caption && <figcaption>{caption}</figcaption>}
        </figure>
        <div className="erp-document-guide__details" ref={detailsRef} data-aligned={offsets ? '' : undefined}>
          {summary && <p className="erp-document-guide__summary">{summary}</p>}
          <ol className="erp-document-guide__parts">
            {parts.map((part, index) => (
              <li key={part.title} style={offsets ? { paddingTop: offsets[index] } : undefined}>
                <button
                  type="button"
                  className="erp-document-guide__part"
                  aria-pressed={activeIndex === index}
                  onClick={() => {
                    onSelect(index)
                    onPartSelect?.(index)
                  }}
                >
                  <span
                    className="erp-document-guide__number"
                    aria-hidden="true"
                  >
                    {index + 1}
                  </span>
                  <span className="erp-document-guide__description">
                    <span className="erp-document-guide__part-title">
                      {part.title}
                    </span>
                    <span className="erp-document-guide__part-description">
                      {part.description}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  )
}

export function DocumentGuideAnnotations({
  parts,
  regions,
  activeIndex,
  onSelect,
  previewIndex = activeIndex,
  previewMarker,
}) {
  const rootRef = useRef(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const node = rootRef.current
    const update = () => {
      const next = { width: node.clientWidth, height: node.clientHeight }
      setSize((previous) =>
        previous.width === next.width && previous.height === next.height
          ? previous
          : next
      )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const callouts = layoutDocumentGuideCallouts(regions, size.height)
  return (
    <div className="erp-document-guide__annotations" ref={rootRef}>
      <svg
        className="erp-document-guide__highlights"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {regions.flatMap((region, index) => {
          if (!region) return []
          return (region.fragments || [region]).map(
            (fragment, fragmentIndex) => (
              <rect
                key={`${parts[index].title}-${fragmentIndex}`}
                x={fragment.left}
                y={fragment.top}
                width={fragment.right - fragment.left}
                height={fragment.bottom - fragment.top}
                className={
                  previewIndex === index
                    ? 'erp-document-guide__highlight--active'
                    : undefined
                }
              />
            )
          )
        })}
      </svg>
      {callouts.map((item) => {
        if (!item) return null
        const { index, side, center, markerY } = item
        const part = parts[index]
        const railX = side === 'left' ? 44 : 8
        const markerX = side === 'left' ? 35 : 17
        const pointX =
          side === 'left'
            ? 52 + ((item.left + item.right) / 200) * size.width
            : ((item.left + item.right) / 200 - 1) * size.width
        return (
          <div
            className="erp-document-guide__callout"
            data-side={side}
            key={part.title}
          >
            <svg
              className="erp-document-guide__lines"
              viewBox={`0 0 52 ${size.height}`}
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {item.kind !== 'point' &&
                (item.fragments || [item]).map((fragment, fragmentIndex) => (
                  <line
                    key={fragmentIndex}
                    data-guide-range=""
                    x1={railX}
                    x2={railX}
                    y1={(fragment.top / 100) * size.height}
                    y2={(fragment.bottom / 100) * size.height}
                  />
                ))}
              <line
                data-guide-leader=""
                x1={item.kind === 'point' ? pointX : railX}
                y1={center}
                x2={markerX}
                y2={markerY}
              />
            </svg>
            <button
              {...previewMarker?.(index)}
              type="button"
              className="erp-document-guide__marker"
              style={{ top: markerY }}
              aria-label={`${index + 1} ${part.title}：${part.description}`}
              aria-pressed={activeIndex === index}
              data-guide-target={part.selector}
              data-guide-separate-targets={part.separateTargets || undefined}
              data-guide-part={index + 1}
              onClick={() => onSelect(index)}
            >
              <span className="erp-document-guide__number" aria-hidden="true">
                {index + 1}
              </span>
            </button>
          </div>
        )
      })}
    </div>
  )
}
