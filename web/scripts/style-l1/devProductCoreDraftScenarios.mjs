import { expect } from 'playwright/test'
import assert from 'node:assert/strict'
import { prepareChangeFiles } from '../../dev-server/productChangeFiles.mjs'
import { applyProductChange, PRODUCT_CHANGE_API, PRODUCT_CHANGE_UPLOAD_API } from '../../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
import { applyDateFilter, assertDateFilterPanelFits, dateFilterButton, manualDateInputs, openDateFilter } from './dateFilterActions.mjs'
import { assertVisibleBusinessFormControlHeight } from './inputControlAssertions.mjs'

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
      const staged = []
      await page.route(`**${PRODUCT_CHANGE_UPLOAD_API}`, async (route) => {
        assert.equal(route.request().headers()['content-type'], 'application/octet-stream')
        assert.equal(route.request().headers()['x-change-batch'], staged.length ? 'test-batch' : undefined)
        staged.push(new Blob([route.request().postDataBuffer()]))
        await route.fulfill({ json: { batch: 'test-batch' } })
      })
      const requests = []
      const receipts = new Map()
      let reads = 0
      let dropResponse = false
      await page.route(`**${PRODUCT_CHANGE_API}`, async (route) => {
        if (route.request().method() === 'GET') {
          reads += 1
          await route.fulfill({ json: { records: [record, older], supportsFiles: true } })
          return
        }
        const command = route.request().postDataJSON()
        requests.push(command)
        if (receipts.has(command.requestId)) {
          const matches = JSON.stringify(command) === JSON.stringify(receipts.get(command.requestId))
          await route.fulfill(matches ? { json: { record } } : { status: 409, json: { code: 'requestConflict' } })
          return
        }
        const files = await prepareChangeFiles(command.uploads?.map((item, i) => ({ ...item, file: staged[i] })))
        record = applyProductChange(record, command, updatedAt, files.map(({ info }) => info))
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
      const target = page.getByRole('row').filter({ has: page.getByRole('cell', { name: title, exact: true }) })
      const filters = page.getByRole('button', { name: /^筛选(?:，|$)/u })
      const showFilters = async () => { if (!(await dateTrigger.isVisible())) await filters.click() }
      const resume = page.getByRole('button', { name: /^继续修正记录/u })
      const summary = dialog.getByLabel('需求说明', { exact: true })
      const attachments = dialog.getByLabel('附件引用', { exact: true })
      const countFor = (input) => input.locator('..').locator('.ant-input-data-count')
      const checkCounts = async (expected) => {
        const inputs = dialog.locator('textarea')
        await expect(inputs).toHaveCount(expected)
        await expect(dialog.locator('.erp-business-textarea .ant-input-data-count:visible')).toHaveCount(expected)
        for (const input of await inputs.all()) {
          const limit = await input.getAttribute('id') === 'attachments' ? 4800 : 1200
          await expect(countFor(input)).toHaveText(`${[...await input.inputValue()].length} / ${limit}`)
        }
        await assertVisibleBusinessFormControlHeight(page, '需求变更多行字数')
      }
      const boundary = dialog.getByLabel('范围边界', { exact: true })
      const feature = dialog.getByLabel('功能点', { exact: true })
      const receivedOn = dialog.getByLabel('收到日期', { exact: true })
      const picker = page.locator('.erp-business-date-picker-dropdown:not(.ant-picker-dropdown-hidden)')
      const park = dialog.getByRole('button', { name: '暂存草稿', exact: true })
      const save = dialog.getByRole('button', { name: '保存记录', exact: true })
      const heading = page.locator('.erp-dev-product-core-page > .erp-dev-page-header h1')
      const changesSearch = page.getByRole('textbox', { name: '搜索需求变更', exact: true })

      await page.reload()
      await expect(heading).toHaveText('需求变更')
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
      await expect(page.locator('.erp-dev-page-header').getByRole('tablist')).toHaveCount(0)
      await expect(target).toBeVisible()
      assert(reads > 0, '进入即读取变更记录')
      const distribution = page.getByRole('region', { name: '变更模块与类型分布条' })
      assert(await distribution.evaluate((node) => Boolean(node.closest('.erp-business-operation-panel'))))
      for (const name of [/^采购 2 · 100%/u, /^规则变更 2 · 100%/u]) {
        const bucket = distribution.getByRole('button', { name })
        await expect(bucket).toHaveCSS('height', '36px')
        await expect(bucket.locator('svg rect').last()).toHaveAttribute('width', '100%')
        await bucket.click()
        await expect(bucket).toHaveAttribute('aria-pressed', 'true')
        await expect(bucket).toHaveCSS('height', '36px')
        await bucket.click()
        await expect(bucket).toHaveAttribute('aria-pressed', 'false')
      }

      const dateTrigger = page.getByRole('button', { name: /^更新日期：/u })
      const oldRecord = page.getByRole('row').filter({ has: page.getByRole('cell', { name: older.title, exact: true }) })
      const detail = page.getByRole('region', { name: '变更详情' })
      await oldRecord.getByRole('cell').nth(1).click()
      await expect(detail).toContainText(older.summary)
      await expect(detail.getByRole('tablist', { name: '记录查阅方式' })).toHaveClass(/erp-navigation-tabs--boxed/u)
      await page.setViewportSize({ width: 1440, height: 630 })
      await expect(modify).toBeInViewport({ ratio: 1 })
      await page.setViewportSize({ width: 1440, height: 900 })
      await target.click()
      await expect(detail).toContainText(record.summary)
      await expect(detail).not.toContainText(older.summary)
      await page.getByRole('button', { name: '下一条', exact: true }).click()
      await expect(detail).toContainText(older.summary)
      await page.getByRole('button', { name: '上一条', exact: true }).click()
      await expect(detail).toContainText(record.summary)
      await expect(modify).toBeEnabled()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('region', { name: '变更详情' })).toHaveCount(0)
      await page.getByRole('columnheader', { name: '最近更新' }).click()
      await oldRecord.press('Enter')
      await expect(page.getByRole('button', { name: '上一条', exact: true })).toBeDisabled()
      await page.getByRole('button', { name: '下一条', exact: true }).click()
      await expect(detail).toContainText(record.summary)
      await page.goBack()
      await expect(detail).toContainText(older.summary)
      await page.keyboard.press('Escape')
      await expect(oldRecord).toBeFocused()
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
      await expect(modify).toHaveCount(0)
      await page.getByRole('button', { name: '新增变更', exact: true }).click()
      await checkCounts(5)
      await dialog.getByRole('button', { name: '返回列表', exact: true }).click()
      await target.click()
      await expect(detail).toBeVisible()
      await page.getByRole('button', { name: '追加决定', exact: true }).click()
      await checkCounts(8)
      await dialog.getByRole('button', { name: '返回列表', exact: true }).click()
      await expect(modify).toBeEnabled()
      await modify.click()
      await expect(dialog).toHaveAttribute('aria-busy', 'false')
      await checkCounts(5)
      const height = () => attachments.evaluate((node) => node.clientHeight)
      const initialHeight = await height()
      await attachments.fill('链接🧸\n'.repeat(6))
      await expect(countFor(attachments)).toHaveText('24 / 4800')
      await expect.poll(height).toBeGreaterThan(initialHeight)
      await attachments.clear()
      await expect(countFor(attachments)).toHaveText('0 / 4800')
      await expect.poll(height).toBe(initialHeight)
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await dialog.locator('.ant-form-item').filter({ has: page.locator('textarea#attachments') })
          .screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/change-attachment-count.png` })
      }
      const fullSummary = `${'需'.repeat(1199)}🧸`
      await summary.fill(`${fullSummary}多`)
      await expect(summary).toHaveValue(fullSummary)
      await expect(countFor(summary)).toHaveText('1200 / 1200')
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
      await checkCounts(5)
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
      await expect(dialog.locator('.ant-input-data-count')).toHaveCount(0)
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
      const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
      await page.route(`**${PRODUCT_CHANGE_API}/file?*`, (route) => route.fulfill({ contentType: 'image/png', body: Buffer.from(png, 'base64') }))
      await expect(dialog.getByText(/单个文件不超过 200MB/u)).toBeVisible()
      const pickerEvent = page.waitForEvent('filechooser')
      await dialog.getByRole('button', { name: '选择文件', exact: true }).click()
      await (await pickerEvent).setFiles({ name: '示意图.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
      await summary.evaluate((target, data) => {
        const transfer = new DataTransfer()
        transfer.items.add(new File([Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0))], '截图.png', { type: 'image/png' }))
        target.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }))
      }, png)
      await dialog.locator('.erp-dev-change-drop').evaluate((target, data) => {
        const transfer = new DataTransfer()
        for (let i = 0; i < 7; i++) {
          transfer.items.add(new File([Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0))], `拖入${i}.png`, { type: 'image/png' }))
        }
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
      }, png)
      await expect(dialog.getByLabel('附件说明')).toHaveCount(9)
      await dialog.getByLabel('附件说明').last().fill('截图说明')
      await park.click()
      assert.equal(await page.evaluate(() => JSON.stringify(sessionStorage).includes('截图说明')), false)
      await resume.click()
      await expect(dialog.getByLabel('附件说明').last()).toHaveValue('截图说明')
      await summary.fill('重试读回后的新修正。')
      await save.click()
      await expect(page.getByText('记录已保存。', { exact: true })).toBeVisible()
      assert.notEqual(requests[3].requestId, requests[2].requestId)
      assert.equal(requests[3].revision, 4)
      assert.equal(record.events.length, 5)

      assert.equal(record.basisFiles.length, 9)
      await expect(detail).toContainText('截图说明')
      await detail.getByRole('button', { name: '预览', exact: true }).first().click()
      await expect(page.getByRole('dialog', { name: '示意图.png' })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog', { name: '示意图.png' })).toHaveCount(0)
      await expect(detail).toContainText('重试读回后的新修正。')
      await page.getByRole('button', { name: '关闭详情' }).click()
      const ledger = page.getByRole('region', { name: '变更记录列表' })
      const modal = page.getByRole('dialog', { name: '需求变更详情' })
      const closeModal = async () => {
        await expect.poll(() => modal.evaluate((node) => node.contains(document.activeElement))).toBe(true)
        await page.keyboard.press('Escape')
        await expect(modal).toBeHidden()
      }
      for (const width of [1024, 390, 320]) {
        await page.setViewportSize({ width, height: 900 })
        await expect(ledger.getByRole('columnheader', { name: '操作', exact: true })).toHaveCount(0)
        await expect(ledger.getByRole('checkbox')).toHaveCount(0)
        await expect(page.getByRole('group', { name: '当前记录操作' })).toHaveCount(0)
        await expect(target).toBeVisible()
        assert(await ledger.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${width}px 页面不应横向溢出`)
        await target.click()
        await expect(modal).toBeVisible()
        await expect(modify).toBeEnabled()
        await expect(detail).toContainText(record.summary)
        assert(await modal.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), `${width}px 详情不应横向溢出`)
        if (width !== 320) await closeModal()
      }
      await modify.click()
      await expect(dialog).toHaveAttribute('aria-busy', 'false')
      await checkCounts(5)
      await expect(dialog.getByRole('button', { name: '返回列表', exact: true })).toBeVisible()
      await dialog.getByRole('button', { name: '返回列表', exact: true }).click()
      await expect(modal).toBeVisible()
      await closeModal()
      await showFilters()
      await openDateFilter(page, page)
      await assertDateFilterPanelFits(page, dates)
      await expect(dates.locator('.erp-filter-date-days:visible')).toHaveCount(1)
      await dateFilterButton(dates, '取消').click()
      await expect(dateTrigger).toBeFocused()
    },
  }
}
