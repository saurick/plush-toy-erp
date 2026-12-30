import { openMobileTaskView } from './mobileTaskNavigation.mjs'
import { workflowOrderScopeFixture } from '../test/workflowOrderScopeFixture.mjs'
import { PermissionCode } from '../../src/common/consts/permissions.generated.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

async function openTaskDetail(page, task, mobile) {
  if (mobile) await openMobileTaskView(page, '待办')
  await page.getByRole('button', { name: `查看${task.task_name}详情`, exact: true }).click()
  return mobile ? page.getByTestId('mobile-task-detail-screen') : page.locator('.erp-task-action-drawer')
}

export function createTaskDetailVariantScenarios({ assert, path, outputDir, customerRuntimeEffectiveSession }) {
  const variants = ['rework', 'shipment'].flatMap((kind) => ['desktop', 'mobile'].flatMap((surface) => ['light', 'dark'].map((themeMode) => {
    const mobile = surface === 'mobile'
    const role = kind === 'rework' ? 'production' : 'sales'
    const actions = Object.values(PermissionCode)
    const roles = ['production', 'sales', 'warehouse', 'boss', 'engineering']
    const current = {
      id: kind === 'rework' ? 8801 : 8901,
      version: 1,
      task_code: kind === 'rework' ? 'source-production-exception-1' : 'source-handoff-shipment-execute-1',
      task_name: kind === 'rework' ? '处理返工异常 STYLE-RW-001' : '准备并办理发货',
      task_group: kind === 'rework' ? 'production_exception' : 'handoff_shipment_execute',
      source_type: kind === 'rework' ? 'production-progress' : 'shipment',
      source_id: 1,
      source_no: kind === 'rework' ? 'STYLE-RW-001' : 'STYLE-SHIP-001',
      task_status_key: 'ready',
      owner_role_key: role,
      assignee_id: null,
      required_capability_key: 'workflow.task.complete',
      created_at: 1790085600,
      payload: {
        source_task_contract: 'workflow.source-task/v1',
        source_task_intent_hash: 'a'.repeat(64),
        source_task_producer: kind === 'rework' ? 'production_rework.post' : 'fulfillment.source',
        ...(kind === 'rework' ? { production_fact_id: 1 } : { source_record_id: 1, entry_path: '/erp/warehouse/shipments?shipment_id=1' }),
      },
      display_context: { available: true, source_no: kind === 'rework' ? 'STYLE-RW-001' : 'STYLE-SHIP-001', items: [] },
    }
    const related = kind === 'rework' ? [
      { ...current, id: 8802, task_name: '登记成品收仓', owner_role_key: 'warehouse', task_group: 'handoff_finished_goods_inbound', source_type: 'production_wip_batch', source_no: 'STYLE-WIP-001', discovery: { stage_key: 'finished_inbound' } },
      { ...current, id: 8803, task_name: '安排并办理本工序', task_group: 'handoff_handwork_execute', source_type: 'production_wip_batch', source_no: 'STYLE-WIP-002', discovery: { stage_key: 'handwork_execute' } },
      { ...current, id: 8799, task_name: '前轮检验已记录', task_status_key: 'done', completed_at: 1790085620, owner_role_key: 'quality', discovery: { stage_key: 'finished_quality' } },
      { ...current, id: 8800, task_name: '前轮安排已撤回', task_status_key: 'withdrawn', completed_at: null },
    ] : []
    let processReads = 0
    let chainReads = 0
    const fixtureTasks = [current, ...related]
    return {
      name: `task-detail-${kind}-${surface}-${themeMode}`,
      path: mobile ? `/m/${role}/tasks` : '/erp/task-board?mode=todo',
      viewport: mobile ? { width: 390, height: 844 } : { width: 1920, height: 1080 },
      deviceScaleFactor: mobile ? 1 : 2,
      auth: 'admin',
      customerKey: 'yoyoosun',
      themeMode,
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        configRevision: 'style-l1-task-variants',
        actions,
        roles,
        workPools: roles,
        pages: [...new Set([...(customerRuntimeEffectiveSession.pages || []), 'task-board', 'production-progress', 'shipments'])],
        workflow_visible_owner_role_keys_by_capability: Object.fromEntries(actions.filter((key) => key.startsWith('workflow.task.')).map((key) => [key, roles])),
      },
      adminProfile: {
        id: 1,
        username: 'style-l1-task-variants',
        is_super_admin: true,
        roles: roles.map((role_key) => ({ role_key, name: role_key })),
        permissions: actions,
        menus: [{ key: 'task-board', label: '任务管理', path: '/erp/task-board' }, { key: 'production-progress', label: '生产记录', path: '/erp/production/progress' }, { key: 'shipments', label: '出货单', path: '/erp/warehouse/shipments' }],
      },
      workflowTaskFixtures: fixtureTasks,
      beforeNavigate: async (page) => {
        processReads = 0; chainReads = 0
        await page.route('**/rpc/workflow', async (route) => {
          const body = route.request().postDataJSON()
          if (body.method === 'get_task_process_context') { processReads++; return route.fallback() }
          if (body.method === 'get_task_handling_chain') {
            chainReads++
            return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: 0, data: { items: fixtureTasks, truncated: false, ...(body.params.view === 'order' ? workflowOrderScopeFixture() : {}) } } } })
          }
          if (body.method === 'get_task') {
            const task = fixtureTasks.find((item) => item.id === body.params.task_id)
            if (task) return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: 0, data: { task } } } })
          }
          if (body.method === 'list_task_events') {
            const eventTask = fixtureTasks.find((item) => item.id === body.params.task_id)
            const items = eventTask ? [{ id: 70001, event_type: 'created', actor_role_key: eventTask.owner_role_key, created_at: eventTask.created_at, task_version: 1, to_status_key: 'ready', task_id: eventTask.id, task: eventTask }] : []
            return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: 0, data: { items, truncated: false } } } })
          }
          if (body.method === 'explain_action_access') {
            const permitted = kind === 'shipment' ? ['urge'] : ['complete', 'block', 'urge']
            const allowed = ['complete', 'block', 'reject', 'resume', 'urge'].map((action_key) => ({ action_key, allowed: permitted.includes(action_key), required_permission: action_key === 'complete' ? 'workflow.task.complete' : 'workflow.task.update', owner_role_key: role, reason: permitted.includes(action_key) ? '' : '当前状态不可办理', reason_code: permitted.includes(action_key) ? 'allowed' : 'invalid_task_status' }))
            const source_access = { applicable: true, resolved: true, allowed: true, reason: '', reason_code: 'source_access_allowed' }
            return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: 0, data: body.params.action_key ? { source_access, action: allowed.find((item) => item.action_key === body.params.action_key) } : { task_id: body.params.task_id, source_access, actions: allowed } } } })
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        const detail = await openTaskDetail(page, current, mobile)
        const chain = detail.getByRole('region', { name: '相关工作', exact: true })
        if (related.length) {
          await chain.getByRole('tablist', { name: '相关工作分类' }).waitFor()
          await chain.getByRole('tab', { name: /^待办/u, selected: true }).waitFor()
          assert.equal(await chain.locator('[data-task-row]').count(), 2)
        } else {
          await detail.getByTestId('workflow-task-event-trail').waitFor()
          await page.waitForFunction(() => document.querySelector('.workflow-task-information .workflow-task-progress-tree') === null)
        }
        assert.equal(await chain.locator(`[data-task-row="${current.id}"]`).count(), 0)
        assert.equal(await detail.locator('.workflow-task-current').count(), 1)
        assert.equal(processReads, 0)
        assert.equal(chainReads, 2)
        const records = detail.getByTestId('workflow-task-event-trail')
        await records.locator('.workflow-task-event-trail__body').first().waitFor()
        await records.getByRole('heading', { name: '本任务处理记录', exact: true }).waitFor()
        assert.equal(await records.locator('select, [role="combobox"]').count(), 0)
        assert.equal(await records.getByRole('group', { name: '处理记录范围', exact: true }).count(), 0)
        await records.getByRole('button', { name: '查看任务已创建记录详情', exact: true }).waitFor()
        await records.screenshot({ path: path.resolve(outputDir, `task-detail-${kind}-${surface}-${themeMode}-records.png`) })
        if (kind === 'rework') {
          await chain.getByRole('tab', { name: /^已处理/u }).click()
          await chain.getByRole('tab', { name: /^待办/u }).click()
          assert.equal(await chain.locator('[data-task-row="8802"]').count(), 1)
          await chain.screenshot({ path: path.resolve(outputDir, `task-progress-nodes-${surface}-${themeMode}.png`) })
        }
        await waitForFiniteAnimations(page)
        await detail.screenshot({ path: path.resolve(outputDir, `task-detail-${kind}-${surface}-${themeMode}.png`) })
        if (mobile) {
          assert.equal(await detail.locator('.workflow-task-current__guidance').count(), 0, '不重复显示正常办理的通用操作说明')
          assert.equal(await detail.getByRole('button', { name: '进入单据办理', exact: true }).count(), 0)
          assert.equal(await detail.locator('.mobile-detail-source button:not(.erp-task-copy), .mobile-detail-source a, a[href*="/handle/"]').count(), 0, '手机来源只允许编号复制，不提供单据跳转')
          const footer = detail.locator('.workflow-task-processing__actions')
          assert.equal(await footer.getByRole('button').count(), 1)
          assert.equal(await footer.locator('.mobile-detail-footer-resources').count(), 0, '非用料任务不增加材料汇总入口')
          const actionBox = await footer.locator('button').last().boundingBox()
          const attachmentBox = await detail.getByRole('region', { name: '任务信息' }).getByTestId('mobile-task-attachment-action').boundingBox()
          assert.ok(actionBox.width >= 44 && actionBox.height >= 44 && attachmentBox.width >= 44 && attachmentBox.height >= 44, JSON.stringify({ actionBox, attachmentBox }))
          assert.ok(attachmentBox.y + attachmentBox.height <= actionBox.y)
          assert.ok(new URL(page.url()).pathname.startsWith(`/m/${role}/`))
          await detail.locator('main').evaluate((element) => { element.scrollTop = 0 })
          await detail.screenshot({ path: path.resolve(outputDir, `task-detail-${kind}-${surface}-${themeMode}-overview.png`) })
          await page.setViewportSize({ width: 320, height: 844 })
          assert.ok(await detail.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
          if (related.length) assert.equal(await chain.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true)
          await detail.screenshot({ path: path.resolve(outputDir, `task-detail-${kind}-${surface}-${themeMode}-320.png`) })
          await page.setViewportSize({ width: 390, height: 844 })
        } else {
          const url = page.url()
          await detail.getByRole('tab', { name: /任务详情/u }).click()
          const form = detail.getByTestId('mobile-task-fact-form').filter({ visible: true })
          await form.waitFor({ timeout: 8000 })
          assert.equal(page.url(), url)
          assert.equal(await form.getAttribute('data-source-id'), String(current.source_id))
          await page.screenshot({ path: path.resolve(outputDir, `task-detail-${kind}-${surface}-${themeMode}-source.png`) })
          await detail.getByRole('tab', { name: '处理记录' }).click()
          await detail.getByRole('tab', { name: '任务详情' }).click()
          assert.equal(page.url(), url)
          await detail.getByRole('heading', { name: kind === 'rework' ? '处理返工异常' : current.task_name, exact: true }).waitFor()
        }
      },
    }
  })))
  const classificationVariants = variants.filter(({ name }) => /^task-detail-rework-.*-light$/u.test(name))
    .flatMap((base) => [false, true].map((followup) => {
      const mobile = base.path.startsWith('/m/')
      const [rework] = base.workflowTaskFixtures
      const task = followup ? {
        ...rework,
        id: 8811,
        task_code: 'FOLLOWUP-8811',
        task_name: '核对加工图样',
        task_group: 'business_followup',
        source_type: 'production_order',
        source_no: 'STYLE-PRO-001',
        payload: { description: '请核对加工所需的图样。' },
        discovery: { stage_key: 'followup' },
        display_context: { available: true, source_no: 'STYLE-PRO-001', items: [] },
      } : rework
      const peer = { ...task, id: 8812, task_code: 'FOLLOWUP-8812', task_name: '确认交付备注', task_status_key: 'blocked' }
      const completedPeer = { ...task, id: 8813, task_code: 'FOLLOWUP-8813', task_name: '核对包装要求', task_status_key: 'done', completed_at: 1790085620 }
      const sourceKey = 'production:1'
      const name = `task-related-classification-${followup ? 'followup' : 'mixed'}-${mobile ? 'mobile' : 'desktop'}`
      return {
        ...base,
        name,
        workflowTaskFixtures: followup ? [task] : base.workflowTaskFixtures,
        beforeNavigate: async (page) => {
          await base.beforeNavigate(page)
          if (!followup) return
          await page.route('**/rpc/workflow', async (route) => {
            const { id, method, params } = route.request().postDataJSON()
            if (params?.task_id !== task.id) return route.fallback()
            const scope = params.view === 'order' ? { source_key: sourceKey, sources: [{ key: sourceKey, kind: 'production_order', no: task.source_no }] } : {}
            const data = method === 'get_task' ? { task }
              : method === 'get_task_handling_chain' ? { items: [task, peer, completedPeer], truncated: false, ...scope }
              : null
            if (!data) return route.fallback()
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
          })
        },
        verify: async (page) => {
          const detail = await openTaskDetail(page, task, mobile)
          const chain = detail.getByRole('region', { name: '相关工作', exact: true })
          await chain.getByRole('tablist', { name: '相关工作分类' }).waitFor()
          const idsInView = () => chain.locator('[data-task-row]').evaluateAll((rows) => rows.map((row) => Number(row.dataset.taskRow)))
          if (followup) {
            assert.deepEqual(await idsInView(), [8812])
            await chain.getByRole('tab', { name: '已处理 1', exact: true }).click()
            await chain.getByText('核对包装要求', { exact: true }).waitFor()
            assert.deepEqual(await idsInView(), [8813])
            await chain.getByRole('tab', { name: '受阻 1', exact: true }).click()
          } else {
            assert.ok((await idsInView()).includes(8802))
            await chain.getByText('登记成品收仓', { exact: true }).waitFor()
          }
          const peerRow = chain.locator(`[data-task-row="${followup ? 8812 : 8802}"] .workflow-task-progress-tree__task-heading`)
          await peerRow.locator('.workflow-task-progress-tree__detail').waitFor()
          assert.match(await peerRow.innerText(), /直接关联/u)
          await peerRow.locator('.workflow-task-progress-tree__detail').waitFor()
          if (mobile) await page.setViewportSize({ width: 320, height: 844 })
          const layout = await peerRow.evaluate((row) => {
            const task = row.querySelector('.workflow-task-progress-tree__name').getBoundingClientRect()
            const owner = row.querySelector('.workflow-task-progress-tree__owner').getBoundingClientRect()
            return { centerDelta: Math.abs(task.top + task.height / 2 - owner.top - owner.height / 2), rowGap: owner.top - task.bottom }
          })
          assert.ok(mobile ? layout.rowGap >= 0 : layout.centerDelta <= 1, JSON.stringify(layout))
          assert.equal(await chain.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true)
          const ids = await chain.locator('[data-task-row]').evaluateAll((rows) => rows.map((row) => row.dataset.taskRow))
          assert.equal(new Set(ids).size, ids.length)
          await chain.screenshot({ path: path.resolve(outputDir, `unified-progress-${name}.png`) })
        },
      }
    }))
  return [...variants, ...classificationVariants]
}
