import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

async function setup(t) {
  const view = await createReactTestHarness(t)
  const { ServerCiEvidencePanel } = await import('./ServerCiEvidencePanel.jsx')
  const evidence = {
    status: 'missing',
    gitSha: 'a'.repeat(40),
    pipeline: null,
    reports: null,
    jobs: [],
    jobGuides: [],
    historyStatus: 'available',
    history: [{ id: 7, gitSha: 'b'.repeat(40), result: 'success', url: 'https://example.test/pipelines/7' }],
  }
  return {
    ...view,
    evidence,
    show: (props = {}) => view.render(createElement(ServerCiEvidencePanel, {
      summary: { repository: { commit: evidence.gitSha }, serverEvidence: evidence },
      ...props,
    })),
  }
}

test('CI without a pipeline keeps history available and distinguishes missing from unreadable evidence', async (t) => {
  const ui = await setup(t)
  await ui.show()
  assert.match(ui.container.querySelector('[role="status"]').textContent, /当前提交尚无 CI/u)
  assert.equal(Boolean(ui.container.querySelector('[aria-label="GitLab 测试报告摘要"]')), false)
  assert.equal(Boolean(ui.container.querySelector('[aria-label="GitLab 覆盖率摘要"]')), false)
  assert.equal(ui.container.querySelector('a[href="https://example.test/pipelines/7"]').target, '_blank')
  assert.equal(ui.container.querySelector('details'), null)

  await ui.show({ showEmptyState: false, inlineHistory: true })
  assert.equal(Boolean(ui.container.querySelector('[role="status"]')), false)
  assert.match(ui.container.querySelector('table tbody').textContent, /#7.*bbbbbbbbbbbb.*成功/u)

  ui.evidence.history = []
  await ui.show({ showEmptyState: false, inlineHistory: true })
  assert.match(ui.container.textContent, /暂无历史流水线/u)
  ui.evidence.status = 'unavailable'
  ui.evidence.historyStatus = 'unavailable'
  await ui.show({ showEmptyState: false, inlineHistory: true })
  assert.match(ui.container.querySelector('[role="status"]').textContent, /历史列表暂时读取失败/u)
  assert.doesNotMatch(ui.container.textContent, /暂无历史流水线|当前提交尚无 CI|尚无原生测试报告/u)
})

test('CI pipeline details preserve report failures, results and links through running and completed states', async (t) => {
  const ui = await setup(t)
  Object.assign(ui.evidence, {
    status: 'running',
    pipeline: { id: 8, status: 'in_progress', durationMs: 8000, url: 'https://example.test/pipelines/8' },
    reports: { status: 'unavailable' },
  })
  await ui.show()
  assert.match(ui.container.textContent, /CI 运行中/u)
  assert.match(ui.container.textContent, /测试报告暂时读取失败/u)
  assert.match(ui.container.textContent, /覆盖率读取失败，暂不能判断是否有报告/u)
  assert.doesNotMatch(ui.container.textContent, /结束时间|尚未完成|尚无覆盖率报告/u)

  ui.evidence.status = 'failed'
  ui.evidence.pipeline.status = 'completed'
  ui.evidence.reports = {
    status: 'available',
    tests: { count: 3, success: 1, failed: 1, error: 1, skipped: 0 },
    testsUrl: 'https://example.test/pipelines/8/tests',
    coverage: [{ job: 'quality_web_checks', percent: 75, url: 'https://example.test/jobs/9', artifactUrl: 'https://example.test/jobs/9/artifacts' }],
  }
  await ui.show()
  assert.match(ui.container.textContent, /CI 未通过/u)
  assert.match(ui.container.textContent, /结束时间未记录/u)
  assert.match(ui.container.textContent, /测试 3 项 · 成功 1 · 失败 2 · 跳过 0/u)
  assert.match(ui.container.textContent, /Web 行覆盖 75%/u)
  assert.ok(ui.container.querySelector('a[href="https://example.test/pipelines/8/tests"]'))
  assert.ok(ui.container.querySelector('a[href="https://example.test/jobs/9/artifacts"]'))

  ui.evidence.pipeline.finishedAt = '2026-10-25T00:00:00Z'
  await ui.show()
  assert.doesNotMatch(ui.container.textContent, /结束时间未记录/u)
  assert.match(ui.container.textContent, /2026\/10\/25|2026-10-25/u)
})

test('focused browser CI shows current pipeline jobs, links and explicit no-job states', async (t) => {
  const ui = await setup(t)
  const props = { section: 'browser', browserSearch: { value: '', onChange: () => {} } }
  await ui.show(props)
  assert.match(ui.container.textContent, /当前提交.*aaaaaaaaaaaa.*当前提交尚无 CI/u)
  assert.equal(Boolean(ui.container.querySelector('[aria-label="GitLab 测试报告摘要"]')), false)

  Object.assign(ui.evidence, {
    status: 'running',
    pipeline: { id: 8, status: 'in_progress', url: 'https://example.test/pipelines/8' },
    jobs: [],
  })
  await ui.show(props)
  assert.match(ui.container.textContent, /流水线进行中，浏览器回归作业尚未出现/u)
  assert.equal(ui.container.querySelector('[role="searchbox"]'), null)

  ui.evidence.jobs = [
    { id: 11, name: 'quality_browser 1/2', group: 'browser', role: 'execution', status: 'completed', conclusion: 'failure', url: 'https://example.test/jobs/11' },
    { id: 12, name: 'quality_browser 2/2', group: 'browser', role: 'aggregate', status: 'pending', conclusion: '', url: 'https://example.test/jobs/12' },
    { id: 13, name: 'quality_web', group: 'web', role: 'aggregate', status: 'completed', conclusion: 'success', url: 'https://example.test/jobs/13' },
  ]
  await ui.show(props)
  const jobs = ui.container.querySelector('h3').closest('section')
  const cells = Array.from(jobs.querySelectorAll('tbody tr'), (row) => Array.from(row.cells, ({ textContent }) => textContent))
  assert.deepEqual(cells.map((row) => row.slice(0, 3)), [
    ['quality_browser 1/2', '浏览器 · 执行', '失败'],
    ['quality_browser 2/2', '浏览器 · 汇总', '等待运行'],
  ])
  assert.deepEqual(Array.from(jobs.querySelectorAll('a'), ({ href }) => href), ['https://example.test/jobs/11', 'https://example.test/jobs/12'])
  assert.equal(Boolean(ui.container.querySelector('[aria-label="GitLab 测试报告摘要"]')), false)

  await ui.show({ ...props, stale: true, browserSearch: { ...props.browserSearch, value: '上次：等待运行' } })
  assert.deepEqual(Array.from(jobs.querySelectorAll('a'), ({ href }) => href), ['https://example.test/jobs/12'])
  await ui.show({ ...props, browserSearch: { ...props.browserSearch, value: 'quality_web' } })
  assert.match(jobs.textContent, /没有匹配的浏览器作业/u)

  ui.evidence.status = 'docs_passed'
  ui.evidence.pipeline.status = 'completed'
  ui.evidence.jobs = []
  await ui.show(props)
  assert.match(ui.container.textContent, /文档检查通过.*本次仅运行文档检查/u)
  assert.equal(ui.container.querySelector('[role="searchbox"]'), null)
  assert.equal(Boolean(ui.container.querySelector('[aria-label="GitLab 覆盖率摘要"]')), false)
})
