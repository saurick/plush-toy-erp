import React, { useMemo, useState } from 'react'
import { Button, Grid, Space, Tag, Typography } from 'antd'
import { FileSearchOutlined } from '@ant-design/icons'
import Drawer from '@/common/components/drawer/AppDrawer.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import SearchInput from '@/common/components/SearchInput'
import Table from '@/common/components/table/AppTable'
import { BUSINESS_RULE_GATE_LABELS, BUSINESS_RULES } from '../config/devBusinessRules.mjs'
import { groupBusinessChainOptions } from '../config/devBusinessChainCatalog.mjs'
import { chainStepAuditURL } from '../config/devBusinessChainVerification.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { buildTestingScenarioCoverage, scenarioCaseGraph } from '../config/devTestingOverview.mjs'
import { describeDevBusinessChainStep } from '../config/devBusinessChainProjection.mjs'
import { DEV_PAGINATION } from '../config/devPagination.mjs'
import { DEV_TESTING_ROUTE } from '../config/devRoutes.mjs'
import { useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { WorkbenchReading, WorkbenchSection, useWorkbenchDrawerFocus } from './WorkbenchPattern.jsx'
import { useMostRecentChainAudit } from './DevTestingOverview.jsx'
import BusinessChainDesignPicker from './flow-state/BusinessChainDesignPicker.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import DevTimestamp from './DevTimestamp.jsx'
import '../styles/dev-business-rules.css'

const rulesById = new Map(BUSINESS_RULES.map((rule) => [rule.id, rule]))
const chains = DEV_FLOW_STATE_CATALOG.businessChains
const chainChoices = chains.map(({ key, label }) => ({ value: key, label }))
const chainOptionGroups = groupBusinessChainOptions(DEV_FLOW_STATE_CATALOG.businessChainOverview, chainChoices)

function RuleReference({ rule, label = rule.label }) {
  const query = new URLSearchParams({ view: 'coverage', coverage: 'rules', rule: rule.id })
  return <DevReadingLink to={`${DEV_TESTING_ROUTE}?${query}`} fromLabel="链路用例">{label}</DevReadingLink>
}

function NamedCases({ query, onSearch }) {
  const term = query.trim().toLocaleLowerCase()
  const groups = BUSINESS_RULES.map((rule) => ({
    rule,
    tests: rule.tests.filter(({ name }) => [name, rule.label].some((value) => value.toLocaleLowerCase().includes(term))),
  })).filter(({ tests }) => tests.length)
  const count = groups.reduce((total, { tests }) => total + tests.length, 0)
  return (
    <WorkbenchSection flat title="具名用例" description={`${groups.length} 项规则 · ${count} 条用例关联`}>
      <SearchInput
        aria-label="搜索用例或规则"
        placeholder="搜用例名称或业务规则"
        value={query}
        onSearch={onSearch}
        allowClear
      />
      {!count ? <Typography.Text type="secondary">未找到符合条件的具名用例</Typography.Text> : null}
      {groups.map(({ rule, tests }) => (
        <details className="erp-dev-case-group" key={rule.id + term} open={Boolean(term)}>
          <summary>{rule.label} · {tests.length} 条</summary>
          <ul>
            {tests.map(({ name, gate, file }) => (
              <li key={`${file}:${name}`}>
                <code>{name}</code>
                {BUSINESS_RULE_GATE_LABELS[gate]}
              </li>
            ))}
          </ul>
          <RuleReference rule={rule} label="查看规则与执行结果" />
        </details>
      ))}
    </WorkbenchSection>
  )
}

const ruleColumns = [
  { title: '业务规则', key: 'rule', width: 210, render: (_, rule) => <RuleReference rule={rule} /> },
  { title: '预期要求', dataIndex: 'standard' },
]

const caseTones = { failed: 'error', partial: 'warning', unavailable: 'error' }

function ScenarioPath({ chain, scenario, audit, step, onStep }) {
  const graph = useMemo(() => scenarioCaseGraph(chain, scenario), [chain, scenario])
  const current = graph.steps.find((item) => item.key === step) || graph.steps[0]
  if (!current) return <Typography.Text type="secondary">此场景还没有登记环节。</Typography.Text>
  const outcome = scenario.stepResults[current.key]
  const chosen = graph.edges.find((edge) => edge.key === current.key)
  const inspect = (id) => {
    const node = graph.nodes.find((item) => item.id === id)
    const edge = graph.edges.find((item) => item.id === id) ||
      graph.edges.find((item) => item.to === node?.key) || graph.edges.find((item) => item.from === node?.key)
    if (edge) onStep(edge.key)
  }
  const details = describeDevBusinessChainStep(DEV_FLOW_STATE_CATALOG, current)
  const batch = audit?.report.chains.some((item) => item.key === chain.key && item.steps.some((row) => row.key === current.key)) ? audit.batch : ''
  return (
    <>
      <DiagramViewer
        responsive
        graph={graph}
        label={`${chain.label} · ${scenario.label}`}
        interactiveNodes={graph.nodes}
        interactiveEdges={graph.edges.map((edge) => ({ ...edge, selectId: edge.id }))}
        selectedNodeId={chosen?.id}
        onNodeSelect={inspect}
      />
      <section className="erp-dev-case-inspector" aria-label="当前验收环节">
        <div className="erp-dev-case-inspector__title">
          <Space wrap>
            <strong>{current.label}</strong>
            {outcome === 'passed' || outcome === 'failed' ? (
              <Tag color={outcome === 'failed' ? 'error' : undefined}>
                {audit.freshness === 'historical' ? '历史' : '本批'}{outcome === 'failed' ? '失败' : '通过'}
              </Tag>
            ) : <Typography.Text type="secondary">此环节{scenario.status === 'loading' ? '核对中' : '未证明'}</Typography.Text>}
          </Space>
          <DevReadingLink to={chainStepAuditURL(chain.key, current.key, batch)} fromLabel="链路用例">
            {batch ? '查本批实测' : '查验收记录'}
          </DevReadingLink>
        </div>
        {details.condition ? <p>{details.condition}</p> : null}
        {details.results.length ? <p>预期 · {details.results.join('、')}</p> : null}
        <Space wrap>
          <Typography.Text type="secondary">关联规则</Typography.Text>
          {current.verificationRuleIds.map((id) => <RuleReference key={id} rule={rulesById.get(id)} />)}
          {!current.verificationRuleIds.length ? '未登记' : null}
        </Space>
      </section>
      <details className="erp-dev-case-group">
        <summary>全部登记环节 · {chain.steps.length}</summary>
        {chain.steps.map((item) => (
          <div className="erp-dev-case-inspector__title" key={item.key}>
            <DevReadingLink to={chainStepAuditURL(chain.key, item.key)} fromLabel="链路用例">{item.label}</DevReadingLink>
            <Space wrap>{item.verificationRuleIds.map((id) => <RuleReference key={id} rule={rulesById.get(id)} />)}</Space>
          </div>
        ))}
      </details>
    </>
  )
}

export default function DevTestingSourceCases() {
  const [params, setParams] = useDevTestingReportSearch()
  const narrow = Grid.useBreakpoint().xs
  const focus = useWorkbenchDrawerFocus()
  const [index, setIndex] = useState(() => params.get('section') === 'rules' ? 'rules' : 'cases')
  const chain = chains.find(({ key }) => key === params.get('sourceChain')) || chains[0]
  const batch = useMostRecentChainAudit(true, chain.key)
  const audit = batch?.audit
  const loading = !batch
  const unavailable = batch?.failed
  const coverage = useMemo(() => buildTestingScenarioCoverage([chain], audit, { loading, unavailable }), [chain, audit, loading, unavailable])
  const scenarios = coverage.rows[0].cells
  const scenario = scenarios.find((cell) => cell.kind === params.get('sourceScenario')) || scenarios[0]
  const historical = audit?.freshness === 'historical'
  const query = (params.get('caseQuery') || '').slice(0, 120)
  const section = params.get('section')
  const technical = ['cases', 'rules'].includes(section) || (!section && Boolean(query))
  const update = (changes, replace = false) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace, preventScrollReset: true })
  }
  const selectChain = (value) => update({ sourceChain: value, sourceStep: '', sourceScenario: '' })
  return (
    <WorkbenchReading
      label="业务链路"
      catalog={narrow ? (
        <BusinessChainDesignPicker
          kind="chain"
          value={chain.key}
          groups={chainOptionGroups}
          onChange={selectChain}
        />
      ) : null}
      detailLabel="业务链验收步骤"
      items={chainChoices}
      value={chain.key}
      onChange={selectChain}
    >
      <WorkbenchSection
        title={chain.label}
        actions={audit ? (
          <Space wrap>
            <Tag>{historical ? '历史批次' : '批次与当前改动未绑定'}</Tag>
            <DevTimestamp value={audit.report.generatedAt} />
          </Space>
        ) : <Typography.Text type="secondary">{batch?.message || '正在匹配实测记录'}</Typography.Text>}
        tools={(
          <Button
            type="text"
            icon={<FileSearchOutlined aria-hidden="true" />}
            onClick={(event) => { focus.remember(event.currentTarget); update({ section: index }) }}
          >
            规则与用例
          </Button>
        )}
        controls={(
          <FilterChipGroup
            aria-label="验收场景"
            value={scenario.kind}
            options={scenarios.map(({ kind, label, total, failed, passed }) => ({
              value: kind,
              label,
              count: failed ? <Typography.Text type="danger">{failed} 失败</Typography.Text> : passed ? `${passed}/${total}` : total,
            }))}
            onChange={(kind) => update({ sourceScenario: kind, sourceStep: '' })}
          />
        )}
      >
        <Space wrap aria-live="polite">
          <Tag color={caseTones[scenario.status]}>
            {scenario.status === 'covered' && historical ? '历史覆盖' : scenario.statusLabel}
          </Tag>
          <Typography.Text type="secondary">
            {scenario.total} 个关联环节{scenario.passed + scenario.failed ? ` · 通过 ${scenario.passed} · 失败 ${scenario.failed}` : ' · 路径图展示验收要求'}
          </Typography.Text>
        </Space>
        <ScenarioPath
          key={chain.key + scenario.kind}
          chain={chain}
          scenario={scenario}
          audit={audit}
          step={params.get('sourceStep')}
          onStep={(value) => update({ sourceStep: value }, true)}
        />
      </WorkbenchSection>
      <Drawer
        title="规则与用例"
        width={820}
        open={technical}
        destroyOnHidden
        onClose={() => { focus.close(); update({ section: 'steps', caseQuery: '' }, true) }}
        afterOpenChange={focus.afterOpenChange}
      >
        <Segmented
          aria-label="规则与用例分类"
          value={section === 'rules' ? 'rules' : 'cases'}
          options={[{ value: 'cases', label: '具名用例' }, { value: 'rules', label: '业务规则' }]}
          onChange={(value) => { setIndex(value); update({ section: value }, true) }}
        />
        {section === 'rules' ? (
          <WorkbenchSection flat title="业务规则与预期要求">
            <Table rowKey="id" size="small" dataSource={BUSINESS_RULES} columns={ruleColumns} scroll={{ x: 720 }} pagination={DEV_PAGINATION} />
          </WorkbenchSection>
        ) : <NamedCases query={query} onSearch={(value) => update({ caseQuery: value.slice(0, 120) }, true)} />}
      </Drawer>
    </WorkbenchReading>
  )
}
