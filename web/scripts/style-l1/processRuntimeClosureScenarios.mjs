import { styleRpcResult } from './rpcMockResult.mjs'
import { workflowOrderScopeFixture } from '../test/workflowOrderScopeFixture.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

export function createProcessRuntimeClosureScenarios({
  assert,
  customerRuntimeEffectiveSession,
  outputDir,
}) {
  const closures = [
    ['desktop', 'succeeded', 'light'],
    ['desktop', 'rejected', 'light'],
    ['desktop', 'cancelled', 'light'],
    ['desktop', 'compensated', 'dark'],
    ['mobile', 'cancelled', 'light'],
    ['mobile', 'compensated', 'dark'],
  ].map(([surface, kind, themeMode]) => {
    const withdrawn = ['cancelled', 'compensated'].includes(kind)
    const compensated = kind === 'compensated'
    const role = compensated ? 'finance' : 'boss'
    const processID = 9510
    const taskName = compensated ? '核对收付款执行交接' : '核对订单审批结果'
    const sourceType = compensated ? 'finance_payment' : 'sales_order'
    const sourceNo = compensated ? 'PAY-L1-501' : 'SO-L1-601'
    const reason = `本次${kind === 'cancelled' ? '来源取消' : compensated ? '补偿终止' : kind === 'rejected' ? '审批退回' : '正常结束'}已记录。${'核对原单及已记录的处理依据；'.repeat(16)}`
    const completedNode = {
      id: 9511,
      process_instance_id: processID,
      node_key: compensated ? 'approve_finance_payment' : 'submit_sales_order',
      node_type: 'domain_command',
      attempt: 1,
      version: 2,
      status: 'completed',
    }
    const linkedNode = {
      id: 9512,
      process_instance_id: processID,
      node_key: compensated ? 'finance_payment_execution' : 'order_approval',
      node_type: compensated ? 'human_task' : 'approval',
      attempt: 1,
      version: 2,
      status: withdrawn ? 'withdrawn' : 'completed',
      outcome: withdrawn
        ? 'source.cancelled_withdrawal'
        : kind === 'rejected'
          ? 'rejected'
          : 'approved',
    }
    const processContext = {
      source: { type: sourceType, id: 601, no: sourceNo },
      process_instance: {
        id: processID,
        process_key: compensated
          ? 'finance_payment_approval'
          : 'sales_order_acceptance',
        process_version: 'v1',
        status: 'completed',
        started_at: 1_800_000_000,
        completed_at: 1_800_000_100,
        resolution_kind: kind,
        resolution_reason: reason,
        resolved_at: 1_800_000_100,
      },
      nodes: [completedNode, linkedNode],
      linked_node: linkedNode,
      current_nodes: [],
      completed_nodes: withdrawn
        ? [completedNode]
        : [completedNode, linkedNode],
      current_responsibilities: [],
      approval_form: null,
    }
    const statusLabel = {
      succeeded: '正常结束',
      rejected: '已退回结束',
      cancelled: '已取消',
      compensated: '已补偿结束',
    }[kind]
    return {
      name: `workflow-process-closure-${surface}-${kind}`,
      path:
        surface === 'mobile'
          ? `/m/${role}/tasks`
          : '/erp/task-board?lane=finished',
      viewport:
        surface === 'mobile'
          ? { width: 390, height: 844 }
          : { width: 1440, height: 900 },
      auth: 'admin',
      themeMode,
      customerKey: 'yoyoosun',
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        configRevision: 'style-l1-process-closure',
        roles: [role],
        pages: ['task-board'],
        workPools: [role],
        actions: [
          'workflow.task.read',
          'mobile.boss.access',
          'mobile.finance.access',
        ],
        workflow_visible_owner_role_keys_by_capability: {
          'workflow.task.read': [role],
        },
      },
      adminProfile: {
        id: 1,
        username: 'style-l1-process-closure',
        is_super_admin: false,
        roles: [{ role_key: role, name: role === 'boss' ? '老板' : '财务' }],
        permissions: ['workflow.task.read', `mobile.${role}.access`],
        menus: [
          {
            key: 'task-board',
            label: '任务管理',
            path: '/erp/task-board',
            required_any: ['workflow.task.read'],
            required_all: [],
          },
        ],
      },
      workflowTaskFixtures: [
        {
          id: 9513,
          task_code: `STYLE-L1-PROCESS-CLOSURE-${kind}`,
          task_group: compensated
            ? 'finance_payment_execution'
            : 'order_approval',
          task_name: taskName,
          source_type: sourceType,
          source_id: 601,
          source_no: sourceNo,
          process_instance_id: processID,
          process_node_instance_id: linkedNode.id,
          task_status_key: withdrawn
            ? 'withdrawn'
            : kind === 'rejected'
              ? 'rejected'
              : 'done',
          owner_role_key: role,
          created_at: 1_800_000_000,
          completed_at: 1_800_000_100,
          version: 2,
          payload: {},
        },
      ],
      workflowProcessContextFixtures: [{ taskID: 9513, processContext }],
      verify: async (page) => {
        if (surface === 'mobile') {
          await page.getByText('已办', { exact: true }).click()
          const card = page
            .locator('.erp-mobile-list-item')
            .filter({ hasText: taskName })
          await clickTaskCardContent(
            card,
            card.getByText(taskName, { exact: true })
          )
        } else {
          await page
            .getByRole('button', { name: `查看${taskName}详情`, exact: true })
            .click()
        }
        await page.getByRole('tab', { name: '同单关联', exact: true }).click()
        const stage = page.locator('.workflow-task-progress__content:has(.workflow-task-steps)')
        await stage.waitFor({ state: 'visible' })
        await waitForFiniteAnimations(page)
        if (surface === 'mobile') await stage.scrollIntoViewIfNeeded()
        const parent =
          surface === 'mobile'
            ? page.getByTestId('mobile-task-process-context')
            : page.locator('.erp-task-action-drawer')
        assert.match(await parent.innerText(), new RegExp(statusLabel, 'u'))
        assert.match(
          await stage.innerText(),
          new RegExp(`结束原因：${reason}`, 'u')
        )
        assert.equal(await stage.getAttribute('data-handoff-kind'), 'end')
        assert.equal(await stage.locator('[aria-current="step"]').count(), 0)
        assert.equal(
          await stage
            .locator('[data-tone="withdrawn"]')
            .count(),
          withdrawn ? 1 : 0
        )
        assert.equal(
          await stage
            .locator('[data-tone="completed"]')
            .count(),
          withdrawn || kind === 'rejected' ? 1 : 2
        )
        if (withdrawn) {
          assert.match(await stage.innerText(), /已撤回/u)
          assert.ok(await stage.locator('[data-tone="withdrawn"] strong').count() > 0)
        }
        const geometry = await stage.evaluate((root) => {
          const markers = [...root.querySelectorAll('li > span')].map((node) => node.getBoundingClientRect())
          return {
            steps: markers.length,
            aligned: markers.every((marker, index) => marker.width > 0 && marker.height > 0 &&
              Math.abs(marker.top - markers[0].top) <= 1 && (!index || marker.left > markers[index - 1].right)),
            overflow: Math.max(root.scrollWidth - root.clientWidth, document.documentElement.scrollWidth - innerWidth),
            handoffBelow: root.querySelector('p').getBoundingClientRect().top >= root.querySelector('ol').getBoundingClientRect().bottom - 1,
          }
        })
        assert.ok(geometry.steps >= 2 && geometry.aligned && geometry.handoffBelow && geometry.overflow <= 1, JSON.stringify(geometry))
        assert.equal(
          await parent
            .getByRole('button', { name: '选择处理方式', exact: true })
            .count(),
          0
        )
      },
    }
  })
  const finance = closures.filter((scenario) => scenario.name.endsWith('-compensated'))
  return [...closures, ...finance.flatMap((base) => ['payment', 'shipment'].map((flow) =>
    completedFinanceProgress(base, flow, assert, outputDir)
  ))]
}

