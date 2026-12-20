import { Link } from 'react-router-dom'
import { Tag } from 'antd'
import { AuditOutlined, BugOutlined, CodeOutlined, FileSearchOutlined, BranchesOutlined } from '@ant-design/icons'
import DevEvidenceTaskDraft from './DevEvidenceTaskDraft.jsx'
import { buildDevTestingCoverageSectionSummaries, getDevTestingCoverageStatusMeta, parseDevTestingCoverageSection } from '../config/devTesting.mjs'
import { useWorkbenchRead } from '../hooks/useDevTestingProjectRead.mjs'
import DevQualityCoverageMap from './DevQualityCoverageMap.jsx'
import DevTimestamp from './DevTimestamp.jsx'
import DevChainScenarioMatrix from './DevChainScenarioMatrix.jsx'
import { EvidenceBreakdown } from './DevEvidenceRing.jsx'
import DevCheckOverview from './DevCheckOverview.jsx'
import { DEV_CHAIN_AUDIT_API, describeChainAuditResult } from '../config/devBusinessChainAudit.mjs'
import { readChainAuditReport, readChainVerificationBatches } from '../config/devBusinessChainVerification.mjs'
import { DEV_TESTING_NAV_ITEMS } from '../config/devRoutes.mjs'
import { DEV_QUALITY_GAPS_VIEW, DEV_WORKSPACE_TOOLS } from '../config/devWorkspaceTools.mjs'
import { useCurrentQualityGaps, useLocalDiagnostics } from '../hooks/useLocalDiagnostics.mjs'
import { DEV_QUALITY_GATE_ACTIVE_STATUSES } from '../config/devQualityGates.mjs'
import { currentStageLabel, deriveStages, getQualityGateProfileLabel } from '../config/qualityGatePresentation.mjs'
import { getDevCoverageOperationPresentation } from '../config/devCoverageOperation.mjs'
import { describeTestingCoverage, mostRecentTestingBatch, taskGapSummary } from '../config/devTestingOverview.mjs'
import '../styles/dev-reading-navigation.css'
import '../styles/dev-testing-overview.css'

const latestResultLinks = Object.fromEntries(
  DEV_TESTING_NAV_ITEMS.map(({ key, label, route, search = '' }) => [key, { label, to: route + search }])
)
const cases = DEV_WORKSPACE_TOOLS.find(({ key }) => key === 'coverage')
const reviewEdges = [
  ['risk', 'business', '选测', 'external'],
  ['business', 'chain', '查验', 'external'],
  ['risk', 'local', '排查', 'admin'],
  ['local', 'code', '查阅', 'admin'],
]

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

