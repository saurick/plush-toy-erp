import React, { useEffect } from 'react'
import MobileDetailHeader from './MobileDetailHeader.jsx'

export default function MobileSubPage({ title, backLabel, onBack, busy = false, children, detailRef }) {
  useEffect(() => {
    const handleKey = (event) => {
      if (!busy && event.key === 'Escape' && !event.defaultPrevented) onBack()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [busy, onBack])

  return (
    <section
      aria-label={title}
      className="mobile-subpage mobile-role-tasks-page mobile-role-tasks-page--detail erp-mobile-controls md:rounded-[28px] md:border md:border-slate-200 md:shadow-xl"
    >
      <MobileDetailHeader title={title} backLabel={backLabel} onBack={onBack} busy={busy} />
      <div className="mobile-role-tasks-page__detail-main" ref={detailRef}>
        {children}
      </div>
    </section>
  )
}
