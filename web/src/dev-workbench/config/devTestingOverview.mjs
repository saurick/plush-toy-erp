import { buildBusinessFlowMermaid } from '../../common/components/diagram/mermaidGraph.mjs'
import { buildDevTestingCoverageSectionSummaries } from './devTesting.mjs'
import { chainAuditStepKeysWithEvidence, describeChainAuditResult } from './devBusinessChainAudit.mjs'
import { TESTING_REPORT_FRESHNESS } from './devTestingBusinessChains.mjs'

function describeDefinitionChanges(comparison) {
  if (!comparison) return '尚未核对业务链定义'
  if (comparison.status === 'unverified') return '缺少当时的定义快照，无法比较'
  if (comparison.status === 'unchanged') return '业务链定义一致'
  const { chains } = comparison
  const count = (status) => chains.filter((chain) => chain.status === status).length
  const changed = count('changed')
  const added = count('added')
  const removed = count('removed')
  return [
    changed && `${changed} 条业务链定义已变化，需复验`,
    added && `新增 ${added} 条业务链，需验证`,
    removed && `已移除 ${removed} 条业务链`,
  ].filter(Boolean).join(' · ') || '业务链定义已变化，需复验'
}

// 环节计数、整次运行和当前定义各有自己的依据。相同的提交号不足以证明工作区一致。
export function describeChainAuditRun(audit) {
  const { execution, report, freshness, definitionComparison } = audit
  const verified = execution?.status === 'verified'
  const { passed, failed } = report.metrics.stepStates
  const count = report.scope.stepCount
  const version = freshness === 'historical' ? '历史报告' : TESTING_REPORT_FRESHNESS[freshness]
  return {
    verified,
    failed: (verified && execution.outcome === 'failed') || failed > 0,
    passed: verified && execution.outcome === 'passed' && count > 0 && passed === count,
    result: describeChainAuditResult(audit),
    environment: verified ? execution.environment : execution?.status === 'missing' ? '缺少运行回执' : '运行回执未核验',
    version,
    scope: `${version} · ${describeDefinitionChanges(definitionComparison)}`,
    changed: definitionComparison?.status === 'changed',
  }
}

const SCENARIO_COVERAGE_LABELS = {
  covered: '步骤已覆盖',
  partial: '部分覆盖',
  failed: '步骤失败',
  notRun: '未执行',
  unverified: '缺少步骤凭据',
  missing: '未采集',
  loading: '读取中',
  unavailable: '读取失败',
}

const SCENARIO_GUIDANCE = {
  covered: '仅核对本批关联步骤。独立结论须有该场景的专门断言。',
  partial: '请核对尚无通过凭据的环节并补跑该链路。',
  failed: '请核对失败环节的执行读回，修正后复验。',
  notRun: '本批未执行这些环节，请补跑所属业务链。',
  unverified: '缺少可归属的步骤凭据，请核对执行清单和实际读回。',
  missing: '本批未收录此场景，请按当前目录采集。',
  unavailable: '链路报告读取失败，请重读报告。',
  loading: '正在核对批次和定义。',
}

