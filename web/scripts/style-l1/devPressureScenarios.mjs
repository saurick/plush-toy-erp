import { expect } from 'playwright/test'
import { createLinePressureScenario } from './lineEntryPerformance.mjs'
import { openTestingDetails, closeTestingDetails } from './devTestingDetailsActions.mjs'
import {
  DEV_PRESSURE_CHECKS,
  DEV_PRESSURE_FINGERPRINTS,
} from '../../src/dev-workbench/config/devPressure.mjs'

function pressureFixture() {
  const metrics = {
    requests: 100,
    successes: 100,
    failures: 0,
    successfulRps: 3.56,
    p95Ms: 549,
    p99Ms: 589,
  }
  const levels = ['ramp', 'capacity', 'recovery'].map((key) => ({
    key,
    concurrency: 4,
    elapsedMs: key === 'capacity' ? 600634 : 12000,
    targetDurationMs: key === 'capacity' ? 600000 : null,
    pacingMs: 1000,
    accepted: true,
    operations: metrics,
    rpc: { ...metrics, successfulRps: 6.41 },
    flows: {
      ...metrics,
      requests: 10,
      successes: 10,
      p95Ms: 2170,
      p99Ms: 2300,
    },
    completedBusinessFlows: 214,
    pagination: {
      pageSize: 500,
      totalRows: 762,
      fullPages: 1,
      tailRows: 262,
      minPageSamples: 50,
      accepted: true,
      full: { ...metrics, requests: 50, successes: 50 },
      tail: { ...metrics, requests: 50, successes: 50 },
    },
    methods: [
      { ...metrics, name: 'sales_order.list_sales_orders' },
      { ...metrics, name: 'sales_order.export_sales_orders' },
      {
        ...metrics,
        name: 'sales_order.finance_review_engineering_material_request',
      },
      { ...metrics, name: `sales_order.get_${'long_method_name_'.repeat(8)}` },
    ],
    limits: {
      p95Ms: 1000,
      p99Ms: 2000,
      minSuccessfulRps: 1,
      minMethodSamples: 5,
    },
  }))
  return {
    id: 'history-capacity',
    profile: 'capacity',
    comparisonKey: 'd'.repeat(64),
    dataset: {
      dataScale: 'volume',
      totalOrders: 762,
      working: {
        orders: 262,
        ordinaryOrders: 174,
        complexOrders: 88,
        orderItems: 878,
        demandSources: 17592,
      },
      history: {
        orders: 500,
        ordinaryOrders: 333,
        complexOrders: 167,
        orderItems: 1669,
        demandSources: 33396,
        purchaseOrders: 400,
        purchaseItems: 600,
        states: { PREVIEW: 100, SUBMITTED: 100, BOSS_APPROVED: 100, APPROVED: 200 },
      },
      reads: {
        target: {
          workflowTasks: 50000,
          productionFacts: 20000,
          financeFacts: 20000,
          attachments: 1000,
        },
        actual: {
          workflowTasks: 50000,
          productionFacts: 20000,
          financeFacts: 20000,
          attachments: 1000,
        },
      },
      complexity: {
        ordinary: { lines: 1, bomParts: 4, sources: 4 },
        complex: { lines: 8, bomParts: 24, sources: 192 },
      },
      storage: { databaseBytes: 345678901, businessTableBytes: 12345678 },
    },
    status: 'passed',
    freshness: 'changed',
    startedAt: '2026-10-02T10:00:00Z',
    completedAt: '2026-10-02T10:10:00Z',
    changed: ['build'],
    unknown: [],
    candidate: {
      commit: 'a'.repeat(40),
      treeState: 'dirty',
      migration: '20260927100348',
      binarySHA256: 'b'.repeat(64),
      fingerprints: Object.fromEntries(
        Object.keys(DEV_PRESSURE_FINGERPRINTS)
          .filter((key) => key !== 'commit')
          .map((key) => [key, 'b'.repeat(64)])
      ),
    },
    engineering: { passed: true, levels },
    reads: { passed: true, levels },
    failureStage: null,
    steps: [
      { key: 'build', passed: true, durationMs: 2000 },
      { key: 'engineering-pressure', passed: true, durationMs: 580000 },
      { key: 'cleanup', passed: true, durationMs: 18.6 },
    ],
    checks: {
      ...Object.fromEntries(
        Object.keys(DEV_PRESSURE_CHECKS).map((key) => [key, true])
      ),
      concurrency: 20,
    },
    database: {
      before: { inventoryTxns: 0 },
      after: { inventoryTxns: 0, purchaseOrders: 472 },
    },
    runtime: { maxHeapBytes: null },
    environment: {
      backend: { gomaxprocs: 4, maxOpenConnections: 20 },
      containers: [],
    },
  }
}

