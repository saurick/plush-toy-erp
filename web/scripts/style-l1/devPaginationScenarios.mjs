import { expect } from 'playwright/test'
import { chooseWorkspaceTool } from './devWorkspaceNavigation.mjs'
import { TASK_HANDLING_PAGE_SIZE, TASK_HANDLING_ROWS } from '../../src/dev-workbench/config/devTaskHandling.mjs'
import { getContrastRatio, parseRgb } from './colorAssertions.mjs'
import { captureBusinessView } from './businessViewDetailAssertions.mjs'
import { usageRow } from './devSampleUsageAssertions.mjs'

export function createDevPaginationScenarios({ assert, assertNoHorizontalOverflow, outputDir }) {
  return [{
    name: 'dev-ui-shared-pagination',
    path: '/__dev/ui-design?page=controls&control=pagination',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      const businessRequests = []
      page.on('request', (request) => {
        if (new URL(request.url()).pathname.startsWith('/rpc/')) businessRequests.push(request.url())
      })
      const stage = page.locator('.erp-control-library-stage')
      const pager = stage.locator('.app-pagination')
      const rows = stage.locator('tbody tr.ant-table-row')
      const result = stage.getByLabel('分页示例结果', { exact: true })
      const selectState = async (name) => stage.getByRole('radio', { name, exact: true }).locator('..').click()
      const expectSharedFooter = async () => {
        const footer = await pager.evaluate((node) => {
          const item = node.querySelector('.ant-pagination-item:not(.ant-pagination-item-active)')
          const active = node.querySelector('.ant-pagination-item-active')
          const style = getComputedStyle(node)
          return {
            margin: style.margin,
            gap: item.getBoundingClientRect().left - active.getBoundingClientRect().right,
            itemBackground: getComputedStyle(item).backgroundColor,
            activeBackground: getComputedStyle(active).backgroundColor,
          }
        })
        assert.equal(footer.margin, '0px')
        assert.equal(footer.gap, 4)
        assert.equal(footer.itemBackground, 'rgba(0, 0, 0, 0)')
        assert.notEqual(footer.activeBackground, footer.itemBackground)
      }
      const expectRange = async (text, rowCount, first) => {
        await pager.getByText(text, { exact: true }).waitFor()
        assert.equal(await rows.count(), rowCount)
        if (first) assert.equal(await result.innerText(), `当前页首项：演示记录 ${first}`)
        const dimensions = await pager.evaluate((node) => {
          const box = node.getBoundingClientRect()
          const children = [...node.children].filter((child) => child.getBoundingClientRect().width > 0)
          return {
            overflow: node.scrollWidth - node.clientWidth,
            childrenInside: children.every((child) => {
              const rect = child.getBoundingClientRect()
              return rect.left >= box.left - 1 && rect.right <= box.right + 1 && rect.bottom <= box.bottom + 1
            }),
          }
        })
        assert(dimensions.overflow <= 1 && dimensions.childrenInside, `分页内容应在自身边界内：${JSON.stringify(dimensions)}`)
      }

      const checkJumpControls = async (kind) => {
        const next = pager.locator('.ant-pagination-jump-next')
        await next.focus()
        await expect(next).toBeFocused()
        await next.press('Enter')
        await expectRange('第 51-60 条 / 共 123 条', 10, '051')
        assert.equal(await pager.locator('.ant-pagination-item-ellipsis').count(), 2, '中间页应同时提供前后跳页')
        await page.mouse.move(0, 0)
        await captureBusinessView(page, pager, `pagination-${kind}`, 1920, outputDir)
        const previous = pager.locator('.ant-pagination-jump-prev')
        await previous.hover()
        await expect.poll(() => previous.locator('.ant-pagination-item-link-icon').evaluate((node) => getComputedStyle(node).opacity)).toBe('1')
        await expect.poll(() => previous.locator('.ant-pagination-item-ellipsis').evaluate((node) => getComputedStyle(node).opacity)).toBe('0')
        await previous.click()
        await expectRange('第 1-10 条 / 共 123 条', 10, '001')
      }

      await expectRange('第 1-10 条 / 共 123 条', 10, '001')
      await expectSharedFooter()
      await checkJumpControls('table')
      await selectState('独立分页')
      await expectSharedFooter()
      await checkJumpControls('standalone')
      await selectState('表格内分页')
      await pager.locator('.ant-pagination-item-2').focus()
      await page.keyboard.press('Enter')
      await expectRange('第 11-20 条 / 共 123 条', 10, '011')
      await pager.locator('.ant-select-selector').click()
      await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByText('20 条/页', { exact: true }).click()
      await expectRange('第 1-20 条 / 共 123 条', 20, '001')
      await pager.getByRole('button', { name: '下一页', exact: true }).click()
      await expectRange('第 21-40 条 / 共 123 条', 20, '021')
      await selectState('独立分页')
      assert.equal(await pager.count(), 1, '切换呈现方式不重复创建分页条')
      await expectRange('第 21-40 条 / 共 123 条', 20, '021')
      await pager.locator('.ant-pagination-item-7').click()
      await expectRange('第 121-123 条 / 共 123 条', 3, '121')
      assert(await pager.getByRole('button', { name: '下一页', exact: true }).isDisabled())

      await selectState('加载中')
      await stage.getByText('正在读取，保留当前内容', { exact: true }).waitFor()
      assert(await pager.getByRole('button', { name: '上一页', exact: true }).isDisabled())
      assert(await pager.getByRole('combobox', { name: '每页示例条数', exact: true }).isDisabled())
      assert.equal(await rows.count(), 3, '加载中保留已经读取的行')
      await selectState('加载失败')
      await stage.getByRole('alert').waitFor()
      await expectRange('第 121-123 条 / 共 123 条', 3, '121')
      await stage.getByRole('button', { name: '重试', exact: true }).click()
      assert.equal(await stage.getByRole('alert').count(), 0)
      await expectRange('第 121-123 条 / 共 123 条', 3, '121')

      await selectState('单页')
      await expectRange('第 1-7 条 / 共 7 条', 7, '001')
      assert(await pager.getByRole('button', { name: '上一页', exact: true }).isDisabled())
      assert(await pager.getByRole('button', { name: '下一页', exact: true }).isDisabled())
      await selectState('空列表')
      await expectRange('第 0-0 条 / 共 0 条', 0)
      await stage.getByText('没有符合条件的记录', { exact: true }).waitFor()
      await stage.getByRole('button', { name: '恢复初始内容', exact: true }).click()
      await expectRange('第 1-10 条 / 共 123 条', 10, '001')
      await selectState('仅上下页')
      const adjacent = stage.getByRole('group', { name: '示例上下页', exact: true })
      await expect(adjacent.getByRole('status')).toHaveText('本页 10 项')
      await expect(adjacent.getByRole('button', { name: '上一页', exact: true })).toBeDisabled()
      await expect(adjacent.getByRole('button')).toHaveCount(2)
      await adjacent.getByRole('button', { name: '下一页', exact: true }).press('Enter')
      await expect(result).toHaveText('当前页首项：演示记录 011')
      await selectState('单页')
      await expect(adjacent.getByRole('status')).toHaveText('本页 7 项')
      await expect(adjacent.getByRole('button')).toHaveCount(0)
      await page.reload()
      await expectRange('第 1-10 条 / 共 123 条', 10, '001')
      assert.deepEqual(businessRequests, [], '分页示例不读取或写入业务数据')
      await assertNoHorizontalOverflow(page)

      await chooseWorkspaceTool(page, '岗位与任务')
      const taskPager = page.locator('.erp-dev-task-catalog .app-pagination')
      const size = TASK_HANDLING_PAGE_SIZE
      const total = TASK_HANDLING_ROWS.length
      assert(total > size, '岗位与任务需要跨页样例')
      await expect(taskPager.getByText(`第 1-${size} 条 / 共 ${total} 条`, { exact: true })).toBeVisible()
      await expect(taskPager.getByRole('combobox')).toHaveCount(1)
      await expect(page.locator('.erp-dev-task-catalog tr[data-task-entry]')).toHaveCount(size)
      await captureBusinessView(page, taskPager, 'pagination-task-list', 1920, outputDir)

      await page.setViewportSize({ width: 390, height: 844 })
      await expect(taskPager.locator('.ant-pagination-simple-pager')).toBeVisible()
      assert(await taskPager.evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
      await taskPager.getByRole('button', { name: '下一页', exact: true }).click()
      const end = Math.min(2 * size, total)
      await expect(taskPager.getByText(`第 ${size + 1}-${end} 条 / 共 ${total} 条`, { exact: true })).toBeVisible()
      await expect(page.locator('.erp-dev-task-catalog tr[data-task-entry]')).toHaveCount(end - size)
    },
  }, {
    name: 'dev-ui-mobile-list-continuation',
    path: '/__dev/ui-design?page=controls&control=components',
    viewport: { width: 1440, height: 900 },
    verify: async (page) => {
      const requests = []
      page.on('request', (request) => {
        if (new URL(request.url()).pathname.startsWith('/rpc/')) requests.push(request.url())
      })

      const directory = page.getByRole('navigation', { name: '组件设计目录' })
      const result = directory.getByRole('button', { name: '手机长列表续读', exact: true })
      const search = page.getByRole('textbox', { name: '搜索组件设计', exact: true })
      await search.fill('MobileListContinuation')
      await search.press('Enter')
      await page.waitForURL((url) => url.searchParams.get('controlq') === 'MobileListContinuation')
      await expect(page.getByRole('status').filter({ hasText: '1 个样例' })).toBeVisible()
      await result.click()
      await page.waitForURL((url) => url.searchParams.get('control') === 'mobile-list-continuation')
      await expect(page.getByRole('heading', { name: '手机长列表续读', exact: true })).toBeVisible()

      const stage = page.getByRole('region', { name: '交互样例', exact: true })
      const usage = page.getByRole('region', { name: '用法要求', exact: true })
      const viewport = stage.locator('[data-sample-part="mobile-list-viewport"]')
      const items = stage.getByRole('list', { name: '演示记录', exact: true }).getByRole('listitem')
      const footer = stage.locator('.erp-mobile-list-continuation')
      const scrollToEnd = () => viewport.evaluate((node) => { node.scrollTop = node.scrollHeight })
      const firstMore = footer.getByRole('button', { name: '再显示 12 条', exact: true })

      await expect(items).toHaveCount(12)
      await usageRow(usage, '点击追加').click()
      await expect(footer).toHaveAttribute('data-sample-usage-highlight', '')
      await scrollToEnd()
      await expect(firstMore).toBeInViewport()
      await expect(items).toHaveCount(12)
      assert.equal(await firstMore.evaluate((node) => getComputedStyle(node).borderTopStyle), 'dashed')
      await firstMore.click()
      await expect(footer).toHaveAttribute('aria-busy', 'true')
      await expect(items).toHaveCount(24)
      await expect(items.first()).toHaveText('演示记录 01')

      await usageRow(usage, '读取与重试').click()
      await expect(stage.locator('.erp-control-mobile-list-failure-toggle')).toHaveAttribute('data-sample-usage-highlight', '')
      await stage.getByRole('checkbox', { name: '模拟下一批读取失败', exact: true }).check()
      await scrollToEnd()
      await footer.getByRole('button', { name: '再显示 3 条', exact: true }).click()
      const alert = footer.getByRole('alert')
      const phone = stage.getByRole('region', { name: '手机长列表续读样例', exact: true })
      const theme = page.getByLabel('组件样例主题', { exact: true })
      const canvas = stage.locator('[data-erp-theme]')
      for (const [mode, label] of [['light', '浅色'], ['dark', '深色']]) {
        await theme.getByText(label, { exact: true }).click()
        await expect(canvas).toHaveAttribute('data-erp-theme', mode)
        await expect(alert).toContainText('继续加载失败')
        await expect(alert).toHaveClass(/\bant-alert-error\b/u)
        await expect(alert.locator('.ant-alert-icon')).toBeVisible()
        const colors = await alert.evaluate((node) => ({
          background: getComputedStyle(node).backgroundColor,
          surface: getComputedStyle(node.closest('.erp-page-state-phone')).backgroundColor,
          heading: getComputedStyle(node.querySelector('strong')).color,
          danger: getComputedStyle(node).getPropertyValue('--erp-visual-danger-text').trim(),
        }))
        const background = parseRgb(colors.background)
        const surface = parseRgb(colors.surface)
        assert(background[0] > background[1] && background[3] > 0, '续读失败使用错误底色')
        assert.deepEqual(parseRgb(colors.heading), parseRgb(colors.danger))
        assert(getContrastRatio(parseRgb(colors.heading), background, surface) >= 4.5, '浅色和深色错误标题均可辨认')
        await phone.screenshot({ path: `${outputDir}/mobile-list-continuation-error-${mode}.png`, animations: 'disabled' })
      }
      await expect(items).toHaveCount(24)
      await footer.getByRole('button', { name: '重试', exact: true }).click()
      await expect(items).toHaveCount(27)
      await expect(items.last()).toHaveText('演示记录 27')
      await expect(footer.getByText('已全部显示', { exact: true })).toBeAttached()
      await expect(footer.getByRole('button')).toHaveCount(0)
      assert.deepEqual(requests, [])
      await assertNoHorizontalOverflow(page)

      await page.goto(new URL('/__dev/ui-design?page=controls&control=pagination', page.url()).href)
      await stage.getByRole('link', { name: '手机长列表续读', exact: true }).click()
      await expect(page.getByRole('heading', { name: '手机长列表续读', exact: true })).toBeVisible()
      await expect(items).toHaveCount(12)
    },
  }]
}
