import { expect } from 'playwright/test'
import assert from 'node:assert/strict'
import { applyProductChange, PRODUCT_CHANGE_API } from '../../src/dev-workbench/config/devProductCoreChangeRecords.mjs'

export function createProductChangeDraftScenario() {
  return {
    name: 'dev-product-core-change-drafts',
    path: '/__dev/product-core',
    viewport: { width: 1440, height: 900 },
    expectedConsoleErrorPatterns: [/net::ERR_FAILED/u],
    verify: async (page) => {
      const title = '需求草稿回归事项'
      const time = '2026-11-24T07:00:00.000Z'
      let record = {
        ...applyProductChange(null, {
          action: 'create', values: { title, area: 'purchase', type: 'rule', summary: '原需求说明。', feature: '原功能点' },
        }, time),
        id: 1,
      }
      const requests = []
      const receipts = new Map()
      let reads = 0
      let dropResponse = false
      await page.route(`**${PRODUCT_CHANGE_API}`, async (route) => {
        if (route.request().method() === 'GET') {
          reads += 1
          await route.fulfill({ json: { records: [record] } })
          return
        }
        const command = route.request().postDataJSON()
        requests.push(command)
        if (receipts.has(command.requestId)) {
          const matches = JSON.stringify(command) === JSON.stringify(receipts.get(command.requestId))
          await route.fulfill(matches ? { json: { record } } : { status: 409, json: { code: 'requestConflict' } })
          return
        }
        record = applyProductChange(record, command, time)
        receipts.set(command.requestId, command)
        if (dropResponse) {
          dropResponse = false
          await route.abort()
        } else {
          await route.fulfill({ json: { record } })
        }
      })

      const dialog = page.getByRole('dialog')
      const modify = page.getByRole('button', { name: `修改 ${title}`, exact: true })
      const resume = page.getByRole('button', { name: /^继续修正记录/u })
      const summary = dialog.getByLabel('需求说明', { exact: true })
      const boundary = dialog.getByLabel('范围边界', { exact: true })
      const feature = dialog.getByLabel('功能点', { exact: true })
      const park = dialog.getByRole('button', { name: '暂存并返回', exact: true })
      const save = dialog.getByRole('button', { name: '保存记录', exact: true })
      const heading = page.locator('.erp-dev-product-core-page > header h1')
      const nav = page.getByRole('tablist', { name: '能力与变更视图', exact: true })
      const catalog = nav.getByRole('tab', { name: '能力目录', exact: true })
      const changes = nav.getByRole('tab', { name: '需求变更', exact: true })
      const capabilitySearch = page.getByRole('textbox', { name: '搜索产品能力', exact: true })
      const changesSearch = page.getByRole('textbox', { name: '搜索需求变更', exact: true })

      await expect(heading).toHaveText('产品能力')
      await capabilitySearch.fill('出货')
      await capabilitySearch.press('Enter')
      await expect(page).toHaveURL((url) => url.searchParams.get('q') === '出货')
      assert.equal(reads, 0, '能力目录不提前读需求变更')
      await catalog.press('ArrowRight')
      await expect(changes).toBeFocused()
      await expect(changes).toHaveAttribute('aria-selected', 'true')
      await expect(heading).toHaveText('产品能力')
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
      await expect(capabilitySearch).toBeHidden()
      await changesSearch.fill('需求草稿回归')
      await changesSearch.press('Enter')
      await expect(modify).toBeVisible()
      await changes.press('ArrowLeft')
      await expect(catalog).toBeFocused()
      await expect(capabilitySearch).toHaveValue('出货')
      await expect(changesSearch).toBeHidden()
      await page.goBack()
      await expect(changes).toHaveAttribute('aria-selected', 'true')
      await expect(changesSearch).toHaveValue('需求草稿回归')
      await modify.click()
      await summary.fill('暂存草稿的说明。')
      await boundary.fill('只有草稿调整的边界。')
      await park.click()
      await expect(resume).toBeVisible()
      assert.equal(requests.length, 0, '暂存只保留输入')

      record = applyProductChange(record, {
        action: 'correct',
        revision: record.events.length,
        values: { ...record, summary: '其他会话的说明。', feature: '其他会话的功能点' },
      }, time)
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
      await save.click()
      await expect(page.getByText('记录已保存。', { exact: true })).toBeVisible()
      assert.equal(record.events.length, 3)
      assert.equal(record.summary, '其他会话的说明。')
      assert.equal(record.boundary, '只有草稿调整的边界。')

      await modify.click()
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
        await expect(ledger.locator('.erp-dev-product-changes-inline-row').getByRole('region', { name: '变更详情' })).toBeVisible()
        assert(await modify.evaluate((button) => {
          const cell = button.closest('td').getBoundingClientRect()
          const action = button.getBoundingClientRect()
          const table = button.closest('.ant-table-content')
          return cell.right <= table.getBoundingClientRect().right + 1 && action.right <= cell.right + 1
        }), `${width}px 列表操作应完全位于操作列`)
        assert(await ledger.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${width}px 页面不应横向溢出`)
      }
      await modify.click()
      await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeVisible()
      await dialog.getByRole('button', { name: '取消', exact: true }).click()
    },
  }
}
