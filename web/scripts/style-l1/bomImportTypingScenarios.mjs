import { expect } from 'playwright/test'
import { createBOMImportWorkbookFixture } from './bomImportWorkbookFixture.mjs'

async function importParts(page, editor, rows, groups, action) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    editor.getByRole('button', { name: '从 Excel 导入', exact: true }).click(),
  ])
  await chooser.setFiles({
    name: 'BOM-TYPING.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: createBOMImportWorkbookFixture({ additionalParts: rows - 2, unmatchedGroups: groups }),
  })
  const dialog = page.getByRole('dialog', { name: '导入材料明细' })
  await dialog.getByRole('button', { name: action, exact: true }).click()
}

async function measureTyping(page, editor, undo) {
  const inputs = [
    ['片数 1', '12345678901234567890'],
    ['备注 2', 'typing-check-1234567890'],
    ['单位用量 1', '0.12345678'],
    ['损耗 % 1', '12.3456'],
  ]
  // 从捕获阶段计时，包含首键撤销失效、小数中间态和联算，排除 Playwright 查找控件的时间。
  const probe = await editor.evaluateHandle((node) => {
    const samples = []
    const record = (event) => {
      const start = performance.now()
      const label = event.target.getAttribute('aria-label')
      const { type } = event
      requestAnimationFrame(() => samples.push({ type, label, ms: performance.now() - start }))
    }
    node.addEventListener('focus', record, true)
    node.addEventListener('input', record, true)
    return {
      samples,
      stop() {
        node.removeEventListener('focus', record, true)
        node.removeEventListener('input', record, true)
      },
    }
  })
  try {
    for (const [label, text] of inputs) {
      const input = editor.getByLabel(label, { exact: true })
      await input.focus()
      await input.selectText()
      await input.pressSequentially(text)
      await expect(input).toHaveValue(text)
      await expect(input).toBeFocused()
      await expect(undo).toBeDisabled()
      await page.evaluate(() => new Promise(requestAnimationFrame))
    }
    const samples = await probe.evaluate((state) => state.samples)
    const typing = samples.filter((s) => s.type === 'input')
    const focus = samples.filter((s) => s.type === 'focus')
    for (const [label, text] of inputs) {
      expect(typing.filter((s) => s.label === label)).toHaveLength(text.length)
      expect(focus.some((s) => s.label === label)).toBe(true)
    }
    const times = typing.map((s) => s.ms).sort((a, b) => a - b)
    return {
      count: times.length,
      first: typing[0].ms,
      p95: times[Math.ceil(times.length * 0.95) - 1],
      max: times.at(-1),
      focusMax: Math.max(...focus.map((s) => s.ms)),
    }
  } finally {
    await probe.evaluate((state) => state.stop())
    await probe.dispose()
  }
}

export function createBOMImportTypingScenarios(base) {
  return [[17, 8], [200, 40]].map(([rows, groups]) => ({
    ...base,
    name: `bom-import-typing-${rows}`,
    viewport: { width: 1920, height: 997 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      const editor = page.locator('.erp-bom-editor:visible')
      const field = (label) => editor.getByLabel(label, { exact: true })
      const undo = editor.getByRole('button', { name: '撤销本次导入' })
      const parts = editor.locator('tr[data-bom-part-index]')
      await page.getByRole('button', { name: /新建 BOM$/u }).click()
      await field('订单数量').fill('100')
      await importParts(page, editor, rows, groups, '带入编辑')
      await expect(parts).toHaveCount(rows)
      await expect(editor.locator('.erp-bom-material-group')).toHaveCount(groups)
      await expect(undo).toBeEnabled()
      const metrics = await measureTyping(page, editor, undo)
      console.log('[bom-import-typing]', JSON.stringify({ rows, groups, ...metrics }))
      expect(metrics.p95).toBeLessThan(34)
      expect(metrics.max).toBeLessThan(100)
      expect(metrics.focusMax).toBeLessThan(100)
      const total = parts.first().locator('.erp-bom-number-cell span')
      await expect(total).toHaveAttribute('title', '13.869826023168')
      await field('片数 1').clear()
      await field('片数 1').press('Enter')
      await expect(field('片数 2')).toBeFocused()
      const pieces = field('片数 2')
      await pieces.pressSequentially('23145')
      await expect(pieces).toHaveValue('23145')
      expect(
        await pieces.evaluate((input) => input.scrollWidth - input.clientWidth),
        '五位片数应完整可见，无需横向滚动'
      ).toBeLessThanOrEqual(1)
      await expect(undo).toBeDisabled()
      await field('订单数量').fill('200')
      await expect(total).toHaveAttribute('title', '27.739652046336')
      await expect(parts.last().locator('.erp-bom-number-cell span')).toHaveAttribute('title', '110')
      if (rows === 17) {
        await importParts(page, editor, 2, 1, '追加 2 个部位')
        await expect(parts).toHaveCount(rows + 2)
        await expect(undo).toBeEnabled()
        await undo.click()
        await expect(parts).toHaveCount(rows)
        await expect(field('备注 2')).toHaveValue('typing-check-1234567890')
        await expect(field('订单数量')).toHaveValue('200')
        await expect(undo).toHaveCount(0)
        const loss = field('损耗 % 2')
        expect(await loss.evaluate((input) => input.closest('td').offsetWidth)).toBe(64)
        for (const value of ['100', '12.5', '0.25']) {
          await loss.fill(value)
          await expect(loss).toHaveValue(value)
          expect(
            await loss.evaluate((input) => input.scrollWidth - input.clientWidth),
            `损耗 ${value}% 应完整可见`
          ).toBeLessThanOrEqual(1)
        }
      }
    },
  }))
}
