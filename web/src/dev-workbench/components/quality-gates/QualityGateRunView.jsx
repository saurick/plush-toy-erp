import React, { useState } from 'react'
import { QuestionCircleOutlined } from '@ant-design/icons'
import { Button, Progress, Space, Tag, Typography } from 'antd'
import Drawer from '@/common/components/drawer/AppDrawer.jsx'
import WorkbenchRecordList from '../WorkbenchRecordList.jsx'
import DevTimestamp from '../DevTimestamp.jsx'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSection, WorkbenchToolbar, useWorkbenchDrawerFocus } from '../WorkbenchPattern.jsx'
import {
  DEV_QUALITY_GATE_ACTIVE_STATUSES,
  formatQualityGateDuration,
} from '../../config/devQualityGates.mjs'
import {
  diagnosticVerdict,
  plannedChecks,
  getQualityGateProfileLabel,
  shortCommit,
  operationDuration,
  estimatedRemaining,
  deriveStages,
  completedStageCount,
  stageProgress,
  currentStageLabel,
  operationUpdateAction,
  terminalEvidence,
} from '../../config/qualityGatePresentation.mjs'
import { DEV_TESTING_OPERATION_PLAN_API_PATH, createDevTestingOperationClient } from '../../config/devTestingOperation.mjs'
import { useWorkbenchRead } from '../../hooks/useDevTestingProjectRead.mjs'
import { OperationStatusTag } from './QualityGateContextStrip.jsx'
import {
  TechnicalDetails,
  ManagedDatabaseLifecycleGuide,
  GateExecutionFlow,
} from './QualityGateExecutionFlow.jsx'

const { Text, Title } = Typography

const readSelection = (_, params, signal) => createDevTestingOperationClient().plan({ signal })

function PlanDistribution({ plan }) {
  const scopes = plannedChecks(plan)
  const rows = scopes.filter(({ checks, reviews }) => checks || reviews)
  const combined = scopes.filter(({ checks, reviews }) => !checks && !reviews)
  const max = Math.max(1, ...rows.map(({ checks, reviews }) => checks + reviews))
  return (
    <div className="erp-dev-diagnosis-scopes" role="group" aria-label="本次选测分布">
      {rows.map(({ key, label, checks, reviews }) => (
        <div key={key}>
          <strong>{label}</strong>
          <span aria-hidden="true">
            <i style={{ width: `${100 * checks / max}%` }} />
            <i style={{ width: `${100 * reviews / max}%` }} />
          </span>
          <span>{[checks && `${checks} 项检查`, reviews && `${reviews} 项专项核对`].filter(Boolean).join(' · ')}</span>
        </div>
      ))}
      {combined.length ? <Text type="secondary">涉及但没有单列检查 · {combined.map(({ label }) => label).join('、')}</Text> : null}
      <Text type="secondary">蓝色为计划检查，橙色为专项核对。执行结果以同版回执为准。</Text>
    </div>
  )
}

