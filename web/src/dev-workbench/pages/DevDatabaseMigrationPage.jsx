import './delivery/delivery-workflow.css'
import {
  CopyOutlined,
  DatabaseOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import { Alert, Button, Space, Typography } from 'antd'
import { copyTextToClipboard } from '@/common/utils/clipboard.mjs'
import { message } from '@/common/utils/antdApp'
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
import DevStaticGuidance from '../components/DevStaticGuidance.jsx'
import DevVerificationEvidence from '../components/DevVerificationEvidence.jsx'
import {
  buildDatabaseMigrationHandoff,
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
          title={<Title level={1}>数据库迁移</Title>}
        />
        <p>133 各环境的迁移随固定版本发布执行，下面保留实际版本、恢复核验与完整回执。本机开发库的迁移准备请在本机工作台办理。</p>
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
  } = useDatabaseMigration()

  const copyHandoff = async () => {
    const operation = operationDetail || (readbackId ? operations.find(({ id }) => id === readbackId) : pathOperation) || latestCandidateOperation
    try {
      await copyTextToClipboard(buildDatabaseMigrationHandoff({
        summary, operation, summaryFresh, planStatus, readbackPending: Boolean(readbackId),
      }))
      message.success('已复制 Codex 排障交接')
    } catch {
      message.error('未能复制交接，请检查浏览器的剪贴板权限')
    }
  }
  const start = (action) => performAction(action, { action, idempotencyKey: createDatabaseMigrationIdempotencyKey(action) })

  return (
    <div className="erp-dev-hub-page erp-dev-workspace-page erp-dev-tool-page erp-dev-database-migration-page erp-dev-delivery-workspace">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-hub-header"
        title={
          <div className="erp-dev-hub-header__copy">
            <span className="erp-dev-hub-header__icon">
              <DatabaseOutlined aria-hidden="true" />
            </span>
            <Title level={1} className="erp-dev-hub-title">
              数据库迁移
            </Title>
          </div>
        }
        navigation={
          <DevTaskNav
            compact
            idPrefix="dev-migration"
            ariaLabel="数据库迁移视图"
            className="erp-dev-delivery-taskbar"
            items={MIGRATION_VIEW_ITEMS}
            value={activeView}
            onChange={selectView}
          />
        }
        tools={
          <Space className="erp-dev-workbench-tools" direction="vertical" size={4}>
            <Space wrap>
              <Button
                icon={<ReloadOutlined aria-hidden="true" />}
                loading={refreshBusy}
                onClick={refresh}
              >
                刷新状态
              </Button>
              <Button icon={<CopyOutlined aria-hidden="true" />} onClick={copyHandoff}>复制 Codex 排障交接</Button>
            </Space>
            <Text type="secondary" role="status" aria-live="polite">
              {refreshStatusText}
            </Text>
          </Space>
        }
      />

      <main className="erp-dev-hub-shell erp-dev-database-migration-shell">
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
        {readOnly ? (
          <Alert
            type="info"
            showIcon
            message="局域网只读查看"
            description="可刷新状态和查看操作记录；准备迁移、升级与重启须在运行开发服务的本机执行。"
          />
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
        {tools?.status === 'blocked' && !isLatest ? (
          <Alert
            type="warning"
            showIcon
            message="迁移准备环境未就绪"
            description={`未就绪项目：${tools.checks
              .filter((check) => check.status === 'blocked')
              .map((check) => check.label)
              .join('、')}；请在运行检查处理后刷新。`}
            action={
              activeView !== 'runtime' ? (
                <Button
                  onClick={() => selectView('runtime')}
                >
                  查看运行检查
                </Button>
              ) : null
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
          onViewRuntime={() => selectView('runtime')}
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
        />
        <MigrationRuntimePanel
          activeView={activeView}
          isLatest={isLatest}
          pendingFiles={pendingFiles}
          runtime={runtime}
          runtimeState={runtimeState}
          summaryFresh={summaryFresh}
          target={target}
          toolState={toolState}
          tools={tools}
        />
        <MigrationHistoryPanel
          activeView={activeView}
          columns={columns}
          initialLoading={initialLoading}
          operations={operations}
        />
        {detailUnavailable ? <Alert type="warning" showIcon message="这条操作记录暂不可读" action={<Button onClick={() => setOperationDetail(null)}>返回操作记录</Button>} /> : null}

        <DevStaticGuidance title="固定安全边界" hint="数据库目标与执行限制">
          仅允许开发服务的本机或内网 DEV 页面和登记的
          shared-dev；浏览器不能提交数据库地址、账号、SQL、命令、路径或生产目标。准备与执行分开，中断后只记录结果待核对，禁止自动重试。
        </DevStaticGuidance>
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
