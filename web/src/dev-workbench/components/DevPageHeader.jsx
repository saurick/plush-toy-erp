import React from 'react'
import { DevPageHeaderNavigation, useDevWorkspaceNavigation } from './DevPageNav.jsx'
import DevWorkspaceSearch from './DevWorkspaceSearch.jsx'
import { DevWorkbenchJourneyBar } from './DevWorkbenchJourney.jsx'
import { DevReadingReturn } from './DevReadingNavigation.jsx'
import { DEV_WORKBENCH_AREA_KEYS } from '../config/devRoutes.mjs'

export default function DevPageHeader({
  title,
  navigation,
  primaryNavigation = false,
  onWorkspaceViewChange,
  workspaceViewLocation,
  workspaceNavigationDisabled = false,
  workspaceSearchButtonOnly = false,
  showSharedReadingReturn = true,
  hideSharedReadingReturnButton = false,
  tools,
  context,
  children,
  className = '',
  ...props
}) {
  const workspace = useDevWorkspaceNavigation()
  const showSearch = Boolean(workspace && title)
  const areaKey = workspace?.currentTool?.tool.areaKey
  const businessTool = Boolean(title && areaKey === DEV_WORKBENCH_AREA_KEYS.productEngineering)
  const qualityTool = Boolean(title && areaKey === DEV_WORKBENCH_AREA_KEYS.quality)
  return (
    <header
      {...props}
      className={`erp-dev-page-header ${className}`.trim()}
      data-business-tool-header={businessTool || undefined}
      data-quality-tool-header={qualityTool || undefined}
    >
      <div className="erp-dev-page-header__title">{title}</div>
      <DevPageHeaderNavigation
        primaryNavigation={primaryNavigation}
        onViewChange={onWorkspaceViewChange}
        viewLocation={workspaceViewLocation}
        disabled={workspaceNavigationDisabled}
      >
        {navigation}
      </DevPageHeaderNavigation>
      {children}
      {workspace && showSharedReadingReturn ? <DevReadingReturn sharedHeader hideButton={hideSharedReadingReturnButton} /> : null}
      {tools || showSearch ? (
        <div className="erp-dev-page-header__tools erp-dev-workbench-tools">
          {tools}
          {showSearch ? (
            <DevWorkspaceSearch
              compact={!businessTool && !qualityTool && Boolean(tools || context || children)}
              buttonOnly={workspaceSearchButtonOnly}
            />
          ) : null}
        </div>
      ) : null}
      {context ? (
        <div className="erp-dev-page-header__context">{context}</div>
      ) : null}
      {title ? <DevWorkbenchJourneyBar /> : null}
    </header>
  )
}
