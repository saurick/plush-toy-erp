import { readFile, writeFile } from 'node:fs/promises'
import { PermissionCode } from '../../src/common/consts/permissions.generated.mjs'
import { summaryFixture } from './materialSummaryScenarios.mjs'
import { styleRpcResult } from './rpcMockResult.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { verifyMobileNavigationMotion as verifySlidingMotion } from './slidingMotionAssertions.mjs'

export function createMaterialReviewTrackingScenarios({ assert, path, outputDir, customerRuntimeEffectiveSession }) {
  return ['desktop', 'mobile'].map((surface) => {
    const mobile = surface === 'mobile'
    const actions = Object.values(PermissionCode)
    const now = 1790384400
    const label = 'SO-MATERIAL-UI'
    const permission = PermissionCode.ENGINEERING_MATERIAL_FINANCE_APPROVE
    const task = {
      id: 9452,
task_code: 'source-material-finance-review-51',
task_group: 'engineering_material_finance_review',
      task_name: '审核并批准采购用料',
source_type: 'engineering_material_request',
source_id: 51,
      source_no: label,
task_status_key: 'ready',
owner_role_key: 'finance',
required_capability_key: permission,
      created_at: now + 60,
      version: 1,
      due_at: now + 7200,
      assignee_id: 1,
      assignee_name: '财务核对人',
      discovery: { assignee_name: '财务核对人' },
      display_context: {
        available: true,
        source_no: label,
        items: [
        { kind: 'product', product_id: 901, name: '节庆毛绒礼盒', code: 'YS-261229V10', image_attachment_id: 8801 },
        { kind: 'product', product_id: 902, name: '小熊挂件', code: 'YS-261107V8' },
      ] },
      payload: { sales_order_id: 101, engineering_material_request_id: 51, source_task_contract: 'workflow.source-task/v1', source_task_producer: 'engineering_material_request.approval', source_task_intent_hash: 'a'.repeat(64) },
    }
    const current = {
      task_id: task.id,
task_name: task.task_name,
task_group: task.task_group,
node_instance_id: null,
      owner_role_key: 'finance',
assignee_name: '财务核对人',
status: 'ready',
required_capability_key: permission,
      created_at: now + 60,
completed_at: null,
due_at: null,
    }
    const boss = {
      ...current,
task_id: 9451,
task_name: '审核工程用料',
task_group: 'engineering_material_boss_review',
      owner_role_key: 'boss',
assignee_name: '',
status: 'done',
completed_at: now + 60,
    }
    const summary = {
      kind: 'material_review',
id: 51,
process_key: '',
title: '本次用料审批',
      source_type: task.source_type,
source_id: task.source_id,
source_no: label,
status: 'active',
resolution_kind: null,
      started_at: now,
updated_at: now + 60,
completed_at: null,
initiator_name: '工程提交人',
initiator_role_key: 'engineering',
      current_tasks: [current],
display_context: null,
    }
    const notes = Array.from({ length: 12 }, (_, index) => ({
      id: 100 + index,
task_id: task.id,
task_version: 1,
event_type: 'payload_refreshed',
      actor_role_key: 'finance',
actor_display_name: '财务核对人',
from_status_key: 'ready',
      to_status_key: 'ready',
created_at: now + 70 + index,
      reason: `第 ${index + 1} 项已核对，按更新后的材料规格和供应商报价准备审批。`,
    })).reverse()
    const request = { ...summaryFixture(), status: 'BOSS_APPROVED', boss_reviewed_at: '2026-09-26T01:01:00Z', version: 2 }
    let submitted = false
    let writes = 0
    let listTypes = []
    const trackedSummary = () => submitted
      ? { ...summary, current_tasks: [], status: 'completed', resolution_kind: 'succeeded', completed_at: now + 130 }
      : summary

    return {
      name: `material-review-tracking-${surface}`,
      path: mobile ? '/m/finance/tasks?tracking=visible&track_source_type=engineering_material_request&track_source_id=51' : '/erp/task-board?tracking=visible',
      auth: 'admin',
      viewport: mobile ? { width: 390, height: 844 } : { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      adminProfile: { erp_preferences: { appearance: { accent: 'mauve' } }, id: 1, username: 'style-l1-material-review', is_super_admin: true, permissions: actions, roles: [{ role_key: 'finance' }], menus: [{ key: 'task-board', path: '/erp/task-board' }] },
      effectiveSession: { ...customerRuntimeEffectiveSession, actions, roles: ['finance'], workPools: ['finance'], workflow_visible_owner_role_keys_by_capability: Object.fromEntries(actions.map((key) => [key, ['finance']])) },
      workflowTaskFixtures: [task],
      beforeNavigate: async (page) => {
        submitted = false; writes = 0; listTypes = []
        const reply = (route, id, data) => route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
        const photo = await readFile(new URL('../../../scripts/qa/fixtures/plush-products/cloud_bear.jpg', import.meta.url))
        await page.route('**/rpc/*', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method === 'download_attachment' && params.id === 8801) {
            return reply(route, id, { attachment: { id: 8801, owner_type: 'product', owner_id: 901, attachment_type: 'product_image', slot_key: 'primary', mime_type: 'image/jpeg', content_base64: photo.toString('base64') } })
          }
          return route.fallback()
        })
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method === 'explain_action_access' && params.task_id === task.id) {
            const source_access = { applicable: true, resolved: true, allowed: true, reason: '', reason_code: 'source_access_allowed' }
            const complete = { action_key: 'complete', allowed: !submitted, owner_role_matched: true, required_permission: permission }
            const actions = [complete]
            return reply(route, id, params.action_key ? { source_access, action: actions.find((item) => item.action_key === params.action_key) } : { task_id: task.id, source_access, actions })
          }
          if (method === 'get_task' && params.task_id === task.id && submitted) {
            return reply(route, id, { task: { ...task, task_status_key: 'done', version: 2, completed_at: now + 130 } })
          }
          if (method === 'get_task_handling_chain') {
            const completed = { ...task, id: 9451, task_name: boss.task_name, owner_role_key: 'boss', task_group: boss.task_group, task_status_key: 'done', completed_at: now + 60 }
            const blocker = { id: 9460, task_name: '到货复核', task_status_key: 'blocked', owner_role_key: 'quality', blocked_reason: '待核对修订版', discovery: { assignee_name: '林晓' }, source_type: 'purchase_receipt', source_no: 'DEMO-RCV-0042' }
            const pending = { ...blocker, id: 9461, task_name: '确认面料交期', owner_role_key: 'purchase', task_status_key: 'ready', blocked_reason: '', discovery: { assignee_name: '李华' } }
            const source = { key: 'sales:101', kind: 'sales_order', no: label }
            return reply(route, id, params.view === 'order'
              ? { items: [task, completed, pending, blocker], sources: [source], source_key: source.key, truncated: false }
              : { items: [task, completed], truncated: false })
          }
          if (method === 'list_tracking') {
            if (mobile) {
              assert.equal(params.scope, 'visible')
              assert.equal(params.source_type, 'engineering_material_request')
              assert.equal(params.source_id, 51)
            }
            listTypes.push(params.record_type)
            const items = params.record_type === 'task' ? [] : [trackedSummary()]
            return reply(route, id, { items, total: items.length, status_counts: submitted ? { active: 0, completed: items.length } : { active: items.length, completed: 0 }, limit: params.limit, offset: params.offset })
          }
          if (method === 'get_tracking') {
            assert.deepEqual(params, { kind: 'material_review', id: 51 })
            return reply(route, id, {
              tracking: {
                summary: trackedSummary(),
                current_task_access: submitted ? [] : [{ task_id: task.id, can_read: true, can_handle: true }],
                tasks: [boss, submitted ? { ...current, status: 'done', completed_at: now + 130 } : current],
                nodes: [],
events: [],
events_truncated: false,
next_event_id: 0,
                material_review: {
                  status: submitted ? 'APPROVED' : 'BOSS_APPROVED',
order_status: 'active',
                  submitted_at: now,
submitted_by_name: '工程提交人',
                  boss_reviewed_at: now + 60,
boss_reviewed_by_name: '老板审核人',
                  finance_reviewed_at: submitted ? now + 130 : null,
finance_reviewed_by_name: submitted ? '财务核对人' : '',
                  rejected_at: null,
rejected_by_name: '',
                },
              },
            })
          }
          if (method === 'list_task_events' && params.task_id === task.id) {
            return reply(route, id, { items: notes, truncated: false })
          }
          return route.fallback()
        })
        await page.route('**/rpc/sales_order', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method === 'list_engineering_material_requests') {
            assert.equal(params.keyword, request.order_no)
            return reply(route, id, { total: 3,
items: [
              { id: 50, sales_order_id: 101, order_no: label, status: 'REJECTED', submitted_at: '2026-09-24T01:00:00Z' },
              { id: 49, sales_order_id: 99, order_no: label, status: 'REJECTED', submitted_at: '2026-09-25T01:00:00Z' },
              { id: request.id, sales_order_id: request.sales_order_id, order_no: label, status: request.status, submitted_at: request.submitted_at },
            ] })
          }
          if (method === 'get_engineering_material_request') {
            assert.equal(params.request_id, 51)
            return reply(route, id, request)
          }
          if (method === 'finance_review_engineering_material_request') {
            writes += 1
            assert.equal(params.note, '报价和数量已核对')
            assert.equal(params.expected_version, 2)
            submitted = true
            return reply(route, id, { ...request, status: 'APPROVED', version: 3, purchase_orders: [{ id: 888, purchase_order_no: 'PO-MATERIAL-UI', supplier_id: 1, supplier_name: '模拟材料厂商' }] })
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        const modes = page.getByRole('tablist', { name: '跟踪内容', exact: true })
        if (mobile) {
          await page.getByText('当前单据的流转记录', { exact: true }).waitFor()
          assert.equal(await modes.count(), 0)
          assert.equal(await page.getByRole('button', { name: '清除单据范围', exact: true }).count(), 0)
        } else {
          await modes.getByRole('tab', { name: '流程追溯', selected: true }).waitFor()
          assert.deepEqual(await modes.getByRole('tab').allTextContents(), ['流程追溯', '异常跟踪'])
        }
        const tracking = page.getByRole(mobile ? 'dialog' : 'region', { name: mobile ? '流程跟踪' : '流程详情', exact: true })
        if (mobile) await page.getByRole('button', { name: new RegExp(label, 'u') }).click()
        const currentProgress = tracking.getByRole('group', { name: '当前进度' })
        await currentProgress.getByText('财务核对人', { exact: false }).waitFor()
        await waitForFiniteAnimations(page)
        if (!mobile) {
          const original = page.url()
          await tracking.getByRole('tab', { name: '同单及关联事项' }).click()
          const rounds = tracking.getByRole('region', { name: '同单用料申请' })
          await rounds.getByRole('heading', { name: '第 2 次送审 · 16 种材料' }).waitFor()
          assert.match(await rounds.getByRole('button', { name: /上次申请/ }).textContent(), /09\/24/u)
          await rounds.getByRole('region', { name: '用料核对' }).waitFor()
          assert.equal(page.url(), original)
          await tracking.getByRole('tab', { name: '流程追溯', exact: true }).click()
        }
        await page.screenshot({ path: path.join(outputDir, `material-review-tracking-${surface}-progress.png`) })
        await tracking.getByRole('button', { name: /老板审核/u }).click()
        const inspected = tracking.getByRole('group', { name: '所选环节' })
        assert.match(await inspected.innerText(), /老板审核人/u)
        assert.match(await currentProgress.innerText(), /财务/u)
        const openTask = () => tracking.getByRole('button', { name: /^去审批/u }).click()
        await openTask()
        const steps = page.getByRole('tablist', { name: '任务处理步骤', exact: true })
        await steps.getByRole('tab', { name: '任务详情', selected: true }).waitFor()
        assert.equal(await steps.getByRole('tab', { name: /结果回执/u }).count(), 0)
        const info = page.locator('.workflow-task-information:visible')
        const overview = info.getByRole('region', { name: '任务信息', exact: true })
        const flow = info.getByRole('region', { name: '任务处理链', exact: true })
        const records = info.getByRole('heading', { name: '本任务处理记录', exact: true })
        await overview.waitFor()
        await flow.waitFor()
        await steps.getByRole('tab', { name: '处理记录' }).click()
        await records.waitFor()
        await steps.getByRole('tab', { name: '同单关联' }).click()
        await waitForFiniteAnimations(page)
        assert.equal(await info.getByRole('navigation', { name: '任务信息目录', includeHidden: true }).count(), 0)
        const peers = flow.getByRole('region', { name: '相关工作', exact: true })
        if (!mobile) {
          const selector = '.erp-task-action-drawer [aria-label="任务处理步骤"]'
          const tabs = page.locator(selector)
          const measure = () => tabs.evaluate((strip) => {
            const scroller = strip.closest('.app-panel-content').querySelector('.app-panel-body')
            const boxes = [scroller, strip, ...strip.querySelectorAll('[role="tab"]')].map((el) => {
              const { x, y, width, height } = el.getBoundingClientRect()
              return [x, y, width, height]
            })
            return { boxes, top: scroller.scrollTop }
          })
          const timeline = flow.getByRole('list', { name: '本次流程步骤' })
          await timeline.waitFor()
          const originalFlow = await timeline.elementHandle()
          await tabs.evaluate((strip) => { strip.closest('.app-panel-content').querySelector('.app-panel-body').scrollTop = 72 })
          const start = await measure()
          assert.equal(start.top, 72)
          const frames = []
          const switchTo = async (index, reduced = false) => {
            const motion = await verifySlidingMotion(page, assert, selector, index, reduced)
            frames.push({ index, reduced, before: motion.before, boxes: motion.frames.map((frame) => frame.box) })
            assert.deepEqual((await measure()).boxes, start.boxes)
          }
          await switchTo(2)
          await switchTo(1)
          await peers.getByText(/待核对修订版/u).waitFor({ timeout: 7000 })
          assert.deepEqual((await measure()).boxes, start.boxes)
          const originalPeers = await peers.elementHandle()
          await switchTo(0)
          await steps.getByRole('tab', { name: '任务详情', selected: true }).waitFor()
          await info.locator('.workflow-task-info-card__details').waitFor()
          await page.screenshot({ path: path.join(outputDir, 'task-reading-data.png') })
          await switchTo(1)
          assert.equal(await peers.evaluate((el, original) => el === original, originalPeers), true)
          assert.deepEqual((await measure()).boxes, start.boxes)
          const related = tabs.getByRole('tab', { name: '同单关联' })
          await related.press('ArrowLeft')
          const data = tabs.getByRole('tab', { name: '任务详情', selected: true })
          assert.ok(await data.evaluate((el) => el === document.activeElement))
          await data.press('ArrowRight')
          assert.ok(await related.evaluate((el) => el === document.activeElement))
          await switchTo(2, true)
          await switchTo(1, true)
          assert.equal(await timeline.evaluate((el, original) => el === original, originalFlow), true)
          await writeFile(path.join(outputDir, 'task-reading-motion.json'), JSON.stringify({ start, frames }, null, 2))
          await tabs.evaluate((strip) => { strip.closest('.app-panel-content').querySelector('.app-panel-body').scrollTop = 0 })
        } else {
          await peers.getByText(/待核对修订版/u).waitFor({ timeout: 7000 })
        }
        await steps.getByRole('tab', { name: '任务详情' }).click()
        const check = info.getByRole('region', { name: '用料核对' })
        const firstRow = check.locator('tbody tr').first()
        assert.match((await firstRow.innerText()).replace(/\s+/gu, ''), /171\.7.*180\.285.*\+8\.585/u)
        assert.equal(await page.getByRole('button', { name: '查看材料汇总' }).count(), 1)
        const infoTop = (await info.boundingBox()).y
        const overviewTop = (await overview.boundingBox()).y
        assert.ok(Math.abs(overviewTop - infoTop) <= 1, '任务概况直接出现在正文顶部')
        await page.screenshot({ path: path.join(outputDir, `material-review-tracking-${surface}-task-information.png`) })

        const density = await info.evaluate((node) => {
          const nav = document.querySelector('[role="tablist"][aria-label="任务处理步骤"]')
          const card = node.querySelector('.workflow-material-check')
          const tools = [...card.querySelectorAll('.workflow-material-check__actions button')].map((button) => button.getBoundingClientRect())
          const end = node.querySelector('.workflow-task-info-card').getBoundingClientRect().bottom
          return { top: nav.getBoundingClientRect().height, center: tools.map((rect) => rect.top + rect.height / 2), end, viewport: innerHeight }
        })
        assert.ok(density.top <= 48 && density.center.length >= 2, JSON.stringify(density))
        assert.ok(Math.max(...density.center) - Math.min(...density.center) < 3, JSON.stringify(density))
        assert.ok(density.end <= density.viewport, JSON.stringify(density))
        await steps.getByRole('tab', { name: '处理记录' }).click()
        const taskHistory = info.getByRole('heading', { name: '本任务处理记录', exact: true })
        await taskHistory.scrollIntoViewIfNeeded()
        const recordBox = await taskHistory.boundingBox()
        assert.ok(recordBox && recordBox.y >= 0 && recordBox.y + recordBox.height <= page.viewportSize().height)
        const stepLabels = () => flow.locator('.workflow-task-steps li').evaluateAll((steps) =>
          steps.map((step) => step.querySelector('strong').textContent + step.querySelector('small').textContent)
        )
        const stepsBefore = await stepLabels()
        assert.deepEqual(stepsBefore, ['用料汇总已自动送审', '老板审核已通过', '财务审核待审批'])
        const anchor = page.url()
        await steps.getByRole('tab', { name: '同单关联' }).click()
        await peers.getByRole('tabpanel').first().waitFor()
        await peers.locator('[data-task-row="9460"] .workflow-task-progress-tree__detail').waitFor()
        await page.screenshot({ path: path.join(outputDir, `material-review-${surface}-related.png`), animations: 'disabled' })
        assert.equal(page.url(), anchor)
        const area = flow.getByRole('region', { name: '流程详情', exact: true })
        const url = page.url()
        await area.waitFor()
        const nodes = area.getByRole('list', { name: '本次流程步骤' })
        await nodes.getByText('老板审核人', { exact: true }).waitFor({ timeout: 8000 })
        assert.equal(await overview.isVisible(), true)
        assert.deepEqual(await stepLabels(), stepsBefore)
        assert.deepEqual(await nodes.evaluate((list) => [...list.children].map((row) => {
          const title = row.querySelector('strong')
          return title.textContent + title.nextElementSibling.textContent
        })), stepsBefore)
        assert.equal(await nodes.locator('li[aria-current="step"]').getByText('财务核对人', { exact: false }).count(), 1)
        assert.equal(page.url(), url)
        const verifyFlow = async (width) => {
          const dimensions = await nodes.evaluate((list) => ({
            width: list.clientWidth,
            scroll: list.scrollWidth,
            labels: Array.from(list.querySelectorAll('strong')).map((el) => [el.innerText, el.getBoundingClientRect().height]),
            dates: Array.from(list.querySelectorAll('time')).map((el) => [el.innerText, el.getBoundingClientRect().height]),
          }))
          assert.ok(dimensions.width >= width && dimensions.scroll <= dimensions.width + 1, JSON.stringify(dimensions))
          assert.ok(dimensions.labels.length >= 3 && dimensions.labels.every(([, height]) => height < 55), JSON.stringify(dimensions))
          assert.ok(dimensions.dates.length >= 2 && dimensions.dates.every(([, height]) => height < 30), JSON.stringify(dimensions))
        }
        await verifyFlow(mobile ? 280 : 500)
        await nodes.scrollIntoViewIfNeeded()
        await page.screenshot({ path: path.join(outputDir, `material-review-${surface}-inline.png`), animations: 'disabled' })
        if (mobile) {
          await page.setViewportSize({ width: 320, height: 720 })
          await verifyFlow(220)
          await check.scrollIntoViewIfNeeded()
          const scroller = check.getByRole('region', { name: '用量比较' })
          await scroller.focus()
          await scroller.press('End')
          await page.waitForFunction(() => {
            const table = document.querySelector('.workflow-material-check__scroll')
            return table.scrollTop > 0 && Math.abs(table.scrollHeight - table.scrollTop - table.clientHeight) <= 1
          })
          assert.equal(await check.locator('tbody tr').count(), 16)
          const comparison = await check.locator('table').evaluate((table) => ({
            width: table.scrollWidth,
            available: table.parentElement.clientWidth,
            values: Array.from(table.tBodies[0].rows).flatMap((row) => Array.from(row.cells).slice(1).map((cell) => {
              const range = document.createRange()
              range.selectNodeContents(cell)
              return { value: cell.innerText, height: range.getBoundingClientRect().height, line: parseFloat(getComputedStyle(cell).lineHeight) }
            })),
          }))
          assert.ok(comparison.width <= comparison.available + 1 && comparison.values.every((v) => v.height <= v.line + 1), JSON.stringify(comparison))
          assert.ok(comparison.values.some((v) => v.value.trim() === '180.285'))
          await page.screenshot({ path: path.join(outputDir, 'material-review-320-precision.png'), animations: 'disabled' })
          await nodes.scrollIntoViewIfNeeded()
          await page.screenshot({ path: path.join(outputDir, 'material-review-inline-320.png'), animations: 'disabled' })
          await page.setViewportSize({ width: 390, height: 844 })
        }
        assert.equal(await area.isVisible(), true)
        assert.deepEqual(await stepLabels(), stepsBefore)
        assert.equal(writes, 0)
        await steps.getByRole('tab', { name: '任务详情' }).click()
        const choice = info.getByRole('group', { name: '选择审批意见' })
        await choice.getByRole('button', { name: '退回', exact: true }).click()
        const radio = page.locator('.erp-material-task-action:visible').getByRole('radio', { name: '退回工程' })
        await radio.waitFor({ timeout: 9000 })
        assert.equal(await radio.isChecked(), true)
        await page.getByRole('button', { name: '确认退回工程', exact: true }).click()
        await page.getByText('请填写退回原因', { exact: false }).first().waitFor({ timeout: 6000 })
        assert.equal(writes, 0)
        await steps.getByRole('tab', { name: '任务详情' }).click()
        await waitForFiniteAnimations(page)
        await choice.getByRole('button', { name: '同意', exact: true }).click()
        const approve = page.locator('.erp-material-task-action:visible').getByRole('radio', { name: '审批通过' })
        await page.waitForFunction(() => document.querySelector('.erp-material-task-action input[value="approve"]')?.checked, null, { timeout: 8000 })
        assert.equal(await approve.isChecked(), true)
        assert.equal(writes, 0)
        await steps.getByRole('tab', { name: '处理记录' }).click()
        await waitForFiniteAnimations(page)
        await info.locator('.workflow-task-event-trail__body').first().waitFor()
        const informationScrollTop = () => info.evaluate((root) =>
          root.closest('.app-panel-body, .mobile-role-tasks-page__detail-main').scrollTop
        )
        await info.getByRole('list', { name: '本任务处理记录，最近在前，按时间倒序', exact: true })
          .getByRole('listitem').last().scrollIntoViewIfNeeded()
        await waitForFiniteAnimations(page)
        const readingPosition = await informationScrollTop()
        assert.ok(readingPosition > 0, '长任务信息可滚动查看处理记录')

        const handling = () => steps.getByRole('tab', { name: '任务详情' }).click()
        const backToInfo = () => steps.getByRole('tab', { name: '处理记录' }).click()
        const note = page.locator('.erp-material-task-action:visible textarea')
        if (mobile) await handling()
        else {
          // Locator.click scrolls a sticky tab's original box into view before dispatching the pointer.
          // Hit the visible tab to verify the actual reading position across a real click.
          const point = await steps.getByRole('tab', { name: '任务详情' }).evaluate((tab) => {
            const box = tab.getBoundingClientRect()
            const x = box.left + box.width / 2
            const y = box.top + box.height / 2
            return { x, y, hit: tab.contains(document.elementFromPoint(x, y)) }
          })
          assert.equal(point.hit, true)
          await page.mouse.click(point.x, point.y)
        }
        await note.fill('报价和数量已核对', { timeout: 12000 })
        await backToInfo()
        await waitForFiniteAnimations(page)
        const restored = await informationScrollTop()
        assert.ok(Math.abs(restored - readingPosition) <= 2, `返回任务信息应恢复滚动位置 ${readingPosition}，实际 ${restored}`)
        await handling()
        assert.equal(await note.inputValue(), '报价和数量已核对')
        if (mobile) await backToInfo()
        await page.getByRole('button', { name: mobile ? '返回流程跟踪' : '返回流程', exact: true }).click()
        await inspected.waitFor()
        assert.match(await inspected.innerText(), /老板审核人/u)
        if (mobile) await inspected.getByRole('button', { name: '回到当前环节', exact: true }).click()
        else await tracking.getByRole('button', { name: /老板审核/u }).click()
        await openTask()
        await handling()
        await note.waitFor()
        assert.equal(await note.inputValue(), '报价和数量已核对')
        assert.equal(writes, 0)
        await page.getByRole('button', { name: '批准并生成采购订单', exact: true }).click()
        const receipt = mobile ? page.getByTestId('mobile-task-receipt-screen') : page.getByTestId('workflow-task-action-receipt')
        await receipt.waitFor()
        assert.match(await receipt.innerText(), /已生成 1 张采购订单/u)
        assert.equal(writes, 1)
        assert.deepEqual([...new Set(listTypes)].sort(), ['flow'])
        await page.screenshot({ path: path.join(outputDir, `material-review-tracking-${surface}-receipt.png`) })
        await page.getByRole('button', { name: mobile ? '返回流程跟踪' : '返回流程', exact: true }).first().click()
        await currentProgress.getByText('已批准采购', { exact: true }).waitFor()
      },
    }
  })
}
