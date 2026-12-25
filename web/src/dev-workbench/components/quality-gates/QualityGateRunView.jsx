import React, { useState } from 'react'
import { QuestionCircleOutlined } from '@ant-design/icons'
import { Button, Progress, Space, Tag, Typography } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { EMBEDDED_REPORTS } from '../../config/devPagination.mjs'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import WorkbenchRecordList from '../WorkbenchRecordList.jsx'
import DevTimestamp from '../DevTimestamp.jsx'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSection, WorkbenchToolbar, useWorkbenchPanelFocus } from '../WorkbenchPattern.jsx'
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
  summary,
  initialLoading,
  operation,
  summaryError,
  revision,
}) {
  const [helpOpen, setHelpOpen] = useState(false)
  const helpFocus = useWorkbenchPanelFocus()
  const selection = useWorkbenchRead(readSelection, DEV_TESTING_OPERATION_PLAN_API_PATH, '', true, revision)
  const result = diagnosticVerdict({
    summary,
    operation,
    plan: selection.data,
    failed: Boolean(summaryError),
    pending: initialLoading,
    planFailed: Boolean(selection.error),
  })
  return (
    <WorkbenchSection flat headingLevel={3} className="erp-dev-quality-summary" title="本次选测" aria-label="本次选测">
      <WorkbenchToolbar
        className="erp-dev-quality-conclusion"
        tools={(
          <ToolbarButton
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
        <WorkbenchToolbar>
          <WorkbenchFacts items={[
            { label: '改动文件', value: result.plan.changedCount },
            { label: '计划检查', value: result.plan.commands.length },
            { label: '专项核对', value: result.plan.followUps.length },
          ]}
          />
        </WorkbenchToolbar>
      ) : selection.error ? <Text type="warning">选测范围读取失败，请刷新。</Text> : null}
      {result.plan?.changedCount ? <PlanDistribution plan={result.plan} /> : null}
      <AppPanel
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
      </AppPanel>
    </WorkbenchSection>
  )
}

function BrowserRun({ run, expected, playwrightVersion, chrome }) {
  if (run === null) return <Text type="secondary">暂无记录</Text>
  if (run === 'invalid') return <Text type="warning">报告无效或信息不完整，请重新验证</Text>
  const remaining = run.selectedCount - run.passed - run.failed
  const outcome = run.failed ? '未通过' : remaining ? '未完成' : '通过'
  return (
    <Space wrap size={[8, 2]}>
      <span>{run.browserVersion}</span>
      {expected && run.browserVersion !== expected ? (
        <Text type="warning">{chrome ? '与当前安装版本不同' : '与锁定版本不符'}</Text>
      ) : null}
      {run.playwrightVersion !== playwrightVersion ? (
        <Text type="warning">实测 Playwright {run.playwrightVersion} 与锁定版本不符</Text>
      ) : null}
      <DevTimestamp value={run.recordedAt} />
      <Tag color={run.failed ? 'error' : remaining ? 'warning' : 'success'}>{outcome}</Tag>
      <span>{run.passed} / {run.selectedCount} 项通过{run.failed ? ` · 失败 ${run.failed}` : ''}{remaining ? ` · 未记录 ${remaining}` : ''}</span>
    </Space>
  )
}

function BrowserEnvironment({ data, standalone }) {
  if (!data) return <Text type="warning">当前服务未提供浏览器测试环境，请重启对应的控制台服务。</Text>
  const { playwrightVersion, chromiumVersion, installedChrome, installedPlaywright } = data
  return (
    <WorkbenchSection flat title="浏览器测试环境" tools={<Text type="secondary">项目固定版本，手动升级 · 仅列默认目录最近记录</Text>}>
      <WorkbenchFacts items={[
        { label: '锁定 Playwright', value: playwrightVersion },
        { label: '锁定 Chromium', value: chromiumVersion },
        {
          label: '已安装 Playwright',
          value: installedPlaywright && installedPlaywright !== playwrightVersion
            ? <Text type="warning">{installedPlaywright} · 与锁定版本不符</Text>
            : installedPlaywright || '未检测到',
        },
        { label: standalone ? '服务端 Chrome' : '本机 Chrome', value: installedChrome || '未检测到' },
      ]}
      />
      <WorkbenchFacts
        layout="rows"
        items={[
          { label: '固定版回归', value: <BrowserRun run={data.chromiumRun} expected={chromiumVersion} playwrightVersion={playwrightVersion} /> },
          { label: 'Chrome 复验', value: <BrowserRun chrome run={data.chromeRun} expected={installedChrome} playwrightVersion={playwrightVersion} /> },
        ]}
        aria-label="默认目录最近的浏览器测试记录"
      />
    </WorkbenchSection>
  )
}

