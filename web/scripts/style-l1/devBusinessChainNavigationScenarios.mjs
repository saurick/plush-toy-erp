import { chooseWorkbenchFilter } from './workbenchFilter.mjs'
import { expect } from 'playwright/test'
import { assertReadableOnBackground } from './colorAssertions.mjs'
import { verifyArchiveLinks } from './modelWorkspaceMenu.mjs'

async function verifyNodeLookup(page, { assertNoHorizontalOverflow }) {
  const visit = (suffix) => page.goto(new URL('/__dev/flow-explorer?library=all' + suffix, page.url()).href)
  const purchase = '按厂商生成的已批准采购单'
  const dialog = (name) => page.getByRole('dialog', { name, exact: true })
  await visit('&node=node%3Agenerated_purchase_order')
  await expect(page).toHaveURL(new URL('/__dev/flow-explorer?library=all&node=node%3Agenerated_purchase_order', page.url()).href)
  const archive = page.locator('[data-selected-node]')
  await expect(archive.getByRole('heading', { name: purchase, exact: true })).toBeVisible()
  await page.reload()
  await expect(archive).toContainText(purchase)
  await expect(archive.locator('[data-chart="carrier"]')).toBeVisible()
  await verifyArchiveLinks(archive)
  const locate = archive.getByRole('link', { name: '在节点拓扑定位', exact: true })
  await expect(locate).toBeInViewport()
  await expect(archive.locator('[data-canvas-target]')).toContainText('节点明细可见')
  await locate.click()
  await expect(page.locator('[data-design-node="node:generated_purchase_order"][data-selected]')).toBeVisible()
  await expect(page.locator('[aria-label="图形显示"] input[value="all"]')).toBeChecked()
  await page.goBack()
  await expect(archive).toHaveAttribute('data-selected-node', 'node:generated_purchase_order')
  const producer = 'step:material_request:creates_source:generated_purchase_order'
  await archive.locator(`.erp-archive-note [data-node-target="${producer}"]`).click()
  await expect(archive).toHaveAttribute('data-selected-node', producer)
  const references = archive.getByRole('region', { name: '场景与履约引用' })
  await expect(references.getByRole('link')).toHaveCount(2)
  await references.locator('a[href*="scene="]').click()
  await expect(page.locator('[data-stage="source-material_request"][aria-pressed="true"]')).toBeVisible()
  await expect(page.locator('.erp-scene__list [aria-pressed="true"]')).toContainText('生成厂商采购单')
  await page.goBack()
  await references.locator('a[href*="workspace=atlas"]').click()
  const stage = page.locator('[data-stage-normal="sales_order"]')
  await expect(stage.locator('[data-selected-substep="purchase"]')).toBeVisible()
  await expect(stage.locator('[data-relation-action]')).toHaveAttribute('data-relation-action', `sales_order/purchase/sales_to_production/${producer.slice(5)}`)
  await page.goBack()
  await expect(archive).toHaveAttribute('data-selected-node', producer)
  await page.goto(new URL('/__dev/flow-explorer?focus=node%3Agenerated_purchase_order', page.url()).href)
  const inspect = async (panel, label) => {
    const path = panel.getByRole('region', { name: '输入、办理与结果', exact: true })
    await expect(path).toHaveAttribute('data-graph-status', 'rendered')
    const url = page.url()
    await path.getByRole('button', { name: label, exact: true }).click()
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('tab')).toHaveCount(0)
    await expect(page).toHaveURL(url)
  }
  await inspect(dialog(purchase), '生成厂商采购单')
  await expect(dialog(purchase).getByRole('button', { name: '返回上一项' })).toHaveCount(0)
  await assertNoHorizontalOverflow(page)

  await page.setViewportSize({ width: 1024, height: 900 })
  await visit('&node=retired-node')
  await expect(page.getByText('未读到这个登记项', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '返回建模目录' })).toHaveCount(0)
  await expect(page.locator('tr[data-archive-id][aria-selected="true"]')).toHaveCount(0)
  const search = page.getByRole('searchbox', { name: '搜索建模目录' })
  await search.fill('生成厂商采购单')
  await search.press('Enter')
  await page.getByRole('row', { name: /^生成厂商采购单/u }).click()
  await archive.locator('[data-graph-node="output"]').click()
  await expect(archive.locator('[data-contract-detail="output"]')).toContainText('按厂商生成的已批准采购单')
  await archive.locator('[data-graph-node="input"]').click()
  await expect(archive.locator('[data-contract-detail="input"]')).toContainText('财务批准采购')
  await expect(archive).toContainText('批准数量冻结')
  await verifyArchiveLinks(archive)
  await expect(page).toHaveURL(({ searchParams }) => searchParams.get('library') === 'all' && searchParams.get('q') === '生成厂商采购单')
  await archive.locator('[data-graph-node="output"]').click()
  await archive.locator('[data-contract-detail="output"] [data-node-target="node:generated_purchase_order"]').click()
  await expect(page.locator('tr[aria-selected="true"]')).toHaveAttribute('data-archive-id', 'node:generated_purchase_order')
  await expect(page).toHaveURL(({ searchParams }) => !searchParams.has('q') && searchParams.has('page'))
  await page.goBack()
  await expect(search).toHaveValue('生成厂商采购单')
  await assertNoHorizontalOverflow(page)
}

