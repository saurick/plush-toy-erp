import { clickLineItemAction, revealLineItemDetails } from './lineEditorActions.mjs'
import { findVisibleBusinessPage } from '../businessNavigation.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'
import { assertMobileBackToTop } from './mobileBackToTopAssertions.mjs'
import {
  assertBusinessFormPage,
  assertFormInputsExposed,
  closeBusinessFormPage,
} from './businessFormPageAssertions.mjs'
import { createBusinessFormPageDraftScenarios } from './businessFormPageDraftScenarios.mjs'
import { createBusinessFormModeScenarios } from './businessFormModeScenarios.mjs'
import { createBusinessFormCornerScenarios } from './businessFormCornerScenarios.mjs'
import { createBusinessFormFullscreenScenarios } from './businessFormFullscreenScenarios.mjs'
import { createLineItemUnitAssertions } from './lineItemUnitAssertions.mjs'
import { assertBusinessFormSections, assertCurrentBusinessSection, assertBusinessFormScrollTracking } from './businessFormSectionAssertions.mjs'
import { createEditorDensityScenarios } from './editorDensityScenarios.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { RpcErrorCode } from '../../src/common/consts/errorCodes.js'

export function createBusinessFormPagesScenarios(deps) {
  const longFormTask = { id: 99701, version: 1, task_name: '核对本单生产计划', task_group: 'business_followup', task_code: 'manual-long-production-form', task_status_key: 'ready', owner_role_key: 'boss', source_type: 'production_order', source_id: 71, source_no: 'MO-STYLE-L1-20260713' }
  const documents = [
    ['customers', '/erp/master/partners/customers', '新建客户', '新建客户档案'],
    [
      'suppliers',
      '/erp/master/partners/suppliers',
      '新建供应商',
      '新建供应商或加工厂',
    ],
    ['materials', '/erp/master/materials', '新建材料', '新建材料档案'],
    ['products', '/erp/master/products', '新建产品', '新建产品'],
    [
      'product-skus',
      '/erp/master/products?catalog=product_skus',
      '新建产品规格',
      '新建产品规格',
    ],
    ['processes', '/erp/engineering/processes', '新建加工环节', '新建加工环节'],
    ['production', '/erp/production/orders', '新建生产订单', '新建生产订单'],
    [
      'quality',
      '/erp/production/quality-inspections',
      '补建来料质检',
      '生成来料质检草稿',
    ],
    ['payment', '/erp/finance/payments', '登记收付款', '登记收付款'],

    ['bom', '/erp/purchase/material-bom', '新建 BOM', '新建 BOM 草稿'],
    [
      'sales',
      '/erp/sales/project-orders/sales-orders',
      '新建订单',
      '新建销售订单',
    ],
    ['purchase', '/erp/purchase/accessories', '新建采购订单', '新建采购订单'],
    [
      'outsourcing',
      '/erp/purchase/processing-contracts',
      '新建加工合同',
      '新建加工合同',
    ],
    ['shipment', '/erp/warehouse/shipments', '新建出货单', '新建出货单'],
  ]
  const scenarios = documents.map(([key, path, triggerName, title]) => ({
    name: `business-form-page-${key}-desktop`,
    path,
    auth: 'admin',
    effectiveSession: {
      ...deps.customerRuntimeEffectiveSession,
      pages: [
        ...deps.customerRuntimeEffectiveSession.pages,
        'processes',
        'production-orders',
        'finance-payments',
      ],
    },
    viewport: { width: 1440, height: 900 },
    verify: async (page) => {
      const trigger = page.getByRole('button', { name: triggerName })
      await trigger.click({ trial: true })
      await trigger.focus()
      await page.keyboard.press('Enter')
      const editor = page.locator('.erp-business-form-page:not([hidden])')
      await editor.getByRole('heading', { name: title, exact: true }).waitFor()
      await assertBusinessFormPage(page, editor)
      if (key === 'bom') {
        deps.assert.equal(await editor.locator('.erp-line-editor').count(), 0, 'BOM 不接入顶部选行操作布局')
        const inherited = await editor.evaluate((root) => getComputedStyle(root.querySelector('.erp-bom-material-groups')).getPropertyValue('--erp-line-header-weight').trim())
        deps.assert.equal(inherited, '', 'BOM 不继承非 BOM 明细的简化变量')
      }
      if (['bom', 'sales', 'purchase', 'outsourcing', 'shipment', 'production', 'customers', 'suppliers'].includes(key)) {
        await createLineItemUnitAssertions(deps).assertLineItemFooterFollowsModalScroll(
          editor,
          {
            scenarioName: `business-form-page-${key}-desktop`,
            listSelector: ['customers', 'suppliers'].includes(key)
              ? '.erp-master-contact-list__items'
              : key === 'production'
                ? '.erp-compact-field-table'
                : key === 'bom'
                  ? '.erp-bom-parts-scroll'
                  : '.erp-sales-order-lines-form__list, .erp-task-line-cards',
          }
        )
      }
      if (page.viewportSize().width >= 768 && !new URL(page.url()).pathname.startsWith('/m/')) {
        const normal = await editor.boundingBox()
        await editor.getByRole('button', { name: '全屏编辑', exact: true }).click()
        const full = await editor.boundingBox()
        const viewport = page.viewportSize()
        deps.assert.ok(
          Math.abs(full.x) <= 1 && Math.abs(full.y) <= 1 &&
          Math.abs(full.width - viewport.width) <= 1 &&
          Math.abs(full.height - viewport.height) <= 1,
          `${key}: fullscreen fills the browser workspace ${JSON.stringify(full)}`
        )
        await assertBusinessFormScrollTracking(page, editor)
        await editor.getByRole('button', { name: '退出全屏', exact: true }).click()
        const restored = await editor.boundingBox()
        for (const dimension of ['x', 'y', 'width', 'height']) {
          deps.assert.ok(Math.abs(restored[dimension] - normal[dimension]) <= 1, `${key}: restores ${dimension}`)
        }
      }
      if (page.viewportSize().width <= 767) {
        await assertMobileBackToTop(page, editor.locator('.erp-business-form-page__body'), { keyboard: true })
      }
      await page.screenshot({
        path: `${deps.outputDir}/business-form-page-${key}-initial.png`,
        fullPage: true,
      })
      await assertBusinessFormSections(page, editor, key)
      if (key === 'outsourcing') {
        const headers = await editor
          .locator('.erp-line-item-table thead th')
          .allTextContents()
        deps.assert.deepEqual(
          headers.map((value) => value.replace(/\*|\s/gu, '')),
          [
            '补充',
            '序号',
            '加工品类/对象',
            '加工项目/工序',
            '加工数量/单位',
            '单价',
            '加工金额',
            '预计回货日期',
          ]
        )
        const parties = editor.locator(
          '.erp-outsourcing-contract-form__parties section'
        )
        const left = await parties.nth(0).boundingBox()
        const right = await parties.nth(1).boundingBox()
        deps.assert.ok(
          left &&
            right &&
            Math.abs(left.y - right.y) < 2 &&
            left.x + left.width <= right.x + 2,
          'contract parties retain the paired Excel header'
        )
      }
      await page.waitForFunction(() =>
        document.activeElement?.closest('.erp-business-form-page:not([hidden])')
      )
      await page.waitForFunction(
        () =>
          document
            .querySelector('.erp-business-form-page:not([hidden])')
            ?.getAttribute('data-unsaved') === 'false',
        undefined,
        { timeout: 4000 }
      )
      await editor
        .getByRole('button', { name: '返回列表', exact: true })
        .click()
      await editor.waitFor({ state: 'hidden' })
      await page.waitForFunction(
        (name) => document.activeElement?.textContent?.includes(name),
        triggerName,
        { timeout: 2000 }
      )
      deps.assert.equal(
        await trigger.evaluate((node) => document.activeElement === node),
        true,
        `${key}: returning to the list restores keyboard focus`
      )

      await trigger.click()
      await editor.waitFor()
      // The page focuses its first control after business defaults and the dirty baseline are ready.
      await page.waitForFunction(() =>
        document.activeElement?.closest('.erp-business-form-page__body')
      )
      const note =
        key === 'payment'
          ? editor.getByLabel('收付款单号')
          : key === 'products'
            ? editor.getByLabel('内部款号')
            : key === 'product-skus'
              ? editor.locator('input#barcode')
              : editor.locator('textarea:visible').first()
      const originalNote = await note.inputValue()
      await note.fill('整页编辑保留输入')
      await page.waitForFunction(
        () =>
          document.querySelector('.erp-business-form-page:not([hidden])')
            ?.dataset.unsaved === 'true'
      )
      deps.assert.equal(await editor.getAttribute('data-unsaved'), 'true')
      await editor
        .getByRole('button', { name: '返回列表', exact: true })
        .click()
      await page.locator('.ant-modal-confirm:visible').waitFor()
      await waitForFiniteAnimations(page)
      await page.getByRole('button', { name: '继续编辑', exact: true }).click()
      await page.locator('.ant-modal-confirm').waitFor({ state: 'hidden' })
      deps.assert.equal(await note.inputValue(), '整页编辑保留输入')
      await note.fill(originalNote)
      await editor.getByRole('status').getByText('尚未修改').waitFor()
      await note.fill('整页编辑保留输入')
      if (key === 'outsourcing') {
        const row = editor.locator('.erp-line-item-table__main-row').first()
        const price = row.locator('input[id$="_unit_price"]')
        const quantity = row.locator('input[id$="_outsourcing_quantity"]')
        const amount = row.getByRole('textbox', { name: '第 1 行加工金额' })
        const originalPrice = await price.inputValue()
        const originalQuantity = await quantity.inputValue()
        await price.fill('2.5')
        await quantity.fill('12')
        deps.assert.equal(
          Number(await amount.inputValue()),
          30,
          'amount follows the edited quantity and price'
        )
        await page.screenshot({
          path: `${deps.outputDir}/outsourcing-excel-form.png`,
          fullPage: true,
        })
        await price.fill('')
        deps.assert.equal(
          await amount.inputValue(),
          '',
          'clearing price clears the amount'
        )
        await price.fill(originalPrice)
        await quantity.fill(originalQuantity)
      }
      await page.screenshot({
        path: `${deps.outputDir}/business-form-page-${key}.png`,
        fullPage: true,
      })
      deps.assert.equal(
        await page.evaluate(() => {
          const event = new Event('beforeunload', { cancelable: true })
          window.dispatchEvent(event)
          return event.defaultPrevented
        }),
        true,
        `${key}: reload must warn before losing edits`
      )
      await editor
        .getByRole('button', { name: '返回列表', exact: true })
        .click()
      await page.locator('.ant-modal-confirm:visible').waitFor()
      await waitForFiniteAnimations(page)
      await page.getByRole('button', { name: '放弃修改', exact: true }).click()
      await editor.waitFor({ state: 'hidden' })
      await trigger.click()
      await editor.waitFor()
      deps.assert.notEqual(
        await (
          key === 'payment'
            ? editor.getByLabel('收付款单号')
            : key === 'products'
              ? editor.getByLabel('内部款号')
              : key === 'product-skus'
                ? editor.locator('input#barcode')
                : editor.locator('textarea:visible').first()
        ).inputValue(),
        '整页编辑保留输入'
      )
      await editor
        .getByRole('button', { name: '返回列表', exact: true })
        .click()
      await editor.waitFor({ state: 'hidden' })
    },
  }))
  const modeScenarios = createBusinessFormModeScenarios(deps, documents)
  return [
    ...createEditorDensityScenarios(deps, scenarios, documents),
    ...createBusinessFormFullscreenScenarios(deps, scenarios),
    ...createBusinessFormPageDraftScenarios(deps),
    ...scenarios,
    ...modeScenarios,
    ...createBusinessFormCornerScenarios(deps, documents, modeScenarios),
    ...['customers', 'suppliers', 'sales', 'purchase', 'outsourcing', 'shipment', 'production'].map((key) => ({
      ...scenarios.find((scenario) => scenario.name === `business-form-page-${key}-desktop`),
      name: `business-form-scroll-long-${key}`,
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        await page.getByRole('button', { name: documents.find(([name]) => name === key)[2] }).click()
        const editor = page.locator('.erp-business-form-page:not([hidden])')
        await page.waitForFunction((root) => root.getAttribute('aria-busy') !== 'true', await editor.elementHandle())
        const contacts = ['customers', 'suppliers'].includes(key)
        const rows = editor.locator(contacts ? '.erp-master-contact-list__row' : key === 'production' ? '.erp-production-order-line' : '.erp-sales-order-lines-form__row, .erp-task-line-card')
        const addNames = { sales: '添加订货明细', purchase: '添加采购明细', outsourcing: '添加加工明细', shipment: '添加出货明细', production: '添加生产明细' }
        const add = editor.getByRole('button', { name: contacts ? '添加联系人' : addNames[key], exact: true })
        while (await rows.count() < 10) {
          const before = await rows.count()
          await add.click()
          await rows.nth(before).locator('input:focus,textarea:focus,select:focus').waitFor({ state: 'visible' })
        }
        await assertBusinessFormScrollTracking(page, editor)
        await page.screenshot({ path: `${deps.outputDir}/business-form-scroll-long-${key}-editor.png`, fullPage: true })
        await page.setViewportSize({ width: 390, height: 844 })
        await assertBusinessFormScrollTracking(page, editor)
        deps.assert.equal(await rows.count(), 10, 'section browsing preserves every added row')
        await closeBusinessFormPage(page, editor)
      },
    })),
    {
      ...scenarios.find((scenario) => scenario.name === 'business-form-page-bom-desktop'),
      name: 'business-form-page-bom-scroll-tracking',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        await page.getByRole('button', { name: '新建 BOM' }).click()
        const editor = page.locator('.erp-business-form-page:not([hidden])')
        const body = editor.locator('.erp-business-form-page__body')
        await editor.getByRole('button', { name: '添加物料', exact: true }).click()
        const firstPart = editor.getByLabel('部位 1', { exact: true })
        await firstPart.evaluate((input) => {
          const data = new DataTransfer()
          data.setData('text/plain', Array.from({ length: 34 }, (_, index) =>
            `滚动验证部位${index + 1}\t1\t0.125\t10\t裁剪\t车缝\t模拟资料`
          ).join('\n'))
          input.dispatchEvent(new ClipboardEvent('paste', {
            clipboardData: data, bubbles: true, cancelable: true,
          }))
        })
        await editor.getByLabel('部位 34', { exact: true }).waitFor()
        const titles = ['版本信息', '材料分析明细表', '订单与制表资料', '备注与附件']
        const scrollSections = (reverse) => body.evaluate(async (node, backwards) => {
          if (!backwards) node.querySelector('[data-form-section]').focus({ preventScroll: true })
          const max = node.scrollHeight - node.clientHeight
          const visited = []
          for (let step = 0; step <= 120; step += 1) {
            node.scrollTo({ top: max * (backwards ? 120 - step : step) / 120, behavior: 'instant' })
            await new Promise(requestAnimationFrame)
            await new Promise(requestAnimationFrame)
            const current = node.parentElement.querySelector('nav button[aria-current="location"]')?.textContent
            if (visited.at(-1) !== current) visited.push(current)
          }
          return visited
        }, reverse)
        for (const fullscreen of [false, true]) {
          if (fullscreen) await editor.getByRole('button', { name: '全屏编辑', exact: true }).click()
          deps.assert.deepEqual(await scrollSections(false), titles, 'native scrolling visits short trailing sections in order')
          deps.assert.deepEqual(await scrollSections(true), titles.toReversed(), 'scrolling back restores each preceding section')
        }
        await editor.getByRole('button', { name: '退出全屏', exact: true }).click()
        await assertBusinessFormScrollTracking(page, editor)
        const geometry = () => editor.locator('[data-form-section]').evaluateAll((nodes) =>
          nodes.map((node) => [node.offsetTop, node.offsetHeight, node.offsetWidth])
        )
        const before = await geometry()
        const nav = editor.getByRole('navigation', { name: '表单分区' })
        for (const title of titles) {
          await nav.getByRole('button', { name: title, exact: true }).click()
          await assertCurrentBusinessSection(page, editor, title)
        }
        await editor.getByLabel('来源订单号', { exact: true }).focus()
        await assertCurrentBusinessSection(page, editor, '订单与制表资料')
        deps.assert.deepEqual(await geometry(), before, 'highlight changes retain section geometry')
        deps.assert.equal(await firstPart.inputValue(), '滚动验证部位1')
        deps.assert.equal(await editor.locator('tr[data-bom-part-index]').count(), 34)
        await page.screenshot({ path: `${deps.outputDir}/business-form-bom-scroll-tracking.png`, fullPage: true })
        await closeBusinessFormPage(page, editor)
      },
    },
    ...['create', 'edit'].map((mode) => {
      const requests = []
      let quotaRejected = false
      const name = `business-form-page-production-sales-planning-${mode}`
      return {
        ...scenarios.find(
          (scenario) =>
            scenario.name === 'business-form-page-production-desktop'
        ),
        name,
        beforeNavigate: async (page) => {
          await page.route('**/rpc/production_order', async (route) => {
            const request = route.request().postDataJSON()
            if (request.method === 'create_production_order') {
              quotaRejected = true
              return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id: request.id,
                  result: {
                    code: RpcErrorCode.INVALID_PARAM,
                    message:
                      '该销售订单行的累计生产计划数量超过生产需求数量（订单数量＋船头样），请刷新可排产数量后调整',
                  },
                }),
              })
            }
            if (
              request.method !== 'list_production_order_reference_options' ||
              request.params.reference_type !== 'sales_order_item'
            ) {
              return route.fallback()
            }
            const { params } = request
            requests.push(params)
            const editing = params.production_order_id === 71
            const options = [
              {
                value: 601,
                label: `SO-PLAN / 第 1 行 · PROD-STYLE-L1 · 生产需求 105 · ${editing ? '其他单已计划 95 / 可排产 10' : '已计划 105 / 可排产 0'}`,
                selectable: editing,
                reason: editing
                  ? null
                  : '该销售行已无剩余可排产数量，请先调整或取消其他生产单',
                ordered_quantity: '100',
                planned_production_quantity: editing ? '95' : '105',
                remaining_plannable_quantity: editing ? '10' : '0',
                product_value: 301,
                sku_value: 401,
                unit_value: 501,
              },
              {
                value: 602,
                label:
                  'SO-PLAN / 第 2 行 · PROD-STYLE-L1 · 生产需求 105 · 已计划 100 / 可排产 5',
                selectable: true,
                ordered_quantity: '100',
                planned_production_quantity: '100',
                remaining_plannable_quantity: '5',
                product_value: 301,
                sku_value: 401,
                unit_value: 501,
              },
            ].filter(
              (option) =>
                !params.selected_ids ||
                params.selected_ids.includes(option.value)
            )
            const limit = params.limit || 50
            const offset = params.offset || 0
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                jsonrpc: '2.0',
                id: request.id,
                result: {
                  code: 0,
                  message: 'OK',
                  data: {
                    reference_type: 'sales_order_item',
                    options: options.slice(offset, offset + limit),
                    total: options.length,
                    limit,
                    offset,
                  },
                },
              }),
            })
          })
        },
        verify: async (page) => {
          if (mode === 'edit') {
            await page
              .getByText('MO-STYLE-L1-20260713', { exact: true })
              .click()
            await page.locator('[data-business-action-key="edit"]').click()
          } else {
            await page.getByRole('button', { name: '新建生产订单' }).click()
          }
          const editor = page.locator('.erp-business-form-page:not([hidden])')
          await editor
            .getByRole('heading', {
              name: mode === 'edit' ? '编辑生产订单' : '新建生产订单',
              exact: true,
            })
            .waitFor()
          const row = editor.locator('.erp-production-order-line').first()
          const source = row.getByLabel('销售订单行（可选）')
          const sourceControl = row.locator('.ant-select').first()
          const quantity = row.getByLabel('计划数量', { exact: true })
          await quantity.fill('7')
          if (mode === 'edit') {
            deps.assert(
              requests.some(
                (params) =>
                  params.production_order_id === 71 &&
                  params.selected_ids?.includes(601)
              ),
              '编辑时已选来源的回显请求必须排除本单旧计划'
            )
            deps.assert.match(
              await sourceControl.innerText(),
              /其他单已计划 95 \/ 可排产 10/u
            )
          }
          for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: 900 })
            await source.focus()
            await source.press('ArrowDown')
            const popup = page.locator(
              '.ant-select-dropdown:not(.ant-select-dropdown-hidden)'
            )
            const full = popup.locator('.ant-select-item-option').filter({
              hasText: 'SO-PLAN / 第 1 行',
            })
            await full.waitFor()
            await page.waitForFunction(
              (node) =>
                getComputedStyle(node).opacity === '1' &&
                node
                  .getAnimations({ subtree: true })
                  .every((animation) => animation.playState !== 'running'),
              await popup.elementHandle()
            )
            deps.assert.equal(
              await full.evaluate((node) =>
                node.classList.contains('ant-select-item-option-disabled')
              ),
              mode === 'create',
              '排满来源保持可见；新建禁选，编辑按排除本单后的额度判断'
            )
            if (mode === 'create') {
              deps.assert.match(
                await full.getAttribute('title'),
                /无剩余可排产/u
              )
            }
            const popupBox = await popup.boundingBox()
            deps.assert(
              popupBox.x >= 0 && popupBox.x + popupBox.width <= width + 1,
              `数量说明不得撑开窄屏选项列表：${JSON.stringify({ popupBox, width })}`
            )
            const readable = await full
              .locator('.ant-select-item-option-content')
              .evaluate((node) => ({
                width: node.clientWidth,
                contentWidth: node.scrollWidth,
                height: node.clientHeight,
                contentHeight: node.scrollHeight,
              }))
            deps.assert(
              readable.contentWidth <= readable.width + 1 &&
                readable.contentHeight <= readable.height + 1,
              `数量说明必须完整换行，不省略或裁切：${JSON.stringify(readable)}`
            )
            await page.screenshot({
              path: `${deps.outputDir}/${name}-${width}.png`,
              animations: 'disabled',
            })
            await popup
              .locator('.ant-select-item-option')
              .filter({ hasText: 'SO-PLAN / 第 2 行' })
              .click()
            await sourceControl
              .locator('.ant-select-selection-item')
              .filter({ hasText: '可排产 5' })
              .waitFor()
            deps.assert.match(await sourceControl.innerText(), /可排产 5/u)
            deps.assert.equal(await quantity.inputValue(), '7')
            await sourceControl.hover()
            await sourceControl.locator('.ant-select-clear').click()
            deps.assert.doesNotMatch(
              await sourceControl.innerText(),
              /SO-PLAN/u
            )
            deps.assert.equal(await quantity.inputValue(), '7')
            await assertBusinessFormPage(page, editor)
          }
          if (mode === 'create') {
            await editor
              .getByLabel('生产单号', { exact: true })
              .fill('MO-PLAN-UI-CREATE')
            await source.focus()
            await source.press('ArrowDown')
            await page
              .locator(
                '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option'
              )
              .filter({ hasText: 'SO-PLAN / 第 2 行' })
              .click()
            await editor
              .getByRole('button', { name: '创建草稿', exact: true })
              .click()
            await page
              .locator('.ant-message-error')
              .filter({
                hasText: '累计生产计划数量超过生产需求数量（订单数量＋船头样）',
              })
              .waitFor()
            deps.assert.equal(quotaRejected, true)
            deps.assert.equal(await quantity.inputValue(), '7')
            deps.assert.match(
              await sourceControl.innerText(),
              /SO-PLAN \/ 第 2 行/u
            )
            await editor
              .getByRole('heading', { name: '新建生产订单', exact: true })
              .waitFor()
          }
          deps.assert(requests.length > 0)
          deps.assert(
            requests.every((params) =>
              mode === 'edit'
                ? params.production_order_id === 71
                : params.production_order_id === undefined
            ),
            '新建与编辑的来源搜索、回显及筛选请求使用各自的排产上下文'
          )
          await closeBusinessFormPage(page, editor)
        },
      }
    }),
    ...[
      'sales',
      'purchase',
      'outsourcing',
      'shipment',
      'customers',
      'suppliers',
    ].map((key) => {
      const original = scenarios.find(
        (scenario) => scenario.name === `business-form-page-${key}-desktop`
      )
      const document = documents.find(([documentKey]) => documentKey === key)
      const name = `business-form-page-${key}-rapid-add`
      return {
        ...original,
        name,
        themeMode: ['purchase', 'shipment', 'suppliers'].includes(key)
          ? 'dark'
          : 'light',
        verify: async (page) => {
          await page.getByRole('button', { name: document[2] }).click()
          const editor = page.locator('.erp-business-form-page:not([hidden])')
          await editor
            .getByRole('heading', { name: document[3], exact: true })
            .waitFor()
          await assertBusinessFormPage(page, editor)
          const { assertLineItemAddActionScrollsToNewRow } =
            createLineItemUnitAssertions(deps)
          await assertLineItemAddActionScrollsToNewRow(editor, {
            scenarioName: name,
            targetRowCount: 10,
            ...(key === 'sales' ? { addButtonName: '添加订货明细' } : {}),
            ...(key === 'purchase'
              ? { addButtonName: '添加采购明细' }
              : {}),
            ...(key === 'outsourcing'
              ? { addButtonName: '添加加工明细' }
              : {}),
            ...(key === 'shipment'
              ? { addButtonName: '添加出货明细' }
              : {}),
            ...(['customers', 'suppliers'].includes(key)
              ? {
                  addButtonName: '添加联系人',
                  listSelector: '.erp-master-contact-list__items',
                  rowSelector: '.erp-master-contact-list__row',
                }
              : {}),
          })
          const contacts = ['customers', 'suppliers'].includes(key)
          const list = editor.locator(
            contacts
              ? '.erp-master-contact-list__items'
              : '.erp-sales-order-lines-form__list, .erp-task-line-cards'
          )
          const columnWidths = () =>
            list.locator('thead th').evaluateAll((headers) =>
              headers.map((header) => ({
                label: header.textContent.replace(/\*/gu, '').trim(),
                width: header.getBoundingClientRect().width,
              }))
            )
          await page.setViewportSize({ width: 1920, height: 1000 })
          const desktopColumns = await columnWidths()
          await page.setViewportSize({ width: 2560, height: 1000 })
          const wideColumns = await columnWidths()
          const shortColumn = contacts
            ? /^(手机|电话|主联系人|操作)$/u
            : /^(序号|.*数量|单位|单价|.*金额|.*日期|操作)$/u
          const fixedColumns = wideColumns.filter(({ label }) =>
            shortColumn.test(label)
          )
          deps.assert(fixedColumns.length >= 3, `${name}: 应覆盖短内容列`)
          for (const column of fixedColumns) {
            const previous = desktopColumns.find(
              ({ label }) => label === column.label
            )
            deps.assert(
              column.width <= 196 &&
                Math.abs(column.width - previous.width) <= 1,
              `${name}: ${column.label}不应随大屏继续拉宽 ${JSON.stringify({ previous, column })}`
            )
          }
          const textColumn = contacts
            ? '联系人'
            : key === 'outsourcing'
              ? '产品 / 材料'
              : key === 'purchase'
                ? '材料名称'
                : key === 'sales'
                  ? '订货产品 / 客户款号'
                  : '产品'
          deps.assert(
            wideColumns.find(({ label }) => label === textColumn).width >
              desktopColumns.find(({ label }) => label === textColumn).width,
            `${name}: 剩余空间应分配给长内容`
          )
          if (!contacts) {
            const quantity = list
              .locator('.erp-sales-order-lines-form__row, .erp-task-line-card')
              .first()
              .getByLabel(
                key === 'sales'
                  ? '订单数量'
                  : key === 'purchase'
                    ? '采购数量'
                    : key === 'outsourcing'
                      ? '加工数量'
                      : '数量',
                { exact: true }
              )
            const previousValue = await quantity.inputValue()
            await quantity.fill('123456789')
            deps.assert.equal(await quantity.inputValue(), '123456789')
            const inputWidth = await quantity.evaluate(
              (node) => node.getBoundingClientRect().width
            )
            deps.assert(inputWidth >= 96, `${name}: 数量输入需保留可读宽度`)
            await quantity.fill(previousValue)
          }
          await assertBusinessFormPage(page, editor)
          if (key === 'sales') {
            await list.scrollIntoViewIfNeeded()
            await page.screenshot({
              path: `${deps.outputDir}/${name}-wide.png`,
            })
          }
          await page.setViewportSize({ width: 1440, height: 900 })
          if (contacts) {
            const rows = list.locator('.erp-master-contact-list__row')
            await rows
              .nth(0)
              .getByLabel('联系人', { exact: true })
              .fill('采购联系人')
            await rows
              .nth(1)
              .getByLabel('联系人', { exact: true })
              .fill('收货联系人')
            await clickLineItemAction(rows.first(), '复制联系人条目 1')
            await rows
              .nth(1)
              .locator('input:focus')
              .waitFor({ state: 'visible' })
            deps.assert.equal(
              await rows
                .nth(1)
                .getByLabel('联系人', { exact: true })
                .inputValue(),
              '采购联系人'
            )
            deps.assert.equal(
              await rows
                .nth(2)
                .getByLabel('联系人', { exact: true })
                .inputValue(),
              '收货联系人'
            )
          }
          if (['sales', 'purchase', 'outsourcing'].includes(key)) {
            const rows = list.locator('.erp-sales-order-lines-form__row, .erp-task-line-card')
            const count = await rows.count()
            const nameLabel = key === 'sales' ? '订货产品名称' : '产品名称'
            await revealLineItemDetails(rows.first())
            await revealLineItemDetails(rows.nth(1))
            if (key !== 'outsourcing') {
              await rows
                .first()
                .getByLabel(nameLabel, { exact: true })
                .fill('尚未保存的明细甲')
              await rows
                .nth(1)
                .getByLabel(nameLabel, { exact: true })
                .fill('相邻明细乙')
            }
            await clickLineItemAction(rows.first(), '复制第 1 行')
            await rows
              .nth(1)
              .locator('input:focus, textarea:focus, select:focus')
              .waitFor({ state: 'visible' })
            deps.assert.equal(await rows.count(), count + 1)
            await revealLineItemDetails(rows.nth(1))
            if (key !== 'outsourcing') {
              const valueAt = (index) =>
                rows
                  .nth(index)
                  .getByLabel(nameLabel, { exact: true })
                  .inputValue()
              deps.assert.equal(await valueAt(1), '尚未保存的明细甲')
              deps.assert.equal(await valueAt(2), '相邻明细乙')
              await rows
                .nth(1)
                .getByLabel(nameLabel, { exact: true })
                .fill('独立修改的复制行')
              deps.assert.equal(await valueAt(0), '尚未保存的明细甲')
              deps.assert.equal(await valueAt(1), '独立修改的复制行')
              deps.assert.equal(await valueAt(2), '相邻明细乙')
              deps.assert.equal(await editor.getByRole('button', { name: /^(上移|下移)第 \d+ 行$/u }).count(), 0)
              await clickLineItemAction(rows.nth(1), /移除行/u)
              await rows.nth(count).waitFor({ state: 'detached' })
              deps.assert.equal(await rows.count(), count)
              deps.assert.equal(await valueAt(0), '尚未保存的明细甲')
              deps.assert.equal(await valueAt(1), '相邻明细乙')
            }
          }
          for (const [variant, viewport] of [
            ['desktop', { width: 1440, height: 900 }],
            ['narrow', { width: 390, height: 844 }],
          ]) {
            await page.setViewportSize(viewport)
            await assertBusinessFormPage(page, editor)
            const rowSelector = contacts
              ? '.erp-master-contact-list__row'
              : '.erp-sales-order-lines-form__row, .erp-task-line-card'
            const rowCount = await editor.locator(rowSelector).count()
            await editor
              .getByRole('button', {
                name: contacts
                  ? '添加联系人'
                  : key === 'sales'
                    ? '添加订货明细'
                    : key === 'purchase'
                      ? '添加采购明细'
                      : key === 'outsourcing'
                        ? '添加加工明细'
                        : '添加出货明细',
                exact: true,
              })
              .click()
            const focused = editor
              .locator(rowSelector)
              .nth(rowCount)
              .locator('input:focus, textarea:focus, select:focus')
            await focused.waitFor({ state: 'visible' })
            const focusBox = await focused.boundingBox()
            const bodyBox = await editor
              .locator('.erp-business-form-page__body')
              .boundingBox()
            deps.assert(
              focusBox.y >= bodyBox.y - 1 &&
                focusBox.y + focusBox.height <=
                  bodyBox.y + bodyBox.height + 1 &&
                focusBox.x >= bodyBox.x - 1 &&
                focusBox.x + focusBox.width <= bodyBox.x + bodyBox.width + 1,
              `${name}-${variant}: 新行输入应进入正文可视区`
            )
            if (key === 'sales') {
              await page.keyboard.type(`连续录入 ${variant}`)
              deps.assert.equal(
                await focused.inputValue(),
                `连续录入 ${variant}`,
                '新增后应能直接输入订货产品名称'
              )
              await editor
                .getByRole('button', { name: '添加订货明细', exact: true })
                .scrollIntoViewIfNeeded()
            }
            await page.screenshot({
              path: `${deps.outputDir}/${name}-${variant}-appended.png`,
            })
            if (!contacts) {
              const details = list.locator('.erp-line-item-details').first()
              const note = details.locator('textarea[id$="_note"]').first()
              const previousNote = await note.inputValue()
              await note.fill(
                '第一行说明\n第二行说明\n第三行说明\n第四行说明\n第五行说明'
              )
              await page.waitForFunction(() =>
                [
                  ...document.querySelectorAll(
                    '.erp-line-item-details__fields textarea'
                  ),
                ].some(
                  (input) =>
                    input.value.includes('第五行说明') &&
                    input.clientHeight >= input.scrollHeight - 2
                )
              )
              const noteHeight = (await note.boundingBox()).height
              deps.assert(
                noteHeight >= 100,
                `${name}-${variant}: 长备注需要随内容增高`
              )
              await note.fill(previousNote)
              if (variant === 'desktop' && key !== 'purchase') {
                const paired = await details
                  .locator('.erp-line-item-details__notes > .ant-form-item')
                  .evaluateAll((nodes) =>
                    nodes.map((node) => node.getBoundingClientRect().top)
                  )
                deps.assert.equal(paired.length, 2, `${name}: 两个关联字段同组`)
                deps.assert(
                  Math.abs(paired[0] - paired[1]) < 2,
                  `${name}: 补充字段应并排`
                )
              }
            }
            await assertFormInputsExposed(editor)
            const flow = await list.evaluate((node) => {
              const body = node.closest('.erp-business-form-page__body')
              return {
                listHeight: node.clientHeight,
                contentHeight: node.scrollHeight,
                bodyWidth: body.clientWidth,
                contentWidth: body.scrollWidth,
              }
            })
            deps.assert(
              flow.contentHeight <= flow.listHeight + 2,
              `${name}-${variant}: 补充字段常显时不应出现明细区纵向滚动 ${JSON.stringify(flow)}`
            )
            deps.assert(
              flow.contentWidth <= flow.bodyWidth + 1,
              `${name}-${variant}: 宽表不能撑开页面 ${JSON.stringify(flow)}`
            )
            const firstRow = list
              .locator(contacts ? '.erp-contact-editor__fields' : 'thead, .erp-task-line-card__heading')
              .first()
            await firstRow.evaluate((node) =>
              node.scrollIntoView({ block: 'start', inline: 'start' })
            )
            await page.waitForTimeout(350)
            await page.screenshot({
              path: `${deps.outputDir}/${name}-${variant}.png`,
              fullPage: true,
            })
          }
          await closeBusinessFormPage(page, editor)
        },
      }
    }),
    {
      ...scenarios.find(
        (scenario) => scenario.name === 'business-form-page-production-desktop'
      ),
      name: 'business-form-page-production-rapid-add',
      verify: async (page) => {
        await page.getByRole('button', { name: '新建生产订单' }).click()
        const editor = page.locator('.erp-business-form-page:not([hidden])')
        await editor.getByRole('heading', { name: '新建生产订单' }).waitFor()
        for (const viewport of [
          { width: 1440, height: 900 },
          { width: 390, height: 844 },
        ]) {
          await page.setViewportSize(viewport)
          const first = editor.locator('.erp-production-order-line').first()
          const layout = await first
            .locator('.erp-production-order-line__supplement')
            .evaluate((node) => ({
              height: node.getBoundingClientRect().height,
              top: [...node.children].map(
                (field) => field.getBoundingClientRect().top
              ),
            }))
          if (viewport.width > 720) {
            deps.assert(
              layout.height < 200,
              `生产补充区应紧凑：${JSON.stringify(layout)}`
            )
            deps.assert(
              Math.abs(layout.top[0] - layout.top[1]) < 2,
              '生产路线与验货应并排'
            )
          } else {
            deps.assert(layout.top[1] > layout.top[0], '窄屏生产字段自然换行')
          }
          const routeHelp = first.getByRole('button', { name: '查看生产路线说明', exact: true })
          await routeHelp.click()
          const routeSteps = page.getByRole('list', { name: '生产路线工序顺序' })
          await routeSteps.waitFor()
          deps.assert.deepEqual(await routeSteps.locator('strong').allTextContents(), ['布料加工', '车缝', '手工', '包装'])
          await page.keyboard.press('Escape')
          await routeSteps.waitFor({ state: 'hidden' })
          const note = first.getByLabel('明细备注', { exact: true })
          await note.fill(
            '第一行生产要求\n第二行生产要求\n第三行生产要求\n第四行生产要求\n第五行生产要求'
          )
          await page.waitForFunction(() => {
            const input = document.querySelector(
              '.erp-production-order-line textarea'
            )
            return (
              input.clientHeight >= input.scrollHeight - 2 &&
              input.clientHeight >= 100
            )
          })
          await note.fill('')
          await first.scrollIntoViewIfNeeded()
          await page.screenshot({
            path: `${deps.outputDir}/production-expanded-density-${viewport.width}.png`,
          })
          for (let count = 0; count < 3; count += 1) {
            const rows = editor.locator('.erp-production-order-line')
            const before = await rows.count()
            deps.assert.equal(
              await editor
                .getByRole('button', {
                  name: '添加生产明细',
                  exact: true,
                })
                .count(),
              1,
              `production-${viewport.width}-${count}: ${await editor.innerText()}`
            )
            await editor
              .getByRole('button', {
                name: '添加生产明细',
                exact: true,
              })
              .click()
            const input = rows.nth(before).locator('input:focus')
            await input.waitFor({ state: 'visible' })
            deps.assert.equal(await rows.count(), before + 1)
            const inputBox = await input.boundingBox()
            const bodyBox = await editor
              .locator('.erp-business-form-page__body')
              .boundingBox()
            deps.assert(
              inputBox.y >= bodyBox.y &&
                inputBox.y + inputBox.height <= bodyBox.y + bodyBox.height
            )
          }
          await assertBusinessFormPage(page, editor)
        }
        await page.setViewportSize({ width: 1440, height: 900 })
        const rows = editor.locator('.erp-production-order-line')
        for (const [index, note] of ['待移除说明', '保留生产说明'].entries()) {
          await rows
            .nth(index)
            .getByLabel('明细备注', { exact: true })
            .fill(note)
        }
        await clickLineItemAction(rows.first(), '移除明细 1')
        deps.assert.match(
          await rows.first().getByLabel('明细备注', { exact: true }).inputValue(),
          /保留生产说明/u
        )
        deps.assert.equal(
          await rows
            .first()
            .getByLabel('明细备注', { exact: true })
            .inputValue(),
          '保留生产说明'
        )
        await rows.first().getByLabel('明细备注', { exact: true }).fill('')
        deps.assert.doesNotMatch(
          await rows.first().getByLabel('明细备注', { exact: true }).inputValue(),
          /保留生产说明/u
        )
        await closeBusinessFormPage(page, editor)
        await page.getByRole('button', { name: '新建生产订单' }).click()
        await editor.getByRole('heading', { name: '新建生产订单' }).waitFor()
        deps.assert.equal(
          await editor.locator('.erp-production-order-line').count(),
          1
        )
        await closeBusinessFormPage(page, editor)
      },
    },
    ...[
      ['customers', 'mobile', { width: 390, height: 844 }, 'light'],
      ['suppliers', 'dark', { width: 1440, height: 900 }, 'dark'],
      ['production', 'mobile', { width: 390, height: 844 }, 'light'],
      ['payment', 'dark-tablet', { width: 720, height: 900 }, 'dark'],
    ].map(([key, variant, viewport, themeMode]) => ({
      ...scenarios.find(
        (scenario) => scenario.name === `business-form-page-${key}-desktop`
      ),
      name: `business-form-page-${key}-${variant}`,
      viewport,
      themeMode,
    })),
    {
      ...scenarios.find((scenario) => scenario.name === 'business-form-page-production-desktop'),
      name: 'mobile-business-form-back-top',
      path: '/m/boss/tasks',
      workflowTaskFixtures: [longFormTask],
      beforeNavigate: async (page) => {
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          let data
          if (method === 'get_task' && params.id === longFormTask.id) data = { task: longFormTask }
          else if (method === 'explain_action_access' && params.task_id === longFormTask.id) data = { task_id: longFormTask.id, source_access: { applicable: true, resolved: true, allowed: true }, actions: ['complete', 'block', 'reject', 'resume', 'urge'].map((action_key) => ({ action_key, allowed: false })) }
          else return route.fallback()
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: 'OK', data } } })
        })
      },
      viewport: { width: 432, height: 768 },
      deviceScaleFactor: 5,
      verify: async (page) => {
        await page.getByTestId('mobile-role-nav-tasks').click()
        const card = page.locator(`[data-mobile-task-id="${longFormTask.id}"]`)
        await clickTaskCardContent(card, card.getByText(longFormTask.task_name, { exact: true }))
        await page.getByTestId('mobile-task-detail-screen').getByRole('button', { name: '填写办理表单', exact: true }).click()
        await page.locator('[data-testid="mobile-task-business-source"][data-record-id="71"]').waitFor()
        const edit = page.locator('[data-business-action-key="edit"]:visible')
        if (!(await edit.count())) await page.getByRole('button', { name: /^更多操作(?:，共 \d+ 项)?$/u }).click()
        deps.assert.equal(await edit.count(), 1)
        await edit.click()
        const editor = page.locator('.erp-business-form-page:not([hidden])')
        await editor.getByRole('heading', { name: '编辑生产订单', exact: true }).waitFor()
        await assertBusinessFormPage(page, editor)
        const body = editor.locator('.erp-business-form-page__body')
        const notes = body.getByRole('textbox', { name: '备注', exact: true })
        await notes.fill('回顶后保留的模拟备注')
        await body.evaluate((node) => { node.scrollTop = 300 })
        await editor.getByTestId('mobile-back-to-top').waitFor({ state: 'visible' })
        deps.assert(await notes.evaluate((node) => node === document.activeElement), '输入框保留焦点时仍可发现回顶入口')
        deps.assert(await assertMobileBackToTop(page, body, { screenshotPath: `${deps.outputDir}/mobile-back-top-form-4k.png`, keyboard: true }), '手机长表单支持回顶')
        deps.assert.equal(await notes.inputValue(), '回顶后保留的模拟备注')
        await page.emulateMedia({ reducedMotion: 'reduce' })
        deps.assert(await assertMobileBackToTop(page, body), '减少动态效果下仍可回顶')
        await page.evaluate(() => {
          const dialogs = new Set()
          const observer = new MutationObserver((records) => {
            for (const record of records) {
              for (const node of record.addedNodes) {
                if (!(node instanceof Element)) continue
                if (node.matches('.ant-modal-confirm')) dialogs.add(node)
                for (const dialog of node.querySelectorAll('.ant-modal-confirm')) dialogs.add(dialog)
              }
            }
          })
          observer.observe(document.body, { childList: true, subtree: true })
          window.__styleL1DiscardDialogs = { dialogs, observer }
        })
        const returnToTask = page.getByTestId('mobile-task-action-screen').getByRole('button', { name: '返回任务详情', exact: true })
        await returnToTask.click()
        await page.getByRole('button', { name: '继续编辑', exact: true }).click()
        await editor.waitFor()
        deps.assert.equal(await notes.inputValue(), '回顶后保留的模拟备注')
        await returnToTask.click()
        await page.getByRole('button', { name: '放弃修改', exact: true }).click()
        await page.getByTestId('mobile-task-detail-screen').waitFor()
        await page.waitForFunction(() => !Array.from(document.querySelectorAll('.ant-modal-confirm')).some((node) => node.getClientRects().length > 0))
        deps.assert.equal(await page.locator('.ant-modal-confirm:visible').count(), 0, '任务返回只确认一次，不重新打开丢弃对话框')
        await page.getByTestId('mobile-task-detail-screen').getByRole('button', { name: '返回任务列表', exact: true }).click()
        await page.getByTestId('mobile-role-bottom-nav').waitFor()
        deps.assert.equal(await page.evaluate(() => {
          const { dialogs, observer } = window.__styleL1DiscardDialogs
          observer.disconnect()
          delete window.__styleL1DiscardDialogs
          return dialogs.size
        }), 2, '继续编辑与放弃修改各触发一次确认，不增加额外确认')
        deps.assert.equal(new URL(page.url()).pathname, '/m/boss/tasks')
      },
    },
    {
      name: 'business-form-page-pending-attachment-recovery',
      path: '/erp/purchase/material-bom',
      auth: 'admin',
      effectiveSession: deps.customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const trigger = page.getByRole('button', { name: '新建 BOM' })
        await trigger.click()
        const editor = page.locator('.erp-business-form-page:not([hidden])')
        await editor.getByRole('status').getByText('尚未修改').waitFor()
        const attachmentInput = editor.locator(
          '.business-attachment-panel input[type="file"][accept*="application/pdf"]'
        )
        const file = {
          name: '未保存附件.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('整页编辑待上传附件测试'),
        }
        await attachmentInput.setInputFiles(file)
        await editor.getByText(file.name, { exact: true }).waitFor()
        deps.assert.equal(await editor.getAttribute('data-unsaved'), 'true')
        const inputHandle = await attachmentInput.elementHandle()
        const body = editor.locator('.erp-business-form-page__body')
        await body.evaluate((node) => { node.scrollTop = node.scrollHeight })
        const top = await body.evaluate((node) => node.scrollTop)
        for (const label of ['全屏编辑', '退出全屏']) {
          await editor.getByRole('button', { name: label, exact: true }).click()
          deps.assert.equal(await inputHandle.evaluate((node) => node.isConnected), true)
          await editor.getByText(file.name, { exact: true }).waitFor()
          deps.assert.equal(await editor.getAttribute('data-unsaved'), 'true')
        }
        deps.assert.equal(await body.evaluate((node) => node.scrollTop), top, 'returning restores the scroll position clipped by fullscreen')
        await editor
          .getByRole('button', { name: '返回列表', exact: true })
          .click()
        await page
          .getByRole('button', { name: '继续编辑', exact: true })
          .click()
        await editor.getByText(file.name, { exact: true }).waitFor()
        await editor
          .getByRole('button', { name: '移除待上传附件', exact: true })
          .click()
        await editor.getByRole('status').getByText('尚未修改').waitFor()
        await attachmentInput.setInputFiles(file)
        await editor.getByText(file.name, { exact: true }).waitFor()
        await editor
          .getByRole('button', { name: '返回列表', exact: true })
          .click()
        await page
          .getByRole('button', { name: '放弃修改', exact: true })
          .click()
        await editor.waitFor({ state: 'hidden' })
        await trigger.click()
        await editor.getByRole('status').getByText('尚未修改').waitFor()
        deps.assert.equal(
          await editor.getByText(file.name, { exact: true }).count(),
          0
        )
        await editor
          .getByRole('button', { name: '返回列表', exact: true })
          .click()
        await editor.waitFor({ state: 'hidden' })
      },
    },
    {
      name: 'business-form-page-navigation-recovery',
      path: '/erp/master/materials',
      auth: 'admin',
      effectiveSession: deps.customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const openModule = async (label) => (await findVisibleBusinessPage(page, label)).click()
        await openModule('物料清单（BOM）')
        await page.getByRole('button', { name: '新建 BOM' }).click()
        const editor = page.locator('.erp-business-form-page:not([hidden])')
        await assertBusinessFormPage(page, editor)
        await page.waitForFunction(() => document.querySelector('.erp-business-form-page:not([hidden])')?.getAttribute('aria-busy') === 'false')
        await editor.locator('textarea').fill('导航保护测试')
        await editor.getByRole('button', { name: '返回列表', exact: true }).click()
        await page
          .getByRole('button', { name: '继续编辑', exact: true })
          .click()
        await page.locator('.erp-admin-sider .erp-admin-menu').getByRole('menuitem', { name: '基础资料', exact: true }).click()
        await page
          .getByRole('button', { name: '继续编辑', exact: true })
          .click()
        deps.assert.equal(
          await editor.locator('textarea').inputValue(),
          '导航保护测试'
        )
        const back = page.goBack().catch(() => null)
        await page
          .getByRole('button', { name: '继续编辑', exact: true })
          .click()
        await back
        await editor.waitFor()
        deps.assert.ok(page.url().endsWith('/erp/purchase/material-bom'))
        const leave = page.goBack().catch(() => null)
        await page
          .getByRole('button', { name: '放弃修改', exact: true })
          .click()
        await leave
        await page
          .locator('.erp-business-module-tabs')
          .getByRole('tab', { name: '材料档案', exact: true, selected: true })
          .waitFor()
        await openModule('物料清单（BOM）')
        await page.getByRole('button', { name: '新建 BOM' }).click()
        await page.waitForFunction(() => document.querySelector('.erp-business-form-page:not([hidden])')?.getAttribute('aria-busy') === 'false')
        await editor.locator('textarea').fill('返回放弃测试')
        await editor.getByRole('button', { name: '返回列表', exact: true }).click()
        await page
          .getByRole('button', { name: '放弃修改', exact: true })
          .click()
        await editor.waitFor({ state: 'hidden' })
        await page.getByRole('button', { name: '刷新当前页', exact: true }).click()
        await page
          .locator('.erp-business-module-tabs')
          .getByRole('tab', { name: '物料清单（BOM）', exact: true, selected: true })
          .waitFor()
      },
    },
  ]
}
