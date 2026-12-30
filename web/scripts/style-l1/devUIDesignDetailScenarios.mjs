import { readFile } from 'node:fs/promises'
import { expect } from 'playwright/test'
import { assertReadableOnBackground } from './colorAssertions.mjs'
import { verifyColumnDivider, verifyReadingDivider } from './splitDividerAssertions.mjs'
import { getUIDesignTopics, readUIDesignChapters, splitDesignContract } from '../../src/dev-workbench/config/devUIDesignReading.mjs'
import { chooseUIDesignMode, chooseUIDesignReading } from './devUIDesignNavigation.mjs'
import { erpPreviewExpectedConsoleErrors } from './devERPDesignPreviewScenarios.mjs'
import { createDevWorkCenterDesignScenarios } from './devWorkCenterDesignScenarios.mjs'
import { createDevSharedComponentScenarios } from './devSharedComponentScenarios.mjs'
import { createDevUIPageStateScenarios } from './devUIPageStateScenarios.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { createSearchCompositionScenarios } from './searchCompositionScenarios.mjs'
import { assertPlainDirectory, assertDirectoryBranches } from './devWorkbenchDirectoryScenarios.mjs'

async function assertScopeContrast(directory) {
  const paints = await directory.locator('.erp-design-scope-tag').evaluateAll((tags) => tags.map((tag) => {
    const style = getComputedStyle(tag)
    return { scope: tag.dataset.scope, color: style.color, background: style.backgroundColor }
  }))
  expect(new Set(paints.map(({ scope }) => scope)).size).toBe(3)
  for (const paint of paints) assertReadableOnBackground(paint.color, paint.background, paint.scope)
}

