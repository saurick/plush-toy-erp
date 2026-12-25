import React from 'react'
import {
  ApartmentOutlined,
  CalculatorOutlined,
  CloudServerOutlined,
  FileDoneOutlined,
  LockOutlined,
  RightOutlined,
  RollbackOutlined,
  SyncOutlined,
} from '@ant-design/icons'
import { DiagramHeading } from '@/common/components/diagram/DiagramNotationHelp.jsx'
import DevEvidenceRing from './DevEvidenceRing.jsx'
import { BUSINESS_RULE_CATEGORIES, CASE_RESULTS, caseResult, summarizeCaseResults } from '../config/devBusinessRules.mjs'

const icons = {
  transaction: RollbackOutlined,
  quantity: CalculatorOutlined,
  consistency: FileDoneOutlined,
  concurrency: SyncOutlined,
  boundary: LockOutlined,
  growth: CloudServerOutlined,
}

function CaseSummary({ rows, onSelect }) {
  const { counts } = summarizeCaseResults(rows)
  const items = CASE_RESULTS.filter(({ key }) => counts[key] || ['passed', 'issue', 'missing'].includes(key))
    .map(({ key, label }) => ({ key, label, count: counts[key], color: `var(--case-${key})` }))
  return (
    <DevEvidenceRing
      label="按验证结果查看明细"
      unit="项用例"
      items={items}
      note="跨专项按用例去重，条长表示用例数"
      onSelect={(result) => onSelect({ result })}
    />
  )
}

export default function DevRuleEvidenceChart({ rows, onSelect }) {
  const groups = BUSINESS_RULE_CATEGORIES.map(({ value, label }) => {
    const items = rows.filter((row) => row.category === value)
    return { value, label, items, ...summarizeCaseResults(items) }
  }).filter(({ items }) => items.length)
  const highest = Math.max(1, ...groups.map(({ total }) => total))
  return (
    <section className="erp-dev-rule-chart" aria-label="业务用例验证分布">
      <DiagramHeading title="业务用例验证分布" notation="distribution" section />
      <CaseSummary rows={rows} onSelect={onSelect} />
      <div className="erp-dev-rule-chart__groups">
        {groups.map(({ value, label, items, counts, total }) => {
          const Icon = icons[value] || ApartmentOutlined
          const context = CASE_RESULTS.filter(({ key }) => counts[key]).map(({ key, label: state }) => `${state} ${counts[key]}`).join(' · ')
          return (
            <button type="button" key={value} aria-label={`${label}，${items.length} 条规则，${total} 项用例，${context}`} onClick={() => onSelect({ category: value })}>
              <span className="erp-dev-rule-chart__name"><Icon />{label}</span>
              <span className="erp-dev-rule-chart__measure">
                <span className="erp-dev-rule-chart__track" aria-hidden="true">
                  {CASE_RESULTS.map(({ key }) => counts[key] ? (
                    <i key={key} style={{ width: `${100 * counts[key] / highest}%`, background: `var(--case-${key})` }} />
                  ) : null)}
                </span>
                <span>{context}</span>
              </span>
              <strong>{total} 项</strong>
              <RightOutlined />
            </button>
          )
        })}
      </div>
    </section>
  )
}

export function RuleChecks({ entry }) {
  return (
    <div className="erp-dev-rule-checks">
      {['web', 'server', 'postgres'].map((gate) => {
        const tests = entry.tests.filter((item) => item.gate === gate)
        if (!tests.length) return null
        const { counts } = summarizeCaseResults([{ tests }])
        const label = { web: '前端规则', server: '业务逻辑', postgres: '数据库事务' }[gate]
        return (
          <div className="erp-dev-rule-checks__row" key={gate}>
            <strong>{label}</strong>
            <span className="erp-dev-rule-checks__cells" aria-hidden="true">
              {tests.map((item) => <i key={item.id} style={{ background: `var(--case-${caseResult(item.status)})` }} />)}
            </span>
            <span>{CASE_RESULTS.filter(({ key }) => counts[key]).map(({ key, label: state }) => `${state} ${counts[key]}`).join(' · ')}</span>
          </div>
        )
      })}
    </div>
  )
}
