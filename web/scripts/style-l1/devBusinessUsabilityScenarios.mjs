import { readFile } from 'node:fs/promises'

export function createDevBusinessUsabilityScenarios({
  assert,
  assertNoHorizontalOverflow,
  expectHeading,
}) {
  return [
    {
      name: 'dev-business-usability-desktop-light',
      path: '/__dev/business-usability?status=unknown&role=unknown&legacy=1',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await expectHeading(page, '文档与规范')
        await page.waitForURL((url) => url.search === '')
        const engineering = page.getByRole('tablist', { name: '工程规范内容' })
        const resultsTab = engineering.getByRole('tab', { name: '说明检查结果', exact: true })
        assert.equal(await resultsTab.getAttribute('aria-selected'), 'true')
        const manualSummary = page.getByRole('region', { name: '人工核对摘要' })
        assert.deepEqual(await manualSummary.locator('dd').allTextContents(), ['8', '0', '8'])
        const manualResults = page.getByRole('region', { name: '人工核对结果' })
        const identity = page.getByRole('region', { name: '记录身份' })
        await identity.getByText('尚无记录', { exact: true }).waitFor()
        await engineering.getByRole('tab', { name: '页面说明检查', exact: true }).click()
        const scope = page.getByRole('region', { name: '页面说明检查范围' })
        const checklist = scope.getByRole('checkbox')
        const firstCheck = scope.getByRole('checkbox', { name: '页面目标清晰 已人工核对' })
        await firstCheck.waitFor()
        assert.equal(await checklist.count(), 8)
        await firstCheck.check()
        await scope.getByRole('link', { name: '查看检查结果', exact: true }).click()
        await manualResults.getByRole('row', { name: /页面目标清晰.*已人工核对/u }).waitFor()
        assert.deepEqual(await manualSummary.locator('dd').allTextContents(), ['8', '1', '7'])
        await page.reload()
        await manualResults.getByRole('row', { name: /页面目标清晰.*已人工核对/u }).waitFor()
        const modifiedAt = await identity.locator('time').getAttribute('datetime')
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          identity.getByRole('button', { name: '导出检查记录', exact: true }).click(),
        ])
        assert.equal(download.suggestedFilename(), '页面说明检查记录.json')
        const record = JSON.parse(await readFile(await download.path(), 'utf8'))
        assert.equal(record.recordType, 'manual_design_review')
        assert.equal(record.updatedAt, modifiedAt)
        assert.deepEqual(record.summary, { total: 8, checked: 1, pending: 7 })
        assert.deepEqual(record.items.filter((item) => item.checked).map((item) => item.label), ['页面目标清晰'])
        await page
          .getByText('覆盖状态反映页面说明是否齐全。推荐岗位来自岗位帮助，实际操作以权限为准，客户验收以验收回执为准。', { exact: true })
          .waitFor()
        assert.equal(
          await page.locator('.erp-dev-environment-evidence').count(),
          0,
          '业务易用性子页不应重复常驻双环境事实'
        )

        const tableOverflowX = await page
          .locator(
            '.erp-dev-business-usability-table-card .ant-table-container'
          )
          .evaluate((element) => getComputedStyle(element).overflowX)
        assert.equal(
          tableOverflowX,
          'auto',
          '宽表应在自身容器内滚动，不能撑宽整个 DEV 页面'
        )
        await assertNoHorizontalOverflow(
          page,
          'dev-business-usability-desktop-light'
        )

        const table = page.locator('.erp-dev-business-usability-table-card')
        const pager = table.locator('.app-pagination')
        const range = pager.locator('.ant-pagination-total-text')
        await range.waitFor()
        const rangeText = await range.innerText()
        assert.match(rangeText, /^第 1-10 条 \/ 共 \d+ 条$/u)
        const total = Number(rangeText.match(/共 (\d+) 条/u)[1])
        assert(total > 10)
        const firstItem = await pager
          .locator('.ant-pagination-item-1')
          .boundingBox()
        const summaryBox = await range.boundingBox()
        assert(firstItem && summaryBox)
        assert.equal(firstItem.height, 28, '分页使用业务页相同的紧凑尺寸')
        assert.equal(firstItem.width, firstItem.height)
        assert(
          summaryBox.x + summaryBox.width < firstItem.x,
          '记录范围与页码不重叠'
        )
        assert.match(await pager.getAttribute('class'), /ant-pagination-mini/u)
        await pager.locator('.ant-pagination-prev.ant-pagination-disabled').waitFor()

        const rows = table.locator('.ant-table-tbody > .ant-table-row')
        const firstRow = await rows.first().textContent()
        await pager.locator('.ant-pagination-item-2').click()
        await table
          .getByText(`第 11-${Math.min(20, total)} 条 / 共 ${total} 条`, { exact: true })
          .waitFor()
        assert.notEqual(await rows.first().textContent(), firstRow)
        const lastPage = Math.ceil(total / 10)
        await pager.locator(`.ant-pagination-item-${lastPage}`).click()
        await table
          .getByText(`第 ${(lastPage - 1) * 10 + 1}-${total} 条 / 共 ${total} 条`, { exact: true })
          .waitFor()
        assert.equal(await rows.count(), total - (lastPage - 1) * 10)
        await pager.locator('.ant-pagination-next.ant-pagination-disabled').waitFor()

        const search = page.getByRole('textbox', {
          name: '搜索页面说明',
        })
        await search.fill('可用量')
        await search.press('Enter')
        await page.getByText('当前显示 1 个页面', { exact: true }).waitFor()
        await manualResults.getByRole('link', { name: '返回检查范围', exact: true }).click()
        assert.equal(await firstCheck.isChecked(), true)
        await firstCheck.uncheck()
        await scope.getByRole('link', { name: '查看检查结果', exact: true }).click()
        await manualResults.getByRole('row', { name: /页面目标清晰.*待核对/u }).waitFor()
        assert.deepEqual(await manualSummary.locator('dd').allTextContents(), ['8', '0', '8'])
        assert.equal(new URL(page.url()).searchParams.get('q'), '可用量')
        assert.equal(
          await page
            .locator(
              '.erp-dev-business-usability-table-card .ant-table-tbody > .ant-table-row'
            )
            .count(),
          1,
          '关键词筛选应只保留匹配的业务页面'
        )
        assert.equal(await pager.count(), 0, '单页结果沿用隐藏分页的规则')
        await search.fill('不存在的分页检查页面')
        await search.press('Enter')
        await page.getByText('没有符合当前条件的页面', { exact: true }).waitFor()
        assert.equal(await pager.count(), 0)
        await search.fill('')
        await search.press('Enter')
        await table.getByText(`第 1-10 条 / 共 ${total} 条`, { exact: true }).waitFor()
        assert.equal(
          await rows.first().textContent(),
          firstRow,
          '清空筛选恢复第一页'
        )
        await assertNoHorizontalOverflow(page, '工作台分页翻页、筛选与空结果恢复')
        assert.equal(await page.getByRole('link', { name: '工作中心设计说明', exact: true }).count(), 0, '说明覆盖清单沿用常驻目录，不重复提供跨页入口')
        assert.equal(await table.getByRole('columnheader', { name: '岗位帮助推荐', exact: true }).count(), 1, '只读清单保留岗位帮助的实际来源')

        await page.setViewportSize({ width: 390, height: 844 })
        await assertNoHorizontalOverflow(page, '窄屏说明检查结果')
        await manualResults.getByRole('link', { name: '返回检查范围', exact: true }).click()
        await firstCheck.check()
        await assertNoHorizontalOverflow(page, '窄屏页面说明检查')
        assert(await scope.locator('.ant-table-content').evaluate((element) => element.scrollWidth <= element.clientWidth), '窄屏同时显示检查项、标准与勾选状态')
      },
    },
  ]
}
