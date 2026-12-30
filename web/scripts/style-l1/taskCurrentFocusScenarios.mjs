import fs from 'node:fs/promises'
import { workflowOrderScopeFixture } from '../test/workflowOrderScopeFixture.mjs'
import { assertTaskCopy, assertTaskMenuCopy, clickTaskCardContent } from './taskCopyAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { summaryFixture } from './materialSummaryScenarios.mjs'
import { assertTaskEventTrailMarkers } from './taskEventTrailAssertions.mjs'

async function openEngineeringTask(page, mobile) {
  const open = page.getByRole('button', { name: '查看工程资料详情', exact: true })
  if (!mobile) return open.click()
  await open.waitFor()
  const card = page.locator('[data-mobile-task-id="714"]')
  await clickTaskCardContent(card, card.getByText('工程资料', { exact: true }))
}

export function createTaskCurrentFocusScenarios({ assert, path, outputDir, customerRuntimeEffectiveSession }) {
  return ['desktop', 'mobile'].flatMap((surface) => ['light', 'dark'].map((themeMode) => {
    const mobile = surface === 'mobile'
    const blocked = themeMode === 'dark'
    const sourceNo = blocked ? 'SO-FOCUS-001-LONG-BUSINESS-REFERENCE-20261017' : 'SO-FOCUS-001'
    const productCode = blocked ? '27007#-LONG-PRODUCT-REFERENCE-20261017' : '27007#'
    const ended = [
      { id: 711, node_key: 'submit_sales_order', node_type: 'domain_command', status: 'completed' },
      { id: 712, node_key: 'order_approval', node_type: 'approval', status: 'completed' },
    ].map((node, index) => ({ ...node, process_instance_id: 710, attempt: 1, version: 1, started_at: 1790085600 + index * 20, completed_at: 1790085610 + index * 20 }))
    const current = { id: 713, process_instance_id: 710, node_key: 'engineering_data', node_type: 'human_task', status: blocked ? 'blocked' : 'active', attempt: 1, version: 1 }
    const context = {
      source: { type: 'sales_order', id: 701, no: sourceNo },
      process_instance: { id: 710, process_key: 'sales_order_acceptance', process_version: 'v1', status: blocked ? 'blocked' : 'active', started_at: 1790085600 },
      nodes: [...ended, current],
current_nodes: [current],
completed_nodes: ended,
linked_node: current,
      current_responsibilities: [{ node_instance_id: current.id, owner_role_key: 'engineering' }],
approval_form: null,
    }
    const fixture = {
      id: 714,
version: 2,
task_code: 'STYLE-L1-CURRENT-FOCUS',
task_name: '工程资料',
task_group: 'engineering_data',
      task_status_key: blocked ? 'blocked' : 'ready',
owner_role_key: 'engineering',
assignee_id: null,
      source_type: 'sales_order',
source_id: 701,
source_no: sourceNo,
created_at: 1790085600,
      due_at: Math.floor(Date.now() / 1000) + (blocked ? -3600 : 3600),
      required_capability_key: 'workflow.task.complete',
process_instance_id: 710,
process_node_instance_id: current.id,
      blocked_reason: blocked ? '物料规格待补齐，需业务岗位核对。' : '',
      display_context: { available: true,
source_no: sourceNo,
items: [
        { kind: 'product', product_id: 7, name: blocked ? '海盐企鹅礼盒（可拆卸挂件、加长规格与多语言包装说明）' : '海盐企鹅', code: productCode, style_no: 'PENGUIN-7', image_attachment_id: blocked ? 0 : 8801 },
        { kind: 'product', product_id: 2, name: '海盐企鹅挂件', code: '27007-GJ', image_attachment_id: 0 },
      ] },
processContext: context,
    }
    const actions = ['workflow.task.read', 'workflow.task.update', 'workflow.task.complete', 'workflow.task.reject', 'workflow.task.urge', 'sales_order.read', 'engineering.material.read', 'product.read', 'mobile.engineering.access']
    const effectiveSession = {
      ...customerRuntimeEffectiveSession,
configRevision: 'style-l1-current-focus',
roles: ['engineering'],
pages: ['task-board', 'sales-orders'],
workPools: ['engineering'],
actions,
      workflow_visible_owner_role_keys_by_capability: Object.fromEntries(actions.filter((key) => key.startsWith('workflow.task.')).map((key) => [key, ['engineering']])),
    }
    let processReads = 0
    let failProcessRead = !blocked
    const handlingReads = []
    let summaryReads = 0
    const summaryWrites = []
    return {
      name: `task-current-focus-${surface}-${themeMode}`,
      path: mobile ? '/m/engineering/tasks' : '/erp/task-board',
auth: 'admin',
customerKey: 'yoyoosun',
themeMode,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1920, height: 1080 },
deviceScaleFactor: mobile ? 1 : 2,
      effectiveSession,
      adminProfile: { id: 1, username: 'style-l1-current-focus', is_super_admin: false, roles: [{ role_key: 'engineering', name: '工程' }], permissions: actions, menus: [{ key: 'task-board', label: '任务管理', path: '/erp/task-board', required_any: ['workflow.task.read'], required_all: [] }, { key: 'sales-orders', label: '销售订单', path: '/erp/sales/project-orders/sales-orders', required_any: ['sales_order.read'], required_all: [] }] },
      workflowTaskFixtures: [fixture],
      beforeNavigate: async (page) => {
        processReads = 0; handlingReads.length = 0; failProcessRead = !blocked
        summaryReads = 0; summaryWrites.length = 0
        await page.route('**/rpc/sales_order', async (route) => {
          const body = route.request().postDataJSON()
          if (body?.method !== 'get_engineering_material_request') {
            if (/submit|review|update|create|delete/u.test(body?.method || '')) summaryWrites.push(body.method)
            return route.fallback()
          }
          summaryReads++
          assert.equal(body.params.sales_order_id, fixture.source_id)
          return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: 0, data: { ...summaryFixture(), sales_order_id: fixture.source_id, order_no: sourceNo } } } })
        })
        await page.route('**/rpc/workflow', async (route) => {
          const body = route.request().postDataJSON()
          if (body?.method === 'list_task_events' && body.params.task_id === fixture.id) {
            const items = [
              { id: 722, event_type: blocked ? 'status_changed' : 'payload_refreshed', from_status_key: 'ready', to_status_key: fixture.task_status_key, created_at: 1790085690, actor_display_name: '工程演示人员', actor_role_key: 'engineering', task_version: 2, reason: blocked ? fixture.blocked_reason.repeat(5) : '已补充任务资料，原办理记录保留。' },
              { id: 721, event_type: 'created', created_at: 1790085600, to_status_key: 'ready', task_version: 1 },
            ]
            return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: 0, data: { items: items.map((item) => ({ ...item, task_id: fixture.id, ...(body.params.scope === 'flow' ? { task: { id: fixture.id, task_name: fixture.task_name, task_group: fixture.task_group, owner_role_key: fixture.owner_role_key, required_capability_key: fixture.required_capability_key, source_type: fixture.source_type, source_id: fixture.source_id } } : {}) })), truncated: false } } } })
          }
          if (body?.method === 'explain_action_access' && body.params.task_id === fixture.id) {
            const permitted = blocked ? ['resume', 'urge'] : ['complete', 'block', 'reject', 'urge']
            const actions = ['complete', 'block', 'reject', 'resume', 'urge'].map((key) => ({ action_key: key, allowed: permitted.includes(key), required_permission: key === 'complete' ? 'workflow.task.complete' : 'workflow.task.update', owner_role_key: 'engineering', reason: permitted.includes(key) ? '' : '当前状态不可办理', reason_code: permitted.includes(key) ? 'allowed' : 'invalid_task_status' }))
            const source_access = { applicable: true, resolved: true, allowed: true, reason: '', reason_code: 'source_access_allowed' }
            return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: 0, data: body.params.action_key ? { source_access, action: actions.find((item) => item.action_key === body.params.action_key) } : { task_id: fixture.id, source_access, actions } } } })
          }
          if (body?.method === 'get_task_process_context' && body.params.task_id === fixture.id) {
            processReads++
            if (failProcessRead) { failProcessRead = false; return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: 500, message: '读取失败' } } }) }
            return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: 0, data: { process_context: context } } } })
          }
          if (body?.method === 'get_task_handling_chain') {
            handlingReads.push(body.params.view)
            return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: 0, data: { items: [fixture, { ...fixture, id: fixture.id + 1, task_name: '核对工艺资料', task_status_key: 'ready', blocked_reason: '' }], truncated: false, ...(body.params.view === 'order' ? workflowOrderScopeFixture(sourceNo) : {}) } } } })
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        await openEngineeringTask(page, mobile)
        const detail = mobile ? page.getByTestId('mobile-task-detail-screen') : page.locator('.erp-task-action-drawer')
        const currentSummary = detail.locator('.workflow-task-current')
        await currentSummary.waitFor()
        const reading = page.getByRole('tablist', { name: '任务处理步骤' })
        const select = (name) => reading.getByRole('tab', { name, exact: true }).click()
        assert.deepEqual(handlingReads, [], '打开任务详情不预读关联清单')
        if (blocked) assert.match(await currentSummary.innerText(), /物料规格待补齐/u)
        await select('同单关联')
        if (!blocked) {
          await detail.getByText('暂时无法读取任务处理链，请重新读取。', { exact: true }).waitFor()
          await detail.getByRole('button', { name: '重新读取', exact: true }).click()
        }
        const chain = detail.getByTestId(mobile ? 'mobile-task-process-context' : 'workflow-task-handling-chain')
        const openTracking = chain.getByRole('region', { name: '流程详情', exact: true })
        await openTracking.waitFor()
        assert.equal(await chain.locator('.workflow-process-stage__list').count(), 0, '任务进度使用统一的流程详情')
        if (!blocked) assert.equal(processReads, 2, '进度读取失败后只重读进度')
        await select('任务详情')
        const currentStep = currentSummary.locator('.workflow-task-info-step')
        const deadline = currentSummary.locator('[data-task-time="due"]')
        assert.equal(await deadline.getAttribute('data-tone'), blocked ? 'danger' : 'warning')
        assert.match(await deadline.innerText(), blocked ? /已超时/u : /即将到期/u)
        const colors = await deadline.evaluate((el) => ['dt svg', 'time'].map((selector) => getComputedStyle(el.querySelector(selector)).color))
        assert.equal(colors[0], colors[1])
        assert.equal(await currentSummary.locator('dt [data-icon="team"]').count(), 1)
        assert.equal(await currentStep.textContent(), '业务流程：第3步')
        const currentStepStyle = await currentStep.locator('.workflow-task-current__step-number').evaluate((el) => {
          const rect = el.getBoundingClientRect()
          const parent = el.parentElement.getBoundingClientRect()
          const style = getComputedStyle(el)
          return { width: rect.width, height: rect.height, borderWidth: style.borderTopWidth, borderStyle: style.borderTopStyle, radius: style.borderTopLeftRadius, themed: style.borderTopColor === style.color, centerOffset: Math.abs(rect.top + rect.height / 2 - parent.top - parent.height / 2) }
        })
        const { centerOffset, ...circleStyle } = currentStepStyle
        assert.deepEqual(circleStyle, { width: 20, height: 20, borderWidth: '1px', borderStyle: 'solid', radius: '50%', themed: true })
        assert.ok(centerOffset <= 1, JSON.stringify(currentStepStyle))
        await select('同单关联')
        await chain.getByRole('tablist', { name: '相关工作分类' }).waitFor()
        assert.ok(await chain.locator('[data-task-row]:visible').count() > 0)
        assert.deepEqual([...new Set(handlingReads)].sort(), ['order', 'task'])
        const readsAtOpen = handlingReads.length
        if (!mobile) {
          const footer = detail.locator('.workflow-task-processing__actions')
          const position = await reading.boundingBox()
          assert.equal(await footer.isVisible(), false)
          await reading.getByRole('tab', { name: '任务详情' }).click()
          await detail.getByRole('region', { name: '业务资料', exact: true }).waitFor()
          assert.deepEqual(await reading.boundingBox(), position)
          assert.equal(await footer.isVisible(), true)
          await reading.getByRole('tab', { name: '同单关联' }).click()
          await chain.getByRole('tablist', { name: '相关工作分类' }).waitFor()
          assert.deepEqual(await reading.boundingBox(), position)
        }
        assert.equal(await openTracking.isVisible(), true)
        await select('处理记录')
        const records = detail.getByTestId('workflow-task-event-trail')
        await records.getByRole('heading', { name: '本任务处理记录', exact: true }).waitFor()
        assert.equal(await records.locator('details, summary').count(), 0)
        await records.locator('.workflow-task-event-trail__body').first().waitFor()
        assert.match(await records.locator('.workflow-task-event-trail__head').innerText(), /2 条/u)
        assert.doesNotMatch(await records.locator('.workflow-task-event-trail__head').innerText(), /最近在前|从早到晚/u)
        assert.equal(await records.locator('select, [role="combobox"]').count(), 0)
        assert.equal(await records.locator('.workflow-task-event-trail__latest').count(), 0)
        assert.match(await records.locator('li').first().innerText(), blocked ? /任务受阻/u : /任务信息已更新/u)
        assert.match(await records.locator('li').last().innerText(), /任务已创建/u)
        await waitForFiniteAnimations(page)
        await select('任务详情')
        await detail.locator('.workflow-task-info-card[aria-label="任务信息"]').scrollIntoViewIfNeeded()
        const geometry = await detail.evaluate((el) => {
          const info = el.querySelector('.workflow-task-info-card[aria-label="任务信息"]')
          const card = info.getBoundingClientRect()
          const currentElement = info.querySelector('.workflow-task-current')
          const current = currentElement.getBoundingClientRect()
          const currentStyle = getComputedStyle(currentElement)
          const chain = el.querySelector('[aria-label="业务资料"]').getBoundingClientRect()
          const footer = el.querySelector('.workflow-task-processing__actions').getBoundingClientRect()
          const main = el.querySelector('.app-panel-body, .mobile-role-tasks-page__detail-main')
          const buttons = [...el.querySelectorAll('.workflow-task-processing__actions button')].filter((button) => button.getClientRects().length).map((button) => button.getBoundingClientRect().toJSON())
          const image = info.querySelector('.erp-business-image-thumbnail').getBoundingClientRect()
          const source = info.querySelector('.erp-task-action-drawer__source, .mobile-detail-source').getBoundingClientRect()
          const guide = document.querySelector('[role="tablist"][aria-label="任务处理步骤"]').getBoundingClientRect()
          const facts = info.querySelectorAll('.workflow-task-info-facts > div').length
          return { card: card.toJSON(), current: current.toJSON(), currentStyle: { background: currentStyle.backgroundColor, padding: currentStyle.padding }, chain: chain.toJSON(), footer: footer.toJSON(), buttons, facts, sourceAfterImage: source.left >= image.right, guideVisible: guide.height >= 38, overflow: main.scrollWidth - main.clientWidth }
        })
        assert.ok(geometry.current.bottom <= geometry.chain.top + 1, JSON.stringify(geometry))
        assert.ok(geometry.guideVisible && geometry.card.top < geometry.footer.top && geometry.overflow <= 1, JSON.stringify(geometry))
        assert.equal(geometry.facts, 2, '原任务信息保留责任、截止两行')
        assert.deepEqual(geometry.currentStyle, { background: 'rgba(0, 0, 0, 0)', padding: '0px' }, '信息卡事实行不叠加旧的当前办理高亮容器')
        assert.ok(geometry.sourceAfterImage, '来源和产品图片在同一行内组织')
        const fields = detail.getByRole('region', { name: '任务信息', exact: true })
        const attachment = fields.getByTestId(mobile ? 'mobile-task-attachment-action' : 'workflow-task-attachment-action')
        assert.ok((await attachment.boundingBox()).height >= (mobile ? 44 : 32))
        assert.ok(geometry.buttons.length >= 1, '办理区保留已授权操作，附件归属任务信息')
        assert.ok(geometry.buttons.every((button) => button.height >= (mobile ? 44 : 32) - 1), JSON.stringify(geometry.buttons))
        assert.ok(geometry.buttons.every((button) => Math.abs(button.top - geometry.buttons[0].top) <= 1 && Math.abs(button.height - geometry.buttons[0].height) <= 1), '办理按钮同高、同基线')
        assert.equal(await detail.locator('.workflow-task-info-card[aria-label="任务信息"]').getByRole('button', { name: '查看材料汇总', exact: true }).count(), 0)
        assert.equal(await detail.getByRole('button', { name: '复制任务信息', exact: true }).count(), 0)
        assert.equal(await detail.getByRole('button', { name: '复制产品信息', exact: true }).count(), 0)
        const infoCard = detail.locator('.workflow-task-info-card[aria-label="任务信息"]')
        const numberCopies = infoCard.locator('.erp-task-copy')
        const copyGeometry = await numberCopies.evaluateAll((buttons) => buttons.map((button) => {
          const box = button.getBoundingClientRect()
          const value = button.parentElement.querySelector('.erp-task-copy-field__value').getBoundingClientRect()
          return { label: button.getAttribute('aria-label'), width: box.width, height: box.height, centerOffset: Math.abs((box.top + box.bottom - value.top - value.bottom) / 2), gap: box.left - value.right }
        }))
        assert.deepEqual(copyGeometry.map((item) => item.label), ['复制单据编号', '复制产品编号'])
        assert.ok(copyGeometry.every((item) => item.width >= (mobile ? 44 : 28) && item.height >= (mobile ? 44 : 28) && item.centerOffset <= 1 && item.gap >= 0), JSON.stringify(copyGeometry))
        const sourceCopy = infoCard.getByRole('button', { name: '复制单据编号', exact: true })
        const productCopy = infoCard.getByRole('button', { name: '复制产品编号', exact: true })
        if (mobile) {
          const footer = detail.locator('.workflow-task-processing__actions')
          assert.equal(await detail.getByRole('button', { name: '进入单据办理', exact: true }).count(), 0)
          assert.equal(await detail.locator('.mobile-detail-source a, .mobile-detail-source .erp-task-source-link').count(), 0)
          assert.equal(await detail.locator('.mobile-detail-source button').count(), 1, '手机来源只提供编号复制')
          assert.equal(await footer.getByRole('button', { name: '查看办理资料', exact: true }).count(), 0)
          await footer.getByRole('button', { name: blocked ? '解除任务阻塞' : '标记任务受阻', exact: true }).waitFor()
          await detail.getByText('电脑办理 · 手机可看资料', { exact: true }).waitFor()
          const buttons = await footer.locator('button').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))
          assert.equal(buttons.length, 1, '办理区只提供当前任务动作')
          assert.ok(buttons.every((button) => button.width >= 44 && button.height >= 44))
          const attachmentBox = await infoCard.getByTestId('mobile-task-attachment-action').boundingBox()
          assert.ok(attachmentBox.height >= 44 && attachmentBox.y + attachmentBox.height <= buttons[0].top)
        }
        await page.screenshot({ path: path.resolve(outputDir, `task-current-focus-${surface}-${themeMode}-overview.png`) })
        await detail.screenshot({ path: path.resolve(outputDir, `task-current-focus-${surface}-${themeMode}-detail.png`) })
        await select('处理记录')
        const recordDetails = records.getByRole('button', { name: '查看任务已创建记录详情', exact: true })
        await recordDetails.press('Enter')
        await page.locator('.workflow-task-event-trail__audit:visible').waitFor()
        await recordDetails.press('Escape')
        await page.locator('.workflow-task-event-trail__audit:visible').waitFor({ state: 'hidden' })
        await recordDetails.and(page.locator(':focus')).waitFor()
        await records.scrollIntoViewIfNeeded()
        await assertTaskEventTrailMarkers(records, `task-current-focus-${surface}-${themeMode}`)
        await page.screenshot({ path: path.resolve(outputDir, `task-history-${surface}-${themeMode}.png`) })
        await select('任务详情')
        const header = infoCard
        const more = header.getByRole('button', { name: '复制选项', exact: true })
        await more.click()
        const menu = page.locator('.erp-task-copy-menu .ant-dropdown-menu')
        await menu.waitFor()
        await waitForFiniteAnimations(page)
        const menuStyle = await menu.evaluate((el) => ({ width: el.getBoundingClientRect().width, rows: [...el.children].map((node) => ({ shadow: getComputedStyle(node).boxShadow, height: node.getBoundingClientRect().height })), icons: [...el.querySelectorAll('svg')].map((svg) => svg.getAttribute('data-icon')) }))
        assert.ok(Math.abs(menuStyle.width - 180) <= 1 && menuStyle.rows.every((row) => row.shadow === 'none' && row.height >= (mobile ? 44 : 40) - 1), JSON.stringify(menuStyle))
        assert.deepEqual(menuStyle.icons, ['link', 'copy', 'copy'])
        assert.deepEqual((await menu.getByRole('menuitem').allTextContents()).map((label) => label.trim()), ['复制任务链接', '复制任务信息', '复制产品信息'])
        await fs.writeFile(path.resolve(outputDir, `task-current-focus-${surface}-${themeMode}-geometry.json`), JSON.stringify({ geometry, currentStepStyle, copyGeometry, menuStyle }, null, 2))
        await page.screenshot({ path: path.resolve(outputDir, `task-current-focus-${surface}-${themeMode}-menu.png`) })
        await page.keyboard.press('Escape')
        await menu.waitFor({ state: 'hidden' })
        assert.equal(await detail.isVisible(), true, 'Escape 只关闭菜单，保留任务详情')
        const productsTrigger = detail.getByRole('button', { name: '共 2 款产品', exact: true })
        await productsTrigger.click()
        const products = page.getByRole('dialog', { name: '关联产品', exact: true })
        await products.waitFor()
        assert.equal(await products.locator('.erp-task-identity__row').count(), 2)
        assert.ok(await products.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= window.innerWidth + 1), '关联产品弹窗在窄屏不横向溢出')
        await products.locator('.ant-modal-close').click()
        await products.waitFor({ state: 'hidden' })
        await waitForFiniteAnimations(page)
        assert.equal(await productsTrigger.evaluate((node) => node === document.activeElement), true, '关闭关联产品后焦点返回数量入口')
        await assertTaskMenuCopy(page, header, '任务信息', ['工程资料', sourceNo, '海盐企鹅'], { keyboard: true })
        await assertTaskMenuCopy(page, header, '产品信息', ['27007#', '27007-GJ'])
        await assertTaskMenuCopy(page, header, '任务链接', '', { failure: true })
        await assertTaskMenuCopy(page, header, '任务链接', `${new URL(page.url()).origin}/task-link/714`, { fallback: true })
        await assertTaskCopy(page, sourceCopy, sourceNo, { keyboard: true })
        await assertTaskCopy(page, productCopy, productCode)
        await assertTaskCopy(page, sourceCopy, sourceNo, { keyboard: true, fallback: true })
        await page.getByText('复制失败，请在任务详情中选中文字复制', { exact: true }).waitFor({ state: 'hidden' })
        await assertTaskCopy(page, productCopy, '', { keyboard: true, failure: true })
        assert.equal(await infoCard.isVisible(), true, '复制不进入来源单据或关闭任务信息')
        if (!blocked) {
          const image = detail.getByRole('button', { name: `查看${sourceNo}的 2 款产品图片`, exact: true })
          await image.click()
          const preview = page.getByRole('dialog', { name: '海盐企鹅图片预览', exact: true })
          await preview.waitFor()
          await preview.getByRole('button', { name: '关闭图片预览', exact: true }).click()
          await preview.waitFor({ state: 'hidden' })
        }
        const attachmentButton = attachment
        assert.equal(await attachmentButton.evaluate((el) => Boolean(el.closest('.workflow-task-info-card__attachments'))), true)
        await attachmentButton.click()
        const attachments = page.getByRole('dialog', { name: '任务附件', exact: true })
        await attachments.waitFor()
        await attachments.locator('.ant-modal-close').click()
        await attachments.waitFor({ state: 'hidden' })
        await waitForFiniteAnimations(page)
        assert.equal(await attachmentButton.evaluate((el) => document.activeElement === el), true, '附件关闭后焦点回到任务信息的附件入口')
        await select('同单关联')
        const tree = chain.getByRole('region', { name: '本次流程', exact: true })
        await tree.waitFor()
        assert.equal(handlingReads.length, readsAtOpen, '查阅记录和附件不重复请求任务清单')
        await select('处理记录')
        await records.scrollIntoViewIfNeeded()
        assert.equal(await records.locator('li').first().isVisible(), true)
        await select('任务详情')
        if (mobile) {
          await page.setViewportSize({ width: 320, height: 720 })
          await waitForFiniteAnimations(page)
          const small = await detail.evaluate((el) => ({ width: el.clientWidth, scroll: el.scrollWidth, buttons: [...el.querySelectorAll('.workflow-task-processing__actions button')].filter((button) => button.getClientRects().length).map((button) => button.getBoundingClientRect().toJSON()), overflow: [...el.querySelectorAll('*')].filter((node) => node.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).slice(0, 8).map((node) => ({ className: node.className, text: node.textContent.slice(0, 35), right: node.getBoundingClientRect().right })) }))
          assert.ok(small.scroll <= small.width + 1 && small.buttons.every((b) => b.width >= 44 && b.height >= 44), JSON.stringify(small))
          assert.equal(await records.locator('select, [role="combobox"]').count(), 0)
          await detail.screenshot({ path: path.resolve(outputDir, `task-current-focus-${surface}-${themeMode}-320.png`) })
          await page.setViewportSize({ width: 390, height: 844 })
        }
        assert.equal(await detail.getByRole('button', { name: '查看材料汇总', exact: true }).count(), 0, '普通工程资料任务没有审核专用入口')
        assert.equal(summaryReads, 0)
        assert.deepEqual(summaryWrites, [])
        const steps = page.getByRole('tablist', { name: '任务处理步骤', exact: true })
        const handling = steps.getByRole('tab', { name: /任务详情/u })
        await handling.click()
        assert.equal(await handling.getAttribute('aria-selected'), 'true')
        await steps.getByRole('tab', { name: '处理记录' }).click()
        await handling.click()
        await detail.locator('.workflow-task-current').waitFor()
        assert.match(await currentSummary.innerText(), /工程/u)
      },
    }
  }))
}

