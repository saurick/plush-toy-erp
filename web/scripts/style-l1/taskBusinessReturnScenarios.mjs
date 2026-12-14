import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'
import { workflowOrderScopeFixture } from '../test/workflowOrderScopeFixture.mjs'
import { WORKFLOW_TASK_BOARD_LANE_KEYS } from '../../src/erp/utils/workflowTaskBoardContract.mjs'

export function createTaskBusinessReturnScenarios({ assert, path, outputDir, customerRuntimeEffectiveSession, assertNoHorizontalOverflow }) {
  const returnScenarios = [{ mobile: false }, { mobile: true }, { mobile: false, scopedOrder: true }, { mobile: true, scopedOrder: true }].map(({ mobile, scopedOrder }) => {
    const taskName = '确认包装版本'
    const task = {
      id: 98901,
task_code: 'source-handoff-production-packaging-93000',
task_group: 'handoff_production_packaging',
task_name: taskName,
      source_type: 'production_packaging_confirmation',
source_id: 93000,
source_no: 'MO-STYLE-L1-20260713',
      owner_role_key: 'sales',
owner_pool_key: 'sales',
required_capability_key: 'production.packaging_material.confirm',
      task_status_key: 'ready',
version: 1,
created_at: 1791648000,
priority: 0,
      payload: { source_task_contract: 'workflow.source-task/v1', source_task_producer: 'fulfillment.source', source_record_id: 93000, source_task_intent_hash: 'a'.repeat(64), entry_path: '/erp/production/orders?production_order_id=71&production_order_item_id=7101', complete_condition: '确认包材版本后自动更新待办' },
    }
    const permissions = ['workflow.task.read', 'production.wip.read', 'production.packaging_material.confirm', 'mobile.sales.access']
    let saved = false
    let detailReads = 0
    let orderReads = 0
    let failFocusedRead = false
    let orderRefreshGate = null
    const secondOrder = { key: 'orders:2', kind: 'sales_order', no: 'SO-STYLE-L1-SECOND' }
    return {
      name: scopedOrder ? 'task-order-progress-return-'+(mobile?'mobile':'desktop') : `task-business-return-${mobile ? 'mobile' : 'desktop'}`,
      path: mobile ? '/m/sales/tasks' : '/erp/task-board',
      auth: 'admin',
productionOrderReleased: true,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      adminProfile: { is_super_admin: false,
roles: [{ role_key: 'sales', name: '业务' }],
permissions,
menus: [
        { key: 'task-board', path: '/erp/task-board', label: '任务中心', required_any: ['workflow.task.read'], required_all: [] },
        { key: 'production-orders', path: '/erp/production/orders', label: '生产订单', required_any: ['production.wip.read'], required_all: [] },
      ] },
      effectiveSession: { ...customerRuntimeEffectiveSession, pages: ['task-board', 'production-orders'], actions: permissions, workflow_visible_owner_role_keys_by_capability: { 'workflow.task.read': ['sales'] } },
      workflowTaskFixtures: [task],
      beforeNavigate: async (page) => {
        saved = false
        detailReads = 0
        orderReads = 0
        failFocusedRead = false
        orderRefreshGate = null
        await page.route('**/rpc/production_wip', async (route) => {
          const { method, params } = route.request().postDataJSON()
          if (method === 'execute_production_wip_action' && params.action === 'CONFIRM_PACKAGING_MATERIAL') {
            assert.equal(params.production_order_id, 71)
            assert.equal(params.production_order_item_id, 7101)
            assert.equal(params.packaging_version_snapshot, '彩盒与唛头已核对')
            saved = true
          }
          return route.fallback()
        })
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          let data
          if (method === 'get_task_handling_chain' && params.task_id === task.id) {
            if (params.view === 'order') orderReads++
            if (params.view === 'task' && failFocusedRead) {
              return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 500, message: '读取失败' } } })
            }
            const item = (id, task_name, patch = {}) => ({ id, task_name, task_group: '', task_status_key: 'ready', owner_role_key: 'sales', source_type: 'production_wip_batch', source_no: 'MO-STYLE-L1-20260713', discovery: { stage_key: 'packaging_version' }, operation_code: '', batch_no: '', exception_id: 0, ...patch })
            data = { truncated: false, ...(params.view === 'order' ? workflowOrderScopeFixture() : {}),
items: [
              item(98001, '成品正式入库', { task_group: 'handoff_production_completion', discovery: { stage_key: 'finished_inbound' }, task_status_key: 'done', owner_role_key: 'warehouse' }),
              item(task.id, taskName, { task_group: task.task_group }),
              ...Array.from({ length: 5 }, (_, index) => item(98100 + index, '其他单据包材确认', { task_group: task.task_group, source_no: `MO-PARALLEL-${index + 1}` })),
              item(98002, '业务发货', { source_type: 'shipment', discovery: { stage_key: 'shipment' }, task_status_key: 'blocked' }),
              item(98003, '裁片不合格处理方案', { discovery: { stage_key: 'cutting_exception' }, exception_id: 7, exception_no: 'EX-007', exception_operation_code: 'FABRIC_PROCESSING', task_status_key: 'done' }),
              item(98004, '换厂返工回货复检', { discovery: { stage_key: 'cutting_exception' }, exception_id: 7, exception_no: 'EX-007', exception_operation_code: 'FABRIC_PROCESSING', operation_code: 'SEWING', task_status_key: 'blocked', batch_no: '返工批次-尺寸颜色规格核对-'.repeat(4) }),
            ] }
            if (params.view === 'task') data.items = data.items.filter((item) => item.id === task.id)
            if (params.view === 'order' && scopedOrder) {
              data.sources = [...data.sources, secondOrder]
              data.source_key = params.source_key || ''
              if (!data.source_key) data.items = []
              else if (data.source_key === secondOrder.key) data.items = data.items.filter((item) => [task.id, 98001, 98002, 98100].includes(item.id))
            }
            if (params.view === 'order' && orderRefreshGate) {
              await orderRefreshGate
              data.items = data.items.map((item) => item.id === task.id ? { ...item, task_name: '包装进度已更新' } : item)
            }
          } else if (method === 'explain_action_access' && params.task_id === task.id) {
            data = {
              task_id: task.id,
              source_access: { applicable: true, resolved: true, allowed: true },
              actions: [{
                action_key: 'complete',
                allowed: false,
                owner_role_matched: !mobile,
                owner_role_key: 'sales',
                required_permission: 'workflow.task.complete',
                reason_code: mobile ? 'not_owner_or_assignee' : 'source_business_required',
                reason: mobile ? '当前账号不属于任务责任角色，也不是该任务的指定处理人。' : '请通过生产工序办理。',
              }],
            }
          } else if (scopedOrder && method === 'get_task' && params.task_id === 98002) {
            data = { task: { ...task, id: 98002, task_code: 'workflow-progress-shipment', task_name: '业务发货', task_status_key: 'blocked', source_type: 'shipment', source_id: 98002, source_no: 'SHIP-PROGRESS-98002', payload: {} } }
          } else if (method === 'get_task' && params.task_id === task.id) {
            detailReads += 1
            data = { task: { ...task, ...(saved ? { task_status_key: 'done', version: 2, completed_at: 1791648100 } : {}) } }
          } else if (saved && method === 'list_role_tasks' && !params.cursor) {
            const historyView = params.view_key === 'history'
            const done = historyView && params.status_key && params.status_key !== 'done' ? 0 : 1
            data = {
              items: historyView && done ? [{ ...task, task_status_key: 'done', version: 2, completed_at: 1791648100 }] : [],
              next_cursor: '', has_more: false, server_time: 1791648100, risk_scope: 'role',
              status_counts: historyView ? { done: 1 } : {},
              counts: { approval: 0, blocked: 0, done, history: done, overdue: 0, ready: 0, rejected: 0, risk: 0, todo: 0, total: done, withdrawn: 0 },
            }
          } else if (saved && method === 'get_task_board') {
            data = { snapshot_at: 1791648100, total: 0, counts: Object.fromEntries(WORKFLOW_TASK_BOARD_LANE_KEYS.map((key) => [key, 0])), lanes: (params.lane_key ? [params.lane_key] : WORKFLOW_TASK_BOARD_LANE_KEYS).map((key) => ({ key, total: 0, limit: Number(params.limit || 10), offset: Number(params.offset || 0), tasks: [] })), source_types: [], owner_role_keys: [] }
          } else return route.fallback()
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: '', data } } })
        })
      },
      verify: async (page) => {
        failFocusedRead = !scopedOrder
        if (mobile) await page.getByTestId('mobile-role-nav-tasks').click()
        await page.getByRole('button', { name: `查看${taskName}详情`, exact: true }).click()
        const chain = page.getByRole('region', { name: '任务进度', exact: true })
        if (scopedOrder) {
          const handling = mobile ? page.getByTestId('mobile-task-detail-screen') : page.locator('.erp-task-action-drawer')
          const orderPicker = chain.locator('.ant-select').filter({ has: page.getByRole('combobox', { name: '选择进度单据' }) })
          const selectOrder = async (number) => {
            await orderPicker.locator('.ant-select-selector').click()
            await page.locator('.ant-select-dropdown:visible').getByText(number, { exact: true }).click()
          }
          const header = (key) => chain.locator(`[data-group-key="${key}"] > .workflow-task-progress-tree__group-heading`)
          const currentGroup = chain.locator('[data-group-key][data-current]')
          const openGroups = chain.locator('[data-group-key] > button[aria-expanded="true"]')
          await selectOrder(workflowOrderScopeFixture().sources[0].no)
          const firstPeers = currentGroup.getByRole('button', { name: '其他任务 5 项', exact: true })
          await firstPeers.click()
          await chain.locator('[data-task-row="98104"]').waitFor()
          await selectOrder(secondOrder.no)
          await firstPeers.waitFor({ state: 'hidden' })
          await chain.locator('[data-task-row="98104"]').waitFor({ state: 'hidden' })
          const peers = currentGroup.getByRole('button', { name: '其他任务 1 项', exact: true })
          await peers.waitFor()
          assert.equal(await peers.getAttribute('aria-expanded'), 'false')
          assert.equal(await openGroups.count(), 1)
          assert.deepEqual(await chain.locator('[data-task-row]').evaluateAll((rows) => rows.map((row) => Number(row.dataset.taskRow))), [task.id])

          const stage = header('shipping')
          await stage.getByText('受阻 1', { exact: true }).waitFor()
          assert.equal(await stage.getAttribute('aria-expanded'), 'false')
          assert.equal(await stage.getByText(/待办/u).count(), 0)
          await peers.click()
          const inbound = chain.locator('[data-group-key="inbound"]')
          await header('inbound').click()
          const history = inbound.getByRole('button', { name: '已处理任务 1 项', exact: true })
          assert.equal(await history.getAttribute('aria-expanded'), 'false')
          await history.click()
          await inbound.getByText('成品正式入库', { exact: true }).waitFor()
          if (mobile) await stage.tap()
          else await stage.press('Enter')
          const linkedTask = chain.locator('[data-progress-task-id="98002"]')
          const readPosition = () => linkedTask.evaluate((node) => {
            const scroller = node.closest('.ant-drawer-body, .mobile-role-tasks-page__detail-main')
            return { scrollTop: scroller.scrollTop, triggerTop: node.getBoundingClientRect().top - scroller.getBoundingClientRect().top }
          })
          const checkReturn = async (input, open) => {
            const before = await readPosition()
            await open()
            await handling.getByRole('heading', { name: '业务发货', exact: true }).waitFor()
            await (mobile ? page : handling).getByRole('button', { name: '返回原任务进度', exact: true }).click()
            await handling.getByRole('heading', { name: taskName, exact: true }).waitFor()
            await linkedTask.waitFor()
            await page.waitForFunction(() => document.activeElement?.dataset.progressTaskId === '98002')
            for (const control of [stage, header('inbound'), history, peers]) {
              assert.equal(await control.getAttribute('aria-expanded'), 'true')
            }
            await orderPicker.locator('.ant-select-selection-item').filter({ hasText: secondOrder.no }).waitFor()
            const after = await readPosition()
            const evidence = JSON.stringify({ before, after })
            console.log(`[style:l1:task-progress-return] ${mobile ? 'mobile' : 'desktop'} ${input} ${evidence}`)
            assert.ok(Math.abs(after.scrollTop - before.scrollTop) <= 1, evidence)
            assert.ok(Math.abs(after.triggerTop - before.triggerTop) <= 1, evidence)
          }
          await linkedTask.scrollIntoViewIfNeeded()
          await checkReturn('pointer', () => mobile ? linkedTask.tap() : linkedTask.click())
          if (!mobile) await checkReturn('keyboard', () => page.keyboard.press('Enter'))
          await currentGroup.locator('.workflow-task-progress-tree__group-heading').click()
          await chain.getByRole('button', { name: '定位本任务', exact: true }).click()
          await page.waitForFunction((id) => Number(document.activeElement?.dataset.progressCurrent) === id, task.id)
          assert.equal(await peers.getAttribute('aria-expanded'), 'true')
          await assertNoHorizontalOverflow(page, `task-order-progress-return-${mobile ? 'mobile' : 'desktop'}`)
          return
        }
        const retry=chain.getByRole('button',{name:'重试关联任务',exact:true})
        await retry.waitFor()
        failFocusedRead=false
        await retry.click()
        await chain.getByRole('button',{name:'定位本任务',exact:true}).waitFor()
        await chain.locator('[data-progress-current="'+task.id+'"]').first().waitFor()
        const flowSection=page.getByRole('region',{name:'本次流程',exact:true})
        await flowSection.getByText('未关联正式流程', { exact: true }).waitFor()
        assert.equal(await flowSection.getByRole('button',{name:'查看流程详情',exact:true}).count(),0)
        const groups = chain.locator('[data-group-key] > .workflow-task-progress-tree__group-heading')
        assert.ok(await groups.count() >= 2)
        const renderedIDs=await chain.locator('[data-task-row]').evaluateAll(nodes=>nodes.map(n=>n.dataset.taskRow))
        assert.equal(new Set(renderedIDs).size,renderedIDs.length)
        await chain.screenshot({path:path.join(outputDir,`order-flow-compact-${mobile?'mobile':'desktop'}.png`),animations:'disabled'})
        const steps = page.getByRole('tablist', { name: '任务处理步骤', exact: true })
        const originURL = page.url()
        const informationTab = steps.getByRole('tab', { name: /任务信息/u })
        const actionTab = steps.getByRole('tab', { name: /任务办理/u })
        const receiptTab = steps.getByRole('tab', { name: /结果回执/u })
        const originalTask = page.getByRole('heading', { name: taskName, exact: true })
        assert.equal(await receiptTab.isEnabled(), false)
        await actionTab.click()
        const business = page.getByTestId('mobile-task-fact-form').filter({ visible: true })
        await business.getByText(task.source_no, { exact: true }).waitFor()
        assert.equal(await business.getAttribute('data-source-id'), String(task.source_id))
        assert.equal(page.url(), originURL)
        assert.equal(saved, false, '打开办理只读取生产资料')
        if (mobile) {
          await business.getByRole('heading', { name: '查看本次生产资料', exact: true }).waitFor()
          assert.equal(await page.getByRole('button', { name: '确认办理', exact: true }).count(), 0)
          await informationTab.click()
          await originalTask.waitFor()
          assert.equal(await steps.locator('[data-step-key]').count(), 3)
          assert.equal(saved, false, '查看和追踪不能旁路写入生产事实')
          await page.getByRole('button', { name: '返回任务列表', exact: true }).click()
          await page.getByTestId('mobile-role-bottom-nav').waitFor()
          assert.equal(new URL(page.url()).pathname, '/m/sales/tasks')
          await assertNoHorizontalOverflow(page, '手机生产任务返回原列表')
          return
        }
        const field = business.getByLabel('包装版本', { exact: true })
        const returnButton = page.getByRole('button', { name: '返回原任务', exact: true })
        await field.waitFor()
        await returnButton.click()
        await originalTask.waitFor()
        assert.equal(await informationTab.getAttribute('aria-selected'), 'true')
        assert.equal(page.url(), originURL)
        await actionTab.click()
        await field.fill('彩盒与唛头已核对')
        const beforeSaveReads = detailReads
        await page.getByRole('button', { name: '确认办理', exact: true }).click()
        await receiptTab.click()
        const receipt = page.getByTestId('workflow-task-action-receipt')
        await receipt.getByRole('heading', { name: '包材要求已确认', exact: true }).waitFor()
        await receipt.getByText(taskName, { exact: true }).waitFor()
        await receipt.getByText('已完成', { exact: true }).waitFor()
        assert.equal(saved, true)
        assert.ok(detailReads > beforeSaveReads, '提交后重新读取同一任务，即使它已移出待办列表')
        await informationTab.click()
        await originalTask.waitFor()
        assert.equal(page.url(), originURL)
        await page.getByRole('dialog').getByRole('button', { name: '返回列表', exact: true }).click()
        await originalTask.waitFor({ state: 'hidden' })
        assert.equal(await page.locator(`[data-task-id="${task.id}"]`).count(), 0)
        assert.equal(await page.evaluate(() => window.history.state?.usr?.workflowTaskReturn ?? null), null)
        await assertNoHorizontalOverflow(page, `task-business-return-${mobile ? 'mobile' : 'desktop'}`)
      },
    }
  })
  return [...returnScenarios, ...createFocusedExceptionScenarios({ assert, path, outputDir, customerRuntimeEffectiveSession, assertNoHorizontalOverflow })]
}

