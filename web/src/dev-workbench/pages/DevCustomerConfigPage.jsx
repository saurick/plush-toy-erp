import React, { useEffect } from 'react'
import { Alert, Button, Tag, Typography } from 'antd'
import { WorkbenchSurface, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import { CustomerConfigReview } from './customer-config/CustomerConfigReview.jsx'
import { ReleasePanel } from './customer-config/ReleasePanel.jsx'
import { ValidationPanel } from './customer-config/ValidationPanel.jsx'
import {
  CustomerPackageSelector,
  MissingCustomerPanel,
} from './customer-config/presentation.jsx'
import {
  VALIDATION_TASK, REVIEW_EXTENSIONS, resolveCustomerConfigLocation,
} from './customer-config/navigation.mjs'
import { useCustomerConfigOperations } from './customer-config/useCustomerConfigOperations.mjs'
import { useCustomerConfigRoute } from './customer-config/useCustomerConfigRoute.mjs'
import './customer-config/customer-config-workflow.css'

import { CUSTOMER_EXTENSION_VIEW, CUSTOMER_IMPACT_VIEW } from '../config/devCustomerConfigRoute.mjs'

const { Title } = Typography

function CustomerConfigTaskContent({ route, operations, controlsHost }) {
  const { overview, activeTask } = route
  return (
    <>
      {operations.historyState.status === 'error' ? (
        <Alert
          type="warning"
          showIcon
          message="操作历史暂不可读"
          description={operations.historyState.error}
          action={
            <Button onClick={operations.retryRead}>
              重试读取
            </Button>
          }
        />
      ) : null}
      {activeTask === VALIDATION_TASK ? (
        <ValidationPanel
          controlsHost={controlsHost}
          route={route}
          dryRunState={operations.dryRunState}
          onReload={operations.retryRead}
        />
      ) : (
        <ReleasePanel
          controlsHost={controlsHost}
          importSummary={overview.importSummary}
          releaseState={operations.releaseState}
          releaseBatchesState={operations.releaseBatchesState}
          releaseBatch={operations.releaseBatch}
          deploymentTarget={operations.releaseTarget}
          onDeploymentTargetChange={operations.setReleaseTarget}
          onReleaseBatchChange={route.selectReleaseBatch}
          onRetryRead={operations.retryRead}
        />
      )}
    </>
  )
}

export default function DevCustomerConfigPage() {
  const route = useCustomerConfigRoute()
  const { overview, activeTask } = route
  const operations = useCustomerConfigOperations({
    activeTask,
    overview,
    requestedReleaseBatch: route.requestedReleaseBatch,
  })
  const { releaseBatch, releaseBatchesState } = operations
  const isMissingCustomer = overview.status !== 'ready'

  useEffect(() => {
    if (
      releaseBatchesState.status === 'success' &&
      route.requestedReleaseBatch &&
      !releaseBatch
    ) {
      route.selectReleaseBatch('', { replace: true })
    }
  }, [releaseBatch, releaseBatchesState.status, route])

  const scope = (
    <section
      className="erp-dev-workbench-scope erp-dev-customer-context"
      aria-label="客户配置范围"
    >
      <CustomerPackageSelector
        overview={overview}
        onChange={route.selectCustomer}
      />
      {!isMissingCustomer ? (
        <Tag>{overview.customerPackageSummary.status === 'draft' ? '工作区草案' : '工作区候选'}</Tag>
      ) : null}
    </section>
  )
  return (
    <main className="erp-dev-customer-page erp-dev-workspace-page erp-dev-tool-page erp-dev-delivery-workspace">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-customer-header"
        title={
          <Title className="erp-dev-customer-title" level={1}>客户配置</Title>
        }
        primaryNavigation={isMissingCustomer}
        onWorkspaceViewChange={(view) => {
          route.selectView(resolveCustomerConfigLocation(view.search).activeSection)
          return true
        }}
      >
        <DevReadingReturn />
      </DevPageHeader>

      <section
        className="erp-dev-customer-workspace"
        id={isMissingCustomer ? undefined : `dev-customer-panel-${activeTask}`}
        role={isMissingCustomer ? undefined : 'tabpanel'}
        aria-label={isMissingCustomer ? undefined : (route.activeSection === REVIEW_EXTENSIONS ? CUSTOMER_EXTENSION_VIEW : CUSTOMER_IMPACT_VIEW).label}
      >
        {isMissingCustomer ? (
          <div className="erp-workbench-stack">
            <WorkbenchToolbar surface>{scope}</WorkbenchToolbar>
            <WorkbenchSurface><MissingCustomerPanel overview={overview} /></WorkbenchSurface>
          </div>
        ) : (
          <CustomerConfigReview key={overview.customerKey} route={route} scope={scope}>
            {(controlsHost) => <CustomerConfigTaskContent route={route} operations={operations} controlsHost={controlsHost} />}
          </CustomerConfigReview>
        )}
      </section>
    </main>
  )
}
