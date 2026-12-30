import React, { useEffect, useRef, useState } from 'react'
import { Alert, Button, Space, Tag } from 'antd'
import { DevPageRefresh } from './DevPageHeader.jsx'
import { createBusinessTablePagination, DEFAULT_BUSINESS_PAGE_SIZE } from '@/common/utils/pagination.mjs'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import SearchInput from '@/common/components/SearchInput'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import WorkbenchRecordList from './WorkbenchRecordList.jsx'
import Table from '@/common/components/table/AppTable'

import { EvidenceBreakdown } from './DevEvidenceRing.jsx'
import { WorkbenchFacts, WorkbenchSection, WorkbenchSurface, WorkbenchToolbar, useWorkbenchPanelFocus } from './WorkbenchPattern.jsx'
import {
  getRPCExecutionPresentation,
  parseRPCReviewSearch,
  readRPCContractReview,
  RPC_REVIEW_STATUS,
} from '../config/devRPCContractReview.mjs'
import { isDevTestingOperationActive } from '../config/devTestingOperation.mjs'
import useDevTestingOperations from '../hooks/useDevTestingOperations.mjs'
import WorkbenchMarkdown from './WorkbenchMarkdown.jsx'
import DevTimestamp from './DevTimestamp.jsx'
import '../styles/dev-rpc-contract-review.css'

const CHECK_LABELS = {
  catalog: '接口目录完整性',
  generated: '字段与生成物同步',
  staging: '暂存合同同步',
}
const KIND_LABELS = {
  added: '方法新增',
  removed: '方法删除',
  changed: '合同变化',
  implementation: '实现变化',
}
const CASE_LABELS = {
  documented: '文档请求与返回',
  anonymous: '未登录',
  permission_or_account_boundary: '权限与账号边界',
  invalid_date: '非法日期',
  stale_version: '过期版本',
  missing_version: '缺少版本',
  null_version: '空版本',
}

function Status({ status, historical = false, label: override }) {
  const [label, color] = RPC_REVIEW_STATUS[status] || RPC_REVIEW_STATUS.missing
  return (
    <Tag color={historical && status === 'passed' ? 'gold' : color}>
      {override || (historical ? `历史${label}` : label)}
    </Tag>
  )
}

function MethodExampleResult({ report, selected }) {
  const evidence = report.execution
  const result = getRPCExecutionPresentation(report)
  const row = evidence.methods.find((method) => method.key === selected.key)
  const registered = evidence.registered.includes(selected.key)
  return (
    <section className="erp-dev-reading-section erp-dev-rpc-review__method-examples">
      <h3>所选接口样例 · {selected.label}</h3>
      <p>
        {!registered ? '该接口尚未登记可执行的文档样例。' : !row
          ? '该接口尚无执行结果。' : (
            <Status status={row.status} historical={!result.current} />
          )}
      </p>
      {row?.cases?.length ? (
        <div className="erp-dev-rpc-review__case-list">
          {row.cases.map((item) => (
            <span key={item.name}>
              <Status status={item.status} historical={!result.current} />
              {CASE_LABELS[item.name] || item.name}
            </span>
          ))}
        </div>
      ) : null}
      {row?.failureFields?.length ? (
        <p role="alert">不一致字段：{row.failureFields.map((field) => (
          <code key={field}>{field} </code>
        ))}
        </p>
      ) : null}
    </section>
  )
}