function createFocusedExceptionScenarios({
  assert,
  path,
  outputDir,
  customerRuntimeEffectiveSession,
  assertNoHorizontalOverflow,
}) {
  return [
    { mobile: false, dark: false },
    { mobile: true, dark: false },
    { mobile: true, dark: true },
  ].map(({ mobile, dark }) => {
    const task = {
      id: 98941,
      version: 1,
      task_code: 'source-production_exception-941',
      task_group: 'production_exception',
      task_name: '处理返工异常 RW-FOCUS-041',
      source_type: 'production_fact',
      source_id: 941,
      source_no: 'RW-FOCUS-041',
      task_status_key: 'ready',
      owner_role_key: 'production',
      owner_pool_key: 'production',
      required_capability_key: 'workflow.task.complete',
      created_at: 1791648000,
      priority: 0,
      payload: {
        source_task_contract: 'workflow.source-task/v1',
        source_task_producer: 'production_rework.post',
        source_task_intent_hash: 'a'.repeat(64),
        record_title: '返工记录 RW-FOCUS-041',
        production_fact_id: 941,
        product_name: '月亮小兔',
        handling_note: '缝线不合格，需要返工复检',
        entry_path: '/erp/production/progress',
      },
    }
    const permissions = [
      'workflow.task.read',
      'workflow.task.complete',
      'production.fact.read',
      'mobile.production.access',
    ]
    const checkContinuation = mobile && !dark
    let views = []
    let orderOffsets = []
    let failNextBatch
    return {
      name: `task-exception-focus-${mobile ? (dark ? 'mobile-dark' : 'mobile') : 'desktop'}`,
      path: mobile ? '/m/production/tasks' : '/erp/task-board',
      auth: 'admin',
      themeMode: dark ? 'dark' : 'light',
      viewport: mobile
        ? { width: dark ? 320 : 390, height: 844 }
        : { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      adminProfile: {
        is_super_admin: false,
        roles: [{ role_key: 'production', name: '生产经理' }],
        permissions,
        menus: [
          {
            key: 'task-board',
            path: '/erp/task-board',
            label: '任务管理',
            required_any: ['workflow.task.read'],
            required_all: [],
          },
        ],
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        pages: ['task-board'],
        actions: permissions,
        workflow_visible_owner_role_keys_by_capability: {
          'workflow.task.read': ['production'],
        },
      },
      workflowTaskFixtures: [task],
      beforeNavigate: async (page) => {
        views = []
        orderOffsets = []
        failNextBatch = checkContinuation
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method !== 'get_task_handling_chain') return route.fallback()
          views.push(params.view)
          assert.ok(['task', 'order'].includes(params.view))
          const pagedOrder = checkContinuation && params.view === 'order'
          const offset = params.offset || 0
          if (pagedOrder) {
            orderOffsets.push(offset)
            if (offset > 0 && failNextBatch) {
              failNextBatch = false
              return route.fulfill({ json: {
                jsonrpc: '2.0', id, result: { code: RpcErrorCode.INTERNAL, message: '模拟相关工作续读失败' },
              } })
            }
          }
          const items = [
            { ...task, exception_id: 0 },
            {
              ...task,
              id: 98942,
              task_name: '安排本次返工',
              task_status_key: 'done',
              source_type: 'production_wip_batch',
              operation_code: 'HANDWORK',
              batch_no: 'RW-041-01',
              source_no: 'RW-041-01',
            },
            {
              ...task,
              id: 98943,
              task_name: '本次返工回货复检',
              task_status_key: 'blocked',
              source_type: 'quality_inspection',
              owner_role_key: 'quality',
              operation_code: 'HANDWORK',
              batch_no: 'RW-041-01-尺寸颜色规格核对-'.repeat(3),
            },
          ]
          if (params.view === 'order')
            { items.push(
              ...Array.from({ length: 65 }, (_, index) => ({
                ...task,
                id: 99000 + index,
                task_name: `同订单其他单据任务 ${index + 1}`,
                task_group: 'purchase_order',
                source_type: 'purchase_order',
                source_no: `PO-PARALLEL-${index + 1}`,
                task_status_key: 'blocked',
                discovery: { stage_key: 'purchasing' },
              }))
            ) }
          if (pagedOrder) {
            items.push(...Array.from({ length: 32 }, (_, index) => ({
              ...task,
              id: 99200 + index,
              task_name: `历史单据任务 ${index + 1}`,
              task_status_key: 'done',
            })), {
              ...task,
              id: 99300,
              task_name: '追加的受阻任务',
              source_type: 'purchase_order',
              task_group: 'purchase_order',
              exception_id: 0,
              discovery: { stage_key: 'purchasing' },
              task_status_key: 'blocked',
            })
          }
          return route.fulfill({
            json: {
              jsonrpc: '2.0',
              id,
              result: {
                code: 0,
                message: '',
                data: {
                  items: pagedOrder ? items.slice(offset, offset + 100) : items,
                  truncated: pagedOrder && offset + 100 < items.length,
                  ...(params.view === 'order' ? workflowOrderScopeFixture() : {}),
                },
              },
            },
          })
        })
      },
      verify: async (page) => {
        if (mobile) await page.getByTestId('mobile-role-nav-tasks').click()
        await page.getByRole('button', { name: `查看${task.task_name}详情`, exact: true }).click()
        const chain = page.getByRole('region', { name: '任务进度', exact: true })
        const locate = chain.getByRole('button', { name: '定位本任务', exact: true })
        await locate.waitFor()
        const parallel = chain.locator('[data-group-key="purchase"]')
        const parallelHeader = parallel.locator('.workflow-task-progress-tree__group-heading')
        await parallelHeader.getByText('受阻 65', { exact: true }).waitFor()
        assert.equal(await parallelHeader.getAttribute('aria-expanded'), 'false')
        assert.equal(await chain.locator('[data-task-row]').count(), 1)
        if (checkContinuation) {
          const continuation = chain.getByRole('region', { name: '单据任务续读', exact: true })
          const more = continuation.getByRole('button', { name: '再显示更多', exact: true })
          await more.scrollIntoViewIfNeeded()
          assert.deepEqual(orderOffsets, [0])
          await more.click()
          await continuation.getByRole('alert').getByText('继续加载失败', { exact: true }).waitFor()
          assert.equal(await chain.locator('[data-task-row]').count(), 1)
          assert.deepEqual(orderOffsets, [0, 100])
          await continuation.getByRole('button', { name: '重试', exact: true }).click()
          await continuation.waitFor({ state: 'hidden' })
          assert.deepEqual(orderOffsets, [0, 100, 100])
        }
        await locate.click()
        await page.waitForFunction((id) => Number(document.activeElement?.dataset.progressCurrent) === id, task.id)
        const branch = chain.locator('[data-group-key^="exception-"][data-current]')
        await branch.waitFor()
        assert.equal(await branch.locator('[data-task-row]').count(), 1)
        assert.equal(await branch.locator('.workflow-task-progress-tree__group-heading').getAttribute('aria-expanded'), 'true')
        const reinspection = chain.locator('[data-group-key^="exception-"]:not([data-current])').filter({ hasText: '受阻 1' })
        await reinspection.locator('.workflow-task-progress-tree__group-heading').click()
        await reinspection.getByText(/尺寸颜色规格核对/u).waitFor()
        assert.deepEqual([...new Set(views)].sort(), ['order', 'task'])
        const ids = await chain.locator('[data-task-row]').evaluateAll((rows) => rows.map((row) => row.dataset.taskRow))
        assert.equal(new Set(ids).size, ids.length)
        const variant = mobile ? (dark ? 'mobile-dark' : 'mobile') : 'desktop'
        await chain.screenshot({ path: path.join(outputDir, `order-exception-compact-${variant}.png`), animations: 'disabled' })
        await assertNoHorizontalOverflow(page, 'focused-exception-chain')
      },
    }
  })
}
