import path from 'node:path'
import { checkSiblingTabs } from './slidingMotionAssertions.mjs'
import { trackingData } from './taskTrackingScenarios.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

export function progressTrackingScenario(base, { mobile, assert, outputDir }) {
  const surface = mobile ? 'mobile' : 'desktop'
  let reads = 0
  let detailReads = 0
  return {
    ...base,
    name: `order-process-tracking-${surface}`,
    beforeNavigate: async (page) => {
      await base.beforeNavigate(page)
      reads = 0
      detailReads = 0
      const { summary, detail } = trackingData()
      summary.source_no = 'SO-0001'
      summary.display_context = null
      summary.current_tasks[0].assignee_name = '工程李宁'
      detail.events_truncated = false
      detail.next_event_id = 0
      detail.current_task_access[0].can_handle = !mobile
      await page.route('**/rpc/workflow', async (route) => {
        const { id, method, params } = route.request().postDataJSON()
        const reply = (data, code = 0) =>
          route.fulfill({
            json: { jsonrpc: '2.0', id, result: { code, data } },
          })
        if (method === 'list_tracking') {
          assert.equal(params.scope, 'visible')
          assert.equal(params.source_type, 'sales_order')
          assert.equal(params.record_type, 'flow')
          if (++reads === 1) return reply(null, 50000)
          const items = params.source_id === 1 ? [summary] : []
          if (!mobile && reads === 3) items.push({ ...summary, id: 11, initiator_name: '工程小陈' })
          return reply({
            items,
            total: items.length,
            status_counts: { active: items.length, completed: 0 },
            offset: 0,
            limit: params.limit,
          })
        }
        if (method === 'get_tracking') {
          detailReads++
          assert.deepEqual(params, { kind: 'process', id: 10 })
          return reply({ tracking: detail })
        }
        if (
          method === 'list_exceptions' &&
          params.tracking_kind === 'process'
        ) {
          assert.equal(params.tracking_id, 10)
          const task = {
            id: 301,
            task_name: '工程资料',
            task_status_key: 'ready',
            owner_role_key: 'engineering',
            discovery: {
              assignee_name: '工程李宁',
              path: '订单履约 / 工程资料',
            },
          }
          return reply({
            items: [
              {
                key: 'quality:10',
                number: 'EX-TRACK-010',
                state: 'open',
                reason: '确认样与工艺说明不一致',
                batch_no: 'WIP-TRACK-010',
                occurred_at: '2026-10-13T08:00:00Z',
                tasks: [task],
                task_ids: [301],
                orders: [{ id: 1, number: 'SO-0001' }],
                quality_photo_sources: [],
              },
            ],
            tasks: [],
            orders: [],
            total: 1,
            view_total: 1,
            open: 1,
            closed: 0,
            pending_plan: 1,
            executing: 0,
            pending_tasks: 1,
            affected_orders: 1,
          })
        }
        return route.fallback()
      })
    },
    verify: async (page) => {
      const open = async (no) => {
        const entry = page.getByRole('button', {
          name: mobile ? `查看 ${no} 进度` : '查看交付详情',
          exact: true,
        })
        if (mobile) {
          const card = page.locator('.mobile-progress-card-selection').filter({ has: entry })
          const product = card.locator('.erp-progress-identity strong').first()
          await product.scrollIntoViewIfNeeded()
          await clickTaskCardContent(card, product)
        } else {
          await page.locator('tr.erp-progress-row').filter({ hasText: no }).getByRole('radio').check()
          await entry.click({ timeout: 10000 })
        }
        const initial = page.getByRole('navigation', { name: '订单履约里程碑轨道' })
        await initial.waitFor({ timeout: 8000 })
        await waitForFiniteAnimations(page)
      }
      const panel = page.getByRole('region', { name: '本单流程跟踪' })
      const capture = async (name) => {
        await waitForFiniteAnimations(page)
        await page.screenshot({
          path: path.join(outputDir, `order-${surface}-${name}.png`),
          animations: 'disabled',
        })
      }
      if (mobile) {
        await page.getByTestId('mobile-role-nav-progress').click()
        await page.getByRole('tab', { name: '订单交付', exact: true }).click()
      }
      await open('SO-0001')
      const viewFlow = page.getByRole('tab', { name: '本单流程', exact: true })
      const overview = page.getByRole('tab', { name: '业务追溯', exact: true })
      const openTracking = () => viewFlow.click()
      const tabs = page.getByRole('tablist', { name: '进度明细分类' })
      const checkTabs = !mobile && await checkSiblingTabs(tabs, assert, ['业务追溯', '本单任务', '本单流程'])
      if (!mobile) {
        assert.equal(await panel.count(), 0)
        assert.equal(await page.getByRole('tabpanel', { name: '业务追溯', exact: true }).count(), 1)
        await checkTabs('业务追溯')
        assert.equal(detailReads, 0)
      }
      await capture('overview')
      assert.equal(reads, 0)
      const url = page.url()
      await openTracking()
      await panel
        .getByRole('button', { name: '重新读取', exact: true })
        .click({ timeout: 6000 })
      await panel
        .getByText('EX-TRACK-010', { exact: true })
        .first()
        .waitFor({ timeout: 7000 })
      assert.equal(page.url(), url)
      assert.equal(reads, 2)
      await panel
        .getByText(/工程李宁/u)
        .first()
        .waitFor({ timeout: 5000 })
      assert.equal(await panel.locator('[aria-current="step"]').count(), 1)
      const refresh = panel.getByRole('button', { name: '刷新进度', exact: true })
      if (mobile) {
        await refresh.waitFor()
      } else {
        assert.equal(await refresh.count(), 0)
        assert.equal(await panel.locator('.erp-workflow-tracking-pane-footer').count(), 0)
        assert.equal(await panel.locator('.erp-workflow-tracking-open-task').count(), 0)
        const geometry = await panel.evaluate((node) => {
          const box = (selector) => node.querySelector(selector).getBoundingClientRect()
          const history = node.querySelector('.erp-workflow-tracking-history-heading')
          const title = box('.erp-order-process__choice > strong')
          const steps = box('.erp-task-flow-detail__group .work-section-title > h4')
          const role = box('[aria-current="step"] .erp-workflow-responsibilities')
          const instruction = box('[aria-current="step"] .workflow-inline-journey__instruction')
          return {
            titleOffset: title.left - steps.left,
            roleOffset: instruction.left - role.left,
            gap: instruction.top - role.bottom,
            extraArrow: getComputedStyle(history, '::after').content,
            overflow: node.scrollWidth - node.clientWidth,
          }
        })
        assert(Math.abs(geometry.titleOffset) <= 1 && Math.abs(geometry.roleOffset) <= 1 && geometry.gap >= 0 &&
          geometry.overflow <= 1 && geometry.extraArrow === 'none', JSON.stringify(geometry))
      }
      assert.equal(
        await panel.getByRole('button', { name: /^去处理/u }).count(),
        0
      )
      await panel.evaluate((node) => {
        node.closest('.erp-progress-detail-scroll').scrollTop = 0
      })
      await capture('process')
      const history = panel
        .locator('.erp-workflow-tracking-history-heading')
        .filter({ hasText: '全部节点处理记录' })
      await history.waitFor()
      await panel
        .getByRole('heading', { name: '异常跟踪', level: 4, exact: true })
        .evaluate((element) => {
          const host = element.closest('.erp-progress-detail-scroll')
          host.scrollTop +=
            element.getBoundingClientRect().top -
            host.getBoundingClientRect().top -
            4
        })
      await capture('exceptions')
      await panel
        .getByText('交期和资料已核对', { exact: false })
        .first()
        .waitFor({ timeout: 5000 })
      const related = panel.getByRole('button', { name: /查看任务和记录/u })
      await history.evaluate((element) => {
        const host = element.closest('.erp-progress-detail-scroll')
        host.scrollTop +=
          element.getBoundingClientRect().top -
          host.getBoundingClientRect().top -
          4
      })
      await capture('records')
      if (mobile) {
        assert.equal(await related.count(), 0)
        await tabs.getByRole('tab', { name: '本单任务', exact: true }).click()
        await page.getByRole('tabpanel', { name: '本单任务', exact: true }).waitFor()
        await overview.click()
        await page.getByRole('tabpanel', { name: '业务追溯', exact: true }).waitFor()
        assert.equal(reads, 2)
      } else {
        assert.equal(await related.count(), 0)
        await checkTabs('本单流程')
        await page.getByRole('tab', { name: '本单任务', exact: true }).click()
        await page.getByRole('tabpanel', { name: '本单任务', exact: true }).waitFor()
        assert.equal(await panel.count(), 0)
        await checkTabs('本单任务')
        await overview.click()
        await checkTabs('业务追溯')
        assert.equal(reads, 2, '查任务和返回业务进度不请求流程')
        await viewFlow.click()
        await panel.getByRole('combobox', { name: '本单流程' }).waitFor()
        await history.waitFor()
        assert.equal(await history.isVisible(), true)
        assert.equal(reads, 3, '重新进入流程追溯时同步更新本单流程列表')
        assert.equal(detailReads, 2, '重新进入时读取最新的流程明细')
        assert.equal(page.url(), url)
        const viewport = page.viewportSize()
        await page.setViewportSize({ width: 390, height: 844 })
        await waitForFiniteAnimations(page)
        await panel.evaluate((node) => { node.closest('.erp-progress-detail-scroll').scrollTop = 0 })
        assert(await panel.evaluate((node) => {
          const scroller = node.closest('.erp-progress-detail-scroll')
          return scroller.scrollWidth <= scroller.clientWidth + 1 &&
            node.scrollWidth <= node.clientWidth + 1 && !node.querySelector('.erp-workflow-tracking-pane-footer')
        }), '窄栏保留多流程选择且没有额外操作条和横向溢出')
        await (await checkSiblingTabs(tabs, assert, ['业务追溯', '本单任务', '本单流程']))('本单流程')
        await capture('narrow')
        await page.setViewportSize(viewport)
      }
      if (mobile) {
        await page.locator('.erp-progress-drawer--mobile .mobile-task-flow-header')
          .getByRole('button', { name: '返回交付进度', exact: true }).click()
      } else {
        await page.getByRole('button', { name: '关闭订单进度', exact: true }).last().click()
      }
      await open('SO-0002')
      await openTracking()
      await panel.getByText(/暂无可见的正式流程/u).waitFor({ timeout: 5000 })
      assert.equal(await panel.locator('[aria-current="step"]').count(), 0)
      await capture('empty')
    },
  }
}
