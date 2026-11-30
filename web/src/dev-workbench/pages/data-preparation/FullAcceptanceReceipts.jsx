import React from 'react'
import { List, Tag, Typography } from 'antd'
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
            <span>当前提交 <Text code>{repository.commit}</Text></span>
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
  const coverage = full ? [
    { label: '只读浏览器检查', value: browser ? `${browser.pages} 项页面检查，桌面 ${browser.formalAccounts} 个账号，手机 ${browser.mobileAccounts} 个账号` : missingEvidence },
    { label: '真实写入流程', value: writes ? `${writes.flows} 条流程` : missingEvidence },
  ] : [
    { label: '任务与出货检查', value: taskInformation ? `${taskInformation.accounts} 个账号，${taskInformation.taskInformationChecks} 次任务详情检查，${taskInformation.shipments} 条出货` : missingEvidence },
  ]
  return (
    <WorkbenchFacts
      aria-label="批次回执"
      items={[
        { label: '批次', value: <Text code>{receipt.runId}</Text> },
        { label: '执行范围', value: full ? '完整回归' : '任务信息与出货专项（只读）' },
        { label: '回执结果', value: <Tag color={color}>{label}</Tag> },
        { label: sourceVerified ? '代码版本' : '申报版本（待核对）', value: <Text code>{receipt.commit}</Text> },
        { label: '开始时间', value: <DevTimestamp value={receipt.startedAt} /> },
        { label: '完成时间', value: <DevTimestamp value={receipt.completedAt} /> },
        { label: '执行环境', value: environment ? '本机执行，使用登记开发 PostgreSQL 的隔离临时库' : '执行环境未核实' },
        { label: '模拟数据', value: dataset ? `完成 ${dataset.completedStages} 个造数阶段，数据版本 ${dataset.dataVersion || missingEvidence}` : missingEvidence },
        ...coverage,
        { label: '清理', value: `${cleanupCopy[cleanup]}，回执记录残留隔离库 ${receipt.residualDatabaseCount} 个` },
      ]}
    />
  )
}

export function FullAcceptanceReceiptList({ receipts }) {
  if (!receipts.length) return null
  return (
    <WorkbenchSection flat headingLevel={3} title="本机执行回执">
      <List
        size="small"
        dataSource={receipts}
        rowKey="runId"
        pagination={receipts.length > 8 ? { pageSize: 8 } : false}
        renderItem={(receipt) => <List.Item><FullAcceptanceReceiptFacts receipt={receipt} /></List.Item>}
      />
    </WorkbenchSection>
  )
}
