import { expect } from 'playwright/test'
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
      const expectStrategyHeading = async (reader) => {
        const heading = reader.locator('.erp-dev-docs-markdown h2[data-current-section-title="true"]')
        await expect(heading).toBeVisible()
        await expect(heading).toHaveText('关键规则与发布门禁 / Business Correctness')
      }
      const guideUrl = new URL('/__dev/docs', page.url())
      guideUrl.searchParams.set('path', strategyPath)
      guideUrl.hash = '#business-correctness'
      // First load of the lazy Markdown viewer can trigger Vite's dev dependency reload.
      const warmup = await page.context().newPage()
      try {
        await warmup.goto(guideUrl.href)
        await expectStrategyHeading(warmup)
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
      await page.getByRole('tab', { name: '业务用例', exact: true }).click()
      const rules = page.getByRole('region', { name: '关键规则与发布门禁', exact: true })
      const search = rules.getByRole('textbox', { name: '搜索关键规则', exact: true })
      await search.fill('销售导出')
      await search.press('Enter')
      await page.waitForURL((url) => url.searchParams.get('ruleQuery') === '销售导出')
      const snapshot = rules.getByRole('row').filter({ hasText: '销售导出快照与完整结果' })
      const row = rules.getByRole('row').filter({ hasText: '销售导出预算、准入与取消释放' })
      await expect(snapshot).toBeVisible()
      await expect(row).toBeVisible()
      await expect(rules).toHaveAttribute('aria-busy', 'false')
      await expect(rules.getByRole('columnheader')).toHaveText(['关键规则', '专项', '用例与执行结果', '证据有效性'])
      await expect(rules.getByRole('row').getByRole('radio')).toHaveCount(0)
      await expect(row).toHaveAttribute('tabindex', '0')
      await expect(row).toHaveAttribute('aria-haspopup', 'dialog')
      await expect(row).toContainText('无结果 5')
      await expect(row).toContainText('缺证 5')
      await expect(snapshot).toContainText('无结果 1')
      await expect(snapshot).toContainText('缺证 1')
      await expect(rules.locator('.app-pagination .ant-select-selection-item')).toHaveText('50 条/页')
      await expect(rules.getByRole('heading', { name: '测试结构与文件目录' })).toHaveCount(0)
      const dialog = page.getByRole('dialog', { name: '业务规则与验证门禁', exact: true })
      const selected = dialog.getByRole('region', { name: '销售导出预算、准入与取消释放详情', exact: true })
      const detail = selected.getByRole('table', { name: '销售导出预算、准入与取消释放具名用例', exact: true })
      await expect(detail).toBeHidden()
      await row.press('Enter')
      await expect(detail).toBeVisible()
      await expect(detail.getByRole('rowheader')).toHaveCount(5)
      assert.equal((await detail.getByRole('rowheader').allTextContents()).every((name) => name.startsWith('Test')), true)
      await expect(detail.getByRole('cell', { name: '无结果', exact: true })).toHaveCount(5)
      await expect(detail.getByRole('cell', { name: '缺证', exact: true })).toHaveCount(5)
      await expect(selected.getByRole('heading', { name: '用例源码位置' })).toHaveCount(0)
      const selectedUrl = page.url()
      await selected.getByRole('link', { name: '查看关键规则与发布门禁', exact: true }).click()
      await expectStrategyHeading(page)
      const docsURL = new URL(page.url())
      assert.equal(docsURL.pathname, '/__dev/docs')
      assert.equal(docsURL.searchParams.get('path'), strategyPath)
      assert.equal(docsURL.hash, '#business-correctness')
      await page.goBack()
      await expect(page).toHaveURL(selectedUrl)
      await expect(detail).toBeVisible()
      await selected.getByText('规则图', { exact: true }).click()
      await expect(detail).toBeHidden()
      await selected.getByRole('region', { name: '有界读取与完整快照画布', exact: true }).locator('svg').waitFor()
      await page.screenshot({ path: path.join(outputDir, 'growth-correctness-rules-4k.png') })
      await selected.getByText('具名用例', { exact: true }).filter({ visible: true }).click()
      await expect(detail).toBeVisible()
      await dialog.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(search).toHaveValue('销售导出')
      await search.fill('不存在的规则xyz')
      await search.press('Enter')
      await rules.getByText('没有匹配的关键规则', { exact: true }).waitFor()
      await search.fill('销售导出')
      await search.press('Enter')
      await row.click()
      await expect(detail).toBeVisible()
      await snapshot.click()
      await expect(dialog.getByRole('table', { name: '销售导出快照与完整结果具名用例', exact: true })).toBeVisible()
      await expect(detail).toBeHidden()
    },
  }]
}
