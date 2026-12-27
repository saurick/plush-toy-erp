import { expect } from 'playwright/test'

export async function selectModelTool(page, label) {
  const map = ['履约总图', '链路图', '跨链交接', '订单履约'].includes(label)
  const directory = ['清单浏览', '全库检索'].includes(label)
  const auxiliary = ['原图对照', '连线规则'].includes(label)
  const group = page.getByRole('tablist', { name: '业务地图视图', exact: true })
  const primary = group.getByRole('tab', {
    name: directory ? /^建模目录/u : map ? '业务地图与订单履约' : '流程编排与验证 (BPMN)', exact: true,
  })
  if ((await primary.getAttribute('aria-selected')) !== 'true') await primary.click()
  await expect(primary).toHaveAttribute('aria-selected', 'true')
  const header = page.locator('.erp-dev-page-header__navigation').filter({ has: group })
  await expect(header.getByRole('tablist')).toHaveCount(1)
  const toolbar = page.locator('[data-workbench-area="operations"]')
  const section = toolbar.getByRole('tablist', { name: '建模内容', exact: true })
  await expect(section).toHaveClass(/erp-navigation-tabs--boxed/u)
  await expect(section.getByRole('tab')).toHaveCount(directory ? 2 : 4)
  const item = section.getByRole('tab', { name: auxiliary ? '流程编排' : label, exact: true })
  await item.click()
  await expect(item).toHaveAttribute('aria-selected', 'true')
  if (auxiliary) {
    const tool = toolbar.getByRole('tablist', { name: '编排工具' }).getByRole('tab', { name: label, exact: true })
    await tool.click()
    await expect(tool).toHaveAttribute('aria-selected', 'true')
  }
  await expect(page.getByRole('dialog', { name: '全部功能' })).toHaveCount(0)
}
