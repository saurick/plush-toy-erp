export async function openTestingDetails(page, trigger, title) {
  if (title) {
    const section = page.getByRole('region', { name: title, exact: true })
    if (await section.isVisible()) return section
  }
  const reading = trigger.locator('xpath=ancestor::section[contains(concat(" ", normalize-space(@class), " "), " erp-dev-reading-section ")][1]')
  const body = reading.locator('.erp-dev-testing-detail-content')
  if (await body.isVisible()) return body

  await trigger.click()
  const dialog = title ? page.getByRole('dialog', { name: title, exact: true }) : page.getByRole('dialog').last()
  await dialog.waitFor({ state: 'visible' })
  return dialog
}

export async function closeTestingDetails(page) {
  const dialog = page.getByRole('dialog').last()
  if (await dialog.isVisible()) {
    await dialog.locator('.ant-drawer-close').click()
    await dialog.waitFor({ state: 'hidden' })
  }
}
