import React, { useEffect } from 'react'
import { SettingOutlined } from '@ant-design/icons'
import { Alert, Button, Space, Tag, Typography } from 'antd'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import DevTaskNav from '../components/DevTaskNav.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import { CustomerConfigReview } from './customer-config/CustomerConfigReview.jsx'
import { ReleasePanel } from './customer-config/ReleasePanel.jsx'
import { ValidationPanel } from './customer-config/ValidationPanel.jsx'
import {
  CustomerPackageSelector,
  MissingCustomerPanel,
} from './customer-config/presentation.jsx'
import {
  CUSTOMER_CONFIG_TASKS, RELEASE_TASK, REVIEW_TASK, VALIDATION_TASK,
} from './customer-config/navigation.mjs'
import { useCustomerConfigOperations } from './customer-config/useCustomerConfigOperations.mjs'
import { useCustomerConfigRoute } from './customer-config/useCustomerConfigRoute.mjs'
import './customer-config/customer-config-workflow.css'

const { Title } = Typography

function CustomerConfigTaskContent({ route, operations }) {
  const { overview, activeTask } = route

  if (overview.status !== 'ready') return <MissingCustomerPanel overview={overview} />

  if (activeTask === VALIDATION_TASK) {
    return (
      <ValidationPanel
        route={route}
        dryRunState={operations.dryRunState}
        onReload={operations.retryRead}
      />
    )
  }

  if (activeTask === RELEASE_TASK) {
    return (
      <ReleasePanel
        importSummary={overview.importSummary}
        releaseState={operations.releaseState}
        releaseBatchesState={operations.releaseBatchesState}
        releaseBatch={operations.releaseBatch}
        deploymentTarget={operations.releaseTarget}
        onDeploymentTargetChange={operations.setReleaseTarget}
        onReleaseBatchChange={route.selectReleaseBatch}
        onRetryRead={operations.retryRead}
        onReviewConfig={() => route.navigate(REVIEW_TASK)}
      />
    )
  }

  return (
    <CustomerConfigReview
      route={route}
    />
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

  return (
    <main className="erp-dev-customer-page erp-dev-workspace-page erp-dev-tool-page erp-dev-delivery-workspace">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-customer-header"
        title={
          <div className="erp-dev-customer-header__copy">
            <Space align="center" size={10}>
              <SettingOutlined className="erp-dev-customer-header__icon" />
              <Title className="erp-dev-customer-title" level={1}>
                客户配置
              </Title>
            </Space>
          </div>
        }
        primaryNavigation
        navigation={
          !isMissingCustomer ? (
            <DevTaskNav
              compact
              level="primary"
              idPrefix="dev-customer"
              className="erp-dev-customer-journey"
              ariaLabel="客户配置视图"
              items={CUSTOMER_CONFIG_TASKS}
              value={activeTask}
              onChange={(task) => {
                route.navigate(task)
              }}
            />
          ) : null
        }
      >
        <DevReadingReturn />
        <section
          className="erp-dev-workbench-header-context erp-dev-customer-context"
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
      </DevPageHeader>

      {activeTask !== REVIEW_TASK && operations.historyState.status === 'error' ? (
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
      <section
        className="erp-dev-customer-workspace"
        id={isMissingCustomer ? undefined : `dev-customer-panel-${activeTask}`}
        role={isMissingCustomer ? undefined : 'tabpanel'}
        aria-labelledby={
          isMissingCustomer ? undefined : `dev-customer-tab-${activeTask}`
        }
      >
        <CustomerConfigTaskContent
          key={overview.customerKey}
          route={route}
          operations={operations}
        />
      </section>
    </main>
  )
}
