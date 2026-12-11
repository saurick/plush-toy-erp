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
          return mode === 'read-error' || (mode === 'selected-read-error' && id === baseline.id) ? reply(route, {}, 409) : reply(route, envelope(id))
        })
      },
      verify: async (page) => {
        const panel = page.locator('.erp-dev-pressure-panel')
        await panel
          .getByText('历史候选 · 源码已变化', { exact: true })
          .waitFor()
        const originalViewport = page.viewportSize()
        const toolbar = panel.locator('.erp-dev-pressure-report-select')
        for (const width of [1024, 1280, 1920, 3840]) {
          await page.setViewportSize({ ...originalViewport, width })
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
        await panel.getByText('历史候选 · 源码已变化', { exact: true }).waitFor()
        assert.equal(await panel.getByRole('table', { name: '压力测试关键结果', exact: true }).locator('tbody tr').count(), 4)
        const tabs = page.getByRole('tablist', { name: '压力报告内容', exact: true })
        const track = panel.getByRole('list', { name: '本次压力测试已记录的阶段', exact: true })
        const build = track.getByRole('button', { name: /^构建候选/u })
        await build.press('Enter')
        assert.equal(new URL(page.url()).searchParams.get('pressurePhase'), 'build')
        assert.equal(await track.getByRole('button', { name: /资源清理/u }).count(), 0)
        await panel.getByText('18.6 毫秒', { exact: true }).waitFor()
        await tabs.evaluate((node) => { node.dataset.qaOriginalTabs = 'true' })
        const reportId = new URL(page.url()).searchParams.get('report')
        await tabs.getByRole('tab', { name: '性能读数', exact: true }).click()
        await panel.getByRole('table', { name: '每方法延迟与样本' }).waitFor()
        assert.equal(await panel.locator('.erp-dev-pressure-metric').count(), 4)
        await tabs.getByRole('tab', { name: '对账与恢复', exact: true }).click()
        await panel.getByRole('table', { name: '数据库前后对账' }).waitFor()
        assert.equal(await panel.getByRole('table', { name: '每方法延迟与样本' }).count(), 0)
        assert.equal(new URL(page.url()).searchParams.get('report'), reportId)
        assert.equal(await tabs.getAttribute('data-qa-original-tabs'), 'true')
        await tabs.getByRole('tab', { name: '关键结果', exact: true }).click()
        await build.waitFor()
        assert.equal(await build.getAttribute('aria-pressed'), 'true')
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
          .getByText('源码、负载或运行环境不同，不能归因于数据规模。', {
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
        assert.equal(await panel.getByRole('table', { name: '压力测试关键结果' }).count(), 0)
        assert.equal(new URL(page.url()).searchParams.get('report'), baseline.id)
        await selectTrigger.click()
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option').first().click()
        await panel.getByRole('table', { name: '压力测试关键结果' }).waitFor()
        mode = 'failed'
        await page.reload()
        await panel.getByText('该次压力测试未形成完整通过证据', { exact: true }).waitFor()
        await track.getByRole('button', { name: /业务负载与对账.*未通过/u }).waitFor()
        mode = 'build-failure'
        await page.reload()
        await track.getByRole('button', { name: /构建候选.*未通过/u }).waitFor()
        assert.equal(await track.getByRole('button').count(), 1)
        await panel.getByText('所选报告没有业务负载主段读数。', { exact: true }).waitFor()
        assert.equal(await panel.getByRole('table', { name: '压力测试关键结果' }).getByRole('cell', { name: /^—/u }).count(), 4)
        mode = 'read-error'
        await page.reload()
        await panel.getByText('压力报告读取失败', { exact: true }).waitFor()
        mode = 'history'
        await panel.getByRole('button', { name: '重新读取报告', exact: true }).click()
        await panel.getByText('历史候选 · 源码已变化', { exact: true }).waitFor()
        mode = 'unlisted'
        await page.goto(new URL(`/__dev/testing?view=pressure&report=${report.id}`, page.url()).href)
        await toolbar.getByText('10 分钟容量', { exact: true }).waitFor()
        await toolbar.getByText('历史候选 · 源码已变化', { exact: true }).waitFor()
        mode = 'empty'
        await page.goto(new URL('/__dev/testing?view=pressure', page.url()).href)
        await panel.getByText('暂无压力报告', { exact: true }).waitFor()
        assert.equal(await panel.getByRole('combobox', { name: '选择运行报告' }).count(), 0)
        assert.deepEqual(writes, [], '压力报告只读')
      },
    },
  ]
}
