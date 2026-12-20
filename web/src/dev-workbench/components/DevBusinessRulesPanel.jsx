import React, { useEffect, useState } from 'react'
import { Button, Space, Tag, Typography } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import WorkbenchRecordList from './WorkbenchRecordList.jsx'
import Drawer from '@/common/components/drawer/AppDrawer.jsx'
import SearchInput from '@/common/components/SearchInput'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { DEV_TESTING_ROUTE } from '../config/devRoutes.mjs'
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
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSurface, WorkbenchToolbar, useWorkbenchDrawerFocus } from './WorkbenchPattern.jsx'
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
  const [pagination, setPagination] = useState(null)
  const drawerFocus = useWorkbenchDrawerFocus()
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
  const page = pagination?.scope === scope ? pagination.page : 1
  const setPage = (value) => setPagination({ scope, page: value })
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
    drawerFocus.remember(trigger)
    setPage(Math.floor(filtered.indexOf(entry) / 8) + 1)
    update('rule', entry.id)
  }
  const columns = [
    {
      title: '关键规则',
      key: 'rule',
      render: (_, entry) => (
        <>
          <Button
            type="link"
            className="erp-dev-business-rules__open"
            aria-current={reading && selected?.id === entry.id ? 'true' : undefined}
            aria-haspopup={reading ? undefined : 'dialog'}
            aria-label={`查看${entry.label}的测试与门禁`}
            onClick={(event) => openRule(entry, event.currentTarget)}
          >
            {entry.label}
          </Button>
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
        <p>{entry.standard}</p>
        <RuleChecks entry={entry} />
        <section className="erp-dev-reading-section" key={entry.id}>
          <h3>校验与恢复图</h3>
          <DiagramViewer graph={diagram} label={diagram.label} />
        </section>
        <details className="erp-dev-business-rules__tests" key={`tests-${entry.id}`}>
          <summary>技术依据 · {entry.tests.length} 项用例</summary>
          <WorkbenchFacts items={[
            { label: '规则标识', value: <code>{entry.id}</code> },
            { label: '业务领域', value: entry.domain },
          ]}
          />
          <table data-table-lines="appearance" aria-label={`${entry.label}具名用例`}>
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
          </table>
        </details>
        <section className="erp-dev-reading-section">
          <Link target="_blank" rel="noopener noreferrer" to={buildDevDocsLocation({ path: 'docs/engineering/testing/自动化测试策略.md', headingId: 'business-correctness' })}>
            查看关键规则与发布门禁
          </Link>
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
  const Controls = pageTabs ? WorkbenchSurface : React.Fragment
  const renderControls = (actions) => (
    <Controls {...(pageTabs ? { kind: 'operations' } : {})}>
      {navigation && <WorkbenchToolbar tools={actions}>{navigation}</WorkbenchToolbar>}
      <WorkbenchToolbar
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
              <Button
                icon={<ReloadOutlined aria-hidden="true" />}
                loading={loading || reportReadStatus === 'pending'}
                onClick={() => { onReload(); setReload((value) => value + 1) }}
              >
                更新证据
              </Button>
            ) : (
              <>
                {reloadControl}
                <Button aria-label="重读数据库" icon={<ReloadOutlined aria-hidden="true" />} loading={loading} onClick={() => setReload((value) => value + 1)}>重读数据库</Button>
              </>
            )}
          </>
        )}
      >
        {pageTabs ? <AppSelect
          className="erp-dev-business-rules__category"
          aria-label="关键规则专项"
          placeholder="全部专项"
          value={filters.category || undefined}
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
      </WorkbenchToolbar>
      <WorkbenchToolbar className="erp-dev-business-rules__context" tools={<>{evidenceTools}{!navigation && actions}</>}>
        {sourceControl}
        <WorkbenchFacts items={[reportFact, databaseFact].filter(Boolean)} aria-live="polite" />
      </WorkbenchToolbar>
    </Controls>
  )
  const feedback = (
    <>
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
        renderControls={renderControls}
        chart={showChart && matching.length ? (
          <WorkbenchSurface>
            <DevRuleEvidenceChart rows={matching} onSelect={showDetails} />
          </WorkbenchSurface>
        ) : null}
        beforeTable={feedback}
        actionLabel="查看测试与门禁"
        scope={scope}
        onOpen={openRule}
        recordLabel={(row) => row.label}
        rowKey="id"
        columns={columns}
        scroll={{ x: '100%' }}
        dataSource={filtered}
        pagination={{
          current: selected ? Math.floor(filtered.indexOf(selected) / 8) + 1 : page,
          onChange: (value) => { setPage(value); update('rule', '') },
          pageSize: 8,
          showSizeChanger: false,
          hideOnSinglePage: true,
        }}
        emptyDescription="没有匹配的关键规则"
      />
      {reading && selected ? (
        <section className="erp-dev-reading-section" aria-label="所选规则">
          {renderDetails(selected)}
        </section>
      ) : null}
      {!reading ? (
        <Drawer
          title="业务规则与验证门禁"
          width={860}
          open={Boolean(selected)}
          onClose={() => {
            if (fromChain) {
              navigate(-1)
              return
            }
            drawerFocus.close()
            update('rule', '')
          }}
          afterOpenChange={drawerFocus.afterOpenChange}
          destroyOnHidden
        >
          {selected ? renderDetails(selected) : null}
        </Drawer>
      ) : null}
    </section>
  )
}
