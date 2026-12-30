import './delivery/delivery-workflow.css'
import { useState } from 'react'
import { Alert, Space, Tag, Typography } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { useDrillRecovery } from './delivery/recovery/useDrillRecovery.jsx'
import { DrillDrawer } from './delivery/recovery/DrillDrawer.jsx'
import { DrillsPanel } from './delivery/recovery/DrillsPanel.jsx'
import BackupRetentionPanel from './delivery/recovery/BackupRetentionPanel.jsx'
import { SecurityPanel } from './delivery/recovery/SecurityPanel.jsx'
import { DrillDetail, RestoreEvidence } from './delivery/recovery/shared.jsx'
import DevCustomerScopeSelector from '../components/DevCustomerScopeSelector.jsx'
import DevPageHeader, { DevPageRefresh } from '../components/DevPageHeader.jsx'
import DevEvidenceTaskDraft from '../components/DevEvidenceTaskDraft.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import { useWorkbenchPanelFocus, WorkbenchFacts, WorkbenchNotice, WorkbenchSection, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import {
  DEV_DELIVERY_TARGETS,
  deliveryViewIssues,
  shortGitSha,
} from '../config/devDelivery.mjs'

const { Text, Title } = Typography
const RETENTION_ENVIRONMENTS = { 'demo-133': 'demo', 'customer-test-133': 'test', 'production-133': 'erp' }

