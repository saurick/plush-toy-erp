import { expect } from 'playwright/test'

// 从真实触发器打开浮层，避免误点正文或其他同名选项。
export async function chooseWorkbenchFilter(page, label, option) {
  const trigger = page.getByRole('button', { name: new RegExp(`^${label}：`, 'u') })
  await trigger.click()
  const popup = page.getByRole('dialog', { name: `选择${label}`, exact: true })
  const item = popup.getByRole('button', { name: option, exact: typeof option === 'string' })
  await item.click()
  await expect(popup).toBeHidden()
}
