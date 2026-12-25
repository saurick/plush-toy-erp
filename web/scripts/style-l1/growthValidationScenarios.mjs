import { businessRuleTests, businessTestKey } from '../../../scripts/qa/lib/business-rule-catalog.mjs'
import { openTestingGuide, testingGuideTab } from './devTestingOverviewAssertions.mjs'

export function createGrowthValidationScenarios({ assert, path, outputDir }) {
  return [{
    name: 'dev-growth-correctness-evidence',
    path: '/__dev/testing',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: async (page) => {
      await page.route('**/__dev/api/qa/coverage{,/snapshot}', (route) => route.fulfill({ json: {
        status: 'missing', message: '当前样例没有覆盖报告',
      } }))
      await page.route('**/__dev/api/qa/quality-gates/integration-evidence', (route) => route.fulfill({ json: {
        kind: 'plush.integration-evidence',
        current: false,
        scenarios: [],
        run: null,
        ruleTests: businessRuleTests('postgres').map((test) => ({ id: businessTestKey(test), status: 'missing' })),
      } }))
    },
    verify: async (page) => {
      const strategyPath = 'docs/engineering/testing/自动化测试策略.md'
      const strategyHeading = '关键规则与发布门禁 / Business Correctness'
      const guideUrl = new URL('/__dev/docs', page.url())
      guideUrl.searchParams.set('path', strategyPath)
      guideUrl.hash = '#business-correctness'
      // First load of the lazy Markdown viewer can trigger Vite's dev dependency reload.
      const warmup = await page.context().newPage()
      try {
        await warmup.goto(guideUrl.href)
        await warmup.getByRole('heading', { name: strategyHeading, exact: true }).waitFor()
      } finally {
        await warmup.close()
      }
      await page.reload()
      await openTestingGuide(page)
      await testingGuideTab(page, '增长验证').click()
      await page.getByRole('button', { name: '事务一致性', exact: true }).click()
      await page.getByRole('button', { name: /回滚事务/u }).click()
      await page.getByText(/核对单据、余额与流水/u).waitFor()
      assert.equal(await page.locator('details.erp-dev-test-source').count(), 0)
      const table = page.getByRole('table', { name: '增长、并发与事务验证', exact: true })
      await table.waitFor()
      for (const label of ['功能可扩展性', '数据与负载可伸缩性', '并发正确性', '事务一致性', '性能、资源与恢复']) {
        assert.equal(await table.getByRole('rowheader', { name: label, exact: true }).count(), 1)
      }
      await page.getByRole('tab', { name: '本次验证', exact: true }).click()
      await page.getByRole('navigation', { name: '开发页面导航' }).getByRole('link', { name: '用例与覆盖', exact: true }).click()
      await page.waitForURL((url) => url.pathname === '/__dev/testing' &&
        url.searchParams.get('view') === 'coverage' && url.searchParams.get('coverage') === 'rules')
      const rules = page.getByRole('region', { name: '关键规则与发布门禁', exact: true })
      const search = rules.getByRole('textbox', { name: '搜索关键规则', exact: true })
      await search.fill('销售导出')
      await search.press('Enter')
      await rules.getByText('销售导出快照与完整结果', { exact: true }).waitFor()
      const row = rules.getByRole('row').filter({ hasText: '销售导出预算、准入与取消释放' })
      // Static registration never supplies execution evidence.
      assert.equal(await rules.getByText('用例通过', { exact: true }).count(), 0)
      assert.equal(await rules.getByText('销售导出预算、准入与取消释放', { exact: true }).count(), 1)
      assert.deepEqual(await rules.getByRole('columnheader').allTextContents(), ['', '关键规则', '专项', '用例与执行结果', '证据有效性'], '单选列后依次显示规则、专项、执行结果和证据有效性')
      assert.equal(await row.getByRole('radio', { name: '选择销售导出预算、准入与取消释放', exact: true }).count(), 1)
      assert.equal(await rules.locator('.app-pagination .ant-select-selection-item').innerText(), '50 条/页', '筛选到单页仍可调整条数')
      assert.equal(await rules.getByRole('heading', { name: '测试结构与文件目录' }).count(), 0)
      await row.getByRole('button', { name: '查看销售导出预算、准入与取消释放的测试与门禁', exact: true }).click()
      const detail = page.getByRole('table', { name: '销售导出预算、准入与取消释放具名用例', exact: true })
      assert.equal(await detail.isVisible(), false)
      await page.locator('.erp-dev-business-rules__tests > h3').waitFor()
      await detail.waitFor()
      assert.equal(await detail.getByRole('rowheader').count(), 5, '保留五个关联的具名检查')
      assert.equal((await detail.getByRole('rowheader').allTextContents()).every((name) => name.startsWith('Test')), true)
      assert.equal(await detail.getByRole('cell', { name: '无结果', exact: true }).count(), 5)
      assert.equal(await detail.getByRole('cell', { name: '缺证', exact: true }).count(), 5)
      const selected = page.locator('.erp-dev-business-rules__detail:visible')
      assert.equal(await selected.getByRole('heading', { name: '用例源码位置' }).count(), 0)
      const ruleLink = selected.getByRole('link', { name: '查看关键规则与发布门禁', exact: true })
      const [docs] = await Promise.all([page.waitForEvent('popup'), ruleLink.click()])
      try {
        await docs.getByRole('heading', { name: strategyHeading, exact: true }).waitFor()
        const docsURL = new URL(docs.url())
        assert.equal(docsURL.searchParams.get('path'), strategyPath)
        assert.equal(docsURL.hash, '#business-correctness')
      } finally {
        await docs.close()
      }
      assert.equal(await detail.isVisible(), true, '打开规则文档后仍保留原用例')
      await selected.getByRole('region', { name: '有界读取与完整快照画布', exact: true }).locator('svg').waitFor()
      await page.screenshot({ path: path.join(outputDir, 'growth-correctness-rules-4k.png') })
      const toggle = row.getByRole('button', { name: '查看销售导出预算、准入与取消释放的测试与门禁', exact: true })
      const dialog = page.getByRole('dialog', { name: '业务规则与验证门禁' })
      if (await dialog.isVisible()) await dialog.locator('.app-panel-close').click()
      else await rules.getByRole('button', { name: '返回规则清单', exact: true }).click()
      await detail.waitFor({ state: 'hidden' })
      assert.equal(await search.isVisible(), true, '返回详情后仍在原搜索结果中')
      await search.fill('不存在的规则xyz')
      await search.press('Enter')
      await rules.getByText('没有匹配的关键规则', { exact: true }).waitFor()
      await search.fill('销售导出')
      await search.press('Enter')
      await toggle.click()
      await page.locator('.erp-dev-business-rules__tests > h3').waitFor()
      await detail.waitFor()
      assert.equal(await rules.getByRole('button', { name: '查看销售导出快照与完整结果的测试与门禁', exact: true }).isVisible(), true, '重新查看时同类规则仍可直接选择')
    },
  }]
}
