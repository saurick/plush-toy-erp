import { readFile, writeFile } from 'node:fs/promises'
import { workflowOrderScopeFixture } from '../test/workflowOrderScopeFixture.mjs'
import { createMobileTaskHandlingCoverageScenarios } from './mobileTaskHandlingCoverageScenarios.mjs'
import { assertSeparateCards } from './mobileCardFooterScenarios.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { stylePaginatedRpcData } from './rpcMockResult.mjs'
import { assertInlineTaskFactsLayout, assertTaskFactsSourceNumber } from './businessRecordDetailsAssertions.mjs'
import { createWorkflowSourceTaskFixture } from './workflowSourceTaskFixtures.mjs'
import { openTaskData, returnFromTaskData } from './taskInformationActions.mjs'
import { assertTaskEventTrailMarkers } from './taskEventTrailAssertions.mjs'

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

  const factsScenarios = cases.flatMap(({ base, historical }) => [false, true].map((mobile) => {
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
      ? {
          id: task.source_id,
          shipment_no: task.source_no,
          status: historical ? 'SHIPPED' : 'DRAFT',
          version: 1,
          finance_release_status: historical ? 'APPROVED' : 'PENDING',
          finance_release_version: 1,
          sales_order_id: 1,
          customer_id: 1,
          customer_snapshot: '模拟客户',
          currency: 'CNY',
          planned_ship_at: 1793116800,
          total_net_weight_g: null,
          items: shipmentProducts.map((entry, index) => ({
            id: 11 + index,
            shipment_id: task.source_id,
            sales_order_item_id: index + 1,
            product_id: entry.product_id,
            product_name_snapshot: entry.name,
            product_code_snapshot: entry.code,
            product_sku_id: index + 1,
            sku_code: `SHIP-SKU-${index + 1}`,
            warehouse_id: 1,
            unit_id: 1,
            lot_id: 1,
            quantity: '10',
          })),
        }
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
          const photos = new Map([
            [product.image_attachment_id, new URL('../../../scripts/qa/fixtures/plush-products/cloud_bear.jpg', import.meta.url)],
            [extraProduct.image_attachment_id, new URL('../../../scripts/qa/fixtures/plush-products/bell_deer.jpg', import.meta.url)],
          ])
          const attachments = shipmentProducts.map((entry) => ({ id: entry.image_attachment_id, owner_type: 'product', owner_id: entry.product_id, attachment_type: 'product_image', slot_key: 'primary', mime_type: 'image/jpeg' }))
          await page.route('**/rpc/attachment', async (route) => {
            const { id, method, params } = route.request().postDataJSON()
            let data
            if (hasProductGallery && method === 'list_document_product_previews' && params.source_type === source) {
              productSummaryReads++
              data = { previews: params.document_ids.map((document_id) => ({ document_id, product_count: 1, product_id: product.product_id, product_name: product.name, product_code: order ? 'MASTER-STYLE-7' : product.code, style_no: product.style_no, customer_style_no: customerStyle })) }
            } else if (method === 'list_attachments' && params.owner_type === 'product' && attachments.some((attachment) => attachment.owner_id === params.owner_id)) {
              data = { attachments: attachments.filter((attachment) => attachment.owner_id === params.owner_id) }
            } else if (method === 'download_attachment' && attachments.some((attachment) => attachment.id === params.id)) {
              data = { attachment: { ...attachments.find((attachment) => attachment.id === params.id), content_base64: (await readFile(photos.get(params.id))).toString('base64') } }
            } else return route.fallback()
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
          })
        }
        if (order) {
          await page.route('**/rpc/sales_order', async (route) => {
            const { id, method, params = {} } = route.request().postDataJSON()
            if (!['get_sales_order', 'list_sales_orders'].includes(method)) return route.fallback()
            const data = method === 'get_sales_order'
              ? { sales_order: order }
              : stylePaginatedRpcData([order], 'sales_orders', params)
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
          })
        }
        if (productionOrder) {
          await page.route('**/rpc/production_order', async (route) => {
            const { id, method, params = {} } = route.request().postDataJSON()
            if (!['get_production_order', 'list_production_orders'].includes(method)) return route.fallback()
            const data = method === 'get_production_order'
              ? {
                  production_order: productionOrder,
                  production_order_items: [{
                    id: 7101,
                    production_order_id: productionOrder.id,
                    line_no: 1,
                    product_id: product.product_id,
                    unit_id: 1,
                    planned_quantity: '20',
                    route_code: 'PLUSH_SEW_HAND_V1',
                    customer_inspection_required: false,
                  }],
                  production_material_requirements: [],
                  material_requirements_state: 'NOT_REQUIRED',
                }
              : stylePaginatedRpcData([productionOrder], 'production_orders', params)
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
          })
        }
        if (shipment) {
          await page.route('**/rpc/operational_fact', async (route) => {
            const { id, method, params = {} } = route.request().postDataJSON()
            if (!['get_shipment', 'list_shipments'].includes(method)) return route.fallback()
            const data = method === 'get_shipment'
              ? { shipment }
              : stylePaginatedRpcData([shipment], 'shipments', params)
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
          })
        }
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
        await returnFromTaskData(page)
        await page.getByText('任务已创建', { exact: true }).first().waitFor()
        await openTaskData(page)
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
        await business.scrollIntoViewIfNeeded()
        assert.equal(await business.getByRole('heading', { name: '业务资料', exact: true }).count(), await business.evaluate((node) => node.classList.contains('workflow-task-information__workspace')) ? 0 : 1)
        assert.equal(await page.getByRole('dialog').filter({ visible: true }).count(), mobile ? 0 : 1)
        await returnFromTaskData(page)
        const steps = page.getByRole('tablist', { name: '任务处理步骤', exact: true })
        await steps.getByRole('tab').nth(1).click()
        await steps.getByRole('tab').nth(0).click()
        await openTaskData(page)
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
  const scheduling = factsScenarios.filter(({ name }) => name.startsWith('task-business-facts-production_order-'))
  return [...factsScenarios, ...scheduling.map((base) => taskProgressChecklist(base, deps))]
}

function taskProgressChecklist(base, { assert, path, outputDir, assertNoHorizontalOverflow }) {
  const mobile = base.path.startsWith('/m/')
  const name = `task-progress-checklist-${mobile ? 'mobile' : 'desktop'}`
  const task = {
    ...base.workflowTaskFixtures[0],
    task_no: 'RW20261128-0142',
    source_no: 'SC-20261128-0042',
    created_at: 1795843740,
    version: 5,
    discovery: { stage_key: 'production_schedule', assignee_name: '' },
  }
  const product = { ...task.display_context.items[0], name: '云朵小熊', code: 'YS-261229V10', style_no: 'YS-261229V10' }
  task.display_context = { available: true, source_no: task.source_no, items: [product] }
  const pending = [
    ['成品入库', 'warehouse', '周明', 'finished_inbound'],
    ['成品检验', 'quality', '林晓', 'finished_quality'],
    ['包装确认', 'warehouse', '周明', 'packaging'],
  ]
  const history = ['确认生产资料', '核对裁剪用料', '核对裁床领料', '核对裁剪数量', '复核裁片数量', '确认裁片检验记录', '核对车缝用料', '核对车缝数量', '核对空壳质检记录', '核对手工数量', '复核生产记录']
  const results = { 核对手工数量: 'rejected', 核对车缝数量: 'withdrawn' }
  const entries = [...pending, ...history.map((label) => [label, 'production', '陈静', 'sewing_execute'])].map(
    ([task_name, owner_role_key, assignee_name, stage_key], i) => ({
      id: 91000 + i,
      task_name,
      task_status_key: i < pending.length ? 'ready' : results[task_name] || 'done',
      completed_at: i <= pending.length ? null : task.created_at + i * 3600,
      source_type: task.source_type,
      source_no: task.source_no,
      owner_role_key,
      discovery: { stage_key, assignee_name },
    })
  )
  return {
    ...base,
    name,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1920, height: 1080 },
    deviceScaleFactor: mobile ? 3 : 2,
    themeMode: 'light',
    adminProfile: { ...base.adminProfile, erp_preferences: { appearance: { accent: 'mauve' } } },
    workflowTaskFixtures: [task, ...Array.from({ length: 5 }, (_, idx) => {
      const number = `SC-20261128-00${43 + idx}`
      return {
        ...task,
        id: task.id + idx + 100,
        task_name: ['确认加工回货入库', '确认加工回货入库', '确认生产资料', '安排打样', '核对发货计划'][idx],
        source_id: task.source_id + idx + 100,
        source_no: number,
        task_no: `RW20261128-0${143 + idx}`,
        task_code: `STYLE-WC-${idx}`,
        created_at: task.created_at - 60 * (idx + 1),
        display_context: { ...task.display_context, source_no: number },
      }
    })],
    beforeNavigate: async (page) => {
      await base.beforeNavigate(page)
      const content = (await readFile(new URL('../../../scripts/qa/fixtures/plush-products/cloud_bear.jpg', import.meta.url))).toString('base64')
      await page.route('**/rpc/*', async (route) => {
        const { id, method, params } = route.request().postDataJSON()
        const reply = (data) => route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: 'OK', data } } })
        if (method === 'list_sales_order_summary' && mobile) {
          return reply({ items: [
            { id: 101, order_no: 'SO-20261128-0042', product_id: product.product_id, product_image_attachment_id: product.image_attachment_id, requested_product_name: '云朵小熊', ordered_quantity: '800', unit_name: '只', customer_name: '模拟客户', lifecycle_status: 'active' },
            { id: 102, order_no: 'SO-20261128-0043', requested_product_name: '森林朋友系列', ordered_quantity: '500', unit_name: '只', customer_name: '模拟客户', lifecycle_status: 'active' },
          ],
          total: 2 })
        }
        if (method === 'download_attachment' && params.id === product.image_attachment_id) {
          return reply({ attachment: { id: params.id, owner_type: 'product', owner_id: product.product_id, attachment_type: 'product_image', slot_key: 'primary', mime_type: 'image/jpeg', content_base64: content } })
        }
        if (method === 'get_production_order') {
          return reply({
            production_order: { id: task.source_id, order_no: task.source_no, status: 'RELEASED', version: 1, item_count: 1, planned_start_at: 1797004800, planned_end_at: 1797264000 },
            production_order_items: [{ id: 7101, production_order_id: task.source_id, line_no: 1, product_id: product.product_id, unit_id: 1, unit_name_snapshot: '只', planned_quantity: '800', route_code: 'PLUSH_SEW_HAND_V1', customer_inspection_required: false }],
            production_material_requirements: [],
            material_requirements_state: 'NOT_REQUIRED',
          })
        }
        if (method === 'list_task_events' && params.task_id === task.id) {
          const events = [
            { event_type: 'created', to_status_key: 'ready' },
            { event_type: 'urge_role', actor_role_key: 'sales', actor_display_name: '林佳', reason: '请核对本批交期。' },
            { event_type: 'status_changed', from_status_key: 'ready', to_status_key: 'blocked', actor_role_key: 'pmc', actor_display_name: '李华', reason: '白色短毛绒库存不足，等待补料。' },
            { event_type: 'payload_refreshed', from_status_key: 'blocked', to_status_key: 'blocked' },
            { event_type: 'status_changed', from_status_key: 'blocked', to_status_key: 'ready', actor_role_key: 'pmc', actor_display_name: '李华', reason: '材料已到齐，可以继续排产。' },
          ]
          const items = events.map((event, i) => ({
            ...event, task_id: task.id, task, id: 92101 + i, task_version: i + 1, created_at: task.created_at + i * 1800,
          })).reverse()
          return reply({ items, truncated: false })
        }
        if (method === 'get_task_handling_chain') {
          const source = { key: `production:${task.source_id}`, kind: 'production_order', no: task.source_no }
          return reply(params.view === 'order'
            ? { items: [task, ...entries], truncated: false, sources: [source], source_key: source.key }
            : { items: [task, entries[0]], truncated: false })
        }
        return route.fallback()
      })
    },
    verify: async (page) => {
      if (mobile) {
        await page.getByTestId('mobile-role-nav-workbench').click()
        const home = page.getByRole('region', { name: '业务汇总', exact: true })
        await home.getByRole('button', { name: '查看安排生产订单详情', exact: true }).waitFor()
        if (!base.effectiveSession.pages?.includes('global-dashboard')) {
          assert.equal(await home.getByRole('region', { name: '业务汇总明细' }).count(), 0)
        }
        await waitForFiniteAnimations(page)
        await assertSeparateCards(home.locator('.mobile-task-list-row'), assert)
        const summary = home.getByRole('region', { name: '业务汇总明细' })
        if (await summary.count()) {
          await summary.getByText('森林朋友系列', { exact: true }).waitFor({ timeout: 5000 })
          await assertSeparateCards(summary.locator('.mobile-task-workbench__card'), assert)
        }
        await page.screenshot({ path: path.join(outputDir, 'mobile-workbench.png') })
        await page.setViewportSize({ width: 320, height: 720 })
        await assertSeparateCards(home.locator('.mobile-task-list-row'), assert)
        await assertNoHorizontalOverflow(page, 'mobile-workbench-320')
        await page.screenshot({ path: path.join(outputDir, 'mobile-workbench-320.png'), animations: 'disabled' })
        await page.setViewportSize({ width: 390, height: 844 })
        assert.equal(await home.getByRole('button', { name: '全部任务', exact: true }).count(), 0)
        await page.getByTestId('mobile-role-nav-tasks').click()
      }
      await page.getByRole('button', { name: '查看安排生产订单详情', exact: true }).waitFor()
      await waitForFiniteAnimations(page)
      if (mobile) {
        await assertSeparateCards(page.locator('.mobile-task-list-row:visible'), assert)
        const visibleRows = await page.locator('.mobile-task-list-row:visible').evaluateAll((rows) => {
          const end = document.querySelector('.mobile-role-bottom-nav').getBoundingClientRect().top
          return rows.filter((row) => row.getBoundingClientRect().bottom <= end).length
        })
        assert.equal(visibleRows, 6, '390 × 844 的六条常规任务首屏可完整查阅')
      }
      await page.screenshot({ path: path.join(outputDir, `${name}-list.png`) })
      await page.getByRole('button', { name: '查看安排生产订单详情', exact: true }).click()
      const info = page.locator('.workflow-task-information:visible')
      await info.getByText('800 只', { exact: true }).waitFor()
      assert.equal(await info.locator('.workflow-task-info-card__badges').innerText(), '待办理')
      await info.locator('.workflow-task-info-card__identity img').first().waitFor()
      assert.equal((await info.innerText()).split(task.source_no).length, 2, '单号只在概况显示一次')
      const openRelated = () => page.getByRole('tab', { name: '同单关联', exact: true }).click()
      await openRelated()
      const progress = info.getByRole('region', { name: '相关工作', exact: true })
      await progress.getByRole('tab', { name: '待办 3', exact: true }).waitFor()
      assert.equal(await progress.locator('[data-task-row]').count(), 3)
      assert.match(await progress.innerText(), /待办\s*3[\s\S]*已处理\s*11/u)
      await page.screenshot({ path: path.join(outputDir, `${name}-compact.png`), animations: 'disabled' })
      const pendingTab = progress.getByRole('tab', { name: '待办 3', exact: true })
      const historyTab = progress.getByRole('tab', { name: '已处理 11', exact: true })
      await pendingTab.waitFor()
      await waitForFiniteAnimations(page)
      assert.equal(await pendingTab.getAttribute('aria-selected'), 'true')
      assert.equal(await progress.locator('[data-task-row]').count(), 3)
      assert.equal(await progress.locator(`[data-task-row="${task.id}"]`).count(), 0)
      assert.equal(await progress.getByRole('tab', { name: '受阻 0' }).count(), 1)
      await info.getByRole('region', { name: '本次流程', exact: true }).getByText('未关联正式流程', { exact: true }).waitFor()
      assert.equal(await info.getByRole('region', { name: '业务资料', exact: true }).count(), 0)
      assert.match(await progress.innerText(), /待办\s*3[\s\S]*成品入库[\s\S]*成品检验[\s\S]*包装确认/u)
      await assertNoHorizontalOverflow(page, name)
      const capture = async (suffix) => {
        await waitForFiniteAnimations(page)
        await page.screenshot({ path: path.join(outputDir, `${name + suffix}.png`), animations: 'disabled' })
      }
      await capture('-overview')
      if (mobile) {
        const bounds = await progress.evaluate((node) => {
          const last = node.querySelector('[data-task-row]:last-child').getBoundingClientRect()
          const area = node.closest('.mobile-role-tasks-page__detail-main').getBoundingClientRect()
          return { bottom: last.bottom, limit: area.bottom }
        })
        assert.ok(bounds.bottom <= bounds.limit + 1, JSON.stringify(bounds))
      }
      if (!mobile) await page.locator('.app-panel-frame:visible').screenshot({ path: path.join(outputDir, `${name}-drawer.png`) })
      await returnFromTaskData(page)
      const trail = info.getByTestId('workflow-task-event-trail')
      await trail.locator('.workflow-task-event-trail__body').first().waitFor()
      const rows = trail.locator('.workflow-task-event-trail__item')
      await rows.nth(4).waitFor()
      await assertTaskEventTrailMarkers(trail, name)
      assert.equal(await rows.locator('.workflow-task-event-trail__meta-time').count(), 5, '每条记录只显示一次办理人和时间')
      assert.deepEqual(await rows.evaluateAll((nodes) => nodes.map((node) => node.querySelector('[data-event-marker]').dataset.eventMarker)), ['resume', 'dot', 'blocked', 'remind', 'created'])
      assert.equal(await trail.locator('.workflow-task-event-trail__transition').count(), 0)
      await trail.evaluate((node) => node.scrollIntoView({ block: 'start', behavior: 'instant' }))
      await page.mouse.move(1, 1)
      await waitForFiniteAnimations(page)
      const metrics = await rows.evaluateAll((nodes) => nodes.map((node) => {
        const time = node.querySelector('.workflow-task-event-trail__meta-time')
        const marker = node.querySelector('.workflow-task-event-trail__marker')
        const button = node.querySelector('.workflow-task-event-trail__audit-trigger')
        return { height: node.offsetHeight, timeLines: time.getClientRects().length, marker: getComputedStyle(marker).width, button: button.offsetHeight, overflow: node.scrollWidth - node.clientWidth }
      }))
      await writeFile(path.join(outputDir, `${name}-events.json`), JSON.stringify(metrics))
      assert.ok(metrics.every((item) => item.overflow <= 1 && item.timeLines === 1 && item.button >= (mobile ? 44 : 32)), JSON.stringify(metrics))
      const verifyLastAction = async () => {
        const scroller = page.getByTestId('mobile-task-detail-screen').locator('main')
        await scroller.evaluate((el) => { el.scrollTop = el.scrollHeight })
        await waitForFiniteAnimations(page)
        const button = rows.last().getByRole('button', { name: '查看任务已创建记录详情' })
        const floating = page.getByTestId('mobile-back-to-top').filter({ visible: true })
        if (await floating.count()) {
          const { y, height } = await button.boundingBox()
          assert.ok(y + height <= (await floating.boundingBox()).y, '末条详情避开回到顶部按钮')
        }
        await button.click({ trial: true })
        await page.mouse.move(1, 1)
      }
      if (mobile) {
        await verifyLastAction()
        await capture('-events')
      } else await page.locator('.app-panel-frame:visible').screenshot({ path: path.join(outputDir, `${name}-events.png`) })
      const detail = rows.first().getByRole('button', { name: /记录详情/u })
      await detail.press('Enter')
      const audit = page.locator('.workflow-task-event-trail__audit:visible')
      await audit.getByText('已阻塞 → 待处理', { exact: true }).waitFor()
      const exactTime = await page.evaluate((seconds) => new Date(seconds * 1000).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }), task.created_at + 7200)
      assert.ok((await audit.innerText()).includes(exactTime))
      await detail.press('Escape')
      await audit.waitFor({ state: 'hidden' })
      assert.ok(await detail.evaluate((node) => node === document.activeElement))
      await openRelated()
      await historyTab.click()
      const historyRows = progress.locator('[data-task-row]')
      assert.equal(await historyRows.count(), 11)
      const statusIcons = await historyRows.evaluateAll((nodes) => nodes.slice(0, 4).map((row) => row.querySelector('.workflow-task-progress-tree__status svg')?.dataset.icon))
      assert.deepEqual(statusIcons, ['check', 'rollback', 'check', 'undo'], '完成、退回和撤回按记录的结果区分')
      if (mobile) {
        assert.ok(await historyRows.evaluateAll((nodes) => nodes.every((node) => {
          const title = node.querySelector('.workflow-task-progress-tree__name > span')
          const status = node.querySelector('.workflow-task-progress-tree__status')
          return status.getBoundingClientRect().top >= title.getBoundingClientRect().bottom - 1
        })), '手机已处理清单中的状态均在标题下方对齐')
      }
      assert.match(await historyRows.first().innerText(), /复核生产记录/u)
      assert.match(await historyRows.last().innerText(), /结束时间未记录/u)
      await openTaskData(page)
      assert.equal(await info.getByRole('region', { name: '本次流程', exact: true }).count(), 0)
      await info.getByText(task.task_no, { exact: true }).waitFor()
      await capture('-data')
      await openRelated()
      await historyTab.waitFor()
      assert.equal(await historyTab.getAttribute('aria-selected'), 'true')
      const showProgress = async (suffix) => {
        await page.mouse.move(2, 2)
        await progress.evaluate((node) => node.scrollIntoView({ block: 'start', behavior: 'instant' }))
        await capture(suffix)
        await assertNoHorizontalOverflow(page, name + suffix)
      }
      await historyRows.last().scrollIntoViewIfNeeded()
      await showProgress('-history')
      await pendingTab.click()
      const peer = progress.locator('[data-task-row="91000"]')
      const url = page.url()
      const depth = await page.evaluate(() => window.history.length)
      await peer.click()
      await waitForFiniteAnimations(page)
      assert.equal(await peer.locator('.workflow-task-progress-tree__detail').isVisible(), true)
      assert.match(await peer.innerText(), /直接关联 · 同属所选单据/u)
      assert.equal(page.url(), url)
      assert.equal(await page.evaluate(() => window.history.length), depth)
      assert.equal(await progress.locator('[data-related="true"][data-in-order="true"]').count(), 1)
      await showProgress('-relation')
      await peer.click()
      assert.equal(await peer.locator('.workflow-task-progress-tree__detail').isVisible(), true)
      assert.equal(await pendingTab.getAttribute('aria-selected'), 'true')
      if (mobile) {
        await page.setViewportSize({ width: 320, height: 680 })
        await waitForFiniteAnimations(page)
        assert.equal(await progress.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true)
        await returnFromTaskData(page)
        await trail.evaluate((node) => node.scrollIntoView({ block: 'end', behavior: 'instant' }))
        await waitForFiniteAnimations(page)
        await verifyLastAction()
        await assertTaskEventTrailMarkers(trail, `${name}-320`)
        assert.ok(await trail.evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
        await capture('-events-320')
      }
    },
  }
}
