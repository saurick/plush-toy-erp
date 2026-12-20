import React from 'react'
import { ArrowRightOutlined } from '@ant-design/icons'

export default function FlowQuantitySteps({ heading, note, items, activeId, onSelect }) {
  if (!items.length) return null
  return (
    <div className="erp-scene__quantities" role="group" aria-label={heading}>
      <strong>{heading}<span>{note}</span></strong>
      <div>
        {items.map(({ id, label, value, detail, target }, i) => (
          <React.Fragment key={id}>
            {i > 0 && <ArrowRightOutlined aria-hidden="true" />}
            <button
              type="button"
              className="erp-scene__pick"
              aria-label={[label, value, detail].filter(Boolean).join(' ')}
              aria-pressed={activeId == null ? undefined : activeId === id}
              onClick={() => onSelect(target)}
            >
              <b>{value}</b>
              {detail && <span>{detail}</span>}
              {label}
            </button>
          </React.Fragment>
        ))}
      </div>
    </div>
  )
}
