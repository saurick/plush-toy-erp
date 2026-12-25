export async function expandPrintToolSection(page, title) {
  const group = page.getByRole('region', { name: title, exact: true })
  await group.locator('.erp-print-shell__tool-content').waitFor({ state: 'visible' })
  if (await group.locator('details, summary').count()) throw new Error('打印工具区必须直接可见')
}
