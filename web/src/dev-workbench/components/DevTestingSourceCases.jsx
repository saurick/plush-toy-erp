import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Checkbox, Grid, Space, Tag, Typography } from 'antd'
import { FileSearchOutlined } from '@ant-design/icons'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import SearchInput from '@/common/components/SearchInput'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import Table from '@/common/components/table/AppTable'
import { BUSINESS_RULE_GATE_LABELS, BUSINESS_RULES } from '../config/devBusinessRules.mjs'
import { chainScenarioStepAuditLink } from '../config/devBusinessChainVerification.mjs'
import { BUSINESS_CHAIN_GROUPS, BUSINESS_CHAIN_CHOICES, DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { buildTestingScenarioCoverage, scenarioCaseGraph } from '../config/devTestingOverview.mjs'
import { describeDevBusinessChainStep } from '../config/devBusinessChainProjection.mjs'
import AppPagination from '@/common/components/pagination/AppPagination.jsx'
import { EMBEDDED_ROWS, useWorkbenchPagination } from '@/dev-workbench/config/devPagination.mjs'
import { DEV_TESTING_ROUTE } from '../config/devRoutes.mjs'
import { useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { WorkbenchReading, WorkbenchSection, WorkbenchToolbar, useWorkbenchPanelFocus } from './WorkbenchPattern.jsx'
import { useMostRecentChainAudit } from './DevTestingOverview.jsx'
import BusinessChainDesignPicker from './flow-state/BusinessChainDesignPicker.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import DevTimestamp from './DevTimestamp.jsx'
import '../styles/dev-business-rules.css'
import '../styles/dev-testing-simplicity.css'

const rulesById = new Map(BUSINESS_RULES.map((rule) => [rule.id, rule]))
const chains = DEV_FLOW_STATE_CATALOG.businessChains

function RuleReference({ rule }) {
  const query = new URLSearchParams({ view: 'coverage', coverage: 'rules', rule: rule.id })
  return <DevReadingLink to={`${DEV_TESTING_ROUTE}?${query}`} fromLabel="链路用例">{rule.label}</DevReadingLink>
}

function NamedCases({ query, onSearch }) {
  const term = query.trim().toLocaleLowerCase()
  const groups = BUSINESS_RULES.map((rule) => ({
    rule,
    tests: rule.tests.filter(({ name }) => [name, rule.label].some((value) => value.toLocaleLowerCase().includes(term))),
  })).filter(({ tests }) => tests.length)
  const [page, setPage] = useState(1)
  const results = useRef(null)
  useLayoutEffect(() => {
    const body = results.current?.closest('.app-panel-body')
    if (body) body.scrollTop = 0
  }, [page])
  const start = (page - 1) * EMBEDDED_ROWS.pageSize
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
      <div ref={results}>
        {groups.slice(start, start + EMBEDDED_ROWS.pageSize).map(({ rule, tests }) => (
          <section className="erp-dev-case-group" key={rule.id + term}>
            <h3>{rule.label} · {tests.length} 条</h3>
            <ul>
              {tests.map(({ name, gate, file }) => (
                <li key={`${file}:${name}`}>
                  <code>{name}</code>
                  {BUSINESS_RULE_GATE_LABELS[gate]}
                </li>
              ))}
            </ul>
            <p>{rule.standard}</p>
          </section>
        ))}
      </div>
      <AppPagination {...EMBEDDED_ROWS} total={groups.length} current={page} onChange={setPage} />
    </WorkbenchSection>
  )
}

const ruleColumns = [
  { title: '业务规则', dataIndex: 'label', width: 210 },
  { title: '预期要求', dataIndex: 'standard' },
]

const caseTones = { failed: 'error', partial: 'warning', unavailable: 'error' }

function StepResult({ scenario, step, historical }) {
  if (!scenario.stepKeys.includes(step.key)) return <Typography.Text type="secondary">场景外</Typography.Text>
  const outcome = scenario.stepResults[step.key]
  if (outcome !== 'passed' && outcome !== 'failed') {
    return <Typography.Text type="secondary">{scenario.status === 'partial' || scenario.status === 'failed' ? '缺少步骤凭据' : scenario.statusLabel}</Typography.Text>
  }
  return (
    <Tag color={outcome === 'failed' ? 'error' : undefined}>
      {historical ? '历史' : '本批'}{outcome === 'failed' ? '失败' : '通过'}
    </Tag>
  )
}

function StepTable({ steps, current, scenario, historical, onStep }) {
  return (
    <div className="erp-dev-tool-table-wrap">
      <AppReadTable className="erp-dev-testing-simple-table" aria-label="验收环节明细">
        <colgroup><col /><col width="98" /><col /></colgroup>
        <thead>
          <tr><th scope="col">验收环节</th><th scope="col">当前场景</th><th scope="col">关联规则</th></tr>
        </thead>
        <tbody>
          {steps.map((item) => (
            <tr
              key={item.key}
              aria-selected={item.key === current.key}
              {...recordRowAction(() => onStep(item.key), { popup: false, title: '查看环节条件、预期和验收依据' })}
            >
              <th scope="row">{item.label}</th>
              <td><StepResult scenario={scenario} step={item} historical={historical} /></td>
              <td>{item.verificationRuleIds.map((id) => rulesById.get(id).label).join('、') || '未登记'}</td>
            </tr>
          ))}
        </tbody>
      </AppReadTable>
    </div>
  )
}

function ScenarioPath({ chain, scenario, audit, step, view, update }) {
  const graph = useMemo(() => scenarioCaseGraph(chain, scenario), [chain, scenario])
  const all = view === 'all'
  const table = all || view === 'steps'
  const steps = all ? chain.steps : graph.steps
  const current = steps.find((item) => item.key === step) || graph.steps[0] || steps[0]
  const historical = audit?.freshness === 'historical'
  const onStep = (value) => update({ sourceStep: value }, true)
  const chosen = graph.edges.find((edge) => edge.key === current?.key)
  const inspect = (id) => {
    const node = graph.nodes.find((item) => item.id === id)
    const edge = graph.edges.find((item) => item.id === id) ||
      graph.edges.find((item) => item.to === node?.key) || graph.edges.find((item) => item.from === node?.key)
    if (edge) onStep(edge.key)
  }
  return (
    <div className="erp-dev-case-path">
      <div className="erp-dev-case-bar">
        <Space wrap aria-live="polite">
          <Tag color={caseTones[scenario.status]}>
            {scenario.status === 'covered' && historical ? '历史覆盖' : scenario.statusLabel}
          </Tag>
          <Typography.Text type="secondary">
            当前场景 {scenario.total} 个环节{scenario.passed + scenario.failed ? ` · 通过 ${scenario.passed} · 失败 ${scenario.failed}` : ''}
          </Typography.Text>
        </Space>
      </div>
      {!current ? <Typography.Text type="secondary">此场景还没有登记环节。</Typography.Text> : (
        <>
          {!table && (
            <DiagramViewer
              notation="dependency"
              responsive
              graph={graph}
              label={`${chain.label} · ${scenario.label}`}
              interactiveNodes={graph.nodes}
              interactiveEdges={graph.edges.map((edge) => ({ ...edge, selectId: edge.id }))}
              selectedNodeId={chosen?.id}
              onNodeSelect={inspect}
            />
          )}
          <StepInspector chain={chain} current={current} scenario={scenario} audit={audit} />
          {table && <StepTable steps={steps} current={current} scenario={scenario} historical={historical} onStep={onStep} />}
        </>
      )}
    </div>
  )
}

function StepInspector({ chain, current, scenario, audit }) {
  const panel = useRef(null)
  const previous = useRef(current.key)
  // 只在换环节时带出详情，初次打开与查证返回沿用原阅读位置。
  useLayoutEffect(() => {
    if (previous.current !== current.key) panel.current?.scrollIntoView({ block: 'nearest' })
    previous.current = current.key
  }, [current.key])
  const details = describeDevBusinessChainStep(DEV_FLOW_STATE_CATALOG, current)
  const condition = details.condition || details.preconditions.join('、')
  const kind = scenario.stepKeys.includes(current.key) ? scenario.kind : ''
  const { record, to } = chainScenarioStepAuditLink(audit, chain.key, current.key, kind)
  return (
    <section ref={panel} className="erp-dev-case-inspector" aria-label="当前验收环节">
      <div className="erp-dev-case-bar">
        <Space wrap>
          <strong>{current.label}</strong>
          <StepResult scenario={scenario} step={current} historical={audit?.freshness === 'historical'} />
        </Space>
        <DevReadingLink buttonType="default" to={to} fromLabel="链路用例">
          {record ? '查本批实测' : '查验收记录'}
        </DevReadingLink>
      </div>
      {condition ? <p>条件 · {condition}</p> : null}
      {details.results.length ? <p>预期 · {details.results.join('、')}</p> : null}
      <Space wrap>
        <Typography.Text type="secondary">关联规则</Typography.Text>
        {current.verificationRuleIds.map((id) => <RuleReference key={id} rule={rulesById.get(id)} />)}
        {!current.verificationRuleIds.length ? '未登记' : null}
      </Space>
    </section>
  )
}

export default function DevTestingSourceCases({ navigation }) {
  const rulePagination = useWorkbenchPagination(BUSINESS_RULES.length)
  const [params, setParams] = useDevTestingReportSearch()
  const narrow = Grid.useBreakpoint().xs
  const focus = useWorkbenchPanelFocus()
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
  const view = params.get('sourceView')
  const changeScope = (changes) => update({
    sourceView: view === 'all' ? 'steps' : view,
    sourceStep: '',
    ...changes,
  })
  const selectChain = (value) => {
    if (value !== chain.key) changeScope({ sourceChain: value, sourceScenario: '' })
  }
  const step = params.get('sourceStep')
  const all = view === 'all'
  const table = all || view === 'steps'
  const changeView = (value) => update({
    sourceView: value,
    sourceStep: scenario.stepKeys.includes(step) ? step : '',
  })
  return (
    <WorkbenchSection
      aria-label={chain.label}
      controls={(
        <WorkbenchToolbar>
          {navigation}
          <FixedFilterPicker
            label="验收场景"
            value={scenario.kind}
            options={scenarios.map(({ kind, label, total, failed, passed }) => ({
              value: kind,
              selectedLabel: label,
              label,
              count: failed ? <Typography.Text type="danger">{failed} 失败</Typography.Text> : passed ? `${passed}/${total}` : total,
            }))}
            onChange={(kind) => changeScope({ sourceScenario: kind })}
          />
          <Space wrap>
            <Segmented
              aria-label="链路用例视图"
              hierarchy="secondary"
              value={table ? 'steps' : 'graph'}
              options={[{ value: 'graph', label: '流程图' }, { value: 'steps', label: '环节明细' }]}
              onChange={(value) => changeView(value === 'graph' ? '' : value)}
            />
            {table && (
              <Checkbox checked={all} onChange={(event) => changeView(event.target.checked ? 'all' : 'steps')}>
                显示全链路（{chain.steps.length}）
              </Checkbox>
            )}
          </Space>
          <ToolbarButton
            icon={<FileSearchOutlined aria-hidden="true" />}
            onClick={(event) => { focus.remember(event.currentTarget); update({ section: index }) }}
          >
            规则与用例
          </ToolbarButton>
        </WorkbenchToolbar>
      )}
    >
      {audit ? (
        <Space wrap>
          <Tag>{historical ? '历史批次' : '批次与当前改动未绑定'}</Tag>
          <DevTimestamp value={audit.report.generatedAt} />
        </Space>
      ) : <Typography.Text type="secondary">{batch?.message || '正在匹配实测记录'}</Typography.Text>}
      <WorkbenchReading
        label="业务链路"
        catalog={narrow ? (
          <BusinessChainDesignPicker
            kind="chain"
            value={chain.key}
            groups={BUSINESS_CHAIN_GROUPS}
            onChange={selectChain}
          />
        ) : null}
        detailLabel="业务链验收步骤"
        items={BUSINESS_CHAIN_CHOICES}
        value={chain.key}
        onChange={selectChain}
      >
        <ScenarioPath
          key={chain.key + scenario.kind}
          chain={chain}
          scenario={scenario}
          audit={audit}
          step={step}
          view={view}
          update={update}
        />
      </WorkbenchReading>
      <AppPanel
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
            <Table rowKey="id" size="small" dataSource={BUSINESS_RULES} columns={ruleColumns} scroll={{ x: 720 }} pagination={rulePagination} />
          </WorkbenchSection>
        ) : <NamedCases key={query} query={query} onSearch={(value) => update({ caseQuery: value.slice(0, 120) }, true)} />}
      </AppPanel>
    </WorkbenchSection>
  )
}
