import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildDevTestingCoverageSectionSummaries,
  DEV_TESTING_COVERAGE_REPORT_SCHEMA,
  normalizeDevTestingCoverageEnvelope,
  resolveDevTestingNavKey,
  resolveDevTestingPage,
  resolveDevTestingServerSection,
  resolveDevTestingView,
} from './devTesting.mjs'
import {
  buildTestingScenarioCoverage,
  describeChainAuditRun,
  taskGapSummary,
  scenarioCaseGraph,
  describeTestingCoverage,
  mostRecentTestingBatch,
} from './devTestingOverview.mjs'
import { DEV_TESTING_NAV_ITEMS, DEV_TESTING_ROUTE } from './devRoutes.mjs'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { resolveChainAuditView } from './devBusinessChainAudit.mjs'

test('原批次结果、定义变更和版本证据独立，不能从环节通过数推断本批运行成功', () => {
  const report = { scope: { chainCount: 3, stepCount: 4 }, metrics: { stepStates: { passed: 4 } } }
  const execution = { status: 'verified', outcome: 'passed', environment: '隔离模拟' }
  const comparison = { status: 'changed', chains: ['changed', 'unchanged', 'removed', 'added'].map((status) => ({ status })) }
  const audit = { report, execution, freshness: 'historical', definitionComparison: comparison }
  const run = describeChainAuditRun(audit)
  assert.equal(run.scope, '历史报告 · 1 条业务链定义已变化，需复验 · 新增 1 条业务链，需验证 · 已移除 1 条业务链')
  assert.equal(run.result, '3 条链路 · 4/4 环节通过')
  assert.equal(run.passed, true)
  for (const status of ['missing', 'unverified']) {
    const missing = describeChainAuditRun({ ...audit, execution: { status } })
    assert.equal(missing.passed, false)
    assert.equal(missing.failed, false)
    assert.equal(missing.result, run.result)
    assert.equal(missing.environment, status === 'missing' ? '缺少运行回执' : '运行回执未核验')
  }
  const failed = describeChainAuditRun({ ...audit, execution: { ...execution, outcome: 'failed' } })
  assert.equal(failed.passed, false)
  assert.equal(failed.failed, true)
  assert.match(failed.result, /^运行未通过.*4\/4 环节通过/u)
  const same = describeChainAuditRun({ ...audit, freshness: 'unverified', definitionComparison: { status: 'unchanged' } })
  assert.equal(same.changed, false)
  assert.match(same.scope, /尚不能确认受测版本与当前工作区一致.*业务链定义一致/u)
  assert.match(describeChainAuditRun({ ...audit, freshness: 'unknown', definitionComparison: null }).scope, /未能读取当前工作区版本.*尚未核对/u)
  assert.match(describeChainAuditRun({ ...audit, definitionComparison: { status: 'unverified' } }).scope, /缺少当时的定义快照/u)
  assert.equal(describeChainAuditRun({ ...audit, definitionComparison: { status: 'changed', chains: [] } }).scope, '历史报告 · 业务链定义已变化，需复验')
})

test('按所选链路匹配最新可读批次，其他链路更新时仍可核对原批次', () => {
  const first = { id: 'one', chainKeys: ['purchase'], status: 'ready', generatedAt: '2026-12-11T00:00:00Z' }
  const second = { ...first, id: 'two', chainKeys: ['sales'], generatedAt: '2026-12-12T00:00:00Z' }
  const batches = [second, first, { ...second, chainKeys: ['purchase'], status: 'invalid' }]
  assert.equal(mostRecentTestingBatch(batches), second)
  assert.equal(mostRecentTestingBatch(batches, 'purchase'), first)
  assert.equal(mostRecentTestingBatch(batches, 'other'), null)
})

