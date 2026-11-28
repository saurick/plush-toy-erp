import React, { useEffect, useState } from 'react'
import { Alert, Button, Tag, Typography } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Table from '@/common/components/table/AppTable'
import Drawer from '@/common/components/drawer/AppDrawer.jsx'
import SearchInput from '@/common/components/SearchInput'
import { MermaidDiagram } from '@/common/components/diagram/MermaidDiagram.jsx'
import { readIntegrationEvidence } from '../config/devIntegration.mjs'
import {
  BUSINESS_RULE_CATEGORIES,
  BUSINESS_RULE_DIAGRAMS,
  BUSINESS_RULE_STATUS,
  buildBusinessRuleRows,
  filterBusinessRuleRows,
  parseBusinessRuleSearch,
  normalizeBusinessRuleEvidence,
} from '../config/devBusinessRules.mjs'
import { useDevTestingReading, useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import DevTimestamp from './DevTimestamp.jsx'
import '../styles/dev-business-rules.css'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'

const gateLabel = (key) =>
  ({ server: 'Go 后端单元与合同', web: 'Node.js 前端回归', postgres: '隔离 PostgreSQL' })[key]

function RuleStatus({ status }) {
  const [label, color] =
    BUSINESS_RULE_STATUS[status] || BUSINESS_RULE_STATUS.missing
  return <Tag color={color}>{label}</Tag>
}

export default function DevBusinessRulesPanel({ report, reportCurrent, onRunConsistency, consistencyBusy }) {
  const [params, setParams] = useDevTestingReportSearch()
  const reading = useDevTestingReading()
  const [evidence, setEvidence] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const [page, setPage] = useState(1)
  const filters = parseBusinessRuleSearch(params)
  const rows = buildBusinessRuleRows({ report, reportCurrent, evidence })
  const filtered = filterBusinessRuleRows(rows, filters)
  const selected = filtered.find((entry) => entry.id === filters.rule)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    setEvidence(null)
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
    setParams(next, { replace: key === 'ruleQuery' })
  }
  const columns = [
    {
      title: '关键规则',
      key: 'rule',
      render: (_, entry) => (
        <Button
          type="link"
          aria-current={reading && selected?.id === entry.id ? 'true' : undefined}
          aria-haspopup={reading ? undefined : 'dialog'}
          aria-label={`查看${entry.label}的测试与门禁`}
          onClick={() => {
            setPage(Math.floor(filtered.indexOf(entry) / 8) + 1)
            update('rule', entry.id)
          }}
        >
          {entry.label}
        </Button>
      ),
    },
    {
      title: '用例证据',
      key: 'evidence',
      width: 155,
      render: (_, entry) => (
        <RuleStatus status={entry.status} />
      ),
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
        <RuleStatus status={entry.status} />
        <div className="erp-dev-business-rules__tests">
          <table data-table-lines="appearance" aria-label={`${entry.label}具名用例`}>
            <thead>
              <tr><th scope="col">具名用例</th><th scope="col">验证门禁</th><th scope="col">执行证据</th></tr>
            </thead>
            <tbody>
              {entry.tests.map(({ id, name, gate, status }) => (
                <tr key={id}>
                  <th scope="row"><code>{name}</code></th>
                  <td>{gateLabel(gate)}</td>
                  <td><RuleStatus status={status} /></td>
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
          <Link target="_blank" rel="noopener noreferrer" to={buildDevDocsLocation({ path: 'docs/product/自动化测试策略.md', headingId: 'business-correctness' })}>
            查看关键规则与发布门禁
          </Link>
        </section>
      </section>
    )
  }

  return (
    <section
      className="erp-dev-business-rules"
      aria-label="关键规则与发布门禁"
      aria-busy={loading}
    >
      <p className="erp-dev-business-rules__run">
        前端与后端证据：<Tag>{!report ? '未采集' : reportCurrent ? '当前工作区' : '历史报告'}</Tag>
        {report ? <DevTimestamp value={report.generatedAt} missing="采集时间未证明" /> : null}
      </p>
      <div className="erp-dev-business-rules__toolbar">
        {onRunConsistency ? <Button disabled={consistencyBusy} onClick={onRunConsistency}>运行业务数据一致性专项</Button> : null}
        <FilterChipGroup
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
        />
        <SearchInput
          aria-label="搜索关键规则"
          placeholder="搜规则或业务"
          searchHint="可搜索：规则名称、业务、测试名"
          value={filters.query}
          onSearch={(value) => update('ruleQuery', value)}
          allowClear
        />
        <Button
          icon={<ReloadOutlined aria-hidden="true" />}
          loading={loading}
          onClick={() => setReload((value) => value + 1)}
        >
          重新读取数据库证据
        </Button>
      </div>

      {error ? <Alert type="error" showIcon message={error} /> : null}
      {evidence?.run ? (
        <p className="erp-dev-business-rules__run">
          数据库运行：<Tag>{evidence.current ? '源码一致' : '历史源码'}</Tag>
          <DevTimestamp
            value={evidence.run.finishedAt}
            missing="完成时间未证明"
          />
          <span>
            {evidence.run.cleanupComplete ? '清理已读回' : '清理未证明'}
          </span>
        </p>
      ) : !loading && !error ? (
        <p>尚无可读取的隔离数据库运行证据。</p>
      ) : null}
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
        <Drawer title="业务规则与验证门禁" width={860} open={Boolean(selected)} onClose={() => update('rule', '')} destroyOnHidden>
          {selected ? renderDetails(selected) : null}
        </Drawer>
      ) : null}
    </section>
  )
}