export function createDevPressureScenarios({
  assert,
  assertNoHorizontalOverflow,
}) {
  let mode = 'history'
  const writes = []
  const report = pressureFixture()
  const baseline = {
    ...report,
    id: 'history-baseline',
    dataScale: 'baseline',
    historyOrders: 20,
    main: report.engineering.levels[1],
  }
  const different = {
    ...baseline,
    id: 'different-host',
    comparisonKey: 'e'.repeat(64),
  }
  const envelope = (id) => ({
    kind: 'plush.dev-pressure-reports',
    reports: mode === 'empty' ? [] : mode === 'unlisted' ? [baseline, different] : [report, baseline, different],
    report: mode === 'empty' ? null : id === baseline.id ? baseline : mode === 'failed' ? {
      ...report,
      status: 'failed',
      failureStage: 'engineering-pressure',
      steps: report.steps.map((step) => step.key === 'engineering-pressure' ? { ...step, passed: false } : step),
      checks: { ...report.checks, databaseConsistency: false },
    } : mode === 'build-failure' ? {
      ...report,
      status: 'failed',
      failureStage: 'build',
      steps: report.steps.filter(({ key }) => key === 'cleanup'),
      engineering: null,
      reads: null,
    } : report,
    progress: null,
    invalidCount: 0,
  })
  const reply = (route, value, status = 200) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(value),
    })
  return [
    createLinePressureScenario(async (page) => {
      await page.route('**/__dev/api/qa/testing/pressure-reports*', (route) => reply(route, envelope('')))
    }),
    {
      name: 'dev-pressure-desktop',
      path: '/__dev/testing?view=pressure',
      viewport: { width: 1440, height: 900 },
      expectedConsoleErrorPatterns: [/console error.*status of 409.*pressure-reports/u],
      beforeNavigate: async (page) => {
        mode = 'history'
        writes.length = 0
        await page.route('**/__dev/api/**', (route) => {
          if (route.request().method() === 'GET') return route.fallback()
          writes.push(route.request().url())
          return reply(route, {}, 405)
        })
        await page.route('**/__dev/api/qa/testing/pressure-reports*', (route) => {
          const id = new URL(route.request().url()).searchParams.get('id')
          if (id === 'pending-run' || id === 'missing-run') return reply(route, {
            ...envelope(id),
            report: null,
            progress: id === 'pending-run' ? { phase: 'build', status: 'running', updatedAt: report.startedAt, completedSteps: [] } : null,
          })
          return mode === 'read-error' || (mode === 'selected-read-error' && id === baseline.id) ? reply(route, {}, 409) : reply(route, envelope(id))
        })
      },
      verify: async (page) => {
        const panel = page.locator('.erp-dev-pressure-panel')
        await panel
          .getByText('历史候选 · 工作区已变化', { exact: true })
          .waitFor()
        const originalViewport = page.viewportSize()
        const toolbar = panel.locator('.erp-dev-pressure-report-select')
        for (const width of [1024, 1280, 1920, 3840]) {
          await page.setViewportSize({ ...originalViewport, width })
          for (const name of ['性能明细', '对账与恢复', '报告环境与数据集', '档位、指标与维护规则']) {
            const action = toolbar.getByRole('button', { name, exact: true })
            await expect(action).toHaveClass(/erp-business-toolbar-button/u)
            await expect(action).not.toHaveClass(/ant-btn-link/u)
            assert(await action.evaluate((button) => {
              const style = getComputedStyle(button)
              return button.getBoundingClientRect().height === 36 && style.borderStyle !== 'none' && style.borderColor !== 'rgba(0, 0, 0, 0)' &&
                button.scrollWidth <= button.clientWidth + 1
            }), `${name} 应与按钮样例等高，边框可辨、文字完整`)
          }
          const selectors = panel.locator('.erp-dev-pressure-report-select .ant-select')
          assert.equal(await selectors.count(), 1)
          for (const selector of await selectors.all()) {
            const bounds = await selector.boundingBox()
            assert(bounds.width >= 240 && bounds.width <= 560, `报告选择框在 ${width}px 视口应有合理上限：${bounds.width}`)
          }
          if (width === 1280 || width === 1024) {
            await toolbar.getByLabel('执行与报告来源').waitFor()
            const [layout, firstResult, track] = await Promise.all([
              toolbar.boundingBox(),
              panel.getByRole('region', { name: '关键读数', exact: true }).boundingBox(),
              panel.getByRole('region', { name: '执行轨迹', exact: true }).boundingBox(),
            ])
            assert(firstResult.y - layout.y - layout.height <= 22, `压力关键结果紧随 ${width}px 工具栏`)
            assert(firstResult.y + firstResult.height <= track.y, '执行轨迹在本批关键读数之后')
          }
          await assertNoHorizontalOverflow(page, `压力报告 ${width}px`)
        }
        await page.setViewportSize(originalViewport)
        await panel.locator('.erp-dev-pressure-report-select .ant-select-clear').click()
        await panel.getByText('请选择运行报告', { exact: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('report'), '')
        assert.equal(await panel.locator('.erp-dev-pressure-metric').count(), 0)
        await page.reload()
        await panel.getByText('请选择运行报告', { exact: true }).waitFor()
        await panel.getByRole('combobox', { name: '选择运行报告' }).click()
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option').first().click()
        await panel.getByText('历史候选 · 工作区已变化', { exact: true }).waitFor()
        assert.equal(await panel.locator('[aria-label="压力测试关键结果"] .erp-dev-pressure-metric').count(), 4)
        const tabs = page.getByRole('tablist', { name: '执行与证据视图', exact: true })
        const track = panel.getByRole('list', { name: '本次压力测试已记录的阶段', exact: true })
        const build = track.getByRole('button', { name: /^构建候选/u })
        await build.press('Enter')
        assert.equal(new URL(page.url()).searchParams.get('pressurePhase'), 'build')
        assert.equal(await track.getByRole('button', { name: /资源清理/u }).count(), 0)
        await panel.getByText('18.6 毫秒', { exact: true }).waitFor()
        await tabs.evaluate((node) => { node.dataset.qaOriginalTabs = 'true' })
        const reportId = new URL(page.url()).searchParams.get('report')
        await panel.locator('.erp-dev-pressure-reading').first().click()
        const performance = await openTestingDetails(page, panel.getByRole('button', { name: '性能明细', exact: true }), '性能明细')
        await performance.getByRole('table', { name: '每方法延迟与样本' }).waitFor()
        await expect(performance.locator('.erp-dev-pressure-metric')).toHaveCount(4)
        await expect(build).toHaveAttribute('aria-pressed', 'true')
        await expect(panel.locator('[aria-label="压力测试关键结果"] .erp-dev-pressure-metric')).toHaveCount(4)
        const recoveryTrigger = panel.getByRole('button', { name: '对账与恢复', exact: true })
        const recovery = await openTestingDetails(page, recoveryTrigger, '对账与恢复')
        await recovery.getByRole('table', { name: '数据库前后对账' }).waitFor()
        await expect(performance).toBeHidden()
        await expect(page.getByRole('table', { name: '每方法延迟与样本' })).toHaveCount(0)
        assert.equal(new URL(page.url()).searchParams.get('report'), reportId)
        assert.equal(await tabs.getAttribute('data-qa-original-tabs'), 'true')
        await closeTestingDetails(page)
        await expect(recoveryTrigger).toBeFocused()
        await expect(build).toHaveAttribute('aria-pressed', 'true')
        await expect(panel.getByText('返回关键结果')).toHaveCount(0)
        const reportDetails = await openTestingDetails(page, panel.getByRole('button', { name: '报告环境与数据集', exact: true }), '压力测试报告详情')
        await reportDetails.getByText(/本次完整订单导出每次核对 762 张/u).waitFor()
        const paginationTable = reportDetails.getByRole('table', { name: '销售订单分页容量' })
        await paginationTable.getByRole('rowheader', { name: '整页（500 行）', exact: true }).waitFor()
        await paginationTable.getByRole('rowheader', { name: '末页（262 行）', exact: true }).waitFor()
        await reportDetails.getByText(/主段每页最少 50 次成功校验/u).waitFor()
        await reportDetails
          .getByRole('table', { name: '历史背景与当轮订单池' })
          .waitFor()
        await reportDetails
          .getByRole('combobox', { name: '比较基准报告' })
          .press('ArrowDown')
        await page
          .locator('.ant-select-dropdown:visible')
          .getByText('基础 · 容量 · history-baseline', { exact: true })
          .click()
        await reportDetails
          .getByRole('table', { name: '不同数据规模的 API 延迟变化' })
          .waitFor()
        await assertNoHorizontalOverflow(page, '压力报告长方法与规模比较')
        await reportDetails
          .getByRole('combobox', { name: '比较基准报告' })
          .press('ArrowDown')
        await page
          .locator('.ant-select-dropdown:visible')
          .getByText('基础 · 容量 · different-host', { exact: true })
          .click()
        await reportDetails
          .getByText('受测版本、负载或运行环境不同，不能归因于数据规模。', {
            exact: true,
          })
          .waitFor()
        assert.equal(
          await reportDetails
            .getByRole('table', { name: '不同数据规模的 API 延迟变化' })
            .count(),
          0
        )
        await assertNoHorizontalOverflow(page, '压力报告长方法与摘要')
        await closeTestingDetails(page)
        assert.equal(await panel.getByRole('button', { name: /^运行/u }).count(), 0)
        mode = 'selected-read-error'
        const reportPicker = panel.getByRole('combobox', { name: '选择运行报告' })
        const selectTrigger = toolbar.locator('.ant-select-selector')
        await selectTrigger.click()
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option').nth(1).click()
        await panel.getByText('压力报告读取失败', { exact: true }).waitFor()
        assert.equal(await reportPicker.isVisible(), true)
        assert.equal(await panel.locator('[aria-label="压力测试关键结果"]').count(), 0)
        assert.equal(new URL(page.url()).searchParams.get('report'), baseline.id)
        await selectTrigger.click()
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option').first().click()
        await panel.locator('[aria-label="压力测试关键结果"]').waitFor()
        mode = 'failed'
        await page.reload()
        await panel.getByRole('alert').filter({ hasText: '未通过' }).waitFor()
        await track.getByRole('button', { name: /业务负载与对账.*未通过/u }).waitFor()
        mode = 'build-failure'
        await page.reload()
        const stopped = panel.getByRole('list', { name: '构建失败后的执行范围' })
        await stopped.waitFor()
        assert.deepEqual(await stopped.getByRole('listitem').allTextContents(), ['构建候选未通过', '业务负载未采集', '业务对账未采集', '资源清理通过'])
        assert.equal(await track.count(), 0, '只有构建回执时不展示可交互的多阶段轨迹')
        await panel.getByText('所选报告没有业务负载主段读数。', { exact: true }).waitFor()
        assert.equal(await panel.locator('[aria-label="压力测试关键结果"]').count(), 0, '无主段读数不呈现空指标表')
        assert.equal(await panel.getByRole('button', { name: '明细录入压测' }).count(), 0)
        mode = 'read-error'
        await page.reload()
        await panel.getByText('压力报告读取失败', { exact: true }).waitFor()
        mode = 'history'
        await page.locator('.erp-dev-page-header__tools').getByRole('button', { name: '重新读取报告', exact: true }).click()
        await panel.getByText('历史候选 · 工作区已变化', { exact: true }).waitFor()
        mode = 'unlisted'
        await page.goto(new URL(`/__dev/testing?view=pressure&report=${report.id}`, page.url()).href)
        await toolbar.getByText('10 分钟容量', { exact: true }).waitFor()
        await toolbar.getByText('历史候选 · 工作区已变化', { exact: true }).waitFor()
        await expect(toolbar.locator('.ant-select-selection-item')).toContainText('容量')
        await toolbar.locator('.ant-select-clear').click()
        await panel.getByText('请选择运行报告', { exact: true }).waitFor()
        for (const [query, expected] of [
          ['bad.id', '报告链接无效'],
          ['history-capacity&report=history-baseline', '报告链接无效'],
          ['missing-run', '未找到指定的压力报告'],
          ['pending-run', '构建候选 · 最近记录为执行中'],
          ['other-run', '压力报告读取失败'],
        ]) {
          await page.goto(new URL(`/__dev/testing?view=pressure&report=${query}`, page.url()).href)
          await expect(panel).toContainText(expected)
          await expect(panel.locator('[aria-label="压力测试关键结果"]')).toHaveCount(0)
          await expect(reportPicker).toBeVisible()
          await expect(toolbar).not.toContainText('历史候选 · 工作区已变化')
        }
        mode = 'empty'
        await page.goto(new URL('/__dev/testing?view=pressure', page.url()).href)
        await panel.getByText('暂无压力报告', { exact: true }).waitFor()
        assert.equal(await panel.getByRole('combobox', { name: '选择运行报告' }).count(), 0)
        assert.deepEqual(writes, [], '压力报告只读')
      },
    },
  ]
}
