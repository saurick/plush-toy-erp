import { expect } from 'playwright/test'
import assert from 'node:assert/strict'
import path from 'node:path'

export async function chooseProductCoreOption(page, name, label) {
  const field = page.getByRole('combobox', { name, exact: true })
  await field.locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " ant-select ")][1]').locator('.ant-select-selector').click()
  const popup = page.locator('.ant-select-dropdown:visible')
  await popup.locator('.ant-select-item-option-content').getByText(label, { exact: true }).click()
  await popup.waitFor({ state: 'hidden' })
}

export async function verifyProductCoreLayout(page, { assertNoHorizontalOverflow }) {
  const originalViewport = page.viewportSize()
  const toolbar = page.getByRole('group', { name: '能力清单筛选', exact: true })
  const search = toolbar.getByRole('textbox', { name: '搜索产品能力', exact: true })
  const table = page.getByRole('region', { name: '产品能力清单', exact: true }).getByRole('table')
  const headers = table.getByRole('columnheader')
  const headerWidths = () => headers.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().width))
  const clear = toolbar.getByRole('button', { name: '清除筛选', exact: true })
  await expect(headers).toHaveText(['产品能力', '台账状态', '内核归属', '当前可用范围'])
  await expect(page.locator('.erp-dev-page-header').getByRole('textbox', { name: '搜索产品能力' })).toHaveCount(0)
  try {
    for (const width of [1024, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 })
      await page.evaluate(() => document.fonts.ready)
      const initialWidths = await headerWidths()
      const toolbarBox = await toolbar.boundingBox()
      const searchNode = await search.elementHandle()
      for (const [field, label, queryKey, value] of [
        ['台账状态', '可试用', 'ledger_status', '可试用'],
        ['内核归属', '部分进入', 'status', 'partial'],
        ['内核归属', '已进入内核', 'status', 'entered'],
      ]) {
        await chooseProductCoreOption(page, field, label)
        await expect(page).toHaveURL((url) => url.searchParams.get(queryKey) === value)
        assert(await searchNode.evaluate((input) => input.isConnected), '更换筛选时复用搜索输入')
        assert.deepEqual(await toolbar.boundingBox(), toolbarBox, '筛选时工具栏位置与尺寸稳定')
        const widths = await headerWidths()
        assert(widths.every((value, column) => Math.abs(value - initialWidths[column]) <= 1), '全部与组合筛选沿用同一列宽')
        if (value === 'partial') await expect(table.getByText('没有匹配的产品能力', { exact: true })).toBeVisible()
        await assertNoHorizontalOverflow(page)
      }
      await search.fill('没有匹配的能力查询')
      await search.press('Enter')
      await expect(table.getByText('没有匹配的产品能力', { exact: true })).toBeVisible()
      await clear.click()
      await expect(search).toHaveValue('')
      await expect(clear).toBeDisabled()
      await expect(table.getByRole('button').first()).toBeVisible()
    }
  } finally {
    await page.setViewportSize(originalViewport)
  }
}

