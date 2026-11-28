import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isDevTestingBrowserCiResult,
  resolveDevTestingView,
} from './devTesting.mjs'
import {
  describeTestingCoverage,
  TESTING_CI_RESULT_LINK,
  TESTING_OVERVIEW_PRIMARY,
} from './devTestingOverview.mjs'
import { DEV_TESTING_ROUTE } from './devRoutes.mjs'

test('coverage summary distinguishes freshness, a failed read and no receipt', () => {
  const report = { generatedAt: '2026-11-28T00:00:00Z', gates: [{ status: 'failed' }] }
  const history = { status: 'snapshot', report }
  assert.equal(describeTestingCoverage(null, null, true).source, null)
  assert.equal(describeTestingCoverage({ status: 'current', report }, history, false).label, '覆盖报告匹配当前源码')
  assert.equal(describeTestingCoverage({ status: 'current', report }, history, false).source, 'workspace')
  assert.equal(describeTestingCoverage({ status: 'stale', report }, null, false).label, '仅有历史覆盖报告')
  assert.equal(describeTestingCoverage({ status: 'missing' }, history, false).generatedAt, report.generatedAt)
  assert.equal(describeTestingCoverage({ status: 'missing' }, history, false).source, 'snapshot')
  assert.deepEqual(describeTestingCoverage({ status: 'current', report: {} }, null, false), { source: null })
  assert.equal(describeTestingCoverage({ status: 'failed' }, history, false).label, '工作区报告读取失败')
  assert.equal(describeTestingCoverage({ status: 'missing' }, { status: 'failed' }, false).label, '历史覆盖报告读取失败')
})

test('overview preserves the four frequent entry points and the current CI receipt', () => {
  assert.deepEqual(TESTING_OVERVIEW_PRIMARY.map(({ label }) => label), ['质量门禁', '测试用例', '测试数据', '工具与框架'])
  assert.equal(TESTING_CI_RESULT_LINK.to, `${DEV_TESTING_ROUTE}?view=ci`)
  assert.equal(resolveDevTestingView(new URLSearchParams({ view: 'test-sources' })), 'test-sources')
})

test('CI browser links also open saved bookmarks and preserve explicit isolated reports', () => {
  for (const [search, hash] of [
    ['view=ci&job=browser', ''],
    ['view=coverage&coverage=acceptance&acceptanceItem=browser', ''],
    ['view=coverage&coverage=acceptance', '#coverage-browser'],
  ]) {
    const params = new URLSearchParams(search)
    assert.equal(resolveDevTestingView(params, hash), 'ci')
    assert.equal(isDevTestingBrowserCiResult(params, hash), true)
  }
  for (const [search, expected] of [
    ['view=coverage&coverage=acceptance&acceptanceItem=browser&reportSource=snapshot', 'coverage'],
    ['view=coverage&coverage=acceptance&acceptanceItem=postgres', 'coverage'],
    ['view=ci', 'ci'],
    ['view=server', 'server'],
  ]) {
    const params = new URLSearchParams(search)
    assert.equal(resolveDevTestingView(params), expected)
    assert.equal(isDevTestingBrowserCiResult(params), false)
  }
})
