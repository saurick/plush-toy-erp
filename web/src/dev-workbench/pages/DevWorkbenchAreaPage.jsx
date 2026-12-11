import './delivery/delivery-workflow.css'
import React, { useEffect, useId, useRef, useState } from 'react'
import {
  BuildOutlined,
  CloseOutlined,
  CodeOutlined,
  DeploymentUnitOutlined,
  MenuOutlined,
} from '@ant-design/icons'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, Typography } from 'antd'
import { DeliveryWorkspace } from './delivery/DeliveryWorkspace.jsx'
import DevEnvironmentEvidencePanel from '../components/DevEnvironmentEvidencePanel.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import DevCustomerScopeSelector from '../components/DevCustomerScopeSelector.jsx'
import useDevCustomerScope from '../hooks/useDevCustomerScope.mjs'
import DevToolTable from '../components/DevToolTable.jsx'
import DevProjectRelationships from '../components/DevProjectRelationships.jsx'
import {
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_DELIVERY_ROUTE,
  DEV_DEVELOPMENT_RESOURCES_ROUTE,
  DEV_INTEGRATION_TITLE,
  DEV_PRODUCT_ENGINEERING_ROUTE,
  DEV_VERSION_GUIDE_ROUTE,
  DEV_WORKBENCH_AREA_KEYS,
} from '../config/devRoutes.mjs'
import { getDevWorkspaceAreaTools } from '../config/devWorkspaceTools.mjs'

