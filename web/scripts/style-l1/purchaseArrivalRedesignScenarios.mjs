import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs/promises'
import { clickLineItemAction } from './lineEditorActions.mjs'
import { assertCompactLineNoteDisclosure, assertLineItemGroupHeaderInteraction } from './businessLineItemDisclosureAssertions.mjs'
import { assertBusinessModalViewport } from './modalAssertions.mjs'
import { assertNoHorizontalOverflow } from './pageAssertions.mjs'
import { clickERPThemeOption, setERPFormDisplay } from './themeAssertions.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'
import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'

export async function verifyPurchaseArrivalGroupHeaders(page, { outputDir }) {
  await page.locator('.erp-business-data-table-card .ant-table-tbody tr').filter({ hasText: 'PO-STYLE-L1' }).first().click()
  await page.locator('[data-business-action-key="generate-inbound"]').click()
  const dialog = page.getByRole('dialog', { name: '登记采购到货', exact: true })
  await dialog.locator('.erp-line-item-group-heading').first().waitFor()
  assert.equal(await dialog.locator('.erp-line-item-group-heading').count(), 2, '两个可登记来源保留独立材料分组')
  await assertLineItemGroupHeaderInteraction(page, dialog)
  const quantity = (number) => dialog.getByRole('spinbutton', { name: `第${number}条实点数量`, exact: true })
  await quantity(1).fill('2')
  await quantity(2).fill('4')
  assert.equal(await quantity(1).isVisible(), true)
  assert.equal(await quantity(2).isVisible(), true)
  assert.equal(await quantity(1).inputValue(), '2')
  assert.equal(await quantity(2).inputValue(), '4')
  await page.screenshot({ path: path.join(outputDir, 'purchase-arrival-group-headers-desktop.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await assertLineItemGroupHeaderInteraction(page, dialog)
  await assertArrivalModalViewport(page, dialog, { label: 'purchase-arrival-group-headers-mobile', scrollable: true })
  await page.screenshot({ path: path.join(outputDir, 'purchase-arrival-group-headers-mobile.png') })
  await dialog.getByRole('button', { name: /^关\s*闭$/u }).click()
  await page.getByRole('button', { name: '放弃登记', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })

  await page.setViewportSize({ width: 1440, height: 900 })
  await setERPFormDisplay(page, 'section')
  await page.locator('[data-business-action-key="generate-inbound"]').click()
  const tabs = dialog.getByRole('tablist', { name: '表单页签' })
  await tabs.getByRole('tab', { name: '收货信息' }).click()
  const receiptNo = dialog.getByRole('textbox', { name: /入库单号/u })
  await receiptNo.fill('IN-GROUP-NAV')
  await dialog.getByRole('button', { name: '保存到货并送检', exact: true }).click()
  await quantity(1).waitFor({ state: 'visible' })
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '第1条实点数量')
  assert.equal(await tabs.getByRole('tab', { name: '清点明细' }).getAttribute('aria-selected'), 'true')
  await quantity(1).fill('2')
  await tabs.getByRole('tab', { name: '收货信息' }).click()
  assert.equal(await receiptNo.inputValue(), 'IN-GROUP-NAV')
  await tabs.getByRole('tab', { name: '清点明细' }).click()
  assert.equal(await quantity(1).inputValue(), '2')
  await dialog.getByRole('button', { name: /^关\s*闭$/u }).click()
  await page.getByRole('button', { name: '放弃登记', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
}

export async function verifyMobileTaskPurchaseArrival(page, { task, outputDir }) {
  await page.getByTestId('mobile-role-nav-tasks').click()
  const card = page.locator(`[data-mobile-task-id="${task.id}"]`)
  await card.waitFor()
  await clickTaskCardContent(card, card.getByText(task.task_name, { exact: true }))

  const steps = page.getByRole('tablist', { name: '任务处理步骤', exact: true })
  const tab = (name) => steps.getByRole('tab', { name: new RegExp(name, 'u') })
  await tab('任务详情').click()
  const form = page.locator('form.erp-purchase-arrival__form')
  await form.getByRole('region', { name: '收货信息', exact: true }).waitFor()
  const quantity = (number) => form.getByRole('spinbutton', { name: `第${number}条实点数量`, exact: true })
  await quantity(1).waitFor()

  const geometry = []
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const layout = await form.evaluate((node) => {
      const receipt = node.querySelector('.erp-purchase-arrival__receipt')
      const records = [...node.querySelectorAll('.erp-compact-field-table__fields')]
      return {
        columns: [receipt, ...records].map((region) => getComputedStyle(region).gridTemplateColumns.split(' ').length),
        overflow: [receipt, ...node.querySelectorAll('.erp-purchase-arrival__table')].map((region) => region.scrollWidth - region.clientWidth),
      }
    })
    assert.deepEqual(layout.columns, [1, 1, 1], `${width}px 收货信息和两款材料均纵向录入`)
    assert.ok(layout.overflow.every((value) => value <= 1), JSON.stringify(layout))
    await assertNoHorizontalOverflow(page, `${width}px 手机任务采购到货`)
    geometry.push({ width, ...layout })
  }
  await page.screenshot({ path: path.join(outputDir, 'mobile-task-purchase-arrival-320.png') })
  await page.setViewportSize({ width: 390, height: 844 })

  const firstMaterial = form.getByRole('region', { name: '分组模拟面料 1（MAT-GROUP-1）', exact: true })
  await quantity(1).fill('8')
  await form.getByRole('spinbutton', { name: '第1条标示数量', exact: true }).fill('10')
  await form.getByText('比标示少 2 件', { exact: true }).waitFor()
  await quantity(2).fill('4')
  await firstMaterial.getByRole('button', { name: /增加一卷/u }).click()
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '第2条实点数量')
  assert.equal(await quantity(2).inputValue(), '', '新增卷包单独录入数量')
  await quantity(2).fill('2')
  await form.getByRole('textbox', { name: '第2条批次号', exact: true }).fill('ROLL-L1-02')
  assert.equal(await quantity(3).inputValue(), '4', '新增卷包保留另一款材料输入')

  await tab('处理记录').click()
  await tab('任务详情').click()
  assert.equal(await quantity(2).inputValue(), '2', '步骤往返保留已填卷包')
  const submissions = []
  await page.route('**/rpc/purchase', (route) => {
    const { id, method, params } = route.request().postDataJSON()
    if (method !== 'create_purchase_receipt_from_purchase_order') return route.fallback()
    submissions.push(params)
    if (submissions.length > 1) return route.fallback()
    return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: RpcErrorCode.INTERNAL, message: '模拟响应丢失' } } })
  })
  const save = page.getByRole('button', { name: '保存到货并送检', exact: true })
  await save.click()
  await page.getByText('暂时无法确认是否处理成功，请保持内容不变后重试，避免重复记录', { exact: true }).waitFor()
  assert.equal(await quantity(2).inputValue(), '2')
  await save.click()
  await page.getByText('到货已登记，已生成待检记录；检验通过后由仓库确认入库', { exact: true }).first().waitFor()
  assert.equal(submissions.length, 2)
  assert.ok(submissions[0].idempotency_key)
  assert.equal(submissions[0].purchase_order_id, task.source_id)
  assert.deepEqual(submissions[1], submissions[0], '结果待确认后用原编号和原输入重试')
  assert.deepEqual(submissions[1].items.map((item) => [item.purchase_order_item_id, item.quantity, item.declared_quantity, item.lot_no]), [
    [1, '8', '10', undefined], [1, '2', undefined, 'ROLL-L1-02'], [2, '4', undefined, undefined],
  ])
  assert.ok(submissions[1].items.every((item) => Number(item.warehouse_id) > 0))
  assert.equal(new URL(page.url()).pathname, '/m/warehouse/tasks')
  await fs.writeFile(path.join(outputDir, 'mobile-task-purchase-arrival.json'), JSON.stringify(geometry, null, 2))
}

