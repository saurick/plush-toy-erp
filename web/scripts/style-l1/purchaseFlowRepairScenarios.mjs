import path from 'node:path'
import { writeFile } from 'node:fs/promises'
import { expect } from 'playwright/test'
import { currentBusinessDate } from '../../src/erp/utils/businessDate.mjs'
import { PermissionCode } from '../../src/common/consts/permissions.generated.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertBusinessModalViewport } from './modalAssertions.mjs'
import { assertLineItemGroupHeaderInteraction } from './businessLineItemDisclosureAssertions.mjs'
import { purchaseReceiptDetails } from './purchaseReceiptAssertions.mjs'

const unix = (date) => Date.parse(`${date}T00:00:00Z`) / 1000

async function respond(route, payload, data) {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: payload.id,
      result: { code: 0, message: 'OK', data },
    }),
  })
}

async function selectRow(page, text) {
  const row = page
    .locator('.ant-table-tbody tr')
    .filter({ hasText: text })
    .first()
  await row.waitFor()
  const selection = row.locator('input[type="checkbox"], input[type="radio"]')
  if (await selection.count()) await selection.check()
  else await row.click()
}

async function selectionAction(page, name) {
  const actions = page.getByRole('button', { name, exact: true })
  for (let index = 0; index < (await actions.count()); index += 1) {
    const action = actions.nth(index)
    if (await action.isVisible()) return action
  }
  await page
    .getByRole('button', { name: /^更多操作，共/u })
    .first()
    .click()
  const menu = page.locator('.erp-business-selection-action-menu:visible')
  await menu.waitFor({ state: 'visible', timeout: 5000 })
  const action = menu.getByRole('button', { name, exact: true }).first()
  await action.waitFor({ state: 'visible', timeout: 5000 })
  return action
}

async function verifyPurchaseActionMenu(page, assert, outputDir) {
  await selectRow(page, 'PO-REPAIR-PRICE')
  await waitForFiniteAnimations(page)
  const trigger = page.getByRole('button', { name: /^更多操作，共/u })
  const menu = page.getByRole('toolbar', { name: '更多操作', exact: true })
  const rail = page.locator('[data-erp-list-operation-rail]')
  const first = menu.getByRole('button', { name: '维护交期', exact: true })
  const last = menu.getByRole('button', { name: '取消', exact: true })
  const frames = await trigger.evaluateHandle((button) => {
    const readings = []
    let frame
    const sample = () => {
      const list = document.getElementById(button.getAttribute('aria-controls'))
      const popup = list?.closest('.ant-dropdown')
      if (popup?.offsetHeight && getComputedStyle(popup).visibility === 'visible' && Number(getComputedStyle(popup).opacity) > 0) {
        const { left, top, bottom, right } = list.getBoundingClientRect()
        readings.push({ left, top, bottom, right })
      }
      if (readings.length < 120) frame = requestAnimationFrame(sample)
    }
    sample()
    return { readings, stop: () => cancelAnimationFrame(frame) }
  })
  try {
    await trigger.click()
    await expect(first).toBeFocused()
    await waitForFiniteAnimations(page)
    const samples = await frames.evaluate(({ readings }) => readings)
    await writeFile(path.join(outputDir, 'purchase-action-menu-frames.json'), JSON.stringify(samples, null, 2))
    const side = await rail.boundingBox()
    assert(samples.length > 0 && samples.every((box) => box.left >= side.x + side.width &&
      box.right <= 1440 && box.top >= 7 && box.bottom <= 833), '侧栏菜单从首个可见帧起避开操作区和视口边缘')
  } finally {
    await frames.evaluate(({ stop }) => stop())
    await frames.dispose()
  }
  await expect(menu.getByText('业务办理', { exact: true })).toBeInViewport({ ratio: 1 })
  await expect(last).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: path.join(outputDir, 'purchase-action-menu-side.png') })
  await menu.getByRole('button', { name: '相关单据' }).click()
  await expect(page.getByRole('menuitem', { name: '采购订单明细' })).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(trigger).toBeFocused()

  await page.setViewportSize({ width: 840, height: 410 })
  await expect(rail).toHaveCount(0)
  await waitForFiniteAnimations(page)
  await trigger.click()
  await expect(menu).toBeVisible()
  await waitForFiniteAnimations(page)
  await page.keyboard.press('End')
  await expect(last).toBeFocused()
  await expect(last).toBeInViewport({ ratio: 0.95 })
  assert(await menu.evaluate((node) => node.scrollTop > 0), '短窗通过菜单内部滚动到达末项')
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await trigger.click()
  const terms = menu.getByRole('button', { name: '补齐价格与交期', exact: true })
  await expect(terms).toBeFocused()
  await expect.poll(() => menu.evaluate((node) => node.scrollTop)).toBe(0)
  await page.setViewportSize({ width: 1440, height: 720 })
  await expect(rail).toBeVisible()
  await waitForFiniteAnimations(page)
  await expect(terms).toBeFocused()
  await expect(last).toBeInViewport({ ratio: 1 })
  await terms.click()
  const dialog = page.getByRole('dialog', { name: /补齐价格与交期/u })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: /^取\s*消$/u }).click()
  await expect(dialog).toBeHidden()
  await expect(menu).toBeHidden()

  await page.setViewportSize({ width: 1920, height: 690 })
  await page.getByRole('button', { name: '分栏', exact: true }).click()
  const pane = page.locator('.erp-split-pane--left')
  const splitTrigger = pane.getByRole('button', { name: /^更多操作，共/u })
  await expect(rail).toHaveCount(0)
  await waitForFiniteAnimations(page)
  await splitTrigger.click()
  await expect(menu).toBeVisible()
  await waitForFiniteAnimations(page)
  const bounds = await pane.boundingBox()
  const box = await menu.boundingBox()
  assert(box.x >= bounds.x && box.x + box.width <= bounds.x + bounds.width &&
    box.y >= bounds.y + 7 && box.y + box.height <= bounds.y + bounds.height - 7, '菜单留在所属分栏内')
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(splitTrigger).toBeFocused()
}

