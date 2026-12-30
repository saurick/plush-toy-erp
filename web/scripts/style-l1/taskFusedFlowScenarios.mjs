import { openMobileTaskView } from './mobileTaskNavigation.mjs'
import { PermissionCode } from '../../src/common/consts/permissions.generated.mjs'
import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'

export function createTaskFusedFlowScenarios({ assert, path, outputDir, customerRuntimeEffectiveSession }) {
  const scenarios = ['desktop', 'mobile'].flatMap((surface) => ['light', 'dark'].map((themeMode) => {
    const mobile = surface === 'mobile'
    const actions = Object.values(PermissionCode)
    const task = { id: 99001, version: 1, task_code: 'TASK-FUSED-001', task_name: '核对订单资料', task_group: 'material_check', owner_role_key: 'engineering', task_status_key: 'blocked', blocked_reason: '规格待核对', source_type: 'sales_order', source_id: 1, source_no: 'SO-FUSED-001', created_at: 1790085600, required_capability_key: 'workflow.task.complete', display_context: { available: true, source_no: 'SO-FUSED-001', items: [{ kind: 'product', name: '海盐企鹅', code: '27007#' }] } }
    let attempts = 0
    let failSubmit = true
    let applied = 0
    return {
      name: `task-fused-flow-${surface}-${themeMode}`,
path: mobile ? '/m/engineering/tasks' : '/erp/task-board?mode=todo',
auth: 'admin',
customerKey: 'yoyoosun',
themeMode,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1920, height: 1080 },
deviceScaleFactor: mobile ? 1 : 2,
      adminProfile: { id: 1, username: 'style-l1-fused', is_super_admin: true, permissions: actions, roles: [{ role_key: 'engineering' }], menus: [{ key: 'task-board', path: '/erp/task-board' }] },
      effectiveSession: { ...customerRuntimeEffectiveSession, actions, roles: ['engineering'], workPools: ['engineering'], workflow_visible_owner_role_keys_by_capability: Object.fromEntries(actions.filter((key) => key.startsWith('workflow.task.')).map((key) => [key, ['engineering']])) },
      workflowTaskFixtures: [task],
      beforeNavigate: async (page) => {
        attempts = 0; failSubmit = true; applied = 0
        await page.route('**/rpc/workflow', async (route) => {
          const body = route.request().postDataJSON()
          if (body.method === 'resume_task_action') {
            attempts++
            if (failSubmit) return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: RpcErrorCode.INTERNAL, msg: '模拟暂时失败' } } })
            applied++
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        if (mobile) await openMobileTaskView(page, '待办')
        await page.getByRole('button', { name: '查看核对订单资料详情', exact: true }).click()
        const surfaceRoot = mobile ? page.getByTestId('mobile-task-detail-screen') : page.locator('.erp-task-action-drawer')
        const steps = page.getByRole('tablist', { name: '任务处理步骤', exact: true })
        await steps.getByRole('tab', { name: '任务详情', selected: true }).waitFor()
        assert.deepEqual(await steps.getByRole('tab').allTextContents(), ['任务详情', '同单关联', '处理记录'])
        await surfaceRoot.locator('.workflow-task-info-card[aria-label="任务信息"]').waitFor()
        assert.equal(await surfaceRoot.getByRole('button', { name: '复制任务信息', exact: true }).count(), 0)
        if (!mobile) {
          assert.equal(await surfaceRoot.evaluate((el) => {
            const layout = el.closest('.app-side-layout')
            const list = layout?.querySelector(':scope > .app-side-source')
            return layout?.dataset.splitLayout === 'right' && list.getBoundingClientRect().width > 0 && !list.inert && !el.closest('.ant-modal')
          }), true)
        }
        await steps.getByRole('tab', { name: '处理记录' }).click()
        await steps.getByRole('tab', { name: '任务详情' }).click()
        const processing = surfaceRoot.getByTestId('workflow-task-processing-section')
        await processing.waitFor()
        assert.equal(await surfaceRoot.locator(':scope > footer').count(), 0)
        await processing.getByRole('button', { name: '解除任务阻塞', exact: true }).click()
        const action = page.getByRole('dialog', { name: '解除任务阻塞', exact: true })
        const reason = action.locator('textarea')
        await reason.fill('规格已经核对，恢复办理。')
        const submit = action.getByRole('button', { name: '解除阻塞', exact: true })
        await submit.click()
        await page.waitForFunction(() => {
          const button = document.querySelector('.erp-task-collaboration-modal .ant-modal-footer .ant-btn-primary')
          return button && !button.disabled && !button.classList.contains('ant-btn-loading')
        })
        assert.ok(attempts >= 1)
        assert.equal(applied, 0)
        assert.equal(await reason.inputValue(), '规格已经核对，恢复办理。', '协作失败时保留输入')
        failSubmit = false
        await submit.click()
        const receipt = page.getByTestId('workflow-task-action-receipt').filter({ visible: true })
        await receipt.waitFor()
        assert.equal(applied, 1, '只在显式重试后成功办理一次')
        assert.match(await receipt.innerText(), /恢复|解除|已/u)
        if (mobile) assert.ok(new URL(page.url()).pathname.startsWith('/m/engineering/'))
        await page.screenshot({ path: path.resolve(outputDir, `task-fused-flow-${surface}-${themeMode}-receipt.png`) })
        await page.mouse.move(8, mobile ? 832 : 1068)
        await page.waitForFunction(() => ![...document.querySelectorAll('.ant-message-notice')].some((node) => node.getBoundingClientRect().height > 0))
        if (mobile) await action.getByRole('button', { name: '关闭', exact: true }).last().click()
        await steps.getByRole('tab', { name: '处理记录' }).click()
        await steps.getByRole('tab', { name: '任务详情' }).click()
        await surfaceRoot.locator('.workflow-task-info-card[aria-label="任务信息"]').waitFor()
        assert.equal(applied, 1, '回看任务和结果不会再次提交')
      },
    }
  }))
  const paging = scenarios.filter(({ themeMode }) => themeMode === 'light').map((base) => {
    const mobile = base.path.startsWith('/m/')
    const [first] = base.workflowTaskFixtures
    const other = { ...first, id: first.id + 1, task_code: 'TASK-FUSED-002', task_name: '补齐订单信息', source_id: 2 }
    const calls = []
    return {
      ...base,
      name: mobile ? 'task-event-paging-mobile' : 'task-event-paging-desktop',
      workflowTaskFixtures: [first, other],
      beforeNavigate: async (page) => {
        calls.length = 0
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'list_task_events') return route.fallback()
          const task = params.task_id === first.id ? first : other
          const cursor = params.before_event_id || 0
          calls.push([task.id, params.scope || 'task', cursor])
          const ids = task === other ? [12] : cursor ? [7] : [9, 8]
          const items = ids.map((number) => ({
            id: number,
            task_id: task.id,
            task,
            event_type: 'status_changed',
            task_version: number,
            created_at: task.created_at + number,
            from_status_key: 'ready',
            to_status_key: 'blocked',
            reason: `核对记录第${number}条`,
          }))
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data: { items, truncated: ids.length === 2 } } } })
        })
      },
      verify: async (page) => {
        if (mobile) await page.getByTestId('mobile-role-nav-tasks').click()
        const root = mobile ? page.getByTestId('mobile-task-detail-screen') : page.locator('.erp-task-action-drawer')
        const trail = root.getByTestId('workflow-task-event-trail')
        const open = async (task, number) => {
          await page.getByRole('button', { name: `查看${task.task_name}详情`, exact: true }).click()
          const tabs = mobile ? page.getByTestId('mobile-task-flow-steps') : root
          await tabs.getByRole('tab', { name: '处理记录', exact: true }).click()
          await trail.getByText(`核对记录第${number}条`, { exact: false }).waitFor({ timeout: 6000 })
        }
        const close = async () => {
          if (mobile) await page.getByRole('button', { name: '返回任务列表', exact: true }).click()
          else await root.getByRole('button', { name: '返回列表', exact: true }).click()
          await root.waitFor({ state: 'hidden', timeout: 5000 })
        }
        await open(first, 9)
        for (const scope of ['只看本任务', '含关联任务']) {
          await trail.getByText(scope, { exact: true }).click()
          await trail.getByRole('button', { name: mobile ? /再显示/u : /加载更早记录/u }).click()
          await trail.getByText('核对记录第7条', { exact: false }).waitFor({ timeout: 6000 })
          assert.match(await trail.innerText(), /核对记录第9条/u)
        }
        await close()
        await open(other, 12)
        await close()
        const before = calls.length
        await open(first, 9)
        await trail.getByText('含关联任务', { exact: true }).click()
        await trail.getByText('核对记录第8条', { exact: false }).waitFor({ timeout: 6000 })
        const visible = await trail.innerText()
        assert.match(visible, /核对记录第8条/u)
        assert.doesNotMatch(visible, /核对记录第(?:7|12)条/u)
        for (const scope of ['task', 'flow']) {
          const cursors = (entries) => entries.filter(([id, s]) => id === first.id && s === scope).map(([, , n]) => n)
          assert.ok(cursors(calls.slice(0, before)).includes(8))
          assert.deepEqual(cursors(calls.slice(before)), [0])
        }
      },
    }
  })
  return [...scenarios, ...paging]
}
