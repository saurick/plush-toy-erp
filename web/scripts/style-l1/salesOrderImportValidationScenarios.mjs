import { measureLineEntry } from './lineEntryPerformance.mjs'
import { createSalesOrderWorkbook } from './salesOrderImportWorkbookFixture.mjs'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'
import { assertBusinessFormScrollTracking } from './businessFormSectionAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

export function createSalesOrderImportValidationScenarios(deps) {
  const { assert } = deps
  let saves = []
  const scenarios = [
    {
      name: 'sales-order-xlsx-import-save-review',
      path: '/erp/sales/project-orders/sales-orders',
      auth: 'admin',
      effectiveSession: deps.customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        saves = []
        await page.route('**/rpc/masterdata', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          const records =
            method === 'list_customers'
              ? [
                  {
                    id: 1,
                    code: 'CUS-IMPORT-TARGET',
                    name: '模拟匹配客户',
                    is_active: true,
                  },
                ]
              : method === 'list_units'
                ? [
                    {
                      id: 1,
                      code: 'PCS',
                      name: '件',
                      precision: 0,
                      is_active: true,
                    },
                    {
                      id: 2,
                      code: 'M',
                      name: '米',
                      precision: 2,
                      is_active: true,
                    },
                  ]
                : null
          if (!records) return route.fallback()
          return route.fulfill({
            json: {
              jsonrpc: '2.0',
              id,
              result: styleRpcResult(
                stylePaginatedRpcData(
                  records,
                  method === 'list_customers' ? 'customers' : 'units',
                  params
                )
              ),
            },
          })
        })
        await page.route('**/rpc/sales_order', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'save_sales_order_with_items') return route.fallback()
          saves.push(params)
          return route.fulfill({
            json: {
              jsonrpc: '2.0',
              id,
              result: styleRpcResult({
                sales_order: {
                  ...params,
                  id: 900 + saves.length,
                  lifecycle_status: 'draft',
                  version: 1,
                },
                sales_order_items: params.items.map((item, index) => ({
                  ...item,
                  id: (900 + saves.length) * 1000 + index,
                  sales_order_id: 900 + saves.length,
                  line_status: 'open',
                })),
              }),
            },
          })
        })
      },
      verify: async (page) => {
        await deps.expectHeading(page, '销售订单')
        await page
          .getByRole('button', { name: '导入 Excel', exact: true })
          .waitFor()
        await page.waitForFunction(
          () =>
            !document.querySelector('button[aria-label="导入 Excel"]').disabled
        )
        const workbookFile = {
          name: '模拟缺项订单.xlsx',
          mimeType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          buffer: createSalesOrderWorkbook({
            sheets: [
              {
                name: '订单',
                rows: [
                  [
                    '订单编号',
                    '客户',
                    '下单日期',
                    '产品名称',
                    '订单数量',
                    '单位',
                    '币种',
                  ],
                  [
                    'SO-REVIEW-001',
                    '未关联客户',
                    '2026-09-01',
                    '模拟产品甲',
                    2,
                  ],
                  [
                    'SO-REVIEW-001',
                    '未关联客户',
                    '2026-09-01',
                    '模拟产品乙',
                    3,
                  ],
                  [
                    'SO-REVIEW-002',
                    '未关联客户',
                    '2026-09-01',
                    '模拟产品丙',
                    4,
                  ],
                ],
              },
            ],
          }),
        }
        const picker = page.getByRole('dialog', { name: /导入销售订单 Excel/u })
        for (let attempt = 0; attempt < 3; attempt += 1) {
          await page.locator('[data-sales-order-import-input]').setInputFiles(workbookFile)
          await picker.waitFor({ state: 'visible' })
          await waitForFiniteAnimations(page)
          await picker.getByRole('checkbox', { name: '全选本页', exact: true }).check()
          await page.waitForFunction((button) => !button.disabled, await picker.getByRole('button', { name: '核对所选订单', exact: true }).elementHandle())
          assert.equal(await picker.locator('.ant-table-tbody .ant-table-row input[type="checkbox"]:checked').count(), 2, '预览每次打开都能选择全部订单')
          if (attempt < 2) {
            await picker.getByRole('button', { name: '取消', exact: true }).click()
            await picker.waitFor({ state: 'hidden' })
          }
        }
        await picker
          .getByRole('button', { name: '核对所选订单', exact: true })
          .click()
        const editor = page.locator('.erp-business-form-page:not([hidden])')
        await assertBusinessFormScrollTracking(page, editor)
        const issues = editor.locator('[data-sales-import-issue-count]')
        const save = editor.getByRole('button', {
          name: '保存全部 2 张草稿',
          exact: true,
        })
        const select = async (id, text) => {
          const input = editor.locator(`input#sales-order-import_${id}`)
          await input.press('ArrowDown')
          const dropdown = page.locator('.ant-select-dropdown:visible')
          await dropdown.locator('.ant-select-item-option').filter({ hasText: text }).click()
          await dropdown.waitFor({ state: 'hidden' })
          await editor.locator(`.ant-select:has(input#sales-order-import_${id}) .ant-select-selection-item`)
            .filter({ hasText: id === 'customer_id' ? '模拟匹配客户' : text }).waitFor()
        }
        const waitForCount = (count) =>
          editor.locator(`[data-sales-import-issue-count="${count}"]`).waitFor()
        const waitForFocus = async (id) => {
          try {
            await page.waitForFunction(
              (expected) => document.activeElement?.id === `sales-order-import_${expected}`,
              id,
              { timeout: 5000 }
            )
          } catch (error) {
            const state = await editor.evaluate((node) => ({
              active: document.activeElement?.id || document.activeElement?.tagName,
              order: node.querySelector('#sales-order-import_order_no')?.value,
              busy: node.getAttribute('aria-busy'),
              errors: [...node.querySelectorAll('.ant-form-item-has-error')].map((field) => ({
                id: field.querySelector('input,textarea')?.id,
                text: field.textContent,
              })),
            }))
            throw new Error(`Expected focus ${id}: ${JSON.stringify(state)}`, { cause: error })
          }
        }
        const completeCommercialConditions = async () => {
          for (const [label, option] of [['计税方式', '不计税'], ['报价是否含运费', '报价含运费']]) {
            await editor.getByLabel(label, { exact: true }).focus()
            await page.keyboard.press('ArrowDown')
            await page.locator('.ant-select-dropdown:visible').getByText(option, { exact: true }).click()
            await page.locator('.ant-select-dropdown:visible').waitFor({ state: 'hidden' })
          }
        }
        await waitForCount(6)
        await completeCommercialConditions()
        await waitForCount(4)
        await save.click()
        await waitForFocus('customer_id')
        assert.equal(
          await issues.getAttribute('data-sales-import-issue-count'),
          '6'
        )
        const initialText = await issues.innerText()
        assert.equal((initialText.match(/客户/gu) || []).length, 1)
        assert.equal((initialText.match(/币种/gu) || []).length, 1)
        assert.equal((initialText.match(/请选择单位/gu) || []).length, 2)
        assert.equal((initialText.match(/请先选择已配置精度的单位/gu) || []).length, 2)
        assert.equal(saves.length, 0)
        await issues.screenshot({
          path: `${deps.outputDir}/sales-import-missing-fields.png`,
        })

        await select('customer_id', 'CUS-IMPORT-TARGET')
        await waitForCount(5)
        await select('currency', '人民币')
        await select('items_0_unit_id', '件')
        await select('items_1_unit_id', '件')
        await issues.waitFor({ state: 'hidden' })
        await editor
          .locator('.ant-select:has(input#sales-order-import_customer_id) .ant-select-clear')
          .click()
        await waitForCount(1)
        await select('customer_id', 'CUS-IMPORT-TARGET')
        await issues.waitFor({ state: 'hidden' })

        await editor.locator('#sales-order-import_contact_email').fill('invalid-email')
        await waitForCount(1)
        await editor
          .getByRole('button', { name: '下一单', exact: true })
          .click()
        await waitForCount(5)
        await editor.getByRole('button', { name: '上一单', exact: true }).click()
        assert.equal(await editor.locator('#sales-order-import_contact_email').inputValue(), 'invalid-email', '跨单切换保留已录入邮箱')
        await editor.getByRole('button', { name: '下一单', exact: true }).click()
        await waitForCount(5)
        await assertBusinessFormScrollTracking(page, editor)
        await completeCommercialConditions()
        await waitForCount(3)
        await save.click()
        await waitForFocus('contact_email')
        assert.equal(
          await editor.locator('#sales-order-import_order_no').inputValue(),
          'SO-REVIEW-001'
        )
        assert.equal(
          await issues.getAttribute('data-sales-import-issue-count'),
          '1'
        )
        assert.equal(saves.length, 0)
        await editor.locator('#sales-order-import_contact_email').fill('')
        await issues.waitFor({ state: 'hidden' })
        await save.click()
        await waitForFocus('customer_id')
        assert.equal(
          await editor.locator('#sales-order-import_order_no').inputValue(),
          'SO-REVIEW-002'
        )
        assert.equal(saves.length, 0)

        await select('customer_id', 'CUS-IMPORT-TARGET')
        await select('currency', '人民币')
        await select('items_0_unit_id', '件')
        await issues.waitFor({ state: 'hidden' })
        await editor.locator('#sales-order-import_items_0_ordered_quantity').fill('0')
        await save.click()
        await waitForFocus('items_0_ordered_quantity')
        assert.equal(
          await issues.getAttribute('data-sales-import-issue-count'),
          '1'
        )
        assert.equal(saves.length, 0)
        await editor.locator('#sales-order-import_items_0_ordered_quantity').fill('4')
        await issues.waitFor({ state: 'hidden' })
        await editor.locator('#sales-order-import_items_0_pre_shipment_sample_quantity').fill('0.5')
        await save.click()
        await waitForFocus('items_0_pre_shipment_sample_quantity')
        assert.ok(await editor.locator('#sales-order-import_items_0_pre_shipment_sample_quantity').isVisible())
        assert.equal(saves.length, 0)
        await editor.locator('#sales-order-import_items_0_pre_shipment_sample_quantity').fill('0')
        await issues.waitFor({ state: 'hidden' })
        await save.click()
        await editor
          .getByText('含图片已完成 2 / 2 张', { exact: true })
          .waitFor()
        assert.equal(saves.length, 2)
        assert.deepEqual(
          saves.map((order) => order.items.length),
          [2, 1]
        )
        assert.ok(
          saves.every(
            (order) => order.customer_id === 1 && order.currency === 'CNY'
          )
        )
        assert.ok(
          saves
            .flatMap((order) => order.items)
            .every((item) => item.unit_id === 1 && !item.product_id)
        )
        await page.screenshot({
          path: `${deps.outputDir}/sales-import-save-complete.png`,
          fullPage: true,
        })
      },
    },
  ]
  return [
    ...scenarios,
    {
      ...scenarios[0],
      name: 'sales-order-xlsx-entry-100',
      verify: async (page) => {
        const rows = Array.from({ length: 100 }, (_, index) => [
          'SO-INPUT-001', '模拟匹配客户', '2026-09-01', `样品 ${index + 1}`, 2, '件', 'CNY', '2.5',
        ])
        await page.getByRole('button', { name: '导入 Excel', exact: true }).waitFor()
        await page.locator('[data-sales-order-import-input]').setInputFiles({
          name: 'sales-entry.xlsx',
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          buffer: createSalesOrderWorkbook({ sheets: [{
            name: '订单',
            rows: [['订单编号', '客户', '下单日期', '产品名称', '订单数量', '单位', '币种', '单价'], ...rows],
          }] }),
        })
        const picker = page.getByRole('dialog', { name: /导入销售订单 Excel/u })
        await picker.getByRole('checkbox', { name: '全选本页', exact: true }).check()
        await picker.getByRole('button', { name: '核对所选订单', exact: true }).click()
        const editor = page.locator('.erp-business-form-page:not([hidden])')
        const field = (index, name) => editor.locator(`#sales-order-import_items_${index}_${name}`)
        await field(99, 'ordered_quantity').waitFor()
        await waitForFiniteAnimations(page)
        assert.equal(await editor.locator('.erp-sales-order-lines-form__row').count(), 100)
        const quantity = await measureLineEntry(field(98, 'ordered_quantity'), '12345678')
        await field(98, 'ordered_quantity').press('Enter')
        assert.equal(await field(99, 'ordered_quantity').evaluate((node) => node === document.activeElement), true)
        const note = await measureLineEntry(field(99, 'note'), 'abcdefghijklmnopqrst')
        console.log('[sales-entry]', JSON.stringify({ rows: 100, quantity, note }))
        assert.ok(quantity.max < 50 && note.max < 50, '销售导入 100 行后，逐键输入的峰值应小于 50 毫秒')
        assert.equal(await field(98, 'ordered_quantity').inputValue(), '12345678')
        assert.equal(await field(99, 'ordered_quantity').inputValue(), '2')
        assert.equal(saves.length, 0)
      },
    },
  ]
}
