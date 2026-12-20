import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BUSINESS_RULES,
  buildBusinessRuleRows,
  caseResult,
  summarizeCaseResults,
  filterBusinessRuleRows,
  normalizeBusinessRuleEvidence,
  parseBusinessRuleSearch,
} from './devBusinessRules.mjs'
import {
  BUSINESS_CONSISTENCY_SCHEMA,
  businessConsistencyFastTests,
} from '../../../../scripts/qa/lib/business-consistency-evidence.mjs'
import { businessTestKey } from '../../../../scripts/qa/lib/business-rule-catalog.mjs'

test('用例图表保留证据状态，按具名用例查找并排除实现文件检索', () => {
  const items = ['passed', 'stale', 'failed', 'skipped', 'blocked', 'pending', 'unavailable', 'unknown']
    .map((status, id) => ({ id, status }))
  assert.deepEqual(summarizeCaseResults([{ tests: items }, { tests: items.slice(0, 3) }]), {
    total: 8,
    counts: { passed: 1, issue: 3, history: 1, pending: 1, unavailable: 1, missing: 1 },
  })
  assert.equal(caseResult(undefined), 'missing')
  const rows = buildBusinessRuleRows({})
  const ids = new Set(rows.flatMap(({ tests }) => tests.map(({ id }) => id)))
  const counts = summarizeCaseResults(rows)
  assert.equal(counts.total, ids.size)
  assert.equal(counts.counts.passed, 0)
  assert(filterBusinessRuleRows(rows, { query: rows[0].tests[0].name }).some((entry) => entry.id === rows[0].id))
  assert.deepEqual(filterBusinessRuleRows(rows, { query: rows[0].tests[0].file }), [])
})

test('历史数据库报告保留原登记范围，缺项不冒充当前验证', () => {
  const historical = {
    current: false,
    ruleTests: [{ id: 'server/internal/data:TestHistoricalLedgerRule',
status: 'passed',
      counts: { executed: 1, passed: 1, failed: 0, skipped: 0 } }],
  }
  assert.equal(normalizeBusinessRuleEvidence(historical), historical)
  const rows = buildBusinessRuleRows({ evidence: historical })
  assert(rows.every((row) => row.tests.filter((test) => test.gate === 'postgres').every((test) => test.status !== 'passed')))
  assert.throws(() => normalizeBusinessRuleEvidence({ ...historical, current: true }))
  assert.throws(() => normalizeBusinessRuleEvidence({ ...historical, ruleTests: [...historical.ruleTests, ...historical.ruleTests] }))
  const emptyExecution = structuredClone(historical)
  emptyExecution.ruleTests[0].counts.executed = 0
  assert.throws(() => normalizeBusinessRuleEvidence(emptyExecution))
})

const unit = BUSINESS_RULES.find((entry) => entry.id === 'unit-quantity')
  .tests[0]
const database = BUSINESS_RULES.find(
  (entry) => entry.id === 'inventory-atomicity'
).tests[0]
const unitReport = (status = 'passed', name = unit.name) => ({
  businessCoverage: {
    domains: [
      { scenarios: [{ package: unit.package, status, matchedTests: [name] }] },
    ],
  },
})
const pgEvidence = (status = 'passed') => ({
  current: true,
  run: { status: 'passed', cleanupComplete: true },
  ruleTests: [
    {
      id: `${database.package}:${database.name}`,
      status,
      counts: { executed: 2, passed: 2, failed: 0, skipped: 0 },
    },
  ],
})
const status = (rows, id, index = 0) =>
  rows.find((entry) => entry.id === id).tests[index].status

