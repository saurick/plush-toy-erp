import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Button, Space, Tag, Typography } from 'antd'
import DevDatabaseMigrationFlow from '../../../components/DevDatabaseMigrationFlow.jsx'
import { shortHash, StatusTag } from './shared.jsx'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import { WorkbenchFacts, WorkbenchSection } from '../../../components/WorkbenchPattern.jsx'

const { Text, Title } = Typography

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
  onViewRuntime,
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
  const currentPath = pathOperation && pathOperation === activeOperation
  const pathTitle = currentPath ? '当前升级步骤' : '最近一次升级路径'
  const latestEvent = currentPath && !readyOperation && summaryFresh ? pathOperation.events?.at(-1) : null
  const target = summary?.target
  const recorded = readyOperation || (readbackId ? summary?.operations.find(({ id }) => id === readbackId) : pathOperation) || latestCandidateOperation
  const hasPending = !(target?.pendingFiles === 0)
  const prepareLabel = readyOperation || planStatus === 'stale' || recorded?.status === 'blocked' ? '重新检查并准备' : '检查并准备'
  const prepareButton = (
    <Button type={readyOperation ? 'default' : 'primary'} disabled={!canPrepare} loading={actionKey === 'prepare'} onClick={onPrepare}>{prepareLabel}</Button>
  )
  const runtimeButton = <Button onClick={onViewRuntime}>查看运行检查</Button>
  let nextAction = runtimeButton
  if (readbackId) {
    nextAction = <Button type="primary" loading={readingOperation} onClick={onReadback}>只读核对本次执行</Button>
  } else if (readOnly && summaryFresh) {
    nextAction = runtimeButton
  } else if (planStatus === 'unverified') {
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
  } else if (hasPending && !currentPath) {
    nextAction = prepareButton
  } else if (target && !summary.runtime?.available && !hasPending) {
    nextAction = <Space wrap><Button type="primary" disabled={!canRestart} loading={actionKey === 'restart'} onClick={onRestart}>恢复已验证后端</Button>{runtimeButton}</Space>
  } else if (planStatus === 'stale' && hasPending) {
    nextAction = prepareButton
  }
  const currentDecision = currentExecutionVerified && summaryFresh && summary.runtime?.available && !readbackId && !hasPending
    ? '本次升级与运行核验已完成' : upgradeState.label

  return (
    <section
      hidden={activeView !== 'migration'}
      id="dev-migration-panel-migration"
      role="tabpanel"
      aria-labelledby="dev-migration-tab-migration"
    >
      <WorkbenchSection title="升级范围" aria-label="数据库迁移范围">
        <WorkbenchFacts
          className="erp-dev-delivery-summary"
          items={[
          { label: '目标', value: target ? <Text strong>共享开发库</Text> : '目标未证明' },
          { label: '当前版本', value: <Text code>{target?.currentVersion || '未证明'}</Text> },
          { label: '工作区候选', value: <Text code>{target?.latestVersion || '未证明'}</Text> },
          { label: '待执行迁移', value: <Tag color={hasPending ? 'warning' : 'success'}>{Number.isSafeInteger(target?.pendingFiles) ? `${target.pendingFiles} 条` : '未证明'}</Tag> },
          { label: '操作计划', value: recorded?.plan ? <Text code title={recorded.plan.hash}>{shortHash(recorded.plan.hash)}</Text> : '未生成' },
          { label: '当次候选', value: <Text code>{recorded?.target?.latestVersion || '未证明'}</Text> },
        ]}
        />
        <div className="erp-dev-delivery-decision" role="status">
          <div>
            <Title level={2}>{readOnly && !readbackId ? '当前入口可查状态和记录' : currentDecision}</Title>
            <Text type="secondary">
              {readOnly && !readbackId ? '请到运行开发服务的本机办理准备和确认。'
                : readyOperation && summaryFresh ? `备份 ${readyOperation.backup.id} 已通过隔离恢复验证，按本次计划确认。`
                  : canPrepare && !pathOperation ? '选择“检查并准备”，先在隔离库验证候选版本。' : upgradeState.description}
            </Text>
          </div>
          <Space wrap>
            {nextAction}
            {recorded ? <Button type="link" onClick={() => onViewOperation(recorded)}>查看本次操作记录</Button> : null}
          </Space>
        </div>
      </WorkbenchSection>

      {pathOperation?.status === 'passed' && !activeOperation ? (
        <WorkbenchSection>
          <details className="erp-dev-migration-details" open>
            <summary>最近一次升级</summary>
            <DevTimestamp value={pathOperation.updatedAt} action="记录更新于" missing="记录更新时间未证明" />
            {migrationFlow}
          </details>
        </WorkbenchSection>
      ) : (
        <WorkbenchSection
          title={pathOperation ? pathTitle : '升级步骤（示意）'}
          tools={pathOperation && !currentPath ? (
            <>
              <StatusTag status={pathOperation.status} issues={pathOperation.issues} />
              <DevTimestamp value={pathOperation.updatedAt} action="记录更新于" missing="记录更新时间未证明" />
            </>
          ) : null}
        >
          {latestEvent?.message && <p role="status">最近记录 · {latestEvent.message}</p>}
          {migrationFlow}
        </WorkbenchSection>
      )}
      <WorkbenchSection title="迁移事务与恢复" id="database-migration-recovery">
        <details ref={recoveryDetails} className="erp-dev-migration-details" open={showTransactionDiagram} onToggle={(event) => setShowTransactionDiagram(event.currentTarget.open)}>
          <summary>查看事务边界与恢复图</summary>
          {showTransactionDiagram ? <DevDatabaseMigrationFlow /> : null}
        </details>
      </WorkbenchSection>
    </section>
  )
}
