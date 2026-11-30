import { workflowOrderScopeFixture } from '../test/workflowOrderScopeFixture.mjs'
import { readFile, writeFile } from 'node:fs/promises'
import { createMobileTaskHandlingCoverageScenarios } from './mobileTaskHandlingCoverageScenarios.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { stylePaginatedRpcData } from './rpcMockResult.mjs'
import { assertInlineTaskFactsLayout, assertTaskFactsSourceNumber } from './businessRecordDetailsAssertions.mjs'
import { createWorkflowSourceTaskFixture } from './workflowSourceTaskFixtures.mjs'

async function verifyProductPreview(page, preview) {
  const stage = page.locator('.erp-business-image-preview__stage')
  await preview.waitFor()
  const trigger = await preview.elementHandle()
  await preview.click()
  await stage.locator('img').waitFor()
  await page.getByRole('button', { name: '关闭图片预览', exact: true }).click()
  await stage.waitFor({ state: 'detached' })
  await page.waitForFunction((button) => document.activeElement === button, trigger, { timeout: 4000 })
}

export function createTaskBusinessFactsScenarios(deps) {
  const { assert, path, outputDir, assertNoHorizontalOverflow } = deps
  const sources = createMobileTaskHandlingCoverageScenarios(deps)
    .filter((scenario) => ['mobile-task-handling-sales', 'mobile-task-handling-purchase', 'mobile-task-handling-outsourcing', 'mobile-task-handling-production', 'mobile-task-handling-shipment'].includes(scenario.name))
  const cases = sources.flatMap((base) => base.workflowTaskFixtures[0].source_type === 'shipment'
    ? [{ base, historical: false }, { base, historical: true }]
    : [{ base, historical: false }])

  return cases.flatMap(({ base, historical }) => [false, true].map((mobile) => {
    const original = base.workflowTaskFixtures[0]
    const source = original.source_type
    const task = source === 'production_order'
      ? createWorkflowSourceTaskFixture({ taskGroup: 'production_scheduling', taskID: original.id, sourceID: original.source_id, sourceNo: original.source_no, taskName: '安排生产订单' })
      : { ...original, task_status_key: historical ? 'done' : 'ready', completed_at: historical ? original.completed_at : null }
    const product = { kind: 'product', product_id: 7, name: '模拟业务资料小熊', code: 'P-STYLE-7', style_no: 'STYLE-7', image_attachment_id: 8801 }
    const extraProduct = { product_id: 253, name: '补充出货小鹿', code: 'SHIP-EXTRA', image_attachment_id: 8802 }
    const name = `task-business-facts-${source}${source === 'shipment' ? historical ? '-history' : '-missing' : ''}-${mobile ? 'mobile-dark' : 'desktop-light'}`
    const order = source === 'sales_order'
      ? { id: task.source_id, order_no: task.source_no, customer_id: 1, customer_snapshot: { name: '模拟客户' }, currency: 'CNY', lifecycle_status: 'draft', version: 1, order_total: null, tax_mode: null, freight_terms: null, quoted_freight_amount: null, note: null, contact_snapshot: {} }
      : null
    const productionOrder = source === 'production_order'
      ? { id: task.source_id, order_no: task.source_no, status: 'RELEASED', version: 1, item_count: 1, note: '按订单办理。' }
      : null
    const shipmentProducts = source === 'shipment' && !historical ? [product, extraProduct] : [product]
    const shipment = source === 'shipment'
      ? { id: task.source_id, shipment_no: task.source_no, status: historical ? 'SHIPPED' : 'DRAFT', version: 1, finance_release_status: historical ? 'APPROVED' : 'PENDING', finance_release_version: 1, sales_order_id: 1, customer_id: 1, customer_snapshot: '模拟客户', currency: 'CNY', planned_ship_at: 1793116800, total_net_weight_g: null, items: shipmentProducts.map((entry, index) => ({
          id: 11 + index, shipment_id: task.source_id, sales_order_item_id: index + 1, product_id: entry.product_id,
          product_name_snapshot: entry.name, product_code_snapshot: entry.code, product_sku_id: index + 1,
          sku_code: `SHIP-SKU-${index + 1}`, warehouse_id: 1, unit_id: 1, lot_id: 1, quantity: '10',
        })) }
      : null
    const customerStyle = source === 'outsourcing_order' ? 'OUT-CUSTOM-7' : ''
    const hasProductGallery = Boolean(order || productionOrder || customerStyle)
    if (hasProductGallery || shipment) task.display_context = { available: true, source_no: task.source_no, items: [product] }
    let productSummaryReads = 0

    return {
      ...base,
      name,
      path: mobile ? '/m/all/tasks' : `/erp/task-board${historical ? '?lane=finished' : ''}`,
      themeMode: mobile ? 'dark' : 'light',
      viewport: mobile ? { width: 320, height: 568 } : { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      workflowTaskFixtures: [task],
      beforeNavigate: async (page) => {
        productSummaryReads = 0
        await base.beforeNavigate(page)
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          let data
          if (method === 'list_task_events') data = { items: [{ id: task.id * 10, task_id: task.id, task, event_type: 'created', created_at: task.created_at, task_version: task.version }], truncated: false }
          else if (method === 'get_task_handling_chain') data = { items: [task], truncated: false, ...(params.view === 'order' ? workflowOrderScopeFixture() : {}) }
          else return route.fallback()
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
        })
        if (hasProductGallery || shipment) {
          const png = (await readFile(new URL('../../../scripts/qa/fixtures/manual-acceptance-image.png', import.meta.url))).toString('base64')
          const attachments = shipmentProducts.map((entry) => ({ id: entry.image_attachment_id, owner_type: 'product', owner_id: entry.product_id, attachment_type: 'product_image', slot_key: 'primary', mime_type: 'image/png' }))
          await page.route('**/rpc/attachment', async (route) => {
            const { id, method, params } = route.request().postDataJSON()
            let data
            if (hasProductGallery && method === 'list_document_product_previews' && params.source_type === source) {
              productSummaryReads++
              data = { previews: params.document_ids.map((document_id) => ({ document_id, product_count: 1, product_id: product.product_id, product_name: product.name, product_code: order ? 'MASTER-STYLE-7' : product.code, style_no: product.style_no, customer_style_no: customerStyle })) }
            } else if (method === 'list_attachments' && params.owner_type === 'product' && attachments.some((attachment) => attachment.owner_id === params.owner_id)) {
              data = { attachments: attachments.filter((attachment) => attachment.owner_id === params.owner_id) }
            } else if (method === 'download_attachment' && attachments.some((attachment) => attachment.id === params.id)) {
              data = { attachment: { ...attachments.find((attachment) => attachment.id === params.id), content_base64: png } }
            } else return route.fallback()
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
          })
        }
        if (order) await page.route('**/rpc/sales_order', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (!['get_sales_order', 'list_sales_orders'].includes(method)) return route.fallback()
          const data = method === 'get_sales_order'
            ? { sales_order: order }
            : stylePaginatedRpcData([order], 'sales_orders', params)
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
        })
        if (productionOrder) await page.route('**/rpc/production_order', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (!['get_production_order', 'list_production_orders'].includes(method)) return route.fallback()
          const data = method === 'get_production_order'
            ? {
                production_order: productionOrder,
                production_order_items: [{
                  id: 7101, production_order_id: productionOrder.id, line_no: 1, product_id: product.product_id,
                  unit_id: 1, planned_quantity: '20', route_code: 'PLUSH_SEW_HAND_V1', customer_inspection_required: false,
                }],
                production_material_requirements: [],
                material_requirements_state: 'NOT_REQUIRED',
              }
            : stylePaginatedRpcData([productionOrder], 'production_orders', params)
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
        })
        if (shipment) await page.route('**/rpc/operational_fact', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (!['get_shipment', 'list_shipments'].includes(method)) return route.fallback()
          const data = method === 'get_shipment'
            ? { shipment }
            : stylePaginatedRpcData([shipment], 'shipments', params)
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
        })
      },
      verify: async (page) => {
        const mutations = []
        page.on('request', (request) => {
          if (!request.url().includes('/rpc/')) return
          const method = request.postDataJSON()?.method || ''
          if (/^(?:save_|create_|update_|delete_|submit_|complete_|execute_|post_|start_|confirm_|cancel_|reject_|resume_|block_|urge_|reassign_)/u.test(method)) mutations.push(method)
        })
        if (mobile) {
          await page.getByTestId('mobile-role-nav-tasks').click()
          if (historical) await page.getByRole('tab', { name: /^已办(?:\s|$)/u }).click()
          const card = page.locator(`[data-mobile-task-id="${task.id}"]`)
          await card.waitFor()
          await clickTaskCardContent(card, card.getByText(task.task_name, { exact: true }))
        } else {
          await page.getByRole('button', { name: `查看${task.task_name}详情`, exact: true }).click()
        }
        await page.getByRole('tablist', { name: '任务处理步骤', exact: true }).getByRole('tab').nth(0).click()
        const information = page.getByTestId('workflow-task-business-information')
        const sourceCard = information.getByTestId('mobile-task-business-source')
        await waitForFiniteAnimations(page)
        const facts = sourceCard.locator('.mobile-task-facts').first()
        await facts.waitFor()
        if (hasProductGallery || shipment) {
          await facts.evaluate((element) => element.scrollIntoView({ block: 'end' }))
          if (customerStyle) {
            const supplement = facts.locator('.mobile-task-facts__product-details')
            await supplement.getByText('查看单据产品资料', { exact: true }).click()
            await supplement.getByText(`客户款号 ${customerStyle}`, { exact: true }).waitFor()
            assert.equal(await supplement.locator('.erp-product-gallery__trigger').count(), 0)
            assert.equal((await supplement.innerText()).includes(product.style_no), false)
          } else if (shipment && !historical) {
            await verifyProductPreview(page, facts.getByRole('button', { name: `查看${extraProduct.name}大图`, exact: true }))
          } else {
            await facts.locator('.mobile-task-facts__media').waitFor({ state: 'hidden' })
          }
          if (hasProductGallery) assert.ok(productSummaryReads > 0, 'the source product count is verified before hiding the repeated gallery')
          const previewName = `查看${product.name}大图`
          assert.equal(await information.getByRole('button', { name: previewName, exact: true }).count(), 0)
          const preview = page.getByRole('region', { name: '任务信息', exact: true }).getByRole('button', { name: previewName, exact: true })
          await verifyProductPreview(page, preview)
        }
        await assertTaskFactsSourceNumber(page, facts, assert, task.source_no)
        await page.getByText('任务已创建', { exact: true }).first().waitFor()
        assert.equal(await information.locator('[role="alert"]').count(), 0)
        assert.equal(await facts.locator('details').count(), customerStyle ? 1 : 0, 'only supplementary product information needs a disclosure')
        assert.equal((await facts.innerText()).includes('未填写信息'), false)
        const actions = await facts.locator('button').evaluateAll((buttons) => buttons.map((button) => ({ label: button.getAttribute('aria-label') || button.textContent, copy: button.classList.contains('erp-business-copy-button'), gallery: Boolean(button.closest('.erp-document-product-gallery, .erp-product-gallery, .erp-product-identity__picture, .erp-business-image-thumbnail')) })))
        assert.ok(actions.every((action) => action.copy || action.gallery), `source information preserves copy and picture actions without repeating task actions: ${JSON.stringify(actions)}`)
        if (order) {
          await facts.getByText('暂未生成', { exact: true }).waitFor()
          await facts.getByText('计税方式、运费条件尚未补齐。', { exact: true }).waitFor()
          assert.equal(await facts.locator('dd').filter({ hasText: 'CNY 0' }).count(), 0, 'a missing total is not rendered as zero')
          assert.equal((await facts.innerText()).includes('产品单价'), false, 'the UI does not invent a missing-price reason')
        }
        if (productionOrder) {
          assert.equal(await facts.getByText('已发布', { exact: true }).count(), 1)
          assert.equal(await facts.getByText(productionOrder.note, { exact: true }).count(), 1)
          assert.equal(await facts.getByText('单据产品资料', { exact: true }).filter({ visible: true }).count(), 0)
        }
        if (shipment) {
          const status = facts.locator('[data-missing-tone]')
          assert.equal(await status.innerText(), historical ? '未记录' : '待确认')
          assert.equal(await status.getAttribute('data-missing-tone'), historical ? 'neutral' : 'warning')
          if (mobile) {
            const lines = sourceCard.getByRole('region', { name: '出货明细', exact: true })
            assert.match(await lines.innerText(), /SHIP-SKU-1/u)
            assert.doesNotMatch(await lines.innerText(), /P-STYLE-7/u)
            assert.equal(await lines.locator('.erp-product-gallery__trigger').count(), 0)
          }
        }
        const layout = await assertInlineTaskFactsLayout(facts, assert)
        const geometry = await facts.evaluate((node) => {
          const grid = getComputedStyle(node.querySelector('.mobile-task-facts__grid'))
          return {
            grid: { display: grid.display, columns: grid.gridTemplateColumns, gap: grid.gap },
            statuses: [...node.querySelectorAll('.mobile-task-facts__status')].map((element) => {
              const style = getComputedStyle(element)
              let surface = element.parentElement
              while (surface && ['transparent', 'rgba(0, 0, 0, 0)'].includes(getComputedStyle(surface).backgroundColor)) surface = surface.parentElement
              return { text: element.textContent, tone: element.dataset.missingTone, tag: Boolean(element.closest('.ant-tag')), color: style.color, ownBackground: style.backgroundColor, background: surface ? getComputedStyle(surface).backgroundColor : '', fontSize: style.fontSize, fontWeight: style.fontWeight, radius: style.borderRadius, padding: style.padding, borderWidth: style.borderWidth, lineHeight: style.lineHeight }
            }),
            fields: [...node.querySelectorAll('dt')].map((element) => element.textContent),
            overflow: node.scrollWidth > node.clientWidth + 1,
          }
        })
        assert.equal(geometry.grid.display, 'grid')
        assert.equal(geometry.overflow, false)
        for (const status of geometry.statuses) {
          assert.equal(status.tag, false, 'missing information is plain text rather than a business-state tag')
          assert.ok(['transparent', 'rgba(0, 0, 0, 0)'].includes(status.ownBackground))
          assert.equal(status.borderWidth, '0px')
          assert.equal(status.radius, '0px')
          assert.equal(status.padding, '0px')
          const luminance = (color) => {
            const values = color.match(/[0-9.]+/gu).slice(0, 3).map(Number)
            const channels = color.startsWith('color(srgb') ? values : values.map((value) => value / 255)
            const linear = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
            return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
          }
          const values = [luminance(status.color), luminance(status.background)].sort((left, right) => left - right)
          status.contrast = (values[1] + 0.05) / (values[0] + 0.05)
          assert.ok(status.contrast >= 4.5, `${status.text}: status text must remain readable (${status.contrast.toFixed(2)})`)
          const shape = ({ fontSize, fontWeight, radius, padding, lineHeight }) => ({ fontSize, fontWeight, radius, padding, lineHeight })
          assert.deepEqual(shape(status), shape(geometry.statuses[0]), 'missing-value hints share one type scale')
        }
        const business = page.getByRole('region', { name: '业务资料', exact: true })
        await business.getByRole('heading', { name: '业务资料', exact: true }).scrollIntoViewIfNeeded()
        assert.equal(await page.getByRole('dialog').filter({ visible: true }).count(), mobile ? 0 : 1)
        const steps = page.getByRole('tablist', { name: '任务处理步骤', exact: true })
        await steps.getByRole('tab').nth(1).click()
        await steps.getByRole('tab').nth(0).click()
        await sourceCard.waitFor()
        if (order) await facts.getByText('暂未生成', { exact: true }).waitFor()
        assert.deepEqual(mutations, [], 'viewing and switching steps must not write business data')
        await assertNoHorizontalOverflow(page, name)
        const hints = facts.locator('.mobile-task-facts__status')
        if (await hints.count()) {
          const hint = hints.last()
          const field = hint.locator('..').locator('..')
          await field.scrollIntoViewIfNeeded()
          await waitForFiniteAnimations(page)
          const readable = await hint.evaluate((element) => {
            const rect = element.getBoundingClientRect()
            const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
            return rect.top >= 0 && rect.bottom <= innerHeight && Boolean(hit && element.contains(hit))
          })
          assert.equal(readable, true, 'status remains visible above sticky controls after scrolling')
          await field.screenshot({ path: path.join(outputDir, `${name}-status.png`) })
        } else await sourceCard.scrollIntoViewIfNeeded()
        await waitForFiniteAnimations(page)
        await writeFile(path.join(outputDir, `${name}.json`), JSON.stringify({ ...geometry, layout }, null, 2))
        await sourceCard.screenshot({ path: path.join(outputDir, `${name}-source.png`) })
        await page.screenshot({ path: path.join(outputDir, `${name}.png`) })
      },
    }
  }))
}
