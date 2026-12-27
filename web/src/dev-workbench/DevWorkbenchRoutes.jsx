import React, { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Helmet } from 'react-helmet-async'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { closeDevReading } from './components/DevReadingNavigation.jsx'
import SidePanelLayout from '@/common/components/layout/SidePanelLayout.jsx'
import { Loading } from '@/common/components/loading'
import { DevWorkspaceNavigation } from './components/DevPageNav.jsx'
import { BusinessMapNavigation } from './components/flow-state/BusinessMapViewSwitch.jsx'
import DevWorkspaceDocuments from './components/DevWorkspaceDocuments.jsx'
import {
  DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
  DEV_BUSINESS_RULES_ROUTE,
  DEV_CUSTOMER_CONFIG_ROUTE,
  DEV_DATABASE_MIGRATION_ROUTE,
  DEV_DELIVERY_ROUTE,
  DEV_DEVELOPMENT_RESOURCES_ROUTE,
  DEV_DOCS_ROUTE,
  isDevReadingDetail,
  DEV_PROJECT_SKILLS_ROUTE,
  DEV_VISUALIZATION_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_INFRASTRUCTURE_ROUTE,
  DEV_INTEGRATION_ROUTE,
  DEV_PERMISSION_RELATIONSHIPS_ROUTE,
  DEV_PRODUCT_CORE_ROUTE,
  DEV_PRODUCT_ENGINEERING_ROUTE,
  DEV_UI_DESIGN_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_QUALITY_ROUTE,
  DEV_STATUS_FLOWS_ROUTE,
  DEV_FLOW_EXPLORER_ROUTE,
  DEV_TASK_HANDLING_ROUTE,
  DEV_TESTING_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
  DEV_VERSION_GUIDE_ROUTE,
  DEV_WORKBENCH_AREA_KEYS,
  DEV_WORKBENCH_FAVICON_HREF,
  resolveDevPageTitle,
} from './config/devRoutes.mjs'
import { createDevLazyRoute } from './config/devRouteModules.mjs'
import { isDevDatabaseMigrationRecoveryActive } from './config/devRuntimeRecovery.mjs'
import { resolveDevWorkspaceTool } from './config/devWorkspaceTools.mjs'
import './styles/index.css'

function applyDevWorkbenchFavicon(documentRef, href) {
  const iconLinks = Array.from(
    documentRef.querySelectorAll('link[rel~="icon"]')
  )
  iconLinks.slice(1).forEach((link) => link.remove())
  const link = iconLinks[0] || documentRef.createElement('link')
  link.setAttribute('rel', 'icon')
  link.setAttribute('type', 'image/svg+xml')
  link.setAttribute('href', href)
  if (!link.parentNode) documentRef.head.appendChild(link)
}

const importDevWorkbenchAreaPage = () =>
  import('./pages/DevWorkbenchAreaPage.jsx')