export function LocalDiagnosticsSummary({
  context,
  summary,
  initialLoading,
  operation,
  refreshing,
  summaryError,
  revision,
}) {
  const [showPlan, setShowPlan] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const helpFocus = useWorkbenchDrawerFocus()
  const selection = useWorkbenchRead(readSelection, DEV_TESTING_OPERATION_PLAN_API_PATH, String(revision))
  const result = diagnosticVerdict({
    summary,
    operation,
    plan: selection.data,
    failed: Boolean(summaryError),
    pending: initialLoading || refreshing,
    planFailed: Boolean(selection.error),
  })
  return (
    <WorkbenchSection flat className="erp-dev-quality-summary" aria-label="本机诊断概览">
      <WorkbenchToolbar
        className="erp-dev-quality-conclusion"
        tools={(
          <Button
            type="text"
            size="small"
            aria-label="诊断说明"
            aria-haspopup="dialog"
            title="诊断说明"
            icon={<QuestionCircleOutlined aria-hidden="true" />}
            onClick={(event) => { helpFocus.remember(event.currentTarget); setHelpOpen(true) }}
          />
        )}
      >
        <Space wrap size={[10, 4]}>
          <Tag color={result.tone}>{result.title}</Tag>
          <Text>{result.advice}</Text>
        </Space>
      </WorkbenchToolbar>
      {result.plan ? (
        <WorkbenchToolbar tools={result.plan.changedCount ? (
          <Button size="small" type="link" aria-expanded={showPlan} onClick={() => setShowPlan(!showPlan)}>
            {showPlan ? '收起选测范围' : '查看选测范围'}
          </Button>
        ) : null}
        >
          <WorkbenchFacts items={[
            { label: '改动文件', value: result.plan.changedCount },
            { label: '计划检查', value: result.plan.commands.length },
            { label: '专项核对', value: result.plan.followUps.length },
          ]}
          />
        </WorkbenchToolbar>
      ) : selection.error ? <Text type="warning">选测范围读取失败，请刷新。</Text> : null}
      {showPlan && result.plan?.changedCount ? <PlanDistribution plan={result.plan} /> : null}
      {context}
      <Drawer
        title="诊断说明"
        width={800}
        open={helpOpen}
        onClose={() => { helpFocus.close(); setHelpOpen(false) }}
        afterOpenChange={helpFocus.afterOpenChange}
        destroyOnHidden
      >
        <ManagedDatabaseLifecycleGuide description={(
          <div className="erp-dev-quality-summary__environment">
            <Text>Codex 在会话中按改动核对已有结果、补测和排错。需要完整诊断时，Codex 会先在会话中请求授权。</Text>
            <Text>严格诊断在完整诊断前增加工具链、Shell 和 YAML 检查。</Text>
            {summary?.environment ? <Text type="secondary">{summary.environment.message}</Text> : null}
          </div>
        )}
        />
      </Drawer>
    </WorkbenchSection>
  )
}

