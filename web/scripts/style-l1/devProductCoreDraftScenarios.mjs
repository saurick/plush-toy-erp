import { expect } from 'playwright/test'
import assert from 'node:assert/strict'
import { applyProductChange, PRODUCT_CHANGE_API } from '../../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
import { applyDateFilter, assertDateFilterPanelFits, dateFilterButton, manualDateInputs, openDateFilter } from './dateFilterActions.mjs'

const updatedAt = '2026-11-24T07:00:00.000Z'

export function createProductChangeDraftScenario() {
  return {
    name: 'dev-product-core-change-drafts',
    path: '/__dev/product-core',
    viewport: { width: 1440, height: 900 },
    expectedConsoleErrorPatterns: [/net::ERR_FAILED/u],
    beforeNavigate: async (page) => {
      await page.clock.setFixedTime(new Date(updatedAt))
      await page.route(`**${PRODUCT_CHANGE_API}`, (route) => route.fulfill({ json: { records: [] } }))
    },
    verify: async (page) => {
      const title = '需求草稿回归事项'
      let record = {
        ...applyProductChange(null, {
          action: 'create', values: { title, area: 'purchase', type: 'rule', summary: '原需求说明。', feature: '原功能点' },
        }, updatedAt),
        id: 1,
      }
      const localDay = await page.evaluate(() => new Intl.DateTimeFormat('sv-SE', {
        year: 'numeric', month: '2-digit', day: '2-digit',
      }).format(new Date()))
      const older = {
        ...applyProductChange(null, {
          action: 'create', values: { title: '较早需求事项', area: 'purchase', type: 'rule', summary: '最近更新应取事件日期。', receivedOn: localDay },
        }, '2026-11-19T07:00:00.000Z'),
        id: 2,
      }
      const requests = []
      const receipts = new Map()
      let reads = 0
      let dropResponse = false
      await page.route(`**${PRODUCT_CHANGE_API}`, async (route) => {
        if (route.request().method() === 'GET') {
          reads += 1
          await route.fulfill({ json: { records: [record, older] } })
          return
        }
        const command = route.request().postDataJSON()
        requests.push(command)
        if (receipts.has(command.requestId)) {
          const matches = JSON.stringify(command) === JSON.stringify(receipts.get(command.requestId))
          await route.fulfill(matches ? { json: { record } } : { status: 409, json: { code: 'requestConflict' } })
          return
        }
        record = applyProductChange(record, command, updatedAt)
        receipts.set(command.requestId, command)
        if (dropResponse) {
          dropResponse = false
          await route.abort()
        } else {
          await route.fulfill({ json: { record } })
        }
      })

      const dialog = page.locator('[data-business-form-page]')
      const modify = page.getByRole('button', { name: '修正记录', exact: true })
      const target = page.getByRole('button', { name: title, exact: true })
      const filters = page.getByRole('button', { name: /^筛选(?:，|$)/u })
      const showFilters = async () => { if (!(await dateTrigger.isVisible())) await filters.click() }
      const resume = page.getByRole('button', { name: /^继续修正记录/u })
      const summary = dialog.getByLabel('需求说明', { exact: true })
      const boundary = dialog.getByLabel('范围边界', { exact: true })
      const feature = dialog.getByLabel('功能点', { exact: true })
      const receivedOn = dialog.getByLabel('收到日期', { exact: true })
      const picker = page.locator('.erp-business-date-picker-dropdown:not(.ant-picker-dropdown-hidden)')
      const park = dialog.getByRole('button', { name: '暂存草稿', exact: true })
      const save = dialog.getByRole('button', { name: '保存记录', exact: true })
      const heading = page.locator('.erp-dev-product-core-page > header h1')
      const changesSearch = page.getByRole('textbox', { name: '搜索需求变更', exact: true })

      await page.reload()
      await expect(heading).toHaveText('需求变更')
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
      await expect(page.locator('.erp-dev-page-header').getByRole('tablist')).toHaveCount(0)
      await expect(target).toBeVisible()
      assert(reads > 0, '进入即读取变更记录')

      const dateTrigger = page.getByRole('button', { name: /^更新日期：/u })
      const oldRecord = page.getByRole('button', { name: older.title, exact: true })
      await oldRecord.click()
      await expect(page.getByRole('region', { name: '变更详情' })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('region', { name: '变更详情' })).toHaveCount(0)
      await showFilters()
      await expect(dateTrigger).toHaveAccessibleName('更新日期：不限')
      const dates = await openDateFilter(page, page)
      await assertDateFilterPanelFits(page, dates)
      await expect(dates.getByRole('group', { name: '日期类型' })).toHaveCount(0)
      await expect(dateFilterButton(dates, localDay)).toHaveAttribute('aria-current', 'date')
      const fields = await manualDateInputs(dates)
      await fields.from.fill(localDay)
      await fields.to.fill('2026-11-18')
      await expect(dates.getByRole('status')).toHaveText('结束日期不能早于开始日期')
      await expect(dateFilterButton(dates, '应用日期')).toBeDisabled()
      await fields.to.press('Escape')
      await expect(dates).toBeHidden()
      await expect(dateTrigger).toBeFocused()
      await expect(oldRecord).toBeVisible()

      await openDateFilter(page, page)
      await applyDateFilter(dates, { from: localDay, to: '' })
      await expect(dateTrigger).toHaveAccessibleName(`更新日期：${localDay} 起`)
      await expect(dateTrigger).toBeFocused()
      await expect(target).toBeVisible()
      await expect(oldRecord).toHaveCount(0)
      await expect(page.getByRole('region', { name: '变更详情' })).toHaveCount(0)
      await openDateFilter(page, page)
      await applyDateFilter(dates, { from: '', to: '2026-11-21' })
      await expect(dateTrigger).toHaveAccessibleName('更新日期：截至 2026-11-21')
      await expect(oldRecord).toBeVisible()
      await expect(target).toHaveCount(0)
      await openDateFilter(page, page)
      await dateFilterButton(dates, '今天').click()
      await expect(dateTrigger).toHaveAccessibleName('更新日期：今天')
      await expect(target).toBeVisible()
      await expect(oldRecord).toHaveCount(0)
      await page.getByRole('button', { name: '清除更新日期', exact: true }).press('Enter')
      await expect(dateTrigger).toHaveAccessibleName('更新日期：不限')
      await expect(dateTrigger).toBeFocused()
      await expect(oldRecord).toBeVisible()

      await page.keyboard.press('Escape')
      await changesSearch.fill('需求草稿回归')
      await changesSearch.press('Enter')
      await expect(target).toBeVisible()
      await expect(changesSearch).toHaveValue('需求草稿回归')
      await expect(modify).toBeDisabled()
      await target.locator('xpath=ancestor::tr').getByRole('checkbox').check()
      await expect(modify).toBeEnabled()
      await modify.click()
      await expect(dialog).toHaveAttribute('aria-busy', 'false')
      await summary.fill('暂存草稿的说明。')
      await boundary.fill('只有草稿调整的边界。')
      await expect(summary).toHaveValue('暂存草稿的说明。')
      await expect(boundary).toHaveValue('只有草稿调整的边界。')
      await receivedOn.click()
      await picker.locator(`.ant-picker-cell-in-view[title="${localDay}"]`).click()
      await expect(receivedOn).toHaveValue(localDay.replaceAll('-', '/'))
      await park.click()
      await expect(resume).toBeVisible()
      assert.equal(requests.length, 0, '暂存只保留输入')

      record = applyProductChange(record, {
        action: 'correct',
        revision: record.events.length,
        values: { ...record, summary: '其他会话的说明。', feature: '其他会话的功能点' },
      }, updatedAt)
      await page.reload()
      await resume.click()
      await expect(dialog.getByRole('definition').filter({ hasText: '其他会话的说明。' })).toBeVisible()
      await expect(dialog.getByRole('definition').filter({ hasText: '暂存草稿的说明。' })).toBeVisible()
      await expect(save).toBeDisabled()
      await park.click()
      await resume.click()
      await expect(save).toBeDisabled()
      await dialog.getByRole('button', { name: '采用最新版：需求说明', exact: true }).click()
      await expect(summary).toHaveValue('其他会话的说明。')
      await expect(feature).toHaveValue('其他会话的功能点')
      await expect(boundary).toHaveValue('只有草稿调整的边界。')
      await expect(receivedOn).toHaveValue(localDay.replaceAll('-', '/'))
      await save.click()
      await expect(page.getByText('记录已保存。', { exact: true })).toBeVisible()
      assert.equal(record.events.length, 3)
      assert.equal(record.summary, '其他会话的说明。')
      assert.equal(record.boundary, '只有草稿调整的边界。')
      assert.equal(record.receivedOn, localDay)

      await modify.click()
      await expect(dialog).toHaveAttribute('aria-busy', 'false')
      await summary.fill('保存已入库但回包丢失的说明。')
      dropResponse = true
      await save.click()
      await expect(dialog.getByText('上次保存结果待核对，请重试保存。', { exact: true })).toBeVisible()
      await expect(summary).toBeDisabled()
      await park.click()
      await page.reload()
      await resume.click()
      await dialog.getByRole('button', { name: '重试保存', exact: true }).click()
      await expect(page.getByText('记录已保存。', { exact: true })).toBeVisible()
      assert.equal(requests.length, 3)
      assert.deepEqual(requests[1], requests[2], '重新打开草稿后重放原写入命令')
      assert.equal(record.events.length, 4, '同一修正只增加一次历史事件')
      await expect(resume).toHaveCount(0)

      await modify.click()
      await expect(dialog).toHaveAttribute('aria-busy', 'false')
      await summary.fill('重试读回后的新修正。')
      await save.click()
      await expect(page.getByText('记录已保存。', { exact: true })).toBeVisible()
      assert.notEqual(requests[3].requestId, requests[2].requestId)
      assert.equal(requests[3].revision, 4)
      assert.equal(record.events.length, 5)

      const ledger = page.locator('.erp-dev-product-changes-layout')
      for (const [width, mode] of [[1024, 'inline'], [390, 'compact'], [320, 'compact']]) {
        await page.setViewportSize({ width, height: 900 })
        await expect(ledger).toHaveAttribute('data-layout', mode)
        await expect(ledger.getByRole('columnheader', { name: '操作', exact: true })).toHaveCount(0)
        await expect(ledger.getByRole('checkbox', { checked: true }).last()).toBeVisible()
        await expect(page.getByRole('group', { name: '当前记录操作' })).toBeVisible()
        assert(await ledger.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${width}px 页面不应横向溢出`)
      }
      await page.getByRole('button', { name: /更多操作/u }).click()
      await modify.click()
      await expect(dialog).toHaveAttribute('aria-busy', 'false')
      await expect(dialog.getByRole('button', { name: '返回列表', exact: true })).toBeVisible()
      await dialog.getByRole('button', { name: '返回列表', exact: true }).click()
      await showFilters()
      await openDateFilter(page, page)
      await assertDateFilterPanelFits(page, dates)
      await expect(dates.locator('.erp-filter-date-days:visible')).toHaveCount(1)
      await dateFilterButton(dates, '取消').click()
      await expect(dateTrigger).toBeFocused()
    },
  }
}
