import { expect } from 'playwright/test'

export async function expectDefaultDesignSamples(page) {
  await page.getByRole('tab', { name: '组件样例', selected: true, exact: true }).waitFor()
  const samples = page.getByRole('region', { name: '组件样例', exact: true })
  await samples.getByRole('textbox', { name: '搜索组件设计', exact: true }).waitFor()
  await expect(page.locator('iframe.erp-dev-erp-design-frame')).toHaveCount(0)
}

export async function chooseUIDesignMode(page, label) {
  const modes = page.getByLabel('设计预览界面', { exact: true })
  await modes.getByText(label, { exact: true }).click()
  await modes.getByRole('radio', { name: label, exact: true, checked: true }).waitFor({ state: 'attached' })
}

export async function chooseUIDesignReading(page, label) {
  const specification = page.getByRole('tab', { name: '设计规范', exact: true })
  await specification.waitFor()
  if (await specification.getAttribute('aria-selected') !== 'true') await specification.click()
  const reading = page.getByLabel('设计规范内容', { exact: true })
  await reading.getByText(label, { exact: true }).click()
  await reading.getByRole('radio', { name: label, exact: true, checked: true }).waitFor({ state: 'attached' })
}
