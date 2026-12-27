import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { BUSINESS_DOMAINS } from '../../../../scripts/qa/test-coverage-report.mjs'

import {
  DEV_TESTING_COVERAGE_API_PATH,
  DEV_TESTING_COVERAGE_COLLECT_COMMAND,
  DEV_TESTING_COVERAGE_REPORT_SCHEMA,
  DEV_TESTING_COVERAGE_SECTIONS,
  DEV_TESTING_COVERAGE_WRITE_COMMAND,
  DEV_TESTING_ROUTE,
  DEV_TESTING_STRATEGY_SOURCE_PATH,
  getDevTestingEnvironment,
  resolveDevTestingView,
  buildDevTestingCoverageSectionSummaries,
  coverageDomainLabel,
  formatDevTestingCoverageMetric,
  getDevTestingCoverageStatusMeta,
  isDevTestingEnabled,
  normalizeDevTestingCoverageEnvelope,
  normalizeDevTestingCoverageSnapshot,
  parseDevTestingCoverageSection,
} from './devTesting.mjs'

test('业务域保留报告原名，未登记的业务域直接展示原文', () => {
  const labels = BUSINESS_DOMAINS.map(coverageDomainLabel)
  assert.deepEqual(labels, [
    '主数据 · MasterData', '来源单据 · Source Documents', '库存事实 · Fact / Inventory',
    '采购事实 · Fact / Purchase', '质检事实 · Fact / Quality', '生产事实 · Fact / Production',
    '委外事实 · Fact / Outsourcing', '出货事实 · Fact / Shipment', '财务事实 · Fact / Finance',
    '协同工作流 · Workflow', '权限与接口 · RBAC / API', '前端 · Frontend', '打印 · Print', '导入 · Import',
  ])
  assert.equal(coverageDomainLabel({ key: 'custom', label: 'Custom Domain' }), 'Custom Domain')
})

test('devTesting: 只通过开发态独立路径暴露', () => {
  assert.equal(DEV_TESTING_ROUTE, '/__dev/testing')
  assert.equal(
    DEV_TESTING_STRATEGY_SOURCE_PATH,
    'docs/engineering/testing/自动化测试策略.md'
  )
  assert.equal(isDevTestingEnabled({ DEV: true }), true)
  assert.equal(isDevTestingEnabled({ DEV: false }), false)
  assert(!DEV_TESTING_ROUTE.startsWith('/erp/'))
  assert.equal(DEV_TESTING_COVERAGE_API_PATH, '/__dev/api/qa/coverage')
  assert.equal(
    DEV_TESTING_COVERAGE_REPORT_SCHEMA,
    'plush-test-coverage-report/v1'
  )
  assert.equal(
    DEV_TESTING_COVERAGE_COLLECT_COMMAND,
    'node scripts/qa/test-coverage-collect.mjs --profile baseline --write'
  )
  assert.equal(
    DEV_TESTING_COVERAGE_WRITE_COMMAND,
    'node scripts/qa/test-coverage-report.mjs --write'
  )
})

