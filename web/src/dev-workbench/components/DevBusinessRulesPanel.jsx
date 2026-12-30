import React, { useEffect, useState } from 'react'
import { Space, Tag, Typography } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { useLocation, useNavigate } from 'react-router-dom'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { DevReferenceLink } from './DevReadingNavigation.jsx'
import { DevPageRefresh } from './DevPageHeader.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import WorkbenchRecordList from './WorkbenchRecordList.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import SearchInput from '@/common/components/SearchInput'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { createBusinessTablePagination, DEFAULT_BUSINESS_PAGE_SIZE } from '@/common/utils/pagination.mjs'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { DEV_TESTING_NAV_ITEMS, DEV_TESTING_ROUTE } from '../config/devRoutes.mjs'
import { BUSINESS_CASE_MAPPING } from '../config/devWorkspaceTools.mjs'
import { readIntegrationEvidence } from '../config/devIntegration.mjs'
import {
  BUSINESS_RULE_CATEGORIES,
  BUSINESS_RULE_DIAGRAMS,
  BUSINESS_RULE_GATE_LABELS,
  CASE_RESULTS,
  caseResult,
  buildBusinessRuleRows,
  filterBusinessRuleRows,
  parseBusinessRuleSearch,
  normalizeBusinessRuleEvidence,
} from '../config/devBusinessRules.mjs'
import { useDevTestingReading, useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import DevTimestamp from './DevTimestamp.jsx'
import DevRuleEvidenceChart, { RuleChecks } from './DevRuleEvidenceChart.jsx'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSurface, WorkbenchToolbar, useWorkbenchPanelFocus } from './WorkbenchPattern.jsx'
import '../styles/dev-business-rules.css'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'

const categoryLabel = Object.fromEntries(BUSINESS_RULE_CATEGORIES.map(({ value, label }) => [value, label]))
const ruleCategories = [{ value: 'all', label: '全部专项' }, ...BUSINESS_RULE_CATEGORIES]

const EXECUTION_LABELS = { passed: '通过', failed: '失败', blocked: '受阻', skipped: '已跳过', pending: '待核对', unavailable: '读取失败', missing: '无结果' }
const EVIDENCE_LABELS = { current: '受测版本一致', historical: '历史证据', incomplete: '证据不完整', pending: '待核对', unavailable: '读取失败', missing: '缺证' }

function caseCounts(tests, field, labels) {
  return Object.entries(labels).flatMap(([key, label]) => {
    const count = tests.filter((test) => test[field] === key).length
    return count ? [`${label} ${count}`] : []
  }).join(' · ')
}

const caseSources = [
  { value: 'rules', label: '按规则' },
  { value: 'mapping', label: '按节点映射' },
  { value: 'source-cases', label: '按链路' },
]

export function BusinessCaseIndex({ value }) {
  const navigate = useNavigate()
  const { search, state } = useLocation()
  const select = (key) => {
    if (value === key) return
    const target = key === 'mapping'
      ? BUSINESS_CASE_MAPPING
      : DEV_TESTING_NAV_ITEMS.find((item) => item.key === key)
    const params = new URLSearchParams(search)
    const next = new URLSearchParams(target.search)
    if (params.getAll('customer').length === 1) next.set('customer', params.get('customer'))
    navigate({ pathname: target.route, search: `?${next}` }, { state, preventScrollReset: true })
  }
  return <Segmented aria-label="业务用例索引" value={value} options={caseSources} onChange={select} />
}

