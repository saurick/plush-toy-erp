import React from 'react'
import './workSectionHeading.css'

export default function WorkSectionHeading({
  icon: Icon, title, as: Heading = 'h3', help, children, flat = false,
  className = '', headingRef, ...headingProps
}) {
  return (
    <div className={['workflow-task-section-heading', flat && 'workflow-task-section-heading--flat', className].filter(Boolean).join(' ')}>
      <div className="work-section-title">
        <Heading ref={headingRef} tabIndex={headingRef ? -1 : undefined} {...headingProps}>
          <Icon className="workflow-task-section-heading__icon" aria-hidden="true" />
          {title}
        </Heading>
        {help}
      </div>
      {children}
    </div>
  )
}
