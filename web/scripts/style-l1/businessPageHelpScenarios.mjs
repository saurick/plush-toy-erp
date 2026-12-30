import { openBusinessTableTool } from './businessTableTools.mjs'
import { BUSINESS_USABILITY_CATALOG, getBusinessHelpItem, getBusinessUsabilityEntry } from '../../src/erp/config/businessUsabilityCatalog.mjs'
import { PURCHASE_RECEIPT_STEPS } from '../../src/common/consts/purchaseReceiptSteps.mjs'

export async function openBusinessPageGuide(page, trigger, { keyboard = false, touch = false } = {}) {
  if (keyboard) await trigger.press('Enter')
  else if (touch) await trigger.tap()
  else await trigger.click()
  await page.locator('.erp-business-page-help-modal[role="dialog"]').waitFor()
  await page.locator('.erp-supplemental-help-popover:visible').waitFor({ state: 'hidden' })
}

export function createBusinessPageHelpScenarios({ assert, assertNoHorizontalOverflow, customerRuntimeEffectiveSession, outputDir, path }) {
  const verifyPurchaseReceiptGuide = async (page, dialog) => {
    const guide = dialog.getByRole('region', { name: '采购收货对应步骤', exact: true })
    await guide.waitFor()
    const steps = Object.values(PURCHASE_RECEIPT_STEPS)
    const cards = guide.locator('article')
    assert.equal(await cards.count(), steps.length)
    const flows = guide.getByRole('group', { name: '输入、办理与结果', exact: true })
    assert.equal(await flows.count(), steps.length)
    for (const [index, step] of steps.entries()) {
      const flow = flows.nth(index)
      await flow.getByText(step.input.label, { exact: true }).waitFor()
      await flow.getByText(step.label, { exact: true }).waitFor()
      await flow.getByText(step.result.label, { exact: true }).waitFor()
      assert(!(await guide.innerText()).includes(step.key))
    }
    assert.equal(await guide.locator('img, canvas, iframe').count(), 0)
    await assertNoHorizontalOverflow(page, '采购收货步骤明细')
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
        for (const entry of BUSINESS_USABILITY_CATALOG) {
          await page.goto(new URL(entry.path, page.url()).href)
          const trigger = page.getByRole('button', {
            name: `查看${entry.title}页面说明`,
            exact: true,
          })
          await trigger.hover()
          const preview = page.locator('.erp-supplemental-help-popover:visible')
          assert.equal(await preview.count(), 0)
          assert.equal(await trigger.getAttribute('aria-haspopup'), 'dialog')
          assert.equal(await trigger.locator('[data-icon="info-circle"]').count(), 1)
          assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
          assert.equal(await page.getByRole('dialog').count(), 0)
          await openBusinessPageGuide(page, trigger)
          const dialog = page.getByRole('dialog', {
            name: `${entry.title}怎么用`,
            exact: true,
          })
          // 弹窗打开时背景对辅助技术隐藏，只有此处需要检查背景按钮状态。
          const backgroundTrigger = page.getByRole('button', {
            name: `查看${entry.title}页面说明`, exact: true, includeHidden: true,
          })
          assert.equal(await backgroundTrigger.getAttribute('aria-expanded'), 'true')
          await dialog.getByText(entry.task, { exact: true }).waitFor()
          assert.equal(await dialog.getByRole('button', { name: '这页怎么用' }).count(), 0)
          assert.equal(new URL(page.url()).pathname, entry.path, '页内帮助保留来源页面')
          if (entry.key === 'inbound') {
            await verifyPurchaseReceiptGuide(page, dialog)
          } else {
            await dialog.getByRole('heading', { name: '办理顺序', exact: true }).waitFor()
            await dialog.getByText(entry.completion, { exact: true }).waitFor()
            await dialog.getByText(entry.handoff, { exact: true }).waitFor()
            const explanations = dialog.locator('.erp-business-page-help__item')
            assert.equal(await explanations.count(), entry.items.length)
            if (entry.items.length) {
              await explanations.first().getByText(entry.items[0].explanation, { exact: true }).waitFor()
            }
          }
          const viewKey = { inventory: 'balances', inbound: 'purchase', 'accessories-purchase': 'list', 'processing-contracts': 'contracts' }[entry.key]
          const view = getBusinessUsabilityEntry(entry.key, viewKey)
          await dialog.getByText(`数据来源：${view.sourceHint}`, { exact: true }).waitFor()
          const nodes = [...view.upstreamPageKeys, ...view.downstreamPageKeys]
          const flow = dialog.getByRole('region', { name: '上下游来源' })
          assert.equal(await flow.count(), Number(nodes.length > 0))
          if (nodes.length) {
            assert.equal(await flow.locator('[aria-current="step"] b').textContent(), view.viewTitle || view.title)
          }
          const expectedLinks = nodes.filter((key) => customerRuntimeEffectiveSession.pages.includes(key))
            .map((key) => getBusinessUsabilityEntry(key).path)
          assert.deepEqual(await dialog.getByRole('link').evaluateAll((items) => items.map((item) => item.getAttribute('href'))), expectedLinks)
          await assertNoHorizontalOverflow(page, `${entry.key} 页内帮助`)
          await dialog.getByRole('button', { name: '我知道了', exact: true }).focus()
          await page.keyboard.press('Escape')
          await dialog.waitFor({ state: 'hidden', timeout: 5000 })
          await page.waitForFunction(
            (name) =>
              document.activeElement?.getAttribute('aria-label') === name,
            `查看${entry.title}页面说明`
          )
          assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
          assert.equal(await preview.count(), 0)
          if (entry.key === 'inbound') {
            await page.getByRole('tab', { name: '成品入库', exact: true }).click()
            await openBusinessPageGuide(page, trigger)
            await dialog.getByRole('heading', { name: '办理顺序', exact: true }).waitFor()
            assert.equal(await dialog.getByRole('region', { name: '采购收货对应步骤' }).count(), 0)
            await dialog.getByRole('button', { name: '我知道了', exact: true }).click()
            await dialog.waitFor({ state: 'hidden' })
          }
        }
        // 生产记录共用页头，切到异常时不能保留成品入库说明。
        await page.goto(new URL('/erp/production/progress', page.url()).href)
        await page.getByRole('tab', { name: '异常处理', exact: true }).click()
        await page
          .getByRole('button', { name: '查看异常处理页面说明', exact: true })
          .waitFor()
        assert.equal(
          await page
            .getByRole('button', { name: '查看生产记录页面说明', exact: true })
            .count(),
          0
        )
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
        const trigger = page.getByRole('button', { name: '查看入库办理页面说明', exact: true })
        await openBusinessPageGuide(page, trigger, { keyboard: true })
        const dialog = page.getByRole('dialog', { name: '入库办理怎么用', exact: true })
        await verifyPurchaseReceiptGuide(page, dialog)
        assert.equal(await dialog.getByRole('link').count(), 0)
        await dialog.getByRole('button', { name: '我知道了', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '查看入库办理页面说明')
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
        const trigger = page.getByRole('button', {
          name: '查看应收管理页面说明',
          exact: true,
        })
        await openBusinessPageGuide(page, trigger, { keyboard: true })
        const dialog = page.getByRole('dialog', {
          name: '应收管理怎么用',
          exact: true,
        })
        await dialog.waitFor()
        const formula = dialog
          .locator('.erp-business-page-help__item')
          .filter({ hasText: '月结和到期日期怎么算' })
        await formula
          .getByText(
            getBusinessHelpItem('receivables', 'payment-term').example,
            { exact: true }
          )
          .waitFor()
        await page.waitForFunction(() => {
          let element = document.querySelector(
            '.erp-business-page-help-modal[role="dialog"]'
          )
          if (!element) return false
          for (; element; element = element.parentElement) {
            if (Number(getComputedStyle(element).opacity) < 0.99) return false
          }
          return true
        })
        const geometry = await dialog.evaluate((element) => {
          const rect = element.getBoundingClientRect()
          const body = element.querySelector('.ant-modal-body')
          let opaque = true
          for (let node = element; node; node = node.parentElement) {
            if (Number(getComputedStyle(node).opacity) < 0.99) opaque = false
          }
          const topElement = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2
          )
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            width: innerWidth,
            height: innerHeight,
            modalWidth: rect.width,
            modalHeight: rect.height,
            opaque,
            onTop: element.contains(topElement),
            scrollable: body.scrollHeight > body.clientHeight,
          }
        })
        assert(
          geometry.modalWidth > 0 &&
            geometry.modalHeight > 0 &&
            geometry.opaque &&
            geometry.onTop &&
            geometry.left >= 0 &&
            geometry.right <= geometry.width &&
            geometry.top >= 0 &&
            geometry.bottom <= geometry.height,
          JSON.stringify(geometry)
        )
        assert(geometry.scrollable, '较长帮助在弹窗内滚动，不撑出手机屏幕')
        await assertNoHorizontalOverflow(page, '手机页内帮助')
        await page.screenshot({
          path: path.join(
            outputDir,
            'business-page-help-mobile-dark-expanded.png'
          ),
          fullPage: true,
        })
        await dialog
          .getByRole('button', { name: '我知道了', exact: true })
          .click()
        await dialog.waitFor({ state: 'hidden' })
        await page.waitForFunction(
          () =>
            document.activeElement?.getAttribute('aria-label') ===
            '查看应收管理页面说明'
        )
        await openBusinessPageGuide(page, trigger, { touch: true })
        await dialog.waitFor()
        await page.waitForFunction(() =>
          Boolean(
            document.activeElement?.closest('.erp-business-page-help-modal')
          )
        )
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'hidden' })
        await page.waitForFunction(
          () =>
            document.activeElement?.getAttribute('aria-label') ===
            '查看应收管理页面说明'
        )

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
