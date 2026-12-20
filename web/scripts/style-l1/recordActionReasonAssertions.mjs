import { waitForFiniteAnimations } from './browserReadiness.mjs'

// Use real pointer input. A disabled native control cannot be activated by locator.click().
export async function assertBlockedAction(page, assert, { key, expected, overflow = false }) {
  const bar = page.locator('.erp-business-module-current-action:visible').first()
  const button = page.locator(`[data-business-action-key="${key}"]`)
  const menu = page.locator('.erp-business-selection-action-menu:visible')
  const guide = bar.getByRole('button', { name: /操作说明/u })
  const toggle = bar.locator('.erp-business-selection-action-bar__compact-more')
  const writes = []
  const watch = (request) => {
    if (request.method() !== 'POST' || !request.url().includes('/rpc/')) return
    const method = request.postDataJSON()?.method || ''
    if (!/^(?:list_|get_|explain_|resolve_|me$|version$|legal_notice_status$)/u.test(method)) writes.push(method)
  }
  await waitForFiniteAnimations(page)
  assert.equal(await button.count(), 1, key)
  assert.equal(await button.isDisabled(), true, key)
  const reason = await button.evaluate((node) => node.closest('.erp-business-action-tooltip-anchor')?.getAttribute('aria-label'))
  const label = (await button.innerText()).trim()
  assert.match(reason, expected, key)
  assert.equal(await button.evaluate((node) => Boolean(node.closest('.erp-business-selection-action-menu'))), overflow, key)
  if (overflow) {
    await toggle.click()
    await menu.waitFor({ timeout: 4000 })
  }
  await button.scrollIntoViewIfNeeded()
  await waitForFiniteAnimations(page)
  const box = await button.boundingBox()
  assert.ok(box && box.width && box.height, key)
  page.on('request', watch)
  try {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.getByRole('tooltip').filter({ hasText: reason }).first().waitFor({ timeout: 4000 })
    assert.equal(await page.getByRole('dialog').count(), 0)
    if (await menu.count()) await menu.press('Escape')
    await guide.click()
    const row = page.locator('.erp-record-action-guide:visible .erp-record-action-guide__item').filter({ has: page.getByText(label, { exact: true }) })
    await row.getByText(reason, { exact: true }).waitFor({ timeout: 4000 })
    await guide.click()
    await waitForFiniteAnimations(page)
    assert.deepEqual(writes, [])
    console.log(`[style:l1:reason] ${key} ${overflow ? 'menu' : 'inline'} guide=${reason} writes=${writes.length}`)
  } finally {
    page.off('request', watch)
  }
}
