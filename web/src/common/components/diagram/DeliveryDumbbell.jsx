import React from 'react'
import './documentTopology.css'

export default function DeliveryDumbbell({ original, current, pending }) {
  const delta = (Date.parse(current) - Date.parse(original)) / 86400000
  if (!Number.isFinite(delta) || delta === 0) return null
  const label = `${delta > 0 ? '延期' : '提前'} ${Math.abs(delta)} 天`
  const length = Math.min(48, Math.abs(delta) * 4)
  const radius = Math.min(5, (length - 1) / 2)
  const x = 54 + Math.sign(delta) * length
  return (
    <span className="erp-delivery-dumbbell" data-late={delta > 0} title={`原交期 ${original} → 现交期 ${current}`}>
      <svg width="108" height="16" role="img" aria-label={`原交期 ${original} → 现交期 ${current}，${label}`}>
        <line x1="54" x2={x} y1="8" y2="8" stroke="currentColor" strokeWidth="2" />
        <circle cx="54" cy="8" r={radius} fill="var(--erp-surface-bg)" stroke="currentColor" />
        <circle cx={x} cy="8" r={Math.min(3.5, radius)} fill="currentColor" />
      </svg>
      <span>{label}{pending && ' · 待审'}</span>
    </span>
  )
}