export function RunView({
  stale,
  requestedId,
  summary,
  operation,
  standalone = false,
}) {
  const [openRecord, setOpenRecord] = useState(null)
  const drawerFocus = useWorkbenchDrawerFocus()
  const active = Boolean(operation && DEV_QUALITY_GATE_ACTIVE_STATUSES.includes(operation.status))
  const stages = active ? deriveStages(summary, operation) : []
  const evidence = terminalEvidence(operation)
  const progress = active ? stageProgress(stages) : 0
  const historyTitle = standalone ? '服务端最近诊断' : '本机最近诊断'
  const history = (summary?.operations || []).slice(0, 20)
  const historical = operation?.displayContext === 'history'
  const showCurrent = !stale && operation && !historical
  const selected = openRecord?.current
    ? showCurrent && operation.id === openRecord.id && operation
    : history.find(({ id }) => id === openRecord?.id)
  const open = (row, trigger = document.activeElement, current = false) => {
    drawerFocus.remember(trigger)
    setOpenRecord({ current, id: row.id })
  }
  const historyColumns = [
    {
      align: 'left',
      title: '诊断 / 时间',
      dataIndex: 'profile',
      key: 'profile',
      width: '30%',
      render: (rowProfile, row) => (
        <div className="erp-dev-quality-history__identity">
          <Button type="link" aria-haspopup="dialog" onClick={(event) => open(row, event.currentTarget)}>{rowProfile === 'strict' ? '严格诊断' : '完整诊断'}</Button>
          <DevTimestamp value={row.finishedAt || row.updatedAt} missing="时间未证明" />
        </div>
      ),
    },
    {
      align: 'left',
      title: '记录版本',
      key: 'version',
      render: (_, row) => <Text code>{shortCommit(row.repository.commit)}{row.repository.dirty ? ' · 未提交' : ''}</Text>,
    },
    {
      title: '结果',
      key: 'status',
      render: (_, row) => <OperationStatusTag operation={row} />,
    },
    {
      title: '耗时',
      key: 'duration',
      width: '22%',
      render: (_, row) => formatQualityGateDuration(operationDuration(row)),
    },
  ]

  return (
    <div className="erp-dev-quality-run-view">
      {showCurrent ? (
        <WorkbenchSection flat className="erp-dev-quality-operation" aria-live="polite" aria-label="本次诊断结果">
          <div className="erp-dev-quality-operation__heading">
            <Space size={8} wrap>
              <Title level={2}>{getQualityGateProfileLabel(operation.profile, standalone)}</Title>
              <OperationStatusTag operation={operation} />
              {operation?.displayContext === 'current-proof' ? <Tag className="erp-dev-accent-tag">当前正式回执</Tag> : null}
            </Space>
            <Button aria-haspopup="dialog" onClick={(event) => open(operation, event.currentTarget, true)}>诊断详情</Button>
          </div>
          <WorkbenchFacts
            className="erp-dev-quality-operation__facts"
            items={[
              { label: active ? '已运行' : '总耗时', value: formatQualityGateDuration(operationDuration(operation)) },
              { label: active ? '开始时间' : operationUpdateAction(operation), value: <DevTimestamp value={active ? operation.createdAt : operation.finishedAt || operation.updatedAt} missing="时间未证明" /> },
              { label: '记录版本', value: `${shortCommit(operation.repository.commit)}${operation.repository.dirty ? ' · 未提交' : ''}` },
            ]}
          />
          {active ? (
            <>
              <WorkbenchFacts
                items={[
                  { label: '当前阶段', value: currentStageLabel(stages, operation) },
                  { label: '阶段已结束', value: stages.length ? `${completedStageCount(stages)} / ${stages.length}` : '未记录' },
                  { label: '预计剩余', value: estimatedRemaining(summary, operation) },
                ]}
              />
              {stages.length > 0 && <Progress percent={progress} status="active" aria-label={`${getQualityGateProfileLabel(operation.profile, standalone)}进度 ${progress}%`} />}
            </>
          ) : (
            <WorkbenchFacts
              className="erp-dev-quality-operation__evidence"
              items={[
                { label: '正式回执', value: evidence.receipt.label },
                { label: '资源清理', value: <Text type={evidence.cleanup.status === 'failed' ? 'danger' : undefined}>{evidence.cleanup.label}</Text> },
              ]}
            />
          )}
          {operation.firstFailure ? (
            <WorkbenchNotice tone="error" title={`第一失败：${operation.firstFailure}`} />
          ) : !['passed', 'running', 'queued'].includes(operation.status) ? (
            <Text>{operation.message}</Text>
          ) : null}
        </WorkbenchSection>
      ) : summary && !stale ? (
        <Text type="secondary">{historical ? '当前工作区没有匹配的诊断记录。历史结果仅供追溯。' : '暂无诊断记录。'}</Text>
      ) : null}
      {history.length ? (
        <details className="erp-dev-quality-history" open={standalone || (historical && requestedId === operation.id) || undefined}>
          <summary>{historyTitle}（{history.length}）</summary>
          <WorkbenchRecordList
            embeddedTitle="诊断回执"
            scroll={{ x: 650 }}
            rowKey="id"
            onOpen={(row) => open(row)}
            recordLabel={(row) => row.profile === 'strict' ? '严格诊断' : '完整诊断'}
            actionLabel="查看诊断回执"
            pagination={{ pageSize: 5, showSizeChanger: false, hideOnSinglePage: true }}
            dataSource={history}
            columns={historyColumns}
            emptyDescription="尚无运行记录"
          />
        </details>
      ) : null}
      <Drawer
        title={openRecord?.current ? '诊断详情' : '历史诊断回执'}
        width={900}
        open={Boolean(selected)}
        onClose={() => { drawerFocus.close(); setOpenRecord(null) }}
        afterOpenChange={drawerFocus.afterOpenChange}
        destroyOnHidden
      >
        {selected ? (
          <div className="erp-workbench-stack">
            <Text>记录版本 {shortCommit(selected.repository.commit)} · {selected.repository.dirty ? '未提交改动' : '干净版本'}</Text>
            {selected.firstFailure ? <Text type="danger">{selected.firstFailure}</Text> : null}
            <GateExecutionFlow key={selected.id} summary={summary} operation={selected} profile={selected.profile} stages={deriveStages(summary, selected)} standalone={standalone} />
            <TechnicalDetails operation={selected} />
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
