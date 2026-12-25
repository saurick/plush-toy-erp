import { expect } from 'playwright/test'
import { buildPrintWorkspaceDraftStorageKey } from '../../src/erp/utils/printWorkspace.js'
import { printGuideSample } from '../../src/erp/components/print/printGuideSamples.mjs'
import { MATERIAL_DETAIL_TEMPLATE_KEY } from '../../src/erp/data/engineeringPrintTemplates.mjs'
import { assertPrintTemplateGuide } from './printTemplateGuideAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { getContrastRatio, parseRgb } from './colorAssertions.mjs'

// 文字存在不代表完整数字落在同一行。用 Range 直接量小数所在的文字框和单元格边界。
async function assertMaterialFigures(paper, stage) {
  await paper.page().evaluate(() => document.fonts.ready)
  const metrics = await paper.evaluate((root) => {
    const cells = [...root.querySelectorAll('.erp-material-detail-table__number .erp-material-detail-table__editable, .erp-material-detail-table__subtotal')]
    return ['104.45775', '1002.13475'].map((number) => {
      const cell = cells.find((element) => element.textContent.includes(number))
      if (!cell) return { number, lines: 0 }
      const node = cell.firstChild
      const start = node.textContent.indexOf(number)
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, start + number.length)
      const rect = cell.closest('td').getBoundingClientRect()
      const boxes = [...range.getClientRects()].filter((box) => box.width && box.height)
      return {
        number,
        lines: boxes.length,
        inside: boxes.every((box) => box.left >= rect.left - 0.5 && box.right <= rect.right + 0.5),
        textWidth: boxes[0]?.width,
        cellWidth: rect.width,
      }
    })
  })
  console.log('[material-print]', stage, JSON.stringify(metrics))
  for (const metric of metrics) {
    expect(metric.lines).toBe(1)
    expect(metric.inside).toBe(true)
  }
}

