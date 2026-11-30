import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  AppstoreOutlined,
  BuildOutlined,
  CodeOutlined,
  DeploymentUnitOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { Button, theme } from 'antd'
import { Link, useLocation } from 'react-router-dom'
import { Loading } from '@/common/components/loading'
import MainSidebarShell from '@/common/components/navigation/MainSidebarShell.jsx'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import ERPThemeToggle from '@/common/components/theme/ERPThemeToggle'
import { DevSidebarScrollContext } from './devSidebarScrollContext.mjs'
import {
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_WORKBENCH_AREA_KEYS,
  DEV_WORKSPACE_NAV_ITEMS,
  getDevSecondaryNavItems,
  resolveDevNavigationRoute,
  resolveDevWorkbenchAreaKey,
} from '../config/devRoutes.mjs'
import { preloadDevRoute } from '../config/devRouteModules.mjs'
import { resolveDevTestingNavKey } from '../config/devTesting.mjs'

const navIcons = {
  [DEV_WORKBENCH_AREA_KEYS.overview]: <AppstoreOutlined />,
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

export default function DevPageNav({ navRef = null, id, compactAction, onActiveRouteClick, onNavigate }) {
  const location = useLocation()
  const { token } = theme.useToken()
  const desktopScrollTop = useContext(DevSidebarScrollContext)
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
  const currentAreaKey = resolveDevWorkbenchAreaKey(currentPathname)
  const currentNavigationRoute = resolveDevNavigationRoute(currentPathname)
  const testingNavKey = currentAreaKey === DEV_WORKBENCH_AREA_KEYS.quality
    ? resolveDevTestingNavKey(currentPathname, currentSearch, routePending ? '' : location.hash)
    : undefined
  const pendingRouteLabel =
    DEV_PAGE_TITLE_BY_ROUTE[currentPathname] || '目标页面'
  const routesRef = useRef(null)
  const currentRouteRef = useRef(null)

  useEffect(() => {
    setNavigationIntent((currentIntent) => {
      if (!currentIntent.targetPathname) return currentIntent
      const stillPending =
        currentIntent.sourcePathname === routedPathname &&
        currentIntent.targetPathname !== routedPathname
      return stillPending ? currentIntent : EMPTY_NAVIGATION_INTENT
    })
  }, [routedPathname])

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

  useLayoutEffect(() => {
    const routes = routesRef.current
    if (!desktopScrollTop) return undefined
    if (isVisibleDesktopSidebar(routes)) routes.scrollTop = desktopScrollTop.current
    return () => {
      if (isVisibleDesktopSidebar(routes)) desktopScrollTop.current = routes.scrollTop
    }
  }, [desktopScrollTop])

  useLayoutEffect(() => {
    const routes = routesRef.current
    const { current: currentRoute } = currentRouteRef
    if (!routes?.clientHeight || !currentRoute) return
    if (isVisibleDesktopSidebar(routes)) revealChildInScrollContainer(routes, currentRoute)
    else currentRoute.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [currentPathname, testingNavKey])

  const handleRouteIntent = (event, targetPathname, targetSearch = '') => {
    if (!isPlainRouteClick(event)) return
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
  }

  const handleRoutePreload = (targetPathname) => {
    preloadDevRoute(targetPathname)
  }

  return (
    <>
      <MainSidebarShell
        as="nav"
        ref={navRef}
        id={id}
        aria-label="开发页面导航"
        aria-busy={routePending || undefined}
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
              <strong>研发效能工作台</strong>
            </span>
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
            {import.meta.env.MODE === 'workbench' ? (
              <form method="post" action="/__dev/auth/logout">
                <Button block htmlType="submit">退出登录</Button>
              </form>
            ) : null}
          </>
        )}
      >
        {DEV_WORKSPACE_NAV_ITEMS.map((area) => {
          const testingArea = area.key === DEV_WORKBENCH_AREA_KEYS.quality
          const secondaryItems = getDevSecondaryNavItems(area.key)
          const areaActive = currentNavigationRoute === area.route && !(testingArea && secondaryItems.some((item) => item.key === testingNavKey))
          return (
            <div key={area.key} className="erp-dev-workspace-nav__group">
              <Link
                ref={areaActive ? currentRouteRef : undefined}
                to={area.route}
                onPointerEnter={() => handleRoutePreload(area.route)}
                onFocus={() => handleRoutePreload(area.route)}
                onClick={(event) => handleRouteIntent(event, area.route)}
                className={[
                  'erp-dev-workspace-nav__route',
                  areaActive
                    ? 'erp-dev-workspace-nav__route--active'
                    : currentAreaKey === area.key
                      ? 'erp-dev-workspace-nav__route--context'
                      : '',
                ].filter(Boolean).join(' ')}
                aria-current={areaActive ? 'page' : undefined}
              >
                <span
                  className="erp-dev-workspace-nav__route-mark"
                  aria-hidden="true"
                >
                  {navIcons[area.key]}
                </span>
                <span>{area.label}</span>
              </Link>
              {secondaryItems.length ? (
                <div
                  className="erp-dev-workspace-nav__secondary"
                  role="group"
                  aria-label={`${area.label}工作入口`}
                >
                  {secondaryItems.map((item) => {
                    const isActive = testingArea ? testingNavKey === item.key : currentNavigationRoute === item.route
                    return (
                      <Link
                        ref={isActive ? currentRouteRef : undefined}
                        to={`${item.route}${item.search || ''}`}
                        key={item.key}
                        onPointerEnter={() => handleRoutePreload(item.route)}
                        onFocus={() => handleRoutePreload(item.route)}
                        onClick={(event) =>
                          handleRouteIntent(event, item.route, item.search)
                        }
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
      {routePending ? (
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