export function createDevBusinessChainNavigationScenarios({ assert, assertNoHorizontalOverflow }) {
  return [{
    name: 'dev-business-chain-navigation-desktop',
    path: '/__dev/flow-explorer',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      const tabs = page.getByRole('tablist', { name: '建模内容' })
      await expect(tabs.getByRole('tab')).toHaveText(['17 环节履约总图', '11 链跨链交接'])
      const lastTitle = page.locator('[data-chain-stage="financial_settlement"] [data-stage-card] > strong')
      await expect(lastTitle).toHaveText('尾款、对账与结清')
      await expect.poll(() => lastTitle.evaluate((title) => {
        const range = document.createRange()
        range.selectNodeContents(title)
        return range.getClientRects().length
      }), { message: '1440px 总图的末环节标题完整同排' }).toBe(1)
      const headings = page.locator('[data-chain-phase] .erp-dev-chain__phase-heading h3')
      await expect(headings).toHaveText(['接单与备料', '加工生产', '入库与交付'])
      const bands = await headings.evaluateAll((nodes) => nodes.map((node) => {
        const style = getComputedStyle(node.closest('[data-chain-phase]'))
        return {
          label: node.textContent,
          ink: getComputedStyle(node).color,
          fill: style.backgroundColor,
          border: style.borderTopColor,
          width: style.borderTopWidth,
        }
      }))
      assert.equal(new Set(bands.map(({ fill }) => fill)).size, 3, '履约阶段底色应彼此可辨')
      for (const band of bands) {
        assert.equal(band.width, '1px', band.label)
        assert.notEqual(band.border, band.fill, band.label)
        assertReadableOnBackground(band.ink, band.fill, band.label)
      }
      await expect.poll(() => headings.evaluateAll((nodes) => nodes.filter((node) => {
        const phase = node.closest('[data-chain-phase]').getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(node)
        const box = range.getBoundingClientRect()
        return range.getClientRects().length !== 1 || box.left < phase.left - 1 || box.right > phase.right + 1
      }).map((node) => node.textContent)), { message: '阶段标题单行且不越过阶段边界' }).toEqual([])
      await page.getByRole('button', { name: '切换订单履约总图为纵向布局' }).click()
      const vertical = page.locator('[data-orientation="vertical"] [data-chain-phase]')
      await expect(vertical).toHaveCount(3)
      const verticalBands = await vertical.evaluateAll((nodes) => nodes.map((node) => {
        const count = node.querySelector('.erp-dev-chain__phase-heading > span:last-child')
        const range = document.createRange()
        range.selectNodeContents(count)
        const box = range.getBoundingClientRect()
        const phase = node.getBoundingClientRect()
        const firstCard = node.querySelector('[data-chain-stage]').getBoundingClientRect()
        const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)))
        return {
          fill: getComputedStyle(node).backgroundColor,
          countFits: lines.size === 1 && box.top >= phase.top && box.bottom <= firstCard.top &&
            box.left >= phase.left && box.right <= phase.right,
        }
      }))
      assert.deepEqual(verticalBands, bands.map(({ fill }) => ({ fill, countFits: true })), '纵排保留阶段底色，环节数量在带内单行显示')
      await page.getByRole('button', { name: '切换订单履约总图为横向布局' }).click()
      const roleSelect = page.getByRole('button', { name: /^参与岗位：/u })
      const exceptionSelect = page.getByRole('button', { name: /^异常类型：/u })
      await roleSelect.click()
      await expect(roleSelect).toHaveAttribute('aria-expanded', 'true')
      await expect(page.getByRole('dialog', { name: '选择参与岗位' }).getByRole('combobox')).toHaveCount(0)
      await page.getByRole('dialog', { name: '选择参与岗位' }).getByRole('button', { name: '工程', exact: true }).click()
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_role') === 'engineering')
      await expect(page.locator('[data-chain-stage]')).toHaveCount(17)
      await page.locator('[data-stage-exception="incoming_quality"]').first().click()
      const detailTabs = page.getByRole('tablist', { name: '履约环节详情' })
      await expect(detailTabs.getByRole('tab')).toHaveText(['办理流程', '异常处理'])
      await expect(page.locator('[data-exception-plan="replacement"]')).toBeVisible()
      await page.locator('[data-handling-plan="return_to_vendor"]').click()
      await expect(page.locator('[data-exception-plan="return_to_vendor"]')).toBeVisible()
      await detailTabs.getByRole('tab', { name: '办理流程' }).click()
      await expect(page.locator('[data-stage-normal="incoming_quality"]')).toBeVisible()
      const drill = page.getByRole('link', { name: '下钻 L1 所属业务链', exact: true })
      await expect(drill).toHaveAttribute('href', '/__dev/flow-explorer?scene=purchase_to_inventory')
      const [tabsBox, linkBox] = await Promise.all([detailTabs.boundingBox(), drill.boundingBox()])
      assert(linkBox.x >= tabsBox.x + tabsBox.width - 1 && linkBox.y >= tabsBox.y - 1 &&
        linkBox.y + linkBox.height <= tabsBox.y + tabsBox.height + 1, '下钻入口位于页签右侧且不增加行高')
      await page.goBack()
      await expect(page.locator('[data-exception-plan="return_to_vendor"]')).toBeVisible()
      await page.goForward()
      await expect(page.locator('[data-stage-normal="incoming_quality"]')).toBeVisible()
      assert.equal(new URL(page.url()).searchParams.get('flow_role'), 'engineering')
      await detailTabs.getByRole('tab', { name: '异常处理' }).click()
      await expect(page.locator('[data-exception-plan="return_to_vendor"]')).toBeVisible()
      const source = page.url()
      await drill.click()
      await expect(page).toHaveURL((url) => url.searchParams.get('scene') === 'purchase_to_inventory')
      await page.locator('.erp-dev-page-header').getByRole('button', { name: /^返\s*回$/u }).click()
      await expect(page).toHaveURL(source)
      await expect(drill).toBeFocused()
      await expect(page.locator('[data-exception-plan="return_to_vendor"]')).toBeVisible()
      await detailTabs.getByRole('tab', { name: '办理流程' }).click()
      await roleSelect.click()
      await page.getByRole('dialog', { name: '选择参与岗位' }).getByRole('button', { name: '全部岗位', exact: true }).click()
      await expect(page).toHaveURL((url) => !url.searchParams.has('flow_role'))
      const filters = page.locator('[data-relation-filters] button[aria-haspopup="dialog"]')
      await expect(filters).toHaveText(['全部岗位', '全部对象', '全部权限'])
      await expect.poll(() => filters.evaluateAll((buttons) => buttons.filter((button) => {
        const value = button.querySelector('span')
        const range = document.createRange()
        range.selectNodeContents(value)
        return range.getClientRects().length !== 1 || value.scrollWidth > value.clientWidth + 1
      }).map((button) => button.textContent)), { message: '打开右栏后，短筛选值不折行、不截断' }).toEqual([])
      await assertNoHorizontalOverflow(page)

      await page.goto(new URL('/__dev/flow-explorer?flow_exception=purchase_rejection&flow_role=engineering&flow_exception_origin=incoming_quality&flow_decision=return_to_vendor', page.url()).href)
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
      await expect(exceptionDetail.getByRole('link')).toHaveCount(0)
      const related = page.locator('[aria-label="关联业务链"]')
      await expect(related).toContainText('采购拒收处置')
      await expect(related.locator('button,a')).toHaveCount(0)
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_role') === 'engineering' && url.searchParams.get('flow_decision') === 'return_to_vendor')

      await page.goto(new URL('/__dev/flow-explorer?flow_stage=incoming_quality&flow_role=purchase', page.url()).href)
      await expect(related).toContainText('采购下单到入库应付')
      await expect(related.locator('button,a')).toHaveCount(0)
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_role') === 'purchase')

      for (const [guide, title] of [
        ['production_quality', '生产异常决策与执行'],
        ['purchase_rejection', '采购拒收处置'],
        ['outsourcing_rejection', '委外不合格回货处置'],
      ]) {
        await page.goto(new URL(`/__dev/flow-explorer?flow_exception=${guide}`, page.url()).href)
        await expect(related.locator('strong')).toHaveText(title)
        await expect(related.locator('p').first()).not.toBeEmpty()
        await expect(related.locator('button,a')).toHaveCount(0)
        await expect(page).toHaveURL((url) => url.searchParams.get('flow_exception') === guide)
      }

      await page.goto(new URL('/__dev/business-rules?view=finance_rules&finance_topic=overview', page.url()).href)
      await expect(page.getByRole('button', { name: '财务视角：财务关联概览' })).toBeVisible()
      await expect(page.locator('[data-finance-overview]')).toBeVisible()
      await page.setViewportSize({ width: 1024, height: 900 })
      await assertNoHorizontalOverflow(page)
    },
  }, {
    name: 'dev-business-node-lookup-desktop',
    path: '/__dev/flow-explorer',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    verify: (page) => verifyNodeLookup(page, { assertNoHorizontalOverflow }),
  }]
}