async function assertReadingToolbar(page, action) {
  const toolbar = page.locator('.erp-design-reader-tools:visible')
  await expect(toolbar.getByRole('link', { name: action, exact: true })).toBeVisible()
  await expect(toolbar.locator('.erp-filter-chip')).toHaveCount(4)
  await expect(toolbar.getByRole('radio')).toHaveCount(2)
  await expect(toolbar.locator('strong')).toHaveCount(0)
  await waitForFiniteAnimations(page, { selector: '.erp-design-reader-tools' })
  const boxes = await toolbar.locator('.erp-search-input, .erp-filter-chip, .erp-business-toolbar-button, .erp-sliding-segmented')
    .evaluateAll((items) => items.map((item) => {
      const { left, right, top, height } = item.getBoundingClientRect()
      return { left, right, height, center: top + height / 2 }
    }))
  expect(boxes).toHaveLength(7)
  expect(await toolbar.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  if (page.viewportSize().width === 1440) {
    await expect(toolbar.locator('[data-toolbar-divider]')).toHaveCount(2)
    for (const [index, box] of boxes.entries()) {
      expect(box.height).toBe(36)
      expect(Math.abs(box.center - boxes[0].center)).toBeLessThanOrEqual(1)
      if (index) {
        const gap = box.left - boxes[index - 1].right
        expect(gap).toBeGreaterThanOrEqual(0)
        expect(gap).toBeLessThanOrEqual(26)
      }
    }
  }
}

export function createDevUIDesignDetailScenarios({
  assert,
  assertNoHorizontalOverflow,
  outputDir,
  path,
  customerRuntimeEffectiveSession,
}) {
  return [
    ...createSearchCompositionScenarios({ assert, assertNoHorizontalOverflow, outputDir, path }),
    ...createDevWorkCenterDesignScenarios({ assert, assertNoHorizontalOverflow }),
    ...createDevSharedComponentScenarios({ assert, assertNoHorizontalOverflow, customerRuntimeEffectiveSession, outputDir }),
    ...createDevUIPageStateScenarios({ assert, assertNoHorizontalOverflow, outputDir, path }),
    {
      name: 'dev-ui-design-question-reading',
      path: '/__dev/ui-design?view=specification',
      viewport: { width: 1280, height: 720 },
      verify: async (page) => {
        const directory = page.getByRole('navigation', { name: '设计阅读目录' })
        const directoryScroll = directory.locator('.erp-design-document-toc')
        const panel = page.getByLabel('当前设计内容', { exact: true })
        const questions = panel.getByLabel('按问题阅读', { exact: true })
        const chapterTitle = '全端任务与成品入库'
        const focused = (locator) => locator.evaluate((node) => node === document.activeElement)
        const scrollTop = () => directoryScroll.evaluate((node) => node.scrollTop)
        await panel.getByRole('slider', { name: '对比页面边距' }).waitFor()
        assert.equal(await directory.locator('[aria-current=page] .erp-design-topic-title').innerText(), '间距与密度')
        assert.equal(await scrollTop(), 0)
        const [header, list] = await Promise.all([directory.locator('.erp-directory-header').boundingBox(), directoryScroll.boundingBox()])
        assert(header && list && header.y + header.height <= list.y + 1, '目录标题在滚动区外')
        await directory.getByRole('button', { name: chapterTitle, exact: true }).click()
        await panel.getByRole('heading', { name: chapterTitle, exact: true }).waitFor()
        assert.equal(await panel.getByRole('article').count(), 0)
        assert.equal(await directory.locator('[aria-current=page] .erp-design-topic-title').innerText(), chapterTitle)
        await directory.getByRole('button', { name: '完整章节', exact: true }).click()
        assert.equal(await directory.locator('[aria-current=location]').innerText(), chapterTitle)
        assert((await scrollTop()) > 0, '切到原文目录露出当前章')
        await directory.getByRole('button', { name: '主题目录', exact: true }).click()
        assert.equal(await directory.locator('[aria-current=page] .erp-design-topic-title').innerText(), chapterTitle)

        const clearExample = panel.getByRole('region', { name: '清空筛选演示' })
        const filters = clearExample.getByRole('region', { name: '演示筛选条件' })
        const clear = clearExample.getByRole('button', { name: '清空额外条件' })
        assert((await clear.boundingBox())?.height >= 44, '直接清空维持触区')
        await clear.click()
        await filters.waitFor({ state: 'hidden' })
        assert(await focused(clearExample.getByRole('button', { name: '筛选', exact: true })))
        assert.equal(await clearExample.getByRole('searchbox', { name: '示例搜索词' }).inputValue(), '毛绒')
        assert.equal(await clearExample.getByRole('button', { name: '风险', exact: true }).getAttribute('aria-pressed'), 'true')
        await clearExample.getByRole('button', { name: '筛选', exact: true }).click()
        await filters.getByRole('button', { name: '采购订单', exact: true }).click()
        await filters.getByRole('button', { name: '重置筛选', exact: true }).click()
        assert(await filters.isVisible())
        assert(await filters.getByRole('button', { name: '重置筛选', exact: true }).isDisabled())

        await questions.getByText('日历日期', { exact: true }).click()
        const calendar = panel.getByRole('region', { name: '日历日期演示' })
        await calendar.getByRole('button', { name: '下个月' }).click()
        await calendar.getByRole('button', { name: '24 日' }).click()
        await calendar.getByRole('button', { name: '清空额外条件' }).click()
        assert.match(await calendar.getByRole('status').innerText(), /2026-11-01/u)
        await questions.getByText('截止条件冲突', { exact: true }).click()
        const conflict = panel.getByRole('region', { name: '截止条件冲突演示' })
        const quick = conflict.getByRole('button', { name: '超时快捷范围', exact: true })
        const specific = conflict.getByRole('button', { name: '具体截止条件', exact: true })
        await specific.click()
        assert.equal(await quick.getAttribute('aria-pressed'), 'false')
        await quick.click()
        assert.equal(await specific.getAttribute('aria-pressed'), 'false')
        await conflict.getByRole('button', { name: '恢复含冲突的旧查询' }).click()
        assert.equal(await specific.getAttribute('aria-pressed'), 'true')

        const ruleTitle = '截止条件冲突的优先级'
        const ruleTrigger = panel.getByRole('button', { name: `阅读规则 · ${ruleTitle}`, exact: true })
        await ruleTrigger.click()
        const rule = panel.getByRole('article', { name: ruleTitle, exact: true })
        await rule.waitFor()
        assert.equal(await rule.getByRole('heading').count(), 1)
        const original = new URL(await rule.getByRole('link', { name: '正式原文' }).getAttribute('href'), page.url())
        assert.equal(original.pathname, '/__dev/docs')
        assert.equal(original.hash, '#task-filter-conflict')
        await page.goBack()
        assert(await focused(ruleTrigger))
        await panel.getByRole('button', { name: '查看整章正文' }).click()
        await panel.getByRole('article', { name: chapterTitle, exact: true })
          .getByRole('heading', { name: '任务详情与回执', exact: true }).waitFor()
        await page.goBack()
        await questions.getByRole('radio', { name: '截止条件冲突', checked: true }).waitFor({ state: 'attached' })

        const search = page.getByRole('textbox', { name: '搜索图解、章节或正文' })
        const keyword = '任务进度与单据范围'
        const directoryOrigin = await scrollTop()
        await search.fill(keyword)
        await search.press('Enter')
        const result = directory.getByRole('button', { name: /任务进度与单据范围.*设计依据/u })
        await expect(result).toHaveAttribute('aria-current', 'location')
        await expect(panel.getByRole('article', { name: keyword, exact: true })).toBeVisible()
        const focusKey = await result.getAttribute('data-reading-focus')
        const waitForResultFocus = () => page.waitForFunction((key) => {
          const active = document.activeElement
          return active.dataset.readingFocus === key &&
            active.closest('.erp-dev-ui-design-document')?.getAttribute('aria-label') === '设计依据'
        }, focusKey, { timeout: 5000 })
        await result.click()
        await page.waitForURL((url) => url.searchParams.get('view') === 'rationale')
        const rationale = panel.getByRole('article', { name: keyword, exact: true })
        await rationale.waitFor()
        assert.equal(await rationale.getByRole('heading').count(), 1)
        await page.goBack()
        await waitForResultFocus()
        assert(await focused(result), '浏览器后退回到跨签结果')
        await result.click()
        await page.goBack()
        await page.waitForURL((url) => url.searchParams.get('view') === 'specification' && url.searchParams.get('read') === 'results')
        await waitForResultFocus()
        assert(await focused(result), '后退恢复同一搜索结果')
        await page.goBack()
        await questions.getByRole('radio', { name: '截止条件冲突', checked: true }).waitFor({ state: 'attached' })
        assert.equal(await search.inputValue(), keyword)
        assert.equal(await scrollTop(), directoryOrigin)
        await search.press('Enter')
        await result.waitFor()
        await search.locator('xpath=..').getByRole('button', { name: '清除搜索' }).click()
        await conflict.waitFor()
        assert.equal(await search.inputValue(), '')
        assert.equal(await scrollTop(), directoryOrigin)

        await panel.getByText('本章全部入口', { exact: true }).click()
        const riskEntry = panel.getByRole('navigation', { name: '本章入口' }).getByRole('button', { name: '风险和截止筛选', exact: true })
        await riskEntry.click()
        const riskRule = panel.getByRole('article', { name: '风险和截止筛选', exact: true })
        await riskRule.getByRole('link', { name: '日历日期', exact: true }).click()
        await page.waitForURL((url) => url.hash === '#task-filter-calendar')
        const calendarRule = panel.getByRole('article', { name: '清空后的日历日期', exact: true })
        await calendarRule.waitFor()
        assert.equal(await calendarRule.getByRole('heading').count(), 1)
        await page.goBack()
        await page.goBack()
        await riskEntry.waitFor()
        assert(await focused(riskEntry), '返回章入口后恢复已展开目录中的焦点')

        await chooseUIDesignReading(page, '设计依据')
        await directory.getByRole('button', { name: '完整章节' }).click()
        await directory.getByRole('button', { name: '信息与动作', exact: true }).click()
        const rationaleTitle = '列表与筛选：让条件紧邻结果'
        await panel.getByRole('navigation', { name: '本章入口' }).getByRole('button', { name: rationaleTitle, exact: true }).click()
        const rationaleRule = panel.getByRole('article', { name: rationaleTitle, exact: true })
        await rationaleRule.waitFor()
        assert.equal(await rationaleRule.getByRole('heading').count(), 1)
        assert.equal(await directory.locator('[aria-current=location]').innerText(), rationaleTitle)
        await assertNoHorizontalOverflow(page)

        await page.setViewportSize({ width: 390, height: 820 })
        await page.goto(new URL('/__dev/ui-design?view=specification', page.url()).href)
        await expect(directory.locator('[aria-current=page]'), '窄屏加载后保留当前主题').toBeVisible()
        assert.equal(await directory.getByRole('button', { name: /^(展开|收起)目录$/u }).count(), 0)
        await directory.getByRole('button', { name: '全部收起', exact: true }).click()
        await expect(directory.locator('button[aria-expanded="false"][aria-current=location]')).toHaveCount(1)
        await directory.getByRole('button', { name: '全部展开', exact: true }).click()
        await expect(directory.locator('[aria-current=page]')).toBeInViewport()
        assert((await panel.boundingBox()).height > 0, '正文与目录均可见')
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'dev-ui-design-formal-reading-search',
      beforeNavigate: (page) => page.emulateMedia({ colorScheme: 'dark' }),
      path: '/__dev/ui-design?view=specification&topic=navigation',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const search = page.getByRole('textbox', { name: '搜索图解、章节或正文' })
        const directory = page.getByRole('navigation', { name: '设计阅读目录' })
        const submit = async (query) => { await search.fill(query); await search.press('Enter') }
        await directory.getByRole('button', { name: '查找、下钻与返回', exact: true }).waitFor()
        await expect(page.locator('html')).toHaveAttribute('data-erp-theme', 'dark')
        await assertScopeContrast(directory)
        const scopes = page.getByRole('group', { name: '按适用范围查找主题' })
        const usage = page.getByRole('group', { name: '适用范围与核对入口' })
        const chip = (label) => scopes.getByRole('button').filter({ has: page.getByText(label, { exact: true }) })
        const entries = directory.locator('.erp-directory-branch > .erp-directory-item:visible')
        const checkSelection = async (label, keyword = '') => {
          await expect(chip(label)).toHaveAttribute('aria-pressed', 'true')
          const params = new URL(page.url()).searchParams
          assert.equal(params.get('scope'), label === '全部' ? null : label)
          assert.equal(params.get('q'), keyword || null)
          await expect(search).toHaveValue(keyword)
          await expect(directory.getByText(keyword ? '搜索结果' : '规范主题', { exact: true })).toBeVisible()
          await expect(chip(label).locator('.erp-filter-chip__count')).toHaveText(String(await entries.count()))
        }
        await assertReadingToolbar(page, '查看样例')
        await page.setViewportSize({ width: 390, height: 844 })
        await assertReadingToolbar(page, '查看样例')
        await assertNoHorizontalOverflow(page)
        await page.setViewportSize({ width: 1440, height: 900 })
        await assertReadingToolbar(page, '查看样例')
        await expect(entries).toHaveCount(18)
        await checkSelection('全部')
        await directory.getByRole('button', { name: '完整章节' }).click()
        for (const [scope, count, tag] of [['通用原则', 14, '通用'], ['ERP 业务', 3, 'ERP'], ['控制台专用', 1, '控制台']]) {
          await chip(scope).click()
          await expect(entries).toHaveCount(count)
          await checkSelection(scope)
          const selected = scope === '通用原则' ? directory.getByRole('button', { name: '查找、下钻与返回' }) : entries.first()
          await expect(selected).toHaveAttribute('aria-current', 'page')
          await expect(usage).toContainText(scope)
          if (scope === 'ERP 业务') {
            const work = page.getByLabel('工作中心主题', { exact: true })
            await expect(work.getByRole('radio')).toHaveCount(8)
            await work.getByText('进度数字', { exact: true }).click()
            await expect(usage.getByRole('link', { name: '预览交付进度' })).toBeVisible()
            await checkSelection(scope)
          }
          await assertPlainDirectory(page, '.erp-dev-ui-design-document:not([hidden]) .erp-design-document-toc .erp-directory-item', assert)
          for (const entry of await entries.all()) {
            await expect(entry).toHaveAccessibleName(await entry.locator('.erp-design-topic-title').innerText())
            await expect(entry).toHaveAccessibleDescription(scope)
            await expect(entry.locator(`[aria-hidden="true"][data-scope="${scope}"]`)).toHaveText(tag)
            await entry.click()
            await expect(entry).toHaveAttribute('aria-current', 'page')
            await expect(usage).toContainText(scope)
            const link = usage.getByRole('link')
            await expect(link).toBeVisible()
            const target = new URL(await link.getAttribute('href'), page.url())
            assert.equal(target.pathname, scope === '控制台专用' ? '/__dev/docs' : '/__dev/ui-design')
            await assertNoHorizontalOverflow(page, await entry.textContent())
          }
        }
        await expect(usage.getByRole('link')).toHaveAttribute('href', '/__dev/docs')
        const keyword = '进度看板 明细交齐'
        await submit(keyword)
        await expect(entries).toHaveCount(0)
        await checkSelection('控制台专用', keyword)
        await chip('全部').click()
        await usage.getByRole('link', { name: '预览交付进度' }).waitFor()
        await checkSelection('全部', keyword)
        await chip('ERP 业务').click()
        await checkSelection('ERP 业务', keyword)
        await expect(entries.locator('.erp-design-topic-title')).toHaveText(['进度数字'])
        await page.getByRole('tab', { name: '组件样例', exact: true }).click()
        await page.waitForURL(({ searchParams }) => !searchParams.has('scope') && !searchParams.has('q'))
        await page.getByRole('tab', { name: '设计规范', exact: true }).click()
        await checkSelection('ERP 业务', keyword)
        await page.getByRole('search', { name: '查找图解主题' }).getByRole('button', { name: '清除搜索' }).click()
        await checkSelection('ERP 业务')
        await expect(entries).toHaveCount(3)
        await submit('分栏')
        await checkSelection('ERP 业务', '分栏')
        await expect(directory.getByRole('button', { name: '流程跟踪', exact: true })).toBeVisible()
        await expect(directory.getByRole('button', { name: '整页、分栏与弹窗', exact: true })).toHaveCount(0)
        await chip('全部').click()
        await checkSelection('全部', '分栏')
        await expect(directory.getByRole('button', { name: '整页、分栏与弹窗', exact: true })).toBeVisible()
        await page.goBack()
        await checkSelection('ERP 业务', '分栏')
        await page.reload()
        await checkSelection('ERP 业务', '分栏')
        await page.getByRole('search', { name: '查找图解主题' }).getByRole('button', { name: '清除搜索' }).click()
        await checkSelection('ERP 业务')
        await expect(directory.getByRole('button', { name: '工作中心', exact: true })).toHaveAttribute('aria-current', 'page')
        await page.goto(new URL('/__dev/ui-design?view=specification&topic=navigation', page.url()).href)
        await directory.getByRole('button', { name: '查找、下钻与返回', exact: true }).waitFor()
        await submit('页面布局硬约束')
        await directory.getByRole('button', { name: /控制台页面组合.*研发控制台交互演示/u }).click()
        const composition = page.getByRole('article', { name: '控制台页面组合', exact: true })
        await expect(composition).toContainText('一个任务视图只显示一个主内容区')
        await expect(composition.getByRole('link', { name: '版本对比', exact: true })).toHaveAttribute('href', '/__dev/flow-explorer?workspace=versions')
        const referenceTitle = '模拟图片与参考图规范'
        const currentRule = directory.locator('[data-reading-result][aria-current="location"]')
        for (const term of ['图', '图片', '参考图', '模拟图片', '模拟图片 参考图']) {
          await submit(term)
          await page.waitForURL((url) => url.searchParams.get('q') === term)
          await expect(currentRule).toContainText(referenceTitle)
          await expect(currentRule).toBeInViewport()
          await expect(page.getByRole('article', { name: referenceTitle, exact: true })).toBeVisible()
          await expect(directory.locator('[aria-current]')).toHaveCount(1)
          assert(await page.evaluate((words) => {
            const ranges = Array.from(CSS.highlights.get('design-search') ?? [])
            return ['[data-reading-result][aria-current]', '.erp-design-prose'].every((selector) =>
              words.every((word) => ranges.some((range) =>
                range.toString() === word && range.startContainer.parentElement.closest(selector))))
          }, term.split(' ')), '目录标题与原文分别高亮各关键词')
          if (term === '图片') {
            await expect(directory.getByRole('button', { name: '数据与可视化', exact: true })).toBeVisible()
            await expect(directory.getByRole('button', { name: /^原文\s*\d+/u })).toHaveCount(0)
            await page.screenshot({ path: path.join(outputDir, 'design-image-search.png'), animations: 'disabled' })
            await page.reload()
            await expect(currentRule).toContainText(referenceTitle)
          }
        }
        await submit('左上角标明')
        await expect(currentRule).toContainText('正文')
        await chooseUIDesignReading(page, '设计依据')
        await expect(page.getByText('设计依据没有匹配内容', { exact: false })).toBeVisible()
        await expect(search).toHaveValue('左上角标明')
        await chooseUIDesignReading(page, '设计说明')
        await expect(page.getByRole('article', { name: referenceTitle, exact: true })).toBeVisible()
        await search.locator('xpath=..').getByRole('button', { name: '清除搜索' }).click()
        await expect(directory.getByRole('button', { name: '查找、下钻与返回', exact: true })).toHaveAttribute('aria-current', 'page')
        assert.equal(await page.evaluate(() => CSS.highlights.has('design-search')), false)
        await submit('分栏')
        await directory.getByRole('button', { name: '整页、分栏与弹窗', exact: true }).waitFor()
        await page.getByRole('region', { name: '试一次连续查阅' }).waitFor()
        assert(await directory.locator('[data-reading-result]').count() > 0, '图解命中时仍显示原文')
        await expect(directory.locator('[aria-current]')).toHaveCount(1)
        await directory.getByRole('button', { name: '流程跟踪', exact: true }).click()
        const tracking = page.getByRole('region', { name: '工作中心界面说明' })
        await tracking.locator('[data-design-point="footer"].is-selected').waitFor()
        await page.getByRole('button', { name: '设计说明 · 返回与底栏', exact: true }).click()
        await page.getByRole('article', { name: '返回与底栏' }).waitFor()
        await page.reload()
        await tracking.locator('[data-design-point="footer"].is-selected').waitFor()
        await page.goto(new URL('/__dev/ui-design?view=specification&q=分栏&read=search-rule&chapter=关闭与焦点--dismissal-and-focus%2F返回与底栏', page.url()).href)
        await tracking.locator('[data-design-point="footer"].is-selected').waitFor()
        await page.getByRole('article', { name: '返回与底栏' }).getByRole('link', { name: '正式原文' }).waitFor()
        await page.screenshot({ path: path.join(outputDir, 'design-tracking-footer.png') })
        await chooseUIDesignReading(page, '设计依据')
        await tracking.locator('[data-design-point="footer"].is-selected').waitFor()
        await chooseUIDesignReading(page, '设计说明')
        await tracking.getByText('手机版', { exact: true }).click()
        await page.setViewportSize({ width: 390, height: 844 })
        await tracking.getByText('可办理', { exact: true }).click()
        const handle = tracking.getByRole('button', { name: /^去处理/u })
        await handle.scrollIntoViewIfNeeded()
        const buttonBox = await handle.evaluate((node) => ({
          height: node.getBoundingClientRect().height,
          overflow: node.scrollWidth - node.clientWidth,
          clipped: node.scrollHeight - node.clientHeight,
        }))
        assert(buttonBox.height >= 44 && buttonBox.overflow <= 1 && buttonBox.clipped <= 1, JSON.stringify(buttonBox))
        await assertNoHorizontalOverflow(page)
        const selectedTab = page.getByRole('tab', { name: '设计规范', selected: true })
        await expect(selectedTab).toBeInViewport({ ratio: 1 })
        await page.screenshot({ path: path.join(outputDir, 'design-tracking-footer-mobile.png'), animations: 'disabled' })
        await page.setViewportSize({ width: 1440, height: 900 })
        await page.goto(new URL('/__dev/ui-design?view=specification&topic=navigation', page.url()).href)
        await directory.getByRole('button', { name: '查找、下钻与返回', exact: true }).waitFor()
        const query = '研发控制台交互演示 控制台页面组合'
        await submit(query)
        await page.getByRole('list', { name: '生产步骤' }).waitFor()
        await directory.getByRole('button', { name: /控制台页面组合.*研发控制台交互演示/u }).click()
        const formal = page.getByRole('article', { name: '控制台页面组合', exact: true })
        await formal.waitFor()
        await expect(directory.locator('[aria-current=location]')).toContainText('控制台页面组合')
        assert.equal(await directory.locator('[aria-current=location]').count(), 1)
        await page.goBack()
        await page.waitForURL((current) => current.searchParams.get('read') === 'results')
        await page.waitForFunction(() => document.activeElement.dataset.readingResult?.endsWith('--workbench-patterns'))
        assert(await directory.getByRole('button', { name: /控制台页面组合.*研发控制台交互演示/u }).evaluate((element) => element === document.activeElement))
        await page.goBack()
        assert.equal(await search.inputValue(), query)
        await expect(directory.locator('[aria-current=page] .erp-design-topic-title')).toHaveText('查找、下钻与返回')
        await expect(page.getByText('试一次下钻与返回', { exact: true })).toBeVisible()
        await submit('无此交互章节QX731')
        await directory.getByText('没有匹配的图解或规则', { exact: true }).waitFor()
        assert.equal(await page.getByRole('article').count(), 0)
        await page.goto(new URL('/__dev/ui-design?view=specification&read=reference#workbench-patterns', page.url()).href)
        await formal.waitFor()
        await assertReadingToolbar(page, '查看图解')
        assert.equal(await directory.locator('[aria-current=location]').getByText('控制台页面组合', { exact: true }).count(), 1)
        await page.goto(new URL('/__dev/ui-design?view=specification&topic=work-progress&point=quantity', page.url()).href)
        await chooseUIDesignReading(page, '设计依据')
        await page.getByRole('region', { name: '工作中心界面说明' }).locator('[data-design-point="quantity"].is-selected').first().waitFor()
        await page.getByRole('group', { name: '当前图解的规范来源' }).getByRole('button', { name: '工作中心布局的取舍' }).click()
        await page.getByRole('article', { name: '工作中心布局的取舍', exact: true }).waitFor()
        await chooseUIDesignReading(page, '设计说明')
        await page.waitForURL((url) => url.searchParams.get('topic') === 'work-progress' && url.searchParams.get('point') === 'quantity')
        await page.goto(new URL('/__dev/ui-design?view=rationale&read=reference#work-center-rationale', page.url()).href)
        await page.getByRole('article', { name: '工作中心布局的取舍', exact: true }).waitFor()
        assert.equal(await directory.locator('[aria-current=location]').getByText('工作中心布局的取舍', { exact: true }).count(), 1)
        await page.goto(new URL('/__dev/ui-design?view=specification', page.url()).href)
        await directory.getByRole('button', { name: '状态筛选与数量', exact: true }).click()
        await page.locator('[data-sample-part="counted-filter"]').click()
        await page.getByText('仅查看待核对', { exact: true }).waitFor()
        await directory.getByRole('button', { name: '单据明细编辑', exact: true }).click()
        await page.getByLabel('明细表结构', { exact: true }).getByText('联系人', { exact: true }).click()
        await page.getByRole('radio', { name: '联系人', checked: true }).waitFor({ state: 'attached' })
        await directory.getByRole('button', { name: '研发控制台', exact: true }).click()
        const groups = page.getByRole('article', { name: '操作区分组与对齐', exact: true })
        const rationale = page.getByRole('article', { name: '操作区对齐与短竖线的作用', exact: true })
        const groupingEntry = page.getByRole('navigation', { name: '本章入口' }).getByRole('button', { name: '操作区分组与对齐', exact: true })
        await groupingEntry.click()
        await expect(groups).toContainText('行首和行尾不留竖线')
        await groups.getByRole('link', { name: '操作分组依据' }).click()
        await expect(rationale).toContainText('导出矩阵入口收起')
        await rationale.getByRole('link', { name: '查看分组、尺寸和换行规则' }).click()
        await expect(groups).toContainText('36px')
        await page.goBack()
        await expect(rationale).toBeVisible()
        await page.goBack()
        await expect(groups).toBeVisible()
        await page.goBack()
        await expect(groupingEntry).toBeFocused()
        await page.getByRole('navigation', { name: '本章入口' }).getByRole('button', { name: '控制台页面组合', exact: true }).click()
        await formal.waitFor()
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'dev-ui-design-directory',
      path: '/__dev/ui-design?view=rationale&topic=spacing&read=guide',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      themeMode: 'light',
      verify: async (page) => {
        const readingSwitch = page.getByLabel('设计规范内容', { exact: true })
        const directory = page.getByRole('navigation', { name: '设计阅读目录' })
        await verifyReadingDivider(page, '调整设计阅读目录宽度')
        const leaves = directory.locator('.erp-directory-branch .erp-directory-item:not(:has(.erp-design-reading-match))')
        const searchArea = page.getByRole('search', { name: '查找图解主题' })
        const search = searchArea.getByRole('textbox', { name: '搜索图解、章节或正文' })
        const assertHierarchy = async () => {
          await directory.getByRole('button').first().waitFor()
          await waitForFiniteAnimations(page, { selector: '.erp-design-document-shell' })
          const [navigation, toolbar, content] = await Promise.all([
            readingSwitch.boundingBox(),
            page.locator('.erp-design-reader-tools:visible').boundingBox(),
            page.locator('.erp-design-document-content:visible').boundingBox(),
          ])
          assert(navigation && toolbar && content, '阅读切换、搜索工具栏和正文均可见')
          assert(navigation.y >= toolbar.y && navigation.y + navigation.height <= toolbar.y + toolbar.height + 1,
            `阅读切换应在操作区内 ${JSON.stringify({ navigation, toolbar })}`)
          assert(toolbar.y + toolbar.height <= content.y + 1 && content.y + content.height <= page.viewportSize().height + 1,
            `正文应位于操作区下方且完整落在窗口中 ${JSON.stringify({ toolbar, content })}`)
          await directory.locator('.erp-directory-header').getByText(/^(规范主题|搜索结果)$/u).waitFor()
          await assertDirectoryBranches(page, '.erp-dev-ui-design-document:not([hidden]) .erp-design-document-toc .erp-directory-group', assert, !(await search.inputValue()))
          await assertPlainDirectory(page, '.erp-dev-ui-design-document:not([hidden]) .erp-design-document-toc .erp-directory-item', assert)
          assert.equal(await directory.locator('[aria-current="page"]').count(), 1)
          await assertNoHorizontalOverflow(page)
        }
        await assertHierarchy()
        await assertScopeContrast(directory)
        assert((await leaves.count()) > 0)
        await directory.getByRole('button', { name: '全部收起' }).click()
        await expect(directory.locator('.erp-directory-branch:visible')).toHaveCount(0)
        await directory.getByRole('button', { name: '全部展开' }).click()
        await expect(leaves.first()).toBeVisible()
        await page.screenshot({ path: path.join(outputDir, 'ui-design-directory.png') })
        const target = directory.getByRole('button', { name: '文字与对齐', exact: true })
        const normal = await target.evaluate((node) => getComputedStyle(node).backgroundColor)
        await target.hover()
        assert.notEqual(await target.evaluate((node) => getComputedStyle(node).backgroundColor), normal)
        await target.click()
        await directory.locator('[aria-current="page"]').getByText('文字与对齐', { exact: true }).waitFor()
        assert.equal(await target.getAttribute('aria-current'), 'page')
        await page.reload()
        await target.waitFor()
        assert.equal(await target.getAttribute('aria-current'), 'page', '刷新应保留当前主题')
        const fullDirectorySize = await leaves.count()
        await search.fill('窄屏与动效')
        await search.press('Enter')
        await directory.getByRole('button', { name: '窄屏与动效', exact: true }).waitFor()
        await page.waitForFunction(() => document.querySelectorAll('.erp-design-document-toc .erp-directory-branch .erp-directory-item:not(:has(.erp-design-reading-match))').length === 1)
        assert.equal(await leaves.count(), 1)
        await directory.getByRole('button', { name: '窄屏与动效', exact: true }).click()
        await directory.locator('[aria-current="page"]').getByText('窄屏与动效', { exact: true }).waitFor()
        assert.equal(await search.inputValue(), '窄屏与动效', '打开图解保留关键词')
        assert.equal(await leaves.count(), 1, '打开图解保留搜索结果')
        await assertHierarchy()
        await search.press('Enter')
        await directory.waitFor()
        assert.equal(await leaves.count(), 1, '再次提交相同关键词保留结果')
        await assertHierarchy()
        await search.locator('xpath=..').getByRole('button', { name: '清除搜索', exact: true }).click()
        await leaves.nth(fullDirectorySize - 1).waitFor()
        assert.equal(await search.inputValue(), '')
        assert.equal(await leaves.count(), fullDirectorySize)
        await assertHierarchy()
        await page.setViewportSize({ width: 1280, height: 720 })
        const originalSwitch = await readingSwitch.elementHandle()
        const rules = page.getByRole('group', { name: '当前图解的规范来源' })
        await expect(page.getByRole('button', { name: '返回图解', exact: true })).toHaveCount(0)
        const excerpt = page.locator('.erp-design-prose:visible')
        for (const view of ['设计依据', '设计说明']) {
          await chooseUIDesignReading(page, view)
          await assertHierarchy()
          assert(await readingSwitch.evaluate((node, original) => node === original, originalSwitch), '切换阅读视图时页签保持挂载')
          assert.equal(await page.getByLabel('设计阅读方式', { exact: true }).count(), 0)
          const selected = directory.locator('[aria-current="page"]')
          const title = await selected.innerText()
          const count = await leaves.count()
          await rules.getByRole('button').click()
          await excerpt.waitFor()
          await assertHierarchy()
          assert.equal(await selected.innerText(), title, '查看规范保留目录当前主题')
          assert.equal(await leaves.count(), count, '始终使用图解目录')
          assert.equal(await search.count(), 1)
          await page.goBack()
          await excerpt.waitFor({ state: 'hidden' })
        }
        await page.setViewportSize({ width: 390, height: 844 })
        await page.reload()
        await directory.locator('.erp-design-document-toc').waitFor()
        await assertHierarchy()
        await directory.locator('.erp-directory-branch .erp-directory-item:not([aria-current])').first().click()
        await page.waitForFunction(() => document.activeElement?.dataset.readingFocus === 'content', undefined, { timeout: 5000 })
        assert(await page.locator('.erp-design-document-content:visible').evaluate((panel) => document.activeElement === panel))
      },
    },
    {
      name: 'dev-ui-design-rule-read-through',
      path: '/__dev/ui-design?view=specification&topic=navigation',
      viewport: { width: 1280, height: 720 },
      themeMode: 'light',
      verify: async (page) => {
        const panel = page.locator('.erp-design-document-content:visible')
        const trigger = page.getByRole('button', { name: '查找与返回的主线', exact: true })
        const article = page.getByRole('article', { name: '查找与返回的主线', exact: true })
        const chart = article.locator('.erp-markdown-mermaid__canvas > svg')
        await expect(page.getByRole('button', { name: '返回图解', exact: true })).toHaveCount(0)
        const openRule = async () => {
          await trigger.scrollIntoViewIfNeeded()
          await trigger.evaluate((button) => {
            delete button.dataset.ruleOpeningScroll
            button.addEventListener('click', () => {
              const reader = button.closest('.erp-design-document-content')
              button.dataset.ruleOpeningScroll = String(reader.scrollTop)
            }, { capture: true, once: true })
          })
          await trigger.click()
          const origin = await trigger.getAttribute('data-rule-opening-scroll')
          assert(origin !== null, '读取实际点击时的阅读位置')
          await chart.waitFor()
          return Number(origin)
        }
        const closeRule = async (origin) => {
          await page.goBack()
          await article.waitFor({ state: 'hidden' })
          const restored = await panel.evaluate((node) => node.scrollTop)
          assert(Math.abs(restored - origin) <= 1, `收起规则恢复原阅读位置（${origin}px → ${restored}px）`)
          assert(await trigger.evaluate((node) => node === document.activeElement), '收起规则恢复入口焦点')
        }

        const origin = await openRule()
        await page.waitForFunction(() => {
          const rule = document.querySelector('.erp-dev-ui-design-document:not([hidden]) .erp-design-prose')?.getBoundingClientRect()
          const reader = document.querySelector('.erp-design-document-content')?.getBoundingClientRect()
          return rule && reader && rule.top >= reader.top - 1 && rule.bottom <= reader.bottom + 1
        }, undefined, { timeout: 4000 })
        assert(await article.evaluate((node) => node === document.activeElement), '展开时焦点进入规则')
        await closeRule(origin)

        await page.setViewportSize({ width: 950, height: 540 })
        const narrowOrigin = await openRule()
        const start = await panel.evaluate((node) => {
          node.scrollTop = 0
          return node.scrollTop
        })
        const reader = await panel.boundingBox()
        await page.mouse.move(reader.x + 8, reader.y + reader.height / 2)
        // 图例与正文随宽度换行，按实际内容滚到底，再核对末尾操作是否完整可见。
        await page.mouse.wheel(0, await panel.evaluate((node) => node.scrollHeight))
        await page.waitForFunction((previous) => {
          const panel = document.querySelector('.erp-design-document-content')
          const button = document.querySelector('.erp-design-prose .erp-design-chapter-actions a')?.getBoundingClientRect()
          const bounds = panel?.getBoundingClientRect()
          return button && bounds && panel.scrollTop > previous && button.top >= bounds.top && button.bottom <= bounds.bottom + 1
        }, start, { timeout: 4000 })
        await closeRule(narrowOrigin)
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'dev-workbench-directory-consistency',
      path: '/__dev/project-skills',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      themeMode: 'light',
      verify: async (page) => {
        const cases = [
          { path: '/__dev/project-skills', selector: '.erp-dev-skills__list > button' },
          { path: '/__dev/ui-design?page=controls&control=business-form-modal', selector: '.erp-control-library-directory nav .erp-directory-item:not([aria-expanded]):visible' },
          { path: '/__dev/integration?view=architecture&architectureTab=relationships', selector: '.erp-dev-relations__catalog button.erp-directory-item' },
        ]
        const selectedSelector = ':is([aria-current="page"], [aria-current="true"], [aria-pressed="true"])'
        const assertRows = async (selector) => {
          await page.mouse.move(0, 0)
          const rows = await page.locator(selector).evaluateAll((nodes) => nodes.map((node) => {
            const style = getComputedStyle(node)
            const label = node.firstElementChild || node
            const labelStyle = getComputedStyle(label)
            return {
              title: label.textContent,
              shared: node.classList.contains('erp-directory-item'),
              group: node.matches('button[aria-expanded]'),
              selected: node.matches('[aria-current="page"], [aria-current="true"], [aria-pressed="true"]'),
              border: parseFloat(style.borderWidth),
              shadow: style.boxShadow,
              background: style.backgroundColor,
              fontWeight: labelStyle.fontWeight,
              height: node.getBoundingClientRect().height,
              multiline: label.getBoundingClientRect().height > parseFloat(labelStyle.lineHeight) + 1,
              overflow: node.scrollWidth > node.clientWidth + 1,
            }
          }))
          assert(rows.length > 1)
          assert.equal(rows.filter((row) => row.selected).length, 1)
          for (const row of rows) {
            assert(row.shared, `${row.title}应使用共享目录样式`)
            assert.equal(row.border, 0, `${row.title}不应单独卡片化`)
            assert.equal(row.shadow, 'none', `${row.title}不叠加选中底线或阴影`)
            assert.equal(row.fontWeight, row.selected || row.group ? '600' : '400')
            if (!row.selected) assert.equal(row.background, 'rgba(0, 0, 0, 0)')
            assert(row.height >= 40 && !row.overflow, `${row.title}应保留点击范围且没有文字溢出`)
          }
          assert.notEqual(rows.find((row) => row.selected).background, 'rgba(0, 0, 0, 0)')
          if (selector === '.erp-dev-skills__list > button') {
            const gap = await page.locator('.erp-dev-skills__list').evaluate((node) => parseFloat(getComputedStyle(node).rowGap))
            assert(gap <= 4, '目录条目不沿用内容卡片的区块间距')
            assert(rows.every((row) => row.multiline ? row.height > 40 : row.height === 40), '单行统一行高，长标题可换行')
          }
          await assertNoHorizontalOverflow(page)
        }
        for (const [index, entry] of cases.entries()) {
          if (index) await page.goto(new URL(entry.path, page.url()).href)
          const items = page.locator(entry.selector)
          await items.nth(1).waitFor()
          await assertRows(entry.selector)
          if (!index) await page.screenshot({ path: path.join(outputDir, 'project-skills-directory.png') })
          const target = items.and(page.locator(':not([aria-expanded])')).nth(1)
          const label = await target.evaluate((node) => (node.querySelector('strong') || node).textContent.trim())
          await target.click()
          await page.locator(`${entry.selector}${selectedSelector}`).filter({ hasText: label }).waitFor()
          await page.reload()
          await page.locator(`${entry.selector}${selectedSelector}`).filter({ hasText: label }).waitFor()
          await assertRows(entry.selector)
          await target.press('Tab')
          const focused = page.locator(`${entry.selector}:focus-visible`)
          assert.equal(await focused.count(), 1)
          assert.equal(await focused.evaluate((node) => getComputedStyle(node).outlineWidth), '2px')
          await page.setViewportSize({ width: 1280, height: 800 })
          await assertRows(entry.selector)
          await page.setViewportSize({ width: 1920, height: 1080 })
        }
      },
    },
    {
      name: 'dev-ui-design-lazy-views',
      path: '/__dev/ui-design?view=specification',
      viewport: { width: 1440, height: 900 },
      expectedConsoleErrorPatterns: erpPreviewExpectedConsoleErrors,
      verify: async (page) => {
        const liveFrame = 'iframe.erp-dev-erp-design-frame'
        const preview = page.locator(`${liveFrame}:visible`)
        const assertPreviewNotLoaded = async () => {
          assert.equal(await page.locator(liveFrame).count(), 0)
          const loaded = await page.evaluate(() => performance
            .getEntriesByType('resource')
            .some((item) => new URL(item.name).pathname === '/erp-design-preview.html'))
          assert.equal(loaded, false, '直接打开说明和组件样例时按需加载演示')
        }
        await page.getByRole('region', { name: '设计说明', exact: true }).locator('.erp-design-document-shell').waitFor()
        await assertPreviewNotLoaded()
        await page.getByRole('navigation', { name: '设计阅读目录' })
          .getByRole('button', { name: '整页、分栏与弹窗', exact: true }).click()
        const containerChoices = page.locator('.erp-feedback-container-choices')
        await expect(containerChoices.getByRole('button')).toHaveCount(5)
        await expect(containerChoices.getByRole('button', { name: /左右分栏 · 连续查阅/u })).toHaveAttribute('aria-pressed', 'true')
        const example = page.getByRole('region', { name: '试一次连续查阅' })
        const recordPreview = example.getByRole('complementary', { name: '采购记录' })
        await expect(recordPreview).toHaveCount(0)
        await example.getByRole('button', { name: /CG-018/u }).press('Space')
        await recordPreview.getByText('已收齐，核对收货单。').waitFor()
        await recordPreview.getByRole('button', { name: '下一条' }).click()
        await recordPreview.getByText('规格调整，原单停止采购。').waitFor()
        await verifyColumnDivider(page, recordPreview)
        await example.screenshot({ path: path.join(outputDir, 'record-preview-example.png'), animations: 'disabled' })
        await recordPreview.getByRole('button', { name: '关闭详情' }).click()
        await recordPreview.waitFor({ state: 'hidden' })
        await example.getByRole('button', { name: /CG-018/u }).click()
        await recordPreview.getByText('已收齐，核对收货单。').waitFor()
        await containerChoices.getByRole('button', { name: /页头分栏 · 双页对照/u }).click()
        const workspace = page.getByRole('region', { name: '试一次独立查询' })
        const left = workspace.getByRole('searchbox', { name: '搜索采购订单' })
        const right = workspace.getByRole('searchbox', { name: '搜索收货记录' })
        await right.fill('短毛绒')
        const workspaceDivider = workspace.getByRole('separator', { name: '调整工作区左栏宽度' })
        await workspaceDivider.press('ArrowLeft')
        await expect(workspaceDivider).toHaveAttribute('aria-valuenow', '49')
        await workspaceDivider.locator('.ant-splitter-bar-dragger').dblclick()
        await expect(workspaceDivider).toHaveAttribute('aria-valuenow', '50')
        await expect(right).toHaveValue('短毛绒')
        await workspace.getByRole('button', { name: /SH-102/u }).click()
        await left.fill('无此材料')
        await workspace.getByText('没有匹配记录，请清除搜索条件').waitFor()
        await left.fill('填充棉')
        await workspace.getByRole('button', { name: /CG-020/u }).press('Enter')
        await expect(right).toHaveValue('短毛绒')
        await expect(workspace.getByRole('button', { name: /SH-102/u })).toHaveAttribute('aria-pressed', 'true')
        await containerChoices.getByRole('button', { name: /左右分栏 · 连续查阅/u }).click()
        await recordPreview.getByText('已收齐，核对收货单。').waitFor()
        await containerChoices.getByRole('button', { name: /页头分栏 · 双页对照/u }).click()
        await expect(left).toHaveValue('填充棉')
        await expect(workspace.getByRole('button', { name: /CG-020/u })).toHaveAttribute('aria-pressed', 'true')
        await assertNoHorizontalOverflow(page, '详情与页头分栏对照')
        await assertPreviewNotLoaded()
        await chooseUIDesignReading(page, '设计依据')
        await page.getByRole('region', { name: '设计依据', exact: true }).locator('.erp-design-document-shell').waitFor()
        await assertPreviewNotLoaded()

        await page.goto(new URL('/__dev/ui-design?page=controls', page.url()).href)
        await page.getByRole('region', { name: '组件设计', exact: true }).waitFor()
        assert.equal(await page.getByRole('tab', { name: '组件样例', exact: true }).getAttribute('aria-selected'), 'true')
        await assertPreviewNotLoaded()
        await page.getByRole('tab', { name: '可交互设计', exact: true }).click()
        await chooseUIDesignMode(page, '登录页')
        await preview.waitFor()
        const originalFrame = await preview.elementHandle()
        const frame = page.frameLocator(liveFrame)
        const account = frame.getByPlaceholder('请输入账号')
        await account.fill('retained-preview')
        const tabs = page.locator('.erp-dev-ui-design-header')
        const before = await tabs.boundingBox()
        await chooseUIDesignReading(page, '设计说明')
        await page.getByRole('region', { name: '设计说明', exact: true }).locator('.erp-design-document-shell').waitFor()
        const general = page.getByRole('group', { name: '按适用范围查找主题' }).getByRole('button', { name: /^通用原则/u })
        await general.click()
        await page.waitForURL(({ searchParams }) => searchParams.get('scope') === '通用原则')
        await page.getByRole('tab', { name: '可交互设计', exact: true }).click()
        await preview.waitFor()
        assert.equal(new URL(page.url()).searchParams.has('scope'), false)
        assert(await originalFrame.evaluate((node) => node.isConnected && !node.closest('[hidden]')), '已打开的原型保持挂载')
        assert.equal(await account.inputValue(), 'retained-preview')
        const after = await tabs.boundingBox()
        for (const key of ['x', 'y', 'width', 'height']) {
          assert(Math.abs(after[key] - before[key]) <= 1, `切换查看方式保持标题栏 ${key}`)
        }
        await page.getByRole('button', { name: /重置演示/u }).click()
        await account.waitFor()
        assert.notEqual(await account.inputValue(), 'retained-preview')
        await assertNoHorizontalOverflow(page)
        await chooseUIDesignReading(page, '设计说明')
        await expect(general).toHaveAttribute('aria-pressed', 'true')
        assert.equal(new URL(page.url()).searchParams.get('scope'), '通用原则')

        await page.goto(new URL('/__dev/ui-design?view=specification&read=reference#workbench-patterns', page.url()).href)
        const examples = page.getByRole('table').filter({
          has: page.getByRole('columnheader', { name: '对应入口', exact: true }),
        })
        const references = [
          ['质量门禁 · 门禁目录', '/__dev/quality-gates?view=governance&filter=all'],
          ['诊断记录', '/__dev/quality-gates?view=run'],
          ['环境核验', '/__dev/delivery?view=environments'],
          ['本地覆盖报告', '/__dev/testing?view=coverage'],
          ['需求变更', '/__dev/product-core'],
          ['生产业务场景', '/__dev/flow-explorer?scene=production_to_inventory'],
        ]
        await examples.waitFor()
        for (const [name, href] of references) {
          assert.equal(await examples.getByRole('link', { name, exact: true }).getAttribute('href'), href)
        }
        await examples.getByRole('link', { name: '生产业务场景', exact: true }).click()
        await expect(page.getByRole('group', { name: '业务链主线和条件分支' })).toBeVisible()
        await page.goBack()
        await examples.getByRole('link', { name: '需求变更', exact: true }).click()
        await page.getByRole('heading', { name: '需求变更', exact: true }).waitFor()
        await expect(page.getByRole('textbox', { name: '搜索需求变更' })).toBeVisible()
        await page.goBack()
        await examples.waitFor()
      },
    },
    {
      name: 'dev-ui-design-page-layout-map',
      path: '/__dev/ui-design?view=specification&topic=layout',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const layout = page.locator('#design-layout .erp-design-layout')
        await layout.waitFor()
        const mapNotes = page.getByRole('complementary', { name: '图解要点' })
        const mapLinks = mapNotes.getByRole('link')
        const areas = ['navigation', 'header', 'tabs', 'filters', 'actions', 'record', 'table', 'chart', 'help']
        assert.equal(await layout.locator('[data-guide-region]').count(), areas.length)
        for (const key of areas) {
          const area = layout.locator(`[data-guide-region="${key}"]`)
          await area.click()
          await area.locator('button[aria-pressed="true"]').first().waitFor()
          assert.ok((await mapNotes.getByRole('status').innerText()).trim())
          assert.equal(await mapLinks.count(), 2)
        }
        const tableRows = layout.locator('[data-guide-region="table"] tbody tr[data-row-key]')
        const statuses = await tableRows.locator('td:last-child').allTextContents()
        const bars = await layout.locator('.erp-design-layout-chart > div').allTextContents()
        assert.ok(statuses.length > 1)
        assert.deepEqual(bars, [...new Set(statuses)].map((status) => `${status}${statuses.filter((value) => value === status).length} 笔`))
        await layout.getByRole('button', { name: /搜索与筛选/ }).press('Enter')
        await page.waitForFunction(() => document.activeElement?.hasAttribute('data-guide-explanation'))
        await page.keyboard.press('Tab')
        assert.equal(await mapLinks.first().evaluate((link) => link === document.activeElement), true)
        await mapNotes.getByRole('link', { name: '搜索与筛选联动样例' }).click()
        await page.getByRole('heading', { name: '搜索与筛选联动', exact: true }).waitFor()
        await page.goBack()
        await layout.locator('[data-guide-region="filters"][data-active="true"]').waitFor()
        await mapNotes.getByRole('link', { name: '规范 · 桌面筛选浮层' }).click()
        await page.getByRole('article', { name: '电脑版筛选气泡' }).waitFor()
        await page.goBack()
        await layout.locator('[data-guide-region="filters"][data-active="true"]').waitFor()
        await page.setViewportSize({ width: 390, height: 844 })
        await layout.locator('[data-guide-region="chart"]').click()
        await mapNotes.getByRole('link', { name: '控制台图形目录' }).click()
        await page.getByRole('navigation', { name: '图形目录', exact: true }).waitFor()
        await page.goBack()
        await layout.locator('[data-guide-region="chart"][data-active="true"]').waitFor()
        await page.waitForFunction(() => {
          const link = document.activeElement
          const reader = link?.closest('.erp-design-document-content')
          if (link?.dataset.layoutLink !== 'example' || !reader) return false
          const bounds = link.getBoundingClientRect()
          const panelBounds = reader.getBoundingClientRect()
          return bounds.top >= panelBounds.top - 1 && bounds.bottom <= panelBounds.bottom + 1
        })
        await assertNoHorizontalOverflow(page)
        for (const width of [320, 1024]) {
          await page.setViewportSize({ width, height: 844 })
          const clipped = await layout.locator('[data-guide-region]').evaluateAll((regions) => regions
            .filter((region) => region.scrollWidth > region.clientWidth + 1)
            .map((region) => region.dataset.guideRegion))
          assert.deepEqual(clipped, [], `${width}px 位置图的查询、表格和标注均可读`)
        }
      },
    },
    {
      name: 'dev-ui-design-reading-details',
      path: '/__dev/ui-design?view=specification&topic=layout',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await page
          .getByRole('heading', { name: '设计与组件', exact: true })
          .waitFor()
        await chooseUIDesignReading(page, '设计说明')
        const directory = page.getByRole('navigation', { name: '设计阅读目录' })
        const panel = page.locator('.erp-design-document-content:visible')
        const search = page.getByRole('textbox', { name: '搜索图解、章节或正文' })
        const select = async (title) => {
          const button = directory.getByRole('button', {
            name: title,
            exact: true,
          })
          await button.click()
          await directory
            .locator('[aria-current="page"]')
            .getByText(title, { exact: true })
            .waitFor()
          assert.equal(await button.getAttribute('aria-current'), 'page')
          assert.equal(await panel.evaluate((node) => node.scrollTop), 0)
        }
        const diagram = page.locator('.erp-markdown-mermaid__canvas > svg')
        await page
          .getByRole('heading', { name: '采购订单整页位置图' })
          .waitFor()
        assert.equal(
          await page.locator('.erp-design-prose:visible').count(),
          0,
          '图解不同时堆叠完整规范'
        )
        const { specification } = splitDesignContract(await readFile(new URL('../../../docs/design/ui-design/交互设计说明.md', import.meta.url), 'utf8'))
        const topics = getUIDesignTopics('specification', readUIDesignChapters(specification))
        const groups = Array.from(Map.groupBy(topics, ({ group }) => group), ([title, entries]) => ({
          title,
          topics: [...new Set(entries.map((entry) => entry.workCenter ? '工作中心' : entry.title))],
        }))
        const directoryScroll = directory.locator('.erp-design-document-toc')
        const displayedGroups = await directoryScroll.locator(':scope > .erp-directory-group').evaluateAll((nodes) => nodes.map((node) => ({
          title: node.querySelector(':scope > button[aria-expanded]').textContent.trim(),
          topics: [...node.querySelectorAll(':scope > .erp-directory-branch > button')].map((entry) => entry.querySelector('.erp-design-topic-title').textContent.trim()),
        })))
        assert.deepEqual(displayedGroups, groups, '目录按正式图解主题分组')
        const chapterIndex = directoryScroll.locator('.erp-design-reading-chapter')
        assert.equal(await chapterIndex.count(), 0, '主题目录不重复展示原文目录')
        await directory.getByRole('button', { name: '完整章节' }).click()
        assert.equal(await chapterIndex.count(), readUIDesignChapters(specification).length)
        const branches = readUIDesignChapters(specification).filter(({ sections }) => sections.length)
        assert.equal(await directoryScroll.locator('.erp-directory-group').count(), branches.length)
        await directory.getByRole('button', { name: '全部收起' }).click()
        await expect(directoryScroll.locator('.erp-directory-branch:visible')).toHaveCount(0)
        await directory.getByRole('button', { name: '全部展开' }).click()
        await expect(directoryScroll.locator('.erp-directory-branch:visible')).toHaveCount(branches.length)
        await directory.getByRole('button', { name: '主题目录' }).click()
        const layout = page.locator('.erp-design-layout')
        const geometry = await layout.evaluate((node) => ({
          sidebar: node
            .querySelector('.erp-design-layout-sidebar')
            .getBoundingClientRect().width,
          account: node
            .querySelector('.erp-design-layout-account')
            .getBoundingClientRect().height,
          padding: getComputedStyle(
            node.querySelector('.erp-design-layout-content')
          ).paddingLeft,
          gap: getComputedStyle(node.querySelector('.erp-design-layout-content')).rowGap,
        }))
        assert.deepEqual(geometry, {
          sidebar: 206,
          account: 46,
          padding: '8px',
          gap: '6px',
        })

        await search.fill('不存在的图解')
        await search.press('Enter')
        await page.getByText('没有匹配的图解或规则', { exact: true }).waitFor()
        assert.equal(
          await directory
            .getByRole('button', { name: '页面骨架', exact: true })
            .count(),
          0
        )
        await page.reload()
        await search.waitFor()
        assert.equal(await search.inputValue(), '不存在的图解')
        await directory.getByRole('button', { name: '清除搜索', exact: true }).click()
        await page.waitForFunction(() => {
          const search = document.activeElement
          return search?.getAttribute('aria-label') === '搜索图解、章节或正文' && search.value === ''
        })
        await search.fill('返回')
        await search.press('Enter')
        await page.waitForURL((url) => url.searchParams.get('q') === '返回')
        await directory
          .getByRole('button', { name: '查找、下钻与返回', exact: true })
          .waitFor()
        await select('查找、下钻与返回')
        assert.equal(await search.inputValue(), '返回')
        await diagram.waitFor()
        const calloutNotes = page.getByRole('complementary', { name: '图解要点' })
        const returnMarker = page.getByRole('button', { name: '图解 3：回到原列表', exact: true })
        const returnNote = calloutNotes.getByRole('button', { name: '3 回到原列表', exact: true })
        const pressed = page.locator('[aria-pressed="true"]')
        await returnNote.press('Enter')
        await returnMarker.and(pressed).waitFor()
        const recordMarker = page.getByRole('button', { name: '图解 2：选中具体记录', exact: true })
        const recordNote = calloutNotes.getByRole('button', { name: '2 选中具体记录', exact: true })
        await recordMarker.click()
        await recordNote.and(pressed).waitFor()
        assert.equal(await returnNote.getAttribute('aria-pressed'), 'false')
        const query = page.getByRole('textbox', { name: '示例查询条件' })
        await query.fill('没有这个订单')
        await query.press('Enter')
        await page.getByText('没有匹配的样例订单', { exact: true }).waitFor()
        await query.fill('B')
        await query.press('Enter')
        const detailTrigger = page.getByRole('button', { name: '查看样例订单 B详情', exact: true })
        await detailTrigger.press('Enter')
        const sampleDetailTitle = page.getByRole('heading', { name: '样例订单 B · 详情', exact: true })
        await sampleDetailTitle.waitFor()
        assert(await sampleDetailTitle.evaluate((node) => node === document.activeElement), '打开具体详情后聚焦对象')
        await page.goBack()
        assert.equal(await query.inputValue(), 'B')
        assert(await detailTrigger.evaluate((node) => node === document.activeElement), '返回恢复原记录入口焦点')
        assert.equal(await detailTrigger.locator('..').getAttribute('data-selected'), 'true')
        await page.getByRole('group', { name: '当前图解的规范来源' }).getByRole('button', { name: '查找与返回的主线', exact: true }).click()
        await page.goBack()
        assert.equal(await query.inputValue(), 'B')
        assert.equal(await recordNote.getAttribute('aria-pressed'), 'true')
        await page.reload()
        assert.equal(await recordNote.getAttribute('aria-pressed'), 'true', '刷新恢复图解定位')

        await search.locator('xpath=..').getByRole('button', { name: '清除搜索', exact: true }).click()
        await select('整页、分栏与弹窗')
        const containerChoices = page.locator('.erp-feedback-container-choices')
        const modalChoice = containerChoices.getByRole('button', { name: /弹窗 · 局部选择/ })
        await modalChoice.click()
        assert.equal(await modalChoice.getAttribute('aria-pressed'), 'true')
        const sourceDemo = page.getByRole('region', { name: '试一次局部来源选择' })
        const sourceTrigger = sourceDemo.getByRole('button', { name: '选择演示材料', exact: true })
        const sourceDialog = page.getByRole('dialog').filter({ hasText: '从演示材料库添加' })
        const sourceResult = sourceDemo.getByLabel('来源选择示例结果', { exact: true })
        const firstMaterial = sourceDialog.locator('tbody tr.ant-table-row').first().getByRole('checkbox')
        const referenceRequests = []
        page.on('request', (request) => {
          if (/\/rpc(?:\/|$)/u.test(new URL(request.url()).pathname)) referenceRequests.push(request.url())
        })
        await sourceTrigger.press('Enter')
        await firstMaterial.check()
        await sourceDialog.getByRole('button', { name: '取消', exact: true }).click()
        await sourceDialog.waitFor({ state: 'hidden' })
        await waitForFiniteAnimations(page)
        assert(await sourceTrigger.evaluate((node) => node === document.activeElement), '取消后回到局部来源选择入口')
        assert.equal(await sourceResult.innerText(), '尚未添加材料')
        await sourceTrigger.press('Enter')
        assert.equal(await firstMaterial.isChecked(), false, '重开来源弹窗清除上次暂选')
        await firstMaterial.check()
        await sourceDialog.getByRole('button', { name: '添加到演示结果', exact: true }).click()
        await sourceDialog.waitFor({ state: 'hidden' })
        assert.equal(await sourceResult.innerText(), '已添加 1 条：短毛绒')
        assert.deepEqual(referenceRequests, [], '局部来源样例使用本地候选')
        const drawerChoice = containerChoices.getByRole('button', { name: /办理分栏 · 任务/ })
        await drawerChoice.click()
        assert.equal(await drawerChoice.getAttribute('aria-pressed'), 'true')
        await page.getByText(/办理时锁定当前对象，关闭前保护未保存的输入/u).waitFor()
        assert.equal(await sourceDemo.isVisible(), false)
        await modalChoice.click()
        assert.equal(await sourceResult.innerText(), '已添加 1 条：短毛绒', '切换容器不丢已确认样例')
        // Use a short viewport so this chapter exercises independent scrolling.
        await page.setViewportSize({ width: 1440, height: 700 })
        await waitForFiniteAnimations(page, { selector: '.erp-design-document-shell' })
        const beforePanelScroll = await directory.evaluate(
          (node) => node.scrollTop
        )
        await panel.evaluate((node) => {
          node.scrollTop = node.scrollHeight
        })
        assert((await panel.evaluate((node) => node.scrollTop)) > 0)
        assert.equal(
          await directory.evaluate((node) => node.scrollTop),
          beforePanelScroll
        )
        await select('弹窗结构与尺寸')
        await page
          .getByRole('heading', { name: '弹窗结构与尺寸', exact: true })
          .waitFor()
        assert.equal(await panel.evaluate((node) => node.scrollTop), 0)
        await page.goBack()
        await page
          .getByRole('heading', { name: '整页、分栏与弹窗', exact: true })
          .waitFor()
        await page.goForward()
        await page.reload()
        await page
          .getByRole('heading', { name: '弹窗结构与尺寸', exact: true })
          .waitFor()
        assert.equal(
          await directory
            .getByRole('button', { name: '弹窗结构与尺寸', exact: true })
            .getAttribute('aria-current'),
          'page'
        )
        await page.setViewportSize({ width: 1440, height: 900 })
        await select('状态与异常恢复')
        await diagram.waitFor()
        const phone = page.getByRole('region', { name: '手机页面状态样例' })
        await page.getByRole('button', { name: '完成读取', exact: true }).click()
        await phone.getByRole('button', { name: '选择核对样品资料', exact: true }).click()
        await page.locator('.erp-design-state-tools .ant-select-selector').click()
        await page.locator('.ant-select-dropdown:visible').getByText('刷新失败', { exact: true }).click()
        await phone.getByText('刷新失败，仍显示上次结果', { exact: true }).waitFor()
        await phone.getByText('当前选择：核对样品资料', { exact: true }).waitFor()
        await phone.getByRole('button', { name: '重试读取', exact: true }).click()
        await phone.getByText('刷新失败，仍显示上次结果', { exact: true }).waitFor({ state: 'hidden' })
        await phone.getByText('当前选择：核对样品资料', { exact: true }).waitFor()

        await select('数据与可视化')
        await diagram.waitFor()
        assert.equal(
          await page.locator('.erp-design-visual-options figure').count(),
          3
        )
        await page
          .getByRole('button', {
            name: '全屏查看数据与可视化原理图',
            exact: true,
          })
          .click()
        await page
          .getByRole('dialog', {
            name: '数据与可视化原理图全屏查看',
            exact: true,
          })
          .waitFor()
        await page.keyboard.press('Escape')
        await page
          .getByRole('dialog', {
            name: '数据与可视化原理图全屏查看',
            exact: true,
          })
          .waitFor({ state: 'hidden' })
        await select('窄屏与动效')
        await diagram.waitFor()
        const fields = await page
          .locator('.erp-design-responsive-demo .erp-design-wire-fields')
          .innerText()
        await page.getByText('窄屏排列', { exact: true }).click()
        assert(
          await page
            .locator('.erp-design-responsive-demo.is-narrow')
            .isVisible()
        )
        assert.equal(
          await page
            .locator('.erp-design-responsive-demo .erp-design-wire-fields')
            .innerText(),
          fields
        )
        assert(await directory.isVisible())
        await select('文字与对齐')
        await page.locator('.erp-design-type-figure').waitFor()

        const rules = page.getByRole('group', { name: '当前图解的规范来源' })
        const visualRule = rules.getByRole('button', { name: '复合信息与上下布局', exact: true })
        await expect(page.getByRole('button', { name: '返回图解', exact: true })).toHaveCount(0)
        const prose = page.locator('.erp-design-prose:visible')
        const visualSection = prose.getByRole('heading', { name: '复合信息与上下布局', exact: true })
        await search.fill('文字与对齐')
        await search.press('Enter')
        await page.waitForURL((url) => url.searchParams.get('q') === '文字与对齐')
        await select('文字与对齐')
        await visualRule.scrollIntoViewIfNeeded()
        const guideScroll = await panel.evaluate((node) => node.scrollTop)
        await visualRule.press('Enter')
        await visualSection.waitFor()
        assert.equal(await prose.getByRole('heading', { name: '高保真视觉合同 / Visual Contract' }).count(), 0)
        assert(await page.locator('.erp-design-type-figure').isVisible(), '展开规则时图解保持可用')
        assert(await prose.evaluate((node) => document.activeElement === node), '从键盘展开后聚焦规则')
        assert.equal(await search.inputValue(), '文字与对齐', '展开不改变图解搜索')
        await page.goBack()
        await prose.waitFor({ state: 'hidden' })
        assert.equal(await search.inputValue(), '文字与对齐')
        await page.goForward()
        await visualSection.waitFor()
        await page.goBack()
        await prose.waitFor({ state: 'hidden' })
        assert.equal(await search.inputValue(), '文字与对齐')
        assert(Math.abs(await panel.evaluate((node) => node.scrollTop) - guideScroll) <= 1, '收起规则恢复正文滚动位置')
        assert(await visualRule.evaluate((node) => document.activeElement === node), '收起后焦点回到规则入口')
        await visualRule.click()
        await visualSection.waitFor()
        const typography = await prose.evaluate((node) => ({
          title: Number.parseFloat(
            getComputedStyle(node.querySelector('h3')).fontSize
          ),
          paragraphLineHeight: Number.parseFloat(
            getComputedStyle(node.querySelector('p')).lineHeight
          ),
          firstColumn: node.querySelector('td').getBoundingClientRect().width,
          cellPadding: Number.parseFloat(
            getComputedStyle(node.querySelector('td')).paddingLeft
          ),
        }))
        assert(typography.title >= 16 && typography.paragraphLineHeight >= 22)
        assert(
          typography.firstColumn >= 150 && typography.cellPadding >= 10,
          '表格名称列不能退化为窄竖排'
        )
        await page.goto(new URL('/__dev/ui-design?view=specification&read=reference&chapter=图解阅读--illustrated-reading', page.url()).href)
        const chapterEntries = page.getByRole('navigation', { name: '本章入口' })
        await chapterEntries.getByRole('button', { name: '本章开头', exact: true }).click()
        await prose
          .getByRole('link', { name: '设计依据：空间与密度', exact: true })
          .click()
        await page.waitForURL(
          (url) =>
            url.searchParams.get('view') === 'rationale' &&
            url.hash === '#spacing-and-density'
        )
        await chapterEntries.getByRole('button', { name: '本章开头', exact: true }).click()
        const heading = prose.getByRole('heading', {
          name: /空间与密度的设计依据/,
        })
        await heading.waitFor()
        assert(
          await heading.evaluate((node) => {
            const rect = node.getBoundingClientRect()
            return rect.top >= 0 && rect.top < innerHeight / 2
          }),
          '跨文档锚点必须显示完整标题'
        )
        await search.fill('留白')
        await search.press('Enter')
        await page.goBack()
        await heading.waitFor()
        assert.equal(await search.inputValue(), '留白', '从搜索结果返回锚点时保留关键词')
        await page.reload()
        await heading.waitFor()
        assert.equal(await search.inputValue(), '留白')
        await search.locator('..').getByRole('button', { name: '清除搜索', exact: true }).click()
        await expect(search).toHaveValue('')
        await heading.waitFor()
        await page.goBack()
        await directory.getByRole('button', { name: '主题目录' }).click()
        await select('间距与密度')
        const slider = page.getByRole('slider', { name: '对比页面边距' })
        const sample = page.locator('.erp-design-spacing-page').first()
        assert.deepEqual(await sample.evaluate((node) => {
          const [header, operations, panel] = node.children
          const edge = panel.getBoundingClientRect().left + panel.clientLeft
          return [
            getComputedStyle(node).paddingLeft,
            operations.getBoundingClientRect().top - header.getBoundingClientRect().bottom,
            panel.getBoundingClientRect().top - operations.getBoundingClientRect().bottom,
            panel.querySelector('table').getBoundingClientRect().top - panel.getBoundingClientRect().top - panel.clientTop,
            operations.querySelector('.erp-design-demo-search').getBoundingClientRect().left - edge,
            panel.querySelector('table').getBoundingClientRect().left - edge,
            getComputedStyle(panel.lastElementChild).padding,
          ]
        }), ['8px', 6, 6, 0, 12, 0, '8px 10px'], '设计样例须按真实尺寸画出外距、区块间距、查询、表格和分页')
        await slider.focus()
        await slider.press('Home')
        assert.equal(await slider.getAttribute('aria-valuenow'), '4')
        assert.equal(
          await page
            .locator('.erp-design-spacing-page')
            .nth(1)
            .evaluate((node) => getComputedStyle(node).paddingLeft),
          '4px'
        )
        await rules.getByRole('button', { name: '各区域的留白依据', exact: true }).click()
        await prose.getByRole('heading', { name: /各区域的留白依据/u }).waitFor()
        await page.goBack()
        await slider.waitFor()
        assert.equal(await slider.getAttribute('aria-valuenow'), '4', '返回原主题保留图解参数')
        await page.getByRole('button', { name: '对齐当前基准' }).click()
        assert.equal(await slider.getAttribute('aria-valuenow'), '8')
        await select('平面与层次')
        await page.getByText('去掉分层作对照', { exact: true }).click()
        assert(
          await page.getByRole('radio', { name: '去掉分层作对照' }).isChecked()
        )
        const matchingSurfaces = () =>
          page.locator('.erp-design-surface-figure').evaluate((node) => {
            const read = (selector) =>
              getComputedStyle(node.querySelector(selector)).backgroundColor
            return (
              read('.erp-design-surface-page') ===
              read('.erp-design-surface-content')
            )
          })
        assert(await matchingSurfaces())
        await page.getByText('当前分层', { exact: true }).click()
        assert(!(await matchingSurfaces()))
        await assertNoHorizontalOverflow(page, '图解阅读器')
        await page.setViewportSize({ width: 1024, height: 768 })
        await select('整页、分栏与弹窗')
        await containerChoices.waitFor()
        await assertNoHorizontalOverflow(page, '窄桌面图解阅读器')
        assert(
          await panel.evaluate(
            (node) => node.scrollWidth <= node.clientWidth + 1
          ),
          '窄桌面内容不能产生整栏横向滚动'
        )
        await page.setViewportSize({ width: 390, height: 844 })
        await page.goto(new URL('/__dev/ui-design?view=specification&topic=navigation&point=record', page.url()).href)
        await directory.waitFor()
        const searchBox = await search.boundingBox()
        const directoryBox = await directory.boundingBox()
        assert(searchBox && directoryBox && searchBox.y + searchBox.height <= directoryBox.y, '窄屏搜索与目录分行呈现')
        assert.equal(await recordMarker.getAttribute('aria-pressed'), 'true')
        const markerBox = await recordMarker.boundingBox()
        assert(markerBox.width >= 44 && markerBox.height >= 44, '窄屏标注点击区至少 44px')
        assert(await panel.evaluate((node) => node.clientWidth > 340 && node.scrollWidth <= node.clientWidth + 1), '目录常驻时保留正文可读宽度')
        await returnMarker.click()
        await returnNote.and(pressed).waitFor()
        await search.fill('文字与对齐')
        await search.press('Enter')
        await directory.getByRole('button', { name: '文字与对齐', exact: true }).click()
        assert.equal(await search.inputValue(), '文字与对齐', '窄屏返回正文保留搜索词')
        await page.waitForFunction(() => document.activeElement?.dataset.readingFocus === 'content', undefined, { timeout: 5000 })
        assert(await panel.evaluate((node) => node === document.activeElement), '从窄屏目录转到正文')
        await rules.getByRole('button', { name: '复合信息与上下布局', exact: true }).click()
        await visualSection.waitFor()
        assert(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), '规则表只在自身范围内横向滚动')
        await assertNoHorizontalOverflow(page, '390px 图解阅读器')
        await page.goBack()
        await prose.waitFor({ state: 'hidden' })
      },
    },
  ]
}