test('链路用例仅展示场景登记的业务环节，节点与连线均可回查', () => {
  const { businessChains } = DEV_FLOW_STATE_CATALOG
  assert(businessChains.length > 0)
  for (const chain of businessChains) {
    assert(chain.acceptanceScenarios.length > 0)
    for (const scenario of chain.acceptanceScenarios) {
      const graph = scenarioCaseGraph(chain, scenario)
      assert.deepEqual(new Set(graph.edges.map((edge) => edge.key)), new Set(scenario.stepKeys))
      assert.equal(graph.edges.length, scenario.stepKeys.length)
      assert.deepEqual(new Set(graph.nodes.map((node) => node.key)), new Set(graph.edges.flatMap((edge) => [edge.from, edge.to])))
      assert(!graph.chart.includes('undefined'))
      assert.equal(Object.hasOwn(graph.connections, 'compactExamples'), false)
      assert.doesNotMatch(graph.chart, /[A-Z]<br\/>[A-Z]/u)
      for (const edge of graph.edges) {
        const step = chain.steps.find((item) => item.key === edge.key)
        assert.deepEqual([edge.from, edge.to], [step.fromNodeKey, step.toNodeKey])
        assert(graph.nodes.some((node) => node.id === edge.selectId))
      }
    }
  }
})

test('scenario coverage retains registration and only projects attributable step receipts', () => {
  const scenario = { key: 'scene', kind: 'happy_path', label: '正常主路径', stepKeys: ['first', 'second'] }
  const chains = [{ key: 'chain', acceptanceScenarios: [scenario] }]
  const step = (key, status) => ({ key, status, evidence: [{ path: 'execution.json' }] })
  const audit = {
    files: [{ path: 'execution.json' }],
    execution: { status: 'verified' },
    definitionComparison: { chains: [{ key: 'chain', status: 'unchanged' }] },
    report: { chains: [{ key: 'chain', scenarios: [scenario], steps: [step('first', 'passed'), step('second', 'passed')] }] },
  }
  const coverage = (value, options) => buildTestingScenarioCoverage(chains, value, options)
  const cell = (value, options) => coverage(value, options).rows[0].cells[0]
  assert.equal(cell(null).status, 'missing')
  assert.equal(cell(null, { loading: true }).status, 'loading')
  assert.equal(cell(null, { unavailable: true }).status, 'unavailable')
  assert.equal(cell(audit).status, 'covered')
  assert.deepEqual(cell(audit).stepResults, { first: 'passed', second: 'passed' })
  assert.equal(cell(audit).label, '正常主路径')
  assert.equal(cell(audit).statusLabel, '步骤已覆盖')
  assert.equal(cell(audit).independent, null)
  const historicalRule = { ...audit, files: [{ path: 'test-results.json' }] }
  assert.deepEqual(coverage(historicalRule).summary, { chains: 1, scenarios: 1, failures: null, pending: 1, independent: 0, covered: 0 })
  assert.equal(cell(historicalRule).statusLabel, '仅规则检查')
  assert.equal(cell({ ...historicalRule, report: { chains: [] } }).status, 'missing')
  assert.equal(cell(audit, { unavailable: true }).status, 'unavailable')
  assert.equal(cell(audit, { loading: true }).passed, 0)
  assert.equal(cell({ ...audit, files: [] }).statusLabel, '缺少步骤凭据')
  const drift = { ...audit, definitionComparison: { chains: [{ key: 'chain', status: 'changed', stepChanges: [{ label: '启动受理' }] }] } }
  assert.equal(cell(drift).statusLabel, '定义已变')
  assert.match(cell(drift).reason, /启动受理/u)
  assert.equal(coverage(drift).summary.pending, 1)
  assert.equal(cell(historicalRule).status, 'unverified')
  assert.deepEqual(cell(historicalRule).stepResults, {})
  assert.equal(cell({ ...audit, execution: { status: 'not_proven' } }).status, 'unverified')
  assert.equal(cell({ ...audit, definitionComparison: { chains: [{ key: 'chain', status: 'changed' }] } }).status, 'unverified')
  assert.equal(cell({ ...audit, files: [] }).status, 'unverified')
  audit.report.chains[0].steps[1].status = 'not_run'
  assert.equal(cell(audit).status, 'partial')
  audit.report.chains[0].steps[0].status = 'not_run'
  assert.equal(cell(audit).status, 'notRun')
  audit.report.chains[0].steps[0].status = 'failed'
  assert.equal(cell(audit).status, 'failed')
  assert.equal(coverage(audit).summary.failures, 1)
})

