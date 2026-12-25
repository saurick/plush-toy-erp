import { expect } from 'playwright/test'
import { lineEntryMetrics, lineEntryScales } from '../../src/dev-workbench/config/lineEntryMetrics.mjs'

// 同一页内从捕获 input 到下一帧计时，排除查找元素和跨进程往返。
export async function measureLineEntry(input, text) {
  await input.focus()
  await input.selectText()
  const times = await input.evaluateHandle((node) => {
    const samples = []
    const record = () => {
      const start = performance.now()
      requestAnimationFrame(() => samples.push(performance.now() - start))
    }
    node.addEventListener('input', record, true)
    return { samples, stop: () => node.removeEventListener('input', record, true) }
  })
  try {
    await input.pressSequentially(text)
    await expect(input).toBeFocused()
    await expect(input).toHaveValue(text)
    const samples = await times.evaluate(async (probe) => {
      await new Promise(requestAnimationFrame)
      return probe.samples
    })
    expect(samples).toHaveLength(text.length)
    return lineEntryMetrics(samples)
  } finally {
    await times.evaluate((probe) => probe.stop())
    await times.dispose()
  }
}

export function createOrderEntryScenarios(editors, bases) {
  return editors.filter(([key]) => ['sales', 'purchase', 'outsourcing', 'shipment', 'production'].includes(key))
    .map(([key, trigger, title, add, rowSelector, label]) => ({
      ...bases.find((item) => item.name === `business-form-page-${key}-desktop`),
      name: `line-entry-${key}`,
      viewport: { width: 1920, height: 1080 },
      verify: async (page) => {
        await page.getByRole('button', { name: trigger }).click()
        const editor = page.locator('.erp-business-form-page:not([hidden])')
        await editor.getByRole('heading', { name: title, exact: true }).waitFor()
        await expect(editor).toHaveAttribute('aria-busy', 'false')
        const rows = editor.locator(rowSelector)
        const button = editor.getByRole('button', { name: add, exact: true })
        for (let count = await rows.count(); count < 20; count += 1) {
          await button.click()
          await expect(rows).toHaveCount(count + 1)
        }
        const quantity = (index) => rows.nth(index).getByLabel(label, { exact: true })
        const metrics = await measureLineEntry(quantity(8), '12345678')
        console.log('[line-entry]', JSON.stringify({ key, rows: 20, ...metrics }))
        expect(metrics.max).toBeLessThan(50)
        await quantity(8).press('Enter')
        await expect(quantity(9)).toBeFocused()
        await expect(quantity(8)).toHaveValue('12345678')
      },
    }))
}

export function createLinePressureScenario(beforeNavigate) {
  return {
    name: 'dev-line-entry-pressure',
    path: '/__dev/testing?view=pressure&testingDetail=line-entry',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate,
    verify: async (page) => {
      const panel = page.getByRole('region', { name: '本机录入测试' })
      const sheet = panel.locator('.erp-dev-entry-pressure__sheet')
      const table = panel.getByRole('table', { name: /输入到下一帧/u })
      const results = []
      const writes = []
      page.on('request', (request) => {
        if (request.method() !== 'GET' && /\/(?:rpc|__dev\/api)\//u.test(request.url())) writes.push(request.method())
      })
      for (const size of lineEntryScales) {
        if (size !== lineEntryScales[0]) await panel.getByText(`${size} 行`, { exact: true }).first().click()
        const rows = sheet.locator('[data-line-item-index]')
        await expect(rows).toHaveCount(size, { timeout: 30000 })
        const current = table.locator('[aria-current="true"]')
        await expect(current).toContainText('未采集')
        const quantity = rows.nth(size - 2).locator('input')
        const text = '12345678901234567890'
        const metrics = await measureLineEntry(quantity, text)
        await quantity.press('Enter')
        await expect(rows.last().locator('input')).toBeFocused()
        const note = rows.last().locator('textarea').last()
        const remarks = await measureLineEntry(note, 'abcdefghijklmnopqrst')
        const identity = await measureLineEntry(rows.last().locator('textarea').first(), 'material-12345678901')
        await expect(current.locator('td').first()).toHaveText('60')
        results.push({ size, quantity: metrics, remarks, identity })
        console.log('[entry-pressure]', JSON.stringify(results.at(-1)))
      }
      await panel.getByRole('button', { name: '重测本档' }).click()
      await expect(table.locator('[aria-current="true"]')).toContainText('未采集')
      await expect(table.getByText('60', { exact: true })).toHaveCount(lineEntryScales.length - 1)
      const note = sheet.locator('textarea').nth(1)
      await note.fill('确认颜色')
      await note.press('End')
      await note.press('Shift+Enter')
      await page.keyboard.insertText('再核对幅宽')
      await expect(note).toHaveValue('确认颜色\n再核对幅宽')
      await note.press('Enter')
      await expect(sheet.locator('[data-line-item-index="1"] textarea').last()).toBeFocused()
      expect(writes).toEqual([])
      for (const { size, quantity, remarks, identity } of results) {
        for (const metric of [quantity, remarks, identity]) {
          expect(metric.p95, `${size} 行连续录入 P95`).toBeLessThanOrEqual(size <= 200 ? 33 : 50)
          expect(metric.max, `${size} 行最慢一次录入`).toBeLessThan(100)
        }
      }
    },
  }
}
