import React, { useEffect, useState } from 'react'
import { Alert, Checkbox, Spin, Tag } from 'antd'
import { ArrowLeftOutlined, HistoryOutlined } from '@ant-design/icons'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { DevReferenceLink, DevRouteAction } from './DevReadingNavigation.jsx'
import SearchInput from '@/common/components/SearchInput'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import Pagination from '@/common/components/pagination/AppPagination'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { WorkbenchFacts, WorkbenchSurface, WorkbenchToolbar } from './WorkbenchPattern.jsx'
import { DevPageRefresh } from './DevPageHeader.jsx'
import { createBusinessTablePagination, normalizeBusinessPageSize } from '@/common/utils/pagination.mjs'
import { readChainVerificationBatches } from '../config/devBusinessChainVerification.mjs'
import { CHAIN_AUDIT_STATES } from '../config/devBusinessChainAudit.mjs'
import { readDevPressureReports, DEV_PRESSURE_STATUS, pressureScaleLabel } from '../config/devPressure.mjs'
import { createDevQualityGateClient, getQualityGateStatusMeta } from '../config/devQualityGates.mjs'
import { createDevDataPreparationClient, dataPreparationStatusPresentation } from '../config/devDataPreparation.mjs'
import { dailyOperations, operationLabel, operationTarget, operationTargetLabel } from '../pages/data-preparation/DataPreparationReport.jsx'
import { DEV_BUSINESS_CHAIN_AUDIT_ROUTE, DEV_TESTING_ROUTE, DEV_QUALITY_GATES_ROUTE } from '../config/devRoutes.mjs'
import { formatDevTimestamp } from '../config/devTimestamp.mjs'
import '../styles/dev-execution-records.css'

const types = [
  { value: 'batches', label: '测试批次' },
  { value: 'diagnostics', label: '诊断' },
  { value: 'preparations', label: '数据准备' },
]
const archive = `${DEV_TESTING_ROUTE}?view=archive`
const prepared = (signal) => createDevDataPreparationClient().summary({ recordsOnly: true, signal })

async function chainRows(signal) {
  const batches = await readChainVerificationBatches({ signal })
  return batches.map((batch) => {
    const invalid = batch.status === 'invalid'
    const status = invalid ? 'invalid' : batch.stepStatus || 'not_proven'
    return {
      id: batch.id,
      title: batch.title || batch.id,
      time: batch.generatedAt,
      source: '链路实测',
      version: batch.sourceCommit,
      status,
      label: invalid ? '读取失败' : status === 'passed' ? '环节通过' : CHAIN_AUDIT_STATES[status].label,
      note: invalid ? '报告缺失、损坏或凭据摘要不匹配' : batch.stepCount != null
        ? `${batch.passedSteps}/${batch.stepCount} 环节通过` : '目录未提供环节结果，请打开报告核对。',
      to: `${DEV_BUSINESS_CHAIN_AUDIT_ROUTE}?${new URLSearchParams({ batch: batch.id })}`,
    }
  })
}

async function regressionRows(signal) {
  const summary = await prepared(signal)
  const { receipts = [], unreadableCount = 0 } = summary.fullAcceptance || {}
  return receipts.map((item) => ({
    id: item.runId,
    title: item.scope === 'full' ? '完整回归' : '任务信息与出货专项',
    source: '完整回归',
    status: item.status,
    label: getQualityGateStatusMeta(item.status).label,
    version: item.commit,
    time: item.completedAt,
    note: item.cleanup === 'complete' ? '隔离资源已清理' : '清理结果需核对',
    to: `${DEV_TESTING_ROUTE}?${new URLSearchParams({ view: 'full-acceptance', receiptRun: item.runId })}`,
  })).concat(unreadableCount ? [{ warning: `${unreadableCount} 份回归回执无法核验` }] : [])
}

async function pressureRows(signal) {
  const { reports, invalidCount } = await readDevPressureReports({ signal })
  return reports.map((item) => ({
    id: item.id,
    title: item.profile === 'quick' ? '短档压力测试' : '容量压力测试',
    source: '性能与对账',
    time: item.completedAt,
    status: item.status,
    label: DEV_PRESSURE_STATUS[item.status].label,
    version: item.commit,
    note: item.dataScale ? `规模 · ${pressureScaleLabel(item.dataScale)}` : '数据规模未记录',
    to: `${DEV_TESTING_ROUTE}?${new URLSearchParams({ view: 'pressure', report: item.id })}`,
  })).concat(invalidCount ? [{ warning: `${invalidCount} 份压力报告无效` }] : [])
}

