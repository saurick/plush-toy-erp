import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BuildOutlined,
  CodeOutlined,
  DeploymentUnitOutlined,
  MenuFoldOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { Button, theme } from 'antd'
import { Link, useLocation } from 'react-router-dom'
import { AUTH_SESSION_CHANGED_EVENT, getToken } from '@/common/auth/auth'
import { Loading } from '@/common/components/loading'
import MainSidebarShell from '@/common/components/navigation/MainSidebarShell.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import ERPThemeToggle from '@/common/components/theme/ERPThemeToggle'
import {
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_WORKBENCH_AREA_KEYS,
  DEV_WORKSPACE_NAV_ITEMS,
  resolveDevWorkbenchAreaKey,
} from '../config/devRoutes.mjs'
import { DEV_DATABASE_MIGRATION_RECOVERY_ROUTE, isDevDatabaseMigrationRecoveryActive } from '../config/devRuntimeRecovery.mjs'
import { preloadDevRoute } from '../config/devRouteModules.mjs'
import { devWorkspaceViewSearch, getDevWorkspaceAreaTools, resolveDevWorkspaceTool } from '../config/devWorkspaceTools.mjs'
import { recordDevWorkbenchVisit } from '../config/devWorkbenchRecent.mjs'
import { DiagramPresentationContext } from '@/common/components/diagram/DiagramPresentationContext.mjs'

const navIcons = {
  [DEV_WORKBENCH_AREA_KEYS.productEngineering]: <BuildOutlined />,
  [DEV_WORKBENCH_AREA_KEYS.developmentResources]: <CodeOutlined />,
  [DEV_WORKBENCH_AREA_KEYS.quality]: <SafetyCertificateOutlined />,
  [DEV_WORKBENCH_AREA_KEYS.delivery]: <DeploymentUnitOutlined />,
}
const EMPTY_NAVIGATION_INTENT = Object.freeze({
  sourcePathname: '',
  targetPathname: '',
  targetSearch: '',
})
const DevWorkspaceNavigationContext = createContext(null)

export function useDevWorkspaceNavigation() {
  return useContext(DevWorkspaceNavigationContext)
}

function normalizePathname(pathname) {
  return pathname === '/' ? pathname : pathname.replace(/\/+$/, '')
}

function isPlainRouteClick(event) {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.shiftKey
  )
}

function isVisibleDesktopSidebar(routes) {
  return routes?.clientHeight > 0 && getComputedStyle(routes.parentElement).position === 'fixed'
}

