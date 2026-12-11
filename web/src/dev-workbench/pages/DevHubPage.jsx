import React, { useMemo, useState } from 'react'
import { Button, Typography } from 'antd'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import SearchInput from '@/common/components/SearchInput'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import DevTaskNav from '../components/DevTaskNav.jsx'
import DevTimestamp from '../components/DevTimestamp.jsx'
import DevToolTable from '../components/DevToolTable.jsx'
import { DevWorkbenchJourneyCards } from '../components/DevWorkbenchJourney.jsx'
import {
  DEV_HUB_PINNED_STORAGE_KEY,
  buildDevHubPinnedItems,
  filterDevHubItems,
  normalizeDevHubPinnedRoutes,
  toggleDevHubPinnedRoute,
} from '../config/devHub.mjs'
import { DEV_WORKSPACE_NAV_ITEMS, devFlowExplorerChainURL } from '../config/devRoutes.mjs'
import { DEV_WORKSPACE_TOOLS, resolveDevWorkspaceTool } from '../config/devWorkspaceTools.mjs'
import { DEV_WORKBENCH_GUIDE } from '../config/devWorkbenchFlow.mjs'
import { readDevWorkbenchRecent } from '../config/devWorkbenchRecent.mjs'

const { Text, Title } = Typography

const HOME_VIEWS = DEV_WORKSPACE_TOOLS.find(({ key }) => key === 'overview').views.map(({ label, search }) => ({
  value: new URLSearchParams(search).get('view') || 'tasks',
  label,
}))
const CATALOG_VIEWS = [
  { value: 'business', label: '业务工具', areas: ['product-engineering'] },
  { value: 'research', label: '研发资源', areas: ['development-resources', 'quality'] },
  { value: 'delivery', label: '交付工具', areas: ['delivery'] },
]
const PIN_FILTERS = [
  { value: 'all', label: '全部工具' },
  { value: 'pinned', label: '仅看置顶' },
]
const WORKSPACE_TOOLS = DEV_WORKSPACE_TOOLS.filter(({ key }) => key !== 'overview').map((tool) => ({
  ...tool,
  searchKeywords: [...tool.views, ...tool.subviews].map(({ label }) => label),
}))

function readPinnedRoutes() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(DEV_HUB_PINNED_STORAGE_KEY) || '[]')
    if (!Array.isArray(saved)) return []
    const routes = saved.flatMap((value) => {
      if (typeof value !== 'string' || !value.startsWith('/__dev')) return []
      const url = new URL(value, window.location.origin)
      const tool = resolveDevWorkspaceTool(url.pathname, url.search, url.hash)?.tool
      return tool ? [tool.route + tool.search] : []
    })
    return normalizeDevHubPinnedRoutes(routes, WORKSPACE_TOOLS)
  } catch {
    return []
  }
}

