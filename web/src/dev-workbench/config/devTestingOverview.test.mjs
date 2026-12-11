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
  describeTestingCoverage,
  mostRecentTestingBatch,
} from './devTestingOverview.mjs'
import { DEV_TESTING_NAV_ITEMS, DEV_TESTING_ROUTE } from './devRoutes.mjs'
import { resolveChainAuditView } from './devBusinessChainAudit.mjs'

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
  assert.equal(cell(audit).label, '正常主路径')
  assert.equal(cell(audit).statusLabel, '当批覆盖')
  const historicalRule = { ...audit, files: [{ path: 'test-results.json' }] }
  assert.deepEqual(coverage(historicalRule).summary, { chains: 1, scenarios: 1, failures: null, pending: 1 })
  assert.equal(cell(historicalRule).status, 'unverified')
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

test('coverage summary distinguishes freshness, a failed read and no receipt', () => {
  const report = { generatedAt: '2026-11-28T00:00:00Z', gates: [{ status: 'failed' }] }
  const history = { status: 'snapshot', report }
  assert.equal(describeTestingCoverage(null, null, true).source, null)
  assert.equal(describeTestingCoverage({ status: 'current', report }, history, false).label, '覆盖报告匹配当前源码')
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
    { key: 'server', label: 'CI 与服务器', route: DEV_TESTING_ROUTE, search: '?view=server' },
  ])
  for (const { key, route, search, label } of DEV_TESTING_NAV_ITEMS) {
    assert.equal(resolveDevTestingNavKey(route, search), key)
    if (route === DEV_TESTING_ROUTE) assert.equal(resolveDevTestingPage(new URLSearchParams(search)).label, label)
  }
  for (const [query, hash, key] of [
    ['', '', 'overview'],
    ['?round=previous', '', 'archive'],
    ['?view=commands', '', 'guide'],
    ['?view=coverage&coverage=acceptance', '#coverage-browser', 'server'],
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

test('CI and target bookmarks select the matching tab under one sidebar entry', () => {
  for (const [search, hash, section] of [
    ['view=server', '', 'reports'],
    ['view=server&section=browser', '', 'browser'],
    ['view=server&section=targets', '', 'targets'],
    ['view=server&section=overview', '', 'reports'],
    ['view=server&section=ci', '', 'reports'],
    ['view=server&section=unknown', '', 'reports'],
    ['view=ci', '', 'reports'],
    ['view=ci&job=quality_web_checks&ciGroup=web', '', 'reports'],
    ['view=ci&job=browser', '', 'browser'],
    ['view=coverage&coverage=acceptance&acceptanceItem=browser', '', 'browser'],
    ['view=coverage&coverage=acceptance', '#coverage-browser', 'browser'],
  ]) {
    const params = new URLSearchParams(search)
    assert.deepEqual(resolveDevTestingPage(params, hash), { view: 'server', key: 'server', label: 'CI 与服务器' })
    assert.equal(resolveDevTestingServerSection(params, hash), section)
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