async function diagnostics(signal) {
  const summary = await createDevQualityGateClient().summary({ signal })
  const browser = summary.browserEnvironment
  return summary.operations.map((item) => ({
    id: item.id,
    title: item.profile === 'strict' ? '严格诊断' : '完整诊断',
    source: '诊断',
    status: item.status,
    label: getQualityGateStatusMeta(item.status).label,
    version: item.repository.commit,
    time: item.createdAt,
    note: item.firstFailure || item.message,
    cleanup: item.cleanup?.message,
    environment: browser && `Playwright ${browser.installedPlaywright || '未核实'} · 锁定 Chromium ${browser.chromiumVersion} · Chrome ${browser.installedChrome || '未核实'}`,
    to: `${DEV_QUALITY_GATES_ROUTE}?${new URLSearchParams({ view: 'run', operation: item.id })}`,
  }))
}

async function preparations(signal) {
  return dailyOperations(await prepared(signal)).map((item) => ({
    id: item.id,
    title: operationLabel(item),
    source: '数据准备',
    target: operationTargetLabel(operationTarget(item)),
    status: item.status,
    label: dataPreparationStatusPresentation(item.status).label,
    time: item.timing?.startedAt || item.updatedAt,
    timeLabel: item.timing?.startedAt ? '开始时间' : '更新时间',
    note: { current: '当前合同', unresolved: '目标或合同未确认', historical: '历史合同' }[item.contract.classification],
    to: `${DEV_TESTING_ROUTE}?${new URLSearchParams({ view: 'data-records', dataReceipt: item.id })}`,
  }))
}

const sources = {
  batches: [['链路实测', chainRows], ['完整回归', regressionRows], ['性能与对账', pressureRows]],
  diagnostics: [['诊断', diagnostics]],
  preparations: [['数据准备', preparations]],
}

function Result({ item }) {
  const color = ['failed', 'invalid', 'timed_out'].includes(item.status) ? 'error' : item.status === 'passed' ? 'success' : 'warning'
  return <Tag color={color}>{item.label}</Tag>
}

