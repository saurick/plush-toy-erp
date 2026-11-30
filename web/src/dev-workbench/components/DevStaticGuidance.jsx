import React from 'react'

export default function DevStaticGuidance({ title, hint, children }) {
  return (
    <section className="erp-dev-reading-section erp-dev-static-guidance">
      <h3>
        <span>{title}</span>
        {hint ? <small>{hint}</small> : null}
      </h3>
      <div className="erp-dev-static-guidance__content">{children}</div>
    </section>
  )
}