function completedFinanceProgress(base, flow, assert, outputDir) {
  const mobile = base.path.startsWith('/m/')
  const payment = flow === 'payment'
  const name = `task-progress-${flow}-${mobile ? 'mobile' : 'desktop'}`
  const original = base.workflowProcessContextFixtures[0].processContext
  const source = { ...original.source, type: payment ? 'finance_payment' : 'shipment', no: payment ? 'PAY-601' : 'SH-601' }
  const process = { ...original.process_instance, process_key: payment ? 'finance_payment_approval' : 'finished_goods_delivery', resolution_kind: 'succeeded', resolution_reason: null }
  const nodes = (payment ? [
    ['finance_payment_approval', 'approval'], ['approve_finance_payment', 'domain_command'],
    ['finance_payment_execution', 'human_task'], ['post_finance_payment', 'domain_command'], ['end', 'end'],
  ] : [
    ['shipment_finance_approval', 'approval'], ['shipment_finance_release', 'domain_command'], ['end', 'end'],
  ]).map(([node_key, node_type], index) => ({
    id: 9660 + index,
    node_key,
    node_type,
    process_instance_id: process.id,
    version: 2,
    attempt: 1,
    status: 'completed',
    started_at: index ? process.completed_at : process.started_at,
    completed_at: process.completed_at,
    completed_by_name: node_type === 'end' ? '' : payment && index < 2 ? '演示老板' : '演示财务',
  }))
  const linked = nodes[payment ? 2 : 0]
  const task = {
    ...base.workflowTaskFixtures[0],
    task_group: linked.node_key,
    task_name: payment ? '收付款执行交接' : '出货财务审批',
    task_status_key: 'done',
    source_type: source.type,
    source_no: source.no,
    process_node_instance_id: linked.id,
  }
  const context = { ...original, source, process_instance: process, nodes, completed_nodes: nodes, linked_node: linked }
  const related = { id: 9600, task_name: '采购到货点数', task_status_key: 'ready', owner_role_key: 'warehouse', source_type: 'purchase_order', source_no: 'PO-601' }
  const summary = {
    ...process,
    kind: 'process',
    title: '',
    source_type: source.type,
    source_id: source.id,
    source_no: source.no,
    display_context: null,
    updated_at: process.completed_at,
    initiator_name: '演示财务',
    initiator_role_key: 'finance',
    current_tasks: [],
  }
  const detail = {
    summary,
    nodes,
    current_task_access: [],
    events_truncated: false,
    next_event_id: 0,
    tasks: [{ task_id: task.id, task_name: task.task_name, node_instance_id: linked.id, owner_role_key: 'finance', assignee_name: '演示财务', status: 'done', created_at: task.created_at, completed_at: process.completed_at, due_at: null }],
    events: [{ id: 71, task_id: task.id, event_type: 'status_changed', actor_role_key: 'finance', actor_display_name: '演示财务', from_status_key: 'ready', to_status_key: 'done', reason: '已核对本次申请', created_at: process.completed_at }],
  }
  let trackingReads = 0
  let failTracking = false
  return {
    ...base,
    name,
    themeMode: mobile ? 'dark' : 'light',
    viewport: mobile ? { width: 320, height: 820 } : { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    workflowTaskFixtures: [task],
    workflowProcessContextFixtures: [{ taskID: task.id, processContext: context }],
    beforeNavigate: async (page) => {
      trackingReads = 0
      failTracking = false
      await page.route('**/rpc/workflow', async (route) => {
        const { method, params, id } = route.request().postDataJSON()
        const reply = (data) => route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
        if (method === 'get_tracking') {
          assert.deepEqual(params, { kind: 'process', id: process.id })
          trackingReads++
          if (failTracking) return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 500, message: '模拟读取流程失败' } } })
          return reply({ tracking: detail })
        }
        if (method === 'list_exceptions' && params.tracking_id === process.id) {
          return reply({ items: [], tasks: [], orders: [], total: 0, view_total: 0, open: 0, closed: 0, pending_plan: 0, executing: 0, pending_tasks: 0, affected_orders: 0 })
        }
        if (method === 'get_task_handling_chain') {
          assert.equal(payment, false)
          return reply({ items: [task, related], truncated: false, ...(params.view === 'order' ? workflowOrderScopeFixture('SO-601') : {}) })
        }
        return route.fallback()
      })
    },
    verify: async (page) => {
      if (mobile) {
        await page.getByText('已办', { exact: true }).click()
        const card = page.locator('.erp-mobile-list-item').filter({ hasText: task.task_name })
        await clickTaskCardContent(card, card.getByText(task.task_name, { exact: true }))
      } else {
        await page.getByRole('button', { name: `查看${task.task_name}详情`, exact: true }).click()
      }
      const info = page.locator('.workflow-task-information:visible')
      await page.getByRole('tab', { name: '同单关联', exact: true }).click()
      const progress = info.locator('.workflow-task-progress')
      const track = progress.locator('.workflow-task-steps')
      await track.waitFor()
      const labels = payment ? ['收付款审批', '确认收付款申请', '收付款执行交接', '收付款入账与核销'] : ['出货财务审批', '财务放行']
      assert.deepEqual(await track.locator('strong').allTextContents(), labels)
      const peers = progress.getByRole('region', { name: '相关工作', exact: true })
      if (payment) assert.equal(await peers.count(), 0)
      else {
        await peers.getByRole('tabpanel').first().waitFor()
        await peers.getByText('当前账号可见', { exact: true }).waitFor()
        await peers.getByRole('tab', { name: '待办 1', selected: true }).waitFor()
        await peers.locator('[data-task-row="9600"] .workflow-task-progress-tree__detail').waitFor()
      }
      const check = async () => {
        assert.equal((await progress.innerText()).match(/正常结束/gu)?.length, 1)
        assert.deepEqual(await track.locator('strong').allTextContents(), labels)
        assert.equal(await progress.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), true)
        if (!payment) assert.equal(await peers.locator('[data-task-row="9600"] .workflow-task-progress-tree__detail').isVisible(), true)
      }
      await waitForFiniteAnimations(page)
      await check()
      await progress.screenshot({ path: `${outputDir}/${name}-summary.png`, animations: 'disabled' })
      await progress.locator('.erp-task-flow-detail').first().waitFor()
      const steps = progress.getByRole('list', { name: '本次流程步骤' })
      await steps.getByText('流程结束', { exact: true }).waitFor()
      assert.equal(await steps.locator(':scope > li').count(), nodes.length)
      await steps.getByText('已核对本次申请', { exact: true }).waitFor()
      const empty = progress.getByText('本流程暂无可见异常', { exact: true })
      await empty.waitFor()
      assert.ok(await empty.evaluate((node) => node.closest('[aria-label="异常跟踪"]').getBoundingClientRect().height <= 54))
      const detail = progress.getByRole('region', { name: '流程详情', exact: true })
      const trackingFooter = detail.locator('.erp-workflow-tracking-pane-footer')
      assert.equal(await trackingFooter.count(), 0)
      assert.equal(await detail.getByRole('button', { name: '刷新进度', exact: true }).count(), 0)
      const groups = await detail.locator('.erp-task-flow-detail > *').evaluateAll((items) =>
        items.map((item) => item.matches('.erp-workflow-tracking-history') ? item.querySelector('h3 strong').textContent : item.getAttribute('aria-label'))
      )
      assert.deepEqual(groups, ['流转步骤', '发起信息', '异常跟踪', '全部节点处理记录'])
      await detail.getByText('当前账号可见 1 条', { exact: true }).waitFor()
      const history = detail.locator('section[aria-label="整条流程处理记录"]')
      assert.equal(await history.locator('details,summary').count(), 0)
      await history.getByText('已核对本次申请', { exact: true }).waitFor()
      assert.equal(await history.isVisible(), true)
      await check()
      await progress.screenshot({ path: `${outputDir}/${name}-detail.png`, animations: 'disabled' })
      if (!mobile) {
        await progress.getByRole('heading', { name: '任务进度', exact: true }).evaluate((node) => node.scrollIntoView({ block: 'start' }))
        await page.screenshot({ path: `${outputDir}/${name}-workspace.png`, animations: 'disabled' })
      } else {
        await progress.getByRole('heading', { name: '任务进度', exact: true }).evaluate((node) => node.scrollIntoView({ block: 'start' }))
        await page.screenshot({ path: `${outputDir}/${name}-workspace.png`, animations: 'disabled' })
        await peers.evaluate((node) => node.scrollIntoView({ block: 'center' }))
        await page.screenshot({ path: `${outputDir}/${name}-related.png`, animations: 'disabled' })
      }
      assert.equal(await steps.count(), 1)
      await check()
      const beforeReopen = trackingReads
      failTracking = true
      const refresh = progress.getByRole('button', { name: '刷新流程', exact: true })
      if (mobile) {
        await refresh.click()
      } else {
        assert.equal(await refresh.count(), 0)
        await page.locator('.erp-task-action-drawer .app-panel-close').click()
        await info.waitFor({ state: 'hidden' })
        await page.getByRole('button', { name: '查看' + task.task_name + '详情', exact: true }).click()
        await page.getByRole('tab', { name: '同单关联', exact: true }).click()
      }
      const recovery = detail.getByRole('alert').filter({ hasText: '暂时无法读取任务进度' })
      await recovery.waitFor()
      assert.equal(trackingReads, beforeReopen + 1)
      assert.equal(await trackingFooter.count(), 0)
      const retry = recovery.getByRole('button', { name: '重新读取', exact: true })
      assert.equal(await detail.getByRole('button', { name: '重新读取', exact: true }).count(), 1)
      await check()
      await progress.screenshot({ path: `${outputDir}/${name}-retry.png`, animations: 'disabled' })
      failTracking = false
      await retry.click()
      await steps.getByText('流程结束', { exact: true }).waitFor()
      assert.equal(trackingReads, beforeReopen + 2)
      assert.equal(await trackingFooter.count(), 0)
      assert.equal(await recovery.count(), 0)
      await check()
    },
  }
}