export function createTaskProgressHelpScenarios(deps) {
  const { assert, outputDir, path } = deps
  return createTaskCurrentFocusScenarios(deps).map((scenario) => ({
    ...scenario,
    name: scenario.name.replace('task-current-focus', 'task-progress-help'),
    verify: async (page) => {
      const mobile = scenario.path.startsWith('/m/')
      await openEngineeringTask(page, mobile)
      const detail = mobile ? page.getByTestId('mobile-task-detail-screen') : page.locator('.erp-task-action-drawer')
      const chain = detail.getByTestId(mobile ? 'mobile-task-process-context' : 'workflow-task-handling-chain')
      await page.getByRole('tablist', { name: '任务处理步骤' }).getByRole('tab', { name: '同单关联' }).click()
      const flowSection = chain.getByRole('region', { name: '本次流程', exact: true })
      const tracking = flowSection.getByRole('region', { name: '流程详情', exact: true })
      const progress = chain.getByRole('region', { name: '相关工作', exact: true })
      const flow = detail.getByRole('region', { name: '流程详情', exact: true })
      if (scenario.themeMode === 'light') {
        await detail.getByText('暂时无法读取任务处理链，请重新读取。', { exact: true }).waitFor()
        assert.equal(await tracking.count(), 0)
        assert.equal(await flow.count(), 0)
        assert.equal(await page.locator('.erp-workflow-tracking-drawer:visible').count(), 0)
        await page.screenshot({ path: path.resolve(outputDir, `${scenario.name}-progress-retry.png`), animations: 'disabled' })
        await detail.getByRole('button', { name: '重新读取', exact: true }).click()
        await detail.getByText('暂时无法读取任务处理链，请重新读取。', { exact: true }).waitFor({ state: 'hidden' })
      }
      await tracking.waitFor()
      const reading = page.getByRole('tablist', { name: '任务处理步骤' })
      assert.equal(await chain.getByRole('heading', { name: '任务进度', exact: true }).count(), 1)
      const checkRows = async () => {
        await progress.getByRole('tablist', { name: '相关工作分类' }).waitFor()
        assert.equal(await chain.getByRole('region', { name: '订单任务进度', exact: true }).count(), 0)
        assert.equal(await progress.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true)
        const ids = await progress.locator('[data-task-row]').evaluateAll((rows) => rows.map((row) => row.dataset.taskRow))
        assert.equal(new Set(ids).size, ids.length)
      }
      const checkHelp = async (label, description) => {
        const activeList = () => (mobile || label === '相关工作' ? progress : reading).getByRole('tab', { selected: true }).innerText()
        const flowVisible = await flow.isVisible()
        const before = await activeList()
        const trigger = chain.getByRole('button', { name: `查看${label}说明`, exact: true })
        const help = page.getByRole('region', { name: `${label}说明`, exact: true })
        if (mobile || label === '相关工作') await trigger.evaluate((node) => node.scrollIntoView({ block: 'center' }))
        await waitForFiniteAnimations(page)
        if (label === '相关工作') {
          const geometry = await trigger.evaluate((button) => {
            const title = button.closest('.work-section-title').querySelector('h3').getBoundingClientRect()
            const target = button.getBoundingClientRect()
            return { gap: target.left - title.right, centerDelta: Math.abs(title.top + title.height / 2 - target.top - target.height / 2), width: target.width, height: target.height }
          })
          assert.ok(geometry.gap >= 0 && geometry.gap <= 8 && geometry.centerDelta <= 1, JSON.stringify(geometry))
          if (mobile) assert.ok(geometry.width >= 44 && geometry.height >= 44, JSON.stringify(geometry))
        }
        if (mobile) await trigger.tap()
        else await trigger.click()
        await help.getByText(description, { exact: true }).waitFor()
        const other = label === '本次流程' ? '待办、已处理和受阻' : '来源单据已记录的流程'
        assert.equal((await help.innerText()).includes(other), false)
        assert.equal(await help.locator('figure, dl, ul, ol').count(), 0)
        assert.equal(await activeList(), before)
        assert.equal(await flow.isVisible(), flowVisible)
        assert.equal(await page.locator('.erp-workflow-tracking-drawer:visible').count(), 0)
        await waitForFiniteAnimations(page)
        const popup = await help.evaluate((node) => {
          const { left, right, width } = node.closest('.ant-popover').getBoundingClientRect()
          return { left, right, width }
        })
        assert.ok(popup.left >= 0 && popup.right <= page.viewportSize().width + 1 && popup.width <= 301, JSON.stringify(popup))
        if (label !== '本次流程') {
          const boundary = help.getByText(/只显示当前账号有权查看的任务。.*以对应单据为准/u)
          await boundary.waitFor()
        }
        const close = help.getByRole('button', { name: `关闭${label}说明`, exact: true })
        if (!mobile) await close.focus()
        await waitForFiniteAnimations(page)
        const paint = await close.evaluate((button) => {
          const box = button.getBoundingClientRect()
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
          const popup = button.closest('.ant-popover')
          const style = getComputedStyle(popup)
          return {
            visible: button.contains(hit) && Number(style.opacity) > 0.9,
            box: box.toJSON(),
            opacity: style.opacity,
            zIndex: style.zIndex,
            hit: hit?.getAttribute('class'),
          }
        })
        assert.equal(paint.visible, true, JSON.stringify(paint))
        if (mobile) await close.tap()
        else await page.keyboard.press('Escape')
        await help.waitFor({ state: 'hidden' })
        assert.equal(await detail.isVisible(), true)
        assert.equal(await trigger.evaluate((node) => document.activeElement === node), true)
      }
      const flowHelp = /本任务所处的流程.*来源单据已记录的流程和步骤/u
      const progressHelp = /待办、已处理和受阻分别统计.*环节与岗位.*不代表办理先后/u
      if (mobile) await progress.getByRole('tablist', { name: '相关工作分类' }).waitFor()
      await checkHelp('本次流程', flowHelp)
      if (!mobile) await reading.getByRole('tab', { name: '同单关联' }).click()
      await checkRows()
      await checkHelp('相关工作', progressHelp)
      if (mobile) {
        await page.setViewportSize({ width: 320, height: 720 })
        await checkRows()
        await checkHelp('相关工作', progressHelp)
      }
    },
  }))
}