export function DevWorkspaceNavigation({ children }) {
  const location = useLocation()
  const desktopScrollTop = useRef(0)
  const [menuCollapsed, setMenuCollapsed] = useState(false)
  const [previousView, rememberView] = useState(null)

  const routedPathname = normalizePathname(location.pathname)
  const [navigationIntent, setNavigationIntent] = useState(
    EMPTY_NAVIGATION_INTENT
  )
  const routePending =
    navigationIntent.sourcePathname === routedPathname &&
    navigationIntent.targetPathname !== '' &&
    navigationIntent.targetPathname !== routedPathname
  const currentPathname = routePending
    ? navigationIntent.targetPathname
    : routedPathname
  const currentSearch = routePending ? navigationIntent.targetSearch : location.search
  const currentTool = resolveDevWorkspaceTool(currentPathname, currentSearch, routePending ? '' : location.hash)
  // A reading position belongs to the current tool and account. Never cache the records.
  useEffect(() => {
    if (previousView && previousView.tool !== currentTool?.tool) rememberView(null)
  }, [previousView, currentTool?.tool])

  // 只在本次登录的内存里保留定位，不缓存需求正文或模拟结论。
  useEffect(() => {
    const token = getToken()
    const clear = () => {
      if (getToken() === token) return
      rememberView(null)
    }
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, clear)
    window.addEventListener('storage', clear)
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, clear)
      window.removeEventListener('storage', clear)
    }
  }, [])

  useEffect(() => {
    recordDevWorkbenchVisit(resolveDevWorkspaceTool(routedPathname, location.search, location.hash), location.search)
  }, [location.hash, location.search, routedPathname])

  useEffect(() => {
    const browserPathname = normalizePathname(window.location.pathname)
    setNavigationIntent((currentIntent) => {
      if (!currentIntent.targetPathname) return currentIntent
      const stillPending =
        currentIntent.sourcePathname === routedPathname &&
        currentIntent.targetPathname !== routedPathname &&
        currentIntent.targetPathname === browserPathname
      return stillPending ? currentIntent : EMPTY_NAVIGATION_INTENT
    })
  }, [location.key, routedPathname])

  useEffect(() => {
    const handleHistoryNavigation = () => {
      const targetPathname = normalizePathname(window.location.pathname)
      setNavigationIntent(
        targetPathname === routedPathname
          ? EMPTY_NAVIGATION_INTENT
          : {
              sourcePathname: routedPathname,
              targetPathname,
              targetSearch: window.location.search,
            }
      )
    }

    window.addEventListener('popstate', handleHistoryNavigation)
    return () => window.removeEventListener('popstate', handleHistoryNavigation)
  }, [routedPathname])

  const selectTool = useCallback((event, item, active, { onActiveRouteClick, onNavigate } = {}) => {
    if (!isPlainRouteClick(event)) return
    const { route: targetPathname, search: targetSearch = '' } = item
    if (active) {
      event.preventDefault()
      if (!routePending) onActiveRouteClick?.()
      return
    }
    if (targetPathname === currentPathname && targetSearch === currentSearch && (routePending || !location.hash)) {
      event.preventDefault()
      if (targetPathname === routedPathname) onActiveRouteClick?.()
      return
    }
    onNavigate?.()
    if (targetPathname === routedPathname) {
      setNavigationIntent(EMPTY_NAVIGATION_INTENT)
      return
    }
    setNavigationIntent({
      sourcePathname: routedPathname,
      targetPathname,
      targetSearch,
    })
  }, [currentPathname, currentSearch, location.hash, routePending, routedPathname])
  const value = useMemo(() => ({
    location,
    routedPathname,
    currentPathname,
    currentTool,
    routePending,
    selectTool,
    desktopScrollTop,
    menuCollapsed,
    setMenuCollapsed,
    previousView,
    rememberView,
  }), [menuCollapsed, previousView, location, routedPathname, currentPathname, currentTool, routePending, selectTool])

  return (
    <DevWorkspaceNavigationContext.Provider value={value}>
      <DiagramPresentationContext.Provider value="workbench">
        {children}
      </DiagramPresentationContext.Provider>
    </DevWorkspaceNavigationContext.Provider>
  )
}

export function DevPageHeaderNavigation({ children, primaryNavigation, onViewChange, viewLocation, disabled }) {
  const workspace = useContext(DevWorkspaceNavigationContext)
  const currentTool = workspace?.currentTool
  const views = !primaryNavigation && currentTool?.tool.views.length > 1 ? currentTool.tool.views : null
  if (!views && !children) return null

  return (
    <div className="erp-dev-page-header__navigation">
      {views ? (
        <SlidingTabList className="erp-navigation-tabs erp-dev-workspace-tool-views" aria-label={`${currentTool.tool.label}视图`}>
          {views.map((view) => {
            const active = currentTool.primaryView === view
            const target = viewLocation?.(view) ?? {
              pathname: view.route,
              search: devWorkspaceViewSearch(view, workspace.routedPathname, workspace.location.search),
            }
            const sameRoute = target.pathname === workspace.routedPathname
            if (disabled) {
              return <button key={view.label} type="button" role="tab" aria-selected={active} disabled>{view.label}</button>
            }
            return (
              <Link
                key={view.label}
                to={target}
                state={sameRoute ? workspace.location.state : undefined}
                preventScrollReset={sameRoute}
                role="tab"
                id={sameRoute ? view.tabId : undefined}
                aria-controls={sameRoute ? view.panelId : undefined}
                aria-selected={active}
                aria-current={active ? 'page' : undefined}
                onPointerEnter={() => preloadDevRoute(view.route)}
                onFocus={() => preloadDevRoute(view.route)}
                onClick={(event) => {
                  if (isPlainRouteClick(event) && sameRoute && onViewChange?.(view, active)) {
                    event.preventDefault()
                    return
                  }
                  workspace.selectTool(event, { route: target.pathname, search: target.search }, currentTool.view === view)
                }}
              >
                {view.label}
              </Link>
            )
          })}
        </SlidingTabList>
      ) : null}
      {children}
    </div>
  )
}