export async function verifyProductCoreRelations(page, { assertNoHorizontalOverflow }) {
  const origin = new URL(page.url()).origin
  const originalURL = page.url()
  const writes = []
  const recordRequest = (request) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method()) && /\/__dev\/api\//u.test(request.url())) writes.push(request.url())
  }
  page.on('request', recordRequest)
  const emptyReports = (route) => route.fulfill({ json: { batches: [] } })
  await page.route('**/__dev/api/qa/business-chain-audit', emptyReports)
  try {
    for (const [capability, chainKey, chainLabel] of [
      ['出货', 'delivery_to_settlement', '成品出货到应收建立'],
      ['应收、应付、发票、收付款、核销与账款调整', 'finance_payment_and_reversal', '首款、结算与退款'],
      ['生产订单、WIP、生产事实与委外', 'production_exception', '生产异常决策与执行'],
    ]) {
      const search = new URLSearchParams({ status: 'entered', q: capability, capability })
      const sourceURL = `${origin}/__dev/product-core?${search}`
      await page.goto(sourceURL)
      const detail = page.getByRole('region', { name: '当前能力详情', exact: true })
      await detail.getByRole('heading', { name: capability, exact: true }).waitFor()
      const links = detail.getByRole('region', { name: '关联业务与证据', exact: true })
      await links.and(page.locator('[aria-busy="false"]')).waitFor()
      const definition = links.getByRole('link', { name: chainLabel, exact: true })
      await expect(definition).toHaveAttribute('href', `/__dev/flow-explorer?chain=${chainKey}`)
      await definition.click()
      await page.getByRole('button', { name: `流程范围：${chainLabel}` }).waitFor()
      assert.equal(new URL(page.url()).pathname, '/__dev/flow-explorer')
      await page.getByRole('button', { name: '用途与交接', exact: true }).click()
      const purpose = page.getByRole('dialog', { name: chainLabel, exact: true })
      const reverse = purpose.getByRole('region', { name: '关联产品能力', exact: true }).getByRole('link', { name: capability, exact: true })
      await reverse.click()
      await detail.getByRole('heading', { name: capability, exact: true }).waitFor()
      await page.getByRole('button', { name: '返回 流程探索', exact: true }).click()
      await expect(reverse).toBeFocused()
      const evidence = purpose.locator('section.erp-dev-reading-section').filter({
        has: page.getByRole('heading', { name: /^数据与验证/u }),
      })
      await expect(evidence.getByRole('link', { name: '链路实测报告', exact: true })).toBeVisible()
      assert.equal(new URL(await evidence.getByRole('link', { name: '链路实测报告', exact: true }).getAttribute('href'), origin).searchParams.get('chain'), chainKey)
      assert.equal(await evidence.getByRole('link', { name: '版本发布记录', exact: true }).getAttribute('href'), '/__dev/version-center?view=history')
      assert((await evidence.innerText()).includes('二者都不代表客户验收'))
      await page.getByRole('button', { name: '返回 产品能力', exact: true }).click()
      await definition.waitFor()
      assert.equal(new URL(page.url()).searchParams.get('q'), capability)
      assert.equal(new URL(page.url()).searchParams.get('status'), 'entered')
      assert.equal(new URL(page.url()).searchParams.get('capability'), capability)
      await page.waitForFunction((name) => document.activeElement?.textContent.trim() === name, chainLabel)
      await page.waitForFunction(() => !window.history.state?.usr?.flowRestoreFrame)
      await links.getByRole('link', { name: `${chainLabel}实测报告`, exact: true }).click()
      await page.getByText('尚未采集链路实测报告。', { exact: true }).waitFor()
      assert.equal(new URL(page.url()).searchParams.get('chain'), chainKey, '无报告仍保留所查链路')
      assert.equal(await page.getByRole('heading', { name: '当前定义关联的产品能力', exact: true }).count(), 0, '报告关联区随实际报告展示')
      assert.equal(await page.getByText('本批次步骤均通过', { exact: true }).count(), 0, '入口关联不能将缺失报告提升为通过')
      await page.getByRole('button', { name: '返回 产品能力', exact: true }).click()
      await definition.waitFor()
      await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, `${chainLabel}实测报告`)
      await page.waitForFunction(() => !window.history.state?.usr?.flowRestoreFrame)
      if (chainKey === 'delivery_to_settlement') {
        await links.getByRole('link', { name: '版本发布记录', exact: true }).click()
        await page.getByRole('tab', { name: '操作记录', exact: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('view'), 'history')
        await page.getByRole('button', { name: '返回 产品能力', exact: true }).click()
        await definition.waitFor()
        await page.waitForFunction(() => document.activeElement?.textContent === '版本发布记录')
        assert.equal(new URL(page.url()).searchParams.get('q'), capability, '版本中心补齐默认范围时不丢失来源阅读上下文')
      }
      for (const width of [1024, 1280, 1920]) {
        await page.setViewportSize({ width, height: 900 })
        await assertNoHorizontalOverflow(page)
        assert(await links.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), '长能力及链路名称在详情内换行')
      }
      if (chainKey === 'production_exception' && process.env.STYLE_L1_OUTPUT_DIR) {
        const viewport = page.viewportSize()
        await page.setViewportSize({ width: 3840, height: 2160 })
        await detail.getByRole('heading', { name: capability, exact: true }).scrollIntoViewIfNeeded()
        await page.screenshot({ path: path.join(process.env.STYLE_L1_OUTPUT_DIR, 'product-capability-4k.png') })
        await page.setViewportSize(viewport)
      }
    }
    for (const [query, chainKey, capability] of [
      ['flow_stage=shipment', 'delivery_to_settlement', '出货'],
      ['flow_stage=financial_settlement', 'finance_payment_and_reversal', '应收、应付、发票、收付款、核销与账款调整'],
    ]) {
      await page.goto(`${origin}/__dev/status-flows?view=chain&chain=all&${query}`)
      const panel = page.getByRole('region', { name: '流程详情', exact: true })
      const links = panel.locator(`[data-chain-capabilities="${chainKey}"]`)
      await links.getByRole('link', { name: capability, exact: true }).click()
      await page.getByRole('region', { name: '当前能力详情', exact: true }).getByRole('heading', { name: capability, exact: true }).waitFor()
      await page.getByRole('button', { name: '返回 业务链路', exact: true }).click()
      await links.waitFor()
      for (const [key, value] of new URLSearchParams(query)) {
        assert.equal(new URL(page.url()).searchParams.get(key), value, '返回保留原环节选择')
      }
      await assertNoHorizontalOverflow(page)
    }
    await page.goto(`${origin}/__dev/status-flows?flow_tab=exceptions&flow_exception=production_quality`)
    const exceptionLink = page.getByRole('link', { name: '在流程探索中查看链路', exact: true })
    await expect(exceptionLink).toHaveAttribute('href', '/__dev/flow-explorer?chain=production_exception')
    await exceptionLink.click()
    await page.getByRole('button', { name: '流程范围：生产异常决策与执行', exact: true }).waitFor()
    await page.getByRole('button', { name: '返回 异常详情', exact: true }).click()
    await expect(page).toHaveURL((url) => url.searchParams.get('flow_exception') === 'production_quality')
    await expect(exceptionLink).toBeFocused()
    await page.goto(`${origin}/__dev/product-core?${new URLSearchParams({ capability: 'SaaS、多租户、license 与计费' })}`)
    const unrelated = page.getByRole('region', { name: '关联业务与证据', exact: true })
    await unrelated.getByText('当前能力没有登记关联的业务链路，按现有可用范围与边界核对。', { exact: true }).waitFor()
    assert.equal(await unrelated.getByRole('link').count(), 0, '无关联时不残留上一能力的入口')
    assert.deepEqual(writes, [], '查看关联不运行测试、发布或业务写入')
  } finally {
    page.off('request', recordRequest)
    await page.unroute('**/__dev/api/qa/business-chain-audit', emptyReports)
    await page.goto(originalURL)
  }
}
