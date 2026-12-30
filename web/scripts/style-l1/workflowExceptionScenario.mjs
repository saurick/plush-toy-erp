import { readFile } from 'node:fs/promises'
import { createTaskDrawerAppearanceScenarios } from './taskDrawerAppearanceScenarios.mjs'
import { createQualitySourceActionScenarios } from './qualitySourceActionScenarios.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { selectWorkCenterPageSize } from './businessTableTools.mjs'

export function workflowExceptionScenario(deps) {
  const { assert, path, outputDir } = deps
  const base = createTaskDrawerAppearanceScenarios(deps)[0]
  const task = base.workflowTaskFixtures[0]
  const quality = createQualitySourceActionScenarios(deps).find((scenario) => scenario.name === 'quality-production-whole-batch-context')
  const inspection = quality.inspection
  const decision = {
    ...task, id: task.id + 1, task_code: `source-handoff-production-exception-${inspection.production_wip_batch_id}`, task_name: '决定质量异常处理方案',
    task_group: 'handoff_production_exception', owner_role_key: 'sales', required_capability_key: 'production.exception.submit',
    source_type: 'production_wip_batch', source_id: inspection.production_wip_batch_id, source_no: 'WIP-QUALITY-STYLE-L1',
    payload: {
      source_task_contract: 'workflow.source-task/v1', source_task_producer: 'fulfillment.source',
      source_task_intent_hash: 'a'.repeat(64), source_record_id: inspection.production_wip_batch_id,
      entry_path: `/erp/production/quality-inspections?quality_inspection_id=${inspection.id}`,
    },
  }
  const reads = []
  const photoReads = []
  let failNext = false
  return {
    ...base,
    name: 'erp-workflow-exceptions',
    workflowTaskFixtures: [task, decision],
    effectiveSession: {
      ...base.effectiveSession,
      actions: [...base.effectiveSession.actions, 'quality.inspection.read', 'production.exception.submit'],
      workflow_visible_owner_role_keys_by_capability: {
        ...base.effectiveSession.workflow_visible_owner_role_keys_by_capability,
        'workflow.task.read': ['warehouse', 'sales'],
      },
    },
    path: '/erp/task-board?view=exceptions',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: async (page) => {
      reads.length = 0
      photoReads.length = 0
      failNext = false
      await quality.beforeNavigate(page)
      await page.route('**/rpc/workflow', (route) => {
        const { id, method, params = {} } = route.request().postDataJSON()
        if (method === 'explain_action_access' && params.task_id === decision.id) {
          const data = { task_id: decision.id, source_access: { applicable: true, resolved: true, allowed: true }, actions: [{ action_key: 'complete', allowed: false, owner_role_matched: true }] }
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
        }
        if (method !== 'list_exceptions') return route.fallback()
        reads.push(params)
        if (failNext) {
          failNext = false
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '暂时无法读取异常跟踪信息', data: null } } })
        }
        const order = { id: 1, number: 'SO-EXCEPTION-001' }
        const scopedItems = Array.from({ length: params.keyword === '无匹配' ? 0 : 45 }, (_, index) => ({
          key: `quality:${index + 1}`,
          number: index === 5 ? 'WIP-1681-FINISHED_GOODS' : `EX-DESKTOP-${String(index + 1).padStart(3, '0')}`,
          state: index >= 40 ? 'closed' : index % 2 ? 'executing' : 'open',
          orders: [order],
          batch_no: 'WIP-EXCEPTION-001',
          reason: '批次颜色和尺寸与确认样不一致，须按确认的返工方案执行并重新检验。',
          disposition: 'REWORK',
          occurred_at: '2026-10-13T08:00:00Z',
          occurred_unix: 1791878400,
          snapshot_at: 1792011600,
          awaiting_recheck: index === 1,
          recheck_failures: index === 1 ? 1 : 0,
          tasks: index >= 40 ? [] : [{ ...(index === 5 ? decision : task), created_at: 1791882000 }],
          task_ids: index >= 40 ? [] : [index === 5 ? decision.id : task.id],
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
        const pendingTasks = new Set(selected.flatMap((item) => item.task_ids)).size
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
      const tabs = '.erp-task-board-scope-filter'
      const scopes = page.getByRole('tablist', { name: '任务范围', exact: true })
      assert.equal(await scopes.getByRole('tab', { name: '异常跟踪', selected: true }).count(), 1)
      assert.equal(await page.getByRole('tablist', { name: '跟踪内容' }).count(), 0)
      assert.equal(await panel.locator('details, summary').count(), 0)
      assert.equal(await panel.locator('.erp-sliding-segmented').count(), 0, '统计和状态不再增加导航层')
      assert.equal(await page.getByLabel('异常关联入口', { exact: true }).count(), 0)
      assert.equal(await page.getByRole('button', { name: /^关联(?:待办|订单)/u }).count(), 0)
      const topGap = await panel.locator('.workflow-exceptions__list').evaluate((list) =>
        list.querySelector('thead').getBoundingClientRect().top - list.getBoundingClientRect().top
      )
      assert(topGap >= 0 && topGap < 5, '异常列表从表头开始，不留空的操作行')
      assert.equal(await scopes.evaluate((node) => getComputedStyle(node).borderTopWidth), '0px')
      const states = toolbar.locator('.erp-business-operation-panel__command')
      const phases = states.getByRole('group', { name: '处置阶段', exact: true })
      const counts = () => states.locator('.erp-filter-chip__count').allTextContents()
      const buttons = states.locator('.erp-filter-chip')
      const positions = () => buttons.evaluateAll((items) => items.map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect()
        return [x, y, width, height]
      }))
      assert.equal(await page.getByText('异常状态分布', { exact: true }).count(), 0)
      assert.deepEqual(await states.locator('.erp-filter-chip__label').allTextContents(),
        ['全部异常', '未处理完', '待定方案', '执行与复检中', '已处理完'])
      const expectedCounts = ['45', '40', '20 · 44.44%', '20 · 44.44%', '5 · 11.11%']
      assert.deepEqual(await counts(), expectedCounts)
      await waitForFiniteAnimations(page)
      const initial = await positions()
      assert.equal(initial[0][1], initial[1][1])
      assert.equal(new Set(initial.slice(2).map((box) => box[1])).size, 1)
      const distribution = states.getByRole('group', { name: '异常处置阶段 · 合计 45 单' })
      assert.equal(await panel.locator('.erp-percentage-stack').count(), 0)
      assert.equal(await toolbar.locator('.erp-percentage-stack__values').count(), 0)
      const track = await distribution.boundingBox()
      assert(track.y > initial[0][1] && track.y + track.height <= initial[2][1])
      const pendingSegment = distribution.getByRole('button', { name: /待定方案 44.44%/u })
      await pendingSegment.click()
      await panel.getByRole('button', { name: 'EX-DESKTOP-003', exact: true }).waitFor()
      await states.getByRole('button', { name: /^待定方案/, pressed: true }).waitFor()
      assert.equal(await pendingSegment.getAttribute('aria-pressed'), 'true')
      assert.equal(reads.at(-1).state, 'pending_plan')
      await states.getByRole('button', { name: /^待定方案/ }).click()
      await panel.getByRole('button', { name: 'EX-DESKTOP-002', exact: true }).waitFor()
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
      assert.deepEqual(await counts(), expectedCounts)
      assert.equal(await panel.locator('.ant-table-tbody tr[data-row-key]').count(), 5)
      await states.getByRole('button', { name: /^执行与复检中/ }).press('Enter')
      await panel.getByRole('button', { name: 'EX-DESKTOP-002', exact: true }).waitFor()
      assert.equal(reads.at(-1).state, 'executing')
      assert.deepEqual(await counts(), expectedCounts)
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
      const longRow = panel.locator('tr[data-row-key="quality:6"]')
      const geometryCheck = await longRow.evaluate((row) => {
        const number = row.querySelector('[data-exception-record] > span')
        const copy = row.querySelector('.workflow-exceptions__number .erp-business-copy-button')
        const todo = row.querySelector('.workflow-exceptions__work')
        const range = document.createRange()
        range.selectNodeContents(number)
        return {
          gap: copy.getBoundingClientRect().left - range.getBoundingClientRect().right,
          clipped: todo.scrollWidth - todo.clientWidth,
          outside: todo.getBoundingClientRect().right - row.closest('.workflow-exceptions__list').getBoundingClientRect().right,
        }
      })
      assert(geometryCheck.gap >= 3 && geometryCheck.clipped <= 1 && geometryCheck.outside <= 1, JSON.stringify(geometryCheck))
      assert.match(await longRow.innerText(), /已滞留 37 小时/u)
      assert.match(await detail.locator('.workflow-exceptions__route [aria-current]').innerText(), /复检核销闭环/u)
      assert.match(await detail.locator('.workflow-exceptions__loop').innerText(), /复检不合格 ×1/u)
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
      await longRow.locator('td').nth(1).click()
      await reading.getByRole('tab', { name: '关联任务' }).click()
      await detail.getByRole('button', { name: decision.task_name, exact: true }).click()
      const quantity = detail.getByLabel('异常批次数量', { exact: true })
      await detail.getByText(/WIP-QUALITY-STYLE-L1 · 裁片/u).waitFor()
      await waitForFiniteAnimations(page)
      assert.equal(await quantity.isDisabled(), true)
      const body = detail.locator('.tracking-reading__body')
      const listTop = () => panel.locator('.workflow-exceptions__list').evaluate((node) => node.scrollTop)
      const originalListTop = await listTop()
      const bottom = await body.evaluate((node) => node.scrollHeight - node.clientHeight)
      assert(bottom > 0, '任务资料应超出右栏可视范围')
      // 不使用自动滚入视野的定位操作，确认滚轮确实落在表单内部。
      const wheelOver = async (control, delta, expected) => {
        const point = await control.evaluate((node) => {
          const rect = node.getBoundingClientRect()
          const x = rect.left + rect.width / 2
          const y = rect.top + rect.height / 2
          return node.contains(document.elementFromPoint(x, y)) ? { x, y } : null
        })
        assert.ok(point, '表单字段应在可视范围内')
        await page.mouse.move(point.x, point.y)
        await page.mouse.wheel(0, delta)
        await page.waitForFunction(({ node, expected }) => Math.abs(node.scrollTop - expected) <= 1,
          { node: await body.elementHandle(), expected }, { timeout: 2500 })
        assert.equal(await listTop(), originalListTop)
        assert.deepEqual(await reading.boundingBox(), initialPosition)
      }
      await wheelOver(detail.getByLabel('异常单号', { exact: true }), bottom + 100, bottom)
      await page.screenshot({ path: path.join(outputDir, 'exception-task-bottom.png') })
      await reading.getByRole('tab', { name: '处置追溯' }).click()
      await detail.getByRole('region', { name: '处置记录', exact: true }).waitFor()
      await reading.getByRole('tab', { name: '关联任务' }).click()
      await waitForFiniteAnimations(page)
      assert.ok(await quantity.evaluate((field) => {
        const form = field.closest('[data-business-form-page]')
        return form.clientHeight > 0 && form.scrollHeight <= form.clientHeight + 1
      }), '切回关联任务后，表单外框应完整包住内容')
      assert.equal(await body.evaluate((node) => node.scrollTop), bottom)
      await wheelOver(quantity, -bottom - 100, 0)
      await page.screenshot({ path: path.join(outputDir, 'exception-task-return.png') })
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
      assert.deepEqual(await counts(), expectedCounts)
      await states.getByRole('button', { name: /^全部异常/ }).click()
      await panel.getByRole('button', { name: 'EX-DESKTOP-001', exact: true }).waitFor()
      await search.fill('无匹配')
      await search.press('Enter')
      await panel.getByText('当前条件下没有可跟踪的异常', { exact: true }).waitFor()
      assert.deepEqual(await counts(), ['0', '0', '0', '0', '0'])
      assert.equal(await toolbar.locator('.erp-percentage-stack').count(), 0)
      await search.fill('')
      await search.press('Enter')
      await panel.getByRole('button', { name: 'EX-DESKTOP-001', exact: true }).waitFor()
      assert.equal(await panel.getByRole('heading', { name: '异常跟踪', exact: true }).count(), 0)
      assert.equal(await panel.getByText('查看明细', { exact: true }).count(), 0)
      assert.equal(await toolbar.locator('.erp-business-operation-panel__search button').filter({ hasText: '刷新' }).count(), 0)
      const geometry = await page.locator('.erp-dashboard-task-board-card').evaluate((root) => ({
        centers: ['.workflow-exceptions__states', '.workflow-task-discovery', '.erp-business-operation-panel__search'].map((part) => {
          const box = root.querySelector(`.workflow-exceptions__controls ${part}`).getBoundingClientRect()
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
        const layout = await phases.evaluate((strip) => {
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
          const strip = await phases.boundingBox()
          assert.ok(await buttons.last().evaluate((button) => button === document.activeElement))
          assert(last.x >= strip.x - 1 && last.x + last.width <= strip.x + strip.width + 1, JSON.stringify({ last, strip }))
        }
        await page.screenshot({ path: path.join(outputDir, `exception-filters-${width}.png`) })
      }
      await page.setViewportSize({ width: 1920, height: 1080 })
      await waitForFiniteAnimations(page)
      await panel.locator('.ant-pagination-item-2').click()
      await panel.getByRole('button', { name: 'EX-DESKTOP-021', exact: true }).waitFor()
      assert.equal(reads.at(-1).offset, 20)
      assert.deepEqual(await counts(), expectedCounts)
      const labels = await scopes.getByRole('tab').allTextContents()
      const flowIndex = labels.indexOf('流程追溯')
      const exceptionIndex = labels.indexOf('异常跟踪')
      assert.ok(flowIndex >= 0 && exceptionIndex > flowIndex)
      await verifyMobileNavigationMotion(page, assert, tabs, flowIndex)
      await page.locator('.erp-workflow-tracking-controls').getByPlaceholder('搜单号、任务、产品').waitFor()
      await verifyMobileNavigationMotion(page, assert, tabs, exceptionIndex, true)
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