function ExampleResult({ report, execution }) {
  const evidence = report.execution
  const result = getRPCExecutionPresentation(report)
  const operation = execution.testingOperations['rpc-examples']
  const running = isDevTestingOperationActive(operation)
  return (
    <section className="erp-dev-rpc-review__examples" aria-label="样例执行核对">
      <div className="erp-dev-rpc-review__section-head">
        <Space wrap>
          <strong>样例执行核对</strong>
          {running ? <Tag color="blue">运行中</Tag> : (
            <Status status={result.status} label={result.label} />
          )}
        </Space>
      </div>
      <p role={evidence.message ? 'alert' : undefined}>
        {running ? '正在核对登记的接口样例，完成后读取本次回执。' : result.message}
        {' '}登记可执行样例：{evidence.registered.length} / {report.methodCount} 个接口。
      </p>
      {execution.testingSummaryError ? (
        <Alert
          type="error"
          showIcon
          message={execution.testingSummaryError}
          action={<Button onClick={execution.reloadTestingSummary}>重试执行状态</Button>}
        />
      ) : null}
      {execution.testingBusy.active && !running ? (
        <p role="status">其他验证进行中，以下为已有样例证据。</p>
      ) : null}
      {report.range === 'staged' ? (
        <p>当前为暂存快照。样例回执只覆盖工作区。</p>
      ) : null}
      <section className="erp-dev-reading-section erp-dev-rpc-review__evidence">
        <h3>{result.historical ? '历史回执' : '验证范围'}</h3>
        {result.historical ? (
          <p><Status status={evidence.status} historical />未覆盖当前比较对象。</p>
        ) : null}
        {evidence.finishedAt ? <DevTimestamp value={evidence.finishedAt} action="执行完成于" /> : null}
        <span>样例使用隔离数据。实际业务事务和第三方接入需单独验证。</span>
      </section>
    </section>
  )
}

function ChangeContract({ contract }) {
  const textOnly = (link) => link.props.children
  return (
    <section aria-label="当前接口合同">
      <h3>当前接口合同</h3>
      {contract?.kind === 'detail' ? (
        <>
          <h4>授权条件</h4>
          <WorkbenchMarkdown source={contract.authorization} renderLink={textOnly} />
          <h4>入参与边界</h4>
          <WorkbenchMarkdown source={contract.fields} renderLink={textOnly} />
          <h4>并发与重试</h4>
          <WorkbenchMarkdown source={contract.retry} renderLink={textOnly} />
        </>
      ) : <p>此方法没有单独登记的详细合同，不能据此推断权限或重试条件。</p>}
    </section>
  )
}

