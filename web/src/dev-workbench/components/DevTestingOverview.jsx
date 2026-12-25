import { useState } from 'react'
import { Tag } from 'antd'
import { AuditOutlined, BugOutlined, CodeOutlined, FileSearchOutlined, BranchesOutlined } from '@ant-design/icons'
import { DevReadingReturn, DevReferenceLink } from './DevReadingNavigation.jsx'
import { DevPageRefresh } from './DevPageHeader.jsx'
import DevEvidenceTaskDraft from './DevEvidenceTaskDraft.jsx'
import { buildDevTestingCoverageSectionSummaries, getDevTestingCoverageStatusMeta, parseDevTestingCoverageSection } from '../config/devTesting.mjs'
import { useWorkbenchRead } from '../hooks/useDevTestingProjectRead.mjs'
import DevQualityCoverageMap from './DevQualityCoverageMap.jsx'
import DevTimestamp from './DevTimestamp.jsx'
import DevChainScenarioMatrix from './DevChainScenarioMatrix.jsx'
import { EvidenceBreakdown } from './DevEvidenceRing.jsx'
import { LocalDiagnosticsSummary } from './quality-gates/QualityGateRunView.jsx'
import DevCheckOverview from './DevCheckOverview.jsx'
import { DEV_CHAIN_AUDIT_API, describeChainAuditResult } from '../config/devBusinessChainAudit.mjs'
import { readChainAuditReport, readChainVerificationBatches } from '../config/devBusinessChainVerification.mjs'
import { DEV_TESTING_NAV_ITEMS, DEV_QUALITY_ROUTE } from '../config/devRoutes.mjs'
import { DEV_QUALITY_GAPS_VIEW, DEV_WORKSPACE_TOOLS } from '../config/devWorkspaceTools.mjs'
import { useCurrentQualityGaps, useLocalDiagnostics } from '../hooks/useLocalDiagnostics.mjs'
import { DEV_QUALITY_GATE_ACTIVE_STATUSES, selectDisplayedQualityGateOperation } from '../config/devQualityGates.mjs'
import { currentStageLabel, deriveStages, getQualityGateProfileLabel } from '../config/qualityGatePresentation.mjs'
import { getDevCoverageOperationPresentation } from '../config/devCoverageOperation.mjs'
import { describeTestingCoverage, mostRecentTestingBatch, taskGapSummary } from '../config/devTestingOverview.mjs'
import '../styles/dev-reading-navigation.css'
import '../styles/dev-testing-overview.css'

const standalone = Boolean(import.meta.env.PLUSH_STANDALONE_WORKBENCH)
const diagnosticLabel = standalone ? '服务端诊断' : '本机诊断'

const latestResultLinks = Object.fromEntries(
  DEV_TESTING_NAV_ITEMS.map(({ key, label, route, search = '' }) => [key, { label, to: route + search }])
)
const cases = DEV_WORKSPACE_TOOLS.find(({ key }) => key === 'coverage')

const reportGroups = {
  failed: ['未通过', 'failed'],
  gap: ['待补证据', 'attention'],
  unavailable: ['读取失败', 'unknown'],
  unknown: ['暂无结果', 'unknown'],
  history: ['历史记录', 'unknown'],
  partial: ['限定范围', 'attention'],
  running: ['执行中', 'active'],
  proven: ['有据可查', 'passed'],
  loading: ['读取中', 'active'],
}
const reportTones = { unknown: 'default', unavailable: 'default', history: 'default', failed: 'error', gap: 'warning', partial: 'warning', running: 'processing', proven: 'success' }

const readIndex = (_, params, signal) => readChainVerificationBatches({ signal })
const readReport = (_, params, signal) => readChainAuditReport({ batch: params.get('batch'), signal })

export function useMostRecentChainAudit(active, chainKey, revision = 0) {
  const index = useWorkbenchRead(readIndex, DEV_CHAIN_AUDIT_API, '', active, revision)
  const batch = mostRecentTestingBatch(index.data || [], chainKey)
  const query = batch ? new URLSearchParams({ batch: batch.id }).toString() : ''
  const report = useWorkbenchRead(readReport, `${DEV_CHAIN_AUDIT_API}/report`, query, Boolean(batch), revision)
  if (index.error || report.error) return { failed: true, message: '链路报告读取失败' }
  if (!active || index.loading || report.loading) return null
  if (!batch) return { message: chainKey ? '此链路暂无可读批次' : index.data.length ? '暂无可读批次' : '暂无实测报告' }
  return { audit: report.data }
}

export function LatestScenarioMatrix() {
  const chain = useMostRecentChainAudit(true)
  return (
    <DevChainScenarioMatrix
      title="逐链验收矩阵"
      fromLabel="验收要求"
      showSummary
      data={chain?.audit}
      loading={!chain}
      unavailable={Boolean(chain?.failed)}
    />
  )
}

