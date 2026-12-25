import assert from 'node:assert/strict'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertTableStickyHeaderAlignment } from './tableStickyHeaderAssertions.mjs'
import { clickLineItemAction } from './lineEditorActions.mjs'

export async function assertIndependentLineDetails(page, editor, row) {
  await waitForFiniteAnimations(page)
  const section = row.locator('.erp-line-item-table__details-row')
  if (!(await section.count())) {
    assert.equal(await row.locator('.erp-line-editor__details-toggle').count(), 0)
    return
  }
  const table = row.locator('xpath=ancestor::table[1]')
  const columns = await table.locator('thead th').allTextContents()
  assert.equal(columns[0], '序号')
  assert.equal(columns.includes('补充'), false)
  const toggle = row.locator('.erp-line-editor__details-toggle')
  if (await toggle.count()) {
    const selected = editor.locator('[data-line-editor-selected="true"]')
    const before = await selected.innerText()
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
    await toggle.click()
    assert.equal(await section.isVisible(), false)
    assert.equal(await selected.innerText(), before, '收起行资料不切换操作对象')
    await toggle.click()
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
    assert.equal(await selected.innerText(), before, '展开资料不切换操作对象')
  }
  await section.waitFor({ state: 'visible' })
  const index = row.locator('.erp-editable-line-group__sequence')
  assert.equal(await index.evaluate((cell) => cell.rowSpan), 2)
}

export async function assertCompactLineNoteDisclosure(page, editor, { persistentSelectors = [] } = {}) {
  await waitForFiniteAnimations(page)
  const row = editor.locator('.erp-compact-field-table__row:visible').first()
  const note = row.locator('textarea').first()
  for (const selector of persistentSelectors) assert.equal(await row.locator(selector).isVisible(), true, '办理字段直接可见')
  await note.waitFor({ state: 'visible' })
  assert.equal(await row.locator('.erp-line-editor__details-toggle').count(), 0)
  const original = await note.inputValue()
  await note.fill('核对后保留的明细说明')
  await note.press('Tab')
  assert.equal(await note.inputValue(), '核对后保留的明细说明')
  for (const selector of persistentSelectors) assert.equal(await row.locator(selector).isVisible(), true, '编辑备注后办理字段仍可见')
  await note.fill(original)
}

export async function assertLineItemToolbarLayout(page, editor) {
  const controls = editor.locator('.erp-sales-order-lines-form__head:visible').first()
  if (!(await controls.count())) return
  const metrics = await controls.evaluate((node) => {
    const header = node.closest('.erp-sales-order-lines-form__head')
    if (!header) return { merged: false }
    const box = header.getBoundingClientRect()
    const buttons = [...header.querySelectorAll('button')].map((button) => {
      const rect = button.getBoundingClientRect()
      return { label: button.getAttribute('aria-label') || button.textContent.trim(), left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height, fontSize: parseFloat(getComputedStyle(button).fontSize) }
    }).filter((button) => button.width > 0 && button.height > 0)
    const scope = header.closest('[data-table-scroll-scope]')
    const regions = scope ? [...scope.querySelectorAll('[data-table-scroll-id]')].filter((region) => region.closest('[data-table-scroll-scope]') === scope).map((region) => {
      const id = region.dataset.tableScrollId
      const target = [...document.querySelectorAll('[data-table-scroll-for]')].find((candidate) => candidate.dataset.tableScrollFor === id)
      return { overflowing: region.scrollWidth > region.clientWidth + 1, pairedInHeader: Boolean(target && header.contains(target)), fallbackRows: region.querySelectorAll('.app-table-scroll-top').length, gapAbove: region.getBoundingClientRect().top - box.bottom }
    }) : []
    return { merged: true, title: header.querySelector('[role="heading"]')?.textContent.trim() || '', count: header.querySelector('.erp-line-items-form__group-count')?.textContent.trim(), width: box.width, height: box.height, left: box.left, right: box.right, top: box.top, bottom: box.bottom, touch: matchMedia('(pointer: coarse)').matches || innerWidth < 768, buttons, regions, bom: Boolean(header.closest('.erp-bom-material-groups')) }
  })
  assert.equal(metrics.merged, true, '分组操作属于同一明细标题工具栏')
  if (metrics.count) assert.match(metrics.count, /^\d+ 组$/u)
  for (const button of metrics.buttons) {
    assert.ok(button.left >= metrics.left - 1 && button.right <= metrics.right + 1 && button.top >= metrics.top - 1 && button.bottom <= metrics.bottom + 1, `操作不溢出工具栏：${JSON.stringify({ metrics, button })}`)
    assert.ok(button.height >= (metrics.touch ? 44 : 32), `保留正常按钮触区：${JSON.stringify(button)}`)
    assert.ok(button.fontSize >= 13, `工具栏不靠缩小字号收口：${JSON.stringify(button)}`)
  }
  for (const region of metrics.regions) {
    assert.equal(region.fallbackRows, 0, '横向查看不另占一排')
    if (region.overflowing) assert.equal(region.pairedInHeader, true, '横向按钮绑定所属明细工具栏')
    if (metrics.bom) assert.ok(region.gapAbove <= 1, `表格直接接在工具栏下方：${JSON.stringify(region)}`)
  }
  if (metrics.bom && metrics.width >= 1100) assert.ok(metrics.height <= 52, `宽屏 BOM 工具栏保持一排：${JSON.stringify(metrics)}`)
  console.log(`[style:l1] line-toolbar-layout=${JSON.stringify({ title: metrics.title, width: metrics.width, height: metrics.height, touch: metrics.touch, regions: metrics.regions.length })}`)
  await assertTableStickyHeaderAlignment(editor)
}