export function buildTestingScenarioCoverage(chains, audit, { loading = false, unavailable = false } = {}) {
  const reportChains = new Map(audit?.report.chains.map((chain) => [chain.key, chain]))
  const comparison = new Map(audit?.definitionComparison?.chains?.map((chain) => [chain.key, chain]))
  // Named-rule receipts may cover a guard without running a business step or scenario.
  const ruleOnly = audit?.files.some(({ path }) => path === 'test-results.json')
  const executionVerified = !loading && !unavailable && audit?.execution?.status === 'verified' && !ruleOnly
  const evidenceKeys = executionVerified ? chainAuditStepKeysWithEvidence(audit.report, audit.files) : {}
  const rows = chains.map((chain) => {
    const reportChain = reportChains.get(chain.key)
    const steps = new Map(reportChain?.steps.map((step) => [step.key, step]))
    const stepEvidence = new Set(evidenceKeys[chain.key])
    const registeredScenarios = new Map(reportChain?.scenarios.map((row) => [row.key, row]))
    const definition = comparison.get(chain.key)
    const changeLabels = definition?.stepChanges?.map((step) => step.label) || []
    const reason = !audit ? null
      : ruleOnly ? ['仅规则检查', '具名规则检查未执行实际业务步骤。请运行隔离业务链。']
      : !executionVerified ? ['运行待核验', '运行回执缺失或未通过核验。请核对批次及执行环境。']
      : definition?.status === 'changed' ? ['定义已变', `整链需按当前定义复验。${changeLabels.length ? `变更环节包括${changeLabels.join('、')}。` : '链路结构或关联已变化。'}`]
      : definition?.status === 'added' ? ['新增链路', '本批次未登记这条链路，请按当前目录实测。']
      : definition?.status !== 'unchanged' ? ['定义待核验', '无法确认当时与当前定义一致，请核对冻结快照。']
      : null
    return {
      ...chain,
      cells: chain.acceptanceScenarios.map((scenario) => {
        const registered = registeredScenarios.get(scenario.key)
        const scopeKnown = executionVerified && !reason && Boolean(registered)
        const scopedSteps = scenario.stepKeys.map((key) => steps.get(key))
        const proven = scopeKnown ? scopedSteps.filter((step) => step && stepEvidence.has(step.key)) : []
        const passed = proven.filter((step) => step.status === 'passed').length
        const failed = proven.filter((step) => step.status === 'failed').length
        const total = scenario.stepKeys.length
        let status = loading ? 'loading' : unavailable ? 'unavailable' : 'missing'
        if (!loading && !unavailable && (registered || definition?.status === 'added')) status = 'unverified'
        if (scopeKnown && total > 0) {
          if (failed) status = 'failed'
          else if (passed === total) status = 'covered'
          else if (passed) status = 'partial'
          else if (scopedSteps.every((step) => step?.status === 'not_run')) status = 'notRun'
        }
        const stepResults = Object.fromEntries(proven.map((step) => [step.key, step.status]))
        const gap = status === 'unverified' ? reason : null
        const assertion = registered?.assertion
        const independent = status === 'covered' && audit.execution.outcome === 'passed' &&
          assertion?.scenarioKey === scenario.key && assertion.expectedOutcome === scenario.expectedOutcome &&
          scenario.stepKeys.includes(assertion.stepKey) && audit.files.some((file) => file.path === assertion.path)
        return {
          ...scenario,
          status,
          statusLabel: gap?.[0] || SCENARIO_COVERAGE_LABELS[status],
          reason: gap?.[1] || SCENARIO_GUIDANCE[status],
          independent: independent ? assertion.observed : null,
          passed,
          failed,
          total,
          stepResults,
        }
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
      independent: loading || unavailable ? null : cells.filter((cell) => cell.independent).length,
      covered: loading || unavailable ? null : cells.filter((cell) => cell.status === 'covered').length,
      failures: observed ? cells.filter(({ status }) => status === 'failed').length : null,
      pending: loading || unavailable ? null : cells.filter(({ status }) => status !== 'covered' && status !== 'failed').length,
    },
  }
}

// 按场景保留登记的起点和终点，不能把并行、回退或复验路径串成操作顺序。
export function scenarioCaseGraph(chain, scenario) {
  const included = new Set(scenario.stepKeys)
  const steps = chain.steps.filter((step) => included.has(step.key))
  const keys = new Set(steps.flatMap((step) => [step.fromNodeKey, step.toNodeKey]))
  const relations = new Map(chain.edges.map((edge) => [edge.key, edge]))
  const graph = buildBusinessFlowMermaid({
    direction: 'LR',
    edgeLabelWidth: 10,
    nodes: chain.nodes.filter((node) => keys.has(node.key)),
    edges: steps.map((step) => ({
      key: step.key,
      kind: relations.get(step.edgeKey)?.kind,
      from: step.fromNodeKey,
      to: step.toNodeKey,
      label: step.label,
      condition: step.condition,
    })),
  }, { nodeLabelWidth: 10 })
  return { ...graph, steps }
}

export function mostRecentTestingBatch(batches, chainKey) {
  return batches.reduce((latest, batch) =>
    batch.status === 'ready' && (!chainKey || batch.chainKeys.includes(chainKey)) &&
    (!latest || Date.parse(batch.generatedAt) > Date.parse(latest.generatedAt)) ? batch : latest,
  null)
}

export function describeTestingCoverage(workspace, snapshot, loading) {
  const workspaceAvailable = buildDevTestingCoverageSectionSummaries(workspace?.report).some(({ items }) => items.length > 0)
  const snapshotAvailable = buildDevTestingCoverageSectionSummaries(snapshot?.report).some(({ items }) => items.length > 0)
  const source = workspaceAvailable ? 'workspace' : snapshotAvailable ? 'snapshot' : null
  if (loading) return { source }
  if (workspaceAvailable && workspace.status === 'current') {
    return { source, label: '覆盖报告匹配当前工作区版本', color: 'processing', generatedAt: workspace.report.generatedAt }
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

export function taskGapSummary(data) {
  if (!data) return null
  const missing = data.categories.filter(({ status }) => status !== 'covered')
  return {
    missing,
    total: data.categories.length,
    highRisk: missing.filter((item) => item.highRisk).length,
    changed: data.changedCount,
    label: !data.changedCount ? '无改动' : !data.matched ? '范围待核对' :
      missing.length ? `${missing.length} 类缺证` : '匹配门禁有据',
    detail: !data.changedCount ? '此范围没有改动文件。' : !data.matched ?
      '改动未匹配风险规则，需另行确认验证范围。' :
      `${data.changedCount} 个改动文件，匹配 ${data.categories.length} 类风险。`,
  }
}
