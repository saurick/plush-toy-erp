import React from 'react'
import './mobileNavigationBadge.css'

export default function MobileNavigationIcon({ Icon, count }) {
  const showCount = Number.isSafeInteger(count) && count > 0
  return (
    <span className="mobile-navigation-icon" aria-hidden="true">
      <Icon />
      {showCount && (
        <span
          className="mobile-navigation-badge"
          data-testid="mobile-nav-todo-count"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </span>
  )
}
