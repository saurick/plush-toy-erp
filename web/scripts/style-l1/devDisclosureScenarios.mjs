import fs from 'node:fs/promises'
import { installPermissionRelationshipMock } from './permissionRelationshipScenarios.mjs'
import { createDataPreparationBrowserFixture, installDataPreparationBrowserRoutes } from './devDataPreparationScenarios.mjs'

export function createDevDisclosureScenarios({ assert, assertNoHorizontalOverflow, outputDir, path }) {
  return [{
    name: 'dev-disclosure-desktop-light',
    path: '/__dev/testing?view=coverage&coverage=gates&reportSource=snapshot',
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 2,
    beforeNavigate: async (page) => {
      await installPermissionRelationshipMock(page)
      await installDataPreparationBrowserRoutes(page, createDataPreparationBrowserFixture({ fullAcceptanceHistory: true }))
      const report = {
        schemaVersion: 'plush-test-coverage-report/v1',
        snapshot: { kind: 'isolated' },
        generatedAt: '2026-10-23T00:00:00Z',
        repository: { commit: 'a'.repeat(40), fingerprint: 'b'.repeat(64), dirty: false },
        gates: [{
          key: 'T0',
          label: '现场与静态',
          status: 'passed',
          total: 1,
          executed: 1,
          passed: 1,
          failed: 0,
          evidence: [`output/qa/${'long-evidence-path-'.repeat(12)}report.json`],
          note: '已执行项目全部通过，且无失败、跳过或阻塞。' }],
      }
      await page.route('**/__dev/api/qa/coverage', (route) => route.fulfill({ json: { status: 'missing' } }))
      await page.route('**/__dev/api/qa/coverage/snapshot', (route) => route.fulfill({ json: { status: 'snapshot', report } }))
    },
    verify: async (page) => {
      const measurements = []
      const routes = [
        '/__dev/testing?view=coverage&coverage=gates&reportSource=snapshot',
        '/__dev/testing?view=guide&guide=presets',
        '/__dev/testing?view=full-acceptance',
        '/__dev/permission-relationships',
        '/__dev/flow-explorer',
        '/__dev/docs',
        '/__dev/project-skills',
        '/__dev/customer-config?view=import&action=release',
        '/__dev/drill-recovery?view=security',
      ]
      for (const route of routes) {
        console.log(`[disclosure] ${route}`)
        await page.goto(new URL(route, page.url()).href)
        await page.locator('.erp-dev-workspace-page > .erp-dev-page-header h1').waitFor()
        if (route.includes('coverage=gates')) await page.getByText('现场与静态', { exact: true }).first().waitFor()
        if (route.includes('/flow-explorer')) await page.locator('[data-stage-card]').first().click()
        assert.equal(await page.locator('details, summary').count(), 0, `${route}正文直接显示`)
        const headings = await page.locator('main :is(h2, h3):visible').allTextContents()
        measurements.push({ route, headings: headings.map((title) => title.trim()).filter(Boolean) })
        await assertNoHorizontalOverflow(page, route)
      }
      await page.setViewportSize({ width: 1024, height: 900 })
      await page.goto(new URL(routes[0], page.url()).href)
      await page.getByText('现场与静态', { exact: true }).first().waitFor()
      await assertNoHorizontalOverflow(page, '长证据所在页面')
      await page.setViewportSize({ width: 1920, height: 1080 })
      await page.screenshot({ path: path.join(outputDir, 'dev-reading-sections.png') })
      await fs.writeFile(path.join(outputDir, 'dev-disclosure-measurements.json'), JSON.stringify(measurements, null, 2))
      assert(measurements.length >= routes.length, '各入口均已读取')
    },
  }]
}