const DevProductEngineeringPage = createDevLazyRoute(
  DEV_PRODUCT_ENGINEERING_ROUTE,
  importDevWorkbenchAreaPage
)
const DevDevelopmentResourcesPage = createDevLazyRoute(
  DEV_DEVELOPMENT_RESOURCES_ROUTE,
  importDevWorkbenchAreaPage
)
const DevDeliveryPage = createDevLazyRoute(
  DEV_DELIVERY_ROUTE,
  importDevWorkbenchAreaPage
)
const DevProductCorePage = createDevLazyRoute(
  DEV_PRODUCT_CORE_ROUTE,
  () => import('./pages/DevProductCorePage.jsx')
)
const DevPermissionRelationshipsPage = createDevLazyRoute(
  DEV_PERMISSION_RELATIONSHIPS_ROUTE,
  () => import('./pages/DevPermissionRelationshipsPage.jsx')
)
const DevInfrastructurePage = createDevLazyRoute(
  DEV_INFRASTRUCTURE_ROUTE,
  () => import('./pages/DevInfrastructurePage.jsx')
)
const DevIntegrationPage = createDevLazyRoute(
  DEV_INTEGRATION_ROUTE,
  () => import('./pages/DevIntegrationPage.jsx')
)
const DevDocsPage = createDevLazyRoute(
  DEV_DOCS_ROUTE,
  () => import('./pages/DevDocsPage.jsx')
)
const DevProjectSkillsPage = createDevLazyRoute(
  DEV_PROJECT_SKILLS_ROUTE,
  () => import('./pages/DevProjectSkillsPage.jsx')
)
const DevFlowStateObservatoryPage = createDevLazyRoute(
  DEV_STATUS_FLOWS_ROUTE,
  () => import('./pages/DevFlowStateObservatoryPage.jsx')
)
const DevTaskHandlingPage = createDevLazyRoute(DEV_TASK_HANDLING_ROUTE, () => import('./pages/DevTaskHandlingPage.jsx'))
const DevFlowExplorerPage = createDevLazyRoute(
  DEV_FLOW_EXPLORER_ROUTE,
  () => import('./pages/DevFlowExplorerPage.jsx')
)
const DevBusinessRulesPage = createDevLazyRoute(
  DEV_BUSINESS_RULES_ROUTE,
  () => import('./pages/DevFlowStateObservatoryPage.jsx')
)
const DevUIDesignPage = createDevLazyRoute(
  DEV_UI_DESIGN_ROUTE,
  () => import('./pages/DevUIDesignPage.jsx')
)
const DevVisualizationPage = createDevLazyRoute(
  DEV_VISUALIZATION_ROUTE,
  () => import('./pages/DevVisualizationPage.jsx')
)
const DevCustomerConfigPage = createDevLazyRoute(
  DEV_CUSTOMER_CONFIG_ROUTE,
  () => import('./pages/DevCustomerConfigPage.jsx')
)
const DevTestingPage = createDevLazyRoute(
  DEV_TESTING_ROUTE,
  () => import('./pages/DevTestingPage.jsx'),
  DEV_QUALITY_ROUTE
)
const DevQualityGatesPage = createDevLazyRoute(
  DEV_QUALITY_GATES_ROUTE,
  () => import('./pages/DevQualityGatesPage.jsx')
)
const DevBusinessChainAuditPage = createDevLazyRoute(
  DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
  () => import('./pages/DevBusinessChainAuditPage.jsx')
)
const DevDatabaseMigrationPage = createDevLazyRoute(
  DEV_DATABASE_MIGRATION_ROUTE,
  () => import('./pages/DevDatabaseMigrationPage.jsx')
)
const DevVersionCenterPage = createDevLazyRoute(
  DEV_VERSION_CENTER_ROUTE,
  () => import('./pages/DevVersionCenterPage.jsx')
)
const DevVersionGuidePage = createDevLazyRoute(
  DEV_VERSION_GUIDE_ROUTE,
  () => import('./pages/delivery/version/ManualGuidePage.jsx')
)
const DevDrillRecoveryPage = createDevLazyRoute(
  DEV_DRILL_RECOVERY_ROUTE,
  () => import('./pages/DevDrillRecoveryPage.jsx')
)

function DevProductEngineeringEntry() {
  const { search, hash } = useLocation()
  // 既有项目图深链保留全部选择，在新的责任区继续查看。
  if (new URLSearchParams(search).get('view') === 'relationships') {
    return <Navigate to={{ pathname: DEV_DEVELOPMENT_RESOURCES_ROUTE, search, hash }} replace />
  }
  return <DevProductEngineeringPage areaKey={DEV_WORKBENCH_AREA_KEYS.productEngineering} />
}

function DevRouteLoadingFallback({ title = '正在加载研发控制台' }) {
  return (
    <Loading
      title={title}
      description={null}
      fullscreen
      className="loading-page--erp"
    />
  )
}

export default function DevWorkbenchRoutes() {
  const current = useLocation()
  const source = current.state?.readingSource && isDevReadingDetail(current) ? current.state.readingSource : undefined
  const location = source || current
  const appTitle = import.meta.env.VITE_APP_TITLE || '毛绒玩具管理系统'
  const workspaceTool = resolveDevWorkspaceTool(location.pathname, location.search, location.hash)?.tool
  // 共享测试路由同时承载 CI 和环境核验，浏览器标题跟随当前任务。独立工具保留专用标题。
  const route = location.pathname.replace(/\/+$/u, '')
  const taskTitle = [DEV_WORKBENCH_AREA_KEYS.productEngineering, DEV_WORKBENCH_AREA_KEYS.quality, DEV_WORKBENCH_AREA_KEYS.delivery].includes(workspaceTool?.areaKey)
    && route !== DEV_VERSION_GUIDE_ROUTE && !(route === DEV_DATABASE_MIGRATION_ROUTE && isDevDatabaseMigrationRecoveryActive())
  const documentTitle = taskTitle
    ? `${workspaceTool.label} · ${appTitle}`
    : resolveDevPageTitle(location.pathname, appTitle)

  useEffect(() => {
    applyDevWorkbenchFavicon(document, DEV_WORKBENCH_FAVICON_HREF)
  }, [])

  return (
    <DevWorkspaceNavigation source={source}>
      <Helmet>
        <title>{documentTitle}</title>
      </Helmet>
      <SidePanelLayout storageKey={`plush_dev_side_panel:${workspaceTool?.key || route}`} documentFlow>
        <Suspense fallback={<DevRouteLoadingFallback />}>
          <WorkbenchContent location={location} />
          {source && <ReadingPanel location={current} source={source} />}
        </Suspense>
      </SidePanelLayout>
    </DevWorkspaceNavigation>
  )
}

