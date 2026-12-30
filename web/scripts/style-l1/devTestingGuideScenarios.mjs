import { domainTools } from './devWorkspaceNavigation.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { verifyReadingDivider } from './splitDividerAssertions.mjs'

export function createDevTestingGuideScenarios({ assert, assertNoHorizontalOverflow }) {
  const writes = new WeakMap()
  const coverageReads = new WeakMap()
  return [{
    name: 'dev-receipt-consistency',
    path: '/__dev/quality?view=consistency',
    viewport: { width: 1440, height: 900 },
    beforeNavigate: async (page) => {
      writes.set(page, [])
      await page.route('**/*', (route) => {
        const request = route.request()
        if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.fallback()
        writes.get(page).push(request.url())
        return route.fulfill({ status: 409, json: {} })
      })
    },
    verify: async (page) => {
      const main = page.getByRole('main')
      const click = (name) => main.getByText(name, { exact: true }).first().click()
      const expectText = (name) => main.getByText(name, { exact: true }).first().waitFor()
      const selected = async (name) => {
        const button = main.getByRole('button', { name, exact: true })
        await button.waitFor()
        assert.equal(await button.getAttribute('aria-pressed'), 'true', name)
      }
      await expectText('当前定义一致')
      assert.equal(await main.getByText('查看门禁证据', { exact: true }).count(), 0)
      await click('交接路径')
      const symbols = main.getByRole('group', { name: '节点符号' })
      for (const kind of ['user', 'exclusive', 'end']) {
        await symbols.locator(`[data-symbol-kind="${kind}"] svg`).first().waitFor()
      }
      for (const [outcome, node] of [['合格', '仓库确认材料入库'], ['待检', 'IQC 来料检验'], ['拒收未处置', '采购退厂或补换'], ['获准让步', '仓库确认材料入库']]) {
        await click('逐行对照')
        await click(outcome)
        await click('交接路径')
        await selected(node)
      }
      await click('模拟变更')
      await expectText('模拟 CI 阻断')
      await click('控制台当前路径')
      await selected('IQC 来料检验')
      await expectText('仅合格')
      await click('ERP 应走路径')
      await selected('仓库确认材料入库')
      await click('模拟同步并复验')
      await expectText('模拟 CI 通过')
      await click('撤销模拟修复')
      await expectText('模拟 CI 阻断')
      await click('变更前 · 仅合格')
      await selected('IQC 来料检验')
      await click('变更后 · 含获准让步')
      await click('测试漏测')
      await click('用例覆盖')
      await expectText('缺少断言')
      await click('核对依据')
      await expectText('获准让步缺用例')
      await click('模拟补测并复验')
      await expectText('模拟 CI 通过')
      await click('重置')
      await click('交接路径')
      await expectText('当前定义一致')
      await selected('仓库确认材料入库')
      await click('核对依据')
      const sources = main.locator('.erp-receipt-check__list button')
      assert.equal(await sources.count(), 5)
      for (const source of await sources.all()) {
        await source.click()
        const detail = main.locator('.erp-receipt-check__detail')
        assert.equal(await detail.locator('a[href]:not([href*="/__dev/docs"])').count(), 0)
        assert.ok((await detail.locator('p').first().innerText()).length > 0)
      }
      await waitForFiniteAnimations(page)
      await assertNoHorizontalOverflow(page, '采购入库规则一致性')
      assert.deepEqual(writes.get(page), [], '演示和复验不发送写入请求')
    },
  }, {
    name: 'dev-testing-guide-minimal-desktop-light',
    path: '/__dev/testing?view=guide&customer=yoyoosun',
    viewport: { width: 1280, height: 720 },
    beforeNavigate: async (page) => {
      writes.set(page, [])
      coverageReads.set(page, [])
      await page.route('**/__dev/api/qa/coverage{,/snapshot}', (route) => {
        coverageReads.get(page).push(new URL(route.request().url()).pathname)
        return route.fulfill({ json: { status: 'missing' } })
      })
      await page.route('**/__dev/api/**', (route) => {
        if (route.request().method() === 'GET') return route.fallback()
        writes.get(page).push(route.request().url())
        return route.fulfill({ status: 409, json: {} })
      })
    },
    verify: async (page) => {
      const directory = page.getByRole('tablist', { name: '测试指引内容', exact: true })
      const header = page.locator('.erp-dev-testing-header')
      const body = page.getByRole('main')
      const toolbar = body.locator('[data-workbench-area="operations"]')
      const docs = toolbar.getByRole('button', { name: '范围与命令', exact: true })
      const menu = page.getByRole('menu')
      const project = body.getByRole('tabpanel', { name: '全项目测试流程', exact: true })
      const flow = page.getByRole('region', { name: '全项目测试流程', exact: true })
      const search = flow.getByRole('textbox', { name: '搜索项目测试流程', exact: true })
      await directory.waitFor()
      assert.deepEqual(await directory.getByRole('tab').allTextContents(), ['全项目测试流程', '链路覆盖与待复验', '测试方式', '工具与框架', '真机回归', '增长验证'])
      assert.equal(await body.getByRole('tablist').count(), 1)
      assert.equal(await header.getByRole('heading', { level: 1 }).innerText(), '用例与覆盖')
      assert.equal(await header.getByRole('tab', { selected: true }).innerText(), '测试指引')
      assert.equal((await domainTools(page)).find((item) => item.label === '改动核对').href, '/__dev/quality')
      await search.waitFor()
      await toolbar.locator('#testing-process').waitFor({ state: 'attached' })
      assert.equal(await flow.locator('[data-workbench-area="content"] #testing-process').count(), 0)
      await flow.and(page.locator('[aria-busy="false"]')).waitFor()
      assert.equal(await directory.getByRole('tab', { name: '全项目测试流程' }).getAttribute('aria-selected'), 'true')
      assert.equal(await flow.getByRole('heading', { name: '全项目测试流程', exact: true }).count(), 0)
      const mainPath = flow.getByRole('group', { name: '提交与推送主线' })
      const localPath = flow.getByRole('group', { name: '可选本地诊断' })
      await mainPath.getByRole('button', { name: /^按改动选测/u, pressed: true }).waitFor()
      await verifyReadingDivider(page, '调整验证分类宽度')
      assert.equal(await mainPath.getByRole('button').count(), 6)
      assert.equal(await localPath.getByRole('button').count(), 2)
      await localPath.getByRole('button', { name: /^工作区回执/u }).press('Enter')
      await flow.getByText('只证明对应本地范围。', { exact: true }).waitFor()
      assert.deepEqual(coverageReads.get(page), [], '读门禁地图无需加载覆盖报告')
      await Promise.all([
        page.waitForResponse((response) => response.url().endsWith('/__dev/api/qa/coverage')),
        page.waitForResponse((response) => response.url().endsWith('/__dev/api/qa/coverage/snapshot')),
        flow.getByRole('button', { name: '关键规则与用例', exact: true }).click(),
      ])
      assert.deepEqual([...new Set(coverageReads.get(page))].sort(), ['/__dev/api/qa/coverage', '/__dev/api/qa/coverage/snapshot'])
      await flow.getByRole('button', { name: '测试流程总览', exact: true }).click()
      await mainPath.getByRole('button', { name: /^按改动选测/u, pressed: true }).waitFor()
      for (const width of [1280, 1024]) {
        await page.setViewportSize({ width, height: 720 })
        const [headerBox, toolbarBox, docsBox, controlsBox, contentBox, searchBox] = await Promise.all([
          header.boundingBox(), toolbar.boundingBox(), docs.boundingBox(),
          project.locator('[data-workbench-area="operations"]').boundingBox(),
          project.locator('[data-workbench-area="content"]').first().boundingBox(), search.boundingBox(),
        ])
        assert(docsBox.y >= toolbarBox.y && docsBox.y + docsBox.height <= toolbarBox.y + toolbarBox.height,
          `${width}px 下资料入口与指引目录共用工具栏`)
        assert(toolbarBox.y - headerBox.y - headerBox.height <= 24, `${width}px 下指引工具栏紧跟共享页头`)
        assert(searchBox.y >= controlsBox.y && searchBox.y + searchBox.height <= controlsBox.y + controlsBox.height,
          `${width}px 下流程搜索与指引目录同属操作区`)
        assert(Math.abs(contentBox.y - controlsBox.y - controlsBox.height - 6) <= 1, `${width}px 下指引正文独立且只留一层间距`)
        await assertNoHorizontalOverflow(page, `测试指引首屏 ${width}px`)
      }
      await flow.locator('.ant-segmented-item-label').filter({ hasText: '按改动选测' }).click()
      const pick = toolbar.getByRole('button', { name: /^本次改动：/u })
      await pick.press('Enter')
      await page.getByRole('dialog', { name: '选择本次改动' }).getByRole('button', { name: '移动端输入与附件' }).click()
      await flow.getByRole('button', { name: '手机真机', exact: true }).click()
      const matrix = page.getByRole('table', { name: '改动与测试方式匹配矩阵' })
      await matrix.getByRole('button', { name: '手机真机', exact: true, pressed: true }).waitFor()
      assert.equal(await matrix.locator('tbody tr').count(), 10)
      assert.equal(await matrix.locator('thead button').count(), 8)
      for (const [method, tool] of [['手机真机', 'UiAutomator2'], ['真实数据库', 'PostgreSQL'], ['浏览器与模拟接口', 'Playwright']]) {
        await matrix.getByRole('button', { name: method, exact: true }).click()
        await matrix.getByRole('button', { name: method, exact: true, pressed: true }).waitFor()
        await body.getByRole('button', { name: '查看工具与证据', exact: true }).click()
        await body.getByRole('group', { name: '用途、工具与证据路径' }).getByRole('button', { pressed: true }).filter({ hasText: tool }).waitFor()
        await page.goBack()
        await matrix.getByRole('button', { name: method, exact: true, pressed: true }).waitFor()
      }
      await matrix.getByRole('button', { name: '移动端输入与附件 · 手机真机，建议匹配' }).click()
      await matrix.getByRole('button', { name: '手机真机', exact: true, pressed: true }).waitFor()
      await directory.getByRole('tab', { name: '真机回归' }).click()
      const phone = body.getByRole('group', { name: '手机操作示意' })
      await phone.getByRole('button', { name: '模拟提交' }).click()
      await phone.getByText('提交结果未知').waitFor()
      await phone.getByRole('button', { name: '恢复会话' }).click()
      await phone.getByRole('button', { name: '模拟显式重试' }).click()
      await phone.getByText('核对是否重复').waitFor()
      const redundant = body.getByRole('button', { name: /^(上一步|下一步|重新演示)$/u })
      assert.equal(await redundant.count(), 0)
      await body.locator('.erp-dev-test-scene').filter({ hasText: '响应中断' }).click()
      await phone.getByText('提交结果未知').waitFor()
      await directory.getByRole('tab', { name: '增长验证' }).click()
      await body.getByRole('button', { name: /锁与约束裁决/u }).click()
      await body.getByText(/核对冲突处理/u).waitFor()
      assert.equal(await redundant.count(), 0)
      await body.getByText('失败回滚', { exact: true }).click()
      await body.getByRole('button', { name: /回滚事务/u }).click()
      await body.getByText(/确认没有部分提交/u).waitFor()
      await directory.getByRole('tab', { name: '真机回归' }).click()
      await body.getByRole('button', { name: '系统输入与布局', exact: true }).click()
      await phone.getByRole('button', { name: '输入中文' }).click()
      await phone.getByLabel('中文键盘示意').waitFor()
      await phone.getByRole('button', { name: '收起键盘' }).click()
      await phone.getByRole('button', { name: '核对布局' }).waitFor()
      assert.equal(await phone.getByLabel('中文键盘示意').count(), 0)
      await directory.getByRole('tab', { name: '测试方式', exact: true }).click()
      await body.locator('.erp-dev-test-source h3').waitFor()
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
      await body.locator('.erp-dev-test-source h3').waitFor()
      const tools = page.getByRole('table', { name: '工具与证据对照', exact: true })
      await tools.getByRole('cell', { name: 'Playwright、项目 Style L1' }).waitFor()
      assert.deepEqual(await tools.getByRole('columnheader').allTextContents(), ['验证用途', '工具与框架', '对应证据'])
      assert.equal(await tools.locator('tbody > tr').count(), 8)
      assert.equal(await tools.getByRole('button').count(), 0)
      await page.setViewportSize({ width: 390, height: 844 })
      await waitForFiniteAnimations(page)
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
      await page.getByRole('heading', { name: '改动核对', exact: true, level: 1 }).waitFor()
      await page.getByRole('group', { name: '验证路径', exact: true }).waitFor()
      assert.equal(await page.getByRole('region', { name: '全项目测试源码', exact: true }).count(), 0)
      await assertNoHorizontalOverflow(page, '旧测试源码地址回到验证概览')
      assert.deepEqual(writes.get(page), [], '查看、返回、恢复和复制不能运行检查')
    },
  }]
}
