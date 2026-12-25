import React, { useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Dropdown, Space } from 'antd'
import { DownOutlined, ExportOutlined, FileSearchOutlined, GitlabOutlined, ReloadOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { GITLAB_DELIVERY_BASE_URL, GITLAB_DELIVERY_PROJECT } from '../../../../scripts/lib/gitlab-project.mjs'
import { DevPageHeaderNavigation, useDevWorkspaceNavigation } from './DevPageNav.jsx'
import DevWorkspaceSearch from './DevWorkspaceSearch.jsx'
import { DevReadingReturn, DevRouteAction } from './DevReadingNavigation.jsx'
import { DEV_DEVELOPMENT_RESOURCES_ROUTE, DEV_TESTING_ROUTE, DEV_WORKBENCH_AREA_KEYS } from '../config/devRoutes.mjs'
import { useDevTestingMobileNavigation } from './DevTestingMobileNavigation.jsx'

const gitlabProject = `${GITLAB_DELIVERY_BASE_URL}/${GITLAB_DELIVERY_PROJECT}/-/`

function gitlabLink(path, label) {
  return {
    key: path,
    // 菜单初次打开时焦点在菜单项上，方向键移动时则在链接上。统一让 Enter 激活原生链接。
    onFocus: ({ currentTarget, target }) => {
      if (target === currentTarget) currentTarget.querySelector('a').focus()
    },
    label: (
      <a href={gitlabProject + path} target="_blank" rel="noopener noreferrer">
        <Space size={16}>{label}<ExportOutlined aria-hidden="true" /></Space>
      </a>
    ),
  }
}

const gitlabMenu = {
  'aria-label': 'GitLab 快捷入口',
  items: [
    gitlabLink('commits/main', '提交记录'),
    gitlabLink('jobs', '作业列表'),
    gitlabLink('tree/main', '代码仓库'),
    { type: 'divider' },
    gitlabLink('releases', '发布版本'),
    gitlabLink('environments', '部署环境'),
    gitlabLink('packages', '制品仓库'),
  ],
}

function GitlabShortcuts() {
  const [open, setOpen] = useState(false)
  return (
    <Space.Compact role="group" aria-label="GitLab">
      <Button
        href={`${gitlabProject}pipelines?ref=main`}
        target="_blank"
        rel="noopener noreferrer"
        icon={<GitlabOutlined aria-hidden="true" />}
        aria-label="GitLab 流水线"
        title="在新标签页查看 GitLab 主分支流水线"
      >
        <span className="erp-dev-page-header__gitlab-text">GitLab<span className="erp-dev-page-header__pipeline-label"> 流水线</span></span>
      </Button>
      <Dropdown trigger={['click']} placement="bottomRight" menu={gitlabMenu} open={open} onOpenChange={setOpen} autoFocus destroyOnHidden>
        <Button icon={<DownOutlined aria-hidden="true" />} aria-label="更多 GitLab 入口" aria-haspopup="menu" aria-expanded={open} />
      </Dropdown>
    </Space.Compact>
  )
}

function ToolMenu() {
  const { menuTrigger, menuPanel } = useDevTestingMobileNavigation()
  return <>{menuTrigger}{menuPanel}</>
}

// 读取状态和回调留在数据所属视图。面板内的同一份报告只更新面板，不占用背后页面的刷新入口。
export function DevPageRefresh({ label, loading = false, disabled = false, onClick, local = false }) {
  const workspace = useDevWorkspaceNavigation()
  const RefreshButton = local ? ToolbarButton : Button
  const button = (
    <RefreshButton
      aria-label={label}
      data-page-refresh={local ? undefined : ''}
      title={label}
      icon={<ReloadOutlined aria-hidden="true" />}
      loading={loading}
      disabled={disabled}
      onClick={onClick}
    >
      {local ? label : null}
    </RefreshButton>
  )
  if (local || !workspace || workspace.reading) return button
  return workspace.refreshTarget && !workspace.routePending ? createPortal(button, workspace.refreshTarget) : null
}

export default function DevPageHeader({
  title,
  navigation,
  primaryNavigation = false,
  onWorkspaceViewChange,
  workspaceViewLocation,
  workspaceNavigationDisabled = false,
  showSharedReadingReturn = true,
  context,
  children,
  className = '',
  ...props
}) {
  const workspace = useDevWorkspaceNavigation()
  const action = workspace?.currentTool?.tool.views.find((view) => view.headerAction)
  if (workspace?.reading) return null
  const showSearch = Boolean(workspace && title)
  const areaKey = workspace?.currentTool?.tool.areaKey
  const businessTool = Boolean(title && areaKey === DEV_WORKBENCH_AREA_KEYS.productEngineering)
  const qualityTool = Boolean(title && areaKey === DEV_WORKBENCH_AREA_KEYS.quality)
  // 报告页和资源目录已有各自的窄屏导航。
  const toolMenu = title && (
    businessTool ||
    (areaKey === DEV_WORKBENCH_AREA_KEYS.delivery && workspace.routedPathname !== DEV_TESTING_ROUTE) ||
    (areaKey === DEV_WORKBENCH_AREA_KEYS.developmentResources && workspace.routedPathname !== DEV_DEVELOPMENT_RESOURCES_ROUTE)
  )
  return (
    <header
      data-workbench-area="title"
      {...props}
      className={`erp-dev-page-header ${className}`.trim()}
      data-business-tool-header={businessTool || undefined}
      data-quality-tool-header={qualityTool || undefined}
    >
      <div className="erp-dev-page-header__title" data-tool-menu={toolMenu || undefined}>
        {toolMenu ? <ToolMenu /> : null}
        {title}
      </div>
      <DevPageHeaderNavigation
        primaryNavigation={primaryNavigation}
        onViewChange={onWorkspaceViewChange}
        viewLocation={workspaceViewLocation}
        disabled={workspaceNavigationDisabled}
      >
        {navigation}
      </DevPageHeaderNavigation>
      {showSearch && action && workspace.currentTool.primaryView !== action ? (
        <DevRouteAction
          to={action.route + action.search}
          state={{ reportReturn: workspace.location.pathname + workspace.location.search }}
        >
          <FileSearchOutlined aria-hidden="true" /> {action.headerAction}
        </DevRouteAction>
      ) : null}
      {children}
      {workspace && showSharedReadingReturn ? <DevReadingReturn sharedHeader /> : null}
      {showSearch ? (
        <div className="erp-dev-page-header__tools erp-dev-workbench-tools" ref={workspace.setRefreshTarget}>
          <GitlabShortcuts />
          <DevWorkspaceSearch />
        </div>
      ) : null}
      {context ? (
        <div className="erp-dev-page-header__context">{context}</div>
      ) : null}
    </header>
  )
}