export async function assertLineItemGroupHeaderInteraction(page, editor) {
  const headings = editor.locator('.erp-line-item-group-heading:visible')
  if (!(await headings.count())) return
  await waitForFiniteAnimations(page)
  await assertLineItemToolbarLayout(page, editor)
  assert.equal(await headings.locator('[aria-expanded]:not([aria-haspopup]), button button').count(), 0, '分组标题与独立资料入口分开')
  const rows = editor.locator('.erp-editable-line-group')
  assert.equal(await rows.evaluateAll((items) => items.every((row) => row.checkVisibility())), true, '分组直接显示所属明细')
  const title = headings.first().locator('.erp-line-item-group-heading__title')
  assert.ok((await title.textContent()).trim(), '组标题显示业务身份')
}

export async function assertBusinessLineItemDisclosure(page, editor) {
  await assertLineItemGroupHeaderInteraction(page, editor)
  const rows = editor.locator('.erp-editable-line-group')
  const first = editor.getByLabel('第 1 条材料名称', { exact: true })
  const second = editor.getByLabel('第 2 条材料名称', { exact: true })
  const firstNode = await first.elementHandle()
  const secondValue = await second.inputValue()
  const note = editor.getByLabel('第 2 条备注', { exact: true })
  const noteValue = await note.inputValue()
  await second.fill('')
  assert.equal(await rows.count(), 2, '分组保留所有表单行')
  assert.equal(await rows.first().isVisible(), true)
  assert.equal(await rows.last().isVisible(), true)
  assert.equal(await first.inputValue(), '短毛绒')
  assert.equal(await note.inputValue(), noteValue)
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await second.waitFor({ state: 'visible' })
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '第 2 条材料名称', undefined, { timeout: 5000 })
  assert(await second.evaluate((node) => node === document.activeElement), '整单校验直接聚焦错误字段')
  assert.equal(await rows.first().isVisible(), true, '错误定位后仍可查看第一组')
  await second.fill(secondValue)
  assert.equal(await firstNode.evaluate((node) => node.isConnected), true, '错误恢复保留输入节点')
  assert.equal(await note.inputValue(), noteValue)
  await firstNode.dispose()

  const target = page.viewportSize().width >= 768 ? 60 : 8
  for (let index = 3; index <= target; index += 1) {
    await editor.getByRole('button', { name: '添加明细', exact: true }).click()
    await editor.getByLabel(`第 ${index} 条材料名称`, { exact: true }).fill(`演示长单材料 ${index}`)
  }
  assert.equal(await rows.count(), target)
  assert.equal(await rows.evaluateAll((items) => items.every((row) => row.checkVisibility())), true)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert.equal(overflow, 0, '分组标题和操作不造成整页横向溢出')
  for (let index = target; index >= 3; index -= 1) {
    await clickLineItemAction(rows.nth(index - 1), `移除第 ${index} 条明细`)
  }
  assert.equal(await rows.count(), 2)
  assert.equal(await first.inputValue(), '短毛绒')
  assert.equal(await second.inputValue(), secondValue)
  assert.equal(await note.inputValue(), noteValue)
}
