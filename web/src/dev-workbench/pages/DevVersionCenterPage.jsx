import './delivery/delivery-workflow.css'
import { DeploymentUnitOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Typography } from 'antd'
import { WorkbenchSurface } from '../components/WorkbenchPattern.jsx'
import { CurrentDeliveryOperations } from './delivery/version/CurrentDeliveryOperations.jsx'
import { useVersionCenter } from './delivery/version/useVersionCenter.jsx'
import { OperationDrawer } from './delivery/version/OperationDrawer.jsx'
import {
  issueDescription,
} from './delivery/version/shared.jsx'
import SupplementalHelp from '@/common/components/help/SupplementalHelp.jsx'
import Tabs from '@/common/components/navigation/SlidingTabs'
import AppSelect from '@/common/components/select/AppSelect'
import DevCustomerScopeSelector from '../components/DevCustomerScopeSelector.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'

import {
  DEV_DELIVERY_TARGETS,
} from '../config/devDelivery.mjs'

const { Text, Title } = Typography
const deploymentEnvironmentOptions = DEV_DELIVERY_TARGETS.map(({ key, label }) => ({ value: key, label }))

export default function DevVersionCenterPage() {
  const {
    activeView,
    clearOperationDetailFocusRestoreTimer,
    closeOperationDetail,
    customerReady,
    customerScope,
    loadError,
    openOperations,
    openOperationDetail,
    unprovenOperations,
    operationCachePresentation,
    operationDetail,
    operationDetailIdempotency,
    operationDetailLoading,
    operationDetailNeedsRetryCard,
    operationDetailView,
    operationPollError,
    operationReleaseMetricItems,
    operationServerDigest,
    operationTargetMetricItems,
    operationWebDigest,
    refresh,
    refreshBusy,
    refreshStatusText,
    restoreOperationDetailTriggerFocus,
    selectView,
    selectedTargetDefinition,
    selectedTargetKey,
    setSelectedTargetKey,
    summary,
    summaryFresh,
    buildWorkspaceItems,
    workspaceRef,
  } = useVersionCenter()

  const notices = (
    <div className="erp-dev-version-notices">
      {loadError ? (
        <Alert
          className="erp-dev-version-evidence-alert"
          type={summary ? 'warning' : 'error'}
          showIcon
          message={summary ? '最新状态核对失败' : '版本中心不可用'}
          description={
            summary
              ? `${loadError}，当前显示上次核对结果。`
              : loadError
          }
        />
      ) : null}
      {summary?.issues?.length > 0 ? (
        <Alert
          className="erp-dev-version-evidence-alert"
          type="warning"
          showIcon
          message="状态核对不完整"
          description={issueDescription(summary.issues)}
        />
      ) : null}
      {operationPollError ? (
        <Alert
          className="erp-dev-version-evidence-alert"
          type="warning"
          showIcon
          message="操作状态刷新暂时中断"
          description={`${operationPollError}；页面会继续有界重试，也可手动刷新状态。`}
        />
      ) : null}
      {unprovenOperations.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          message={`有 ${unprovenOperations.length} 条操作结果未证明，请先核对目标与原始回执`}
          action={<Button onClick={(event) => openOperationDetail(unprovenOperations[0], event.currentTarget)}>核对结果</Button>}
        />
      ) : null}
      <CurrentDeliveryOperations
        operations={openOperations}
        openOperationDetail={openOperationDetail}
      />

    </div>
  )
  const { items: workspaceItems, historyControls } = buildWorkspaceItems(notices)

  return (
    <div ref={workspaceRef} className="erp-dev-hub-page erp-dev-workspace-page erp-dev-tool-page erp-dev-version-page erp-dev-delivery-workspace">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-hub-header erp-dev-version-header"
        title={
          <div className="erp-dev-version-header__title">
            <div className="erp-dev-hub-header__copy">
              <span className="erp-dev-hub-header__icon">
                <DeploymentUnitOutlined aria-hidden="true" />
              </span>
              <Title level={1} className="erp-dev-hub-title">
                版本与发布
              </Title>
            </div>
          </div>
        }
        onWorkspaceViewChange={({ search }, active) => {
          if (!active) selectView(new URLSearchParams(search).get('view') || 'versions')
          return true
        }}
        tools={
          <div className="erp-dev-version-header-actions erp-dev-workbench-tools">
            <Button
              icon={<ReloadOutlined aria-hidden="true" />}
              loading={refreshBusy}
              disabled={!customerReady}
              onClick={refresh}
            >
              刷新状态
            </Button>
            <Text type="secondary" role="status" aria-live="polite">
              {refreshStatusText}
            </Text>
          </div>
        }
      >
        <DevReadingReturn
          compact
          ready={customerReady && !refreshBusy && (summaryFresh || Boolean(loadError))}
          restoreBeforeReady={customerReady}
        />
      </DevPageHeader>

      <main className="erp-workbench-stack">
        <WorkbenchSurface
          as="section"
          kind="operations"
          className="erp-dev-version-context"
          aria-label="版本发布范围"
        >
          <div className="erp-workbench-toolbar erp-dev-workbench-header-context">
            <DevCustomerScopeSelector
              compact
              label="客户"
              note=""
              scope={customerScope}
              onChange={customerScope.selectCustomer}
              invalidDescription="当前甲方没有登记发布目标；版本、部署、回滚与目标状态读取均已停止。"
            />

            <div className="erp-dev-version-target-context">
              <AppSelect
                className="erp-dev-version-target-select"
                label="部署环境"
                value={selectedTargetKey}
                allowClear={false /* 不可清空：版本、部署和回执始终以已登记环境为范围。 */}
                virtual={false}
                options={deploymentEnvironmentOptions}
                onChange={setSelectedTargetKey}
              />
              <SupplementalHelp
                label="数据保留方式"
                content={selectedTargetDefinition.dataBoundary}
                placement="bottom"
              >
                数据保留方式
              </SupplementalHelp>
            </div>
          </div>
          {historyControls}
        </WorkbenchSurface>

        <WorkbenchSurface
          as="section"
          className="erp-dev-version-workspace"
          aria-label="版本发布工作区"
        >
          <Tabs
            id="dev-version"
            renderTabBar={() => null}
            activeKey={activeView}
            items={workspaceItems}
            onChange={selectView}
          />
        </WorkbenchSurface>
      </main>

      <OperationDrawer
        clearOperationDetailFocusRestoreTimer={
          clearOperationDetailFocusRestoreTimer
        }
        closeOperationDetail={closeOperationDetail}
        operationCachePresentation={operationCachePresentation}
        operationDetail={operationDetail}
        operationDetailIdempotency={operationDetailIdempotency}
        operationDetailLoading={operationDetailLoading}
        operationDetailNeedsRetryCard={operationDetailNeedsRetryCard}
        operationDetailView={operationDetailView}
        operationReleaseMetricItems={operationReleaseMetricItems}
        operationServerDigest={operationServerDigest}
        operationTargetMetricItems={operationTargetMetricItems}
        operationWebDigest={operationWebDigest}
        restoreOperationDetailTriggerFocus={restoreOperationDetailTriggerFocus}
      />
    </div>
  )
}