export default function DevTestingOverview({ coverage }) {
  const [revision, setRevision] = useState(0)
  const chain = useMostRecentChainAudit(true, undefined, revision)
  const gaps = useCurrentQualityGaps(revision)
  const refresh = () => {
    setRevision((value) => value + 1)
    coverage.reload()
  }
  const gap = gaps.loading || gaps.error ? null : taskGapSummary(gaps.data)
  const audit = chain?.audit
  const observedRun = audit?.execution?.status === 'verified'
  const stepResults = audit?.report.metrics.stepStates
  const chainFailed = (observedRun && audit.execution.outcome === 'failed') || stepResults?.failed > 0
  const chainPassed = observedRun && audit.execution.outcome === 'passed' && audit.report.scope.stepCount > 0 && stepResults.passed === audit.report.scope.stepCount
  // 批次报告只登记提交号，环节全部通过也无法覆盖当前工作区指纹。
  const batchOnly = chainPassed && audit.freshness !== 'historical'
  const chainResult = audit ? describeChainAuditResult(audit) : chain?.message || '正在读取链路报告'
  const chainSource = audit ? [
    observedRun ? audit.execution.environment : '实测报告 · 执行环境未证明',
    audit.freshness === 'historical' ? '历史批次' : '未核对工作区',
  ].filter(Boolean).join(' · ') : null
  const coverageResult = coverage.loading ? {} : describeTestingCoverage(coverage.workspace, coverage.snapshot)
  const sections = buildDevTestingCoverageSectionSummaries(coverage[coverageResult.source]?.report)
  const { summary: diagnostics, error: diagnosticsError } = useLocalDiagnostics(revision)
  const local = diagnostics?.currentOperation
  const collection = coverage.workspace?.operation
  const progress = collection && !coverage.loading && getDevCoverageOperationPresentation(collection)
  const collecting = progress?.active
  const rows = [
    {
      key: 'risk',
      label: '改动风险',
      result: gaps.loading ? '正在核对' : gap?.label || '读取失败',
      group: gaps.loading ? 'loading' : gaps.error || !gap ? 'unavailable' : gap.missing.length || (gap.changed && !gap.total) ? 'gap' : 'proven',
      source: gap?.detail || '当前工作区',
    },
    {
      key: 'chain',
      ...latestResultLinks['business-chain-audit'],
      to: latestResultLinks['business-chain-audit'].to + (audit ? `?batch=${audit.batch}` : ''),
      result: batchOnly ? `仅本批 · ${chainResult}` : chainResult,
      group: !chain ? 'loading' : chain.failed ? 'unavailable' : audit?.freshness === 'historical' ? 'history'
        : chainFailed ? 'failed' : batchOnly ? 'partial' : 'gap',
      source: chainSource,
      identity: audit?.report.scope.sourceCommit,
      time: observedRun ? audit.execution.finishedAt : audit?.report.generatedAt,
      timeHint: audit && !observedRun ? '报告生成' : undefined,
    },
    ...['business', 'code'].map((key) => {
      const { status } = sections.find((section) => section.value === key)
      const view = cases.views.find(({ sourceKey, search }) => sourceKey === 'coverage' && parseDevTestingCoverageSection(new URLSearchParams(search)) === key)
      const interrupted = coverage.workspace?.trackingLost || coverageResult.color === 'error'
      const historic = coverageResult.source === 'snapshot' || coverage.workspace?.status !== 'current'
      const missing = !coverageResult.source || status === 'not_collected' || status === 'missing'
      const group = collecting ? 'running' : coverage.loading ? 'loading' : interrupted ? 'unavailable'
        : missing ? 'gap' : historic ? 'history' : ['failed', 'blocked'].includes(status) ? 'failed'
          : ['current', 'passed', 'collected'].includes(status) ? 'proven' : 'partial'
      return {
        key,
        label: view.label,
        to: view.route + view.search + (!collecting && coverageResult.source === 'snapshot' ? '&reportSource=snapshot' : ''),
        group,
        result: collecting ? progress.stageLabel : coverage.loading ? '正在读取覆盖报告'
          : coverage.workspace?.trackingLost ? '采集进度读取中断' : interrupted ? coverageResult.label
            : missing ? '暂无覆盖结果' : getDevTestingCoverageStatusMeta(status).label.split(' / ')[0],
        source: collecting ? (standalone ? '服务端覆盖采集' : '本机覆盖采集') : interrupted || coverage.loading || missing ? null
          : historic ? '历史覆盖报告' : '工作区采集',
        time: collecting ? collection.updatedAt : !interrupted && !missing ? coverageResult.generatedAt : null,
        identity: collecting ? collection.repository.commit : null,
      }
    }),
  ]
  if (DEV_QUALITY_GATE_ACTIVE_STATUSES.includes(local?.status)) {
    rows.push({
      key: 'local',
      label: getQualityGateProfileLabel(local.profile, standalone),
      to: '/__dev/quality-gates?view=run',
      source: diagnosticLabel,
      result: currentStageLabel(deriveStages(diagnostics, local), local),
      time: local.updatedAt,
      group: 'running',
    })
  }

  const checking = rows.some(({ group }) => group === 'loading')
  const failed = rows.filter(({ group }) => group === 'failed')
  const unavailable = rows.filter(({ group }) => group === 'unavailable')
  const pending = rows.filter(({ group }) => ['gap', 'unknown', 'history', 'partial'].includes(group))
  const title = failed.length ? `${failed.map(({ label }) => label).join('、')}未通过`
    : unavailable.length ? `${unavailable.map(({ label }) => label).join('、')}读取失败`
    : checking ? '正在核对本次验证范围'
      : pending.length ? `${pending.length} 项需要核对证据或适用范围` : '本次验证结果'
  const draft = [
    '请按工作区改动核对验证范围，列出待复验项、依据和缺失回执。',
    gap?.detail,
    gap?.missing.length ? `缺证风险：${gap.missing.map(({ label }) => label).join('、')}` : null,
    ...rows.map(({ label, result, source, identity }) => [label, result, source, identity].filter(Boolean).join(' · ')),
    '区分工作区、固定提交与历史批次。只整理复验方案，不执行发布或数据变更。',
  ].filter(Boolean).join('\n')
  const byKey = Object.fromEntries(rows.map((row) => [row.key, row]))
  const task = (key, Icon, link) => {
    const row = byKey[key]
    return {
      ...row,
      Icon,
      link,
      detail: key === 'chain' && audit ? reportGroups[row.group][0] : row.result,
      explanation: [row.result, row.source].filter(Boolean).join(' · '),
    }
  }
  const nodes = {
    risk: task('risk', FileSearchOutlined),
    business: task('business', AuditOutlined, '查看场景'),
    chain: task('chain', BranchesOutlined, '查看批次'),
    local: byKey.local ? task('local', BugOutlined, '查看进度') : {
      Icon: BugOutlined,
      label: diagnosticLabel,
      detail: diagnosticsError ? '读取失败' : diagnostics ? '查看记录' : '读取中',
      group: diagnosticsError ? 'unavailable' : diagnostics ? 'unknown' : 'loading',
      explanation: standalone ? '查本服务保存的诊断回执，正式 CI 在 GitLab 核对。' : '查当前诊断进度与历史回执。',
      link: standalone ? '查服务端记录' : '查本机记录',
      to: '/__dev/quality-gates?view=run',
    },
    code: task('code', CodeOutlined, '查看覆盖'),
  }
  return (
    <DevCheckOverview
      footer={!standalone && (
        <LocalDiagnosticsSummary
          summary={diagnostics}
          summaryError={diagnosticsError}
          initialLoading={!diagnostics && !diagnosticsError}
          operation={selectDisplayedQualityGateOperation(diagnostics)}
          revision={revision}
        />
      )}
      label="最近验证结果"
      className="erp-dev-testing-overview"
      title="验证路径"
      pending={checking}
      summary={title}
      topology={DEV_QUALITY_ROUTE}
      facts={{
        label: '验证范围',
        items: [
          { label: '工作区改动', value: gap ? `${gap.changed} 个文件` : byKey.risk.result },
          { label: '缺证风险', value: gap?.total ? `${gap.missing.length} / ${gap.total} 类` : gap?.changed ? '范围待核对' : '—' },
          { label: '本批环节', value: audit ? `${stepResults.passed || 0} / ${audit.report.scope.stepCount} 通过` : chainResult },
        ],
      }}
      nodes={nodes}
      initial={(failed[0] || unavailable[0] || pending[0])?.key || 'risk'}
      tools={(
        <>
          <DevReadingReturn sharedHeader ready={!checking} />
          <DevEvidenceTaskDraft task="复验" text={draft} disabled={checking} />
          <DevPageRefresh
            label="刷新本次验证"
            loading={coverage.loading || gaps.loading || !chain || (!diagnostics && !diagnosticsError)}
            onClick={refresh}
          />
        </>
      )}
    >
      <EvidenceBreakdown label="按报告状态筛选" unit="份报告" rows={rows} groups={reportGroups}>
        {(visible) => (
          <table className="erp-dev-tool-table erp-dev-testing-overview__results" aria-label="最近验证结果" data-table-lines="appearance">
            <thead><tr><th scope="col">报告</th><th scope="col">结果</th><th scope="col">来源</th><th scope="col">时间</th></tr></thead>
            <tbody>
              {visible.map(({ label, to, result, group, source, identity, time, timeHint }) => (
                <tr key={label}>
                  <th scope="row">
                    {group === 'loading' || !to ? label : (
                      <DevReferenceLink className="erp-dev-reading-link" to={to}>{label}</DevReferenceLink>
                    )}
                  </th>
                  <td><Tag className="erp-dev-testing-overview__status" bordered={false} data-tone={reportTones[group]}>{result}</Tag></td>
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
        )}
      </EvidenceBreakdown>
      <DevQualityCoverageMap
        gaps={gaps}
        chain={chain}
        gapURL={DEV_QUALITY_GAPS_VIEW.route + DEV_QUALITY_GAPS_VIEW.search}
      />
    </DevCheckOverview>
  )
}
