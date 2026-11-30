import { writeFile } from 'node:fs/promises'
import { assertTaskCopy } from './taskCopyAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

export async function assertTaskFactsSourceNumber(page, facts, assert, sourceNo) {
  const source = page.getByRole('region', { name: '任务信息', exact: true }).locator('.erp-task-source, .erp-task-source-link')
  assert.ok((await source.innerText()).trim().endsWith(sourceNo), '概况显示当前来源单号')
  assert.equal(await facts.getByText(sourceNo, { exact: true }).count(), 0, '资料区省略同一来源单号')
}

export async function assertInlineTaskFactsLayout(facts, assert) {
  const geometry = await facts.evaluate((node) => {
    const source = node.closest('[data-testid="mobile-task-business-source"]')
    const grid = node.querySelector('.mobile-task-facts__grid')
    const fields = [...grid.children]
    const label = fields[0].querySelector('dt')
    const value = fields[0].querySelector('dd')
    const headings = [...node.querySelectorAll('.mobile-task-facts__column-pair')].filter((heading) => heading.getClientRects().length)
    const [firstHeading] = headings
    const wideFields = fields.filter((field) => field.classList.contains('mobile-task-facts__field--wide') || field.querySelector('.erp-product-identity'))
    const gridWidth = grid.getBoundingClientRect().width
    return {
      width: node.getBoundingClientRect().width,
      height: node.getBoundingClientRect().height,
      viewport: innerWidth,
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      firstFieldDisplay: getComputedStyle(fields[0]).display,
      headings: headings.map((heading) => [...heading.children].map((cell) => cell.textContent)),
      headingsAligned: Math.abs(firstHeading.children[0].getBoundingClientRect().left - label.getBoundingClientRect().left) <= 1 &&
        Math.abs(firstHeading.children[1].getBoundingClientRect().left - value.getBoundingClientRect().left) <= 1,
      labelFill: getComputedStyle(label).backgroundColor,
      valueFill: getComputedStyle(value).backgroundColor,
      valueDivider: Number.parseFloat(getComputedStyle(value).borderInlineStartWidth),
      sourceBorder: Number.parseFloat(getComputedStyle(source).borderInlineStartWidth),
      sourcePadding: Number.parseFloat(getComputedStyle(source).paddingInlineStart),
      overflow: node.scrollWidth - node.clientWidth,
      clippedFields: [...node.querySelectorAll('dd')].filter((field) => field.scrollWidth > field.clientWidth + 1).length,
      narrowWideFields: wideFields.filter((field) => gridWidth - field.getBoundingClientRect().width > 1).length,
      labels: [...node.querySelectorAll('dt')].map((field) => field.textContent),
    }
  })
  const wide = geometry.width >= 520
  assert.equal(geometry.columns, wide ? 2 : 1, JSON.stringify(geometry))
  assert.equal(geometry.firstFieldDisplay, 'grid')
  assert.deepEqual(geometry.headings, wide ? [['字段', '内容'], ['字段', '内容']] : [['字段', '内容']])
  assert.ok(geometry.headingsAligned && geometry.labelFill !== geometry.valueFill && geometry.valueDivider === 1, JSON.stringify(geometry))
  assert.equal(geometry.sourceBorder, 0, '内嵌资料复用外层业务资料的边框')
  assert.equal(geometry.sourcePadding, 0, '内嵌资料使用分区的完整阅读宽度')
  assert.equal(geometry.narrowWideFields, 0, '长文字和产品资料使用整行')
  assert.ok(geometry.overflow <= 1 && geometry.clippedFields === 0, JSON.stringify(geometry))
  return geometry
}

export async function assertCompactShipmentFacts(page, { assert, path, outputDir, information, mobile, caseIdentity, sourceNo, note, customer }) {
  const facts = information.getByRole('region', { name: '本次业务资料', exact: true })
  await facts.waitFor()
  const labels = await facts.locator('.mobile-task-facts__grid dt').allTextContents()
  assert.deepEqual(labels.slice(0, 5), ['来源单据', '客户', '总净重（克）', '财务审批', '备注'])
  assert.equal(labels.includes('明细行'), false)
  await assertTaskFactsSourceNumber(page, facts, assert, sourceNo)
  assert.equal((await facts.locator('.mobile-task-facts__state dd').innerText()).trim(), '草稿')
  assert.match(await facts.innerText(), /待确认/u)
  assert.equal(await facts.locator('[data-field-key="note"] dd').innerText(), note)
  assert.ok((await facts.innerText()).includes(customer))
  if (mobile) {
    const titleMargin = await information.getByRole('region', { name: '出货明细', exact: true }).locator('h3').evaluate((node) => Number.parseFloat(getComputedStyle(node).marginBottom))
    assert.equal(titleMargin, 12, '相邻出货明细沿用原有标题间距')
  }
  const geometry = await assertInlineTaskFactsLayout(facts, assert)
  await assertTaskCopy(page, facts.getByRole('button', { name: '复制来源单据', exact: true }), 'SO-STYLE-L1', { keyboard: true })
  const gallery = facts.locator('.erp-product-gallery__trigger')
  assert.match(await gallery.innerText(), /共 18 款产品/u)
  await gallery.click()
  const products = page.getByRole('group', { name: '切换产品', exact: true })
  await products.waitFor()
  assert.equal(await products.getByRole('button').count(), 18)
  await products.getByRole('button').last().click()
  assert.equal(await products.getByRole('button').last().getAttribute('aria-pressed'), 'true')
  await page.getByRole('button', { name: '关闭图片预览', exact: true }).click()
  await page.locator('.erp-business-image-preview__stage').waitFor({ state: 'detached' })
  assert.equal(await gallery.evaluate((node) => node === document.activeElement), true)
  await facts.screenshot({ path: path.join(outputDir, `shipment-facts-${mobile ? 'mobile' : 'desktop'}-${caseIdentity}-card.png`) })
  let narrow = null
  if (mobile) {
    const viewport = page.viewportSize()
    await page.setViewportSize({ width: 320, height: 568 })
    await waitForFiniteAnimations(page)
    narrow = await assertInlineTaskFactsLayout(facts, assert)
    await page.screenshot({ path: path.join(outputDir, `shipment-facts-mobile-${caseIdentity}-320.png`) })
    await page.setViewportSize(viewport)
  }
  await writeFile(path.join(outputDir, `shipment-facts-${mobile ? 'mobile' : 'desktop'}-${caseIdentity}.json`), JSON.stringify({ geometry, narrow }, null, 2))
}
