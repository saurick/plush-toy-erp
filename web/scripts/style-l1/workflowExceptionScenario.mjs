import { readFile } from 'node:fs/promises'
import { createTaskDrawerAppearanceScenarios } from './taskDrawerAppearanceScenarios.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { selectWorkCenterPageSize } from './businessTableTools.mjs'

export function workflowExceptionScenario(deps) {
  const { assert, path, outputDir } = deps
  const base = createTaskDrawerAppearanceScenarios(deps)[0]
  const task = base.workflowTaskFixtures[0]
  const reads = []
  const photoReads = []
  let failNext = false
  return {
    ...base,
    name: 'erp-workflow-exceptions',
    path: '/erp/task-board?view=exceptions',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: async (page) => {
      reads.length = 0
      photoReads.length = 0
      failNext = false
      await page.route('**/rpc/workflow', (route) => {
        const { id, method, params = {} } = route.request().postDataJSON()
        if (method !== 'list_exceptions') return route.fallback()
        reads.push(params)
        if (failNext) {
          failNext = false
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '暂时无法读取异常跟踪信息', data: null } } })
        }
        const order = { id: 1, number: 'SO-EXCEPTION-001' }
        const scopedItems = Array.from({ length: params.keyword === '无匹配' ? 0 : 45 }, (_, index) => ({
          key: `quality:${index + 1}`,
          number: `EX-DESKTOP-${String(index + 1).padStart(3, '0')}`,
          state: index >= 40 ? 'closed' : index % 2 ? 'executing' : 'open',
          orders: [order],
          batch_no: 'WIP-EXCEPTION-001',
          reason: '批次颜色和尺寸与确认样不一致，须按确认的返工方案执行并重新检验。',
          disposition: 'REWORK',
          occurred_at: '2026-10-13T08:00:00Z',
          tasks: index >= 40 ? [] : [task],
          task_ids: index >= 40 ? [] : [task.id],
          quality_photo_sources: index === 1 ? [{ id: 521, number: 'QI-PHOTO-521' }] : [],
        }))
        const queryState = params.state
        const selected = scopedItems.filter((item) => {
          if (!queryState) return true
          if (queryState === 'open') return item.state !== 'closed'
          return item.state === (queryState === 'pending_plan' ? 'open' : queryState)
        })
        const pendingPlan = scopedItems.filter((item) => item.state === 'open').length
        const executing = scopedItems.filter((item) => item.state === 'executing').length
        const open = pendingPlan + executing
        const closed = scopedItems.length - open
        const pendingTasks = selected.some((item) => item.tasks.length) ? 1 : 0
        const data = {
          items: selected.slice(params.offset, params.offset + params.limit),
          tasks: [],
          orders: [],
          total: selected.length,
          pending_tasks: pendingTasks,
          affected_orders: selected.length ? 1 : 0,
          view_total: selected.length,
          open,
          closed,
          pending_plan: pendingPlan,
          executing,
        }
        return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
      })
      const sample = await readFile(new URL('../../../scripts/qa/fixtures/plush-products/views/cloud_bear-detail.jpg', import.meta.url))
      const photo = { id: 98321, owner_id: 521, owner_type: 'quality_inspection', file_name: '异常样件照片.jpg', mime_type: 'image/jpeg', file_size: sample.length }
      await page.route('**/rpc/attachment', (route) => {
        const { id, method, params } = route.request().postDataJSON()
        let data
        if (method === 'list_attachments' && params.owner_type === 'quality_inspection' && params.owner_id === photo.owner_id) {
          data = { attachments: [photo, { ...photo, id: 98322, file_name: '检验报告.pdf', mime_type: 'application/pdf' }] }
        } else if (method === 'download_attachment' && params.id === photo.id) {
          data = { attachment: { ...photo, content_base64: sample.toString('base64') } }
        } else {
          return route.fallback()
        }
        photoReads.push(method)
        return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: '', data } } })
      })
    },
    verify: async (page) => {
      const panel = page.getByRole('region', { name: '异常跟踪', exact: true })
      const toolbar = page.locator('.workflow-exceptions__controls')
      await panel.getByRole('button', { name: 'EX-DESKTOP-001', exact: true }).waitFor()
      assert.equal(await page.getByLabel('任务范围', { exact: true }).getByText('异常跟踪', { exact: true }).count(), 0)
      assert.equal(await page.getByLabel('跟踪内容', { exact: true }).getByText('异常跟踪', { exact: true }).count(), 1)
      assert.equal(await panel.locator('details, summary').count(), 0)
      assert.equal(await panel.locator('.erp-sliding-segmented').count(), 0, '统计和状态不再增加导航层')
      assert.equal(await page.getByLabel('异常关联入口', { exact: true }).count(), 0)
      assert.equal(await page.getByRole('button', { name: /^关联(?:待办|订单)/u }).count(), 0)
      const topGap = await panel.locator('.workflow-exceptions__list').evaluate((list) =>
        list.querySelector('thead').getBoundingClientRect().top - list.getBoundingClientRect().top
      )
      assert(topGap >= 0 && topGap < 5, '异常列表从表头开始，不留空的操作行')
      assert.equal(await page.getByLabel('跟踪内容', { exact: true }).evaluate((node) => getComputedStyle(node).borderTopWidth), '0px')
      const states = toolbar.getByRole('group', { name: '异常处理状态', exact: true })
      const counts = () => states.locator('.erp-filter-chip__count').allTextContents()
      const buttons = states.getByRole('button')
      const positions = () => buttons.evaluateAll((items) => items.map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect()
        return [x, y, width, height]
      }))
      assert.equal(await page.getByText('异常状态分布', { exact: true }).count(), 0)
      assert.deepEqual(await states.locator('.erp-filter-chip__label').allTextContents(),
        ['全部异常', '未处理完', '待定方案', '执行与复检中', '已处理完'])
      assert.deepEqual(await counts(), ['45', '40', '20', '20', '5'])
      await waitForFiniteAnimations(page)
      const initial = await positions()
      assert.equal(new Set(initial.map((box) => box[1])).size, 1)
      await states.getByRole('button', { name: /^待定方案/ }).click()
      await panel.getByRole('button', { name: 'EX-DESKTOP-003', exact: true }).waitFor()
      assert.equal(reads.at(-1).state, 'pending_plan')
      assert.equal(await panel.getByRole('button', { name: 'EX-DESKTOP-002', exact: true }).count(), 0)
      assert.deepEqual(await positions(), initial)
      await states.getByRole('button', { name: /^待定方案/, pressed: true }).press('Enter')
      await panel.getByRole('button', { name: 'EX-DESKTOP-002', exact: true }).waitFor()
      assert.equal(reads.at(-1).state, undefined)
      assert.equal(await states.getByRole('button', { name: /^全部异常/, pressed: true }).count(), 1)
      assert.equal(await panel.getByText(/共 \d+ 项异常/).count(), 0)
      await states.getByRole('button', { name: /^已处理完/ }).click()
      await panel.getByRole('button', { name: 'EX-DESKTOP-041', exact: true }).waitFor()
      assert.deepEqual(await counts(), ['45', '40', '20', '20', '5'])
      assert.equal(await panel.locator('.ant-table-tbody tr[data-row-key]').count(), 5)
      await states.getByRole('button', { name: /^执行与复检中/ }).press('Enter')
      await panel.getByRole('button', { name: 'EX-DESKTOP-002', exact: true }).waitFor()
      assert.equal(reads.at(-1).state, 'executing')
      assert.deepEqual(await counts(), ['45', '40', '20', '20', '5'])
      assert.deepEqual(await positions(), initial)
      const firstRecord = panel.locator('tr[data-row-key]').filter({ hasText: 'EX-DESKTOP-002' })
      await firstRecord.locator('td').nth(1).click()
      const detail = panel.getByRole('complementary', { name: '异常详情' })
      const entryURL = page.url()
      await detail.getByRole('region', { name: '处置记录', exact: true }).getByText(task.task_name, { exact: true }).waitFor()
      const reading = detail.getByRole('tablist', { name: '详情查阅' })
      const initialPosition = await reading.boundingBox()
      await reading.getByRole('tab', { name: '关联任务' }).click()
      await detail.getByRole('region', { name: '关联任务', exact: true }).getByText(task.task_name, { exact: true }).waitFor()
      assert.deepEqual(await reading.boundingBox(), initialPosition)
      assert.equal(await detail.getByText(task.task_name, { exact: true }).filter({ visible: true }).count(), 1)
      assert.equal(await firstRecord.getAttribute('data-selected'), 'true')
      const divider = panel.getByRole('slider', { name: '调整异常详情宽度' })
      await divider.waitFor()
      const startWidth = (await detail.boundingBox()).width
      await divider.press('ArrowLeft')
      await page.waitForFunction((start) => document.querySelector('.workflow-exceptions__record').getBoundingClientRect().width >= start + 19, startWidth)
      await divider.press('Enter')
      await page.waitForFunction((start) => Math.abs(document.querySelector('.workflow-exceptions__record').getBoundingClientRect().width - start) < 1, startWidth)
      const side = await detail.boundingBox()
      const list = await panel.locator('.workflow-exceptions__list').boundingBox()
      assert(side.x >= list.x + list.width, '宽屏详情在清单右侧')
      assert.deepEqual(photoReads, [])
      await reading.getByRole('tab', { name: '异常资料' }).click()
      assert.deepEqual(await reading.boundingBox(), initialPosition)
      await detail.getByText('异常样件照片.jpg', { exact: true }).waitFor()
      await detail.locator('.business-attachment-panel__thumbnail img').evaluate((image) => image.decode())
      assert.deepEqual(photoReads, ['list_attachments', 'download_attachment'])
      assert.equal(await detail.getByText('检验报告.pdf', { exact: true }).count(), 0)
      await reading.getByRole('tab', { name: '处置追溯' }).click()
      assert.equal(page.url(), entryURL)
      await panel.getByRole('button', { name: 'EX-DESKTOP-002', exact: true }).focus()
      await page.locator('.erp-admin-content').evaluate((node) => { node.scrollTop = 0 })
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'desktop-exceptions-4k.png') })
      await panel.getByRole('button', { name: 'EX-DESKTOP-004', exact: true }).click()
      assert.equal(await detail.getByText('质检照片').count(), 0)
      assert.equal(await detail.getByText('异常样件照片.jpg').count(), 0)
      const search = toolbar.getByLabel('搜索异常单号、订单、批次或原因')
      await search.fill('未提交的搜索草稿')
      const drawer = page.locator('.erp-task-action-drawer')
      const readTask = async () => {
        await detail.getByText('SO-EXCEPTION-001', { exact: true }).waitFor()
        await reading.getByRole('tab', { name: '关联任务' }).click()
        await detail.getByRole('button', { name: task.task_name, exact: true }).click()
        const taskRead = detail.getByRole('region', { name: '任务办理资料' })
        await taskRead.waitFor()
        assert.equal(await drawer.isVisible(), false)
        await taskRead.getByRole('button', { name: '去处理', exact: true }).click()
        await drawer.getByRole('button', { name: '返回异常跟踪', exact: true }).click()
        await drawer.waitFor({ state: 'hidden' })
      }
      await readTask()
      assert.equal(await states.getByRole('button', { name: /^执行与复检中/, pressed: true }).count(), 1)
      await detail.getByText('EX-DESKTOP-004', { exact: true }).waitFor()
      assert.equal(await search.inputValue(), '未提交的搜索草稿')
      await detail.getByRole('button', { name: '关闭异常详情' }).click()
      await detail.waitFor({ state: 'hidden' })
      assert.equal(await panel.getByRole('button', { name: 'EX-DESKTOP-004', exact: true }).evaluate((node) => document.activeElement === node), true)
      await states.getByRole('button', { name: /^未处理完/ }).click()
      await panel.getByRole('button', { name: 'EX-DESKTOP-001', exact: true }).waitFor()
      assert.deepEqual(await counts(), ['45', '40', '20', '20', '5'])
      await states.getByRole('button', { name: /^全部异常/ }).click()
      await panel.getByRole('button', { name: 'EX-DESKTOP-001', exact: true }).waitFor()
      await search.fill('无匹配')
      await search.press('Enter')
      await panel.getByText('当前条件下没有可跟踪的异常', { exact: true }).waitFor()
      assert.deepEqual(await counts(), ['0', '0', '0', '0', '0'])
      await search.fill('')
      await search.press('Enter')
      await panel.getByRole('button', { name: 'EX-DESKTOP-001', exact: true }).waitFor()
      assert.equal(await panel.getByRole('heading', { name: '异常跟踪', exact: true }).count(), 0)
      assert.equal(await panel.getByText('查看明细', { exact: true }).count(), 0)
      assert.equal(await toolbar.locator('.erp-business-operation-panel__search button').filter({ hasText: '刷新' }).count(), 0)
      const geometry = await page.locator('.erp-dashboard-task-board-card').evaluate((root) => ({
        centers: ['.workflow-exceptions__states', '.workflow-task-discovery', '.erp-business-operation-panel__search'].map((part) => {
          const box = root.querySelector('.workflow-exceptions__controls ' + part).getBoundingClientRect()
          return box.top + box.height / 2
        }),
        controlsToRecord: root.querySelector('.workflow-exceptions__list tbody tr').getBoundingClientRect().top - root.querySelector('.workflow-exceptions__controls .erp-business-operation-panel__search').getBoundingClientRect().top,
        overflow: root.scrollWidth - root.clientWidth,
      }))
      assert(Math.max(...geometry.centers) - Math.min(...geometry.centers) <= 2, JSON.stringify(geometry))
      assert(geometry.controlsToRecord < 150 && geometry.overflow <= 1, JSON.stringify(geometry))
      for (const width of [1440, 1280, 1024, 820, 560]) {
        await page.setViewportSize({ width, height: 900 })
        await waitForFiniteAnimations(page)
        const layout = await states.evaluate((strip) => {
          const root = strip.closest('.workflow-exceptions__controls')
          return {
            overflow: root.scrollWidth - root.clientWidth,
            clipped: strip.scrollWidth - strip.clientWidth,
            height: root.getBoundingClientRect().height,
          }
        })
        assert(layout.overflow <= 1 && layout.height <= 134, JSON.stringify({ width, layout }))
        if (width >= 1024) assert(layout.clipped <= 1, JSON.stringify({ width, layout }))
        if (width === 560) {
          assert(layout.clipped > 0, '窄屏覆盖横向滚动后的末项')
          await page.keyboard.press('Tab')
          await buttons.last().focus()
          await waitForFiniteAnimations(page)
          const last = await buttons.last().boundingBox()
          const strip = await states.boundingBox()
          assert.ok(await buttons.last().evaluate((button) => button === document.activeElement))
          assert(last.x >= strip.x - 1 && last.x + last.width <= strip.x + strip.width + 1, JSON.stringify({ last, strip }))
        }
        await page.screenshot({ path: path.join(outputDir, 'exception-filters-' + width + '.png') })
      }
      await page.setViewportSize({ width: 1920, height: 1080 })
      await waitForFiniteAnimations(page)
      await panel.locator('.ant-pagination-item-2').click()
      await panel.getByRole('button', { name: 'EX-DESKTOP-021', exact: true }).waitFor()
      assert.equal(reads.at(-1).offset, 20)
      assert.deepEqual(await counts(), ['45', '40', '20', '20', '5'])
      await verifyMobileNavigationMotion(page, assert, '.erp-task-tracking-views', 0)
      await page.locator('.erp-workflow-tracking-controls').getByPlaceholder('搜单号、任务、产品').waitFor()
      const labels = await page.getByRole('tablist', { name: '跟踪内容' }).getByRole('tab').allTextContents()
      const exceptionIndex = labels.indexOf('异常跟踪')
      assert.ok(exceptionIndex > 0)
      await verifyMobileNavigationMotion(page, assert, '.erp-task-tracking-views', exceptionIndex, true)
      await panel.getByRole('button', { name: 'EX-DESKTOP-021', exact: true }).waitFor()
      assert.equal(reads.at(-1).offset, 20, '切换追踪视图保留异常页码')
      failNext = true
      await page.getByRole('button', { name: '刷新当前页', exact: true }).click()
      await panel.getByText('已保留上次结果。', { exact: true }).waitFor()
      assert.equal(await panel.getByRole('button', { name: 'EX-DESKTOP-021', exact: true }).count(), 1)
      await panel.getByRole('button', { name: '重试', exact: true }).click()
      await panel.getByText('已保留上次结果。', { exact: true }).waitFor({ state: 'detached' })
      const selected = panel.getByRole('button', { name: 'EX-DESKTOP-021', exact: true })
      await selected.press('Enter')
      await readTask()
      await detail.getByText('EX-DESKTOP-021', { exact: true }).waitFor()
      assert.equal(await selected.getAttribute('aria-expanded'), 'true')
      assert.equal(reads.at(-1).offset, 20, '返回时保留异常页码和选中记录')
      await selectWorkCenterPageSize(page, panel.locator('.ant-pagination'), 50)
      await panel.getByRole('button', { name: 'EX-DESKTOP-001', exact: true }).waitFor()
      assert.equal(reads.at(-1).limit, 50)
      assert.equal(reads.at(-1).offset, 0)
      await panel.locator('.ant-pagination').getByText('第 1-45 条 / 共 45 条').waitFor()
      assert.ok(reads.every((params) => !('view' in params)), '查看异常关联信息不另查跨单明细')
    },
  }
}
