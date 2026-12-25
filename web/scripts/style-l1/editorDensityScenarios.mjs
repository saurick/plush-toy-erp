import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { assertRemarkAttachmentLayout } from './businessFormSectionAssertions.mjs'
import { closeBusinessFormPage } from './businessFormPageAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

async function readEditorGeometry(editor) {
  return editor.evaluate((root) => {
    const body = root.querySelector('.erp-business-form-page__body')
    const bodyStyle = getComputedStyle(body)
    const contentWidth = body.clientWidth - parseFloat(bodyStyle.paddingLeft) - parseFloat(bodyStyle.paddingRight)
    const box = (node) => { const { left, right, top, bottom, width, height } = node.getBoundingClientRect(); return { left, right, top, bottom, width, height } }
    return {
      contentWidth,
      bodyOverflow: body.scrollWidth - body.clientWidth,
      layouts: [...root.querySelectorAll('.erp-business-form-section__fields[data-field-layout]')].filter((node) => node.getClientRects().length).map((node) => {
        const style = getComputedStyle(node)
        return {
          title: node.closest('[data-form-section]').dataset.formSection,
          layout: node.dataset.fieldLayout,
          box: box(node),
          contentWidth: node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
          fields: [...node.children].filter((field) => field.matches('.ant-form-item') && field.getClientRects().length).map((field) => ({
            label: field.querySelector('label')?.textContent.trim(),
            size: field.classList.contains('erp-business-action-form__field--short') ? 'short' : field.classList.contains('erp-business-action-form__field--wide') ? 'wide' : 'standard',
            full: field.classList.contains('erp-business-action-form__field--full'),
            box: box(field),
          })),
          support: node.dataset.fieldLayout === 'support' ? [...node.children].filter((field) => field.getClientRects().length).map(box) : [],
        }
      }),
      protectedTables: [...root.querySelectorAll('.erp-line-item-table, .erp-bom-parts-table')].map((table) => ({
        inAdaptiveLayout: Boolean(table.closest('[data-field-layout="adaptive"]')),
        headers: [...table.querySelectorAll('thead th')].map((cell) => cell.textContent.trim()),
      })),
    }
  })
}

async function assertLineDetailsLayout(editor, key) {
  const isPurchase = key === 'purchase'
  const title = isPurchase ? '采购明细' : '出货明细'
  const tab = editor.getByRole('tab', { name: title, exact: true })
  if (await tab.count()) await tab.click()
  const details = editor.locator('.erp-line-item-details__fields[data-field-layout="adaptive"]:visible').first()
  if (!await details.count()) await editor.getByRole('button', { name: `添加${title}`, exact: true }).click()
  await details.waitFor()
  const geometry = await details.evaluate((root) => {
    const box = (element) => {
      const { width, left, right, top, bottom } = element.getBoundingClientRect()
      return { width, left, right, top, bottom }
    }
    const fields = [...root.querySelectorAll('.ant-form-item')].map((item) => ({
      label: item.querySelector('label').textContent.trim(),
      ...box(item),
    }))
    return { ...box(root), fields, display: getComputedStyle(root).display }
  })
  const detail = JSON.stringify(geometry)
  assert.equal(geometry.display, 'flex', detail)
  assert.ok(geometry.fields.every((field) => field.left >= geometry.left - 1 && field.right <= geometry.right + 1), detail)
  const byName = Object.fromEntries(geometry.fields.map((field) => [field.label, field]))
  const compact = byName[isPurchase ? '下单颜色' : '箱号']
  const wide = byName[isPurchase ? '下单材料名称' : '包装说明']
  const note = byName.备注
  if (geometry.width <= 520) {
    assert.ok(geometry.fields.every((field) => Math.abs(field.width - geometry.width) <= 1), detail)
    assert.ok(geometry.fields.slice(1).every((field, index) => field.top >= geometry.fields[index].bottom - 1), detail)
  } else if (geometry.width >= 1000) {
    assert.ok(wide.width > compact.width + 40, detail)
    assert.ok(note.width <= 787, detail)
    if (isPurchase) {
      assert.ok(compact.width <= 241, detail)
      assert.ok(note.top >= byName.产品名称.bottom, detail)
    }
  }
  return details
}

