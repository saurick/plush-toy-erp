import { expect } from 'playwright/test'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'

async function verifyFulfillmentPorts(page, { assert, assertNoHorizontalOverflow }) {
  const target = '/__dev/status-flows'
  const purchaseNode = 'node:generated_purchase_order'
  const purchaseLabel = '按厂商生成的已批准采购单'
  const flowViews = page.getByRole('tablist', { name: '流程视图', exact: true })
  const portsTab = flowViews.getByRole('tab', { name: '输入输出端口', exact: true })
  const ports = page.getByRole('region', { name: '输入输出端口', exact: true })
  const picker = ports.getByRole('combobox', { name: '业务节点', exact: true })
  const dropdown = page.locator('.ant-select-dropdown:visible')
  const visit = (query) => page.goto(new URL(`${target}?${query}`, page.url()).href)
  const urlNode = (id) => `flow_tab=ports&flow_port_node=${encodeURIComponent(id)}`

  await page.setViewportSize({ width: 1440, height: 900 })
  await visit('flow_role=engineering')
  await verifyMobileNavigationMotion(page, assert, '#task-fulfillment-guide [role="tablist"]', 3)
  await expect(ports.getByText('选择业务节点后查看输入与输出')).toBeVisible()
  await verifyMobileNavigationMotion(page, assert, '#task-fulfillment-guide [role="tablist"]', 0, true)
  await flowViews.getByRole('tab', { name: '订单全流程', exact: true }).press('End')
  await expect(portsTab).toBeFocused()
  await expect(portsTab).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveURL((url) => url.searchParams.get('flow_role') === 'engineering')

  await page.setViewportSize({ width: 1024, height: 900 })
  await picker.click()
  const list = dropdown.locator('.rc-virtual-list-holder')
  await expect(list).toBeVisible()
  for (let index = 0; index < 12; index += 1) await picker.press('ArrowDown')
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  const popup = await dropdown.boundingBox()
  assert(popup && popup.x >= 0 && popup.y >= 0 && popup.x + popup.width <= 1025 && popup.y + popup.height <= 901)
  await picker.fill('按厂商生成 已批准采购单')
  const match = dropdown.getByRole('option')
  await expect(match).toHaveText([`销售受理到生产准备 / ${purchaseLabel}`])
  await expect(picker).toHaveAttribute('aria-activedescendant', await match.getAttribute('id'))
  await picker.press('Enter')
  await expect(ports.getByRole('heading', { name: purchaseLabel, exact: true })).toBeVisible()
  await expect(ports.getByRole('region', { name: '输入', exact: true }).getByRole('heading')).toHaveText('1 个输入')
  await expect(ports.getByRole('region', { name: '输出', exact: true }).getByRole('heading')).toHaveText('0 个输出')
  const graph = ports.getByRole('region', { name: `${purchaseLabel}直接端口关系图`, exact: true })
  await expect(graph).toHaveAttribute('data-graph-status', 'rendered')
  await expect(graph).toHaveAttribute('data-flow-edge-count', '1')
  await expect(page).toHaveURL((url) => url.searchParams.get('flow_port_node') === purchaseNode)

  await page.reload()
  await expect(ports.getByRole('heading', { name: purchaseLabel, exact: true })).toBeVisible()
  const details = ports.getByRole('link', { name: '查看完整链路', exact: true })
  await expect(details).toHaveAttribute('href', '/__dev/flow-explorer?chain=sales_to_production&node=generated_purchase_order')
  await details.click()
  await page.getByRole('button', { name: `返回 ${purchaseLabel}`, exact: true }).click()
  await expect(page).toHaveURL((url) => url.searchParams.get('flow_port_node') === purchaseNode)
  await expect(details).toBeFocused()

  await ports.getByRole('region', { name: '输入', exact: true }).getByRole('button', { name: '生成厂商采购单', exact: true }).click()
  await expect(ports.getByRole('heading', { name: '生成厂商采购单', exact: true })).toBeVisible()
  await expect(picker).toBeFocused()
  await expect(ports.getByRole('region', { name: '输出', exact: true }).getByRole('button', { name: purchaseLabel, exact: true })).toBeVisible()

  await picker.fill('找不到的业务节点')
  await expect(dropdown).toContainText('没有匹配的选项')
  await picker.press('Escape')
  await expect(dropdown).toHaveCount(0)
  await ports.locator('.ant-select-clear').click()
  await expect(page).toHaveURL((url) => !url.searchParams.has('flow_port_node'))
  await expect(ports.getByText('选择业务节点后查看输入与输出')).toBeVisible()

  await visit(`${urlNode('retired-node')}&flow_role=engineering`)
  await expect(ports.getByText('所选业务节点已失效')).toBeVisible()
  await picker.fill('销售受理 已批准采购单')
  await dropdown.getByRole('option', { name: `销售受理到生产准备 / ${purchaseLabel}`, exact: true }).click()
  await expect(ports.getByText('所选业务节点已失效')).toHaveCount(0)
  await flowViews.getByRole('tab', { name: '异常处理', exact: true }).click()
  await expect(page).toHaveURL((url) => url.searchParams.get('flow_tab') === 'exceptions' && !url.searchParams.has('flow_port_node') && url.searchParams.get('flow_role') === 'engineering')
  await expect(page.getByRole('combobox', { name: '异常类型', exact: true })).toBeVisible()
  await flowViews.getByRole('tab', { name: '财务关联概览', exact: true }).click()
  await expect(page.locator('[data-finance-overview]')).toBeVisible()
  await portsTab.click()
  await expect(ports.getByText('选择业务节点后查看输入与输出')).toBeVisible()

  await visit(urlNode('node:effective_bom'))
  await expect(ports.getByRole('region', { name: '输入', exact: true }).getByRole('heading')).toHaveText('0 个输入')
  await expect(ports.getByRole('region', { name: '输出', exact: true }).getByRole('button', { name: '完成订单工程资料', exact: true })).toBeVisible()

  await visit(urlNode('node:sales_acceptance'))
  const branches = ports.getByRole('region', { name: '分组中的独立节点', exact: true }).getByRole('button', { name: '提交销售订单', exact: true })
  await expect(branches).toHaveCount(2)
  await branches.first().click()
  await expect(ports.getByText('启动时登记的来源单据', { exact: true })).toBeVisible()
  await expect(page).toHaveURL((url) => url.searchParams.get('flow_port_node') === 'process:sales_to_production:sales_order_acceptance/approval_pmc:submit_sales_order')

  await visit('view=chain&chain=sales_to_production')
  await expect(portsTab).toHaveCount(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(new URL('/__dev/ui-design?page=workbench', page.url()).href)
  const frame = page.frameLocator('iframe[title="ERP 最新可交互设计"]')
  await frame.getByRole('navigation', { name: '效能工作台主导航', exact: true }).getByRole('button', { name: '流程探索', exact: true }).click()
  await frame.getByRole('tab', { name: '输入输出端口', exact: true }).click()
  const portsSample = frame.getByRole('region', { name: '输入输出端口', exact: true })
  await portsSample.getByRole('combobox', { name: '业务节点', exact: true }).click()
  await portsSample.getByRole('option', { name: `销售受理到生产准备 / ${purchaseLabel}`, exact: true }).click()
  await expect(portsSample.getByRole('heading', { name: '1 个输入', exact: true })).toBeVisible()
  await expect(portsSample.getByRole('link', { name: '在工作台检索业务节点', exact: true })).toHaveAttribute('href', `${target}?${urlNode(purchaseNode)}`)
  await visit(urlNode(purchaseNode))
  await expect(graph).toHaveAttribute('data-graph-status', 'rendered')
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
      await expect(flowViews.getByRole('tab')).toHaveText(['订单全流程', '异常处理', '财务关联概览', '输入输出端口'])
      const originalTabs = await flowViews.elementHandle()
      const financeTab = flowViews.getByRole('tab', { name: '财务关联概览', exact: true })
      const roleSelect = page.getByRole('combobox', { name: '参与岗位', exact: true })
      const exceptionSelect = page.getByRole('combobox', { name: '异常类型', exact: true })
      await roleSelect.click()
      await expect(roleSelect).not.toBeEditable()
      await page.getByRole('option', { name: '工程', exact: true }).click()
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
      await expect(exceptionSelect).not.toBeEditable()
      await expect(page.getByRole('option', { name: '首次来料不合格', exact: true })).toBeVisible()
      await exceptionSelect.press('Escape')
      await flowViews.getByRole('tab', { name: '订单全流程', exact: true }).click()
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_role') === 'engineering')
      await page.locator('.erp-dev-fulfillment-guide__role-select .ant-select-clear').click()
      await expect(page).toHaveURL((url) => !url.searchParams.has('flow_role'))

      await page.goto(new URL('/__dev/status-flows?flow_tab=exceptions&flow_exception=purchase_rejection&flow_role=engineering&flow_exception_origin=incoming_quality&flow_decision=return_to_vendor', page.url()).href)
      const exceptionDetail = page.getByRole('region', { name: '流程详情', exact: true })
      await expect(page.locator('.erp-dev-flow-header').getByText('流程设计，实际进度见「实例跟踪」')).toBeVisible()
      await expect(exceptionDetail.getByRole('heading', { name: '退厂', exact: true })).toBeVisible()
      await expect(page.getByRole('combobox')).toHaveCount(1)
      await expect(exceptionDetail.getByText(/^(关联动作与规则|关联产品能力|数据与验证)$/u)).toHaveCount(0)
      await exceptionDetail.getByRole('button', { name: '采购登记退厂范围', exact: true }).click()
      const rules = exceptionDetail.locator('details').filter({ hasText: '完成条件与撤销规则' })
      await rules.locator('summary').click()
      await expect(rules).toHaveAttribute('open', '')
      await expect(rules.locator('p').first()).toBeVisible()
      await expect(exceptionDetail.getByRole('link')).toHaveText(['在流程探索中查看链路'])
      const exceptionEntry = exceptionDetail.getByRole('link', { name: '在流程探索中查看链路', exact: true })
      const exceptionURL = page.url()
      await exceptionEntry.click()
      await expect(page.getByRole('button', { name: '流程范围：采购拒收处置', exact: true })).toBeVisible()
      await page.getByRole('button', { name: '返回 异常详情', exact: true }).click()
      await expect(page).toHaveURL(exceptionURL)
      await expect(exceptionEntry).toBeFocused()
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_role') === 'engineering' && url.searchParams.get('flow_decision') === 'return_to_vendor')

      await page.goto(new URL('/__dev/status-flows?flow_stage=incoming_quality&flow_role=purchase', page.url()).href)
      const orderEntry = page.getByRole('link', { name: '在流程探索中查看链路', exact: true })
      await expect(orderEntry).toHaveAttribute('href', '/__dev/flow-explorer?chain=purchase_to_inventory')
      const orderURL = page.url()
      await orderEntry.click()
      await expect(page.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })).toBeVisible()
      await page.getByRole('button', { name: '返回 订单全流程', exact: true }).click()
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
        await page.getByRole('button', { name: '返回 异常详情', exact: true }).click()
        await expect(page).toHaveURL((url) => url.searchParams.get('flow_exception') === guide)
        await expect(entry).toBeFocused()
      }

      await page.goto(new URL('/__dev/ui-design?page=workbench', page.url()).href)
      const frame = page.frameLocator('iframe[title="ERP 最新可交互设计"]')
      await frame.getByRole('table', { name: '开发工具对照' })
        .getByRole('button', { name: '业务链路', exact: true }).click()
      await frame.getByRole('tab', { name: '财务关联概览', exact: true }).click()
      await expect(frame.locator('[data-flow-directory-view="finance"]').getByRole('combobox', { name: '参与岗位', exact: true })).toHaveCount(0)
      const financeLink = frame.getByRole('link', { name: '查看三行关联概览', exact: true })
      await expect(financeLink).toHaveAttribute('href', '/__dev/status-flows?flow_tab=finance')
      await page.goto(new URL(await financeLink.getAttribute('href'), page.url()).href)
      await expect(financeTab).toHaveAttribute('aria-selected', 'true')
      await expect(page.locator('[data-finance-overview]')).toBeVisible()
      await page.setViewportSize({ width: 1024, height: 900 })
      await assertNoHorizontalOverflow(page)
    },
  }, {
    name: 'dev-fulfillment-ports-desktop',
    path: '/__dev/status-flows',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    verify: (page) => verifyFulfillmentPorts(page, { assert, assertNoHorizontalOverflow }),
  }]
}
