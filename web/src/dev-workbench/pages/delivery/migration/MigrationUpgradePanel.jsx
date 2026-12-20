import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Button, Space, Typography } from 'antd'
import { CheckCircleOutlined, DownOutlined, UpOutlined } from '@ant-design/icons'
import DevDatabaseMigrationFlow from '../../../components/DevDatabaseMigrationFlow.jsx'
import { shortHash, StatusTag } from './shared.jsx'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import { WorkbenchSection } from '../../../components/WorkbenchPattern.jsx'

const { Text } = Typography

export function MigrationUpgradePanel({
  actionKey,
  activeOperation,
  activeView,
  latestCandidateOperation,
  canRestart,
  canPrepare,
  migrationFlow,
  onPrepare,
  onRestart,
  onReadback,
  onViewOperation,
  pathOperation,
  currentExecutionVerified,
  planStatus,
  readbackId,
  readingOperation,
  readOnly,
  readyOperation,
  setConfirmationOperation,
  setConfirmationText,
  summary,
  summaryFresh,
  upgradeState,
  versionsMatch,
}) {
  const { hash } = useLocation()
  const recoveryAnchor = hash === '#database-migration-recovery'
  const recoveryDetails = useRef(null)
  const [showTransactionDiagram, setShowTransactionDiagram] = useState(recoveryAnchor)
  useEffect(() => {
    if (!recoveryAnchor || activeView !== 'migration') return undefined
    setShowTransactionDiagram(true)
    const frame = requestAnimationFrame(() => recoveryDetails.current?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [activeView, recoveryAnchor])
  const [collapsedRecord, setCollapsedRecord] = useState(null)
  const currentPath = pathOperation && pathOperation === activeOperation
  const latestEvent = currentPath && !readyOperation && summaryFresh ? pathOperation.events?.at(-1) : null
  const target = summary?.target
  const recorded = readbackId
    ? summary?.operations.find(({ id }) => id === readbackId)
    : readyOperation || pathOperation || latestCandidateOperation
  const hasPending = target?.pendingFiles > 0
  const previousCandidate = recorded?.target?.latestVersion
  const historical = pathOperation?.status === 'passed' && !activeOperation
  const collapsed = historical && collapsedRecord === pathOperation.id
  const showDecision = summary && (
    readbackId || planStatus || currentExecutionVerified ||
    (upgradeState.type !== 'success' && (!hasPending || pathOperation || !readOnly))
  )
  const prepareLabel = readyOperation || planStatus === 'stale' || recorded?.status === 'blocked' ? '重新检查并准备' : '检查并准备'
  const prepareButton = (
    <Button type={readyOperation ? 'default' : 'primary'} disabled={!canPrepare} loading={actionKey === 'prepare'} onClick={onPrepare}>{prepareLabel}</Button>
  )
  let nextAction = null
  if (readbackId) {
    nextAction = <Button type="primary" loading={readingOperation} onClick={onReadback}>只读核对本次执行</Button>
  } else if (readOnly || planStatus === 'unverified') {
    nextAction = null
  } else if (readyOperation) {
    nextAction = (
      <Space wrap>
        <Button
          type="primary"
          danger
          disabled={!summaryFresh || Boolean(actionKey)}
          onClick={() => {
            setConfirmationOperation(readyOperation)
            setConfirmationText('')
          }}
        >确认升级并重启
        </Button>
        {prepareButton}
      </Space>
    )
  } else if (hasPending && (!currentPath || planStatus === 'stale')) {
    nextAction = prepareButton
  } else if (target && !summary.runtime?.available && !hasPending) {
    nextAction = <Button type="primary" disabled={!canRestart} loading={actionKey === 'restart'} onClick={onRestart}>恢复已验证后端</Button>
  }
  const currentDecision = currentExecutionVerified && summaryFresh && versionsMatch && summary.runtime?.available && !readbackId
    ? '本次升级与运行核验已完成' : upgradeState.label

  return (
    <section
      hidden={activeView !== 'migration'}
      id="dev-migration-panel-migration"
      role="tabpanel"
      aria-labelledby="dev-migration-tab-migration"
    >
      <WorkbenchSection
        aria-label="数据库迁移范围"
        title="共享开发库"
        description={
          <div className="erp-migration-line">
            {versionsMatch ? (
              <span>版本 <code>{target.currentVersion}</code></span>
            ) : target ? (
              <span>当前 <code>{target.currentVersion || '未证明'}</code> → 工作区候选 <code>{target.latestVersion || '未证明'}</code></span>
            ) : <span>目标待核对</span>}
            {target && (
              <strong className={hasPending ? 'erp-migration-warning' : undefined}>
                {summaryFresh && versionsMatch && !readbackId && (
                  <span className="erp-migration-success"><CheckCircleOutlined aria-hidden /> 与工作区一致 · </span>
                )}
                待执行 {target.pendingFiles} 条
              </strong>
            )}
            {previousCandidate && previousCandidate !== target?.latestVersion && (
              <span>记录候选 <code>{previousCandidate}</code></span>
            )}
            {readOnly && <span>只读</span>}
          </div>
        }
        tools={
          <Button
            aria-expanded={showTransactionDiagram}
            icon={showTransactionDiagram ? <UpOutlined aria-hidden /> : <DownOutlined aria-hidden />}
            onClick={() => setShowTransactionDiagram(!showTransactionDiagram)}
          >
            事务与恢复
          </Button>
        }
      >
        {showDecision && (
          <div className="erp-migration-line" role="status">
            <strong>{currentDecision}</strong>
            {readyOperation && summaryFresh
              ? <span>计划 <code title={readyOperation.plan.hash}>{shortHash(readyOperation.plan.hash)}</code> · 备份 {readyOperation.backup.id} 已通过隔离恢复验证</span>
              : canPrepare && !pathOperation
                ? <span>先在隔离库验证候选版本，原库执行前确认有效计划。</span>
                : <Text type="secondary">{upgradeState.description}</Text>}
            {nextAction}
          </div>
        )}
        {readOnly && hasPending && !readbackId && !currentPath && (
          <Text type="secondary">日常升级通过本机迁移命令办理。</Text>
        )}
        {latestEvent?.message && <span role="status">最近记录 · {latestEvent.message}</span>}
        <div className="erp-migration-line erp-migration-record">
          {pathOperation ? (
            <>
              {historical ? (
                <button
                  className="erp-migration-toggle"
                  aria-expanded={!collapsed}
                  onClick={() => setCollapsedRecord(collapsed ? null : pathOperation.id)}
                >
                  {collapsed ? <DownOutlined aria-hidden /> : <UpOutlined aria-hidden />} 最近一次升级
                </button>
              ) : <strong>{currentPath ? '当前升级' : '最近一次升级'}</strong>}
              {!currentPath && <StatusTag status={pathOperation.status} issues={pathOperation.issues} />}
              <DevTimestamp value={pathOperation.updatedAt} missing="记录更新时间未证明" />
            </>
          ) : <strong>升级步骤（示意）</strong>}
          {recorded && (
            <Button type="link" onClick={() => onViewOperation(recorded)}>
              {recorded === pathOperation ? '查看回执' : '查看上次记录'}
            </Button>
          )}
        </div>
        {!collapsed && migrationFlow}
        {showTransactionDiagram && (
          <div id="database-migration-recovery" ref={recoveryDetails}>
            <DevDatabaseMigrationFlow />
          </div>
        )}
      </WorkbenchSection>
    </section>
  )
}