export function createEntrySheetScenarios(deps, scenarios) {
  const desktop = { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 }
  return [
    {
      ...desktop,
      name: 'entry-print-directory',
      auth: 'admin',
      path: '/erp/print-center',
      verify: async (page) => {
        const guide = page.locator('.erp-template-guide')
        const paper = guide.locator('.erp-template-guide__paper')
        const previews = page.locator('.erp-template-miniature')
        await expect(previews).toHaveCount(5)
        for (const [key, title] of [['materials', '物料分析明细表'], ['color', '色卡'], ['steps', '作业指导书'], ['purchase', '采购合同'], ['processing', '加工合同']]) {
          await page.locator('.erp-print-center-template-list').getByRole('button', { name: title, exact: true }).click()
          await expect(guide.getByRole('heading', { name: title, exact: true })).toBeVisible()
          await waitForFiniteAnimations(page)
          await assertPrintTemplateGuide(page)
          if (key === 'materials') {
            await expect(paper.locator('.erp-material-detail-paper__images img')).toHaveCount(2)
            await expect(paper.locator('.erp-material-detail-table__subtotal')).toHaveCount(2)
            await expect(paper).toContainText('小计 546.285 码')
            await expect(paper).toContainText('小计 1002.13475 千克')
            await assertMaterialFigures(paper, 'guide')
          }
          if (key === 'steps') {
            await expect.poll(() => paper.locator('img').evaluateAll((images) => images.filter((img) => img.naturalWidth > 0).length)).toBeGreaterThanOrEqual(4)
          }
          await page.screenshot({ path: `${deps.outputDir}/guide-${key}.png` })
        }
      },
    },
    {
      ...desktop,
      name: 'entry-material-figures',
      auth: 'admin',
      path: '/erp/print-workspace/engineering-material-detail?source=business&customer_key=product-core&config_revision=style-l1&state=material-figures',
      beforeNavigate: async (page) => {
        const templateKey = MATERIAL_DETAIL_TEMPLATE_KEY
        const stateID = 'material-figures'
        const storageKey = buildPrintWorkspaceDraftStorageKey(templateKey, stateID, {
          customerKey: 'product-core',
          accountKey: '1',
          configRevision: 'style-l1',
        })
        const draft = { ...printGuideSample({ key: templateKey }), images: {} }
        await page.addInitScript((initial) => {
          window.name = `__plush_erp_print_initial_draft__:${JSON.stringify(initial)}`
        }, { version: 1, templateKey, stateID, storageKey, draft })
      },
      verify: async (page) => {
        const paper = page.locator('.erp-material-detail-paper').first()
        await expect(paper).toContainText('104.45775')
        const total = paper.getByText('104.45775', { exact: true })
        await total.click()
        await expect(total).toBeFocused()
        await assertMaterialFigures(paper, 'editor')
        await page.screenshot({ path: `${deps.outputDir}/material-editor.png` })
        await total.press('Tab')
        if (page.context().browser()?.browserType().name() === 'chromium') {
          await page.emulateMedia({ media: 'print' })
          try {
            await assertMaterialFigures(paper, 'print')
            await page.pdf({ path: `${deps.outputDir}/print-snapshot-material-figures.pdf`, format: 'A4', printBackground: true })
          } finally {
            await page.emulateMedia({ media: 'screen' })
          }
        }
      },
    },
    ...[
      ['sales', '新建订单', 'ordered_quantity'],
      ['purchase', '新建采购订单', 'purchased_quantity'],
      ['outsourcing', '新建加工合同', 'outsourcing_quantity'],
    ].map(([key, label, quantity]) => ({
      ...scenarios.find((scenario) => scenario.name === `business-form-page-${key}-desktop`),
      ...desktop,
      name: `entry-sheet-${key}`,
      adminProfile: { erp_preferences: { appearance: { formDisplay: 'section', accent: 'pink' } } },
      verify: async (page) => {
        await page.getByRole('button', { name: label }).first().click()
        const editor = page.locator('.erp-business-form-page:visible')
        const tab = editor.getByRole('tab', { name: /订货明细|采购明细|加工明细/ })
        await tab.click()
        const rows = editor.locator('.erp-line-item-table__main-row:visible')
        if (key === 'sales') await editor.getByRole('button', { name: '添加订货明细' }).click()
        const first = rows.first()
        const field = (name) => first.locator(`[id$="_${name}"]`)
        await field('unit_id').press('ArrowDown')
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option:not(.ant-select-item-option-disabled)').first().click()
        await field(quantity).fill('100')
        const amount = first.getByRole('status', { name: /第 1 行(?:加工)?金额/u })
        if (key === 'sales') {
          await field('requested_product_name').fill('蓝色毛绒熊 28cm')
          await field('pre_shipment_sample_quantity').fill('5')
          await expect(first.getByRole('status', { name: '第 1 行生产数量' })).toHaveText('105')
        }
        await field('unit_price').fill('0')
        await expect(amount).toHaveText(/^0(?:\.0+)?$/u)
        await field('unit_price').fill('')
        await expect(amount).toHaveText('待补齐')
        await field('unit_price').fill('12.5')
        await expect(amount).toHaveText(/^1250(?:\.0+)?$/u)
        await waitForFiniteAnimations(page)
        const paint = await amount.evaluate((node) => {
          const style = getComputedStyle(node)
          let surface = node.closest('td')
          while (surface && getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)') {
            surface = surface.parentElement
          }
          return { color: style.color, background: getComputedStyle(surface).backgroundColor, border: style.borderTopWidth }
        })
        expect(paint.border, '计算结果应与可录入单元格区分').toBe('0px')
        const contrast = getContrastRatio(parseRgb(paint.color), parseRgb(paint.background))
        expect(contrast, '计算结果文字仍须清晰可读').toBeGreaterThanOrEqual(4.5)
        console.log('[computed-amount]', key, JSON.stringify({ ...paint, contrast }))
        await field('note').fill('按样板核对颜色')
        const toggle = first.locator('.erp-line-editor__details-toggle')
        await expect(toggle).toHaveAttribute('aria-expanded', 'true')
        await toggle.press('Enter')
        await expect(first.locator('.erp-line-item-table__details-row')).toBeHidden()
        await toggle.press('Space')
        await expect(field('note')).toBeVisible()
        await expect(field('note')).toHaveValue('按样板核对颜色')
        await page.screenshot({ path: `${deps.outputDir}/order-${key}.png` })
      },
    })),
  ]
}
