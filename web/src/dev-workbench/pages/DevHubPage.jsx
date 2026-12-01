import React, { lazy, Suspense, useMemo, useState } from 'react'
import { Button, Typography } from 'antd'
import { Link, useSearchParams } from 'react-router-dom'
import SearchInput from '@/common/components/SearchInput'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import DevTaskNav from '../components/DevTaskNav.jsx'
import DevToolTable from '../components/DevToolTable.jsx'
import {
  DEV_HUB_ITEMS,
  DEV_HUB_PINNED_STORAGE_KEY,
  buildDevHubPinnedItems,
  filterDevHubItems,
  normalizeDevHubPinnedRoutes,
  toggleDevHubPinnedRoute,
} from '../config/devHub.mjs'
import { DEV_WORKSPACE_NAV_ITEMS } from '../config/devRoutes.mjs'
import { DEV_LEGACY_WORKSPACE_ENTRIES, DEV_WORKSPACE_TOOLS, resolveDevLegacyWorkspaceAddress } from '../config/devWorkspaceTools.mjs'
import { DEV_WORKBENCH_GUIDE } from '../config/devWorkbenchFlow.mjs'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'

const { Text, Title } = Typography
const DevHubBusinessMap = lazy(() => import('../components/DevHubBusinessMap.jsx'))
const VIEW_ITEMS = [
  { value: 'map', label: '业务地图' },
  { value: 'tools', label: '全部工具' },
  { value: 'legacy', label: '查找旧入口' },
  { value: 'pinned', label: '常用工具' },
  { value: 'path', label: '使用指南' },
]
const GROUP_OPTIONS = [
  { value: 'all', label: '全部领域' },
  ...DEV_WORKSPACE_NAV_ITEMS.filter((item) => item.key !== 'overview').map(
    (item) => ({ value: item.key, label: item.label })
  ),
]
const WORKSPACE_TOOLS = DEV_WORKSPACE_TOOLS.map((item) => {
  const legacyEntries = DEV_LEGACY_WORKSPACE_ENTRIES.filter((entry) => entry.description === item.label)
  return {
    ...item,
    searchKeywords: legacyEntries.flatMap((entry) => [
      entry.label,
      entry.route + entry.search,
      DEV_HUB_ITEMS.find(({ key }) => entry.key === key)?.title,
      ...(DEV_HUB_ITEMS.find(({ key }) => entry.key === key)?.searchKeywords || []),
    ]),
  }
})
const PINNABLE_TOOLS = [...DEV_HUB_ITEMS, ...WORKSPACE_TOOLS]

function readPinnedRoutes() {
  try {
    return normalizeDevHubPinnedRoutes(
      JSON.parse(
        window.localStorage?.getItem(DEV_HUB_PINNED_STORAGE_KEY) || '[]'
      ),
      PINNABLE_TOOLS
    )
  } catch {
    return []
  }
}

