import { clickERPThemeOption } from './themeAssertions.mjs'

export async function openMobileDisplaySettings(page) {
  await page.getByRole('button', { name: /^显示设置/u }).click()
  const settings = page.getByRole('region', { name: '显示设置' }).locator('.mobile-task-display-settings')
  await settings.waitFor()
  return settings
}

export async function closeMobileDisplaySettings(page) {
  const dialog = page.getByRole('region', { name: '显示设置' })
  await dialog.getByRole('button', { name: '返回我的' }).click()
  await dialog.waitFor({ state: 'hidden' })
}

export async function clickMobileThemeOption(page, label) {
  const activeTab = await page
    .getByTestId('mobile-role-bottom-nav')
    .locator('[aria-current="page"]')
    .getAttribute('data-testid')
  await page.getByTestId('mobile-role-nav-mine').click()
  await openMobileDisplaySettings(page)
  await clickERPThemeOption(page, label)
  await closeMobileDisplaySettings(page)
  if (activeTab !== 'mobile-role-nav-mine') {
    await page.getByTestId(activeTab).click()
  }
}
