import './delivery/delivery-workflow.css'
import { Alert, Tag, Typography } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { WorkbenchToolbar, WorkbenchSurface } from '../components/WorkbenchPattern.jsx'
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
import DevPageHeader, { DevPageRefresh } from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'

import {
  DEV_DELIVERY_TARGETS,
  DEV_VERSION_CENTER_VIEW_HISTORY,
  DEV_VERSION_CENTER_VIEW_VERSIONS,
  deliveryViewIssues,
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

  const issues = deliveryViewIssues(summary, activeView, selectedTargetKey)
  const showVersions = activeView === DEV_VERSION_CENTER_VIEW_VERSIONS
  const pendingLabel = `${unprovenOperations.length} 条操作结果待核对`
  const checkResult = unprovenOperations.length > 0 && (
    <ToolbarButton aria-haspopup="dialog" onClick={(event) => openOperationDetail(unprovenOperations[0], event.currentTarget)}>核对结果</ToolbarButton>
  )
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
      {issues.length > 0 ? (
        <Alert
          className="erp-dev-version-evidence-alert"
          type="warning"
          showIcon
          message={summaryFresh ? issueDescription(issues) : `上次核验发现的问题 · ${issueDescription(issues)}`}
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
      {!showVersions && checkResult && <Alert type="warning" showIcon message={pendingLabel} action={checkResult} />}
      <CurrentDeliveryOperations
        operations={openOperations}
        openOperationDetail={openOperationDetail}
      />

    </div>
  )
  const { items: workspaceItems, viewControls } = buildWorkspaceItems(notices)

  return (
    <div ref={workspaceRef} className="erp-dev-hub-page erp-dev-workspace-page erp-dev-tool-page erp-dev-version-page erp-dev-delivery-workspace">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-hub-header erp-dev-version-header"
        title={
          <div className="erp-dev-version-header__title">
            <div className="erp-dev-hub-header__copy">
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
      >
        <DevPageRefresh label="刷新状态" loading={refreshBusy} disabled={!customerReady} onClick={refresh} />
        <DevReadingReturn
          compact
          ready={customerReady && !refreshBusy && (summaryFresh || Boolean(loadError))}
          restoreBeforeReady={customerReady}
        />
      </DevPageHeader>

      <main className="erp-workbench-stack">
        <WorkbenchToolbar
          surface
          role="region"
          className="erp-dev-version-context"
          aria-label="版本发布范围"
        >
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
              toolbar
              label="数据保留方式"
              content={selectedTargetDefinition.dataBoundary}
              placement="bottom"
            >
              {activeView !== DEV_VERSION_CENTER_VIEW_HISTORY && '数据保留方式'}
            </SupplementalHelp>
          </div>
          {showVersions && checkResult && (
            <div className="erp-workbench-toolbar__tools">
              <Tag color="warning" role="status" aria-label={pendingLabel}>{unprovenOperations.length} 条待核对</Tag>
              {checkResult}
            </div>
          )}
          {viewControls}
          <Text className="erp-dev-version-readback" type="secondary" role="status" aria-live="polite">{refreshStatusText}</Text>
        </WorkbenchToolbar>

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