export default function DevHubPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const activeView = VIEW_ITEMS.some(
    (item) => item.value === searchParams.get('view')
  )
    ? searchParams.get('view')
    : searchParams.has('q') || searchParams.has('group') ? 'tools' : 'map'
  const showsLegacy = activeView === 'legacy'
  const showsTools = activeView === 'tools' || activeView === 'pinned' || showsLegacy
  const keyword = searchParams.get('q') || ''
  const group = GROUP_OPTIONS.some(
    (item) => item.value === searchParams.get('group')
  )
    ? searchParams.get('group')
    : 'all'
  const [pinnedRoutes, setPinnedRoutes] = useState(readPinnedRoutes)
  const items = useMemo(() => {
    const exactAddress = showsLegacy ? resolveDevLegacyWorkspaceAddress(keyword) : null
    const source = activeView === 'pinned'
      ? buildDevHubPinnedItems(PINNABLE_TOOLS, pinnedRoutes)
      : showsLegacy ? DEV_LEGACY_WORKSPACE_ENTRIES : WORKSPACE_TOOLS
    const matches = exactAddress ? [exactAddress] : filterDevHubItems(source, { keyword })
    return matches.filter(
      (item) => group === 'all' || item.areaKey === group
    )
  }, [activeView, group, keyword, pinnedRoutes, showsLegacy])
  const selectParam = (key, value, replace = false) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next, { replace })
  }
  const handleTogglePinned = (route) =>
    setPinnedRoutes((current) => {
      const next = toggleDevHubPinnedRoute(route, current, PINNABLE_TOOLS)
      try {
        window.localStorage?.setItem(
          DEV_HUB_PINNED_STORAGE_KEY,
          JSON.stringify(next)
        )
      } catch {
        /* 浏览器偏好不可写时，入口仍可正常使用。 */
      }
      return next
    })
  const resetFilters = () => {
    const next = new URLSearchParams(searchParams)
    next.delete('q')
    next.delete('group')
    setSearchParams(next, { replace: true })
  }

  return (
    <div className="erp-dev-hub-page erp-dev-hub-page--index erp-dev-overview-page erp-dev-workspace-page erp-dev-tool-page">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-hub-header"
        title={
          <Title level={1} className="erp-dev-hub-title">
            工作总览
          </Title>
        }
        navigation={
          <div className="erp-dev-overview-library__navigation">
            <DevTaskNav
              className="erp-dev-overview-view-tabs"
              ariaLabel="总览视图"
              idPrefix="dev-overview"
              compact
              items={VIEW_ITEMS}
              value={activeView}
              onChange={(value) => selectParam('view', value)}
            />
          </div>
        }
      />
      <section className="erp-dev-workbench-toolbar" hidden={!showsTools}>

        <div className="erp-dev-overview-library__toolbar">
          <SearchInput
            allowClear
            aria-label={showsLegacy ? '搜索旧入口' : '搜索全部开发工具'}
            placeholder={showsLegacy ? '搜索旧名称或地址' : '搜索工具名称或用途'}
            value={keyword}
            onSearch={(value) => selectParam('q', value, true)}
          />
          <FilterChipGroup
            allowClear
            emptyValue="all"
            label="工具分组"
            aria-label="全部开发工具分组"
            value={group}
            options={GROUP_OPTIONS}
            onChange={(value) => selectParam('group', value, true)}
          />
          <Button disabled={!keyword && group === 'all'} onClick={resetFilters}>清除筛选</Button>
          <Text
            type="secondary"
            className="erp-dev-overview-library__count"
            aria-live="polite"
          >
            {items.length} {showsLegacy ? '个旧入口' : '个工具'}
          </Text>
        </div>
      </section>
      <main className="erp-dev-hub-shell">
        <section className="erp-dev-overview-library">
          {activeView === 'map' ? (
            <section id="dev-overview-panel-map" role="tabpanel" aria-labelledby="dev-overview-tab-map">
              <Suspense fallback={<p role="status">正在读取业务地图…</p>}>
                <DevHubBusinessMap />
              </Suspense>
            </section>
          ) : null}
          <section
            id={`dev-overview-panel-${showsTools ? activeView : 'tools'}`}
            role="tabpanel"
            aria-labelledby={`dev-overview-tab-${showsTools ? activeView : 'tools'}`}
            hidden={!showsTools}
          >
            {showsTools ? (
              <DevToolTable
                ariaLabel={
                  showsLegacy ? '旧入口去向' : activeView === 'pinned' ? '常用开发工具' : '全部开发工具'
                }
                items={items}
                showGroup={group === 'all'}
                showAddress={showsLegacy}
                pinnedRoutes={pinnedRoutes}
                onTogglePinned={showsLegacy ? undefined : handleTogglePinned}
                descriptionLabel={showsLegacy ? '当前入口' : undefined}
                onReset={keyword || group !== 'all' ? resetFilters : undefined}
                emptyDescription={
                  activeView === 'pinned' && !keyword && group === 'all'
                    ? '还没有常用工具，在全部工具中点击图钉即可添加。'
                    : undefined
                }
              />
            ) : null}
          </section>
          <section
            id="dev-overview-panel-path"
            role="tabpanel"
            aria-labelledby="dev-overview-tab-path"
            hidden={activeView !== 'path'}
          >
            <div className="erp-dev-tool-table-wrap">
              <table
                className="erp-dev-tool-table"
                data-table-lines="appearance"
                aria-label="开发工具使用指南"
              >
                <thead>
                  <tr>
                    <th scope="col">任务</th>
                    <th scope="col">检查重点</th>
                    <th scope="col">工具入口</th>
                  </tr>
                </thead>
                <tbody>
                  {DEV_WORKBENCH_GUIDE.map((step) => (
                    <tr key={step.value}>
                      <th scope="row">{step.label}</th>
                      <td>{step.completion}</td>
                      <td>
                        <Link to={step.route}>{step.action}</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </section>
      </main>
    </div>
  )
}
