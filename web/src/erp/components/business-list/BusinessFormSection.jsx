import React, { useContext, useId } from 'react'
import BusinessFormSectionTitle from './BusinessFormSectionTitle.jsx'
import { BusinessFormSectionContext } from './BusinessFormSectionContext.js'

export default function BusinessFormSection({
  title,
  navigationTitle,
  showHeading = true,
  layout = 'fields',
  fieldLayout = 'grid',
  children,
  className = '',
  sectionRef,
}) {
  const id = useId()
  const navigation = useContext(BusinessFormSectionContext)
  const heading = (
    <BusinessFormSectionTitle id={`${id}-title`} tabIndex={-1}>
      {title}
    </BusinessFormSectionTitle>
  )
  const props = {
    id,
    ref: sectionRef,
    className: `erp-business-form-section ${className}`.trim(),
    role: navigation?.sectionMode ? 'tabpanel' : undefined,
    'aria-labelledby': navigation?.sectionMode ? `${id}-tab` : showHeading ? `${id}-title` : undefined,
    'aria-label': navigation?.sectionMode || showHeading ? undefined : title,
    tabIndex: -1,
    hidden: navigation?.sectionMode && navigation.activeSectionID !== id,
    'data-form-section': title,
    'data-form-navigation-title': navigationTitle,
    'data-heading': showHeading ? 'default' : 'inline',
    'data-current-form-section': navigation?.activeSectionID === id ? 'true' : undefined,
    onFocusCapture: () => navigation?.activateSection?.(id),
    onPointerDownCapture: () => navigation?.activateSection?.(id),
  }
  return (
    <section {...props}>
      {showHeading ? heading : null}
      <div className={`erp-business-form-section__${layout}`} data-field-layout={layout === 'fields' && fieldLayout !== 'grid' ? fieldLayout : undefined}>{children}</div>
    </section>
  )
}
