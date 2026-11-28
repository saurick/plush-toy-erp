export function createDevTestingGuideScenarios({ assert, assertNoHorizontalOverflow }) {
  const writes = new WeakMap()
  return [{
    name: 'dev-testing-guide-minimal-desktop-light',
    path: '/__dev/testing?view=guide&customer=yoyoosun',
    viewport: { width: 1280, height: 720 },
    beforeNavigate: async (page) => {
      writes.set(page, [])
      await page.route('**/__dev/api/**', (route) => {
        if (route.request().method() === 'GET') return route.fallback()
        writes.get(page).push(route.request().url())
        return route.fulfill({ status: 409, json: {} })
      })
    },
    verify: async (page) => {
      const directory = page.getByRole('navigation', { name: '测试指引目录', exact: true })
      await directory.waitFor()
      assert.deepEqual(await directory.getByRole('button').allTextContents(), [
        '测试方式', '工具与框架', '真机回归', '增长验证', '验证范围', '常用命令', '专项命令',
      ])
      await directory.getByRole('button', { name: '测试方式', exact: true }).click()
      const methods = page.getByRole('table', { name: '自动化测试方式', exact: true })
      await methods.getByRole('columnheader', { name: '结果边界', exact: true }).waitFor()
      assert.equal(await directory.getByRole('button', { name: '测试方式' }).getAttribute('aria-pressed'), 'true')
      await page.reload()
      await methods.getByRole('columnheader', { name: '当前入口', exact: true }).waitFor()
      assert.equal(new URL(page.url()).searchParams.get('guide'), 'methods')

      await directory.getByRole('button', { name: '工具与框架', exact: true }).click()
      const tools = page.getByRole('table', { name: '工具与证据对照', exact: true })
      await tools.getByRole('cell', { name: 'Playwright、项目 Style L1' }).waitFor()
      await page.setViewportSize({ width: 390, height: 844 })
      await assertNoHorizontalOverflow(page, '工具与证据窄屏')
      await page.setViewportSize({ width: 1280, height: 720 })

      for (const [label, path, heading] of [
        ['常用命令', 'docs/product/自动化测试策略.md', '日常入口'],
        ['专项命令', 'scripts/qa/README.md', '常用入口'],
      ]) {
        await directory.getByRole('button', { name: label, exact: true }).click()
        await page.waitForURL((url) => url.pathname === '/__dev/docs'
          && url.searchParams.get('path') === path && decodeURIComponent(url.hash) === `#${heading}`)
        await page.getByRole('heading', { name: heading, exact: true }).waitFor()
        await page.goBack()
        await tools.waitFor()
        assert.equal(new URL(page.url()).searchParams.get('guide'), 'tools')
      }
      await assertNoHorizontalOverflow(page, '测试指引目录与资料恢复')
      await page.goto(new URL('/__dev/testing?view=tiers', page.url()).href)
      await page.getByRole('heading', { name: '本轮验证', exact: true }).waitFor()
      await page.getByRole('region', { name: '本轮验证固定动作', exact: true })
        .getByRole('button', { name: '生成本轮验证计划', exact: true }).waitFor()
      assert.deepEqual(writes.get(page), [], '查看和返回不运行检查')
    },
  }]
}