test('loading, read failures, previous executions and genuine coverage gaps are independent', () => {
  const rows = buildBusinessRuleRows({
    report: unitReport(), reportCurrent: true, reportReadStatus: 'pending', databaseReadStatus: 'pending',
  })
  assert(rows.flatMap(({ tests }) => tests).every(({ evidenceStatus, executionStatus }) => evidenceStatus === 'pending' && executionStatus === 'pending'))

  const onlyOneSource = buildBusinessRuleRows({ reportReadStatus: 'failed', databaseReadStatus: 'pending' })
  assert.equal(status(onlyOneSource, 'unit-quantity'), 'unavailable')
  assert.equal(status(onlyOneSource, 'inventory-atomicity'), 'pending')

  const previous = buildBusinessRuleRows({
    report: unitReport(),
reportCurrent: true,
reportReadStatus: 'failed',
    evidence: pgEvidence(),
databaseReadStatus: 'failed',
  })
  assert.equal(status(previous, 'unit-quantity'), 'stale')
  assert.equal(status(previous, 'inventory-atomicity'), 'stale')
  assert(previous.flatMap(({ tests }) => tests).every(({ evidenceStatus }) => ['historical', 'unavailable'].includes(evidenceStatus)))
  assert.equal(status(buildBusinessRuleRows(), 'unit-quantity'), 'missing')
})

test('consistency evidence keeps frontend, backend and PostgreSQL execution distinct', () => {
  const report = {
    businessConsistency: {
      schemaVersion: BUSINESS_CONSISTENCY_SCHEMA,
      status: 'passed',
      current: true,
      tests: businessConsistencyFastTests().map((entry) => ({
        id: businessTestKey(entry),
        status: 'passed',
        counts: { executed: 1, passed: 1, failed: 0, skipped: 0 },
      })),
    },
  }
  const fast = (value, current = true) => buildBusinessRuleRows({ report: value, reportCurrent: current })
    .filter((entry) => entry.category === 'consistency')
    .flatMap((entry) => entry.tests)
    .filter((entry) => entry.gate !== 'postgres')
  assert(fast(report).every((entry) => entry.status === 'passed'))
  assert(buildBusinessRuleRows({ report, reportCurrent: true }).flatMap((entry) => entry.tests)
    .filter((entry) => entry.gate === 'postgres').every((entry) => entry.status === 'missing'))
  assert(fast(report, false).every((entry) => entry.status === 'stale'))
  const stale = structuredClone(report)
  stale.businessConsistency.current = false
  assert(fast(stale).every((entry) => entry.status === 'stale'))
  const failed = structuredClone(report)
  failed.businessConsistency.status = 'failed'
  assert(fast(failed).every((entry) => entry.status === 'blocked'))
  const invalid = structuredClone(report)
  invalid.businessConsistency.tests[0].counts.executed = 0
  assert(fast(invalid).every((entry) => entry.status === 'missing'))
})

test('static associations never imply execution and unit evidence needs exact names and current identity', () => {
  assert(buildBusinessRuleRows().every((entry) => entry.status === 'missing'))
  assert.equal(
    status(
      buildBusinessRuleRows({ report: unitReport(), reportCurrent: true }),
      'unit-quantity'
    ),
    'passed'
  )
  assert.equal(
    status(buildBusinessRuleRows({ report: unitReport() }), 'unit-quantity'),
    'stale'
  )
  assert.equal(
    status(
      buildBusinessRuleRows({
        report: unitReport('passed', `${unit.name}Extra`),
        reportCurrent: true,
      }),
      'unit-quantity'
    ),
    'missing'
  )
  assert.equal(
    status(
      buildBusinessRuleRows({
        report: unitReport('skipped'),
        reportCurrent: true,
      }),
      'unit-quantity'
    ),
    'skipped'
  )
  assert.equal(
    status(
      buildBusinessRuleRows({
        report: {
          businessCoverage: {
            domains: [
              {
                scenarios: [
                  {
                    package: 'other',
                    status: 'passed',
                    matchedTests: [unit.name],
                  },
                ],
              },
            ],
          },
        },
        reportCurrent: true,
      }),
      'unit-quantity'
    ),
    'missing'
  )
})

