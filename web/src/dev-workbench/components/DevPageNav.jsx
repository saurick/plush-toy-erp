import { createPortal } from 'react-dom'
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BuildOutlined,
  BookOutlined,
  CodeOutlined,
  DeploymentUnitOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { Button, Grid, theme } from 'antd'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Loading } from '@/common/components/loading'
import { DEV_WORKSPACE_DOMAINS } from '../config/devWorkspaceDomains.mjs'
import MainSidebarShell from '@/common/components/navigation/MainSidebarShell.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import ERPThemeToggle from '@/common/components/theme/ERPThemeToggle'
import {
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_WORKBENCH_AREA_KEYS,
  resolveDevWorkbenchAreaKey,
} from '../config/devRoutes.mjs'
import { DEV_DATABASE_MIGRATION_RECOVERY_ROUTE, isDevDatabaseMigrationRecoveryActive } from '../config/devRuntimeRecovery.mjs'
import { preloadDevRoute } from '../config/devRouteModules.mjs'
import { MODEL_VIEWS, devWorkspaceViewSearch, resolveDevWorkspaceTool } from '../config/devWorkspaceTools.mjs'
import { resolveDevCustomerScope } from '../config/devCustomerScope.mjs'
import { recordDevWorkbenchVisit } from '../config/devWorkbenchRecent.mjs'
import { DiagramPresentationContext } from '@/common/components/diagram/DiagramPresentationContext.mjs'

const navIcons = {
  'business-map': <BuildOutlined />,
  'rules-contracts': <CodeOutlined />,
  'quality-receipts': <SafetyCertificateOutlined />,
  'config-release': <DeploymentUnitOutlined />,
  'knowledge-collab': <BookOutlined />,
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

export function DevWorkspaceNavigation({ children, source, reading = false }) {
  const current = useLocation()
  const location = source || current
  const desktopScrollTop = useRef(0)
  const [refreshTarget, setRefreshTarget] = useState(null)
  const [reviewSlot, setReviewSlot] = useState(null)
  const [reviewHost] = useState(() => document.createElement('div'))
  // 反例只在当前控制台会话内生效，不写客户配置或测试报告。
  const [reviewMode, setReviewMode] = useState('baseline')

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

  useEffect(() => {
    if (reading) return
    recordDevWorkbenchVisit(resolveDevWorkspaceTool(routedPathname, location.search, location.hash), location.search)
  }, [location.hash, location.search, routedPathname, reading])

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
    if (reading || source) return undefined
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
  }, [routedPathname, reading, source])

  const setRouteIntent = useCallback((targetPathname, targetSearch) => {
    if (targetPathname === routedPathname) {
      setNavigationIntent(EMPTY_NAVIGATION_INTENT)
      return
    }
    setNavigationIntent({
      sourcePathname: routedPathname,
      targetPathname,
      targetSearch,
    })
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
    setRouteIntent(targetPathname, targetSearch)
  }, [currentPathname, currentSearch, location.hash, routePending, routedPathname, setRouteIntent])
  const value = useMemo(() => ({
    location,
    reading,
    routedPathname,
    currentPathname,
    currentTool,
    routePending,
    selectTool,
    setRouteIntent,
    desktopScrollTop,
    refreshTarget,
    setRefreshTarget,
    setReviewSlot,
    reviewMode,
    setReviewMode,
  }), [reviewMode, reading, refreshTarget, location, routedPathname, currentPathname, currentTool, routePending, selectTool, setRouteIntent])

  return (
    <DevWorkspaceNavigationContext.Provider value={value}>
      <DiagramPresentationContext.Provider value="workbench">
        {children}
        {reviewSlot && currentTool?.tool.views.some((view) => view.review) && createPortal(
          <ReviewTabs key={currentTool.tool.key} slot={reviewSlot} host={reviewHost} />, reviewHost
        )}
      </DiagramPresentationContext.Provider>
    </DevWorkspaceNavigationContext.Provider>
  )
}

// 核对专题与标准入口由不同页面渲染。只移动挂载点，保留页签节点、指示条和横向位置。
function ReviewTabSlot({ register, disabled, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    register({ element: ref.current, disabled })
    return () => register(null)
  }, [register, disabled])
  return <div className="erp-dev-page-header__navigation" ref={ref}>{children}</div>
}

function ReviewTabs({ slot, host }) {
  const workspace = useDevWorkspaceNavigation()
  const { currentTool } = workspace
  const { tool } = currentTool
  const { views } = tool
  const { disabled, element } = slot
  const navigate = useNavigate()
  const compact = Grid.useBreakpoint().xs === true && views.every((view) => view.shortLabel)
  useLayoutEffect(() => {
    host.style.display = 'contents'
    element.prepend(host)
    return () => host.remove()
  }, [element, host])
  const active = currentTool.primaryView
  const { state, search } = workspace.location
  const customer = resolveDevCustomerScope(search).customerKey
  const saved = state?.toolViews
  const positions = customer && saved?.tool === tool.key && saved.customer === customer ? saved.positions : {}
  const choose = (key) => {
    const tab = views.find((item) => item.label === key)
    if (!tab || tab === active || disabled) return
    // 仅核对专题记住查询。报告一级页签始终按标准入口打开，避免被二级视图覆盖。
    const restored = tab.review ? positions[tab.label] : undefined
    const next = restored ?? devWorkspaceViewSearch(tab, workspace.routedPathname, search)
    workspace.setRouteIntent(tab.route, next)
    navigate({ pathname: tab.route, search: next }, {
      state: {
        ...state,
        toolViews: { tool: tool.key, customer, positions: active.review ? { ...positions, [active.label]: search } : positions },
      },
      preventScrollReset: tab.route === workspace.routedPathname,
    })
  }
  return (
    <SlidingTabList
      horizontalScroll
      fitLabels={compact}
      className="erp-navigation-tabs erp-dev-workspace-tool-views"
      aria-label={`${tool.label}视图`}
      value={active.label}
      options={views.map((item) => ({ value: item.label, label: compact ? item.shortLabel : item.label, 'aria-label': compact ? item.label : undefined, disabled }))}
      onChange={choose}
    />
  )
}

