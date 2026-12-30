import React, { useId, useLayoutEffect, useRef } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { designSourceSearch } from '../config/devUIDesignReading.mjs'
import '../styles/dev-ui-design-callouts.css'

export default function DevUIDesignCallouts({ points, children, selectWholeRegion = false, renderLinks }) {
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const root = useRef(null)
  const pendingTarget = useRef(null)
  const descriptionId = useId()
  const active = points.find(({ key }) => key === params.get('point')) || points[0]

  const locate = ({ destination, focus }) => {
    const target = root.current?.querySelector(destination)
    if (focus) {
      const control = target?.matches('[data-guide-region]') ? target.querySelector('button') : target
      control?.focus({ preventScroll: true })
    }
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  useLayoutEffect(() => {
    if (pendingTarget.current) {
      locate(pendingTarget.current)
      pendingTarget.current = null
    }
  }, [active.key])

  const select = (key, destination, focus = false) => {
    if (active.key === key) {
      locate({ destination, focus })
      return
    }
    pendingTarget.current = { destination, focus }
    const next = new URLSearchParams(designSourceSearch(location))
    if (key === points[0].key) next.delete('point')
    else next.set('point', key)
    setParams(next, { preventScrollReset: true })
  }

  const point = (key, content) => {
    const index = points.findIndex((item) => item.key === key)
    const { title } = points[index]
    const selected = active.key === key
    return (
      <div className="erp-design-callouts__region" data-guide-region={key} data-active={selected} data-select-region={selectWholeRegion || undefined}>
        <button
          type="button"
          className="erp-design-callouts__marker"
          aria-label={`图解 ${index + 1}：${title}`}
          aria-pressed={selected}
          aria-controls={descriptionId}
          onClick={(event) => select(key, '[data-guide-explanation]', Boolean(renderLinks) && event.detail === 0)}
        >
          <span aria-hidden="true">{index + 1}</span>
        </button>
        <div className="erp-design-callouts__target">{content}</div>
      </div>
    )
  }

  return (
    <div className="erp-design-callouts" ref={root}>
      <div className="erp-design-callouts__layout" data-full-scene={selectWholeRegion || undefined}>
        <div className="erp-design-callouts__scene">{children(point)}</div>
        <aside className="erp-design-callouts__notes" aria-label="图解要点">
          {renderLinks ? (
            <div data-guide-explanation="" tabIndex={-1}>
              <h3>{active.title}的放置理由</h3>
              <p id={descriptionId} role="status">{active.description}</p>
              {renderLinks(active)}
            </div>
          ) : <h3>图解要点</h3>}
          <ol>
            {points.map(({ key, title }, index) => (
              <li key={key}>
                <button
                  type="button"
                  className="erp-design-callouts__note"
                  aria-label={`${index + 1} ${title}`}
                  aria-pressed={active.key === key}
                  aria-controls={descriptionId}
                  onClick={(event) => select(key, `[data-guide-region="${key}"]`, Boolean(renderLinks) && event.detail === 0)}
                >
                  <span aria-hidden="true">{index + 1}</span>
                  {title}
                </button>
              </li>
            ))}
          </ol>
          {!renderLinks && <p id={descriptionId} data-guide-explanation="" role="status">{active.description}</p>}
        </aside>
      </div>
    </div>
  )
}