test('database evidence cannot turn stale, failed lifecycle, failed cleanup or zero execution green', () => {
  const baseline = pgEvidence()
  const databaseTest = (evidence) => buildBusinessRuleRows({ evidence })
    .find(({ id }) => id === 'inventory-atomicity').tests.find(({ name }) => name === database.name)
  const historical = databaseTest({ ...baseline, current: false })
  assert.equal(historical.executionStatus, 'passed')
  assert.equal(historical.evidenceStatus, 'historical')
  const incomplete = databaseTest({ ...baseline, run: { status: 'passed', cleanupComplete: false } })
  assert.equal(incomplete.executionStatus, 'passed')
  assert.equal(incomplete.evidenceStatus, 'incomplete')
  assert.equal(databaseTest(undefined).executionStatus, 'missing')
  assert.equal(
    status(
      buildBusinessRuleRows({ evidence: baseline }),
      'inventory-atomicity'
    ),
    'passed'
  )
  assert.equal(
    status(
      buildBusinessRuleRows({ evidence: { ...baseline, current: false } }),
      'inventory-atomicity'
    ),
    'stale'
  )
  for (const run of [
    { status: 'failed', cleanupComplete: true },
    { status: 'passed', cleanupComplete: false },
    null,
  ]) {
    assert.equal(
      status(
        buildBusinessRuleRows({ evidence: { ...baseline, run } }),
        'inventory-atomicity'
      ),
      'blocked'
    )
  }
  for (const counts of [
    { executed: 0, passed: 0, failed: 0, skipped: 0 },
    { executed: 1, passed: 1, failed: 0, skipped: 1 },
    undefined,
  ]) {
    assert.equal(
      status(
        buildBusinessRuleRows({
          evidence: {
            ...baseline,
            ruleTests: [{ ...baseline.ruleTests[0], counts }],
          },
        }),
        'inventory-atomicity'
      ),
      'missing'
    )
  }
  assert.equal(
    status(
      buildBusinessRuleRows({ evidence: pgEvidence('failed') }),
      'inventory-atomicity'
    ),
    'failed'
  )
  assert.notEqual(
    buildBusinessRuleRows({ evidence: baseline }).find(
      (entry) => entry.id === 'inventory-atomicity'
    ).status,
    'passed'
  )
})

test('evidence transport rejects missing, duplicate, unknown and unproved passing tests', () => {
  const tests = [
    ...new Map(
      BUSINESS_RULES.flatMap((entry) => entry.tests)
        .filter((entry) => entry.gate === 'postgres')
        .map((entry) => [
          `${entry.package}:${entry.name}`,
          { id: `${entry.package}:${entry.name}`, status: 'missing' },
        ])
    ).values(),
  ]
  assert.equal(
    normalizeBusinessRuleEvidence({ ruleTests: tests }).ruleTests.length,
    tests.length
  )
  assert.throws(() => normalizeBusinessRuleEvidence({}))
  assert.throws(() =>
    normalizeBusinessRuleEvidence({ ruleTests: tests.slice(1) })
  )
  assert.throws(() =>
    normalizeBusinessRuleEvidence({ ruleTests: [tests[1], ...tests.slice(1)] })
  )
  assert.throws(() =>
    normalizeBusinessRuleEvidence({
      ruleTests: [{ ...tests[0], status: 'passed' }, ...tests.slice(1)],
    })
  )
})

test('category, search and selected rule restore from URL with invalid values rejected', () => {
  const value = parseBusinessRuleSearch(
    new URLSearchParams(
      'ruleCategory=quantity&ruleQuery=取整&rule=unit-quantity'
    )
  )
  assert.equal(value.category, 'quantity')
  assert.equal(value.rule, 'unit-quantity')
  assert.equal(
    filterBusinessRuleRows(buildBusinessRuleRows(), value)[0].id,
    'unit-quantity'
  )
  assert.equal(
    filterBusinessRuleRows(buildBusinessRuleRows(), { query: 'no-such-rule' })
      .length,
    0
  )
  assert.deepEqual(
    parseBusinessRuleSearch(
      new URLSearchParams(
        'rule=wrong&ruleCategory=quantity&ruleCategory=quantity'
      )
    ),
    { category: '', query: '', rule: '' }
  )
})
