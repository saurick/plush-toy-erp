import { buildDevTestingCoverageSectionSummaries } from './devTesting.mjs'
import { chainAuditStepKeysWithEvidence } from './devBusinessChainAudit.mjs'

const SCENARIO_COVERAGE_LABELS = {
  covered: '当批覆盖',
  partial: '部分覆盖',
  failed: '步骤失败',
  notRun: '未执行',
  unverified: '未证明',
  missing: '未采集',
  loading: '读取中',
  unavailable: '读取失败',
}

export function buildTestingScenarioCoverage(chains, audit, { loading = false, unavailable = false } = {}) {
  const reportChains = new Map(audit?.report.chains.map((chain) => [chain.key, chain]))
  const comparison = new Map(audit?.definitionComparison?.chains?.map((chain) => [chain.key, chain.status]))
  // Named-rule receipts may cover a guard without running a business step or scenario.
  const executionVerified = audit?.execution?.status === 'verified' &&
    !audit.files.some(({ path }) => path === 'test-results.json')
  const evidenceKeys = executionVerified ? chainAuditStepKeysWithEvidence(audit.report, audit.files) : {}
  const rows = chains.map((chain) => {
    const reportChain = reportChains.get(chain.key)
    const steps = new Map(reportChain?.steps.map((step) => [step.key, step]))
    const stepEvidence = new Set(evidenceKeys[chain.key])
    const registeredScenarios = new Set(reportChain?.scenarios.map(({ key }) => key))
    return {
      ...chain,
      cells: chain.acceptanceScenarios.map((scenario) => {
        const scopeKnown = executionVerified && comparison.get(chain.key) === 'unchanged' && registeredScenarios.has(scenario.key)
        const scopedSteps = scenario.stepKeys.map((key) => steps.get(key))
        const proven = scopeKnown ? scopedSteps.filter((step) => step && stepEvidence.has(step.key)) : []
        const passed = proven.filter((step) => step.status === 'passed').length
        const failed = proven.filter((step) => step.status === 'failed').length
        const total = scenario.stepKeys.length
        let status = loading ? 'loading' : unavailable ? 'unavailable' : 'missing'
        if (registeredScenarios.has(scenario.key)) status = 'unverified'
        if (scopeKnown && total > 0) {
          if (failed) status = 'failed'
          else if (passed === total) status = 'covered'
          else if (passed) status = 'partial'
          else if (scopedSteps.every((step) => step?.status === 'not_run')) status = 'notRun'
        }
        return { ...scenario, status, statusLabel: SCENARIO_COVERAGE_LABELS[status], passed, failed, total }
      }),
    }
  })
  const cells = rows.flatMap((chain) => chain.cells)
  const observed = cells.some(({ passed, failed }) => passed > 0 || failed > 0)
  return {
    rows,
    summary: {
      chains: rows.length,
      scenarios: cells.length,
      failures: observed ? cells.filter(({ status }) => status === 'failed').length : null,
      pending: loading || unavailable ? null : cells.filter(({ status }) => status !== 'covered' && status !== 'failed').length,
    },
  }
}

export function mostRecentTestingBatch(batches) {
  return batches.reduce((latest, batch) =>
    batch.status === 'ready' && (!latest || Date.parse(batch.generatedAt) > Date.parse(latest.generatedAt)) ? batch : latest,
  null)
}

export function describeTestingCoverage(workspace, snapshot, loading) {
  const workspaceAvailable = buildDevTestingCoverageSectionSummaries(workspace?.report).some(({ items }) => items.length > 0)
  const snapshotAvailable = buildDevTestingCoverageSectionSummaries(snapshot?.report).some(({ items }) => items.length > 0)
  const source = workspaceAvailable ? 'workspace' : snapshotAvailable ? 'snapshot' : null
  if (loading) return { source }
  if (workspaceAvailable && workspace.status === 'current') {
    return { source, label: '覆盖报告匹配当前源码', color: 'processing', generatedAt: workspace.report.generatedAt }
  }
  if (workspace?.status === 'failed') {
    return { source, label: '工作区报告读取失败', color: 'error' }
  }
  if (source) {
    return { source, label: '仅有历史覆盖报告', color: 'warning', generatedAt: (workspaceAvailable ? workspace : snapshot).report.generatedAt }
  }
  if (snapshot?.status === 'failed') return { source, label: '历史覆盖报告读取失败', color: 'error' }
  return { source }
}