export default function DevPageNav({ navRef = null, id, compactAction, onActiveRouteClick, onNavigate, inlineRouteTransition = false }) {
  const { token } = theme.useToken()
  const { location, currentPathname, currentTool, routePending, selectTool, desktopScrollTop, menuCollapsed, setMenuCollapsed } = useContext(DevWorkspaceNavigationContext)
  const currentAreaKey = currentTool?.tool.areaKey || resolveDevWorkbenchAreaKey(currentPathname)
  const pendingRouteLabel = DEV_PAGE_TITLE_BY_ROUTE[currentPathname] || '目标页面'
  const routesRef = useRef(null)
  const currentRouteRef = useRef(null)
  const callbacks = { onActiveRouteClick, onNavigate }
  useLayoutEffect(() => {
    const routes = routesRef.current
    if (isVisibleDesktopSidebar(routes)) routes.scrollTop = desktopScrollTop.current
    return () => {
      if (isVisibleDesktopSidebar(routes)) desktopScrollTop.current = routes.scrollTop
    }
  }, [desktopScrollTop])

  useLayoutEffect(() => {
    const routes = routesRef.current
    const { current: currentRoute } = currentRouteRef
    if (!routes?.clientHeight || !currentRoute) return
    if (isVisibleDesktopSidebar(routes)) {
      revealChildInScrollContainer(routes, currentRoute)
      return
    }
    const strip = currentRoute.closest('.erp-dev-workspace-nav__primary, .erp-dev-workspace-nav__secondary')
    if (strip && strip.scrollWidth > strip.clientWidth) revealChildInScrollContainer(strip, currentRoute, 'inline')
    if (routes.scrollWidth > routes.clientWidth) revealChildInScrollContainer(routes, currentRoute, 'inline')
  }, [currentPathname, currentTool])

  return (
    <>
      <MainSidebarShell
        as="nav"
        ref={navRef}
        id={id}
        aria-label="开发页面导航"
        aria-busy={routePending || undefined}
        data-inline-transition={inlineRouteTransition || undefined}
        className="erp-dev-workspace-nav"
        data-collapsed={menuCollapsed || undefined}
        headerClassName="erp-dev-workspace-nav__brand"
        footerClassName="erp-dev-workspace-nav__actions"
        style={{
          '--dev-nav-border': token.colorBorder,
          '--dev-nav-bg': token.colorBgContainer,
          '--dev-nav-active-bg': token.colorPrimaryBg,
          '--dev-nav-active-border': token.colorPrimary,
          '--dev-nav-secondary': token.colorTextSecondary,
        }}
        header={(
          <>
            <span
              className="erp-dev-workspace-nav__brand-mark"
              aria-hidden="true"
            >
              <CodeOutlined />
            </span>
            <span className="erp-dev-workspace-nav__brand-copy">
              <strong>研发效能工作台</strong>
            </span>
            <Button
              type="text"
              className="erp-dev-workspace-nav__fold"
              aria-label="收起工作台菜单"
              icon={<MenuFoldOutlined />}
              onClick={() => setMenuCollapsed(true)}
            />
            {compactAction}
          </>
        )}
        menuProps={{
          ref: routesRef,
          className: 'erp-dev-workspace-nav__routes',
          'aria-label': '开发工作台页面',
          onScroll: ({ currentTarget }) => {
            if (desktopScrollTop && isVisibleDesktopSidebar(currentTarget)) {
              desktopScrollTop.current = currentTarget.scrollTop
            }
          },
        }}
        footer={(
          <>
            <ERPThemeToggle
              className="erp-dev-workspace-nav__theme-toggle"
              showLabel
              showFormDisplay={false}
            />
            {isDevDatabaseMigrationRecoveryActive() ? (
              <Link className="erp-dev-workspace-nav__utility" to={DEV_DATABASE_MIGRATION_RECOVERY_ROUTE} onClick={onNavigate}>
                <SafetyCertificateOutlined aria-hidden />数据库迁移
              </Link>
            ) : null}
            {import.meta.env.MODE === 'workbench' ? (
              <form method="post" action="/__dev/auth/logout">
                <Button block htmlType="submit">退出登录</Button>
              </form>
            ) : null}
          </>
        )}
      >
        {DEV_WORKSPACE_NAV_ITEMS.map((area) => {
          const tools = getDevWorkspaceAreaTools(area.key)
          const areaActive = currentAreaKey === area.key
          const single = tools.length === 1
          const business = area.key === DEV_WORKBENCH_AREA_KEYS.productEngineering
          const delivery = area.key === DEV_WORKBENCH_AREA_KEYS.delivery
          const taskArea = delivery || area.key === DEV_WORKBENCH_AREA_KEYS.quality
          const entrySearch = delivery && areaActive ? devWorkspaceViewSearch(tools[0].views[0], location.pathname, location.search) : ''
          const atEntry = areaActive && (currentPathname === area.route && (business || currentTool?.view === tools[0].views[0]))
          const areaSelected = areaActive && !taskArea && (!business || currentPathname === area.route)
          const areaTitle = (
            <>
              <span className="erp-dev-workspace-nav__route-mark" aria-hidden="true">{navIcons[area.key]}</span>
              <span>{area.label}</span>
            </>
          )
          return (
            <div key={area.key} className="erp-dev-workspace-nav__group">
              {single || business || taskArea ? (
                <Link
                  ref={areaSelected ? currentRouteRef : undefined}
                  to={area.route + entrySearch}
                  onPointerEnter={() => preloadDevRoute(area.route)}
                  onFocus={() => preloadDevRoute(area.route)}
                  onClick={(event) => selectTool(event, { route: area.route, search: entrySearch }, atEntry, callbacks)}
                  className="erp-dev-workspace-nav__route"
                  aria-current={areaSelected ? 'page' : undefined}
                >
                  {areaTitle}
                </Link>
              ) : (
                <div className={`erp-dev-workspace-nav__area${areaActive ? ' erp-dev-workspace-nav__area--current' : ''}`}>
                  {areaTitle}
                </div>
              )}
              {!single ? (
                <div
                  className="erp-dev-workspace-nav__secondary"
                  role="group"
                  aria-label={`${area.label}工作入口`}
                >
                  {tools.map((item) => {
                    const isActive = currentTool?.tool === item
                    const search = delivery && areaActive
                      ? devWorkspaceViewSearch(item.views[0], '', location.search)
                      : item.search
                    const atToolEntry = isActive && (!taskArea || currentTool.view === item.views[0])
                    return (
                      <Link
                        ref={isActive ? currentRouteRef : undefined}
                        to={`${item.route}${search}`}
                        key={item.key}
                        onPointerEnter={() => preloadDevRoute(item.route)}
                        onFocus={() => preloadDevRoute(item.route)}
                        onClick={(event) => selectTool(event, { route: item.route, search }, atToolEntry, callbacks)}
                        className={
                          isActive
                            ? 'erp-dev-workspace-nav__secondary-route erp-dev-workspace-nav__secondary-route--active'
                            : 'erp-dev-workspace-nav__secondary-route'
                        }
                        aria-current={isActive ? 'page' : undefined}
                      >
                        {item.label}
                      </Link>
                    )
                  })}
                </div>
              ) : null}
            </div>
          )
        })}
      </MainSidebarShell>
      {routePending && !inlineRouteTransition ? (
        <div
          className="erp-dev-route-transition"
          style={{
            '--dev-route-transition-bg': token.colorBgLayout,
          }}
        >
          <Loading
            title={`正在打开${pendingRouteLabel}`}
            description="菜单仍可继续切换"
            className="erp-dev-route-transition__loading"
          />
        </div>
      ) : null}
    </>
  )
}
