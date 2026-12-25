import { expect } from 'playwright/test'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'

async function verifyNodeLookup(page, { assert, assertNoHorizontalOverflow }) {
  const target = '/__dev/status-flows?view=chain&chain=all&flow_tab=ports'
  const visit = (suffix) => page.goto(new URL(`${target}${suffix}`, page.url()).href)
  const flowViews = page.getByRole('tablist', { name: '流程视图', exact: true })
  await visit('&flow_role=engineering')
  await expect(page).toHaveURL(({ searchParams }) => !searchParams.has('flow_tab') && searchParams.get('flow_role') === 'engineering')
  await expect(flowViews.getByRole('tab', { name: '订单全流程' })).toHaveAttribute('aria-selected', 'true')
  const selector = '#task-fulfillment-guide [role="tablist"][aria-label="流程视图"]'
  await verifyMobileNavigationMotion(page, assert, selector, 2)
  await expect(page.locator('[data-finance-overview]')).toBeVisible()
  await verifyMobileNavigationMotion(page, assert, selector, 0, true)
  await flowViews.getByRole('tab', { name: '订单全流程' }).press('End')
  const finance = flowViews.getByRole('tab', { name: '财务关联概览' })
  await expect(finance).toBeFocused()
  await expect(finance).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveURL(({ searchParams }) => searchParams.get('flow_role') === 'engineering')

  const purchase = '按厂商生成的已批准采购单'
  const dialog = (name) => page.getByRole('dialog', { name, exact: true })
  await visit('&flow_port_node=node%3Agenerated_purchase_order')
  await expect(page).toHaveURL(new URL('/__dev/flow-explorer?library=all&node=node%3Agenerated_purchase_order', page.url()).href)
  await expect(dialog(purchase)).toBeVisible()
  await page.reload()
  await expect(dialog(purchase).getByRole('region', { name: '输入、办理与结果', exact: true })).toBeVisible()
  await expect(dialog(purchase).locator('a, [role="link"]')).toHaveCount(0)
  await page.goto(new URL('/__dev/flow-explorer?focus=node%3Agenerated_purchase_order', page.url()).href)
  const inspect = async (name, label) => {
    const path = dialog(name).getByRole('region', { name: '输入、办理与结果', exact: true })
    await expect(path).toHaveAttribute('data-graph-status', 'rendered')
    const url = page.url()
    await path.getByRole('button', { name: label, exact: true }).click()
    await expect(dialog(name)).toBeVisible()
    await expect(dialog(name).getByRole('tab')).toHaveCount(0)
    await expect(page).toHaveURL(url)
  }
  await inspect(purchase, '生成厂商采购单')
  await expect(dialog(purchase).getByRole('button', { name: '返回上一项' })).toHaveCount(0)
  await assertNoHorizontalOverflow(page)

  await page.setViewportSize({ width: 1024, height: 900 })
  await visit('&flow_port_node=retired-node')
  await expect(page.getByText('未读到这个标准节点', { exact: true })).toBeVisible()
  await dialog('标准节点').getByRole('button', { name: '关闭', exact: true }).click()
  const search = page.getByRole('textbox', { name: '搜索标准节点' })
  await search.fill('生成厂商采购单')
  await search.press('Enter')
  await page.getByRole('button', { name: /^查看 生成厂商采购单/u }).click()
  await inspect('生成厂商采购单', '按厂商生成的已批准采购单')
  await inspect('生成厂商采购单', '财务批准采购')
  await expect(dialog('生成厂商采购单')).toContainText('批准数量冻结')
  await expect(dialog('生成厂商采购单').locator('a, [role="link"]')).toHaveCount(0)
  await expect(page).toHaveURL(({ searchParams }) => searchParams.get('library') === 'all' && searchParams.get('q') === '生成厂商采购单')
  await assertNoHorizontalOverflow(page)
}