test('共用同一环节不能让其他场景取得独立断言，错批及变化的定义不采信', () => {
  const scenarios = ['idempotency', 'wrong_state'].map((key) => ({ key, stepKeys: ['post'], expectedOutcome: key }))
  const chains = [{ key: 'purchase', acceptanceScenarios: scenarios }]
  const audit = {
    execution: { status: 'verified', outcome: 'passed' },
    definitionComparison: { chains: [{ key: 'purchase', status: 'unchanged' }] },
    files: [{ path: 'execution.json' }, { path: 'report.md' }],
    report: { chains: [{
      key: 'purchase',
      steps: [{ key: 'post', status: 'passed', evidence: [{ path: 'report.md' }] }],
      scenarios: scenarios.map((row) => ({
        ...row,
        assertion: { scenarioKey: 'idempotency', expectedOutcome: 'idempotency', stepKey: 'post', observed: '只入库一次', path: 'execution.json' },
      })),
    }] },
  }
  const result = () => buildTestingScenarioCoverage(chains, audit)
  assert.deepEqual(result().rows[0].cells.map((cell) => cell.independent), ['只入库一次', null])
  assert.equal(result().summary.covered, 2)
  audit.files.shift()
  assert.equal(result().summary.independent, 0)
  audit.files.push({ path: 'execution.json' })
  audit.definitionComparison.chains[0].status = 'changed'
  assert.equal(result().summary.independent, 0)
  assert.equal(result().summary.pending, 2)
})

test('coverage summary distinguishes freshness, a failed read and no receipt', () => {
  const report = { generatedAt: '2026-11-28T00:00:00Z', gates: [{ status: 'failed' }] }
  const history = { status: 'snapshot', report }
  assert.equal(describeTestingCoverage(null, null, true).source, null)
  assert.equal(describeTestingCoverage({ status: 'current', report }, history, false).label, '覆盖报告匹配当前工作区版本')
  assert.equal(describeTestingCoverage({ status: 'current', report }, history, false).source, 'workspace')
  assert.deepEqual(describeTestingCoverage({ status: 'stale', report }, null, false), {
    source: 'workspace', label: '仅有历史覆盖报告', color: 'warning', generatedAt: report.generatedAt,
  })
  assert.equal(describeTestingCoverage({ status: 'missing' }, history, false).generatedAt, report.generatedAt)
  assert.equal(describeTestingCoverage({ status: 'missing' }, history, false).source, 'snapshot')
  assert.deepEqual(describeTestingCoverage({ status: 'current', report: {} }, null, false), { source: null })
  assert.equal(describeTestingCoverage({ status: 'failed' }, history, false).label, '工作区报告读取失败')
  assert.equal(describeTestingCoverage({ status: 'missing' }, { status: 'failed' }, false).label, '历史覆盖报告读取失败')
})

test('all QA links and historical aliases select their original independent sidebar entries', () => {
  assert.deepEqual(DEV_TESTING_NAV_ITEMS.filter(({ key }) => ['ci', 'server'].includes(key)), [
    { key: 'server', label: '环境核验', route: DEV_TESTING_ROUTE, search: '?view=server&section=targets' },
  ])
  for (const { key, route, search, label } of DEV_TESTING_NAV_ITEMS) {
    assert.equal(resolveDevTestingNavKey(route, search), key)
    if (route === DEV_TESTING_ROUTE) assert.equal(resolveDevTestingPage(new URLSearchParams(search)).label, label)
  }
  for (const [query, hash, key] of [
    ['', '', 'overview'],
    ['?round=previous', '', 'archive'],
    ['?view=commands', '', 'guide'],
    ['?view=coverage&coverage=acceptance', '#coverage-browser', 'coverage'],
    ['?view=coverage&coverage=rules&rule=example', '', 'rules'],
    ['?view=coverage&coverage=business', '', 'coverage'],
  ]) {
    assert.equal(resolveDevTestingNavKey(DEV_TESTING_ROUTE, query, hash), key)
  }
})

test('chain report links open the matching inline tab and honor explicit views', () => {
  for (const [query, tab] of [
    ['?batch=previous&chain=a&step=b', 'chains'],
    ['?batch=previous&details=report', 'evidence'],
    ['?view=findings&details=report', 'findings'],
    ['?view=evidence', 'evidence'],
  ]) {
    assert.equal(resolveChainAuditView(new URLSearchParams(query)), tab)
  }
})