export default function DevBusinessRulesPanel({ navigation, report, reportCurrent, reportReadStatus, reportReadout, pageTabs = false }) {
  const [params, setParams] = useDevTestingReportSearch()
  const reading = useDevTestingReading()
  const navigate = useNavigate()
  const previous = useLocation().state?.flowReturnFrames?.at(-1)
  const fromChain = previous?.pathname === DEV_TESTING_ROUTE && new URLSearchParams(previous.search).get('view') === 'source-cases'
  const [evidence, setEvidence] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const [detailView, setDetailView] = useState('tests')
  const [pagination, setPagination] = useState({ pageSize: DEFAULT_BUSINESS_PAGE_SIZE })
  const panelFocus = useWorkbenchPanelFocus()
  const filters = parseBusinessRuleSearch(params)
  const rows = buildBusinessRuleRows({
    report,
    reportCurrent,
    reportReadStatus,
    evidence,
    databaseReadStatus: loading ? 'pending' : error ? 'failed' : 'ready',
  })
  const result = CASE_RESULTS.find(({ key }) => key === params.get('ruleResult'))
  const matching = filterBusinessRuleRows(rows, filters)
  const filtered = result ? matching.filter((entry) => entry.tests.some((item) => caseResult(item.status) === result.key)) : matching
  const selected = filtered.find((entry) => entry.id === filters.rule)
  const showChart = pageTabs && !filters.rule && (params.get('ruleDisplay') === 'chart' ||
    (!params.has('ruleDisplay') && !result && !filters.category && !filters.query))
  const scope = JSON.stringify([filters.category, filters.query, result?.key])
  const { pageSize } = pagination
  const listPage = pagination.scope === scope ? pagination.current : 1
  const current = selected ? Math.floor(filtered.indexOf(selected) / pageSize) + 1 : listPage
  const setPage = (nextPage, size = pageSize) => setPagination({ scope, current: nextPage, pageSize: size })
  const { sourceControl, reloadControl, reportFact, reportNotice, evidenceTools, onReload } = reportReadout

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    readIntegrationEvidence({ signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) {
          setEvidence(normalizeBusinessRuleEvidence(value))
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(
            '数据库场景证据读取失败，请重新读取；规则与测试关联仍可查看。'
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [reload])

  const update = (key, value) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key === 'ruleDisplay' && value === 'chart') next.delete('ruleResult')
    if (key !== 'rule') {
      next.delete('rule')
      if (key === 'ruleQuery' || key === 'ruleCategory') {
        next.delete('ruleDisplay')
        next.delete('ruleResult')
      }
      setPage(1)
    }
    setParams(next, { replace: key === 'ruleQuery', preventScrollReset: true })
  }
  const showDetails = ({ category, result: outcome }) => {
    const next = new URLSearchParams(params)
    if (category) next.set('ruleCategory', category)
    if (outcome) next.set('ruleResult', outcome)
    next.set('ruleDisplay', 'detail')
    setPage(1)
    setParams(next, { preventScrollReset: true })
  }
  const openRule = (entry, trigger) => {
    panelFocus.remember(trigger)
    update('rule', entry.id)
  }
  const columns = [
    {
      title: '关键规则',
      key: 'rule',
      render: (_, entry) => (
        <>
          {entry.label}
          <p className="erp-dev-business-rules__standard">{entry.standard}</p>
        </>
      ),
    },
    { title: '专项', dataIndex: 'category', width: 152, render: (category) => categoryLabel[category] },
    {
      title: '用例与执行结果',
      key: 'execution',
      width: 148,
      render: (_, entry) => (
        <>
          <strong>{entry.tests.length} 项具名用例</strong>
          <small className="erp-dev-business-rules__count">{caseCounts(entry.tests, 'executionStatus', EXECUTION_LABELS)}</small>
        </>
      ),
    },
    {
      title: '证据有效性',
      key: 'evidence',
      width: 136,
      render: (_, entry) => caseCounts(entry.tests, 'evidenceStatus', EVIDENCE_LABELS),
    },
  ]

  const renderDetails = (entry) => {
    const diagram = BUSINESS_RULE_DIAGRAMS[entry.category]
    return (
      <section
        className="erp-dev-business-rules__detail"
        aria-label={`${entry.label}详情`}
      >
        <Typography.Title level={4}>{entry.label}</Typography.Title>
        <p className={reading ? undefined : 'erp-workbench-record-context'}>{entry.standard}</p>
        <RuleChecks entry={entry} />
        <Segmented
          aria-label="关键规则查阅"
          options={[{ value: 'tests', label: '具名用例' }, { value: 'diagram', label: '规则图' }]}
          value={detailView}
          onChange={setDetailView}
        />
        <section hidden={detailView !== 'diagram'} className="erp-dev-reading-section" key={entry.id}>
          <DiagramViewer notation="flowchart" graph={diagram} label={diagram.label} heading={{ title: diagram.label, section: true }} />
        </section>
        <section hidden={detailView !== 'tests'} className="erp-dev-business-rules__tests" key={`tests-${entry.id}`}>
          <h3>技术依据 · {entry.tests.length} 项用例</h3>
          <WorkbenchFacts items={[
            { label: '规则标识', value: <code>{entry.id}</code> },
            { label: '业务领域', value: entry.domain },
          ]}
          />
          <AppReadTable aria-label={`${entry.label}具名用例`}>
            <thead>
              <tr><th scope="col">具名用例</th><th scope="col">验证门禁</th><th scope="col">执行结果</th><th scope="col">证据有效性</th></tr>
            </thead>
            <tbody>
              {entry.tests.map(({ id, name, gate, executionStatus, evidenceStatus }) => (
                <tr key={id}>
                  <th scope="row" aria-label={name}><code>{name}</code></th>
                  <td>{BUSINESS_RULE_GATE_LABELS[gate]}</td>
                  <td>{evidenceStatus === 'historical' && executionStatus !== 'missing' ? '历史' : ''}{EXECUTION_LABELS[executionStatus]}</td>
                  <td>{EVIDENCE_LABELS[evidenceStatus]}</td>
                </tr>
              ))}
            </tbody>
          </AppReadTable>
        </section>
        <section className="erp-dev-reading-section">
          <DevReferenceLink buttonType="default" to={buildDevDocsLocation({ path: 'docs/engineering/testing/自动化测试策略.md', headingId: 'business-correctness' })}>
            查看关键规则与发布门禁
          </DevReferenceLink>
        </section>
      </section>
    )
  }

  const databaseFact = {
    label: '隔离数据库证据',
    value: evidence?.run ? (
      <Space wrap size={[8, 2]}>
        <Tag>{loading || error ? '上次读取' : evidence.current ? '受测版本一致' : '历史版本'}</Tag>
        <DevTimestamp value={evidence.run.finishedAt} missing="完成时间未证明" />
        <span>{evidence.run.cleanupComplete ? '清理已读回' : '清理未证明'}</span>
      </Space>
    ) : <Typography.Text type="secondary">{loading ? '正在读取' : error ? '读取失败' : '暂无运行回执'}</Typography.Text>,
  }
  if (reading) {
    return (
      <section className="erp-dev-business-rules" aria-label="所选规则">
        {reportNotice}
        {error && <WorkbenchNotice tone="error" title={error} />}
        <WorkbenchFacts items={[reportFact, databaseFact].filter(Boolean)} />
        {selected ? renderDetails(selected) : <WorkbenchNotice tone="warning" title="没有匹配的关键规则" />}
      </section>
    )
  }
  const controls = (
    <WorkbenchToolbar
      surface={pageTabs}
      className="erp-dev-business-rules__toolbar"
      tools={(
        <>
          {pageTabs ? (
            <Segmented
              aria-label="验证结果视图"
              value={showChart ? 'chart' : 'detail'}
              onChange={(value) => update('ruleDisplay', value)}
              options={[
                { value: 'chart', label: '图表' },
                { value: 'detail', label: '明细' },
              ]}
            />
          ) : null}
          {showChart ? (
            <DevPageRefresh
              label="更新证据"
              loading={loading || reportReadStatus === 'pending'}
              onClick={() => { onReload(); setReload((value) => value + 1) }}
            />
          ) : (
            <>
              {reloadControl}
              <ToolbarButton aria-label="重读数据库" icon={<ReloadOutlined aria-hidden="true" />} loading={loading} onClick={() => setReload((value) => value + 1)}>重读数据库</ToolbarButton>
            </>
          )}
        </>
      )}
    >
      {navigation}
      {sourceControl}
      {pageTabs ? <FixedFilterPicker
        className="erp-dev-business-rules__category"
        label="关键规则专项"
        value={filters.category || 'all'}
        onChange={(value) => update('ruleCategory', value === 'all' ? '' : value)}
        options={ruleCategories}
      /> : <FilterChipGroup
        allowClear
        label="关键规则专项"
        aria-label="关键规则专项"
        value={filters.category}
        onChange={(value) => update('ruleCategory', value)}
        options={[
          { value: '', label: '全部专项' },
          ...BUSINESS_RULE_CATEGORIES.map(({ value, label }) => ({
            value,
            label,
          })),
        ]}
      />}
      {result ? <Tag closable onClose={() => update('ruleResult', '')}>{result.label}</Tag> : null}
      <SearchInput
        aria-label="搜索关键规则"
        placeholder="搜规则、领域或用例"
        value={filters.query}
        onSearch={(value) => update('ruleQuery', value)}
        allowClear
      />
      {evidenceTools}
    </WorkbenchToolbar>
  )
  const feedback = (
    <>
      <WorkbenchFacts items={[reportFact, databaseFact].filter(Boolean)} aria-live="polite" />
      {reportNotice}
      {error ? <WorkbenchNotice tone="error" title={error} /> : null}
    </>
  )
  return (
    <section
      className="erp-dev-business-rules"
      aria-label="关键规则与发布门禁"
      aria-busy={loading || reportReadStatus === 'pending'}
    >
      <WorkbenchRecordList
        controls={controls}
        chart={showChart && matching.length ? (
          <WorkbenchSurface>
            {feedback}
            <DevRuleEvidenceChart rows={matching} onSelect={showDetails} />
          </WorkbenchSurface>
        ) : null}
        tableHeader={feedback}
        actionLabel="查看测试与门禁"
        selectedKey={selected?.id}
        onOpen={openRule}
        rowKey="id"
        columns={columns}
        scroll={{ x: '100%' }}
        dataSource={filtered}
        pagination={createBusinessTablePagination({
          pagination: { current, pageSize },
          total: filtered.length,
          onChange: (nextPage, size) => {
            setPage(nextPage, size)
            if (filters.rule) update('rule', '')
          },
        })}
        emptyDescription="没有匹配的关键规则"
      />
      <AppPanel
        title="业务规则与验证门禁"
        width={860}
        open={Boolean(selected)}
        onClose={() => {
          if (fromChain) {
            navigate(-1)
            return
          }
          panelFocus.close()
          setPage(current)
          update('rule', '')
        }}
        afterOpenChange={panelFocus.afterOpenChange}
        destroyOnHidden
      >
        {selected ? renderDetails(selected) : null}
      </AppPanel>
    </section>
  )
}