test('devTesting: 覆盖报告分层归一化且不合并为全系统百分比', () => {
  const result = normalizeDevTestingCoverageEnvelope({
    status: 'current',
    report: {
      schemaVersion: DEV_TESTING_COVERAGE_REPORT_SCHEMA,
      generatedAt: '2026-07-19T01:02:03.000Z',
      repository: {
        commit: 'abcdef1234567890abcdef1234567890abcdef12',
        dirty: false,
        fingerprint:
          '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      },
      codeCoverage: {
        go: {
          status: 'collected',
          metrics: { statements: { covered: 91, total: 100 } },
          evidence: ['output/qa/coverage/go.json'],
        },
        web: {
          status: 'collected',
          metrics: {
            lines: { pct: 92.4 },
            branches: { percentage: 86 },
            functions: { covered: 47, total: 50 },
          },
        },
      },
      businessCoverage: {
        status: 'partial',
        domains: [
          {
            key: 'finance',
            label: '财务',
            status: 'passed',
            total: 12,
            passed: 12,
          },
        ],
      },
      gates: [
        {
          key: 'T0',
          label: 'T0 静态检查',
          status: 'passed',
          executed: 3,
          passed: 3,
        },
      ],
      acceptance: {
        postgres: { status: 'passed', executed: 2, passed: 2 },
        browser: { status: 'stale', note: '绑定旧 commit' },
        readiness: { status: 'blocked', note: '缺少专用数据库' },
        targetEnvironment: { status: 'missing' },
        uat: { status: 'not_collected' },
      },
      policy: {
        businessContracts: { note: '适用业务合同与关键场景目标 100%' },
        changedBusinessLogic: {
          note: '新增或修改关键业务逻辑 lines / statements >= 90%、branches >= 85%',
        },
        repositoryBaseline: '基线未建立前只采集趋势，不设硬 gate',
        requiredGates: '本轮 required gates 要求 100% executed + passed',
        runtimeAcceptance:
          '本轮承诺的 PostgreSQL、浏览器、readiness、目标环境和 UAT 分别要求 100%',
      },
    },
  })

  assert.equal(result.status, 'current')
  assert.equal(
    result.report.repository.commit,
    'abcdef1234567890abcdef1234567890abcdef12'
  )
  assert.equal(result.report.codeCoverage.go.status, 'collected')
  assert.equal(result.report.codeCoverage.web.status, 'collected')
  assert.equal(
    formatDevTestingCoverageMetric(
      result.report.codeCoverage.go.metrics.statements
    ),
    '91/100 · 91%'
  )
  assert.equal(
    formatDevTestingCoverageMetric(
      result.report.codeCoverage.web.metrics.lines
    ),
    '92.4%'
  )
  assert.equal(result.report.businessCoverage.status, 'partial')
  assert.equal(result.report.businessCoverage.domains[0].status, 'passed')
  assert.equal(result.report.gates[0].status, 'passed')
  assert.equal(result.report.acceptance.browser.status, 'stale')
  assert.equal(result.report.acceptance.readiness.status, 'blocked')
  assert.equal(result.report.acceptance.targetEnvironment.status, 'missing')
  assert.equal(result.report.policy.length, 5)
  assert.equal(result.report.policy[4].label, '运行态与验收')
  assert.equal(result.report.totalPercentage, undefined)
})

test('devTesting: 未采集、跳过、受阻和零执行不能归一化为通过', () => {
  const result = normalizeDevTestingCoverageEnvelope({
    status: 'stale',
    report: {
      schemaVersion: DEV_TESTING_COVERAGE_REPORT_SCHEMA,
      codeCoverage: {},
      businessCoverage: {
        status: 'passed',
        domains: [
          { key: 'zero', status: 'passed', total: 0, passed: 0 },
          {
            key: 'skip',
            status: 'passed',
            total: 1,
            passed: 0,
            skipped: 1,
          },
          {
            key: 'blocked',
            status: 'passed',
            total: 1,
            passed: 0,
            blocked: 1,
          },
        ],
      },
      gates: [{ key: 'T5', status: 'passed', executed: 0 }],
      acceptance: {},
    },
  })

  assert.equal(result.status, 'stale')
  assert.equal(result.report.codeCoverage.go.status, 'not_collected')
  assert.equal(
    formatDevTestingCoverageMetric(
      result.report.codeCoverage.web.metrics.branches
    ),
    '未采集'
  )
  assert.deepEqual(
    result.report.businessCoverage.domains.map((item) => item.status),
    ['not_collected', 'skipped', 'blocked']
  )
  assert.equal(result.report.gates[0].status, 'not_collected')
  assert.equal(result.report.acceptance.postgres.status, 'not_collected')
  assert.deepEqual(result.report.policy, [])
})

test('devTesting: passed 必须有正执行数，旧状态别名不升级为通过', () => {
  const result = normalizeDevTestingCoverageEnvelope({
    status: 'current',
    report: {
      schemaVersion: DEV_TESTING_COVERAGE_REPORT_SCHEMA,
      codeCoverage: {},
      businessCoverage: {
        domains: [
          { key: 'missing-counts', status: 'passed' },
          { key: 'legacy-success', status: 'success', executed: 2, passed: 2 },
          { key: 'wrong-case', status: 'PASSED', executed: 2, passed: 2 },
          {
            key: 'missing-evidence',
            status: 'passed',
            requiredCount: 3,
            passed: 2,
            missingCases: 1,
          },
          {
            key: 'canonical-pass',
            status: 'passed',
            applicableCount: 2,
            passed: 2,
          },
          {
            key: 'partial-pass-count',
            status: 'passed',
            executed: 2,
            passed: 1,
          },
          {
            key: 'required-gap',
            status: 'passed',
            total: 3,
            executed: 2,
            passed: 2,
          },
          {
            key: 'passed-over-executed',
            status: 'passed',
            executed: 2,
            passed: 3,
          },
          {
            key: 'fractional-counts',
            status: 'passed',
            executed: 1.5,
            passed: 1.5,
          },
          {
            key: 'executed-over-total',
            status: 'passed',
            total: 1,
            executed: 2,
            passed: 2,
          },
        ],
      },
      gates: [],
      acceptance: {},
    },
  })

  assert.deepEqual(
    result.report.businessCoverage.domains.map((item) => item.status),
    [
      'not_collected',
      'not_collected',
      'not_collected',
      'partial',
      'passed',
      'partial',
      'partial',
      'failed',
      'not_collected',
      'failed',
    ]
  )
  assert.equal(result.report.businessCoverage.domains[3].counts.total, 3)
  assert.equal(result.report.businessCoverage.domains[3].counts.missing, 1)
  assert.equal(result.report.businessCoverage.domains[4].counts.total, 2)
  assert.notEqual(result.report.businessCoverage.domains[5].status, 'passed')
  assert.notEqual(result.report.businessCoverage.domains[6].status, 'passed')
  assert.notEqual(result.report.businessCoverage.domains[7].status, 'passed')
  assert.equal(result.report.businessCoverage.domains[8].counts.executed, null)
  assert.equal(result.report.businessCoverage.domains[8].counts.passed, null)
  assert.equal(
    result.report.businessCoverage.domains[8].status,
    'not_collected'
  )
  assert.equal(result.report.businessCoverage.domains[9].status, 'failed')
  assert.equal(getDevTestingCoverageStatusMeta('collected').tone, 'primary')
})

test('devTesting: 越界百分比和非法 covered total 均视为未采集', () => {
  const result = normalizeDevTestingCoverageEnvelope({
    status: 'current',
    report: {
      schemaVersion: DEV_TESTING_COVERAGE_REPORT_SCHEMA,
      codeCoverage: {
        go: {
          status: 'collected',
          metrics: { statements: { percentage: 100.1 } },
        },
        web: {
          status: 'collected',
          metrics: {
            lines: { covered: 4, total: 0 },
            branches: { covered: 9, total: 8 },
            functions: { covered: 0, total: 10 },
          },
        },
      },
      businessCoverage: {},
      gates: [],
      acceptance: {},
    },
  })

  assert.equal(result.report.codeCoverage.go.status, 'not_collected')
  assert.equal(
    result.report.codeCoverage.go.metrics.statements.collected,
    false
  )
  assert.equal(result.report.codeCoverage.web.status, 'collected')
  assert.equal(result.report.codeCoverage.web.metrics.lines.collected, false)
  assert.equal(result.report.codeCoverage.web.metrics.branches.collected, false)
  assert.equal(
    formatDevTestingCoverageMetric(
      result.report.codeCoverage.web.metrics.functions
    ),
    '0/10 · 0%'
  )
})

test('devTesting: N/A 只接受明确 required false 的 gate 且不保留百分比', () => {
  const result = normalizeDevTestingCoverageEnvelope({
    status: 'current',
    report: {
      schemaVersion: DEV_TESTING_COVERAGE_REPORT_SCHEMA,
      codeCoverage: {},
      businessCoverage: {
        domains: [
          {
            key: 'finance',
            status: 'not_applicable',
            required: false,
          },
        ],
      },
      gates: [
        {
          key: 'T1',
          status: 'not_applicable',
          required: false,
          metrics: { scenarios: { percentage: 100 } },
        },
        { key: 'T2', status: 'not_applicable', required: true },
        { key: 'T3', status: 'not_applicable' },
      ],
      acceptance: {
        postgres: { status: 'not_applicable', required: false },
      },
    },
  })

  assert.deepEqual(
    result.report.gates.map((item) => item.status),
    ['not_applicable', 'not_collected', 'not_collected']
  )
  assert.equal(result.report.gates[0].required, false)
  assert.deepEqual(result.report.gates[0].metrics, {})
  assert.equal(
    result.report.businessCoverage.domains[0].status,
    'not_collected'
  )
  assert.equal(result.report.acceptance.postgres.status, 'not_collected')
  assert.equal(
    getDevTestingCoverageStatusMeta('not_applicable').label,
    '不适用 / N/A'
  )
})

test('devTesting: 覆盖接口缺失、失败和错误 schema 均 fail closed', () => {
  assert.deepEqual(
    normalizeDevTestingCoverageEnvelope(
      { status: 'missing', message: '尚未生成' },
      { httpStatus: 404 }
    ),
    { status: 'missing', message: '尚未生成', report: null }
  )
  assert.deepEqual(
    normalizeDevTestingCoverageEnvelope(
      { status: 'failed', message: '读取失败' },
      { httpStatus: 500 }
    ),
    { status: 'failed', message: '读取失败', report: null }
  )
  const invalid = normalizeDevTestingCoverageEnvelope({
    status: 'current',
    report: { schemaVersion: 'legacy/v0' },
  })
  assert.equal(invalid.status, 'failed')
  assert.match(invalid.message, /合同不匹配/)
  assert.equal(invalid.report, null)
  const schemaAlias = normalizeDevTestingCoverageEnvelope({
    status: 'current',
    report: { schema: DEV_TESTING_COVERAGE_REPORT_SCHEMA },
  })
  assert.equal(schemaAlias.status, 'failed')
  assert.equal(schemaAlias.report, null)
  assert.equal(getDevTestingCoverageStatusMeta('blocked').tone, 'danger')
  assert.equal(
    getDevTestingCoverageStatusMeta('unexpected').label,
    '未采集 / Not collected'
  )
})

test('devTesting: 总览、报告和旧轮次深链解析为只读视图', () => {
  for (const [search, expected] of [
    ['', 'overview'], ['view=overview', 'overview'], ['view=unknown', 'overview'],
    ['view=coverage&coverage=rules&round=existing-round', 'coverage'], ['view=pressure&report=history-baseline', 'pressure'],
    ['view=server&section=targets', 'server'], ['view=full-acceptance', 'full-acceptance'],
    ['view=round&round=existing-round', 'archive'], ['view=results', 'archive'],
    ['view=case-library', 'coverage'], ['view=tiers', 'guide'], ['view=closeout', 'closeout'],
    ['view=source-cases&section=steps', 'source-cases'], ['view=acceptance-matrix', 'acceptance-matrix'],
  ]) assert.equal(resolveDevTestingView(new URLSearchParams(search)), expected)
})

test('devTesting: 当前执行端、服务器证据与通用资料保留实际来源', () => {
  for (const standalone of [false, true]) {
    assert.equal(getDevTestingEnvironment('server', standalone).kind, 'server')
    assert.equal(getDevTestingEnvironment('guide', standalone).kind, 'reference')
    for (const view of ['coverage', 'chains']) {
      assert.equal(getDevTestingEnvironment(view, standalone).label, standalone ? '报告来源：服务器控制台' : '报告来源：本地控制台')
      assert.match(getDevTestingEnvironment(view, standalone).detail, /原始执行环境和范围按报告内证据核对/u)
    }
  }
})

test('devTesting: 只读核对保留报告和 Git 接线', () => {
  const testingPageSource = readFileSync(new URL('../pages/DevTestingPage.jsx', import.meta.url), 'utf8')
  assert.match(testingPageSource, /buildDevTestingCoverageSectionSummaries\(loading \? null : report\)/u)
  assert.match(testingPageSource, /DEV_TESTING_GIT_CLOSEOUT_STAGES\.map/u)
  assert.doesNotMatch(testingPageSource, /复制准备命令|复制核对命令|prepare-push\.sh/u)
  const coverageSource = readFileSync(new URL('../hooks/useCoverageReports.mjs', import.meta.url), 'utf8')
  assert.match(testingPageSource, /useCoverageReports\(/u)
  assert.match(coverageSource, /client\.read\(runningId, \{ signal \}\)/u)
  assert.doesNotMatch(`${testingPageSource}\n${coverageSource}`, /client\.start\(|startTestingAction|generateTestingPlan|VerificationRoundWorkspace/u)
})

test('coverage section URL parsing rejects unknown and repeated values', () => {
  for (const { value } of DEV_TESTING_COVERAGE_SECTIONS) {
    assert.equal(
      parseDevTestingCoverageSection(new URLSearchParams({ coverage: value })),
      value
    )
  }
  for (const query of [
    '',
    'coverage=unknown',
    'coverage=',
    'coverage=business&coverage=business',
    'coverage=business&coverage=gates',
  ]) {
    assert.equal(
      parseDevTestingCoverageSection(new URLSearchParams(query)),
      'code'
    )
  }
})

test('coverage tabs expose failures in hidden groups and do not infer success from counts', () => {
  const statuses = (report) =>
    Object.fromEntries(
      buildDevTestingCoverageSectionSummaries(report).map(
        ({ value, status }) => [value, status]
      )
    )
  assert.deepEqual(statuses(null), {
    code: 'not_collected',
    business: 'not_collected',
    rules: null,
    gates: 'not_collected',
    acceptance: 'not_collected',
  })
  assert.deepEqual(
    statuses({
      codeCoverage: { go: { status: 'passed' }, web: { status: 'failed' } },
      businessCoverage: { status: 'passed', domains: [{ status: 'blocked' }] },
      gates: [{ status: 'passed' }, { status: 'skipped' }],
      acceptance: {
        postgres: { status: 'passed' },
        browser: { status: 'stale' },
      },
    }),
    {
      code: 'failed',
      business: 'blocked',
      rules: null,
      gates: 'skipped',
      acceptance: 'stale',
    }
  )
  assert.equal(
    statuses({ codeCoverage: { go: { status: 'passed' } } }).code,
    'not_collected'
  )
  assert.equal(
    statuses({ acceptance: { postgres: { status: 'passed' } } }).acceptance,
    'not_collected'
  )
  assert.equal(
    statuses({ businessCoverage: { total: 2, executed: 2, passed: 2 } })
      .business,
    'not_collected'
  )
})

test('coverage tabs distinguish collected, applicable passes, missing evidence and unknown states', () => {
  const summarizeCode = (go, web) =>
    buildDevTestingCoverageSectionSummaries({
      codeCoverage: { go, web },
    })[0].status
  const passed = { status: 'passed', counts: { executed: 1, passed: 1 } }
  const collected = { status: 'collected', metrics: { lines: { collected: true } } }
  const notApplicable = { status: 'not_applicable', required: false }
  assert.equal(summarizeCode(passed, notApplicable), 'passed')
  assert.equal(summarizeCode(notApplicable, notApplicable), 'not_collected')
  assert.equal(summarizeCode(collected, collected), 'collected')
  assert.equal(summarizeCode(passed, collected), 'collected')
  assert.equal(summarizeCode(passed, { status: 'missing', required: true }), 'partial')
  assert.equal(summarizeCode(passed, { status: 'unknown', required: true }), 'partial')
  assert.equal(summarizeCode({ status: 'blocked' }, { status: 'failed' }), 'failed')
})

test('coverage tabs inherit normalized fail-closed evidence rather than raw success labels', () => {
  const item = { status: 'passed', total: 1, executed: 1, passed: 1 }
  const state = normalizeDevTestingCoverageSnapshot({
    status: 'snapshot',
    report: {
      schemaVersion: DEV_TESTING_COVERAGE_REPORT_SCHEMA,
      snapshot: { kind: 'isolated' },
      codeCoverage: {
        go: { ...item, required: true, executed: 0, passed: 0 },
        web: item,
      },
      businessCoverage: {
        ...item,
        domains: [
          {
            ...item,
            scenarios: [
              {
                id: 'missing-proof',
                status: 'passed',
                matchedTests: [],
              },
            ],
          },
        ],
      },
      gates: [{ ...item, skipped: 1 }],
      acceptance: { postgres: item, browser: { status: 'passed', required: true } },
    },
  })
  const statuses = Object.fromEntries(
    buildDevTestingCoverageSectionSummaries(state.report).map(
      ({ value, status }) => [value, status]
    )
  )
  assert.deepEqual(statuses, {
    code: 'partial',
    business: 'partial',
    rules: null,
    gates: 'skipped',
    acceptance: 'partial',
  })
})

test('isolated coverage normalizes a snapshot without asserting current workspace freshness', () => {
  const report = { schemaVersion: DEV_TESTING_COVERAGE_REPORT_SCHEMA,
snapshot: { kind: 'isolated' },
    repository: { commit: 'a'.repeat(40), dirty: true, fingerprint: 'b'.repeat(64) },
    acceptance: { postgres: { status: 'passed',
total: 1,
executed: 1,
passed: 1,
      scenarios: [{ id: 'precision', label: '六位精度持久化', status: 'passed', matchedTests: ['TestPrecision/exact'] }] } } }
  const snapshot = normalizeDevTestingCoverageSnapshot({ status: 'snapshot', report })
  assert.equal(snapshot.status, 'snapshot')
  assert.equal(snapshot.report.acceptance.postgres.status, 'passed')
  assert.equal(snapshot.report.acceptance.postgres.scenarios[0].label, '六位精度持久化')
  assert.equal(normalizeDevTestingCoverageSnapshot({ status: 'snapshot', report: { ...report, snapshot: null } }).status, 'failed')
  const incomplete = normalizeDevTestingCoverageSnapshot({ status: 'snapshot',
report: { ...report,
    acceptance: { postgres: { ...report.acceptance.postgres, scenarios: [{ id: 'precision', status: 'passed', matchedTests: [] }] } } } })
  assert.equal(incomplete.report.acceptance.postgres.status, 'partial')
  assert.equal(incomplete.report.acceptance.postgres.scenarios[0].status, 'missing')
  assert.equal(normalizeDevTestingCoverageEnvelope({ status: 'missing' }).report, null)
})