export function createPurchaseFlowRepairScenarios({
  assert,
  customerRuntimeEffectiveSession,
  outputDir,
}) {
  const common = {
    auth: 'admin',
    mockAdminRpc: true,
    effectiveSession: {
      ...customerRuntimeEffectiveSession,
      actions: [
        ...new Set([
          ...customerRuntimeEffectiveSession.actions,
          PermissionCode.FIELD_PROCUREMENT_COMMERCIAL_READ,
        ]),
      ],
    },
    viewport: { width: 3840, height: 2160 },
  }
  const today = currentBusinessDate()
  let termRequests = []
  const scenarios = [
    {
      ...common,
      name: 'purchase-confirmed-terms-retry-desktop',
      path: '/erp/purchase/accessories',
      adminProfile: { erp_preferences: { appearance: { formDisplay: 'section' } } },
      beforeNavigate: async (page) => {
        termRequests = []
        const order = {
          id: 91001,
          purchase_order_no: 'PO-REPAIR-PRICE',
          supplier_id: 1,
          supplier_snapshot: { name: '补价模拟材料厂' },
          currency: 'CNY',
          lifecycle_status: 'approved',
          version: 1,
          item_count: 2,
          purchase_date: unix(today),
          expected_arrival_date: null,
          supplier_confirmed_arrival_date: null,
        }
        const items = [
          {
            id: 91002,
            purchase_order_id: order.id,
            line_no: 1,
            line_status: 'open',
            material_id: 1,
            unit_id: 1,
            material_code_snapshot: 'MAT-PRICE',
            material_name_snapshot: '补价模拟布料',
            purchased_quantity: '4',
            unit_price: null,
            amount: null,
            expected_arrival_date: null,
          },
        ]
        items.push({ ...items[0], id: 91003, line_no: 2, material_id: 2, material_code_snapshot: 'MAT-PRICE-2', material_name_snapshot: '补价模拟里布', purchased_quantity: '6' })
        await page.route('**/rpc/purchase_order', async (route) => {
          const payload = route.request().postDataJSON()
          switch (payload?.method) {
            case 'list_purchase_orders':
              return respond(route, payload, {
                purchase_orders: [order],
                total: 1,
                limit: 50,
                offset: 0,
                status_counts: { approved: 1 },
              })
            case 'get_purchase_order':
              return respond(route, payload, { purchase_order: order })
            case 'list_purchase_order_items':
              return respond(route, payload, {
                purchase_order_items: items,
                total: items.length,
                limit: payload.params.limit,
                offset: payload.params.offset,
              })
            case 'complete_purchase_order_terms': {
              termRequests.push(payload.params)
              if (termRequests.length === 1) {
                order.version = 2
                items.forEach((item, index) => { item.unit_price = payload.params.items[index].unit_price })
                return respond(route, payload, { purchase_order: null })
              }
              return respond(route, payload, { purchase_order: order })
            }
            default:
              return route.fallback()
          }
        })
      },
      verify: async (page) => {
        await selectRow(page, 'PO-REPAIR-PRICE')
        await page.screenshot({
          path: path.join(outputDir, 'purchase-terms-before-open-4k.png'),
        })
        const termsButton = page.getByRole('button', {
          name: '补齐价格与交期',
          exact: true,
        })
        if (await termsButton.isVisible()) await termsButton.click()
        else {
          const more = page.getByRole('button', { name: /^更多操作，共/u })
          await more.first().click()
          await page
            .getByRole('button', { name: '补齐价格与交期', exact: true })
            .last()
            .click({ timeout: 5000 })
        }
        const dialog = page.getByRole('dialog', { name: /补齐价格与交期/u })
        const tabs = dialog.getByRole('tablist', { name: '表单页签' })
        await expect(tabs.getByRole('tab')).toHaveText(['整单交期', '明细价格与交期'])
        await tabs.getByRole('tab', { name: '明细价格与交期' }).click()
        await dialog.getByRole('button', { name: '分组显示', exact: true }).click()
        await assertLineItemGroupHeaderInteraction(page, dialog)
        await dialog.getByLabel('第1行单价', { exact: true }).fill('2.5')
        await dialog.getByLabel('第2行单价', { exact: true }).fill('3')
        assert.equal(
          await dialog.getByLabel('采购数量', { exact: true }).count(),
          0
        )
        await assertBusinessModalViewport(page, dialog, {
          label: '采购补价弹窗',
          maxWidth: 960,
        })
        await waitForFiniteAnimations(page)
        await page.screenshot({
          path: path.join(outputDir, 'purchase-terms-dialog-4k.png'),
        })
        await tabs.getByRole('tab', { name: '整单交期' }).click()
        await dialog.getByRole('button', { name: '保存', exact: true }).click()
        await page
          .getByText('结果暂时无法确认，请保持内容不变后重试', { exact: true })
          .waitFor()
        await dialog.getByRole('button', { name: '保存', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        assert.equal(termRequests.length, 2)
        assert.deepEqual(termRequests[0], termRequests[1])
        assert.ok(termRequests[0].idempotency_key)
        assert.equal(termRequests[0].actor_id, undefined)
        assert.equal(termRequests[0].items[0].purchased_quantity, undefined)
        assert.equal(termRequests[0].items[0].unit_price, '2.5')
        assert.equal(termRequests[0].items.length, 2)
        assert.equal(termRequests[0].items[1].unit_price, '3')
      },
    },
    {
      ...common,
      name: 'purchase-receipt-partial-inbound-desktop',
      path: '/erp/warehouse/inbound',
      beforeNavigate: async (page) => {
        const receipt = {
          id: 92001,
          receipt_no: 'PR-REPAIR-PARTIAL',
          supplier_id: 1,
          supplier_name: '混合收货模拟材料厂',
          status: 'POSTED',
          received_at: unix(today),
          posted_at: unix(today),
          posted_lines: 1,
          pending_inbound_lines: 1,
          can_post: true,
          items: [
            {
              id: 92002,
              receipt_id: 92001,
              material_id: 1,
              warehouse_id: 1,
              unit_id: 1,
              lot_id: 1,
              quantity: '4',
              posted: true,
            },
            {
              id: 92003,
              receipt_id: 92001,
              material_id: 1,
              warehouse_id: 1,
              unit_id: 1,
              lot_id: 2,
              quantity: '6',
              posted: false,
            },
            {
              id: 92004,
              receipt_id: 92001,
              material_id: 1,
              warehouse_id: 1,
              unit_id: 1,
              lot_id: 3,
              quantity: '2',
              posted: false,
              rejection_disposed: true,
            },
          ],
        }
        await page.route('**/rpc/purchase', async (route) => {
          const payload = route.request().postDataJSON()
          if (payload?.method === 'list_purchase_receipts') {
            return respond(route, payload, {
              purchase_receipts: [receipt],
              total: 1,
              limit: 50,
              offset: 0,
            })
          }
          if (payload?.method === 'get_purchase_receipt') {
            return respond(route, payload, { purchase_receipt: receipt })
          }
          if (payload?.method === 'post_purchase_receipt') {
            assert.equal(payload.params.id, receipt.id)
            assert.equal(payload.params.quantity, undefined)
            assert.equal(receipt.can_post, true, '已经办完的入库行不能重复确认')
            receipt.posted_lines = 2
            receipt.pending_inbound_lines = 0
            receipt.can_post = false
            receipt.items[1].posted = true
            return respond(route, payload, { purchase_receipt: receipt })
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        await selectRow(page, 'PR-REPAIR-PARTIAL')
        const post = page
          .locator('button[data-business-action-key="post"]')
          .first()
        await post.waitFor({ state: 'visible' })
        const verifyDetails = async (secondResult, screenshot) => {
          await page.locator('button[data-business-action-key="view-details"]').click()
          const details = purchaseReceiptDetails(page)
          await expect(details).toBeVisible()
          await expect(details.getByText('PR-REPAIR-PARTIAL', { exact: true })).toBeVisible()
          await expect(details.getByText('部分入库', { exact: true })).toBeVisible()
          const lines = details.locator('.erp-business-row-item-card')
          await expect(lines).toHaveCount(3)
          const results = ['已入库', secondResult, '已拒收处置']
          for (const [i, result] of results.entries()) {
            await expect(lines.nth(i).getByText(result, { exact: true })).toBeVisible()
          }
          await expect(details.getByText('已入库', { exact: true })).toHaveCount(results.filter((result) => result === '已入库').length)
          await waitForFiniteAnimations(page)
          await page.screenshot({ path: path.join(outputDir, screenshot) })
          await details.getByRole('button', { name: '关闭', exact: true }).click()
          await expect(details).toBeHidden()
        }
        await verifyDetails('尚未入库', 'purchase-partial-inbound-details-4k.png')
        await expect(await selectionAction(page, '生成应付')).toBeDisabled()
        await expect(post).toBeEnabled()
        await waitForFiniteAnimations(page)
        await page.screenshot({
          path: path.join(outputDir, 'purchase-partial-inbound-4k.png'),
        })
        await post.click()
        const confirmation = page.locator('.ant-popconfirm:visible')
        await confirmation.getByRole('button', { name: '确认材料入库', exact: true }).click()
        await expect(page.getByText('本次合格材料已入库', { exact: true })).toBeVisible()
        await expect(await selectionAction(page, '生成应付')).toBeEnabled()
        await expect(post).toBeHidden()
        await verifyDetails('已入库', 'purchase-partial-inbound-confirmed-4k.png')
      },
    },
  ]
  return [...scenarios, {
    ...scenarios[0],
    name: 'purchase-more-actions-viewport',
    viewport: { width: 1440, height: 840 },
    deviceScaleFactor: 2,
    adminProfile: { erp_preferences: { appearance: { listOperationLayout: 'side' } } },
    verify: (page) => verifyPurchaseActionMenu(page, assert, outputDir),
  }]
}
