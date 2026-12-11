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
      const directory = page.getByRole('tablist', { name: '测试指引内容', exact: true })
      const header = page.locator('header.erp-dev-testing-header')
      const body = page.getByRole('main')
      const toolbar = body.locator('.erp-dev-testing-report-toolbar')
      const docs = toolbar.getByRole('button', { name: '范围与命令', exact: true })
      const menu = page.getByRole('menu')
      const project = body.getByRole('tabpanel', { name: '全项目测试流程', exact: true })
      const flow = page.getByRole('region', { name: '全项目测试流程', exact: true })
      const search = flow.getByRole('textbox', { name: '搜索项目测试流程', exact: true })
      await directory.waitFor()
      assert.deepEqual(await directory.getByRole('tab').allTextContents(), ['全项目测试流程', '链路覆盖与待复验', '测试方式', '工具与框架', '真机回归', '增长验证'])
      assert.equal(await body.getByRole('tablist').count(), 1)
      assert.equal(await header.getByRole('link', { name: '返回验证总览', exact: true }).getAttribute('href'), '/__dev/quality')
      await search.waitFor()
      await flow.and(page.locator('[aria-busy="false"]')).waitFor()
      assert.equal(await directory.getByRole('tab', { name: '全项目测试流程' }).getAttribute('aria-selected'), 'true')
      assert.equal(await flow.getByRole('heading', { name: '全项目测试流程', exact: true }).count(), 0)
      for (const width of [1280, 1024]) {
        await page.setViewportSize({ width, height: 720 })
        const [headerBox, toolbarBox, docsBox, projectBox, searchBox] = await Promise.all([
          header.boundingBox(), toolbar.boundingBox(), docs.boundingBox(), project.boundingBox(), search.boundingBox(),
        ])
        assert(docsBox.y >= toolbarBox.y && docsBox.y + docsBox.height <= toolbarBox.y + toolbarBox.height,
          `${width}px 下资料入口与指引目录共用工具栏`)
        assert(toolbarBox.y - headerBox.y - headerBox.height <= 24, `${width}px 下指引工具栏紧跟共享页头`)
        assert(searchBox.y - projectBox.y <= 16, `${width}px 下流程搜索直接出现在内容面顶部`)
        await assertNoHorizontalOverflow(page, `测试指引首屏 ${width}px`)
      }
      await directory.getByRole('tab', { name: '测试方式', exact: true }).click()
      const methods = page.getByRole('table', { name: '自动化测试方式', exact: true })
      await methods.waitFor()
      assert.equal(await directory.getByRole('tab', { name: '测试方式' }).getAttribute('aria-selected'), 'true')
      await methods.getByRole('columnheader', { name: '当前入口', exact: true }).waitFor()
      await methods.getByRole('columnheader', { name: '结果边界', exact: true }).waitFor()
      assert.equal(await methods.locator('tbody > tr').count(), 10)
      assert.equal(await methods.getByRole('button').count(), 0, '测试方式直接列出完整阅读信息')
      await page.reload()
      await methods.getByRole('columnheader', { name: '结果边界', exact: true }).waitFor()
      assert.equal(new URL(page.url()).searchParams.get('guide'), 'methods')
      await directory.waitFor()
      assert.equal(await directory.getByRole('tab').count(), 6, '原位查看后目录仍可直接选择')
      await directory.getByRole('tab', { name: '工具与框架', exact: true }).click()
      const tools = page.getByRole('table', { name: '工具与证据对照', exact: true })
      await tools.getByRole('cell', { name: 'Playwright、项目 Style L1' }).waitFor()
      assert.deepEqual(await tools.getByRole('columnheader').allTextContents(), ['验证用途', '工具与框架', '对应证据'])
      assert.equal(await tools.locator('tbody > tr').count(), 8)
      assert.equal(await tools.getByRole('button').count(), 0)
      await page.setViewportSize({ width: 390, height: 844 })
      await assertNoHorizontalOverflow(page, '工具与证据窄屏')
      await page.setViewportSize({ width: 1280, height: 720 })
      await docs.press('Enter')
      await menu.waitFor()
      assert.equal(await docs.getAttribute('aria-expanded'), 'true')
      const destinations = [
        ['验证范围', 'docs/engineering/testing/自动化测试策略.md', '验证层级-t0-t8'],
        ['常用命令', 'docs/engineering/testing/自动化测试策略.md', '日常入口'],
        ['专项命令', 'scripts/qa/README.md', '常用入口'],
      ]
      for (const [label, path, heading] of destinations) {
        const href = await menu.getByRole('link', { name: label, exact: true }).getAttribute('href')
        const url = new URL(href, page.url())
        assert.equal(url.pathname, '/__dev/docs')
        assert.equal(url.searchParams.get('path'), path)
        assert.equal(decodeURIComponent(url.hash.slice(1)), heading)
      }
      const waitForItemFocus = (name) => page.waitForFunction((value) => {
        const target = document.activeElement?.closest('[role="menuitem"]')
        return target?.textContent.trim() === value
      }, name, { timeout: 2500 })
      await waitForItemFocus('验证范围')
      await page.keyboard.press('Escape')
      await menu.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => document.activeElement?.textContent.trim() === '范围与命令', undefined, { timeout: 2500 })
      await docs.press('Enter')
      await menu.waitFor()
      const guideURL = page.url()
      await waitForItemFocus('验证范围')
      await page.keyboard.press('ArrowDown')
      await waitForItemFocus('常用命令')
      await page.keyboard.press('Enter')
      await page.waitForURL((url) => url.pathname === '/__dev/docs' && decodeURIComponent(url.hash.slice(1)) === '日常入口')
      await page.goBack()
      await tools.waitFor()
      await directory.waitFor()
      assert.equal(page.url(), guideURL)
      await docs.click()
      await menu.getByRole('link', { name: '专项命令', exact: true }).click()
      await page.waitForURL((url) => url.pathname === '/__dev/docs' && decodeURIComponent(url.hash.slice(1)) === '常用入口')
      await page.goBack()
      await tools.waitFor()
      await page.setViewportSize({ width: 1100, height: 800 })
      await assertNoHorizontalOverflow(page, '测试指引页头菜单与资料恢复')

      for (const [query, heading] of [['view=tiers', '验证层级-t0-t8'], ['view=guide&guide=presets', '日常入口'], ['view=commands', '常用入口']]) {
        await page.goto(new URL(`/__dev/testing?${query}`, page.url()).href)
        await page.waitForURL((url) => url.pathname === '/__dev/docs' && decodeURIComponent(url.hash.slice(1)) === heading)
      }

      const retiredURL = new URL('/__dev/testing?view=test-sources&kind=go&q=TestPurchaseReceipt&sourcePage=2', page.url())
      await page.goto(retiredURL.href)
      await page.getByRole('heading', { name: '验证总览', exact: true, level: 1 }).waitFor()
      await page.getByRole('table', { name: '最近验证结果', exact: true }).waitFor()
      assert.equal(await page.getByRole('region', { name: '全项目测试源码', exact: true }).count(), 0)
      await assertNoHorizontalOverflow(page, '旧测试源码地址回到测试总览')
      assert.deepEqual(writes.get(page), [], '查看、返回、恢复和复制不能运行检查')
    },
  }]
}