test('latest chain result uses the newest valid report timestamp', () => {
  const older = { id: 'older', generatedAt: '2026-11-28T00:00:00Z', status: 'ready', chainKeys: ['a', 'b'] }
  const newer = { id: 'newer', generatedAt: '2026-11-28T00:10:00Z', status: 'ready', chainKeys: ['a'] }
  const invalid = { id: 'invalid', generatedAt: '2026-11-28T01:00:00Z', status: 'invalid' }
  assert.equal(mostRecentTestingBatch([older, invalid, newer]), newer)
  assert.equal(mostRecentTestingBatch([invalid]), null)
})

test('仅目标核验保留服务器页面，旧 CI 链接回到概览', () => {
  const params = new URLSearchParams('view=server&section=targets')
  assert.deepEqual(resolveDevTestingPage(params), { view: 'server', key: 'server', label: '环境核验' })
  assert.equal(resolveDevTestingServerSection(params), 'targets')
  for (const query of ['view=server', 'view=ci', 'view=server&section=browser', 'view=ci&job=browser']) {
    assert.equal(resolveDevTestingView(new URLSearchParams(query)), 'overview')
  }
  for (const search of [
    'view=coverage&coverage=acceptance&acceptanceItem=browser&reportSource=snapshot',
    'view=coverage&coverage=acceptance&acceptanceItem=postgres',
  ]) {
    assert.equal(resolveDevTestingView(new URLSearchParams(search)), 'coverage')
  }
})

test('coverage keeps required gaps and uncollected acceptance results visible', () => {
  const placeholder = {
    status: 'not_collected',
    total: 2,
    executed: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    blocked: 0,
    missing: 0,
    evidence: ['output/qa/coverage/baseline.json'],
  }
  const { report } = normalizeDevTestingCoverageEnvelope({
    status: 'current',
    report: {
      schemaVersion: DEV_TESTING_COVERAGE_REPORT_SCHEMA,
      codeCoverage: { go: placeholder, web: { status: 'collected', metrics: { lines: 0 } } },
      gates: [
        { key: 'T0', ...placeholder, total: 0 },
        { key: 'T3', ...placeholder, required: true },
        { key: 'T5', ...placeholder, status: 'failed', note: '浏览器未能启动。' },
      ],
      acceptance: {
        browser: { ...placeholder, total: 0 },
        postgres: { status: 'passed', testExecution: { total: 1, executed: 1, passed: 1 } },
        readiness: placeholder,
      },
    },
  })
  const sections = Object.fromEntries(buildDevTestingCoverageSectionSummaries(report).map((section) => [section.value, section]))
  assert.deepEqual(sections.code.items.map(({ key }) => key), ['web'])
  assert.equal(sections.code.items[0].metrics.lines.percentage, 0)
  assert.equal(sections.business.items.length, 0)
  assert.deepEqual(sections.gates.items.map(({ key }) => key), ['T3', 'T5'])
  assert.equal(sections.gates.status, 'failed')
  assert.equal(sections.acceptance.status, 'partial')
  assert.deepEqual(sections.acceptance.items.map(({ key, status }) => [key, status]), [
    ['postgres', 'passed'],
    ['browser', 'not_collected'],
    ['readiness', 'not_collected'],
    ['targetEnvironment', 'not_collected'],
    ['uat', 'not_collected'],
  ])
})

test('区分无改动、未匹配、缺口与门禁有据', () => {
  const empty = { categories: [], matched: false, changedCount: 0 }
  assert.equal(taskGapSummary(null), null)
  assert.equal(taskGapSummary(empty).label, '无改动')
  assert.equal(taskGapSummary({ ...empty, changedCount: 3 }).label, '范围待核对')
  const gap = { label: '库存', status: 'missing', highRisk: true }
  const covered = { status: 'covered' }
  const summary = taskGapSummary({ changedCount: 2, matched: true, categories: [gap, covered] })
  assert.deepEqual(summary.missing, [gap])
  assert.equal(summary.highRisk, 1)
  assert.equal(summary.label, '1 类缺证')
  assert.equal(taskGapSummary({ changedCount: 1, matched: true, categories: [covered] }).label, '匹配门禁有据')
})
