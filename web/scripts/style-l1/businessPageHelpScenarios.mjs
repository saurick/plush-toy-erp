import { openBusinessTableTool } from './businessTableTools.mjs'
import { BUSINESS_USABILITY_CATALOG, getBusinessHelpItem, getBusinessUsabilityEntry } from '../../src/erp/config/businessUsabilityCatalog.mjs'

export function createBusinessPageHelpScenarios({ assert, assertNoHorizontalOverflow, customerRuntimeEffectiveSession, outputDir, path }) {
  const triggerFor = (page) => page.getByRole('button', { name: '数据来源', exact: true })
  const panelFor = (page) => page.getByRole('region', { name: '数据来源', exact: true })
  const checkSource = async (page, entry, touch = false) => {
    const trigger = triggerFor(page)
    const panel = panelFor(page)
    await page.locator('.erp-business-operation-panel:visible').first().waitFor()
    assert.equal(await page.getByRole('button', { name: /页面说明$/u }).count(), 0)
    assert.equal(await panel.count(), 0)
    if (!entry.upstreamPageKeys.length) {
      assert.equal(await trigger.count(), 0, entry.key)
      return
    }
    await trigger.waitFor({ timeout: 7000 })
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
    const url = page.url()
    if (touch) await trigger.tap()
    else await trigger.press('Enter')
    await panel.waitFor()
    assert.equal(await trigger.getAttribute('aria-controls'), await panel.getAttribute('id'))
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
    assert.equal(await page.getByRole('dialog').count(), 0)
    const text = await panel.innerText()
    assert.ok(text.includes(entry.barHint || entry.sourceHint), `${entry.key} ${text}`)
    const nodes = [...entry.upstreamPageKeys, ...entry.downstreamPageKeys]
    const links = touch ? [] : nodes.filter((key) => customerRuntimeEffectiveSession.pages.includes(key))
      .map((key) => getBusinessUsabilityEntry(key).path)
    assert.deepEqual(await panel.getByRole('link').evaluateAll((items) => items.map((item) => item.getAttribute('href'))), links, entry.key)
    await assertNoHorizontalOverflow(page, entry.key)
    const close = panel.getByRole('button', { name: '关闭数据来源' })
    if (touch) await close.tap()
    else await close.press('Escape')
    await panel.waitFor({ state: 'detached' })
    assert.equal(await trigger.evaluate((el) => el === document.activeElement), true)
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
    assert.equal(page.url(), url)
  }
  const waitForHelpPopoverClosed = (page) => page.locator('.erp-business-inline-help-popover').waitFor({ state: 'hidden', timeout: 5000 })
  const verifyLocalPopover = async (page, popover) => {
    assert.equal(await popover.getByRole('link').count(), 0)
    const location = page.url()
    await page.keyboard.press('Escape')
    await waitForHelpPopoverClosed(page)
    assert.equal(page.url(), location)
    assert(await page.evaluate(() => document.activeElement?.classList.contains('erp-business-inline-help-trigger')))
  }
  return [
    {
      name: 'business-page-help-all-pages-desktop-light',
      path: BUSINESS_USABILITY_CATALOG[0].path,
      auth: 'admin',
      adminProfile: { is_super_admin: true },
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        for (const entry of BUSINESS_USABILITY_CATALOG.filter((item) => customerRuntimeEffectiveSession.pages.includes(item.key))) {
          await page.goto(new URL(entry.path, page.url()).href)
          const viewKey = { inventory: 'balances', inbound: 'purchase', 'accessories-purchase': 'list', 'processing-contracts': 'contracts' }[entry.key]
          await checkSource(page, getBusinessUsabilityEntry(entry.key, entry.key === 'outbound' ? 'material-issue' : viewKey))
          const otherViews = { outbound: ['outsourcing-issue'], inventory: ['reservations'] }
          for (const key of otherViews[entry.key] || []) {
            const view = getBusinessUsabilityEntry(entry.key, key)
            await page.getByRole('tab', { name: view.viewTitle, exact: true }).click()
            await page.getByRole('tab', { name: view.viewTitle, selected: true, exact: true }).waitFor()
            await checkSource(page, view)
          }
          if (entry.key === 'receivables') {
            await triggerFor(page).click()
            await page.getByRole('tab', { name: '到期顺序', exact: true }).click()
            await panelFor(page).waitFor({ state: 'detached', timeout: 5000 })
            await checkSource(page, entry)
          }
          if (entry.key === 'inbound') {
            await triggerFor(page).click()
            await page.getByRole('tab', { name: '成品入库', exact: true }).click()
            await panelFor(page).waitFor({ state: 'detached' })
            await checkSource(page, getBusinessUsabilityEntry('inbound', 'completion'))
          }
        }
        await page.goto(new URL('/erp/production/progress', page.url()).href)
        await page.getByRole('tab', { name: '异常处理', exact: true }).click()
        await page.getByRole('tab', { name: '异常处理', selected: true }).waitFor()
        await checkSource(page, getBusinessUsabilityEntry('production-progress', 'exceptions'))
      },
    },
    {
      name: 'business-page-help-purchase-receipt-mobile-dark',
      path: '/erp/warehouse/inbound?warehouse_view=purchase',
      auth: 'admin',
      adminProfile: { is_super_admin: true },
      effectiveSession: customerRuntimeEffectiveSession,
      themeMode: 'dark',
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      verify: async (page) => {
        await checkSource(page, getBusinessUsabilityEntry('inbound', 'purchase'), true)
      },
    },
    {
      name: 'business-page-help-mobile-dark',
      path: '/erp/finance/receivables',
      auth: 'admin',
      adminProfile: { is_super_admin: true },
      effectiveSession: customerRuntimeEffectiveSession,
      themeMode: 'dark',
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      verify: async (page) => {
        await checkSource(page, getBusinessUsabilityEntry('receivables'), true)
        await triggerFor(page).press('Space')
        await panelFor(page).waitFor()
        await page.screenshot({ path: path.join(outputDir, 'receivables-source-mobile-dark.png') })
        await triggerFor(page).press('Escape')
        await panelFor(page).waitFor({ state: 'detached' })
        await openBusinessTableTool(page, '列设置')
        const columnSettings = page.getByRole('dialog', { name: /^列设置/u })
        const paymentTermColumn = columnSettings.getByRole('checkbox', { name: '账期', exact: true })
        assert.equal(await paymentTermColumn.isChecked(), false, '账期辅助列默认收起，由账号按需显示')
        await paymentTermColumn.check()
        await columnSettings.getByRole('button', { name: '完成', exact: true }).click()
        await columnSettings.waitFor({ state: 'hidden' })
        const inline = page.getByRole('button', {
          name: '查看账期说明',
          exact: true,
        })
        await inline.scrollIntoViewIfNeeded()
        await inline.focus()
        await page.keyboard.press('Tab')
        await page.keyboard.press('Shift+Tab')
        const popover = page.locator(
          '.erp-business-inline-help-popover:visible'
        )
        await popover.waitFor()
        await popover
          .getByText(
            getBusinessHelpItem('receivables', 'payment-term').source,
            { exact: true }
          )
          .waitFor()
        await verifyLocalPopover(page, popover)
        const measurement = await page
          .locator('.ant-table-measure-cell-content')
          .first()
          .evaluate((element) => ({
            visibility: getComputedStyle(element).visibility,
            width: element.scrollWidth,
          }))
        assert.equal(measurement.visibility, 'hidden')
        assert(measurement.width > 0, '隐藏测量副本仍应保留真实列宽')
        const sortBefore = await inline.evaluate((element) =>
          element.closest('th')?.getAttribute('aria-sort')
        )
        await inline.tap()
        await popover.waitFor()
        assert.equal(
          await inline.evaluate((element) =>
            element.closest('th')?.getAttribute('aria-sort')
          ),
          sortBefore,
          '打开说明不能顺带改变表格排序'
        )
        await popover
          .getByText(
            getBusinessHelpItem('receivables', 'payment-term').example,
            { exact: true }
          )
          .waitFor()
        await page
          .getByRole('heading', { name: '财务管理', exact: true })
          .click()
        await waitForHelpPopoverClosed(page)
        await assertNoHorizontalOverflow(page, '手机账期问号')

        await page.goto(new URL('/erp/warehouse/inventory', page.url()).href)
        const inventoryHelp = page.getByRole('button', {
          name: '查看未预留数量说明',
          exact: true,
        })
        await inventoryHelp.scrollIntoViewIfNeeded()
        await inventoryHelp.focus()
        await popover.waitFor()
        const inventoryFormula = getBusinessHelpItem(
          'inventory',
          'available-quantity'
        )
        for (const text of [
          inventoryFormula.explanation,
          inventoryFormula.source,
          inventoryFormula.example,
        ]) {
          await popover.getByText(text, { exact: true }).waitFor()
        }
        await verifyLocalPopover(page, popover)
        const inventorySortBefore = await inventoryHelp.evaluate((element) =>
          element.closest('th')?.getAttribute('aria-sort')
        )
        await inventoryHelp.press('Enter')
        await popover.waitFor()
        assert.equal(
          await inventoryHelp.evaluate((element) =>
            element.closest('th')?.getAttribute('aria-sort')
          ),
          inventorySortBefore,
          '键盘打开公式不能触发表格排序'
        )
        await verifyLocalPopover(page, popover)
      },
    },
  ]
}