export function createEditorDensityScenarios(deps, documentScenarios, documents) {
  const variants = [
    ...['customers', 'suppliers', 'materials', 'products', 'product-skus', 'processes', 'production', 'payment', 'sales', 'purchase', 'outsourcing', 'shipment'].map((key) => [key, 'wide', { width: 1920, height: 1080 }]),
    ['sales', 'ultrawide', { width: 3840, height: 2160 }],
    ['production', 'short', { width: 1024, height: 600 }],
    ['customers', 'mobile', { width: 390, height: 844 }],
    ['sales', 'mobile', { width: 390, height: 844 }],
    ['purchase', 'mobile', { width: 390, height: 844 }],
    ['shipment', 'mobile', { width: 390, height: 844 }],
    ['purchase', 'dark', { width: 1440, height: 900 }, 'dark'],
  ]
  const scenarios = variants.map(([key, variant, viewport, themeMode]) => {
    const source = documentScenarios.find((scenario) => scenario.name === `business-form-page-${key}-desktop`)
    const [, , triggerName, title] = documents.find(([name]) => name === key)
    return {
      ...source,
      name: `editor-density-${key}-${variant}`,
      viewport,
      deviceScaleFactor: variant === 'wide' ? 2 : 1,
      themeMode,
      beforeNavigate: async (page) => {
        await source.beforeNavigate?.(page)
        page.on('requestfailed', (request) => {
          if (request.url().includes('/src/')) console.log(`[editor-density] failed module=${new URL(request.url()).pathname} reason=${request.failure()?.errorText}`)
        })
      },
      verify: async (page) => {
        await page.getByRole('button', { name: triggerName }).click()
        const editor = page.locator('.erp-business-form-page:not([hidden])')
        await editor.getByRole('heading', { name: title, exact: true }).waitFor()
        await page.waitForFunction((root) => root.getAttribute('aria-busy') !== 'true', await editor.elementHandle())
        await waitForFiniteAnimations(page)
        const metrics = await readEditorGeometry(editor)
        const detail = JSON.stringify(metrics)
        assert.ok(metrics.layouts.some((layout) => layout.layout === 'adaptive'), `${key} uses the shared field layout`)
        assert.ok(metrics.bodyOverflow <= 1, detail)
        for (const layout of metrics.layouts) {
          for (const field of layout.fields) {
            assert.ok(field.box.left >= layout.box.left - 1 && field.box.right <= layout.box.right + 1, detail)
            if (layout.layout !== 'adaptive' || field.full) continue
            if (metrics.contentWidth <= 520) assert.ok(Math.abs(field.box.width - layout.contentWidth) <= 1, detail)
            else assert.ok(field.box.width <= ({ standard: 420, short: 240, wide: 680 }[field.size] || 420) + 1, detail)
          }
          if (layout.support.length === 2) {
            const [note, attachments] = layout.support
            if (metrics.contentWidth > 720) assert.ok(note.right <= attachments.left + 1 && Math.abs(note.top - attachments.top) <= 1, detail)
            else assert.ok(note.bottom <= attachments.top + 1, detail)
          }
        }
        assert.ok(metrics.protectedTables.every((table) => !table.inAdaptiveLayout), 'original document tables stay outside the adaptive header layout')
        console.log(`[style:l1] editor-density=${JSON.stringify({ key, variant, ...metrics })}`)
        if (['sales', 'purchase', 'outsourcing', 'shipment'].includes(key)) {
          const section = editor.locator('[data-form-section="备注与附件"]')
          const panel = section.locator('.business-attachment-panel')
          await assertRemarkAttachmentLayout(panel)
          const name = '备注与附件布局核对.txt'
          await panel.locator('input[type="file"]').first().setInputFiles({
            name,
            mimeType: 'text/plain',
            buffer: Buffer.from('仅核对附件显示位置'),
          })
          const row = panel.locator('article').filter({ hasText: name })
          await row.waitFor()
          await waitForFiniteAnimations(page)
          await assertRemarkAttachmentLayout(panel)
          await section.screenshot({ path: `${deps.outputDir}/remark-${key}-${variant}.png` })
          await row.getByRole('button', { name: '移除待上传附件' }).click()
          await row.waitFor({ state: 'detached' })
          await assertRemarkAttachmentLayout(panel)
        }
        const draft = editor.locator('input.ant-input:visible:not([type="hidden"]):not([role="combobox"]):not([readonly]):not([disabled])').first()
        const value = `布局核对-${key}`
        const longField = editor.locator('.ant-form-item.erp-business-action-form__field--wide input.ant-input:visible:not([role="combobox"]):not([readonly]):not([disabled])').first()
        const longValue = '长内容宽度核对'.repeat(6)
        if (await longField.count()) await longField.fill(longValue)
        if (await draft.count()) {
          await draft.fill(value)
          const node = await draft.elementHandle()
          const links = editor.locator('.erp-business-form-page__section-links:visible button')
          if (await links.count()) {
            await links.last().click()
            await links.first().click()
          }
          assert.equal(await draft.inputValue(), value, 'section navigation preserves the draft')
          if (await longField.count()) assert.equal(await longField.inputValue(), longValue, 'long text remains intact')
          assert.equal(await node.evaluate((field) => field.isConnected), true, 'layout changes retain the same input node')
          await node.dispose()
        }
        const after = await readEditorGeometry(editor)
        assert.ok(after.bodyOverflow <= 1, 'long input stays inside the editor')
        await editor.locator('.erp-business-form-page__body').evaluate((body) => { body.scrollTop = 0 })
        await page.screenshot({ path: `${deps.outputDir}/editor-density-${key}-${variant}-editing.png` })
        if (key === 'purchase' || key === 'shipment') {
          const details = await assertLineDetailsLayout(editor, key)
          const note = details.getByRole('textbox', { name: '备注', exact: true })
          await note.fill('补充区草稿'.repeat(8))
          assert.equal(await note.inputValue(), '补充区草稿'.repeat(8))
          await page.screenshot({ path: `${deps.outputDir}/editor-density-${key}-${variant}-line-details.png` })
        }
        if (await editor.getAttribute('data-unsaved') === 'true') {
          await editor.getByRole('button', { name: '返回列表', exact: true }).click()
          const confirmation = page.locator('.ant-modal-confirm:visible')
          await confirmation.waitFor({ state: 'visible' })
          await waitForFiniteAnimations(page)
          await confirmation.getByRole('button', { name: '放弃修改', exact: true }).click()
          await confirmation.waitFor({ state: 'hidden' })
          await editor.waitFor({ state: 'hidden' })
        } else await closeBusinessFormPage(page, editor)
      },
    }
  })
  return [...scenarios]
}
