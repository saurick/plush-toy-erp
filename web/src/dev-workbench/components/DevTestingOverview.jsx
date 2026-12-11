import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Tag } from 'antd'
import DevTimestamp from './DevTimestamp.jsx'
import DevChainScenarioMatrix from './DevChainScenarioMatrix.jsx'
import { SERVER_CI_STATUS } from './quality-gates/ServerCiEvidencePanel.jsx'
import { WorkbenchFacts, WorkbenchSection, WorkbenchToolbar } from './WorkbenchPattern.jsx'
import { describeChainAuditResult } from '../config/devBusinessChainAudit.mjs'
import { readChainAuditReport, readChainVerificationBatches } from '../config/devBusinessChainVerification.mjs'
import { DEV_TESTING_NAV_ITEMS } from '../config/devRoutes.mjs'
import { describeTestingCoverage, mostRecentTestingBatch } from '../config/devTestingOverview.mjs'
import '../styles/dev-reading-navigation.css'
import '../styles/dev-testing-overview.css'

const latestResultLinks = Object.fromEntries(
  DEV_TESTING_NAV_ITEMS.map(({ key, label, route, search = '' }) => [key, { label, to: route + search }])
)
const CI_STATUS_TONES = { passed: 'success', failed: 'error', unavailable: 'error', running: 'processing' }

function useMostRecentChainAudit() {
  const [state, setState] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller

    async function read() {
      try {
        const batches = await readChainVerificationBatches({ signal })
        const batch = mostRecentTestingBatch(batches)
        if (!batch) {
          if (!signal.aborted) setState({ message: batches.length ? '暂无可读批次' : '暂无实测报告' })
          return
        }
        const audit = await readChainAuditReport({ batch: batch.id, signal })
        if (!signal.aborted) setState({ audit })
      } catch {
        if (!signal.aborted) setState({ failed: true, message: '链路报告读取失败' })
      }
    }

    read()
    return () => controller.abort()
  }, [])
  return state
}

export default function DevTestingOverview({ coverage, ci, section }) {
  const chain = useMostRecentChainAudit()
  const audit = chain?.audit
  const observedRun = audit?.execution?.status === 'verified'
  const stepResults = audit?.report.metrics.stepStates
  const chainFailed = chain?.failed || (observedRun && audit.execution.outcome === 'failed') || stepResults?.failed > 0
  const chainPassed = observedRun && audit.execution.outcome === 'passed' && audit.report.scope.stepCount > 0 && stepResults.passed === audit.report.scope.stepCount
  const chainSource = audit ? [
    observedRun ? audit.execution.environment : '实测报告 · 执行环境未证明',
    audit.freshness === 'historical' ? '历史批次' : null,
  ].filter(Boolean).join(' · ') : null
  const coverageResult = describeTestingCoverage(coverage.workspace, coverage.snapshot, coverage.loading)
  const ciSummary = ci.loading || ci.failed ? null : ci.summary
  const ciEvidence = ciSummary?.serverEvidence
  const localResults = [
    {
      ...latestResultLinks['business-chain-audit'],
      to: latestResultLinks['business-chain-audit'].to + (audit ? `?batch=${audit.batch}` : ''),
      result: audit ? describeChainAuditResult(audit) : chain?.message || '正在读取链路报告',
      tone: chainFailed ? 'error' : chainPassed ? 'success' : audit ? 'warning' : chain ? 'default' : 'processing',
      source: chainSource,
      time: observedRun ? audit.execution.finishedAt : audit?.report.generatedAt,
      timeHint: audit && !observedRun ? '报告生成' : undefined,
    },
    {
      ...latestResultLinks.coverage,
      to: latestResultLinks.coverage.to + (coverageResult.source === 'snapshot' ? '&reportSource=snapshot' : ''),
      result: coverage.loading ? '正在读取覆盖报告' : coverageResult.label || '暂无覆盖结果',
      tone: coverage.loading ? 'processing' : coverageResult.color || 'default',
      source: coverageResult.source === 'workspace' ? '工作区采集' : coverageResult.source === 'snapshot' ? '历史隔离报告' : null,
      time: coverageResult.generatedAt,
    },
  ]
  const ciResult = {
    ...latestResultLinks.server,
    result: ci.loading ? '正在读取 GitLab CI' : SERVER_CI_STATUS[ciEvidence?.status] || 'CI 读取失败',
    tone: ci.loading ? 'processing' : CI_STATUS_TONES[ciEvidence?.status || 'unavailable'] || 'default',
    source: ciEvidence?.pipeline ? `GitLab 流水线 #${ciEvidence.pipeline.id}` : 'GitLab · 当前提交',
    identity: ciSummary?.repository.commit,
    time: ciEvidence?.pipeline?.finishedAt,
  }
  const rows = section === 'ci' ? [ciResult] : localResults

  return (
    <>
      {section !== 'ci' ? (
        <>
          <WorkbenchToolbar
            className="erp-dev-testing-overview__receipt"
            tools={localResults.map(({ label, to }) => <Link key={to} className="erp-dev-reading-link" to={to}>查看{label}</Link>)}
          >
            <WorkbenchFacts items={[
              { label: '最近链路实测', value: audit ? chainSource : chain?.message || '正在读取' },
              ...(audit ? [
                { label: '源码', value: <code title={audit.report.scope.sourceCommit}>{audit.report.scope.sourceCommit.slice(0, 12)}</code> },
                { label: observedRun ? '完成时间' : '报告生成', value: <DevTimestamp value={localResults[0].time} /> },
              ] : []),
            ]}
            />
          </WorkbenchToolbar>
          <DevChainScenarioMatrix data={audit} showSummary loading={!chain} unavailable={Boolean(chain?.failed)} />
        </>
      ) : null}
      <WorkbenchSection flat title={section === 'ci' ? undefined : '最近验证结果'} aria-label="最近验证结果" className="erp-dev-testing-overview">
        <table className="erp-dev-tool-table erp-dev-testing-overview__results" aria-label="最近验证结果" data-table-lines="appearance">
          <thead><tr><th scope="col">报告</th><th scope="col">结果</th><th scope="col">来源</th><th scope="col">时间</th></tr></thead>
          <tbody>
            {rows.map(({ label, to, result, tone, source, identity, time, timeHint }) => (
              <tr key={label}>
                <th scope="row"><Link className="erp-dev-reading-link" to={to}>{label}</Link></th>
                <td><Tag className="erp-dev-testing-overview__status" bordered={false} data-tone={tone}>{result}</Tag></td>
                <td>
                  <span className="erp-dev-testing-overview__source">
                    <span>{source || '—'}</span>
                    {identity ? <small><code title={identity}>{identity.slice(0, 12)}</code></small> : null}
                  </span>
                </td>
                <td><DevTimestamp value={time} missing="—" />{timeHint ? <> <small>{timeHint}</small></> : null}</td>
              </tr>
          ))}
          </tbody>
        </table>
      </WorkbenchSection>
    </>
  )
}
