import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { openDateFilter } from './dateFilterActions.mjs'
import { checkSiblingTabs, verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { progressTrackingScenario } from './progressTrackingScenario.mjs'
import { progressFixtureData } from './businessProgressFixtures.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertTaskCopy } from './taskCopyAssertions.mjs'
import { checkPageTabHierarchy } from './businessTableAssertions.mjs'

async function assertProgressPanel(drawer, assert, narrow) {
  const layout = await drawer.evaluate((panel) => {
    const host = panel.closest('.app-side-layout')
    const list = host.querySelector('.app-side-source')
    const body = panel.querySelector('.app-panel-body')
    const rect = panel.getBoundingClientRect()
    const content = body.getBoundingClientRect()
    return {
      mode: host.dataset.splitLayout,
      modal: panel.getAttribute('aria-modal'),
      mask: Boolean(host.querySelector('.ant-drawer-mask')),
      listAccessible: !list.inert && list.getBoundingClientRect().width > 0 && list.getBoundingClientRect().right <= rect.left,
      fits: rect.left >= 0 && rect.right <= innerWidth + 1 && rect.top >= 0 && rect.bottom <= innerHeight + 1,
      fixed: panel.querySelector('.app-panel-header').getBoundingClientRect().bottom <= content.top + 1 &&
        panel.querySelector('.app-panel-close').getBoundingClientRect().bottom <= content.top + 1 &&
        panel.querySelector('.erp-progress-detail-scroll').getBoundingClientRect().bottom <= content.bottom + 1,
      overflow: body.scrollWidth - body.clientWidth,
    }
  })
  assert.equal(layout.mode, narrow ? 'stack' : 'right')
  assert.equal(layout.modal, 'false')
  assert.equal(layout.mask, false)
  assert.equal(layout.listAccessible, !narrow)
  assert(layout.fits && layout.fixed && layout.overflow <= 1, JSON.stringify(layout))
}

async function verifyProgressMotion(page, assert, reduced) {
  const selector = '[aria-label="进度查看方式"]'
  const root = page.locator(selector)
  await root.getByRole('tab', { name: '订单交付', exact: true }).click()
  await root.getByRole('tab', { name: '订单交付', exact: true, selected: true }).waitFor()
  const index = await root.getByRole('tab').evaluateAll((tabs) => tabs.findIndex((tab) => tab.textContent.trim() === '生产进度'))
  assert(index >= 0, '内容导航包含目标页签')
  await verifyMobileNavigationMotion(page, assert, selector, index, reduced)
}

export function createBusinessProgressScenarios({
  assert,
  assertNoHorizontalOverflow,
  customerRuntimeEffectiveSession,
  outputDir,
}) {
  const make = (
    name,
    { dark = false, failed = false, restricted = false, narrow = false } = {}
  ) => {
    let failNext = failed
    const calls = []
    return {
      name,
      path: '/erp/business-dashboard?view=orders',
      auth: 'admin',
      themeMode: dark ? 'dark' : 'light',
      ...(['erp-business-dashboard-desktop', 'order-process-tracking-desktop'].includes(name) ? { adminProfile: { erp_preferences: { appearance: { accent: 'mauve' } } } } : {}),
      viewport: narrow
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 },
      deviceScaleFactor: narrow ? 3 : 3840 / 1440,
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: [
          'erp.business_dashboard.read',
          'sales_order.read',
          'sales_order_item.read',
          'purchase.order.read',
          'purchase.receipt.read',
          'field.procurement_commercial.read',
          'pmc.plan.read',
          'production.wip.read',
          'workflow.task.read',
          'product.read',
        ],
      },
      beforeNavigate: async (page) => {
        failNext = failed
        calls.length = 0
        const productImage = await readFile(new URL('../../../scripts/qa/fixtures/plush-products/cloud_bear.jpg', import.meta.url), 'base64')
        await page.route('**/rpc/attachment', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (!['list_product_image_references', 'download_attachment'].includes(method)) return route.fallback()
          const data = method === 'list_product_image_references' ? {
            images: (params.product_ids || []).map((productID) => ({ product_id: productID, image_attachment_id: productID === 9 ? 0 : 880000 + productID })),
          } : {
            attachment: { id: Number(params.id), owner_type: 'product', owner_id: Number(params.id) - 880000, mime_type: 'image/jpeg', content_base64: productImage },
          }
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: '', data } } })
        })
        const relatedTasks = () => {
          const sample = progressFixtureData({ id: 1, view: 'orders' }, { detail: true }).sections.tasks[0]
          return Array.from({ length: 22 }, (_, i) => ({
            ...sample,
            id: 100 + i,
            number: `TASK-${String(100 + i).padStart(4, '0')}`,
            label: i === 0 ? 'order_approval' : i === 1 ? '记录客户出货验货' : `复核第 ${i} 批来料检验`,
            role: i ? 'quality' : 'purchase',
            status: i === 0 ? 'blocked' : i === 1 ? 'ready' : 'done',
            note: i === 0 ? sample.note : '',
          }))
        }
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method !== 'get_task' || params.task_id !== 102) return route.fallback()
          calls.push({ method, params })
          const task = {
            id: params.task_id,
            version: 1,
            task_name: `核对指定任务 ${params.task_id}`,
            task_status_key: 'done',
            task_group: 'business_followup',
            task_no: `RW20261118-0${params.task_id}`,
            owner_role_key: 'purchase',
            source_type: 'sales_order',
            source_id: 1,
            source_no: 'SO-0001',
          }
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: 'OK', data: { task } } } })
        })
        await page.route('**/rpc/business', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method === 'list_progress_owner_options') {
            const names = restricted ? ['模拟业务员'] : ['模拟业务员', '已结束订单的业务员']
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: 'OK', data: { names } } } })
          }
          if (method === 'list_progress_tasks') {
            calls.push({ method, params })
            const rows = relatedTasks().filter((row) => (!params.owner_role_key || row.role === params.owner_role_key) &&
              (params.task_status === 'all' || (params.task_status === 'ended') === (row.status === 'done')))
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: '', data: { rows: rows.slice(params.offset, params.offset + params.limit), total: rows.length } } } })
          }
          if (!['list_progress', 'get_progress'].includes(method)) {
            return route.fallback()
          }
          calls.push({ method, params })
          if (params.keyword === '迟到响应') await delay(400)
          if (failNext) {
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                jsonrpc: '2.0',
                id,
                result: { code: 50000, message: '查询暂不可用' },
              }),
            })
          }
          const data = progressFixtureData(params, {
            restricted,
            detail: method === 'get_progress',
          })
          if (name === 'progress-fast-resize' && data.counts) {
            Object.assign(data.counts, { total: 305, overdue: 305, due_soon: 0, blocked: 9 })
          }
          if (!restricted) {
            const rows = data.rows || [data.row]
            for (const row of rows) {
              if (row.id === 5) Object.assign(row, { customer: '', product: '', sales_owner: '' })
              if (row.id === 2) {
                Object.assign(row, {
                  attention_task: 'engineering_data',
                  attention_task_id: 102,
                  attention_role: 'engineering',
                  open_tasks: 1,
                })
              }
            }
            if (data.sections?.materials && data.row.view === 'orders' && data.row.id === 2) {
              const base = data.sections.materials[0]
              data.row.material_total = 9
              data.row.material_pending = 1
              data.sections.materials = Array.from({ length: 9 }, (_, index) => ({
                ...base,
                id: index + 1,
                number: `MAT-${index + 1}`,
                label: `面料${index + 1}`,
                status: index ? 'ISSUED' : 'PENDING',
                quantity: '0.600000',
                original_quantity: '0.600000',
                issued_quantity: index ? '0.600000' : '0.000000',
              }))
            }
            if (data.sections?.batches && data.row.id === 2) {
              const batch = data.sections.batches[0]
              data.row.rejected_batches = 10
              data.sections.batches = Array.from({ length: 12 }, (_, index) => ({
                ...batch,
                id: 1000 + index,
                number: `BATCH-LONG-${index + 1}`,
                status: index === 11 ? 'IN_PROGRESS' : index === 10 ? 'WAITING_QUALITY' : 'REJECTED',
                note: index === 0 ? '缝线松脱' : '',
              }))
            }
            if (data.sections?.tasks) {
              data.sections.tasks[0].label = 'order_approval'
              if (name === 'erp-business-dashboard-desktop' && data.row.id === 1) {
                const records = relatedTasks()
                data.sections.tasks = records.slice(0, 20)
                data.has_more.tasks = true
                data.task_total = records.length
                if (data.row.view === 'orders') {
                  const [line] = data.sections.lines
                  data.sections.lines = [
                    { ...line, id: 101 },
                    { ...line, id: 102, number: '2', label: '星星挂兔', quantity: '120', production_base: '126', unit: '套', note: '已出货 0' },
                  ]
                }
              }
            }
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              jsonrpc: '2.0',
              id,
              result: { code: 0, message: 'OK', data },
            }),
          })
        })
      },
      verify: async (page) => {
        const board = page.getByRole('region', { name: '交付进度', exact: true })
        if (name === 'erp-business-dashboard-desktop') {
          const entry = page.getByRole('menuitem', { name: '交付进度', exact: true })
          assert.match(await entry.getAttribute('title'), /业务追溯/u)
          assert.match(await entry.getAttribute('aria-description'), /实际出货量/u)
        }
        const progressCard = (orderNo) => board.locator('tr.erp-progress-row').filter({ hasText: orderNo })
        const toolbar = board.getByRole('group', { name: '当前记录操作', exact: true })
        const detailAction = toolbar.getByRole('button', { name: /^查看(交付详情|生产进度)$/u })
        const taskAction = toolbar.getByRole('button', { name: '查看关联任务', exact: true })
        const select = async (number) => {
          const row = progressCard(number)
          const radio = row.getByRole('radio')
          if (!(await radio.isChecked())) await radio.click()
          await row.getByRole('radio', { checked: true }).waitFor()
          await board.locator('.erp-business-operation-panel').getByText(number, { exact: true }).waitFor()
        }
        const search = board.getByPlaceholder('搜单号、客户、产品')
        const waitForDetail = async (orderNo) => {
          const dialog = page.getByRole('dialog')
          await dialog.getByRole('heading', { name: orderNo, exact: true }).waitFor()
          await dialog.getByRole('tablist', { name: '进度明细分类' }).waitFor()
          await page.waitForFunction(() => document.activeElement?.closest('.erp-progress-drawer--desktop[role="dialog"]'), null, { timeout: 10000 }).catch(async (failure) => {
            const focus = await page.evaluate(() => ({ active: document.activeElement?.outerHTML?.slice(0, 600), dialogs: [...document.querySelectorAll('[role="dialog"]')].map((node) => ({ className: node.className, visible: Boolean(node.getClientRects().length), focused: node.contains(document.activeElement) })) }))
            throw new Error(`${failure.message}\n${JSON.stringify(focus)}`)
          })
        }
        const openFromRow = async (orderNo) => {
          const row = board.locator('.erp-progress-row').filter({ hasText: orderNo })
          const entry = detailAction
          const dialog = page.getByRole('dialog')
          const reference = row.locator('.erp-progress-reference')
          await reference.scrollIntoViewIfNeeded()
          if (!narrow) {
            const box = await reference.boundingBox()
            await page.mouse.move(box.x + 3, box.y + box.height / 2)
            await page.mouse.down()
            await page.mouse.move(box.x + Math.min(box.width - 3, 90), box.y + box.height / 2, { steps: 8 })
            await page.mouse.up()
            assert(await page.evaluate(() => String(window.getSelection()).length > 0), '进度单号可拖选复制')
            assert.equal(await dialog.isVisible(), false, '拖选文字不误开进度')
            await page.evaluate(() => window.getSelection().removeAllRanges())
          }
          const listReads = calls.filter((call) => call.method === 'list_progress').length
          const detailReads = calls.filter((call) => call.method === 'get_progress').length
          const initialURL = page.url()
          const rowShortcut = row.locator('.erp-progress-due-cell strong')
          await rowShortcut.scrollIntoViewIfNeeded()
          const scrollTop = await board.locator('.erp-progress-list').evaluate((node) => node.scrollTop)
          if (narrow) await rowShortcut.tap()
          else await rowShortcut.click()
          await row.getByRole('radio', { checked: true }).waitFor()
          await board.locator('.erp-business-operation-panel').getByText(orderNo, { exact: true }).waitFor()
          assert.equal(calls.filter((call) => call.method === 'get_progress').length, detailReads)
          await entry.click()
          await waitForDetail(orderNo)
          assert.equal(calls.filter((call) => call.method === 'get_progress').length, detailReads + 1, '每次打开只读取一次详情')
          assert.equal(calls.filter((call) => call.method === 'list_progress').length, listReads, '查看详情不重新读取列表')
          await page.keyboard.press('Escape')
          await dialog.waitFor({ state: 'hidden' })
          await waitForFiniteAnimations(page, { selector: '.erp-progress-list' })
          assert(await entry.evaluate((node) => node === document.activeElement), '关闭后焦点返回顶部详情操作')
          assert(Math.abs(await board.locator('.erp-progress-list').evaluate((node) => node.scrollTop) - scrollTop) <= 1, '关闭后保留列表滚动位置')
          const restoredQuery = new URL(page.url()).searchParams
          const initialQuery = new URL(initialURL).searchParams
          restoredQuery.delete('selected')
          initialQuery.delete('selected')
          assert.equal(restoredQuery.toString(), initialQuery.toString(), '查看和关闭保留查询与分页')
          await entry.press('Enter')
          await waitForDetail(orderNo)
        }
        if (failed) {
          await board.getByRole('button', { name: '重试', exact: true }).waitFor()
          assert((await board.getByRole('group', { name: '交期情况', exact: true }).locator('.erp-filter-chip__count').allTextContents()).every((count) => count === '—'))
          failNext = false
          await board.getByRole('button', { name: '重试', exact: true }).click()
        }
        await progressCard('SO-0001').waitFor()
        const table = board.locator('.erp-progress-table')
        if (narrow) {
          const layout = await table.evaluate((node) => {
            const rows = Array.from(node.querySelectorAll('tbody .erp-progress-row'))
            const rowHeight = (item) => getComputedStyle(item).getPropertyValue('--erp-row-height').trim()
            return {
              tableHeight: rowHeight(node),
              heights: [...new Set(rows.map(rowHeight))],
              grid: rows.every((row) => getComputedStyle(row).display === 'grid'),
              overflow: Math.max(...rows.flatMap((row) => Array.from(row.cells, (cell) => cell.scrollHeight - cell.clientHeight))),
            }
          })
          assert(layout.grid && layout.tableHeight && layout.overflow <= 1, JSON.stringify(layout))
          assert.deepEqual(layout.heights, [layout.tableHeight], '窄屏网格应保留表格密度并按内容撑高')
        }
        assert.deepEqual(await table.locator('th:not(.ant-table-selection-column)').allTextContents(), ['订单与产品', '交期', '交付进度 按待交量', '当前事项与办理人'])
        const deliveryCell = (id) => table.locator(`tr[data-progress-order-id="${id}"] td[data-label="交付进度"]`)
        assert.match(await deliveryCell(1).textContent(), /订购 800 只.*已出 400 只.*待交 400 只/u)
        assert.match(await deliveryCell(3).textContent(), /已交齐 0 \/ 3 条明细/u)
        for (const [id, label, expected] of [[1, '实际出货比例', 50], [3, '明细交齐比例', 0]]) {
          const bar = deliveryCell(id).getByRole('progressbar', { name: label })
          assert.equal(await bar.getAttribute('aria-valuenow'), String(expected))
          const ratio = await bar.evaluate((track) => track.firstElementChild.getBoundingClientRect().width / track.getBoundingClientRect().width)
          assert(Math.abs(ratio - expected / 100) < 0.01)
        }
        assert(await table.locator('tbody tr').evaluateAll((rows) => rows.every((row) =>
          row.cells.length === 5 && row.querySelector('input[type="radio"]') && Array.from(row.cells).every((cell) => cell.colSpan === 1))))
        assert.equal(await board.getByRole('button', { name: '查看任务', exact: true }).count(), 0)
        const firstCells = table.locator('tbody tr').first().locator('td:not(.ant-table-selection-column)')
        if (name === 'erp-business-dashboard-desktop') {
          const copy = firstCells.first().getByRole('button', { name: '复制订单号', exact: true })
          assert.equal(await copy.evaluate((node) => getComputedStyle(node).opacity), '1')
          await assertTaskCopy(page, copy, '', { failure: true, failureMessage: '复制失败，请手动复制' })
          await assertTaskCopy(page, copy, 'SO-0001', { keyboard: true })
          await page.getByText('复制失败，请手动复制', { exact: true }).waitFor({ state: 'hidden' })
          await page.getByRole('button', { name: '关闭「订单号已复制」提示', exact: true }).click()
          assert.equal(await page.getByRole('dialog').count(), 0)
        }
        assert.equal(await firstCells.getByText('已生效', { exact: true }).count(), 0, '列表省略默认状态')
        assert.equal(await table.getByText('查看进度', { exact: true }).count(), 0)
        const productEntry = firstCells.first().getByText('云朵小熊', { exact: true })
        assert.equal(await productEntry.innerText(), '云朵小熊')
        assert.equal(await board.locator('.erp-progress-summary').count(), 0)
        const firstImage = board.locator('.erp-progress-row').first().locator('.erp-product-identity img')
        await firstImage.waitFor()
        await page.waitForFunction(() => {
          const image = document.querySelector('.erp-progress-row .erp-product-identity img')
          return image?.complete && image.naturalWidth > 0
        })
        assert.equal(await board.locator('.erp-progress-identity-cell button button').count(), 0, '产品图片和进度入口不嵌套按钮')
        await board.locator('.erp-progress-row').first().getByRole('button', { name: /查看.+大图/ }).click()
        await page.getByRole('button', { name: '关闭图片预览', exact: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.has('selected'), false, '点图只预览图片，不打开完整进度')
        await page.keyboard.press('Escape')
        await page.getByRole('button', { name: '关闭图片预览', exact: true }).waitFor({ state: 'hidden' })
        const density = await board.locator('.erp-progress-row').evaluateAll((rows) => rows.slice(0, 4).map((row) => ({ height: row.getBoundingClientRect().height, overflow: row.scrollWidth - row.clientWidth })))
        assert(density.every((row) => row.overflow <= 1), JSON.stringify(density))
        if (!narrow) assert(density.every((row) => row.height < 135), JSON.stringify(density))
        await assertNoHorizontalOverflow(page, name)
        await page.screenshot({ path: path.join(outputDir, `${name}-overview.png`) })
        if (restricted) {
          const blocked = board.getByRole('button', { name: /仅看任务受阻/ })
          assert(await blocked.isDisabled())
          assert.equal(await blocked.locator('.erp-filter-chip__count').innerText(), '—')
          await board.getByText('任务无查看权限').first().waitFor()
          await select('SO-0001')
          assert.equal(await taskAction.count(), 0, '无任务权限不显示任务入口')
          assert.equal(await board.getByText('面料交期尚未确认', { exact: true }).count(), 0)
          await select('SO-0001')
          await detailAction.click()
          const detail = page.getByRole('dialog')
          assert.equal(await detail.getByRole('region', { name: '本单卡点' }).count(), 0)
          assert.equal(await detail.getByRole('region', { name: '本单流程跟踪' }).count(), 0)
          assert.equal(await detail.getByRole('tab', { name: /本单任务|本单流程/u }).count(), 0)
          assert.equal(await detail.getByRole('tablist', { name: '进度明细分类' }).count(), 0)
          await detail.getByRole('navigation', { name: '订单履约里程碑轨道' }).waitFor()
          assert.ok(await detail.locator('[data-milestone-key="production"]').isDisabled())
          assert.equal(await detail.locator('[data-progress-production-id]').count(), 0)
          assert.equal(await detail.getByRole('button', { name: /查看生产明细|查看生产单进度/ }).count(), 0)
          await page.keyboard.press('Escape')
          return
        }
        await board.locator('.erp-progress-attention strong[title="面料交期尚未确认"]').first().waitFor()
        await board.getByText('采购 · 办理人未提供', { exact: false }).first().waitFor()
        const missing = board.locator('.erp-progress-row').filter({ hasText: 'SO-0005' })
        await select('SO-0005')
        if (!narrow) assert.ok(await taskAction.isDisabled(), '无可见待办不能进入任务')
        for (const label of ['产品名称未填写', '未定交期', '暂无可见待办']) await missing.getByText(label, { exact: true }).waitFor()
        assert.equal(await missing.locator('.erp-progress-attention').innerText(), '暂无可见待办')
        assert.match(await missing.locator('.erp-progress-customer').innerText(), /^客户未填写/u)
        await board.getByText('工程资料', { exact: true }).waitFor()
        assert.equal(await board.getByText('engineering_data', { exact: true }).count(), 0)
        const listReadCount = calls.filter((call) => call.method === 'list_progress').length
        const singleTask = taskAction
        await progressCard('SO-0002').locator('.erp-progress-attention-cell').getByText('工程资料', { exact: true }).waitFor()
        const listMetric = board.locator('.erp-progress-row').filter({ hasText: 'SO-0002' }).getByRole('button', { name: '查看已出货 / 订购数值与口径', exact: true })
        if (narrow) await listMetric.tap()
        else await listMetric.hover()
        await page.locator('.ant-popover:visible .erp-progress-metric-hint').getByText('400 / 800 只', { exact: true }).waitFor()
        await listMetric.focus()
        await listMetric.press('Escape')
        await page.locator('.ant-popover:visible .erp-progress-metric-hint').waitFor({ state: 'hidden' })
        assert(await listMetric.evaluate((node) => node === document.activeElement))
        await listMetric.click()
        assert.equal(await page.getByRole('dialog').count(), 0)
        await listMetric.press('Escape')
        // 切换为键盘操作前移出数值区，避免窄屏面板展开时指针落在另一项指标上。
        await page.mouse.move(0, 0)
        await openFromRow('SO-0002')
        let drawer = page.getByRole('dialog')
        await waitForDetail('SO-0002')
        const statusHost = drawer.locator(narrow ? '.erp-progress-detail-header' : '.app-panel-title')
        await statusHost.getByText('已生效', { exact: true }).waitFor()
        assert.equal(await drawer.locator('.erp-progress-detail-header').count(), narrow ? 1 : 0)
        assert.equal(new URL(page.url()).searchParams.get('selected'), 'orders:2')
        if (name === 'erp-business-dashboard-desktop') {
          await assertTaskCopy(page, drawer.getByRole('button', { name: '复制订单号', exact: true }), 'SO-0002', { keyboard: true })
          assert(await drawer.isVisible(), '复制单号后保持详情打开')
          await page.getByRole('button', { name: '关闭「订单号已复制」提示', exact: true }).click()
        }
        const orderDetailURL = page.url()
        assert.equal(calls.filter((call) => call.method === 'list_progress').length, listReadCount)
        const stage = (label) => drawer.locator(`[data-progress-stage="${({ 资料: 'engineering', 质检: 'quality', 生产: 'production', 领料: 'materials' })[label]}"]`)
        const milestone = async (key) => {
          await drawer.locator(`[data-milestone-key="${key}"]`).click()
          await drawer.locator(`[data-active-milestone="${key}"]`).waitFor()
        }
        const tasks = drawer.getByRole('tabpanel', { name: '本单任务', exact: true })
        const openTasks = drawer.getByRole('tab', { name: '本单任务', exact: true })
        const backToBusiness = drawer.getByRole('tab', { name: '业务追溯', exact: true })
        const tabs = drawer.getByRole('tablist', { name: '进度明细分类' })
        const checkTabs = await checkSiblingTabs(tabs, assert, ['业务追溯', '本单任务', '本单流程'])
        await checkTabs('业务追溯')
        const business = drawer.getByRole('tabpanel', { name: '业务追溯', exact: true })
        assert.equal(await business.getByRole('region', { name: '本单卡点' }).locator('button, a').count(), 0)
        await milestone('quality_inbound')
        assert.equal(await drawer.locator('.erp-order-quality tbody tr').count(), 11)
        await backToBusiness.press('ArrowRight')
        await openTasks.and(page.locator(':focus')).waitFor()
        await checkTabs('本单任务')
        await tasks.getByText('TASK-0100', { exact: true }).waitFor()
        assert.equal(await tasks.getByText('面料交期尚未确认', { exact: true }).count(), 1)
        assert.equal(await stage('质检').count(), 0)
        assert.equal(await drawer.locator('.erp-progress-concern-row').count(), 0)
        await openTasks.press('Home')
        await backToBusiness.and(page.locator(':focus')).waitFor()
        await checkTabs('业务追溯')
        await milestone('quality_inbound')
        assert.equal(page.url(), orderDetailURL)
        assert.equal(await drawer.locator('.app-panel-footer').count(), 0)
        assert.equal(await drawer.getByRole('button', { name: '关闭订单进度', exact: true }).count(), 1)
        if (name === 'erp-business-dashboard-desktop') {
          await waitForFiniteAnimations(page, { selector: '.erp-progress-drawer--desktop' })
          await page.screenshot({ path: path.join(outputDir, 'order-progress-overview.png') })
          await assertProgressPanel(drawer, assert, false)
          const grip = page.getByRole('slider', { name: '调整右侧面板宽度' })
          const reads = calls.filter((call) => call.method === 'get_progress').length
          const { width } = await drawer.boundingBox()
          await grip.press('Home')
          assert((await drawer.boundingBox()).width < width)
          await assertProgressPanel(drawer, assert, false)
          await grip.press('Enter')
          assert.equal((await drawer.boundingBox()).width, width)
          const viewport = page.viewportSize()
          await page.setViewportSize({ width: 1920, height: 876 })
          await waitForFiniteAnimations(page)
          await assertProgressPanel(drawer, assert, false)
          await assertNoHorizontalOverflow(page, 'order-progress-wide')
          await page.screenshot({ path: path.join(outputDir, 'order-progress-wide.png') })
          const toolbar = board.locator('.erp-progress-toolbar')
          const handle = await grip.boundingBox()
          const shift = 988 - (await toolbar.boundingBox()).width
          await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
          await page.mouse.down()
          await page.mouse.move(handle.x + handle.width / 2 + shift, handle.y + handle.height / 2, { steps: 6 })
          await page.mouse.up()
          await waitForFiniteAnimations(page)
          await page.screenshot({ path: path.join(outputDir, 'order-progress-toolbar.png') })
          const row = await toolbar.evaluate((bar) => {
            const box = (selector) => bar.querySelector(selector).getBoundingClientRect()
            const search = box('.erp-progress-search')
            const quick = box('.erp-progress-metric-row')
            const centers = ['.erp-progress-metric-row', '.erp-progress-search', '[aria-label^="筛选进度"]']
              .map(box).map((rect) => rect.top + rect.height / 2)
            return { width: bar.clientWidth, search: search.width, gap: search.left - quick.right, centers }
          })
          assert(Math.abs(row.width - 988) <= 1 && row.search >= 248 && Math.abs(row.gap - 8) <= 1 &&
            Math.max(...row.centers) - Math.min(...row.centers) <= 1, JSON.stringify(row))
          await grip.press('Enter')
          await page.setViewportSize(viewport)
          await waitForFiniteAnimations(page)
          assert.equal(calls.filter((call) => call.method === 'get_progress').length, reads)
          await select('SO-0001')
          await detailAction.click()
          await waitForDetail('SO-0001')
          assert.equal(await drawer.getByRole('heading', { name: 'SO-0002', exact: true }).count(), 0)
          await select('SO-0002')
          await detailAction.press('Enter')
          await waitForDetail('SO-0002')
          assert.equal(calls.filter((call) => call.method === 'get_progress').length, reads + 2)
          assert.equal(calls.filter((call) => call.method === 'list_progress').length, listReadCount)
        }
        await milestone('shipment')
        const stageMetric = drawer.locator('[data-progress-stage="shipment"]').getByRole('button', { name: '查看已出货 / 订购数值与口径', exact: true })
        await stageMetric.focus()
        assert(await stageMetric.evaluate((node) => node === document.activeElement))
        await page.locator('.ant-popover:visible .erp-progress-metric-hint').getByText('400 / 800 只', { exact: true }).waitFor()
        await stageMetric.press('Escape')
        await page.locator('.ant-popover:visible .erp-progress-metric-hint').waitFor({ state: 'hidden' })
        assert(await drawer.isVisible(), '关闭提示不关闭详情')
        assert.equal(await drawer.getByRole('button', { name: '阶段追踪' }).count(), 0, '总览直接展示阶段进度')
        await milestone('quality_inbound')
        const detailScroll = drawer.locator('.erp-progress-detail-scroll')
        const heading = drawer.locator('.app-panel-header')
        const top = (await heading.boundingBox()).y
        const quality = drawer.getByRole('table', { name: '待检与不合格批次' })
        await quality.getByText('返工原因：缝线松脱').waitFor()
        assert.equal(await quality.locator('tbody tr').count(), 11)
        assert.equal(await quality.getByText('不合格', { exact: true }).count(), 10)
        assert.equal(await quality.getByText('待检', { exact: true }).count(), 1)
        assert.equal(await quality.getByText('BATCH-LONG-12', { exact: true }).count(), 0)
        assert.equal(await quality.locator('button:not([data-business-cell-interaction="copy"]), a').count(), 0, '质检批次只读')
        await milestone('production')
        assert.equal(await drawer.locator('[data-progress-stage="production"] button[data-progress-production-id][aria-expanded="false"]').count(), 1, '生产阶段按行展开关联单据')
        await detailScroll.evaluate((node) => { node.scrollTop = node.scrollHeight })
        const shell = await detailScroll.evaluate((node) => {
          const box = node.getBoundingClientRect()
          const tail = node.querySelector('[data-active-milestone]').getBoundingClientRect()
          return { top: node.scrollTop, bottomGap: box.bottom - tail.bottom, rightGap: box.right - tail.right, overflow: node.scrollWidth - node.clientWidth }
        })
        assert(shell.top > 0 && Math.abs((await heading.boundingBox()).y - top) <= 1 && shell.bottomGap >= 0 && shell.rightGap >= 28 && shell.overflow <= 1, JSON.stringify(shell))
        await page.screenshot({ path: path.join(outputDir, `${name}-detail-scroll.png`) })
        await openTasks.click()
        await backToBusiness.click()
        await milestone('production')
        await page.waitForFunction((pos) => Math.abs(document.querySelector('.erp-progress-detail-scroll').scrollTop - pos) <= 1, shell.top)
        await milestone('quality_inbound')
        assert.equal(await quality.locator('tbody tr').count(), 11)
        await milestone('shipment')
        assert.equal(await stage('质检').count(), 0)
        await drawer.locator('[data-progress-stage="shipment"]').getByText('已出货 400 只', { exact: true }).waitFor()
        assert.equal(await drawer.locator('[data-active-milestone]:visible').count(), 1)
        await milestone('production')
        const batch = drawer.getByRole('table', { name: '工序批次' }).getByRole('row').filter({ hasText: 'BATCH-LONG-12' })
        await batch.getByText('200 只', { exact: true }).waitFor()
        await batch.getByText('生产中', { exact: true }).waitFor()
        await stage('领料').scrollIntoViewIfNeeded()
        const materials = drawer.getByRole('table', { name: '逐项领料核对' })
        assert.equal(await materials.locator('tbody tr').count(), 9)
        await materials.getByRole('cell', { name: '0', exact: true }).waitFor()
        assert.equal(await materials.getByText('0.6', { exact: true }).count(), 17)
        assert.equal(await materials.getByText(/0\.600000/u).count(), 0)
        const measurements = await materials.evaluate((table) => {
          const box = table.getBoundingClientRect()
          const scroll = table.closest('.erp-progress-detail-scroll').getBoundingClientRect()
          return {
            top: box.top - scroll.top,
            remaining: scroll.bottom - box.bottom,
            maxRow: Math.max(...Array.from(table.tBodies[0].rows, (row) => row.offsetHeight)),
          }
        })
        assert(measurements.top >= -1 && measurements.top < 210, JSON.stringify(measurements))
        if (!narrow) assert(measurements.maxRow <= 42 && measurements.remaining >= -1, JSON.stringify(measurements))
        await page.screenshot({ path: path.join(outputDir, `${name}-materials.png`) })
        await drawer.getByRole('button', { name: /^未领齐/ }).click()
        assert.equal(await materials.locator('tbody tr').count(), 1)
        const entryMaterial = materials.getByRole('button', { name: /面料1的生产单领料/ })
        assert.equal(await entryMaterial.innerText(), '面料1')
        await entryMaterial.click()
        const related = drawer.getByRole('region', { name: '生产单进度 MO-0010' })
        await related.getByRole('tab', { name: '领料', selected: true }).waitFor()
        await related.getByRole('tab', { name: '工序批次' }).click()
        await related.getByRole('table', { name: '工序批次' }).waitFor()
        await related.getByRole('tab', { name: '领料' }).click()
        assert.equal(await entryMaterial.getAttribute('aria-expanded'), 'true')
        assert.equal(page.url(), orderDetailURL, '查看领料时原订单仍在原位')
        await waitForDetail('SO-0002')
        assert.equal(await page.getByRole('dialog').count(), 1)
        assert(await related.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
        await entryMaterial.click()
        await related.waitFor({ state: 'detached' })
        assert.equal(await entryMaterial.getAttribute('aria-expanded'), 'false')
        assert(await entryMaterial.evaluate((element) => document.activeElement === element))
        assert.equal(await materials.locator('tbody tr').count(), 1)
        await stage('领料').getByRole('button', { name: /^全部/ }).click()
        assert.equal(await materials.locator('tbody tr').count(), 9)
        await milestone('shipment')
        assert.equal(await drawer.locator('[data-milestone-key="shipment"]').getAttribute('aria-pressed'), 'true')
        assert.equal(page.url(), orderDetailURL)
        await assertProgressPanel(drawer, assert, narrow)
        await page.keyboard.press('Escape')
        await drawer.waitFor({ state: 'hidden' })
        assert(await detailAction.evaluate((node) => node === document.activeElement))
        await select('SO-0001')
        await detailAction.focus()
        await page.keyboard.press('Space')
        await waitForDetail('SO-0001')
        await drawer.getByRole('region', { name: '本单卡点' }).getByText('面料交期尚未确认', { exact: true }).waitFor()
        await openTasks.click()
        await tasks.waitFor()
        assert.equal(await openTasks.getAttribute('aria-selected'), 'true')
        await drawer.getByRole('button', { name: '打开任务详情 TASK-0100', exact: true }).waitFor()
        const numberCopy = drawer.locator('.erp-progress-record').filter({ hasText: 'TASK-0100' })
          .getByRole('button', { name: '复制任务编号', exact: true })
        await assertTaskCopy(page, numberCopy, 'TASK-0100', { keyboard: !narrow })
        await page.getByText('任务编号已复制', { exact: true }).waitFor()
        if (name === 'erp-business-dashboard-desktop') {
          await assertTaskCopy(page, numberCopy, '', {
            keyboard: true,
            failure: true,
            failureMessage: '复制失败，请选中编号手动复制',
          })
        }
        await page.keyboard.press('Escape')
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
        if (name === 'erp-business-dashboard-desktop') {
          const detailReads = calls.filter((call) => call.method === 'get_progress').length
          await select('SO-0002')
          await singleTask.click()
          await page.waitForURL((url) => url.pathname === '/erp/task-board' && url.searchParams.get('task_id') === '102')
          await page.getByRole('heading', { name: '核对指定任务 102', exact: true }).waitFor()
          assert(calls.some((call) => call.method === 'get_task' && call.params.task_id === 102))
          assert.equal(calls.filter((call) => call.method === 'get_progress').length, detailReads, '直达任务不同时打开进度')
          await page.goBack()
          await progressCard('SO-0002').waitFor()
          assert(await singleTask.evaluate((node) => node === document.activeElement), '返回后焦点恢复到任务操作')
          const pagination = board.getByRole('navigation', { name: '进度分页' })
          await pagination.getByText('第 1-20 条 / 共 24 条', { exact: true }).waitFor()
          await pagination.locator('.ant-select-selector').click()
          await page.getByText('100 条/页', { exact: true }).click()
          await pagination.getByText('第 1-24 条 / 共 24 条', { exact: true }).waitFor()
          assert(calls.some((call) => call.params.limit === 100 && call.params.offset === 0))
          assert.equal(await pagination.getByRole('button', { name: '下一页', exact: true }).isDisabled(), true)
          await pagination.locator('.ant-select-selector').click()
          await page.getByText('20 条/页', { exact: true }).click()
          await board.locator('.ant-pagination-next button').click()
          await progressCard('SO-0025').waitFor()
          await board.locator('.ant-pagination-prev button').click()
          await progressCard('SO-0001').waitFor()
          await board.getByRole('button', { name: /^筛选进度/ }).click()
          const owner = page.getByRole('combobox', { name: '办理人或业务负责人' })
          await owner.press('ArrowDown')
          await owner.fill('已结束订单')
          await page.locator('.ant-select-dropdown:visible .ant-select-item-option').getByText('已结束订单的业务员', { exact: true }).click()
          await board.getByText('没有符合条件的记录').waitFor()
          assert.equal(new URL(page.url()).searchParams.get('owner_name'), '已结束订单的业务员')
          await page.getByRole('button', { name: '清空筛选', exact: true }).click()
          await page.keyboard.press('Escape')
          await progressCard('SO-0001').waitFor()
        }
        await board.getByRole('button', { name: /已逾期/ }).click()
        await page.waitForFunction(() => document.querySelectorAll('.erp-progress-row').length === 1)
        await board.getByRole('button', { name: /仅看任务受阻/ }).click()
        await progressCard('SO-0001').waitFor()
        assert.equal(new URL(page.url()).searchParams.get('blocked_only'), 'true')
        const taskReadsBeforeSelection = calls.filter((call) => call.method === 'get_task').length
        await select('SO-0001')
        await taskAction.click()
        drawer = page.getByRole('dialog')
        await tasks.waitFor()
        assert.equal(await backToBusiness.count(), 1)
        await drawer.getByRole('button', { name: '待处理', exact: true, pressed: true }).waitFor()
        await drawer.getByRole('button', { name: '打开任务详情 TASK-0100', exact: true }).waitFor()
        const tasksDetailURL = page.url()
        assert.equal(new URL(tasksDetailURL).pathname, '/erp/business-dashboard')
        assert.equal(new URL(tasksDetailURL).searchParams.get('blocked_only'), 'true')
        assert.equal(calls.filter((call) => call.method === 'get_task').length, taskReadsBeforeSelection)
        if (name === 'erp-business-dashboard-desktop') {
          await drawer.getByRole('button', { name: '已结束', exact: true }).click()
          await drawer.getByRole('button', { name: '打开任务详情 TASK-0102', exact: true }).click()
          await page.waitForURL((url) => url.pathname === '/erp/task-board' && url.searchParams.get('task_id') === '102' && !url.searchParams.has('source_id'))
          await page.getByRole('heading', { name: '核对指定任务 102', exact: true }).waitFor()
          assert.equal(calls.filter((call) => call.method === 'get_task').length, taskReadsBeforeSelection + 1)
          await page.getByRole('button', { name: '返回关联任务', exact: true }).click()
          await page.waitForURL(tasksDetailURL)
          await tasks.waitFor()
          await drawer.getByRole('button', { name: '已结束', exact: true, pressed: true }).waitFor()
          await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '打开任务详情 TASK-0102')
          await drawer.getByRole('button', { name: '全部任务', exact: true }).click()
        }
        await backToBusiness.click()
        await milestone('sales_order')
        const productLine = drawer.locator('[data-progress-detail-line]').first()
        await productLine.getByText('订购 800 只', { exact: true }).waitFor()
        await productLine.getByText('已确认', { exact: true }).waitFor()
        assert.equal(await productLine.getByText('已出货 400 只', { exact: true }).count(), 0)
        await productLine.getByText('交期 2026-09-26', { exact: true }).waitFor()
        await milestone('sales_order')
        const stageLabels = await drawer.locator('[data-progress-stage]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-progress-stage')))
        assert.deepEqual(stageLabels, ['engineering'])
        await milestone('production')
        await stage('领料').scrollIntoViewIfNeeded()
        await drawer.getByText('短毛绒面料', { exact: true }).waitFor()
        assert.equal(await stage('领料').isVisible(), true)
        await openTasks.click()
        await tasks.waitFor()
        await drawer.getByRole('button', { name: '打开任务详情 TASK-0100', exact: true }).waitFor()
        assert.equal(await drawer.getByText('order_approval', { exact: true }).count(), 0)
        if (name === 'erp-business-dashboard-desktop') {
          await drawer.getByRole('navigation', { name: '本单任务分页' }).getByRole('button', { name: '下一页' }).click()
          await drawer.getByText('TASK-0121', { exact: true }).waitFor()
          await drawer.getByRole('button', { name: '已结束', exact: true }).click()
          await drawer.getByText('TASK-0102', { exact: true }).waitFor()
          assert(calls.some((call) => call.method === 'list_progress_tasks' && call.params.task_status === 'ended' && call.params.id === 1))
          await backToBusiness.click()
          await milestone('production')
          const productionEntry = drawer.getByRole('button', { name: '生产单 MO-0010', exact: true })
          await productionEntry.click()
          await related.getByRole('tab', { name: '进度', selected: true }).waitFor()
          await waitForDetail('SO-0001')
          assert.equal(await page.getByRole('dialog').count(), 1)
          assert.equal(await productionEntry.getAttribute('aria-expanded'), 'true')
          assert.equal(await drawer.getByRole('button', { name: /查看任务|返回订单进度/ }).count(), 0)
          assert.equal(await related.getByRole('tab', { name: '工序批次' }).count(), 0)
          assert.equal(await drawer.getByRole('table', { name: '工序批次' }).count(), 1)
          await page.locator('.ant-message-notice:visible').last().waitFor({ state: 'hidden' })
          await productionEntry.evaluate((trigger) => trigger.scrollIntoView({ block: 'start' }))
          await page.screenshot({ path: path.join(outputDir, `${name}-inline-production.png`) })
          await productionEntry.click()
          await related.waitFor({ state: 'detached' })
          await stage('生产').waitFor()
          assert(await productionEntry.evaluate((node) => node === document.activeElement))
          assert.equal(await stage('领料').isVisible(), true)
          await openTasks.click()
          await tasks.waitFor()
          await drawer.getByRole('button', { name: '已结束', pressed: true }).waitFor()
        }
        assert.equal(page.url(), tasksDetailURL, '浏览明细期间保留看板地址和筛选')
        await assertProgressPanel(drawer, assert, narrow)
        await page.screenshot({ path: path.join(outputDir, `${name}-complete-progress.png`) })
        await page.keyboard.press('Escape')
        await drawer.waitFor({ state: 'hidden' })
        assert.equal(new URL(page.url()).searchParams.get('due_status'), 'overdue')
        await board.getByRole('button', { name: /仅看任务受阻/ }).click()
        await board.getByRole('button', { name: /^不限交期/ }).click()
        await search.fill('查找目标客户')
        await search.press('Enter')
        await progressCard('SO-0025').waitFor()
        if (name === 'erp-business-dashboard-desktop') {
          const late = page.waitForRequest((request) => request.url().endsWith('/rpc/business') && request.postDataJSON()?.params?.keyword === '迟到响应')
          await search.fill('迟到响应')
          await search.press('Enter')
          await late
          await search.fill('查找目标客户')
          await search.press('Enter')
          await progressCard('SO-0025').waitFor()
          await page.waitForTimeout(500)
          assert.equal(await progressCard('SO-0025').count(), 1)
        }
        await search.fill('查无此单')
        await search.press('Enter')
        await board.getByText('没有符合条件的记录').waitFor()
        assert.equal(await board.locator('.erp-progress-row').count(), 0)
        await search.fill('')
        await search.press('Enter')
        await progressCard('SO-0001').waitFor()
        if (name === 'erp-business-dashboard-desktop') {
          assert.equal(await board.getByLabel('交付查看方式', { exact: true }).count(), 0)
          await select('SO-0003')
          const products = toolbar.getByRole('button', { name: '查看逐款明细' })
          await products.scrollIntoViewIfNeeded()
          const original = page.url()
          const listPosition = () => board.locator('.erp-progress-list').evaluate((node) => node.scrollTop)
          const beforeProducts = await listPosition()
          assert.equal(calls.filter((call) => call.method === 'list_progress' && call.params.display === 'lines').length, 0, '总览不预取明细')
          await products.press('Enter')
          await table.locator('[data-progress-line-id="105"]').waitFor()
          assert(calls.some((call) => call.method === 'list_progress' && call.params.id === 3 && call.params.display === 'lines'))
          assert.equal(await table.locator('tr[data-progress-order-id]').count(), 0)
          assert.equal(await table.locator('tbody tr').count(), 2)
          assert.equal(await page.getByRole('dialog').count(), 0)
          await board.getByRole('button', { name: '返回订单交付', exact: true }).click()
          await products.and(page.locator(':focus')).waitFor()
          assert.equal(page.url(), original)
          assert(Math.abs(await listPosition() - beforeProducts) <= 1)
          assert.equal(await table.locator('tbody tr').count(), 20)
          await board.getByRole('button', { name: /^筛选进度/ }).click()
          await page.getByRole('button', { name: '按产品筛选交付' }).click()
          const line = board.locator('tr[data-progress-line-id="101"]')
          const secondLine = board.locator('tr[data-progress-line-id="102"]')
          const entry = detailAction
          const due = secondLine.locator('td[data-label="交付日期"]')
          const detailReadCount = () => calls.filter((call) => call.method === 'get_progress').length
          const readsBeforeOpen = detailReadCount()
          const listURL = page.url()
          await assertTaskCopy(page, line.getByRole('button', { name: '复制订单号', exact: true }), 'SO-0001')
          await page.getByRole('button', { name: '关闭「订单号已复制」提示', exact: true }).click()
          await assertTaskCopy(page, line.getByRole('button', { name: '复制客户款号', exact: true }), 'STYLE-0001')
          await page.getByRole('button', { name: '关闭「客户款号已复制」提示', exact: true }).click()
          await secondLine.getByRole('button', { name: /查看.+大图/u }).click()
          const closePreview = page.getByRole('button', { name: '关闭图片预览', exact: true })
          await closePreview.waitFor()
          await page.locator('.erp-business-image-preview__stage').click({ position: { x: 12, y: 12 } })
          await closePreview.click()
          await closePreview.waitFor({ state: 'hidden' })
          const metric = secondLine.getByRole('button', { name: '查看已出货 / 订购数值与口径', exact: true })
          await metric.click()
          const hint = page.locator('.ant-popover:visible .erp-progress-metric-hint')
          await hint.getByText('0 / 120 套', { exact: true }).click()
          await metric.press('Escape')
          await hint.waitFor({ state: 'hidden' })
          assert.equal(await drawer.count(), 0, '复制、图片和数值提示各自操作')
          assert.equal(detailReadCount(), readsBeforeOpen)
          assert.equal(page.url(), listURL)
          await due.scrollIntoViewIfNeeded()
          const scrollTop = await board.locator('.erp-progress-list').evaluate((node) => node.scrollTop)
          assert.equal(await due.evaluate((node) => getComputedStyle(node).cursor), 'pointer')
          await due.click()
          await entry.click()
          await waitForDetail('SO-0001')
          await drawer.locator('.erp-progress-detail-delivery').getByText('订购 800 只').waitFor()
          await drawer.locator('[data-progress-stage="shipment"]').waitFor()
          const selectedLine = drawer.locator('[data-progress-line-selected]')
          await selectedLine.getByText('星星挂兔', { exact: true }).waitFor()
          assert.equal(await selectedLine.getAttribute('data-progress-detail-line'), '102')
          assert(await selectedLine.evaluate((line) => {
            const box = line.getBoundingClientRect()
            const scroller = line.closest('.erp-progress-detail-scroll').getBoundingClientRect()
            return box.top >= scroller.top - 1 && box.bottom <= scroller.bottom + 1
          }), '逐款入口须定位可见的出货行')
          assert.equal(new URL(page.url()).searchParams.get('selected'), 'line:102')
          assert.equal(calls.findLast((call) => call.method === 'get_progress').params.id, 1)
          assert.equal(detailReadCount(), readsBeforeOpen + 1, '单击第 2 行只读取一次对应订单进度')
          await drawer.getByRole('button', { name: '关闭订单进度', exact: true }).click()
          await drawer.waitFor({ state: 'hidden' })
          await waitForFiniteAnimations(page, { selector: '.erp-progress-list' })
          assert(await entry.evaluate((node) => node === document.activeElement), '关闭后焦点回到第 2 行查看进度')
          assert(Math.abs(await board.locator('.erp-progress-list').evaluate((node) => node.scrollTop) - scrollTop) <= 1, '关闭后保留产品明细列表滚动位置')
          await entry.press('Space')
          await selectedLine.getByText('星星挂兔', { exact: true }).waitFor()
          const beforeSwitch = detailReadCount()
          await drawer.locator('[data-progress-stage="shipment"]').scrollIntoViewIfNeeded()
          await line.locator('td[data-label="交付日期"]').click()
          await drawer.locator('[data-progress-stage="shipment"]').waitFor()
          assert.equal(await selectedLine.getAttribute('data-progress-detail-line'), '101')
          assert.equal(detailReadCount(), beforeSwitch, '同单换行复用进度详情')
          await page.keyboard.press('Escape')
          await drawer.waitFor({ state: 'hidden' })
          await board.getByRole('button', { name: '返回订单交付', exact: true }).click()
          await progressCard('SO-0001').waitFor()
        }
        await verifyProgressMotion(page, assert, false)
        await progressCard('MO-0001').waitFor()
        const productionTable = board.locator('table[aria-label="生产执行紧凑总览"]')
        assert.deepEqual(await productionTable.locator('th:not(.ant-table-selection-column)').allTextContents(), ['生产单与产品', '计划结束', '当前工序', '有效完工 / 计划', '当前事项与办理人'])
        const productionCells = productionTable.locator('tbody tr').first().locator('td:not(.ant-table-selection-column)')
        if (name === 'erp-business-dashboard-desktop') {
          await assertTaskCopy(page, productionCells.first().getByRole('button', { name: '复制生产单号', exact: true }), 'MO-0001')
          await page.getByRole('button', { name: '关闭「生产单号已复制」提示', exact: true }).click()
          assert.equal(await page.getByRole('dialog').count(), 0)
        }
        assert.equal(await productionCells.first().getByText('已下达', { exact: true }).count(), 0)
        assert(await productionTable.locator('tbody tr').evaluateAll((rows) => rows.every((row) =>
          row.cells.length === 6 && Array.from(row.cells).every((cell) => cell.colSpan === 1))))
        assert.equal(await productionTable.getByText('查看进度', { exact: true }).count(), 0)
        const productionEntry = productionCells.first().getByText('云朵小熊', { exact: true })
        assert.equal(await productionEntry.innerText(), '云朵小熊')
        assert.equal(await productionTable.locator('button button').count(), 0)
        await assertNoHorizontalOverflow(page, `${name}-production-list`)
        await page.screenshot({ path: path.join(outputDir, `${name}-production-list.png`) })
        await select('MO-0001')
        await taskAction.click()
        await waitForDetail('MO-0001')
        await drawer.getByRole('tab', { name: '本单任务', exact: true, selected: true }).waitFor()
        await drawer.getByRole('button', { name: '打开任务详情 TASK-0100', exact: true }).waitFor()
        await drawer.getByRole('button', { name: '关闭生产单进度', exact: true }).click()
        await drawer.waitFor({ state: 'hidden' })
        await openFromRow('MO-0002')
        await page.keyboard.press('Escape')
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
        await verifyProgressMotion(page, assert, true)
        await board.getByRole('button', { name: /^筛选进度/ }).click()
        await page.getByRole('combobox', { name: '办理人或业务负责人', exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, `${name}-filters-open`)
        if (narrow) {
          const dates = await openDateFilter(page, page.getByRole('dialog', { name: '筛选进度', exact: true }))
          await assertNoHorizontalOverflow(page, `${name}-date-filter`)
          await dates.getByRole('button', { name: '取消', exact: true }).click()
        }
        await page.getByRole('button', { name: /^仅看未关联销售/ }).click()
        await page.getByRole('dialog', { name: '筛选进度', exact: true }).getByRole('button', { name: '收起', exact: true }).click()
        assert.equal(await board.getByRole('button', { name: /^筛选进度/ }).evaluate((node) => node === document.activeElement), true)
        await progressCard('MO-0003').waitFor()
        await page.waitForFunction(() => document.querySelectorAll('.erp-progress-row').length === 1)
        await board.getByText('多单位，无法合计', { exact: true }).first().waitFor()
        await page.screenshot({ path: path.join(outputDir, `${name}-production.png`) })
        await assertNoHorizontalOverflow(page, `${name}-production`)
        await board.locator('[aria-label="进度查看方式"]').getByText('订单交付', { exact: true }).click()
        await progressCard('SO-0001').waitFor()
        assert.equal(new URL(page.url()).searchParams.has('unlinked_only'), false)
        await board.locator('[aria-label="进度查看方式"]').getByText('生产进度', { exact: true }).click()
        await progressCard('MO-0003').waitFor()
        assert.equal(new URL(page.url()).searchParams.get('unlinked_only'), 'true')
        await select('MO-0003')
        await toolbar.getByRole('button', { name: '查看产品明细', exact: true }).click()
        drawer = page.getByRole('dialog')
        await drawer.locator('[data-progress-stage="lines"]').waitFor()
        assert.equal(await drawer.locator('.app-panel-footer').count(), 0)
        await drawer.getByRole('button', { name: '关闭生产单进度', exact: true }).click()
        await drawer.waitFor({ state: 'hidden' })
        assert.equal(new URL(page.url()).searchParams.get('unlinked_only'), 'true')
        if (name === 'erp-business-dashboard-desktop') {
          await board.getByRole('tab', { name: '订单交付', exact: true }).click()
          await board.getByRole('button', { name: /^筛选进度/ }).click()
          await page.getByRole('button', { name: '按产品筛选交付' }).click()
          await page.getByRole('button', { name: '分栏', exact: true }).first().click()
          const pane = page.locator('.erp-split-pane--left')
          const paneAction = pane.getByRole('button', { name: '查看交付详情', exact: true })
          const line = pane.locator('tr[data-progress-line-id="102"]')
          await line.locator('td[data-label="交付日期"]').click()
          await paneAction.click()
          await waitForDetail('SO-0001')
          await drawer.locator('[data-progress-detail-line="102"][data-progress-line-selected]').waitFor()
          await waitForFiniteAnimations(page)
          const bounds = await pane.boundingBox()
          const detail = await drawer.boundingBox()
          assert(bounds && detail && detail.x >= bounds.x - 1 && detail.x + detail.width <= bounds.x + bounds.width + 1, '进度面板保持在触发行所属栏')
          await page.keyboard.press('Escape')
          await drawer.waitFor({ state: 'hidden' })
          assert(await paneAction.evaluate((node) => node === document.activeElement), '分栏内关闭时焦点回到触发行按钮')
        }
      },
    }
  }
  return [
    {
      ...make('progress-fast-resize'),
      viewport: { width: 1920, height: 876 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const measureTabs = async () => {
          const box = await drawer.evaluate((node) => {
            const header = node.querySelector('.app-panel-header')
            const body = node.querySelector('.app-panel-body')
            const tabs = node.querySelector('.erp-progress-detail-tabs')
            const summary = node.querySelector('.erp-progress-detail-header')
            const previous = summary || header
            return {
              padding: getComputedStyle(body).paddingTop,
              gap: tabs.getBoundingClientRect().top - previous.getBoundingClientRect().bottom +
                (summary ? parseFloat(getComputedStyle(summary).paddingBottom) : 0),
              height: tabs.getBoundingClientRect().height,
            }
          })
          console.log('进度详情页签', box)
          assert(Math.abs(box.gap) <= 1 && box.height >= 32, JSON.stringify(box))
        }
        const openProgress = async (number) => {
          const option = { name: `选择 ${number}`, exact: true }
          await page.getByRole('radio', option).click()
          await page.getByRole('radio', { ...option, checked: true }).waitFor()
          await page.locator('[data-business-action-key="progress-details"]').click()
        }
        await openProgress('SO-0002')
        const drawer = page.getByRole('dialog')
        const summary = drawer.locator('[aria-label="单据摘要"]')
        const title = drawer.locator('.app-panel-title')
        await title.getByText('已生效', { exact: true }).waitFor()
        await waitForFiniteAnimations(page)
        assert.equal(await summary.count(), 0)
        assert.match(await title.innerText(), /SO-0002/u)
        await measureTabs()
        const tabs = drawer.getByRole('tablist', { name: '进度明细分类' })
        await checkPageTabHierarchy(page, '交付进度分栏')
        assert(await tabs.evaluate((bar) =>
          bar.classList.contains('erp-navigation-tabs') && !bar.classList.contains('erp-navigation-tabs--boxed') &&
          [...bar.children].every((item) => getComputedStyle(item).borderTopWidth === '0px')
        ), '详情首排使用共享下划线导航，页签无按钮边框')
        const checkTabs = await checkSiblingTabs(tabs, assert, ['业务追溯', '本单任务', '本单流程'])
        await checkTabs('业务追溯')
        await tabs.getByRole('tab', { name: '业务追溯' }).press('ArrowRight')
        await drawer.getByRole('tabpanel', { name: '本单任务' }).waitFor()
        await checkTabs('本单任务')
        await tabs.getByRole('tab', { name: '本单任务' }).press('Home')
        await drawer.getByRole('navigation', { name: '订单履约里程碑轨道' }).waitFor()
        await checkTabs('业务追溯')
        await drawer.getByRole('button', { name: '展开宽屏' }).click()
        await summary.getByText('订购 800 只').waitFor()
        assert.equal(await summary.locator('.erp-progress-detail-delivery').evaluate((node) =>
          node.getBoundingClientRect().top < node.previousElementSibling.getBoundingClientRect().bottom), true, '宽屏摘要并排展示')
        await measureTabs()
        await page.screenshot({ path: path.join(outputDir, 'progress-maximized.png') })
        await drawer.getByRole('button', { name: '恢复分栏' }).click()
        await title.getByText('已生效', { exact: true }).waitFor()
        await page.setViewportSize({ width: 740, height: 876 })
        await summary.getByText('模拟客户 2').waitFor()
        await assertProgressPanel(drawer, assert, true)
        await page.setViewportSize({ width: 1920, height: 876 })
        await title.getByText('已生效', { exact: true }).waitFor()
        assert.equal(await summary.count(), 0)
        const grip = page.getByRole('slider', { name: '调整右侧面板宽度' })
        const host = page.locator('.app-side-layout[data-split-layout="right"]')
        const available = (await host.boundingBox()).width - (await grip.boundingBox()).width
        assert.equal(Number(await grip.getAttribute('aria-valuenow')), Math.round(available * 0.45))
        await page.screenshot({ path: path.join(outputDir, 'progress-default.png') })
        const bar = page.locator('.erp-progress-toolbar')
        const measure = () => bar.evaluate((node) => {
          const centers = [...node.querySelectorAll('.erp-progress-metric-row, .erp-progress-search, [aria-label^="筛选进度"], [aria-label="查看进度计算说明"]')]
            .map((el) => el.getBoundingClientRect()).map((box) => box.top + box.height / 2)
          return {
            width: node.clientWidth,
            overflow: node.scrollWidth - node.clientWidth,
            centers,
          }
        })
        const dragTo = async (width, { loseCapture = false, cancel = false, clickCount = 1 } = {}) => {
          const box = await grip.boundingBox()
          const x = box.x + box.width / 2
          const y = box.y + box.height / 2
          const before = await measure()
          const delta = width - before.width
          await page.mouse.move(x, y)
          await page.mouse.down({ clickCount })
          if (loseCapture) {
            // 捕获提前丢失，最后一次移动和松手实际落在相邻栏内。
            await grip.evaluate((node) => {
              node.addEventListener('pointermove', (event) => node.releasePointerCapture(event.pointerId), { once: true })
            })
            await page.mouse.move(x + delta / 2, y)
          }
          await page.mouse.move(x + delta, y)
          if (cancel) await page.keyboard.press('Escape')
          await page.mouse.up({ clickCount })
          const expected = cancel ? before.width : width
          assert.equal((await measure()).width, expected, '松手时立即应用最终宽度')
          await page.mouse.move(x + delta + 90, y)
          await waitForFiniteAnimations(page)
          const result = await measure()
          assert.equal(result.width, expected, '移开鼠标后不能回弹或继续调宽')
          assert.equal(await grip.getAttribute('data-resizing'), null)
          assert.ok(result.overflow <= 1, JSON.stringify(result))
          if (expected >= 988) {
            assert.equal(result.centers.length, 4)
            assert.ok(Math.max(...result.centers) - Math.min(...result.centers) <= 1, JSON.stringify(result))
          }
        }
        await dragTo(988)
        await dragTo(832, { loseCapture: true, clickCount: 2 })
        await dragTo(760)
        await page.screenshot({ path: path.join(outputDir, 'progress-drag-compact.png') })
        await dragTo(1240, { cancel: true })
        await dragTo(435)
        await dragTo(988, { clickCount: 2 })
        await page.screenshot({ path: path.join(outputDir, 'progress-after-drag.png') })
        await drawer.getByRole('button', { name: '关闭订单进度', exact: true }).click()
        await page.getByRole('tab', { name: '生产进度', exact: true }).click()
        await openProgress('MO-0001')
        await title.getByText('已下达', { exact: true }).waitFor()
        assert.equal(await summary.count(), 0)
        const blocker = drawer.getByRole('region', { name: '本单卡点' })
        await blocker.getByText('面料交期尚未确认', { exact: true }).waitFor()
        assert.equal(await blocker.locator('.erp-progress-attention-owner').count(), 0)
        await measureTabs()
        await page.screenshot({ path: path.join(outputDir, 'production-split.png') })
        await tabs.getByRole('tab', { name: '本单任务' }).click()
        assert.equal(await summary.count(), 0)
        await drawer.getByRole('button', { name: '展开宽屏' }).click()
        await summary.getByText('560 / 800 只').waitFor()
        await measureTabs()
        await drawer.getByRole('button', { name: '恢复分栏' }).click()
        await title.getByText('已下达', { exact: true }).waitFor()
        await page.setViewportSize({ width: 740, height: 876 })
        await summary.getByText('模拟客户 1').waitFor()
        await measureTabs()
        await page.setViewportSize({ width: 1920, height: 876 })
        await title.getByText('已下达', { exact: true }).waitFor()
        await tabs.getByRole('tab', { name: '本单任务', selected: true }).waitFor()
        assert.equal(await summary.count(), 0)
      },
    },
    make('erp-business-dashboard-desktop'),
    progressTrackingScenario(make('order-process-tracking-desktop'), { assert, outputDir, mobile: false }),
    make('erp-business-dashboard-dark-desktop', { dark: true }),
    make('erp-business-dashboard-stats-unavailable-desktop', { failed: true }),
    make('erp-business-dashboard-workflow-unavailable-desktop', {
      restricted: true,
    }),
    make('erp-business-dashboard-narrow', { narrow: true }),
  ]
}
