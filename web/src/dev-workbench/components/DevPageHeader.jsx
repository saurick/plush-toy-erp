import React from 'react'
import { DevPageHeaderNavigation, useDevWorkspaceNavigation } from './DevPageNav.jsx'
import DevWorkspaceSearch from './DevWorkspaceSearch.jsx'
import { DevWorkbenchJourneyBar } from './DevWorkbenchJourney.jsx'
import { DevReadingReturn } from './DevReadingNavigation.jsx'

export default function DevPageHeader({
  title,
  navigation,
  primaryNavigation = false,
  onWorkspaceViewChange,
  workspaceNavigationDisabled = false,
  tools,
  context,
  children,
  className = '',
  ...props
}) {
  const workspace = useDevWorkspaceNavigation()
  const showSearch = Boolean(workspace && title)
  return (
    <header {...props} className={`erp-dev-page-header ${className}`.trim()}>
      <div className="erp-dev-page-header__title">{title}</div>
      <DevPageHeaderNavigation primaryNavigation={primaryNavigation} onViewChange={onWorkspaceViewChange} disabled={workspaceNavigationDisabled}>
        {navigation}
      </DevPageHeaderNavigation>
      {children}
      {workspace ? <DevReadingReturn sharedHeader /> : null}
      {tools || showSearch ? (
        <div className="erp-dev-page-header__tools erp-dev-workbench-tools">
          {tools}
          {showSearch ? <DevWorkspaceSearch compact={Boolean(tools || context || children)} /> : null}
        </div>
      ) : null}
      {context ? (
        <div className="erp-dev-page-header__context">{context}</div>
      ) : null}
      {title ? <DevWorkbenchJourneyBar /> : null}
    </header>
  )
}
