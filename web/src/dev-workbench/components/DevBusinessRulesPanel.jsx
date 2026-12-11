import React, { useEffect, useState } from 'react'
import { Button, Space, Tag, Typography } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Table from '@/common/components/table/AppTable'
import Drawer from '@/common/components/drawer/AppDrawer.jsx'
import SearchInput from '@/common/components/SearchInput'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { MermaidDiagram } from '@/common/components/diagram/MermaidDiagram.jsx'
import { readIntegrationEvidence } from '../config/devIntegration.mjs'
import {
  BUSINESS_RULE_CATEGORIES,
  BUSINESS_RULE_DIAGRAMS,
  BUSINESS_RULE_GATE_LABELS,
  buildBusinessRuleRows,
  filterBusinessRuleRows,
  parseBusinessRuleSearch,
  normalizeBusinessRuleEvidence,
} from '../config/devBusinessRules.mjs'
import { useDevTestingReading, useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import DevTimestamp from './DevTimestamp.jsx'
import { DevSourceReference } from './DevSourceReferences.jsx'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchToolbar, useWorkbenchDrawerFocus } from './WorkbenchPattern.jsx'
import '../styles/dev-business-rules.css'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'

const categoryLabel = Object.fromEntries(BUSINESS_RULE_CATEGORIES.map(({ value, label }) => [value, label]))
const ruleCategories = [{ value: 'all', label: '全部专项' }, ...BUSINESS_RULE_CATEGORIES]

const EXECUTION_LABELS = { passed: '通过', failed: '失败', blocked: '受阻', skipped: '已跳过', pending: '待核对', unavailable: '读取失败', missing: '无结果' }
const EVIDENCE_LABELS = { current: '源码一致', historical: '历史证据', incomplete: '证据不完整', pending: '待核对', unavailable: '读取失败', missing: '缺证' }

function caseCounts(tests, field, labels) {
  return Object.entries(labels).flatMap(([key, label]) => {
    const count = tests.filter((test) => test[field] === key).length
    return count ? [`${label} ${count}`] : []
  }).join(' · ')
}

export default function DevBusinessRulesPanel({ report, reportCurrent, reportReadStatus, reportReadout, pageTabs = false }) {
  const [params, setParams] = useDevTestingReportSearch()
  const reading = useDevTestingReading()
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
  const filtered = filterBusinessRuleRows(rows, filters)
  const selected = filtered.find((entry) => entry.id === filters.rule)
  const scope = JSON.stringify([filters.category, filters.query])
  const page = pagination?.scope === scope ? pagination.page : 1
  const setPage = (value) => setPagination({ scope, page: value })
  const { sourceControl, reloadControl, reportFact, reportNotice, evidenceTools } = reportReadout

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
    if (key !== 'rule') { next.delete('rule'); setPage(1) }
    setParams(next, { replace: key === 'ruleQuery', preventScrollReset: true })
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
            onClick={(event) => {
              drawerFocus.remember(event.currentTarget)
              setPage(Math.floor(filtered.indexOf(entry) / 8) + 1)
              update('rule', entry.id)
            }}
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
        <WorkbenchFacts items={[
          { label: '规则标识', value: <code>{entry.id}</code> },
          { label: '业务领域', value: entry.domain },
          { label: '执行结果', value: caseCounts(entry.tests, 'executionStatus', EXECUTION_LABELS) },
          { label: '证据有效性', value: caseCounts(entry.tests, 'evidenceStatus', EVIDENCE_LABELS) },
        ]}
        />
        <div className="erp-dev-business-rules__tests">
          <table data-table-lines="appearance" aria-label={`${entry.label}具名用例`}>
            <thead>
              <tr><th scope="col">具名用例与来源</th><th scope="col">验证门禁</th><th scope="col">执行结果</th><th scope="col">证据有效性</th></tr>
            </thead>
            <tbody>
              {entry.tests.map(({ id, name, gate, file, executionStatus, evidenceStatus }) => (
                <tr key={id}>
                  <th scope="row"><code>{name}</code><small><DevSourceReference path={file} /></small></th>
                  <td>{BUSINESS_RULE_GATE_LABELS[gate]}</td>
                  <td>{evidenceStatus === 'historical' && executionStatus !== 'missing' ? '历史' : ''}{EXECUTION_LABELS[executionStatus]}</td>
                  <td>{EVIDENCE_LABELS[evidenceStatus]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <section className="erp-dev-reading-section" key={entry.id}>
          <h3>校验与恢复图</h3>
          <MermaidDiagram chart={diagram.chart} label={diagram.label} />
          <p>
            图中展示校验和恢复顺序。执行结果见上方具名用例。
          </p>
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
        <Tag>{loading || error ? '上次读取' : evidence.current ? '源码一致' : '历史源码'}</Tag>
        <DevTimestamp value={evidence.run.finishedAt} missing="完成时间未证明" />
        <span>{evidence.run.cleanupComplete ? '清理已读回' : '清理未证明'}</span>
      </Space>
    ) : <Typography.Text type="secondary">{loading ? '正在读取' : error ? '读取失败' : '暂无运行回执'}</Typography.Text>,
  }
  return (
    <section
      className="erp-dev-business-rules"
      aria-label="关键规则与发布门禁"
      aria-busy={loading || reportReadStatus === 'pending'}
    >
      <WorkbenchToolbar
        className="erp-dev-business-rules__toolbar"
        tools={(
          <>
            {reloadControl}
            <Button aria-label="重读数据库" icon={<ReloadOutlined aria-hidden="true" />} loading={loading} onClick={() => setReload((value) => value + 1)}>重读数据库</Button>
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
        <SearchInput
          aria-label="搜索关键规则"
          placeholder="搜规则、业务领域或用例"
          value={filters.query}
          onSearch={(value) => update('ruleQuery', value)}
          allowClear
        />
      </WorkbenchToolbar>
      <WorkbenchToolbar className="erp-dev-business-rules__context" tools={evidenceTools}>
        {sourceControl}
        <WorkbenchFacts items={[reportFact, databaseFact].filter(Boolean)} aria-live="polite" />
      </WorkbenchToolbar>
      {reportNotice}
      {error ? <WorkbenchNotice tone="error" title={error} /> : null}
      <Table
        rowKey="id"
        columns={columns}
        dataSource={filtered}
        pagination={{
          current: selected ? Math.floor(filtered.indexOf(selected) / 8) + 1 : page,
          onChange: (value) => { setPage(value); update('rule', '') },
          pageSize: 8,
          showSizeChanger: false,
          hideOnSinglePage: true,
        }}
        locale={{
          emptyText: (
            <Empty
              description="没有匹配的关键规则"
            />
          ),
        }}
      />
      {reading && selected ? (
        <section className="erp-dev-reading-section" aria-label="所选规则">
          <div><Button onClick={() => update('rule', '')}>返回规则清单</Button></div>
          {renderDetails(selected)}
        </section>
      ) : null}
      {!reading ? (
        <Drawer
          title="业务规则与验证门禁"
          width={860}
          open={Boolean(selected)}
          onClose={() => { drawerFocus.close(); update('rule', '') }}
          afterOpenChange={drawerFocus.afterOpenChange}
          destroyOnHidden
        >
          {selected ? renderDetails(selected) : null}
        </Drawer>
      ) : null}
    </section>
  )
}
