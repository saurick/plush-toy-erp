import { useState } from 'react'
import { DevReferenceLink } from './DevReadingNavigation.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { CHAIN_AUDIT_STATES } from '../config/devBusinessChainAudit.mjs'
import { chainStepAuditURL } from '../config/devBusinessChainVerification.mjs'
import { buildTestingChainOverview, testingChainMatrix, TESTING_REPORT_FRESHNESS } from '../config/devTestingBusinessChains.mjs'
import { devFlowExplorerChainURL } from '../config/devRoutes.mjs'
import '../styles/dev-quality-coverage-map.css'

function BatchSteps({ audit }) {
  const [selected, setSelected] = useState()
  const { chains } = audit.report
  const chain = chains.find(({ key }) => key === selected) ||
    chains.find(({ status }) => ['failed', 'blocked'].includes(status)) || chains[0]
  if (!chain) return null
  // 只画原回执中每一步的起终点，避免把分支、并行和复验按数组顺序串成一条路径。
  return (
    <section aria-label="本批实测环节">
      <header>
        <strong>实测链路</strong>
        {chains.length > 1 ? (
          <FixedFilterPicker
            label="实测链路"
            value={chain.key}
            options={chains.map(({ key, label }) => ({ value: key, label }))}
            onChange={setSelected}
          />
        ) : <span>{chain.label}</span>}
        <span>{chain.steps.length} 条记录 · 仅限本批</span>
      </header>
      <div className="erp-dev-receipts__steps">
        {chain.steps.map((step) => (
          <DevReferenceLink
            key={step.key}
            to={chainStepAuditURL(chain.key, step.key, audit.batch)}
            data-result={step.status}
          >
            <strong>{step.label}</strong>
            <span>{step.fromLabel} → {step.toLabel}</span>
            <b>{CHAIN_AUDIT_STATES[step.status].label}</b>
          </DevReferenceLink>
        ))}
      </div>
    </section>
  )
}

function ChainReceipts({ audit }) {
  // 概览只核对表格所选的最近一批，其他批次的记录不能填补这里的空格。
  const groups = buildTestingChainOverview({ audit, batches: [] })
  const matrix = testingChainMatrix(groups, 'all')
  return (
    <>
      <header>
        <strong>本批环节记录</strong>
        <span>{matrix.recordedSteps} / {matrix.steps} 个当前环节有记录</span>
        <span>{TESTING_REPORT_FRESHNESS[audit.freshness] || TESTING_REPORT_FRESHNESS.unknown}</span>
      </header>
      <BatchSteps key={audit.batch} audit={audit} />
      <div className="erp-dev-receipts__lanes">
        {groups.map((lane) => (
          <section key={lane.key} aria-label={lane.label}>
            <strong>{lane.label}</strong>
            {lane.chains.map((entry) => (
              <DevReferenceLink
                key={entry.key}
                to={entry.recorded ? chainStepAuditURL(entry.key, '', audit.batch) : devFlowExplorerChainURL(entry.key)}
                data-result={entry.state}
                title={entry.recorded ? '查本批记录' : '本批未收录，查链路定义'}
              >
                <span>{entry.label}</span>
                <span className="erp-dev-receipts__marks" aria-hidden="true">
                  {entry.steps.map((step) => (
                    <i key={step.key} data-recorded={step.recorded} />
                  ))}
                </span>
                <span className="erp-dev-receipts__count">
                  {entry.recordedCount}/{entry.steps.length}
                  <b>{entry.recorded ? entry.status.label : '本批无记录 · 查定义'}</b>
                </span>
              </DevReferenceLink>
            ))}
          </section>
        ))}
      </div>
    </>
  )
}

export default function DevQualityCoverageMap({ gaps, chain, gapURL }) {
  const categories = gaps.loading || gaps.error ? [] : gaps.data?.categories || []
  if (!categories.length && !chain?.audit) return null
  return (
    <section className="erp-dev-receipts" aria-label="风险与链路证据分布">
      {categories.length > 0 && (
        <>
          <header>
            <strong>工作区风险</strong>
            <span>按风险查看对应门禁</span>
          </header>
          <div className="erp-dev-receipts__risks">
            {categories.map((risk) => (
              <DevReferenceLink key={risk.key} to={`${gapURL}#quality-risk-${risk.key}`} data-result={risk.status}>
                <span>{risk.label}</span>
                <b>{risk.highRisk && '高风险 · '}{risk.status === 'covered' ? '有据' : '缺证'}</b>
              </DevReferenceLink>
            ))}
          </div>
        </>
      )}
      {chain?.audit && <ChainReceipts audit={chain.audit} />}
    </section>
  )
}