export function useMostRecentChainAudit(active, chainKey) {
  const index = useWorkbenchRead(readIndex, DEV_CHAIN_AUDIT_API, '', active)
  const batch = mostRecentTestingBatch(index.data || [], chainKey)
  const query = batch ? new URLSearchParams({ batch: batch.id }).toString() : ''
  const report = useWorkbenchRead(readReport, `${DEV_CHAIN_AUDIT_API}/report`, query, Boolean(batch))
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
  const chain = useMostRecentChainAudit(true)
  const gaps = useCurrentQualityGaps()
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
  const coverageResult = describeTestingCoverage(coverage.workspace, coverage.snapshot, coverage.loading)
  const sections = buildDevTestingCoverageSectionSummaries(coverage[coverageResult.source]?.report)
  const diagnostics = useLocalDiagnostics()
  const local = diagnostics?.currentOperation
  const collection = coverage.workspace?.operation
  const progress = collection && !coverage.loading && getDevCoverageOperationPresentation(collection)
  const collecting = progress?.active
  const rows = [
    {
      key: 'risk',
      label: '改动风险',
      to: DEV_QUALITY_GAPS_VIEW.route + DEV_QUALITY_GAPS_VIEW.search,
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
        source: collecting ? '本机覆盖采集' : interrupted || coverage.loading || missing ? null
          : historic ? '历史覆盖报告' : '工作区采集',
        time: collecting ? collection.updatedAt : !interrupted && !missing ? coverageResult.generatedAt : null,
        identity: collecting ? collection.repository.commit : null,
      }
    }),
  ]
  if (DEV_QUALITY_GATE_ACTIVE_STATUSES.includes(local?.status)) {
    rows.push({
      key: 'local',
      label: getQualityGateProfileLabel(local.profile),
      to: '/__dev/quality-gates?view=run',
      source: '本机诊断',
      result: currentStageLabel(deriveStages(diagnostics, local), local),
      time: local.updatedAt,
      group: 'running',
    })
  }

  const failed = rows.filter(({ group }) => group === 'failed')
  const unavailable = rows.filter(({ group }) => group === 'unavailable')
  const pending = rows.filter(({ group }) => ['gap', 'unknown', 'history', 'partial'].includes(group))
  const title = failed.length ? `${failed.map(({ label }) => label).join('、')}未通过`
    : unavailable.length ? `${unavailable.map(({ label }) => label).join('、')}读取失败`
    : rows.some(({ group }) => group === 'loading') ? '正在核对本次验证范围'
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
    risk: task('risk', FileSearchOutlined, '风险与缺口'),
    business: task('business', AuditOutlined, '查看场景'),
    chain: task('chain', BranchesOutlined, '查看批次'),
    local: byKey.local ? task('local', BugOutlined, '查看进度') : {
      Icon: BugOutlined,
      label: '本机诊断',
      detail: '查看记录',
      group: 'unknown',
      explanation: '按本机工作区查检查范围与结果。',
      link: '查本机记录',
      to: '/__dev/quality-gates?view=run',
    },
    code: task('code', CodeOutlined, '查看覆盖'),
  }
  return (
    <DevCheckOverview
      label="最近验证结果"
      className="erp-dev-testing-overview"
      title="验证路径"
      summary={title}
      columns={3}
      facts={{
        label: '验证范围',
        items: [
          { label: '工作区改动', value: gap ? `${gap.changed} 个文件` : byKey.risk.result },
          { label: '缺证风险', value: gap?.total ? `${gap.missing.length} / ${gap.total} 类` : gap?.changed ? '范围待核对' : '—' },
          { label: '本批环节', value: audit ? `${stepResults.passed || 0} / ${audit.report.scope.stepCount} 通过` : chainResult },
        ],
      }}
      nodes={nodes}
      edges={reviewEdges}
      initial={(failed[0] || unavailable[0] || pending[0])?.key || 'risk'}
      tools={<DevEvidenceTaskDraft task="复验" text={draft} disabled={rows.every(({ group }) => group === 'loading')} />}
    >
      <EvidenceBreakdown label="按报告状态筛选" unit="份报告" rows={rows} groups={reportGroups}>
        {(visible) => (
          <table className="erp-dev-tool-table erp-dev-testing-overview__results" aria-label="最近验证结果" data-table-lines="appearance">
            <thead><tr><th scope="col">报告</th><th scope="col">结果</th><th scope="col">来源</th><th scope="col">时间</th></tr></thead>
            <tbody>
              {visible.map(({ label, to, result, group, source, identity, time, timeHint }) => (
                <tr key={label}>
                  <th scope="row"><Link className="erp-dev-reading-link" to={to}>{label}</Link></th>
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
      <nav className="erp-dev-testing-overview__links" aria-label="验证明细">
        <Link className="erp-dev-reading-link" to={cases.route + cases.search}>{cases.label}</Link>
        <Link className="erp-dev-reading-link" to="/__dev/testing?view=coverage&coverage=acceptance">逐链验收矩阵</Link>
        <Link className="erp-dev-reading-link" to={latestResultLinks['data-records'].to}>数据准备记录</Link>
      </nav>
    </DevCheckOverview>
  )
}