export function createDevBusinessChainNavigationScenarios({ assert, assertNoHorizontalOverflow }) {
  return [{
    name: 'dev-business-chain-navigation-desktop',
    path: '/__dev/status-flows',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      const flowViews = page.getByRole('tablist', { name: '流程视图', exact: true })
      await expect(flowViews.getByRole('tab')).toHaveText(['订单全流程', '异常处理', '财务关联概览'])
      const originalTabs = await flowViews.elementHandle()
      const financeTab = flowViews.getByRole('tab', { name: '财务关联概览', exact: true })
      const roleSelect = page.getByRole('button', { name: /^参与岗位：/u })
      const exceptionSelect = page.getByRole('button', { name: /^异常类型：/u })
      await roleSelect.click()
      await expect(roleSelect).toHaveAttribute('aria-expanded', 'true')
      await expect(page.getByRole('dialog', { name: '选择参与岗位' }).getByRole('combobox')).toHaveCount(0)
      await page.getByRole('dialog', { name: '选择参与岗位' }).getByRole('button', { name: '工程', exact: true }).click()
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_role') === 'engineering')
      await expect(page.locator('[data-chain-stage]')).toHaveCount(17)
      await financeTab.click()
      await expect(financeTab).toHaveAttribute('aria-selected', 'true')
      await expect(page.locator('[data-finance-overview]')).toBeVisible()
      await expect(roleSelect).toHaveCount(0)
      await expect(exceptionSelect).toHaveCount(0)
      expect(await flowViews.evaluate((current, previous) => current === previous, originalTabs)).toBe(true)
      await originalTabs.dispose()
      await flowViews.getByRole('tab', { name: '异常处理', exact: true }).click()
      await expect(roleSelect).toHaveCount(0)
      await expect(page.getByRole('button', { name: '关联筛选', exact: true })).toHaveCount(0)
      await exceptionSelect.click()
      await expect(exceptionSelect).toHaveAttribute('aria-expanded', 'true')
      await expect(page.getByRole('dialog', { name: '选择异常类型' }).getByRole('combobox')).toHaveCount(0)
      await expect(page.getByRole('dialog', { name: '选择异常类型' }).getByRole('button', { name: '首次来料不合格', exact: true })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(exceptionSelect).toBeFocused()
      await flowViews.getByRole('tab', { name: '订单全流程', exact: true }).click()
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_role') === 'engineering')
      await roleSelect.click()
      await page.getByRole('dialog', { name: '选择参与岗位' }).getByRole('button', { name: '全部岗位', exact: true }).click()
      await expect(page).toHaveURL((url) => !url.searchParams.has('flow_role'))

      await page.goto(new URL('/__dev/status-flows?flow_tab=exceptions&flow_exception=purchase_rejection&flow_role=engineering&flow_exception_origin=incoming_quality&flow_decision=return_to_vendor', page.url()).href)
      const exceptionDetail = page.getByRole('region', { name: '流程详情', exact: true })
      await expect(page.getByRole('button', { name: '按单核对', exact: true })).toHaveCount(0)
      await expect(exceptionDetail.getByRole('heading', { name: '退厂', exact: true })).toBeVisible()
      await expect(page.getByRole('combobox')).toHaveCount(0)
      await expect(exceptionSelect).toHaveCount(1)
      await expect(exceptionDetail.getByText(/^(关联动作与规则|关联产品能力|数据与验证)$/u)).toHaveCount(0)
      await exceptionDetail.getByRole('button', { name: '采购登记退厂范围', exact: true }).click()
      const rules = exceptionDetail.locator('.erp-dev-fulfillment-guide__instructions').filter({
        has: page.getByRole('heading', { name: '完成条件与撤销规则', exact: true }),
      })
      await expect(rules.getByRole('heading', { name: '完成条件与撤销规则' })).toBeVisible()
      await expect(rules.locator(':scope > p').nth(0)).toBeVisible()
      await expect(rules.locator(':scope > p').nth(1)).toBeVisible()
      await expect(exceptionDetail.getByRole('link')).toHaveText(['在流程探索中查看链路'])
      const exceptionEntry = exceptionDetail.getByRole('link', { name: '在流程探索中查看链路', exact: true })
      const exceptionURL = page.url()
      await exceptionEntry.click()
      await expect(page.getByRole('button', { name: '流程范围：采购拒收处置', exact: true })).toBeVisible()
      await page.goBack()
      await expect(page).toHaveURL(exceptionURL)
      await expect(exceptionEntry).toBeFocused()
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_role') === 'engineering' && url.searchParams.get('flow_decision') === 'return_to_vendor')

      await page.goto(new URL('/__dev/status-flows?flow_stage=incoming_quality&flow_role=purchase', page.url()).href)
      const orderEntry = page.getByRole('link', { name: '在流程探索中查看链路', exact: true })
      await expect(orderEntry).toHaveAttribute('href', '/__dev/flow-explorer?chain=purchase_to_inventory')
      const orderURL = page.url()
      await orderEntry.click()
      await expect(page.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })).toBeVisible()
      await page.goBack()
      await expect(page).toHaveURL(orderURL)
      await expect(orderEntry).toBeFocused()

      for (const [guide, chain, title] of [
        ['production_quality', 'production_exception', '生产异常决策与执行'],
        ['purchase_rejection', 'purchase_quality_disposition', '采购拒收处置'],
        ['outsourcing_rejection', 'outsourcing_quality_disposition', '委外不合格回货处置'],
      ]) {
        await page.goto(new URL(`/__dev/status-flows?flow_tab=exceptions&flow_exception=${guide}`, page.url()).href)
        const entry = page.getByRole('link', { name: '在流程探索中查看链路', exact: true })
        await expect(entry).toHaveAttribute('href', `/__dev/flow-explorer?chain=${chain}`)
        await entry.click()
        await expect(page.getByRole('button', { name: `流程范围：${title}`, exact: true })).toBeVisible()
        await page.goBack()
        await expect(page).toHaveURL((url) => url.searchParams.get('flow_exception') === guide)
        await expect(entry).toBeFocused()
      }

      await page.goto(new URL('/__dev/status-flows?flow_tab=finance', page.url()).href)
      await expect(financeTab).toHaveAttribute('aria-selected', 'true')
      await expect(page.locator('[data-finance-overview]')).toBeVisible()
      await page.setViewportSize({ width: 1024, height: 900 })
      await assertNoHorizontalOverflow(page)
    },
  }, {
    name: 'dev-business-node-lookup-desktop',
    path: '/__dev/status-flows',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    verify: (page) => verifyNodeLookup(page, { assert, assertNoHorizontalOverflow }),
  }]
}
