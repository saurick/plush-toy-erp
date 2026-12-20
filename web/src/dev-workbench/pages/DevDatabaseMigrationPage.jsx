import './delivery/delivery-workflow.css'
import {
  DatabaseOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import { Alert, Button, Space, Typography } from 'antd'
import { WorkbenchSurface } from '../components/WorkbenchPattern.jsx'
import { useDatabaseMigration } from './delivery/migration/useDatabaseMigration.jsx'
import { MigrationOperationDrawer } from './delivery/migration/MigrationOperationDrawer.jsx'
import { MigrationConfirmation } from './delivery/migration/MigrationConfirmation.jsx'
import { MigrationHistoryPanel } from './delivery/migration/MigrationHistoryPanel.jsx'
import { MigrationRuntimePanel } from './delivery/migration/MigrationRuntimePanel.jsx'
import { MigrationUpgradePanel } from './delivery/migration/MigrationUpgradePanel.jsx'
import {
  MIGRATION_VIEW_ITEMS,
  StatusTag,
  issueText,
} from './delivery/migration/shared.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import DevTaskNav from '../components/DevTaskNav.jsx'
import DevVerificationEvidence from '../components/DevVerificationEvidence.jsx'
import {
  createDatabaseMigrationIdempotencyKey,
  databaseMigrationRecoveryComplete,
} from '../config/devDatabaseMigration.mjs'

const { Text, Title } = Typography

export default function DevDatabaseMigrationPage() {
  if (import.meta.env.PLUSH_STANDALONE_WORKBENCH) {
    return (
      <div className="erp-dev-hub-page erp-dev-workspace-page erp-dev-tool-page">
        <DevPageNav />
        <DevPageHeader
          className="erp-dev-hub-header"
          title={<Title level={1}>交付核对</Title>}
        />
        <p>133 各环境的迁移随固定版本发布执行，下面保留实际版本、恢复核验与完整回执。本机开发库的迁移通过本机迁移命令办理。</p>
        <DevVerificationEvidence />
      </div>
    )
  }
  return <LocalDatabaseMigrationPage />
}

function LocalDatabaseMigrationPage() {
  const {
    actionKey,
    activeOperation,
    activeView,
    canPrepare,
    canRestart,
    columns,
    confirmationOperation,
    confirmationText,
    detailUnavailable,
    initialLoading,
    isLatest,
    loadError,
    migrationFlow,
    operationDetail,
    operations,
    pathOperation,
    currentExecutionVerified,
    latestCandidateOperation,
    pendingFiles,
    performAction,
    planStatus,
    readbackId,
    readbackOperation,
    readingOperation,
    readOnly,
    readyOperation,
    recoveryActive,
    refresh,
    refreshBusy,
    refreshStatusText,
    runtime,
    runtimeState,
    selectView,
    setConfirmationOperation,
    setConfirmationText,
    setOperationDetail,
    summary,
    summaryFresh,
    target,
    toolState,
    tools,
    upgradeState,
    versionsMatch,
  } = useDatabaseMigration()

  const migrationTabs = (
    <DevTaskNav
      compact
      wrap
      idPrefix="dev-migration"
      ariaLabel="数据库迁移视图"
      className="erp-dev-delivery-taskbar"
      items={MIGRATION_VIEW_ITEMS}
      value={activeView}
      onChange={selectView}
    />
  )
  const start = (action) => performAction(action, { action, idempotencyKey: createDatabaseMigrationIdempotencyKey(action) })

  return (
    <div className="erp-dev-hub-page erp-dev-workspace-page erp-dev-tool-page erp-dev-database-migration-page erp-dev-delivery-workspace">
      <DevPageNav />
      <DevPageHeader
        primaryNavigation={recoveryActive}
        className="erp-dev-hub-header"
        title={
          <div className="erp-dev-hub-header__copy">
            <span className="erp-dev-hub-header__icon">
              <DatabaseOutlined aria-hidden="true" />
            </span>
            <Title level={1} className="erp-dev-hub-title">
              {recoveryActive ? '数据库迁移' : '交付核对'}
            </Title>
          </div>
        }
        navigation={recoveryActive ? migrationTabs : null}
        tools={
          <Space className="erp-dev-workbench-tools" direction="vertical" size={4}>
            <Button
              icon={<ReloadOutlined aria-hidden="true" />}
              loading={refreshBusy}
              onClick={refresh}
            >
              刷新状态
            </Button>
            <Text type="secondary" role="status" aria-live="polite">
              {refreshStatusText}
            </Text>
          </Space>
        }
      />

      <main className="erp-workbench-stack">
        {!recoveryActive && <WorkbenchSurface kind="operations">{migrationTabs}</WorkbenchSurface>}
        {recoveryActive ? (
          summaryFresh && !readbackId && databaseMigrationRecoveryComplete(summary) ? (
            <Alert
              type="success"
              showIcon
              message="数据库与本地后端已经恢复"
              description="业务页面与工作台操作已恢复。"
            />
          ) : (
            <Alert
              type="info"
              showIcon
              message="当前处于数据库迁移恢复模式"
              description="可切换左侧菜单查阅文档、设计和其他本地资料。业务请求及其他工作台接口暂不可用；请按下方提示恢复服务并刷新状态。"
            />
          )
        ) : null}
        {loadError ? (
          <Alert
            type={summary ? 'warning' : 'error'}
            showIcon
            message={summary ? '最新状态核对失败' : '数据库迁移页不可用'}
            description={
              summary
                ? `${loadError}；当前保留上次结果，写操作已停用。`
                : loadError
            }
          />
        ) : null}
        {summary?.issues?.length > 0 ? (
          <Alert
            type="warning"
            showIcon
            message="候选版本检查未通过"
            description={issueText(summary.issues)}
          />
        ) : null}
        {tools?.status === 'blocked' && !isLatest && activeView !== 'runtime' ? (
          <Alert
            type="warning"
            showIcon
            message="迁移准备环境未就绪"
            description={`未就绪项目：${tools.checks
              .filter((check) => check.status === 'blocked')
              .map((check) => check.label)
              .join('、')}；请在运行检查处理后刷新。`}
            action={
              <Button onClick={() => selectView('runtime')}>查看运行检查</Button>
            }
          />
        ) : null}
        {activeOperation && (activeView !== 'migration' || activeOperation !== pathOperation) ? (
          <div className="erp-dev-migration-pending" role="status">
            <Text strong>
              {activeOperation.kind === 'migration'
                ? '当前数据库升级'
                : '当前后端恢复'}
            </Text>
            <StatusTag
              status={activeOperation.status}
              issues={activeOperation.issues}
            />
            {activeView !== 'migration' ? (
              <Button onClick={() => selectView('migration')}>
                查看当前操作
              </Button>
            ) : null}
          </div>
        ) : null}

        <MigrationUpgradePanel
          actionKey={actionKey}
          activeOperation={activeOperation}
          activeView={activeView}
          latestCandidateOperation={latestCandidateOperation}
          canRestart={canRestart}
          canPrepare={canPrepare}
          migrationFlow={migrationFlow}
          onPrepare={() => start('prepare')}
          onRestart={() => start('restart')}
          onReadback={readbackOperation}
          onViewOperation={setOperationDetail}
          pathOperation={pathOperation}
          currentExecutionVerified={currentExecutionVerified}
          planStatus={planStatus}
          readbackId={readbackId}
          readingOperation={readingOperation}
          readOnly={readOnly}
          readyOperation={readyOperation}
          setConfirmationOperation={setConfirmationOperation}
          setConfirmationText={setConfirmationText}
          summary={summary}
          summaryFresh={summaryFresh}
          upgradeState={upgradeState}
          versionsMatch={versionsMatch}
        />
        <MigrationRuntimePanel
          activeView={activeView}
          versionsMatch={versionsMatch}
          pendingFiles={pendingFiles}
          runtime={runtime}
          runtimeState={runtimeState}
          summaryFresh={summaryFresh}
          target={target}
          toolState={toolState}
          tools={tools}
        />
        <MigrationHistoryPanel
          onOpen={setOperationDetail}
          activeView={activeView}
          columns={columns}
          initialLoading={initialLoading}
          operations={operations}
        />
        {detailUnavailable ? <Alert type="warning" showIcon message="这条操作记录暂不可读" /> : null}
      </main>

      <MigrationConfirmation
        actionKey={actionKey}
        confirmationOperation={confirmationOperation}
        confirmationText={confirmationText}
        performAction={performAction}
        readOnly={readOnly}
        readyOperation={readyOperation}
        setConfirmationOperation={setConfirmationOperation}
        setConfirmationText={setConfirmationText}
        summaryFresh={summaryFresh}
      />

      <MigrationOperationDrawer
        operationDetail={operationDetail}
        setOperationDetail={setOperationDetail}
      />
    </div>
  )
}