async function assertArrivalModalViewport(page, dialog, options) {
  const metrics = await assertBusinessModalViewport(page, dialog, {
    ...options,
    maxWidth: 1800,
  })
  // This business acceptance rule stays independent of the component's selected size tier.
  const expectedWidth = Math.min(
    1800,
    metrics.viewport.width * 0.94,
    metrics.viewport.width - 32
  )
  assert.ok(
    Math.abs(metrics.dialog.width - expectedWidth) <= 1,
    `${options.label}: 采购到货须保留明细档宽度，预期 ${expectedWidth}px，实际 ${metrics.dialog.width}px；单条记录或卡片布局不能缩窄弹窗`
  )
  return metrics
}

export async function verifyPurchaseArrivalRedesign(page, { outputDir }) {
  try {
    await verifyArrival(page, { outputDir })
  } catch (error) {
    await page.screenshot({
      path: path.join(outputDir, 'purchase-arrival-failure.png'),
      fullPage: true,
    })
    await fs.writeFile(
      path.join(outputDir, 'purchase-arrival-failure.html'),
      await page.content()
    )
    throw error
  }
}

async function verifyArrival(page, { outputDir }) {
  await page.getByRole('heading', { name: '采购订单（PO）', exact: true }).waitFor()
  await page
    .locator('.erp-business-data-table-card .ant-table-tbody tr')
    .filter({ hasText: 'PO-STYLE-L1' })
    .first()
    .click()
  const open = () =>
    page.locator('[data-business-action-key="generate-inbound"]').click()
  await open()
  const dialog = page.getByRole('dialog', { name: '登记采购到货', exact: true })
  const quantity = (number) =>
    dialog.getByRole('spinbutton', {
      name: `第${number}条实点数量`,
      exact: true,
    })
  const declared = (number) =>
    dialog.getByRole('spinbutton', {
      name: `第${number}条标示数量`,
      exact: true,
    })
  const close = () => dialog.getByRole('button', { name: /^关\s*闭$/u }).click()
  const save = dialog.getByRole('button', {
    name: '保存到货并送检',
    exact: true,
  })
  const discard = async () => {
    await close()
    await page.getByRole('button', { name: '放弃登记', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
  }

  await quantity(1).waitFor()
  assert.equal(
    await dialog.getByLabel('到货备注', { exact: true }).inputValue(),
    ''
  )
  assert.equal(
    await dialog.locator('.ant-alert').count(),
    0,
    '正常登记不展示大面积提示框'
  )
  assert.equal(await dialog.getByRole('navigation', { name: '表单分区' }).count(), 0, '单物料到货直接填，不占用导航空间')
  assert.equal(
    await dialog.getByRole('combobox', { name: '补充到货材料' }).count(),
    0,
    '已有材料使用组内增卷操作'
  )
  await dialog.getByText('可登记 12.999997 件', { exact: true }).waitFor()
  await page.waitForFunction(
    () => document.activeElement?.getAttribute('aria-label') === '第1条实点数量'
  )
  await assertLineItemGroupHeaderInteraction(page, dialog)
  await assertCompactLineNoteDisclosure(page, dialog, { persistentSelectors: ['input[aria-label="第1条实点数量"]', 'input[aria-label="第1条入库仓库"]'] })

  for (const viewport of [
    { width: 1920, height: 1080 },
    { width: 2560, height: 1440 },
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
    { width: 1024, height: 568 },
    { width: 720, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport)
    const label = `purchase-arrival-${viewport.width}-${viewport.height}`
    await assertArrivalModalViewport(page, dialog, { label })
    const overflow = await dialog
      .locator(
        '.erp-purchase-arrival__receipt, .erp-purchase-arrival__material, .erp-purchase-arrival__table'
      )
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => node.scrollWidth > node.clientWidth + 1)
          .map((node) => node.className)
      )
    assert.deepEqual(overflow, [], `${label}: 录入区域无需横向滚动`)
    await assertNoHorizontalOverflow(page, label)
    await page.screenshot({
      path: path.join(outputDir, `${label}.png`),
      fullPage: true,
    })
    if (viewport.width === 1366) {
      await dialog.screenshot({
        path: path.join(outputDir, 'purchase-arrival-preview.png'),
      })
    }
  }
  await page.setViewportSize({ width: 1366, height: 768 })
  await save.click()
  await dialog
    .getByRole('alert')
    .filter({ hasText: '请至少填写一条实点数量' })
    .waitFor()
  await page.waitForFunction((node) => document.activeElement === node, await quantity(1).elementHandle())
  await declared(1).fill('10')
  assert.equal(await quantity(1).inputValue(), '', '填写送货标示不会改写实点数量')
  assert.equal(await declared(1).inputValue(), '10')
  await save.click()
  await dialog
    .getByText('请输入大于 0 的实点数量，最多六位小数', { exact: true })
    .waitFor()
  await quantity(1).fill('8')
  await dialog.getByText('比标示少 2 件', { exact: true }).waitFor()
  await dialog.getByText('本次实点 8 件', { exact: true }).waitFor()
  await dialog.getByRole('button', { name: '增加一卷 / 包' }).click()
  await quantity(2).waitFor()
  await page.waitForFunction(
    () => document.activeElement?.getAttribute('aria-label') === '第2条实点数量'
  )
  assert.equal(await quantity(1).inputValue(), '8', '增卷保留已有实点')
  assert.equal(await quantity(2).inputValue(), '', '增卷不会复制数量')
  await quantity(2).fill('0.000001')
  await declared(2).fill('0')
  await dialog.getByText('本次实点 8.000001 件', { exact: true }).waitFor()
  await dialog.getByText('比标示多 0.000001 件', { exact: true }).waitFor()
  await quantity(1).fill('99999999999999.999999')
  await dialog
    .getByText('本次实点 100000000000000 件', { exact: true })
    .waitFor()
  await quantity(1).fill('8')
  const second = dialog.getByRole('rowgroup', {
    name: '第2条到货记录',
    exact: true,
  })
  assert.equal(await second.getByRole('textbox', { name: '第2条说明' }).isVisible(), true, '桌面可直接填写本条补充说明')
  await second
    .getByRole('textbox', { name: '第2条说明' })
    .fill('模拟卷包说明，需要逐卷核对数量。'.repeat(12))
  await page.screenshot({
    path: path.join(outputDir, 'purchase-arrival-split.png'),
    fullPage: true,
  })

  await clickLineItemAction(dialog.locator('.erp-purchase-arrival__record').first(), '移除第1条到货记录')
  await page.getByRole('button', { name: /^保\s*留$/u }).click()
  assert.equal(await quantity(1).inputValue(), '8')
  await close()
  await page.getByRole('button', { name: '继续填写', exact: true }).click()
  assert.equal(
    await quantity(2).inputValue(),
    '0.000001',
    '取消关闭保留分卷内容'
  )
  await discard()
  await open()
  await quantity(1).waitFor()
  assert.equal(await dialog.locator('.erp-purchase-arrival__record').count(), 1)
  assert.equal(await quantity(1).inputValue(), '', '重新打开不残留上次实点')
  await clickLineItemAction(dialog.locator('.erp-purchase-arrival__record').first(), '移除第1条到货记录')
  await dialog
    .getByText('选择本次到货的材料后开始清点', { exact: true })
    .waitFor()
  await dialog.getByRole('combobox', { name: '补充到货材料' }).click()
  await page
    .locator('.ant-select-dropdown:visible')
    .getByText('1 · 样式材料（MAT-STYLE-L1）', { exact: true })
    .click()
  await quantity(1).waitFor()

  for (let index = 0; index < 12; index += 1) {
    await dialog.getByRole('button', { name: '增加一卷 / 包' }).click()
  }
  const beforeScroll = await assertArrivalModalViewport(page, dialog, {
    label: 'purchase-arrival-many-lines',
    scrollable: true,
  })
  await dialog
    .getByLabel('到货备注', { exact: true })
    .fill('模拟到货长备注，需要完整显示并保持操作可达。'.repeat(10))
  const afterScroll = await assertArrivalModalViewport(page, dialog, {
    label: 'purchase-arrival-many-lines-scrolled',
    scrollable: true,
  })
  assert.ok(
    Math.abs(beforeScroll.footer.top - afterScroll.footer.top) <= 1,
    '正文滚动不移动保存区'
  )
  await page.screenshot({
    path: path.join(outputDir, 'purchase-arrival-many-lines.png'),
    fullPage: true,
  })
  await discard()

  await clickERPThemeOption(page, '暗色')
  await open()
  await quantity(1).waitFor()
  await quantity(1).fill('8')
  await declared(1).fill('10')
  await dialog.getByText('比标示少 2 件', { exact: true }).waitFor()
  await assertArrivalModalViewport(page, dialog, {
    label: 'purchase-arrival-dark',
  })
  await page.screenshot({
    path: path.join(outputDir, 'purchase-arrival-dark.png'),
    fullPage: true,
  })

  let release
  const pending = new Promise((resolve) => {
    release = resolve
  })
  const submissions = []
  await page.route('**/rpc/purchase', async (route) => {
    const { id, method, params } = route.request().postDataJSON()
    if (method !== 'create_purchase_receipt_from_purchase_order') {
      return route.fallback()
    }
    submissions.push(params)
    await pending
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id,
        result: {
          code: RpcErrorCode.INTERNAL,
          message: '模拟服务暂不可用',
          data: {},
        },
      }),
    })
  })
  const request = page.waitForRequest(
    (item) =>
      item.postDataJSON()?.method ===
      'create_purchase_receipt_from_purchase_order'
  )
  await save.click()
  await request
  assert.equal(
    await dialog.getByRole('button', { name: /^关\s*闭$/u }).isEnabled(),
    false
  )
  assert.equal(await quantity(1).isEnabled(), false)
  assert.equal(
    await dialog.getByRole('button', { name: '增加一卷 / 包' }).isEnabled(),
    false
  )
  await page.keyboard.press('Escape')
  assert.equal(await dialog.isVisible(), true, '保存中 Escape 不关闭')
  release()
  await quantity(1).waitFor()
  await page.waitForFunction(
    () => !document.querySelector('[aria-label="第1条实点数量"]')?.disabled
  )
  assert.equal(await quantity(1).inputValue(), '8', '保存失败保留实点')
  assert.equal(submissions.length, 1)
  assert.equal(submissions[0].items[0].quantity, '8')
  assert.equal(submissions[0].items[0].declared_quantity, '10')
  const retried = page.waitForResponse(
    (response) =>
      response.request().postDataJSON()?.method ===
      'create_purchase_receipt_from_purchase_order'
  )
  await save.click()
  await retried
  assert.equal(submissions.length, 2)
  assert.equal(
    submissions[1].idempotency_key,
    submissions[0].idempotency_key,
    '结果未知的重试复用原登记标识'
  )
  await page.waitForFunction(
    () => !document.querySelector('[aria-label="第1条实点数量"]')?.disabled
  )
  await discard()
  await clickERPThemeOption(page, '浅色')

  let failRead = true
  await page.route('**/rpc/purchase_order', async (route) => {
    const { id, method } = route.request().postDataJSON()
    if (method !== 'get_purchase_order_receipt_progress' || !failRead) {
      return route.fallback()
    }
    failRead = false
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id,
        result: {
          code: RpcErrorCode.INTERNAL,
          message: '模拟材料加载失败',
          data: {},
        },
      }),
    })
  })
  await open()
  await dialog.getByRole('button', { name: '重新加载', exact: true }).waitFor()
  assert.equal(await save.isEnabled(), false)
  await dialog.getByRole('button', { name: '重新加载', exact: true }).click()
  await quantity(1).waitFor()
  assert.equal(await save.isEnabled(), true)
  await close()
  await dialog.waitFor({ state: 'hidden' })
}
