import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { revealLineItemDetails } from './lineEditorActions.mjs'
import { createSalesOrderWorkbook } from './salesOrderImportWorkbookFixture.mjs'
import { parseSalesOrderXlsx } from '../../src/erp/utils/salesOrderXlsxImport.mjs'
import { salesOrderSourcePayment } from '../../src/erp/utils/salesOrderSourcePayment.mjs'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'

export function createSalesOrderImportScenarios(deps) {
  const {
    assert,
    assertNoHorizontalOverflow,
    customerRuntimeEffectiveSession,
    outputDir,
  } = deps
  const importPath = '/erp/sales/project-orders/sales-orders'
  const clickSelectionAction = async (page, name, actionKey) => {
    const button = page
      .locator('.erp-business-module-current-action')
      .locator(`button[data-business-action-key="${actionKey}"]:visible`)
      .first()
    if ((await button.count()) > 0) {
      await button.click()
      return
    }
    await page.getByRole('button', { name: /^更多操作，共/u }).click()
    const menu = page.locator('.erp-business-selection-action-menu:visible')
    await menu.waitFor({ state: 'visible' })
    const menuButton = menu
      .locator(`button[data-business-action-key="${actionKey}"]`)
      .first()
    try {
      await menuButton.click()
      return
    } catch {
      // Collect the visible action state only after actionability has settled.
    }
    const metrics = await page.evaluate(() => ({
      selectedRows: Array.from(
        document.querySelectorAll('.ant-table-row-selected')
      ).map((row) =>
        String(row.textContent || '')
          .replace(/\s+/gu, ' ')
          .trim()
      ),
      actionBar: String(
        document.querySelector('.erp-business-module-current-action')
          ?.textContent || ''
      )
        .replace(/\s+/gu, ' ')
        .trim(),
      menuButtons: Array.from(
        document.querySelectorAll('.erp-business-selection-action-menu button')
      )
        .filter((node) => node.offsetWidth || node.offsetHeight)
        .map((node) =>
          String(node.textContent || '').replace(/\s+/gu, ' ').trim()
        ),
    }))
    throw new Error(`更多操作中缺少“${name}”: ${JSON.stringify(metrics)}`)
  }
  function scenario(name, failSecond = false) {
    let parsed
      let file
      let customers
      let savedOrders
      let savedItems
      let mutations
      let attachments
      let failedOnce
    return {
      name,
      path: importPath,
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        const filePath = !failSecond && process.env.SALES_ORDER_IMPORT_TEST_FILE
        const buffer = filePath
          ? await fs.readFile(filePath)
          : createSalesOrderWorkbook({
              paymentRecords: true,
              cellImages: [
                {
                  id: 'untrusted',
                  bytes: Buffer.from(
                    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0VEAAAAASUVORK5CYII=',
                    'base64'
                  ),
                },
              ],
            })
        file = {
          name: filePath ? path.basename(filePath) : '模拟销售订单.xlsx',
          mimeType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          buffer,
        }
        parsed = await parseSalesOrderXlsx(buffer, { fileName: file.name })
        customers = [
          ...new Set(parsed.orders.map((order) => order.customer)),
        ].map((name, index) => ({
          id: index + 1,
          code: name,
          name: `模拟客户 ${index + 1}`,
          is_active: true,
        }))
        savedOrders = []
        savedItems = []
        mutations = []
        attachments = []
        failedOnce = false
        const respond = (route, id, data, code = 0) =>
          route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              jsonrpc: '2.0',
              id,
              result: code
                ? { code, message: '订单暂时无法保存' }
                : styleRpcResult(data),
            }),
          })
        await page.route('**/rpc/masterdata', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method === 'list_customers')
            { return respond(
              route,
              id,
              stylePaginatedRpcData(customers, 'customers', params)
            ) }
          return route.fallback()
        })
        await page.route('**/rpc/sales_order', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          let data
          if (method === 'save_sales_order_with_items') {
            mutations.push(params)
            if (
              failSecond &&
              params.order_no === parsed.orders[1].order_no &&
              !failedOnce
            ) {
              failedOnce = true
              return respond(route, id, {}, 400)
            }
            const order = {
              ...params,
              id: 100 + savedOrders.length,
              lifecycle_status: 'draft',
              version: 1,
              order_date: Date.parse(params.order_date) / 1000,
              item_count: params.items.length,
            }
            delete order.items
            savedOrders.push(order)
            const items = params.items.map((item, index) => ({
              ...item,
              id: order.id * 1000 + index,
              sales_order_id: order.id,
              line_status: 'open',
              planned_delivery_date: item.planned_delivery_date
                ? Date.parse(item.planned_delivery_date) / 1000
                : null,
              unshipped_quantity: item.ordered_quantity,
            }))
            savedItems.push(...items)
            data = { sales_order: order, sales_order_items: items }
          } else if (method === 'list_sales_orders')
            { data = stylePaginatedRpcData(savedOrders, 'sales_orders', params) }
          else if (method === 'get_sales_order')
            { data = {
              sales_order: savedOrders.find((order) => order.id === params.id),
            } }
          else if (method === 'list_sales_order_items')
            { data = stylePaginatedRpcData(
              savedItems.filter(
                (item) => item.sales_order_id === params.sales_order_id
              ),
              'sales_order_items',
              params
            ) }
          else return route.fallback()
          return respond(route, id, data)
        })
        await page.route('**/rpc/attachment', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method === 'list_attachments')
            { return respond(route, id, {
              attachments: attachments.filter(
                (item) =>
                  item.owner_type === params.owner_type &&
                  item.owner_id === params.owner_id
              ),
            }) }
          if (method === 'upload_attachment') {
            const attachment = {
              ...params,
              id: 5000 + attachments.length,
              sha256: createHash('sha256')
                .update(Buffer.from(params.content_base64, 'base64'))
                .digest('hex'),
            }
            attachments.push(attachment)
            return respond(route, id, { attachment })
          }
          if (method === 'download_attachment')
            { return respond(route, id, {
              attachment: attachments.find((item) => item.id === params.id),
            }) }
          return route.fallback()
        })
      },
      verify: async (page) => {
        await page
          .getByRole('heading', { name: '销售订单（SO）', exact: true })
          .waitFor()
        const input = page.locator('[data-sales-order-import-input]')
        await page.waitForFunction(
          () =>
            !Array.from(document.querySelectorAll('button')).find((node) =>
              node.textContent.includes('导入 Excel')
            )?.disabled
        )
        await input.setInputFiles({
          name: 'invalid.xlsx',
          mimeType: file.mimeType,
          buffer: Buffer.from('invalid'),
        })
        await page.getByText(/不是有效的 .xlsx/u).waitFor()
        assert.equal(mutations.length, 0)
        await input.setInputFiles(file)
        const picker = page.getByRole('dialog', { name: /导入销售订单 Excel/u })
        await picker.waitFor()
        await picker
          .getByText(
            `已识别 ${parsed.orders.length} 张订单、${parsed.lineCount} 条明细。可多选或全选，进入所选订单核对明细，再批量保存草稿。`,
            { exact: true }
          )
          .waitFor()
        assert.equal(
          await picker
            .getByRole('button', { name: '核对所选订单', exact: true })
            .isDisabled(),
          true
        )
        await picker.getByRole('button', { name: /取\s*消/u }).click()
        assert.equal(mutations.length, 0)
        await input.setInputFiles(file)
        await picker.waitFor()
        const sourceOrder = parsed.orders[0].order_no
        const previewChoice = picker.getByRole('row').filter({ hasText: sourceOrder }).getByRole('checkbox')
        await previewChoice.check()
        await picker.getByRole('button', { name: '查看明细', exact: true }).click()
        const detail = page.getByRole('dialog', { name: `订单 ${sourceOrder} · 原表明细` })
        await detail
          .getByText(parsed.orders[0].lines[0].item.requested_product_name, {
            exact: true,
          })
          .first()
          .waitFor()
        const previewRecords = detail.getByRole('region', { name: '原表收款记录', exact: true })
        if (salesOrderSourcePayment(parsed.orders[0].lines.map((line) => line.item)).rows.length) {
          await previewRecords.waitFor()
        } else {
          assert.equal(await previewRecords.count(), 0)
        }
        await detail.locator('img').first().waitFor()
        await detail.locator('.ant-modal-close').click()
        await detail.waitFor({ state: 'hidden' })
        await previewChoice.uncheck()
        const customerSelect = picker.locator('.ant-select').filter({
          has: page.getByRole('combobox', { name: `订单 ${parsed.orders[0].order_no} 的客户`, exact: true }),
        })
        await customerSelect.locator('.ant-select-clear').click()
        await customerSelect.getByText('请选择对应客户', { exact: true }).waitFor()
        assert.equal(await customerSelect.locator('.ant-select-selection-item').count(), 0, '清空匹配客户后不得自动选回')
        await customerSelect.getByRole('combobox').click()
        await page.locator('.ant-select-dropdown:visible').getByText(`${customers[0].code} ${customers[0].name}`, { exact: true }).click()
        await page.locator('.ant-select-dropdown:visible').waitFor({ state: 'hidden' })
        await picker
          .getByRole('combobox', { name: '原表缺少单位时使用' })
          .click()
        await page
          .locator(
            '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option'
          )
          .first()
          .click()
        await picker
          .getByRole('combobox', { name: '原表缺少币种时使用' })
          .click()
        await page
          .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
          .getByText(/人民币/u)
          .click()
        const all = picker.getByRole('button', { name: `全选筛选结果（${parsed.orders.length} 条）`, exact: true })
        if (await all.count()) await all.click()
        else await picker.getByRole('checkbox', { name: '全选本页' }).check()
        await picker.getByText(`已选 ${parsed.orders.length} 条：`, { exact: true }).waitFor()
        await picker.screenshot({
          path: path.join(outputDir, 'sales-order-batch-preview.png'),
        })
        await picker
          .getByRole('button', { name: '核对所选订单', exact: true })
          .click()
        const editor = page.locator('.erp-business-form-page:not([hidden])')
        await editor.waitFor()
        assert.equal(mutations.length, 0)
        const checkPaymentRecords = async (order) => {
          const expected = salesOrderSourcePayment(order.lines.map((line) => line.item))
          const records = editor.getByRole('region', { name: '原表收款记录', exact: true })
          if (!expected.rows.length) {
            assert.equal(await records.count(), 0)
            return
          }
          await records.waitFor()
          const rows = records.locator('.ant-table-tbody > tr[data-row-key]')
          assert.equal(await rows.count(), expected.rows.length)
          for (const [index, row] of expected.rows.entries()) {
            const cells = await rows.nth(index).locator('td').allTextContents()
            assert.deepEqual(cells, [row.location, row.productName, row.amounts.join('；') || '未填写', row.deposit.join('；') || '未标记', row.balance.join('；') || '未标记'])
          }
          for (const note of expected.notes) {
            assert.equal(await records.getByText(note.text, { exact: true }).count(), 1)
            await records.getByText(note.locations.join('；'), { exact: true }).waitFor()
          }
        }
        const chooseOrder = async (position) => {
          const select = editor.getByRole('combobox', { name: '切换导入订单' })
          await select.fill(parsed.orders[position].order_no)
          await page
            .locator(
              '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option'
            )
            .filter({ hasText: parsed.orders[position].order_no })
            .click()
          await page.waitForFunction(
            (number) =>
              document.querySelector(
                '.erp-business-form-page:not([hidden]) #sales-order-import_order_no'
              )?.value === number,
            parsed.orders[position].order_no
          )
        }
        for (const [position, order] of parsed.orders.entries()) {
          if (position > 0) await chooseOrder(position)
          await checkPaymentRecords(order)
          // 原表未提供税费与运费口径，核对人须明确选择后才能保存。
          for (const [field, option] of [['计税方式', '不计税'], ['报价是否含运费', '报价含运费']]) {
            const control = editor.getByLabel(field, { exact: true })
            assert.equal(await control.count(), 1, '下拉标签只关联当前导入表单')
            await control.focus()
            await page.keyboard.press('ArrowDown')
            await page.locator('.ant-select-dropdown:visible').getByText(option, { exact: true }).click()
            await page.locator('.ant-select-dropdown:visible').waitFor({ state: 'hidden' })
          }
          assert.equal(
            await editor.locator('.erp-sales-order-lines-form__row').count(),
            order.lines.length
          )
          for (const [i, line] of order.lines.entries()) {
            for (const key of [
              'requested_product_name',
              'customer_product_no',
              'ordered_quantity',
              'pre_shipment_sample_quantity',
              'unit_price',
              'process_requirement',
              'note',
            ]) {
              assert.equal(
                await editor.locator(`#sales-order-import_items_${i}_${key}`).inputValue(),
                line.item[key] || '',
                `order ${position + 1}, line ${i + 1}: ${key}`
              )
            }
            assert.equal(
              await editor
                .locator('.erp-sales-order-lines-form__row')
                .nth(i)
                .locator('textarea[id$="_note"]')
                .isVisible(),
              true
            )
          }
          if (salesOrderSourcePayment(order.lines.map((line) => line.item)).notes.length) {
            const records = editor.getByRole('region', { name: '原表收款记录', exact: true })
            await records.screenshot({ path: path.join(outputDir, `sales-order-source-payment-${position + 1}.png`) })
          }
        }
        await chooseOrder(0)
        if (!process.env.SALES_ORDER_IMPORT_TEST_FILE) {
          const originalNote = parsed.orders[0].lines[0].item.note || ''
          await editor.locator('#sales-order-import_items_0_note').fill('模拟逐单编辑保留校验')
          await editor.locator('#sales-order-import_contact_email').fill('invalid-email')
          await chooseOrder(1)
          await editor.getByRole('button', { name: `保存全部 ${parsed.orders.length} 张草稿`, exact: true }).click()
          await editor.getByRole('alert').getByText('待补齐', { exact: true }).waitFor()
          await page.waitForFunction((number) => document.querySelector('.erp-business-form-page:not([hidden]) #sales-order-import_order_no')?.value === number, parsed.orders[0].order_no)
          assert.equal(mutations.length, 0)
          assert.equal(await editor.locator('#sales-order-import_items_0_note').inputValue(), '模拟逐单编辑保留校验')
          await editor.locator('#sales-order-import_contact_email').fill('')
          await editor.locator('#sales-order-import_items_0_note').fill(originalNote)
        }
        await revealLineItemDetails(editor.locator('.erp-sales-order-lines-form__row').first())
        await editor
          .getByRole('button', {
            name: `核对原表：${parsed.orders[0].lines[0].sheetName} 第 ${parsed.orders[0].lines[0].rowNumber} 行`,
            exact: true,
          })
          .click()
        await page.getByText('首次导入的原表内容', { exact: true }).waitFor()
        await page
          .getByText(parsed.orders[0].lines[0].item.requested_product_name, {
            exact: true,
          })
          .last()
          .waitFor()
        await editor
          .getByRole('button', {
            name: `核对原表：${parsed.orders[0].lines[0].sheetName} 第 ${parsed.orders[0].lines[0].rowNumber} 行`,
            exact: true,
          })
          .click()
        await page
          .locator('.ant-popover:not(.ant-popover-hidden)')
          .waitFor({ state: 'hidden' })
        await editor.getByRole('heading', { name: '批量导入销售订单' }).click()
        await page
          .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
          .waitFor({ state: 'hidden' })
        await assertNoHorizontalOverflow(page, 'sales-order-batch-editor')
        await editor
          .getByRole('heading', { name: '批量导入销售订单' })
          .scrollIntoViewIfNeeded()
        await page.screenshot({
          path: path.join(outputDir, 'sales-order-batch-editor.png'),
        })
        await editor
          .getByRole('button', {
            name: `保存全部 ${parsed.orders.length} 张草稿`,
            exact: true,
          })
          .click()
        if (failSecond) {
          await editor.getByText('保存失败', { exact: true }).waitFor()
          assert.equal(savedOrders.length, parsed.orders.length - 1)
          await editor
            .getByRole('button', {
              name: '重试未完成项 / 核对结果',
              exact: true,
            })
            .click()
        }
        await editor
          .getByText(
            `含图片已完成 ${parsed.orders.length} / ${parsed.orders.length} 张`,
            { exact: true }
          )
          .waitFor()
        assert.equal(savedOrders.length, parsed.orders.length)
        assert.equal(savedItems.length, parsed.lineCount)
        assert.equal(await editor.getAttribute('data-unsaved'), 'false', '全部订单和图片完成后可直接返回列表')
        assert.equal(
          attachments.length,
          parsed.orders.reduce(
            (count, order) =>
              count +
              order.lines.reduce(
                (total, line) => total + line.images.length,
                0
              ),
            0
          )
        )
        for (const order of parsed.orders) {
          const attempts = mutations.filter(
            (params) => params.order_no === order.order_no
          )
          assert.equal(
            attempts.length,
            failSecond && order === parsed.orders[1] ? 2 : 1
          )
          const sent = attempts.at(-1)
          assert.equal(sent.id, undefined)
          assert.equal(sent.items.length, order.lines.length)
          sent.items.forEach((item, index) => {
            const expected = order.lines[index].item
            for (const key of [
              'requested_product_name',
              'customer_product_no',
              'ordered_quantity',
              'pre_shipment_sample_quantity',
              'unit_price',
              'order_category',
              'planned_delivery_date',
              'note',
              'process_requirement',
            ])
              { assert.equal(item[key] || '', expected[key] || '', `saved ${key}`) }
            assert.deepEqual(item.import_source, expected.import_source)
            assert.equal(item.product_id, undefined)
            assert.equal(item.product_sku_id, undefined)
          })
        }
        await editor
          .getByRole('button', { name: '返回列表', exact: true })
          .click()
        await editor.waitFor({ state: 'hidden' })
        await page.locator('.ant-table-tbody > tr[data-row-key]').filter({ hasText: parsed.orders[0].order_no }).first().click()
        await clickSelectionAction(page, '编辑订单', 'edit')
        await editor.getByRole('heading', { name: '编辑销售订单', exact: true }).waitFor()
        await checkPaymentRecords(parsed.orders[0])
        assert.equal(await editor.locator('.erp-sales-order-lines-form__row').count(), parsed.orders[0].lines.length)
        assert.ok(await editor.locator('.erp-line-item-table__main-row').first().getByLabel('备注', { exact: true }).isVisible())
        const sourceButton = editor.getByRole('button', { name: `核对原表：${parsed.orders[0].lines[0].sheetName} 第 ${parsed.orders[0].lines[0].rowNumber} 行`, exact: true })
        await page.setViewportSize({ width: 390, height: 844 })
        await editor.locator('.erp-task-line-card').first().waitFor()
        await sourceButton.scrollIntoViewIfNeeded()
        const sourceBounds = await editor.locator('.erp-sales-order-source-evidence').first().evaluate((node) => ({ width: node.clientWidth, scrollWidth: node.scrollWidth }))
        assert.ok(sourceBounds.scrollWidth <= sourceBounds.width + 1, JSON.stringify(sourceBounds))
        await assertNoHorizontalOverflow(page, 'sales-order-import-source-narrow')
        await page.setViewportSize({ width: 1440, height: 900 })
        await editor.locator('.erp-sales-order-lines-form__row').first().waitFor()
        await revealLineItemDetails(editor.locator('.erp-sales-order-lines-form__row').first())
        await sourceButton.click()
        await page.locator('.ant-popover:not(.ant-popover-hidden) img[alt="订单产品原表图片"]').first().waitFor()
        await page.getByText('首次导入的原表内容', { exact: true }).waitFor()
        await sourceButton.click()
        await editor.getByRole('button', { name: '返回列表', exact: true }).click()
        await editor.waitFor({ state: 'hidden' })
        await page.getByRole('button', { name: /新建订单/u }).click()
        await editor.waitFor()
        assert.equal(await editor.getByRole('region', { name: '原表收款记录', exact: true }).count(), 0)
        assert.equal(
          await editor.locator('.erp-sales-order-lines-form__row').count(),
          0
        )
        await editor
          .getByRole('button', { name: '返回列表', exact: true })
          .click()
      },
    }
  }
  return [
    scenario('sales-order-xlsx-import-desktop'),
    scenario('sales-order-xlsx-import-partial-failure', true),
    {
      name: 'sales-order-xlsx-import-no-permission',
      path: importPath,
      auth: 'admin',
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: customerRuntimeEffectiveSession.actions.filter(
          (action) => action !== 'sales_order.create'
        ),
      },
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await page
          .getByRole('heading', { name: '销售订单（SO）', exact: true })
          .waitFor()
        assert.equal(
          await page
            .getByRole('button', { name: '导入 Excel', exact: true })
            .count(),
          0
        )
      },
    },
  ]
}