// 查阅原文和单条回执时保留来源路由，关闭后恢复原来的定位。
const ModelReviewPage = React.lazy(() => import('./pages/model-review/ModelReviewPage.jsx'))

function WorkbenchContent({ location }) {
  // 查阅独立的规则、事实与用例后仍能返回未发布的方案；离开控制台即释放。
  const modelSession = useRef(null)
  const selection = resolveDevWorkspaceTool(location.pathname, location.search, location.hash)
  if (selection?.view.review) return <ModelReviewPage tool={selection.tool} view={selection.view.review} />
  return (
    <Routes location={location}>
      <Route index element={<Navigate to={DEV_PRODUCT_ENGINEERING_ROUTE} replace />} />
      <Route
        path="product-engineering"
        element={<DevProductEngineeringEntry />}
      />
      <Route
        path="development-resources"
        element={
          <DevDevelopmentResourcesPage
            areaKey={DEV_WORKBENCH_AREA_KEYS.developmentResources}
          />
        }
      />
      <Route
        path="delivery"
        element={
          <DevDeliveryPage areaKey={DEV_WORKBENCH_AREA_KEYS.delivery} />
        }
      />
      <Route path="product-core" element={<DevProductCorePage />} />
      <Route
        path="permission-relationships"
        element={<DevPermissionRelationshipsPage />}
      />
      <Route element={<BusinessMapNavigation session={modelSession} />}>
        <Route path="status-flows" element={<DevFlowStateObservatoryPage />} />
        <Route path="flow-explorer" element={<DevFlowExplorerPage />} />
      </Route>
      <Route path="task-handling" element={<DevTaskHandlingPage />} />
      <Route path="business-rules" element={<DevBusinessRulesPage />} />
      <Route path="infrastructure" element={<DevInfrastructurePage />} />
      <Route path="integration" element={<DevIntegrationPage />} />
      <Route element={<DevWorkspaceDocuments />}>
        <Route path="docs" element={<DevDocsPage />} />
        <Route path="project-skills" element={<DevProjectSkillsPage />} />
        <Route path="visualization" element={<DevVisualizationPage />} />
      </Route>
      <Route element={<DevTestingPage />}>
        <Route path="quality" element={null} />
        <Route path="testing" element={null} />
        <Route path="business-chain-audit" element={<DevBusinessChainAuditPage />} />
      </Route>
      <Route path="quality-gates" element={<DevQualityGatesPage />} />
      <Route path="ui-design" element={<DevUIDesignPage />} />
      <Route path="customer-config" element={<DevCustomerConfigPage />} />
      <Route
        path="database-migration"
        element={<DevDatabaseMigrationPage />}
      />
      <Route path="version-center" element={<DevVersionCenterPage />} />
      <Route path="version-center/guide" element={<DevVersionGuidePage />} />
      <Route path="drill-recovery" element={<DevDrillRecoveryPage />} />
      <Route path="*" element={<Navigate to={DEV_PRODUCT_ENGINEERING_ROUTE} replace />} />
    </Routes>
  )
}

function ReadingPanel({ location, source }) {
  const navigate = useNavigate()
  const [panel, setPanel] = useState(null)
  // 在同一栏继续查阅时，原链接可能被新内容卸载。只补回已经丢失的键盘焦点。
  useLayoutEffect(() => {
    if (panel && document.activeElement === document.body) panel.focus({ preventScroll: true })
  }, [panel, location.key])
  const title = resolveDevWorkspaceTool(location.pathname, location.search, location.hash)?.tool.label
  return (
    <AppPanel
      title={<span role="heading" aria-level={1}>{title || '查阅资料'}</span>}
      width={1080}
      open
      panelRef={setPanel}
      onClose={() => closeDevReading(navigate, source)}
    >
      {panel && (
        <DevWorkspaceNavigation reading>
          <div className="erp-dev-reference">
            <Suspense fallback={<p role="status">正在加载资料…</p>}>
              <WorkbenchContent location={location} />
            </Suspense>
          </div>
        </DevWorkspaceNavigation>
      )}
    </AppPanel>
  )
}