function RecentWorkbenchViews() {
  const entries = readDevWorkbenchRecent()
  return entries.length ? (
    <div className="erp-dev-tool-table-wrap">
      <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="最近打开的工作台视图">
        <thead><tr><th scope="col">工具</th><th scope="col">打开的视图</th><th scope="col">时间</th></tr></thead>
        <tbody>
          {entries.map(({ tool, view, at, destination }) => (
            <tr key={destination}>
              <th scope="row">{tool.label}</th>
              <td><Link to={destination}>{view.label}</Link></td>
              <td><DevTimestamp value={new Date(at).toISOString()} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : <Empty description="还没有浏览记录。打开工作台工具后，这里会保留最近查看的视图。" />
}

function WorkbenchGuide() {
  return (
    <div className="erp-dev-tool-table-wrap">
      <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="开发工具使用指南">
        <thead><tr><th scope="col">任务</th><th scope="col">检查重点</th><th scope="col">工具入口</th></tr></thead>
        <tbody>
          {DEV_WORKBENCH_GUIDE.map((step) => (
            <tr key={step.value}>
              <th scope="row">{step.label}</th>
              <td>{step.completion}</td>
              <td><Link to={step.route}>{step.action}</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function DevHubPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { state } = useLocation()
  const requestedView = searchParams.get('view')
  const catalog = searchParams.get('catalog') || requestedView
  const requestedGroup = searchParams.get('group')
  const catalogView = CATALOG_VIEWS.find(({ value }) => value === catalog) ||
    CATALOG_VIEWS.find(({ areas }) => areas.includes(requestedGroup)) || CATALOG_VIEWS[0]
  const activeView = HOME_VIEWS.find(({ value }) => value === requestedView)?.value ||
    (catalog || searchParams.has('q') || searchParams.has('group') ? 'tools' : 'tasks')
  const onlyPinned = searchParams.get('pinned') === '1' || catalog === 'pinned'
  const keyword = searchParams.get('q') || ''
  const group = catalogView.areas.includes(requestedGroup) ? requestedGroup : 'all'
  const groupOptions = [
    { value: 'all', label: '全部' },
    ...DEV_WORKSPACE_NAV_ITEMS.filter(({ key }) => catalogView.areas.includes(key)).map(({ key, label }) => ({ value: key, label })),
  ]
  const [pinnedRoutes, setPinnedRoutes] = useState(readPinnedRoutes)
  const lastPosition = readDevWorkbenchRecent()[0]
  const items = useMemo(() => {
    const source = onlyPinned ? buildDevHubPinnedItems(WORKSPACE_TOOLS, pinnedRoutes) : WORKSPACE_TOOLS
    return filterDevHubItems(source, { keyword }).filter(({ areaKey }) =>
      catalogView.areas.includes(areaKey) && (group === 'all' || areaKey === group)
    )
  }, [catalogView, group, keyword, onlyPinned, pinnedRoutes])
  const selectView = (value) => {
    const next = new URLSearchParams(searchParams)
    next.set('view', value)
    next.set('catalog', catalog === 'path' ? 'path' : catalogView.value)
    if (onlyPinned) next.set('pinned', '1')
    setSearchParams(next)
  }
  const selectParam = (key, value, replace = false) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key === 'catalog') {
      next.set('view', 'tools')
      next.delete('group')
    }
    if (key === 'pinned' && catalog === 'pinned') next.set('catalog', catalogView.value)
    setSearchParams(next, { replace })
  }
  const handleTogglePinned = (route) => {
    const next = toggleDevHubPinnedRoute(route, pinnedRoutes, WORKSPACE_TOOLS)
    setPinnedRoutes(next)
    try {
      window.localStorage.setItem(DEV_HUB_PINNED_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // This view can still keep pins until the page is closed.
    }
  }
  const resetFilters = () => {
    const next = new URLSearchParams(searchParams)
    next.delete('q')
    next.delete('group')
    setSearchParams(next, { replace: true })
  }

  if (activeView === 'tools' && catalog === 'map') {
    const chain = searchParams.get('chain')
    return <Navigate replace state={state} to={devFlowExplorerChainURL(chain || 'all')} />
  }

  return (
    <div className="erp-dev-hub-page erp-dev-hub-page--index erp-dev-overview-page erp-dev-workspace-page erp-dev-tool-page">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-hub-header"
        title={<Title level={1} className="erp-dev-hub-title">工作总览</Title>}
        primaryNavigation
        navigation={
          <DevTaskNav
            className="erp-dev-overview-view-tabs"
            ariaLabel="工作总览视图"
            idPrefix="dev-overview"
            compact
            level="primary"
            items={HOME_VIEWS}
            value={activeView}
            onChange={(value) => { if (value !== activeView) selectView(value) }}
          />
        }
      />
      <main className="erp-dev-hub-shell">
        <section id="dev-overview-panel-tasks" role="tabpanel" aria-labelledby="dev-overview-tab-tasks" hidden={activeView !== 'tasks'}>
          {activeView === 'tasks' ? (
            <>
              <DevWorkbenchJourneyCards />
              {lastPosition ? (
                <nav className="erp-dev-overview-start-tools" aria-label="继续上次位置">
                  <Text type="secondary">继续上次位置</Text>
                  <Link className="erp-dev-reading-link" to={lastPosition.destination}>{lastPosition.tool.label} · {lastPosition.view.label}</Link>
                </nav>
              ) : null}
            </>
          ) : null}
        </section>
        <section className="erp-dev-overview-library" id="dev-overview-panel-tools" role="tabpanel" aria-labelledby="dev-overview-tab-tools" hidden={activeView !== 'tools'}>
          <div className="erp-dev-overview-library__subnav">
            <DevTaskNav
              ariaLabel="工具目录内容"
              idPrefix="dev-overview-catalog"
              compact
              items={CATALOG_VIEWS}
              value={catalogView.value}
              onChange={(value) => { if (value !== catalogView.value) selectParam('catalog', value) }}
            />
          </div>
          {activeView === 'tools' ? (
            <section id={`dev-overview-catalog-panel-${catalogView.value}`} role="tabpanel" aria-labelledby={`dev-overview-catalog-tab-${catalogView.value}`}>
              <div className="erp-dev-overview-library__toolbar">
                <SearchInput allowClear aria-label="搜索开发工具" placeholder="搜索工具名称或用途" value={keyword} onSearch={(value) => selectParam('q', value, true)} />
                {catalogView.areas.length > 1 ? (
                  <FilterChipGroup label="工具分组" aria-label="开发工具分组" value={group} options={groupOptions} onChange={(value) => selectParam('group', value === 'all' ? '' : value, true)} />
                ) : null}
                <FilterChipGroup label="工具范围" aria-label="工具范围" value={onlyPinned ? 'pinned' : 'all'} options={PIN_FILTERS} onChange={(value) => selectParam('pinned', value === 'pinned' ? '1' : '', true)} />
                <Button disabled={!keyword && group === 'all'} onClick={resetFilters}>清除筛选</Button>
                <Text type="secondary" className="erp-dev-overview-library__count" aria-live="polite">{items.length} 个工具</Text>
              </div>
              <DevToolTable
                ariaLabel={catalogView.label}
                items={items}
                showGroup={catalogView.areas.length > 1 && group === 'all'}
                pinnedRoutes={pinnedRoutes}
                onTogglePinned={handleTogglePinned}
                onReset={keyword || group !== 'all' ? resetFilters : undefined}
                emptyDescription={onlyPinned && !keyword && group === 'all' ? '在全部工具中点击图钉即可添加常用工具。' : undefined}
              />
              <details open={catalog === 'path' || undefined} className="erp-dev-overview-guide-intro">
                <summary>使用指南</summary>
                <WorkbenchGuide />
              </details>
            </section>
          ) : null}
        </section>
        <section className="erp-dev-overview-library" id="dev-overview-panel-recent" role="tabpanel" aria-labelledby="dev-overview-tab-recent" hidden={activeView !== 'recent'}>
          {activeView === 'recent' ? <RecentWorkbenchViews /> : null}
        </section>
      </main>
    </div>
  )
}