export function DevPageHeaderNavigation({ children, primaryNavigation, onViewChange, viewLocation, disabled }) {
  const workspace = useContext(DevWorkspaceNavigationContext)
  const currentTool = workspace?.currentTool
  const tool = currentTool?.tool
  const views = !primaryNavigation && !currentTool?.view.standaloneDocument && tool?.views.length > 1 ? tool.views : null
  const narrow = Grid.useBreakpoint().xs === true
  const compact = narrow && views?.every((view) => view.shortLabel)
  const caption = (view) => compact ? view.shortLabel : view.label
  // 建模画布跨路由保留同一条页签及焦点，由画布挂载同源的 MODEL_VIEWS。
  if (views === MODEL_VIEWS && children) return <div className="erp-dev-page-header__navigation">{children}</div>
  if (views?.some((view) => view.review)) {
    return <ReviewTabSlot disabled={disabled} register={workspace.setReviewSlot}>{children}</ReviewTabSlot>
  }
  if (!views && !children) return null

  return (
    <div className="erp-dev-page-header__navigation">
      {views ? (
        <SlidingTabList fitLabels={compact} className="erp-navigation-tabs erp-dev-workspace-tool-views" aria-label={`${currentTool.tool.label}视图`}>
          {views.map((view) => {
            const active = currentTool.primaryView === view
            const target = viewLocation?.(view) ?? {
              pathname: view.route,
              search: devWorkspaceViewSearch(view, workspace.routedPathname, workspace.location.search),
            }
            const sameRoute = target.pathname === workspace.routedPathname
            const archive = view.sourceKey === 'archive'
            if (disabled) {
              return <button key={view.label} type="button" role="tab" aria-label={compact ? view.label : undefined} aria-selected={active} disabled>{caption(view)}</button>
            }
            return (
              <Link
                key={view.label}
                to={target}
                state={archive && !active
                  ? { reportReturn: workspace.location.pathname + workspace.location.search }
                  : sameRoute || archive ? workspace.location.state : undefined}
                preventScrollReset={sameRoute}
                role="tab"
                aria-label={compact ? view.label : undefined}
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
                {caption(view)}
              </Link>
            )
          })}
        </SlidingTabList>
      ) : null}
      {children}
    </div>
  )
}

export default function DevPageNav(props) {
  return useDevWorkspaceNavigation()?.reading ? null : <WorkspaceSidebar {...props} />
}

function WorkspaceSidebar({ navRef = null, id, compactAction, onActiveRouteClick, onNavigate, inlineRouteTransition = false }) {
  const { token } = theme.useToken()
  const { location, currentPathname, currentTool, routePending, selectTool, desktopScrollTop } = useDevWorkspaceNavigation()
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
    const strip = currentRoute.closest('.erp-dev-workspace-nav__secondary')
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
              <strong>研发控制台</strong>
            </span>
            {compactAction}
          </>
        )}
        menuProps={{
          ref: routesRef,
          className: 'erp-dev-workspace-nav__routes',
          'aria-label': '研发控制台页面',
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
        {DEV_WORKSPACE_DOMAINS.map((domain) => (
          <div key={domain.key} className="erp-dev-workspace-nav__group">
            <div className="erp-dev-workspace-nav__area">
              <span className="erp-dev-workspace-nav__route-mark" aria-hidden="true">{navIcons[domain.key]}</span>
              <span>{domain.label}</span>
            </div>
            <div className="erp-dev-workspace-nav__secondary" role="group" aria-label={`${domain.label}工作入口`}>
              {domain.tools.map((item) => {
                const active = currentTool?.tool === item
                const delivery = item.areaKey === DEV_WORKBENCH_AREA_KEYS.delivery
                const taskArea = delivery || item.areaKey === DEV_WORKBENCH_AREA_KEYS.quality
                const entry = item.views[0]
                const search = delivery && currentAreaKey === item.areaKey
                  ? devWorkspaceViewSearch(entry, '', location.search)
                  : item.search
                const atToolEntry = active && (!taskArea || currentTool.view === entry)
                return (
                  <Link
                    key={item.key}
                    ref={active ? currentRouteRef : undefined}
                    className="erp-dev-workspace-nav__secondary-route"
                    to={`${item.route}${search}`}
                    onPointerEnter={() => preloadDevRoute(item.route)}
                    onFocus={() => preloadDevRoute(item.route)}
                    onClick={(event) => selectTool(event, { route: item.route, search }, atToolEntry, callbacks)}
                    aria-current={active ? 'page' : undefined}
                  >
                    {item.label}
                  </Link>
                )
              })}
            </div>
          </div>
        ))}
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
