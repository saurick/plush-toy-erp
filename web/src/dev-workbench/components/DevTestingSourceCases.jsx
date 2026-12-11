import React from 'react'
import { Space } from 'antd'
import SearchInput from '@/common/components/SearchInput'
import Table from '@/common/components/table/AppTable'
import { BUSINESS_RULE_GATE_LABELS, BUSINESS_RULES } from '../config/devBusinessRules.mjs'
import { chainStepAuditURL } from '../config/devBusinessChainVerification.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { DEV_PAGINATION } from '../config/devPagination.mjs'
import { DEV_TESTING_ROUTE } from '../config/devRoutes.mjs'
import { useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import DevSourceReferences, { DevSourceReference } from './DevSourceReferences.jsx'
import { WorkbenchReading, WorkbenchSection } from './WorkbenchPattern.jsx'

const rulesById = new Map(BUSINESS_RULES.map((rule) => [rule.id, rule]))
const cases = BUSINESS_RULES.flatMap((rule) => rule.tests.map((entry) => ({
  ...entry,
  id: `${rule.id}:${entry.file}:${entry.name}`,
  rule,
})))
const chains = DEV_FLOW_STATE_CATALOG.businessChains
const chainChoices = chains.map(({ key, label }) => ({ value: key, label }))

function RuleReference({ rule }) {
  const query = new URLSearchParams({ view: 'coverage', coverage: 'rules', rule: rule.id })
  return <DevReadingLink to={`${DEV_TESTING_ROUTE}?${query}`} fromLabel="源码用例">{rule.label}</DevReadingLink>
}

const caseColumns = [
  { title: '文件', dataIndex: 'file', width: 240, render: (file) => <DevSourceReference path={file} /> },
  { title: '具名用例', dataIndex: 'name', render: (name) => <code style={{ overflowWrap: 'anywhere' }}>{name}</code> },
  { title: '验证门禁', dataIndex: 'gate', width: 145, render: (gate) => BUSINESS_RULE_GATE_LABELS[gate] },
  { title: '业务规则', dataIndex: 'rule', width: 185, render: (rule) => <RuleReference rule={rule} /> },
]

const ruleColumns = [
  { title: '业务规则', key: 'rule', width: 210, render: (_, rule) => <RuleReference rule={rule} /> },
  { title: '预期要求', dataIndex: 'standard' },
  {
    title: '用例来源',
    key: 'sources',
    width: 300,
    render: (_, rule) => <DevSourceReferences references={rule.tests.map(({ file }) => file)} />,
  },
]

export default function DevTestingSourceCases({ view }) {
  const [params, setParams] = useDevTestingReportSearch()
  const chain = chains.find(({ key }) => key === params.get('sourceChain')) || chains[0]
  const query = (params.get('caseQuery') || '').slice(0, 120)
  const term = query.trim().toLowerCase()
  const setFilter = (key, value, replace = false) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace, preventScrollReset: true })
  }
  if (view === 'steps') {
    return (
      <WorkbenchSection flat title="验收步骤与对应规则">
        <WorkbenchReading label="业务链路" detailLabel="业务链验收步骤" items={chainChoices} value={chain.key} onChange={(value) => setFilter('sourceChain', value)}>
          <Table
            rowKey="key"
            size="small"
            pagination={false}
            scroll={{ x: 650 }}
            dataSource={chain.steps}
            columns={[
              {
                title: '登记步骤',
                key: 'step',
                render: (_, step) => <DevReadingLink to={chainStepAuditURL(chain.key, step.key)} fromLabel="源码用例">{step.label}</DevReadingLink>,
              },
              {
                title: '关联规则',
                key: 'rules',
                render: (_, step) => (
                  <Space wrap>
                    {step.verificationRuleIds.map((id) => <RuleReference key={id} rule={rulesById.get(id)} />)}
                  </Space>
                ),
              },
            ]}
          />
        </WorkbenchReading>
      </WorkbenchSection>
    )
  }
  if (view === 'rules') {
    return (
      <WorkbenchSection flat title="业务规则与用例来源">
        <Table rowKey="id" size="small" dataSource={BUSINESS_RULES} columns={ruleColumns} scroll={{ x: 760 }} pagination={DEV_PAGINATION} />
      </WorkbenchSection>
    )
  }
  const matching = cases.filter(({ file, name, rule }) => [file, name, rule.label].some((text) => text.toLowerCase().includes(term)))
  return (
    <WorkbenchSection flat title="具名用例目录" description="从仓库已登记的测试查文件路径、断言名称和执行门禁。">
      <SearchInput
        aria-label="搜索用例或来源文件"
        placeholder="搜用例、来源文件或规则"
        value={query}
        onSearch={(value) => setFilter('caseQuery', value.slice(0, 120), true)}
      />
      <Table
        rowKey="id"
        size="small"
        dataSource={matching}
        columns={caseColumns}
        scroll={{ x: 850 }}
        pagination={DEV_PAGINATION}
        locale={{ emptyText: '未找到符合条件的具名用例' }}
      />
    </WorkbenchSection>
  )
}