export function RunView({
  stale,
  requestedId,
  reading = false,
  summary,
  operation,
  standalone = false,
}) {
  // 只按请求编号打开同一份回执，等待目录期间不能代入最近一次诊断。
  const [openRecord, setOpenRecord] = useState(() => requestedId ? { id: requestedId, current: false } : null)
  const panelFocus = useWorkbenchPanelFocus()
  const active = Boolean(operation && DEV_QUALITY_GATE_ACTIVE_STATUSES.includes(operation.status))
  const stages = active ? deriveStages(summary, operation) : []
  const evidence = terminalEvidence(operation)
  const progress = active ? stageProgress(stages) : 0
  const historyTitle = standalone ? '服务端最近诊断' : '本机最近诊断'
  const records = summary?.operations || []
  const history = requestedId ? [...records].sort((a, b) => Number(b.id === requestedId) - Number(a.id === requestedId)) : records
  const now = Date.now()
  const durations = new Map(history.map((row) => [row.id, operationDuration(row, now)]))
  const longest = Math.max(0, ...[...durations.values()].filter(Number.isFinite))
  const historical = operation?.displayContext === 'history'
  const showCurrent = !stale && operation && !historical
  const selected = openRecord?.current
    ? showCurrent && operation.id === openRecord.id && operation
    : history.find(({ id }) => id === openRecord?.id)
  const details = selected ? (
    <div className="erp-workbench-stack">
      <Text>记录版本 {shortCommit(selected.repository.commit)} · {selected.repository.dirty ? '未提交改动' : '干净版本'}</Text>
      {selected.firstFailure ? <Text type="danger">{selected.firstFailure}</Text> : null}
      <GateExecutionFlow key={selected.id} summary={summary} operation={selected} profile={selected.profile} stages={deriveStages(summary, selected)} standalone={standalone} />
      <TechnicalDetails operation={selected} />
    </div>
  ) : null
  if (reading && requestedId) {
    return details || <p role="status">{stale ? '诊断记录读取失败' : summary ? '未找到指定诊断回执' : '正在读取诊断回执…'}</p>
  }
  const open = (row, trigger = document.activeElement, current = false) => {
    panelFocus.remember(trigger)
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
          <span>{rowProfile === 'strict' ? '严格诊断' : '完整诊断'}</span>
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
      render: (_, row) => {
        const duration = durations.get(row.id)
        return (
          <div className="erp-dev-quality-duration">
            <span>{formatQualityGateDuration(duration)}</span>
            {longest > 0 && Number.isFinite(duration) ? (
              <span aria-hidden="true"><i style={{ width: `${duration / longest * 100}%` }} /></span>
            ) : null}
          </div>
        )
      },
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
      {summary && !stale ? <BrowserEnvironment data={summary.browserEnvironment} standalone={standalone} /> : null}
      {history.length ? (
        <section className="erp-dev-quality-history" aria-label={historyTitle}>
          <WorkbenchRecordList
            embeddedTitle={`${historyTitle}（${history.length}）`}
            scroll={{ x: 650 }}
            rowKey="id"
            onOpen={open}
            selectedKey={selected?.id}
            actionLabel="查看诊断回执"
            pagination={EMBEDDED_REPORTS}
            dataSource={history}
            columns={historyColumns}
            emptyDescription="尚无运行记录"
          />
        </section>
      ) : null}
      <AppPanel
        title={openRecord?.current ? '诊断详情' : '历史诊断回执'}
        width={900}
        open={Boolean(selected)}
        onClose={() => { panelFocus.close(); setOpenRecord(null) }}
        afterOpenChange={panelFocus.afterOpenChange}
        destroyOnHidden
      >
        {details}
      </AppPanel>
    </div>
  )
}
