import React, { useState } from 'react'
import { CheckCircleFilled, ExclamationCircleOutlined } from '@ant-design/icons'
import { List, Tag, Typography } from 'antd'
import { EMBEDDED_ROWS } from '../../config/devPagination.mjs'
import '../../styles/dev-execution-receipts.css'
import DevTimestamp from '../../components/DevTimestamp.jsx'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSection } from '../../components/WorkbenchPattern.jsx'

const { Text } = Typography
const currentStatusCopy = {
  repository_unavailable: { title: '当前代码版本待核对', tone: 'warning' },
  workspace_dirty: { title: '当前工作区暂无完整回归回执', tone: 'warning', detail: '工作区有未提交改动。完整回归回执只归属已核实的干净提交。' },
  missing: { title: '当前提交暂无完整回归回执' },
  running: { title: '当前提交的完整回归正在执行', tone: 'loading' },
  passed: { title: '当前提交的完整回归已通过', tone: 'success' },
  failed: { title: '当前提交最近一次完整回归未通过', tone: 'error' },
  not_proven: { title: '当前提交的完整回归结果待核对', tone: 'warning' },
}
const receiptStatusCopy = {
  passed: { label: '通过', color: 'success' },
  failed: { label: '未通过', color: 'error' },
  not_proven: { label: '结果待核对', color: 'warning' },
}
const cleanupCopy = { complete: '已清理', incomplete: '清理未完成', not_proven: '清理结果待核对' }
const missingEvidence = '回执未记录'

export function FullAcceptanceCurrentStatus({ report, repository }) {
  const { title, tone, detail } = currentStatusCopy[report.currentStatus]
  return (
    <>
      <WorkbenchNotice
        title={title}
        tone={tone}
        description={repository ? (
          <>
            {detail ? <div>{detail}</div> : null}
            <span>当前提交 <Text code title={repository.commit}>{repository.commit.slice(0, 12)}</Text></span>
          </>
        ) : undefined}
      />
      {report.unreadableCount > 0 ? <WorkbenchNotice tone="warning" title={`有 ${report.unreadableCount} 份回执无法核验`} /> : null}
    </>
  )
}

export function FullAcceptanceReceiptFacts({ receipt }) {
  const { status, scope, sourceVerified, environment, dataset, browser, writes, taskInformation, cleanup } = receipt
  const { label, color } = receiptStatusCopy[status]
  const full = scope === 'full'
  const stages = [
    { title: '模拟数据', count: dataset?.completedStages, unit: '个阶段', detail: dataset ? `完成 ${dataset.completedStages} 个造数阶段 · 数据版本 ${dataset.dataVersion || missingEvidence}` : missingEvidence },
    ...(full ? [
      { title: '页面检查', count: browser?.pages, unit: '项', detail: browser ? `${browser.pages} 项页面检查，桌面 ${browser.formalAccounts} 个账号，手机 ${browser.mobileAccounts} 个账号` : missingEvidence },
      { title: '写入流程', count: writes?.flows, unit: '条流程', detail: writes ? `隔离环境真实写入 · ${writes.flows} 条流程` : missingEvidence },
    ] : [
      { title: '任务与出货检查', count: taskInformation?.taskInformationChecks, unit: '次', detail: taskInformation ? `${taskInformation.accounts} 个账号，${taskInformation.taskInformationChecks} 次任务详情检查，${taskInformation.shipments} 条出货` : missingEvidence },
    ]),
    { title: '清理', count: receipt.residualDatabaseCount, unit: '个残留库', detail: `${cleanupCopy[cleanup]}，残留隔离库 ${receipt.residualDatabaseCount ?? '未记录'} 个`, warning: cleanup !== 'complete' },
  ]
  const [index, select] = useState(1)
  const focused = stages[index] || stages[0]
  const elapsed = Date.parse(receipt.completedAt) - Date.parse(receipt.startedAt)
  return (
    <section className="erp-dev-reading-section erp-dev-receipt" aria-label="批次回执">
      <div className="erp-dev-receipt__heading">
        <strong><DevTimestamp value={receipt.completedAt} /> · {full ? '完整回归' : '任务信息与出货专项（只读）'}</strong>
        <Tag color={color}>{label}</Tag>
      </div>
      <ol className="erp-dev-receipt-stages" aria-label="各阶段回执">
        {stages.map((stage, i) => (
          <li key={stage.title}>
            <button type="button" aria-pressed={stage === focused} onClick={() => select(i)}>
              <span>{stage.warning || stage.count == null || status !== 'passed' ? <ExclamationCircleOutlined aria-label="待核对" /> : <CheckCircleFilled />} {stage.title}</span>
              <span><strong>{stage.count ?? '—'}</strong> {stage.unit}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="erp-dev-receipt__detail" aria-live="polite">
        <b>{focused.title}</b>{' '}{focused.detail}
      </div>
      {cleanup !== 'complete' && !focused.warning ? <Text type="warning">{cleanupCopy[cleanup]}</Text> : null}
      <WorkbenchFacts items={[
        { label: '执行批次', value: <Text code>{receipt.runId}</Text> },
        { label: sourceVerified ? '受测提交' : '申报版本（待核对）', value: <code title={receipt.commit}>{receipt.commit?.slice(0, 12) || missingEvidence}</code> },
        { label: '开始时间', value: <DevTimestamp value={receipt.startedAt} /> },
        { label: '总用时', value: Number.isFinite(elapsed) && elapsed >= 0 ? `${Math.floor(Math.round(elapsed / 1000) / 60)} 分 ${Math.round(elapsed / 1000) % 60} 秒` : missingEvidence },
        { label: '执行环境', value: environment ? '本机 · 隔离 PostgreSQL' : '执行环境未核实' },
      ]}
      />
    </section>
  )
}

export function FullAcceptanceReceiptList({ receipts }) {
  if (!receipts.length) return null
  return (
    <WorkbenchSection flat aria-label="本机执行回执">
      <List
        size="small"
        dataSource={receipts}
        rowKey="runId"
        pagination={EMBEDDED_ROWS}
        renderItem={(receipt) => <List.Item><FullAcceptanceReceiptFacts receipt={receipt} /></List.Item>}
      />
    </WorkbenchSection>
  )
}