export default function DevRPCContractReview({ params, contracts, onFilter, onOpenChange, onCloseChange }) {
  const focus = useWorkbenchPanelFocus()
  const keyword = params.get('contractQuery') || ''
  const query = parseRPCReviewSearch(params)
  const requestSequence = useRef(0)
  const [state, setState] = useState({ loading: true, data: null, error: false })
  const [reload, setReload] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_BUSINESS_PAGE_SIZE)
  const [filterHost, setFilterHost] = useState(null)
  const execution = useDevTestingOperations()
  const lastCompletion = useRef(null)
  const executionReady = Boolean(execution.testingSummary)
  const finishedAt = execution.testingOperations['rpc-examples']?.finishedAt || ''
  useEffect(() => {
    if (!executionReady) return
    if (lastCompletion.current !== null && lastCompletion.current !== finishedAt) {
      setReload((value) => value + 1)
    }
    lastCompletion.current = finishedAt
  }, [executionReady, finishedAt])
  useEffect(() => {
    const controller = new AbortController()
    const sequence = ++requestSequence.current
    setState({ loading: true, data: null, error: false })
    readRPCContractReview({ range: query.range, signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted && sequence === requestSequence.current) {
          setState({ loading: false, data, error: false })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && sequence === requestSequence.current) {
          setState({ loading: false, data: null, error: true })
        }
      })
    return () => controller.abort()
  }, [query.range, reload])
  const report = state.data
  const selected = report?.changes.find((row) => row.key === query.method) || null
  const failed = report?.checks.filter((check) => check.status === 'failed') || []
  const stagedFileCount = report?.files.filter((file) => file.staged).length ?? 0
  const stagedEmpty = report?.range === 'staged' && stagedFileCount === 0
  const search = keyword.trim().toLowerCase()
  const rows = report?.changes.filter((row) => !search || `${row.label} ${row.key} ${KIND_LABELS[row.kind]} ${row.fields.map(({ path }) => path).join(' ')}`.toLowerCase().includes(search)) || []
  const selectedIndex = rows.findIndex((row) => row.key === query.method)
  useEffect(() => {
    if (selectedIndex >= 0) setPage(Math.floor(selectedIndex / pageSize) + 1)
  }, [selectedIndex, pageSize])
  const reloadReview = () => {
    setReload((value) => value + 1)
    execution.reloadTestingSummary()
  }
  const columns = [
    {
      title: '对象',
      key: 'method',
      width: '33%',
      render: (_, row) => (
        <div className="erp-dev-integration__identity">
          {row.label && <span>{row.label}</span>}
          <code>{row.key}</code>
        </div>
      ),
    },
    { title: '差异', key: 'change', width: '26%', render: (_, row) => `${KIND_LABELS[row.kind]}${row.fields.length ? ` · ${row.fields.length} 处字段差异` : ''}` },
    { title: '兼容策略', key: 'compatibility', width: '23%', render: () => '待按合同和调用方核对' },
    {
      title: '核验点',
      key: 'checks',
      width: '18%',
      render: (_, row) => {
        const evidence = report?.execution.methods.find((method) => method.key === row.key)
        if (!evidence) return '尚无逐方法运行结果'
        const status = getRPCExecutionPresentation(report)
        return <Status status={evidence.status} historical={status.historical} label={!status.current && !status.historical ? status.label : undefined} />
      },
    },
  ]
  return (
    <section className="erp-dev-rpc-review" aria-label="本轮接口变更" data-table-scroll-scope>
      <WorkbenchSurface kind="operations">
        <WorkbenchToolbar view={<h2>合同变更与兼容性</h2>}>
          <SearchInput
            className="erp-dev-rpc-review__search"
            aria-label="搜索接口合同变更"
            placeholder="搜接口、字段或差异"
            value={keyword}
            allowClear
            onSearch={(contractQuery) => { setPage(1); onFilter({ contractQuery }) }}
          />
          <FixedFilterPicker
            label="比较范围"
            value={query.range}
            options={[
              { value: 'worktree', label: 'HEAD → 工作区' },
              { value: 'staged', label: 'HEAD → 暂存快照' },
            ]}
            onChange={(range) => { setPage(1); onFilter({ contractRange: range === 'worktree' ? '' : range, change: '' }) }}
          />
          <span data-table-scroll-toolbar />
          <DevPageRefresh label="重新读取接口变更" loading={state.loading} onClick={reloadReview} />
        </WorkbenchToolbar>
        <div ref={setFilterHost} hidden={!rows.length} />
        {report && (!report.current || failed.length) ? (
          <Alert type={!report.current ? 'warning' : 'error'} showIcon message={!report.current ? '读取期间工作区版本已变化，请重新读取' : `${failed.length} 项合同检查需要修正`} />
        ) : null}
      </WorkbenchSurface>
      <WorkbenchSection flat aria-label="合同变更与兼容性">
        {state.loading ? <p className="erp-dev-integration__surface-body" role="status">正在核对接口合同与执行回执…</p> : null}
        {state.error ? (
          <Alert type="error" showIcon message="接口合同检查读取失败" description="未取得当前范围的合同比较结果。" action={<Button onClick={reloadReview}>重试</Button>} />
        ) : null}
        {report ? (
          <>
            <EvidenceBreakdown
              controlsHost={filterHost}
              key={query.range + search}
              label="按合同变化筛选"
              onFilterChange={() => setPage(1)}
              rows={rows.map((row) => ({ ...row, group: row.kind }))}
              unit="个变更"
              groups={{
                removed: [KIND_LABELS.removed, 'failed'],
                changed: [KIND_LABELS.changed, 'attention'],
                added: [KIND_LABELS.added, 'passed'],
                implementation: [KIND_LABELS.implementation, 'active'],
              }}
            >
              {(visible) => (
                <WorkbenchRecordList
                  selectedKey={selected?.key}
                  rowKey="key"
                  actionLabel="查看变更内容"
                  onRow={(row) => ({ id: `rpc-change-${row.key}` })}
                  onOpen={(row, trigger) => { focus.remember(trigger); onOpenChange(row.key) }}
                  columns={columns}
                  dataSource={visible}
                  scroll={{ x: 720 }}
                  emptyDescription={report.changes.length ? '没有匹配的接口变更' : stagedEmpty ? '暂无暂存的接口改动' : '本轮无接口合同变化'}
                  pagination={createBusinessTablePagination({
                    pagination: { current: Math.min(page, Math.max(1, Math.ceil(visible.length / pageSize))), pageSize },
                    total: visible.length,
                    onChange: (next, size) => {
                      setPage(next)
                      setPageSize(size)
                    },
                  })}
                />
              )}
            </EvidenceBreakdown>
            <div className="erp-dev-rpc-review__summary erp-dev-integration__surface-body">
              <span>{rows.length} 个变更 · 共 {report.methodCount} 个接口</span>
              <div className="erp-dev-rpc-review__identity">
                <code>基线 {report.base.slice(0, 12)}</code>
                <DevTimestamp value={report.readAt} action="读取于" />
              </div>
            </div>
          </>
        ) : null}
      </WorkbenchSection>
      {report ? (
        <section data-reading-group className="erp-dev-integration__materials">
          <h3>核验工具、样例回执与暂存来源</h3>
          <div className="erp-dev-integration__materials-content">
            <div className="erp-dev-rpc-review__checks" aria-label="本轮合同检查">
              {report.checks.map((check) => (
                <section key={check.key}>
                  <strong>{CHECK_LABELS[check.key]}</strong>
                  <Status
                    status={check.status}
                    historical={!report.current}
                    label={check.key === 'staging' && check.status === 'missing' && stagedFileCount === 0
                    ? '暂无相关暂存' : undefined}
                  />
                  <p>{check.message}</p>
                  {check.issues?.length ? (
                    <ul>
                      {check.issues.map((issue, index) => (
                        <li key={`${issue.key}:${index}`}><code>{issue.key}</code> · {issue.reason}</li>
                    ))}
                    </ul>
                ) : null}
                </section>
            ))}
            </div>
            <ExampleResult report={report} execution={execution} />

            <section className="erp-dev-reading-section">
              <h3>合同改动与暂存</h3>
              <WorkbenchFacts items={[
                { label: '相关文件', value: report.files.length },
                { label: '工作区有改动', value: report.files.filter((file) => file.worktreeChanged).length },
                { label: '已暂存', value: stagedFileCount },
              ]}
              />
            </section>
          </div>
        </section>
      ) : null}
      <AppPanel
        title={selected ? `${selected.label} · 合同差异` : '合同差异'}
        closable={{ placement: 'end', 'aria-label': '关闭合同差异' }}
        width="min(600px, 100vw)"
        open={Boolean(selected)}
        onClose={() => { focus.close(); onCloseChange() }}
        afterOpenChange={focus.afterOpenChange}
        destroyOnHidden
      >
        {selected ? (
          <div className="erp-dev-rpc-review__detail" aria-label={`${selected.label}变更详情`}>
            <div className="erp-dev-rpc-review__detail-heading">
              <code>{selected.key}</code>
            </div>
            <div className="erp-dev-rpc-review__diff">
              <p>
                {selected.consumers.length
                  ? `静态检查找到 ${selected.consumers.length} 处直接引用。`
                  : '静态检查未发现直接引用。'}
                动态调用仍需单独核对。
              </p>
              <MethodExampleResult report={report} selected={selected} />
              {selected.fields.length ? (
                <Table
                  rowKey="path"
                  size="middle"
                  bordered
                  columns={[
                            {
                              title: '变更项',
                              dataIndex: 'path',
                              render: (value) => (
                                <code>
                                  {value
                                    .replace(/^parameters\./u, 'params.')
                                    .replace(/^response\./u, '')}
                                </code>
                              ),
                            },
                            {
                              title: '基线',
                              dataIndex: 'before',
                              render: (value) => (
                                <code>{value ?? '未定义'}</code>
                              ),
                            },
                            {
                              title: '本轮',
                              dataIndex: 'after',
                              render: (value) => (
                                <code>{value ?? '已删除'}</code>
                              ),
                            },
                          ]}
                  dataSource={selected.fields}
                  scroll={{ y: 'min(36dvh, 360px)' }}
                  pagination={false}
                />
                      ) : (
                        <p>
                          相关实现有变化，字段结构未变；仍需核对权限、状态、幂等、错误及业务约束。
                        </p>
                      )}
              {contracts.has(selected.key) && <ChangeContract contract={contracts.get(selected.key)} />}
            </div>
          </div>
        ) : null}
      </AppPanel>
    </section>
  )
}