const { Title } = Typography
const AREA_PRESENTATION = {
  [DEV_WORKBENCH_AREA_KEYS.productEngineering]: {
    title: DEV_PAGE_TITLE_BY_ROUTE[DEV_PRODUCT_ENGINEERING_ROUTE],
    description: '查规则、核对权限与业务链，查看页面方案。',
    icon: <BuildOutlined />,
  },
  [DEV_WORKBENCH_AREA_KEYS.developmentResources]: {
    title: DEV_PAGE_TITLE_BY_ROUTE[DEV_DEVELOPMENT_RESOURCES_ROUTE],
    description: '查接口、文档、Skill、图例与项目关系。',
    icon: <CodeOutlined />,
  },
  [DEV_WORKBENCH_AREA_KEYS.delivery]: {
    title: DEV_PAGE_TITLE_BY_ROUTE[DEV_DELIVERY_ROUTE],
    description: '先核对版本、目标与恢复点，再准备具体计划。',
    icon: <DeploymentUnitOutlined />,
  },
}
export default function DevWorkbenchAreaPage({ areaKey }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const presentation = AREA_PRESENTATION[areaKey]
  const items = getDevWorkspaceAreaTools(areaKey)
  const isDevelopmentResources = areaKey === DEV_WORKBENCH_AREA_KEYS.developmentResources
  const isDelivery = areaKey === DEV_WORKBENCH_AREA_KEYS.delivery
  const workbenchNavigation = useId()
  const [workbenchMenuOpen, setWorkbenchMenuOpen] = useState(false)
  const menuTrigger = useRef(null)
  const menuClose = useRef(null)
  const toggleMenu = (open) => {
    setWorkbenchMenuOpen(open)
    requestAnimationFrame(() => (open ? menuClose : menuTrigger).current?.focus({ preventScroll: true }))
  }
  useEffect(() => {
    if (!workbenchMenuOpen) return undefined
    const escape = (event) => {
      if (!event.defaultPrevented && event.key === 'Escape') toggleMenu(false)
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [workbenchMenuOpen])
  const customerScope = useDevCustomerScope({
    searchParams,
    setSearchParams,
    normalize: isDelivery,
  })
  const activeView =
    isDelivery && searchParams.get('view') === 'environments'
      ? 'environments'
      : 'prepare'
  const resourceView = searchParams.get('view') === 'relationships' ? 'relationships' : 'tools'
  if (!presentation) {
    throw new Error(`unknown dev workbench area: ${String(areaKey || '')}`)
  }
  let { title } = presentation
  if (isDelivery) title = activeView === 'prepare' ? '交付准备' : '版本与环境'
  if (isDevelopmentResources && resourceView === 'relationships') {
    title = DEV_INTEGRATION_TITLE
  }
  const heading = <Title level={1} className="erp-dev-hub-title">{title}</Title>

  return (
    <div
      className={`erp-dev-hub-page erp-dev-hub-page--area erp-dev-workspace-page erp-dev-tool-page erp-dev-area-page${isDelivery ? ' erp-dev-delivery-workspace' : ''}${isDevelopmentResources ? ' erp-dev-resource-page' : ''}`}
      data-workbench-menu-open={isDevelopmentResources ? workbenchMenuOpen : undefined}
    >
      <DevPageNav
        id={isDevelopmentResources ? workbenchNavigation : undefined}
        onActiveRouteClick={isDevelopmentResources && workbenchMenuOpen ? () => toggleMenu(false) : undefined}
        compactAction={isDevelopmentResources ? (
          <Button
            ref={menuClose}
            type="text"
            size="small"
            className="erp-dev-resource-page__menu-close"
            icon={<CloseOutlined />}
            aria-label="关闭工作台导航"
            onClick={() => toggleMenu(false)}
          />
        ) : undefined}
      />
      <DevPageHeader
        className="erp-dev-hub-header"
        tools={isDelivery && activeView === 'prepare' ? <Link className="erp-dev-reading-link" to={DEV_VERSION_GUIDE_ROUTE}>发布指引</Link> : null}
        title={
          <div className="erp-dev-hub-header__copy">
            {isDevelopmentResources ? (
              <div className="erp-dev-resource-page__compact-brand">
                <Button
                  ref={menuTrigger}
                  type="text"
                  size="small"
                  icon={<MenuOutlined />}
                  aria-label="工作台导航"
                  aria-controls={workbenchNavigation}
                  aria-expanded={workbenchMenuOpen}
                  onClick={() => toggleMenu(!workbenchMenuOpen)}
                />
                <span>研发效能工作台</span>
              </div>
            ) : null}
            <span className="erp-dev-hub-header__icon" aria-hidden="true">
              {presentation.icon}
            </span>
            {heading}
          </div>
        }
      >
        {isDelivery ? (
          <section
            className="erp-dev-workbench-header-context"
            aria-label="交付运维范围"
            hidden={activeView !== 'prepare'}
          >
            <DevCustomerScopeSelector
              compact
              label="客户"
              note=""
              scope={customerScope}
              onChange={customerScope.selectCustomer}
            />
          </section>
        ) : null}
      </DevPageHeader>

      <main className={isDevelopmentResources && resourceView === 'relationships' ? 'erp-dev-relations-shell' : 'erp-dev-hub-shell'}>
        <div
          hidden={(isDelivery && activeView !== 'prepare') || (isDevelopmentResources && resourceView !== 'tools')}
          id={isDelivery ? 'dev-delivery-panel-prepare' : isDevelopmentResources ? 'dev-development-resources-panel-tools' : undefined}
        >
          {isDelivery ? (
            activeView === 'prepare' ? <DeliveryWorkspace scope={customerScope} /> : null
          ) : (
            <section
              className="erp-dev-area-tools"
              aria-label={`${presentation.title}工具`}
            >
              <DevToolTable
                ariaLabel={`${presentation.title}工具清单`}
                items={items}
              />
            </section>
          )}
        </div>
        {isDevelopmentResources ? (
          <section
            hidden={resourceView !== 'relationships'}
            id="dev-development-resources-panel-relationships"
            aria-label="架构与数据"
          >
            <Link className="erp-dev-reading-link" to="/__dev/integration?view=architecture&architecture=entities">采购表关系</Link>
            <DevProjectRelationships active={resourceView === 'relationships'} />
          </section>
        ) : null}
        {isDelivery ? (
          <section
            hidden={activeView !== 'environments'}
            id="dev-delivery-panel-environments"
            aria-label="环境证据"
          >
            {activeView === 'environments' ? (
              <>
                <Link className="erp-dev-reading-link" to={`/__dev/testing?${new URLSearchParams({ ...Object.fromEntries(searchParams), view: 'server', section: 'targets' })}`}>返回环境核验</Link>
                <DevEnvironmentEvidencePanel />
              </>
            ) : null}
          </section>
        ) : null}
      </main>
    </div>
  )
}
