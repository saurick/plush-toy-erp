import './delivery/delivery-workflow.css'
import { CloudUploadOutlined, DeploymentUnitOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Tooltip, Typography } from 'antd'
import { CurrentDeliveryOperations } from './delivery/version/CurrentDeliveryOperations.jsx'
import { useVersionCenter } from './delivery/version/useVersionCenter.jsx'
import { ExecutionModal } from './delivery/version/ExecutionModal.jsx'
import { OperationDrawer } from './delivery/version/OperationDrawer.jsx'
import { ReleaseModal } from './delivery/version/ReleaseModal.jsx'
import {
  issueDescription,
} from './delivery/version/shared.jsx'
import SupplementalHelp from '@/common/components/help/SupplementalHelp.jsx'
import Tabs from '@/common/components/navigation/SlidingTabs'
import AppSelect from '@/common/components/select/AppSelect'
import DevCustomerScopeSelector from '../components/DevCustomerScopeSelector.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevTaskNav from '../components/DevTaskNav.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'

import {
  DEV_DELIVERY_TARGETS,
} from '../config/devDelivery.mjs'

const { Text, Title } = Typography
const deploymentEnvironmentOptions = DEV_DELIVERY_TARGETS.map(({ key, label }) => ({ value: key, label }))

export default function DevVersionCenterPage() {
  const {
    actionKey,
    activeView,
    canDispatch,
    clearOperationDetailFocusRestoreTimer,
    closeOperationDetail,
    confirmOperation,
    confirmationText,
    customerReady,
    customerScope,
    deliveryProviderName,
    dispatchExplanation,
    isMutationRunning,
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
    performAction,
    refresh,
    refreshBusy,
    refreshStatusText,
    releaseModalOpen,
    releaseVersion,
    renderOperationActions,
    repository,
    restoreOperationDetailTriggerFocus,
    selectView,
    selectedTargetDefinition,
    selectedTargetKey,
    setConfirmOperation,
    setConfirmationText,
    setReleaseModalOpen,
    setSelectedTargetKey,
    submitRelease,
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
              ? `${loadError}；当前保留上次结果，写操作已停用。`
              : loadError
          }
        />
      ) : null}
      {summary?.issues?.length > 0 ? (
        <Alert
          className="erp-dev-version-evidence-alert"
          type="warning"
          showIcon
          message="状态核对不完整，相关写操作按已证明范围停用"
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
        compact={activeView !== 'versions'}
        openOperationDetail={openOperationDetail}
        renderOperationActions={renderOperationActions}
      />

    </div>
  )
  const workspaceItems = buildWorkspaceItems(notices)

  return (
    <div ref={workspaceRef} className="erp-dev-hub-page erp-dev-workspace-page erp-dev-tool-page erp-dev-version-page erp-dev-delivery-workspace">
      <DevPageNav />
      <DevReadingReturn
        ready={customerReady && !refreshBusy && (summaryFresh || Boolean(loadError))}
        restoreBeforeReady={customerReady}
      />
      <DevPageHeader
        className="erp-dev-hub-header erp-dev-version-header"
        title={
          <div className="erp-dev-version-header__title">
            <div className="erp-dev-hub-header__copy">
              <span className="erp-dev-hub-header__icon">
                <DeploymentUnitOutlined aria-hidden="true" />
              </span>
              <Title level={1} className="erp-dev-hub-title">
                版本与环境
              </Title>
            </div>
          </div>
        }
        workspaceNavigationDisabled={isMutationRunning}
        onWorkspaceViewChange={({ search }, active) => {
          if (!active) selectView(new URLSearchParams(search).get('view') || 'versions')
          return true
        }}
        tools={
          <div className="erp-dev-version-header-actions erp-dev-workbench-tools">
            {['versions', 'overview'].includes(activeView) ? (
              <Tooltip title={canDispatch ? '' : dispatchExplanation}>
                <Button
                  type={activeView === 'overview' ? 'primary' : 'default'}
                  icon={<CloudUploadOutlined aria-hidden="true" />}
                  disabled={!canDispatch}
                  onClick={() => setReleaseModalOpen(true)}
                >
                  生成发布制品
                </Button>
              </Tooltip>
            ) : null}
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
      />

      <main className="erp-dev-hub-shell erp-dev-version-shell">
        <section
          className="erp-dev-workbench-header-context erp-dev-version-context"
          aria-label="版本发布范围"
        >
          <DevCustomerScopeSelector
            compact
            label="客户"
            note=""
            scope={customerScope}
            onChange={customerScope.selectCustomer}
            disabled={isMutationRunning}
            invalidDescription="当前甲方没有登记发布目标；版本、部署、回滚与目标状态读取均已停止。"
          />

          <div className="erp-dev-version-target-context">
            <AppSelect
              className="erp-dev-version-target-select"
              label="部署环境"
              value={selectedTargetKey}
              allowClear={false /* 不可清空：版本、部署和回执始终以已登记环境为范围。 */}
              virtual={false}
              disabled={isMutationRunning}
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
        </section>

        <section
          className="erp-dev-version-workspace"
          aria-label="版本发布工作区"
        >
          {['pipeline', 'history'].includes(activeView) ? (
            <DevTaskNav
              compact
              idPrefix="dev-version"
              ariaLabel="耗时与记录内容"
              items={[
                { value: 'pipeline', label: '发布与部署耗时' },
                { value: 'history', label: '操作记录' },
              ]}
              value={activeView}
              onChange={(view) => {
                if (view !== activeView) selectView(view)
              }}
              disabled={isMutationRunning}
            />
          ) : null}
          <Tabs
            id="dev-version"
            renderTabBar={() => null}
            activeKey={activeView}
            items={workspaceItems}
            onChange={selectView}
          />
        </section>

      </main>

      <ReleaseModal
        actionKey={actionKey}
        canDispatch={canDispatch}
        deliveryProviderName={deliveryProviderName}
        releaseModalOpen={releaseModalOpen}
        releaseVersion={releaseVersion}
        repository={repository}
        setReleaseModalOpen={setReleaseModalOpen}
        submitRelease={submitRelease}
        summaryFresh={summaryFresh}
      />

      <OperationDrawer
        renderOperationActions={renderOperationActions}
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

      <ExecutionModal
        actionKey={actionKey}
        confirmOperation={confirmOperation}
        confirmationText={confirmationText}
        performAction={performAction}
        setConfirmOperation={setConfirmOperation}
        setConfirmationText={setConfirmationText}
        summaryFresh={summaryFresh}
      />
    </div>
  )
}
