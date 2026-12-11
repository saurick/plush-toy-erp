import './delivery/delivery-workflow.css'
import { useState } from 'react'
import { ReloadOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import { Alert, Button, Space, Tag, Typography } from 'antd'
import { useDrillRecovery } from './delivery/recovery/useDrillRecovery.jsx'
import { DrillDrawer } from './delivery/recovery/DrillDrawer.jsx'
import { EmergencyPanel } from './delivery/recovery/EmergencyPanel.jsx'
import { DrillsPanel } from './delivery/recovery/DrillsPanel.jsx'
import BackupRetentionPanel from './delivery/recovery/BackupRetentionPanel.jsx'
import { SecurityPanel } from './delivery/recovery/SecurityPanel.jsx'
import { DrillDetail, RECOVERY_VIEWS } from './delivery/recovery/shared.jsx'
import DevCustomerScopeSelector from '../components/DevCustomerScopeSelector.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import DevTaskNav from '../components/DevTaskNav.jsx'
import DevVerificationEvidence from '../components/DevVerificationEvidence.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import { useWorkbenchDrawerFocus, WorkbenchFacts, WorkbenchNotice, WorkbenchSection } from '../components/WorkbenchPattern.jsx'
import {
  DEV_DELIVERY_TARGETS,
  shortGitSha,
} from '../config/devDelivery.mjs'

const { Text, Title } = Typography
const RETENTION_ENVIRONMENTS = { 'demo-133': 'demo', 'customer-test-133': 'test', 'production-133': 'erp' }

export default function DevDrillRecoveryPage() {
  const [backup, setBackup] = useState(null)
  const drawer = useWorkbenchDrawerFocus()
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
  const matchingDrill = receiptView && receiptTarget && overview.target.key === receiptTarget.key &&
    overview.target.customer === customerScope.customerKey
    ? overview.drills.find(({ key }) => key === requestedDrill)
    : null
  const proof = matchingDrill?.evidenceState
  const paired = proof?.coverage === 'database-and-attachments'
  const currentDatabaseProof = matchingDrill?.status === 'current' || paired
  const evidenceRows = [
    { name: '数据库恢复', backupId: currentDatabaseProof ? proof.operationId : '', result: currentDatabaseProof ? '数据库恢复有据' : '当前目标缺证' },
    { name: '附件恢复', backupId: paired ? proof.operationId : '', result: paired ? '附件恢复有据' : '当前目标缺证' },
    { name: '隔离恢复报告', backupId: proof?.operationId, result: proof?.note || '尚未取得此目标的隔离恢复回执' },
  ]
  const receipt = summary?.recovery?.backupRestore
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
  return (
    <div className="erp-dev-hub-page erp-dev-workspace-page erp-dev-tool-page erp-dev-recovery-page erp-dev-delivery-workspace">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-hub-header"
        title={
          <div className="erp-dev-hub-header__copy">
            <span className="erp-dev-hub-header__icon">
              <SafetyCertificateOutlined aria-hidden="true" />
            </span>
            <Title level={1} className="erp-dev-hub-title">
              安全与恢复
            </Title>
          </div>
        }
        primaryNavigation
        navigation={
          <DevTaskNav
            compact
            level="primary"
            className="erp-dev-delivery-taskbar"
            idPrefix="dev-recovery"
            ariaLabel="安全与恢复视图"
            items={RECOVERY_VIEWS.filter(({ value }) => value !== 'emergency')}
            value={activeView === 'emergency' ? 'security' : activeView}
            onChange={selectView}
          />
        }
        tools={
          <Space
            className="erp-dev-workbench-tools"
            direction="vertical"
            size={4}
            align="end"
          >
            <Space wrap>
              <Tag>只读核验</Tag>
              <Button type="link" onClick={() => selectView(activeView === 'emergency' ? 'security' : 'emergency')}>
                {activeView === 'emergency' ? '返回安全核验' : '应急指引'}
              </Button>
              <Button
                icon={<ReloadOutlined aria-hidden="true" />}
                loading={loading || refreshing}
                disabled={!customerReady}
                onClick={refresh}
              >
                核验目标
              </Button>
            </Space>
            <Text type="secondary" role="status" aria-live="polite">
              {statusText}
            </Text>
          </Space>
        }
      >
        <DevReadingReturn />
        <section
          className="erp-dev-workbench-header-context"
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
        </section>
      </DevPageHeader>

      <main className="erp-dev-hub-shell erp-dev-recovery-shell">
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
        {summary?.issues?.length > 0 ? (
          <Alert
            type="warning"
            showIcon
            message="部分交付证据未能取得"
            description={summary.issues
              .map((issue) => issue.message)
              .join('；')}
          />
        ) : null}

        {summary && activeView === 'security' ? (
          <WorkbenchSection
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

        <SecurityPanel activeView={activeView} customerKey={customerScope.customerKey} overview={overview} stale={stale} summary={summary} />
        {activeView === 'security' ? <DevVerificationEvidence compact /> : null}
        {receiptView ? (
          <WorkbenchSection
            title="隔离恢复回执"
            description={receiptTarget?.label}
            tools={<Button type="link" onClick={() => selectView('drills')}>查看演练清单</Button>}
          >
            <div className="erp-dev-tool-table-wrap">
              <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="成套恢复证据">
                <thead><tr><th scope="col">证据项</th><th scope="col">备份编号</th><th scope="col">回执结果</th></tr></thead>
                <tbody>
                  {evidenceRows.map(({ name, backupId, result }) => (
                    <tr key={name}>
                      <th scope="row">{name}</th>
                      <td>{backupId ? <code>{backupId}</code> : '待取证'}</td>
                      <td>{loading || refreshing ? stale ? `上次读回 · ${result}` : '正在核对' : result}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {matchingDrill ? (
              <DrillDetail drill={matchingDrill} refreshing={loading || refreshing} disabled={!customerReady} onRefresh={refresh} stale={stale} />
            ) : (
              <WorkbenchNotice
                tone={loading || refreshing ? 'loading' : 'info'}
                title={loading || refreshing ? '正在核对恢复回执' : '尚未取得此目标的隔离恢复回执'}
                description="恢复回执按客户、环境和运行版本核对。"
              />
            )}
          </WorkbenchSection>
        ) : (
          <DrillsPanel
            activeView={activeView}
            hasSummary={Boolean(summary)}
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
          <BackupRetentionPanel retention={summary?.retention} stale={stale} onOpenBackup={(row, trigger) => openDrill('backup-restore-isolated', trigger, row)} />
        </section>
        <EmergencyPanel
          activeView={activeView}
        />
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
        onClose={() => { drawer.close(); setSelectedDrillKey('') }}
        onAfterOpen={drawer.afterOpenChange}
        stale={stale}
      />
    </div>
  )
}
