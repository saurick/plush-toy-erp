import { expect } from 'playwright/test'
import { captureBusinessView } from './businessViewDetailAssertions.mjs'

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

      await page.getByRole('link', { name: '岗位与任务', exact: true }).click()
      const taskPager = page.locator('.erp-dev-task-catalog .app-pagination')
      await expect(taskPager.getByText(/^第 1-12 条 \/ 共 \d+ 条$/u)).toBeVisible()
      await expect(taskPager.getByRole('combobox')).toHaveCount(0)
      await captureBusinessView(page, taskPager, 'pagination-task-list', 1920, outputDir)

      await page.setViewportSize({ width: 390, height: 844 })
      await expect(taskPager.locator('.ant-pagination-simple-pager')).toBeVisible()
      assert(await taskPager.evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
      await taskPager.getByRole('button', { name: '下一页', exact: true }).click()
      await expect(taskPager.getByText(/^第 13-24 条 \/ 共 \d+ 条$/u)).toBeVisible()
    },
  }]
}