export default function DevDrillRecoveryPage() {
  const [backup, setBackup] = useState(null)
  const drawer = useWorkbenchPanelFocus()
  const {
    activeView,
    customerReady,
    customerScope,
    loadError,
    loading,
    overview,
    publicHealthy,
    recoveryReady,
    refresh,
    refreshing,
    runtimeProven,
    searchParams,
    selectView,
    selectedDrillKey,
    setSelectedDrillKey,
    stale,
    statusText,
    summary,
  } = useDrillRecovery()
  const [requestedDrill, ...otherDrills] = searchParams.getAll('drill')
  const [requestedTarget, ...otherTargets] = searchParams.getAll('target')
  const receiptView = activeView === 'drills' && requestedDrill === 'backup-restore-isolated' && otherDrills.length === 0
  const receiptTarget = otherTargets.length === 0 && DEV_DELIVERY_TARGETS.find(({ key }) => key === requestedTarget)
  const issues = deliveryViewIssues(
    summary,
    receiptView ? 'receipt' : activeView,
    receiptView ? receiptTarget?.key : overview.target.key
  )
  const matchingDrill = receiptView && receiptTarget && overview.target.key === receiptTarget.key &&
    overview.target.customer === customerScope.customerKey
    ? overview.drills.find(({ key }) => key === requestedDrill)
    : null
  const receipt = summary?.recovery?.backupRestore
  const draft = receiptView && receiptTarget && customerReady && !loading && !refreshing && !stale
    ? [
        `请核对${receiptTarget.label}的隔离恢复证据。`,
        matchingDrill && receipt?.target === receiptTarget.key && receipt.customer === customerScope.customerKey
          ? `核对备份编号 ${receipt.backupId} 和运行版本 ${shortGitSha(receipt.releaseVersion)} 是否匹配。`
          : '先核对目标、客户、运行版本和同一批次的备份编号。',
        '分别列出数据库、附件、业务读取的已核验项和缺项。只整理证据，不执行恢复或切回。',
      ].join(' ')
    : null
  const backupTarget = backup && DEV_DELIVERY_TARGETS.find(({ key }) => RETENTION_ENVIRONMENTS[key] === backup.environment)
  const backupIssue = backupTarget && deliveryViewIssues(summary, 'receipt', backupTarget.key)
    .map(({ message }) => message).join('；')
  const backupMatched = backup && receipt && backup.name === receipt.backupId &&
    backup.environment === RETENTION_ENVIRONMENTS[overview.target.key] &&
    receipt.target === overview.target.key && receipt.customer === overview.target.customer &&
    receipt.environment === overview.target.trialTarget &&
    (receipt.coverage !== 'database-and-attachments' || backup.location === '数据库与附件')
  const openDrill = (key, trigger, backupRow = null) => {
    drawer.remember(trigger)
    setBackup(backupRow)
    setSelectedDrillKey(key)
  }
  const scope = (
    <section
      className="erp-dev-workbench-scope"
      aria-label="安全与恢复范围"
    >
      <DevCustomerScopeSelector
        compact
        label="客户"
        note=""
        scope={customerScope}
        onChange={customerScope.selectCustomer}
        invalidDescription="当前甲方没有登记交付目标，暂时无法读取演练状态。"
      />
      <Tag>只读核验</Tag>
      <Text type="secondary" role="status" aria-live="polite">{statusText}</Text>
    </section>
  )
  return (
    <div className="erp-dev-hub-page erp-dev-workspace-page erp-dev-tool-page erp-dev-recovery-page erp-dev-delivery-workspace">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-hub-header"
        title={
          <div className="erp-dev-hub-header__copy">
            <Title level={1} className="erp-dev-hub-title">
              安全与恢复
            </Title>
          </div>
        }
      >
        <DevPageRefresh label="核验目标" loading={loading || refreshing} disabled={!customerReady} onClick={refresh} />
        <DevReadingReturn />
      </DevPageHeader>

      <main className="erp-workbench-stack">
        {loadError ? (
          <Alert
            type={summary ? 'warning' : 'error'}
            showIcon
            message={summary ? '最新状态核对失败' : '交付证据暂不可用'}
            description={
              summary
                ? `${loadError}；当前只保留上次结果，不据此启动写操作。`
                : loadError
            }
          />
        ) : null}
        {issues.length > 0 ? (
          <Alert
            type="warning"
            showIcon
            message={stale ? '上次核验发现的问题' : '部分核验证据未能取得'}
            description={issues
              .map((issue) => issue.message)
              .join('；')}
          />
        ) : null}

        <SecurityPanel scope={activeView === 'security' && scope} activeView={activeView} selectView={selectView} customerKey={customerScope.customerKey} overview={overview} stale={stale} summary={summary}>
          {summary && activeView === 'security' ? (
            <WorkbenchSection
              flat
              title="核验对象"
              aria-label={stale ? '上次读取的恢复准备度' : '当前恢复准备度'}
            >
              <WorkbenchFacts
                className="erp-dev-delivery-summary"
                items={[
                  {
                    label: '环境',
                    value: (
                      <Space wrap size={6}>
                        <Text strong>{overview.target.label}</Text>
                        <Text code>{overview.target.key}</Text>
                      </Space>
                    ),
                  },
                  {
                    label: '运行版本',
                    value: (
                      <Space wrap size={6}>
                        <Text code>{shortGitSha(overview.currentSha)}</Text>
                        <Tag color={stale ? 'default' : runtimeProven ? 'success' : 'warning'}>
                          {stale ? '上次读取，待核对' : runtimeProven ? '前后端一致' : '身份未证明'}
                        </Tag>
                      </Space>
                    ),
                  },
                  {
                    label: '公网入口',
                    value: (
                      <Tag color={stale ? 'default' : publicHealthy ? 'success' : 'warning'}>
                        {stale ? '当前状态待核对' : publicHealthy ? '验证通过' : '证据未完成'}
                      </Tag>
                    ),
                  },
                ]}
              />
              {stale ? (
                <Text type="secondary">以上目标和版本来自上次读取，当前状态尚未核实。</Text>
              ) : !recoveryReady ? (
                <Text type="secondary">先补齐目标、版本或公网入口证据</Text>
              ) : null}
            </WorkbenchSection>
          ) : null}
        </SecurityPanel>
        {receiptView ? (
          <WorkbenchSection
            separate
            aria-label="隔离恢复回执"
            controls={(
              <WorkbenchToolbar>
                {scope}
                <span>{receiptTarget?.label}</span>
                <ToolbarButton onClick={() => selectView('drills')}>查看演练清单</ToolbarButton>
                {draft ? <DevEvidenceTaskDraft key={receiptTarget.key} task="补证" text={draft} /> : null}
              </WorkbenchToolbar>
            )}
          >
            {matchingDrill ? (
              <DrillDetail drill={matchingDrill} refreshing={loading || refreshing} disabled={!customerReady} onRefresh={refresh} stale={stale} />
            ) : (
              <>
                <RestoreEvidence refreshing={loading || refreshing} />
                <WorkbenchNotice
                  tone={loading || refreshing ? 'loading' : 'info'}
                  title={loading || refreshing ? '正在核对恢复回执' : '尚未取得此目标的隔离恢复回执'}
                  description="恢复回执按客户、环境和运行版本核对。"
                />
              </>
            )}
          </WorkbenchSection>
        ) : (
          <DrillsPanel
            scope={activeView === 'drills' && scope}
            activeView={activeView}
            hasSummary={Boolean(summary)}
            reading={loading || refreshing}
            overview={overview}
            onOpenDrill={openDrill}
            stale={stale}
          />
        )}
        <section
          hidden={activeView !== 'backups'}
          id="dev-recovery-panel-backups"
          role="tabpanel"
          aria-labelledby="dev-recovery-tab-backups"
        >
          <BackupRetentionPanel scope={activeView === 'backups' && scope} selectedKey={selectedDrillKey ? backup?.id : undefined} retention={summary?.retention} stale={stale} onOpenBackup={(row, trigger) => openDrill('backup-restore-isolated', trigger, row)} />
        </section>
      </main>
      <DrillDrawer
        customerReady={customerReady}
        loading={loading}
        overview={overview}
        refresh={refresh}
        refreshing={refreshing}
        selectedDrillKey={selectedDrillKey}
        backup={backup}
        backupMatched={backupMatched}
        backupIssue={backupIssue}
        onClose={() => { drawer.close(); setSelectedDrillKey('') }}
        onAfterOpen={drawer.afterOpenChange}
        stale={stale}
      />
    </div>
  )
}