export default function DevExecutionRecords({ kind }) {
  const location = useLocation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [revision, reload] = useState(0)
  const [state, setState] = useState(null)
  const key = `${kind}:${revision}`
  const active = state?.key === key ? state : null
  const q = params.get('q') || ''
  const review = params.get('review') === '1'
  const update = (patch, replace = true) => {
    const next = new URLSearchParams(params)
    for (const [field, value] of Object.entries(patch)) {
      if (value) next.set(field, value)
      else next.delete(field)
    }
    setParams(next, { replace, state: location.state, preventScrollReset: true })
  }
  useEffect(() => {
    const controller = new AbortController()
    // 各报告独立读取。单项失败不能清掉其他来源，也不能算成空目录。
    const pending = new Set(sources[kind].map(([label]) => label))
    const entries = []
    setState({ key, rows: [], warnings: [], pending: [...pending] })
    for (const [label, read] of sources[kind]) {
      read(controller.signal).catch(() => [{ warning: `${label}记录读取失败` }]).then((result) => {
        if (controller.signal.aborted) return
        pending.delete(label)
        entries.push(...result)
        const rows = entries.filter((item) => !item.warning).sort((a, b) => (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0))
        setState({ key, rows, pending: [...pending], warnings: entries.filter((item) => item.warning).map((item) => item.warning) })
      })
    }
    return () => controller.abort()
  }, [key, kind])
  const loading = !active || active.pending.length > 0
  const rows = (active?.rows || []).filter((item) => (!review || item.status !== 'passed') &&
    [item.source, item.title, item.version, item.target, item.id, formatDevTimestamp(item.time)].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  const pageSize = normalizeBusinessPageSize(params.get('size'))
  const requestedPage = Number(params.get('page'))
  const current = Number.isSafeInteger(requestedPage) && requestedPage > 1
    ? Math.min(Math.max(1, Math.ceil(rows.length / pageSize)), requestedPage) : 1
  const pagination = createBusinessTablePagination({
    pagination: { current, pageSize },
    total: rows.length,
    onChange: (page, size) => update({ page, size, selected: null }),
  })
  const start = (pagination.current - 1) * pagination.pageSize
  const visible = rows.slice(start, start + pagination.pageSize)
  const selected = visible.find((item) => item.to === params.get('selected')) || visible[0]
  const previous = location.state?.reportReturn
  const returnTo = typeof previous === 'string' && [DEV_TESTING_ROUTE, DEV_BUSINESS_CHAIN_AUDIT_ROUTE].includes(previous.split('?')[0]) ? previous : null
  return (
    <div className="erp-workbench-stack erp-dev-records">
      <DevPageRefresh label="重读执行记录" loading={loading} onClick={() => reload((value) => value + 1)} />
      <WorkbenchSurface kind="operations">
        <WorkbenchToolbar
          tools={<DevRouteAction to={`${archive}&section=directory`} state={{ ...location.state, recordsReturn: location.search }}><HistoryOutlined aria-hidden="true" /> 旧版归档</DevRouteAction>}
        >
          <h2>执行记录</h2>
          {returnTo && <ToolbarButton icon={<ArrowLeftOutlined aria-hidden="true" />} onClick={() => navigate(returnTo, { replace: true })}>返回报告</ToolbarButton>}
        </WorkbenchToolbar>
        <WorkbenchToolbar
          tools={(
            <>
              <Checkbox checked={review} onChange={(event) => update({ review: event.target.checked ? '1' : null, selected: null, page: null })}>仅看未通过或未证明</Checkbox>
              <SearchInput allowClear aria-label="查找记录" placeholder="名称、时间、版本或目标" value={q} onSearch={(value) => update({ q: value, selected: null, page: null })} />
            </>
          )}
        >
          <Segmented aria-label="记录类别" options={types} value={kind} onChange={(section) => update({ section, selected: null, q: null, review: null, page: null }, false)} />
        </WorkbenchToolbar>
      </WorkbenchSurface>
      <WorkbenchSurface className="erp-workbench-stack">
        {active?.warnings.map((warning) => <Alert key={warning} type="warning" showIcon message={warning} />)}
        {loading ? <span role="status"><Spin size="small" /> 正在读取{active?.pending.join('、') || '执行记录'}</span> : null}
        {!selected && loading ? null : !selected ? <Empty description={q || review ? '没有匹配的记录' : '暂无可读取的记录'} /> : (
          <div className="erp-dev-records__split">
            <div className="erp-dev-records__rows">
              {visible.map((item) => (
                <button type="button" className="erp-dev-records__row" key={item.to} aria-pressed={item === selected} onClick={() => update({ selected: item.to })}>
                  <span>{item.time ? formatDevTimestamp(item.time) : '时间未记录'}</span>
                  <span>{item.title}<small>{item.target || item.version?.slice(0, 12)}</small></span>
                  <Result item={item} />
                </button>
              ))}
              {rows.length > pageSize ? <Pagination {...pagination} /> : null}
            </div>
            <section className="erp-dev-records__preview" aria-live="polite">
              <WorkbenchToolbar tools={<DevReferenceLink buttonType="default" to={selected.to}>查看{selected.source}{kind === 'batches' ? '报告' : '回执'}</DevReferenceLink>}>
                <h2>{selected.title}</h2>
                <Result item={selected} />
              </WorkbenchToolbar>
              {selected.note ? <p>{selected.note}</p> : null}
              <WorkbenchFacts
                layout="rows"
                items={[
                  { label: selected.timeLabel || '记录时间', value: selected.time ? formatDevTimestamp(selected.time) : '未记录' },
                  { label: '来源', value: selected.source },
                  ...(selected.version ? [{ label: '受测提交', value: selected.version }] : []),
                  ...(selected.target ? [{ label: '数据目标', value: selected.target }] : []),
                  ...(selected.environment ? [{ label: '当前环境', value: selected.environment }] : []),
                  ...(selected.cleanup ? [{ label: '资源清理', value: selected.cleanup }] : []),
                ]}
              />
            </section>
          </div>
        )}
      </WorkbenchSurface>
    </div>
  )
}
