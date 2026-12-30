import { cancelMobileListSearch, mobileSearchPage, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { assertMobileBackToTop } from './mobileBackToTopAssertions.mjs'
import { assertTrackingNavigation, assertTrackingExceptionContext, createTaskTrackingScenarios, trackingData } from './taskTrackingScenarios.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertTaskCopy, clickTaskCardContent } from './taskCopyAssertions.mjs'
import { pullToRefresh } from './mobileGestureAssertions.mjs'
import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'

export function createMobileWorkflowTrackingScenarios(deps) {
  const { assert, path, outputDir, assertNoHorizontalOverflow } = deps
  return createTaskTrackingScenarios(deps).slice(0, 2).map((base) => {
    const readonly = base.themeMode === 'dark'
    const actions = ['mobile.engineering.access', ...base.adminProfile.permissions.filter((action) => !readonly || !['workflow.task.update', 'workflow.task.complete'].includes(action))]
    const offsets = []
    let deny = ''
    return {
      ...base,
      name: `mobile-workflow-tracking-${base.themeMode}`,
      path: '/m/engineering/tasks?tracking=visible&track_source_type=sales_order&track_source_id=1',
      customerKey: 'yoyoosun',
      viewport: { width: readonly ? 320 : 390, height: 844 },
      deviceScaleFactor: 2,
      adminProfile: { ...base.adminProfile, permissions: actions, menus: [] },
      effectiveSession: { ...base.effectiveSession, actions, pages: [] },
      beforeNavigate: async (page) => {
        offsets.length = 0
        deny = ''
        // 关联页面按来源只读流程，首批、续读和恢复都必须返回同一单据下的流程。
        const { summary, now } = trackingData()
        const flows = Array.from({ length: 41 }, (_, index) => index === 20 ? summary : ({
          ...summary,
          id: 101 + index,
          current_tasks: [],
          display_context: null,
          status: 'completed',
          completed_at: now + 180,
          resolution_kind: 'succeeded',
        }))
        const failOnce = new Set([0, 20])
        const fixture = readonly ? createTaskTrackingScenarios(deps, { readonly: true })[1] : base
        await fixture.beforeNavigate(page)
        await page.route('**/rpc/workflow', (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method === 'list_tracking') {
            assert.equal(params.scope, 'visible')
            assert.equal(params.record_type, 'flow')
            assert.equal(params.source_type, 'sales_order')
            assert.equal(params.source_id, 1)
            offsets.push(params.offset || 0)
            if (deny === (params.offset > 0 ? 'append' : 'refresh')) {
              return route.fulfill({ json: {
                jsonrpc: '2.0', id, result: { code: RpcErrorCode.PERMISSION_DENIED, message: '无权查看该单据的流转记录' },
              } })
            }
            const offset = params.offset || 0
            if (failOnce.delete(offset)) {
              return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 500, message: '读取暂不可用', data: {} } } })
            }
            const items = params.keyword ? [] : flows
            const data = {
              items: items.slice(offset, offset + params.limit),
              total: items.length,
              status_counts: { active: items.length ? 1 : 0, completed: Math.max(0, items.length - 1) },
              limit: params.limit,
              offset,
            }
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        const panel = page.getByRole('region', { name: '流程跟踪', exact: true })
        const scroll = page.getByTestId('mobile-role-scroll')
        await panel.getByText('当前单据的流转记录', { exact: true }).waitFor()
        assert.equal(await panel.getByRole('group', { name: '跟踪范围', exact: true }).count(), 0)
        assert.equal(await panel.getByRole('button', { name: '清除单据范围', exact: true }).count(), 0)
        await panel.getByRole('button', { name: '重新读取', exact: true }).click()
        await panel.locator('[data-mobile-tracking-entry="process:101"]').waitFor()
        const searchPage = mobileSearchPage(page)
        const search = searchPage.getByLabel('搜索流转记录', { exact: true })
        await submitMobileListSearch(page, search, '不存在的单据')
        await searchPage.getByText('没有找到符合条件的记录', { exact: true }).waitFor()
        await cancelMobileListSearch(page)
        const continuation = panel.locator('.erp-mobile-list-continuation')
        const more = continuation.getByRole('button', { name: /^再显示/u })
        const previousOffsets = [...offsets]
        await more.scrollIntoViewIfNeeded()
        await page.waitForTimeout(250)
        assert.deepEqual(offsets, previousOffsets, '滚到流转记录末尾不请求下一批')
        await more.click()
        await continuation.getByRole('button', { name: '重试', exact: true }).waitFor()
        assert.equal(await panel.locator('[data-mobile-tracking-entry]').count(), 20, '追加失败保留首批记录')
        assert.deepEqual(offsets, [...previousOffsets, 20])
        await continuation.getByRole('button', { name: '重试', exact: true }).click()
        const card = panel.locator('[data-mobile-tracking-entry="process:10"]')
        await card.waitFor()
        assert.equal(await card.evaluate((node) => getComputedStyle(node).padding), '8px 10px')
        assert.equal(await panel.locator('[data-mobile-tracking-entry]').count(), 40)
        assert.deepEqual(offsets, [...previousOffsets, 20, 20], '重试只读取失败的批次')
        assert.match(await card.innerText(), /SO-TRACK-001.*工程资料.*岗位：工程 · 待处理/s)
        assert.equal((await card.innerText()).match(/待处理/gu)?.length, 1)
        await card.scrollIntoViewIfNeeded()
        await waitForFiniteAnimations(page)
        await page.screenshot({ path: path.join(outputDir, `mobile-workflow-tracking-${base.themeMode}-list.png`) })
        const documentNumber = card.getByText('SO-TRACK-001', { exact: true })
        await clickTaskCardContent(card, documentNumber)
        const drawer = page.getByRole('dialog', { name: '流程跟踪', exact: true })
        await drawer.getByText('全部节点处理记录', { exact: true }).waitFor()
        await drawer.getByText('任务状态 · 待处理 → 已完成', { exact: true }).first().waitFor()
        assert.match(await drawer.locator('.erp-workflow-initiator').innerText(), /业务小李.*发起岗位：业务/s)
        await assertTrackingNavigation(page, assert, drawer)
        await assertTrackingExceptionContext(page, assert, drawer, path.join(outputDir, `tracking-exceptions-mobile-${base.themeMode}.png`))
        assert.match(await drawer.innerText(), /订单审批.*工程资料/s)
        const current = drawer.getByRole('group', { name: '当前进度', exact: true })
        assert.match(await current.innerText(), /工程资料.*岗位：工程.*下一步.*核对任务要求并提交办理结果/su)
        await assertTaskCopy(page, drawer.getByRole('button', { name: '复制单据编号', exact: true }), 'SO-TRACK-001')
        await drawer.locator('.erp-workflow-tracking-history').getByRole('button', { name: /^再显示/u }).click()
        await drawer.getByText('审批已发起', { exact: true }).waitFor()
        const trackingViewport = page.viewportSize()
        await page.setViewportSize({ ...trackingViewport, height: 600 })
        assert(await assertMobileBackToTop(page, drawer.locator('.app-panel-body')), '小屏流程长历史支持回顶')
        await page.setViewportSize(trackingViewport)
        await assertNoHorizontalOverflow(page, '手机任务流转详情')
        await page.screenshot({ path: path.join(outputDir, `mobile-workflow-tracking-${base.themeMode}-detail.png`) })
        assert.equal(await drawer.getByRole('region', { name: '流程概况', exact: true }).getByRole('group', { name: '当前进度', exact: true }).getByRole('button').count(), 0)
        const drawerScroll = drawer.locator('.app-panel-body')
        const savedDetailTop = await drawerScroll.evaluate((node) => {
          node.scrollTop = node.scrollHeight - node.clientHeight
          return node.scrollTop
        })
        assert(savedDetailTop > 0)
        const taskEntry = drawer.locator('.app-panel-footer').getByRole('button', { name: readonly ? '查看任务' : '去处理工程资料', exact: true })
        await taskEntry.click()
        await drawer.getByRole('alert').waitFor()
        await taskEntry.click()
        const detail = page.getByTestId('mobile-task-detail-screen')
        await detail.waitFor()
        await drawer.waitFor({ state: 'hidden' })
        const header = page.locator('.mobile-task-flow-header:visible')
        await header.getByRole('tab', { name: '同单关联', exact: true }).click()
        const flowEntry = detail.getByRole('button', { name: '刷新流程', exact: true })
        await flowEntry.waitFor()
        assert.equal(await detail.locator('.workflow-process-stage__list').count(), 0)
        const entryURL = page.url()
        const historyDepth = await page.evaluate(() => history.length)
        const flow = detail.getByRole('region', { name: '流程详情', exact: true })
        for (let i = 0; i < 2; i++) {
          await flowEntry.tap()
          await flow.getByRole('list', { name: '本次流程步骤' }).waitFor()
          assert.equal(await drawer.isVisible(), false)
          assert.equal(await detail.isVisible(), true)
          assert.equal(await page.evaluate(() => history.length), historyDepth)
          assert.equal(page.url(), entryURL)
          assert.equal(await flow.isVisible(), true)
          assert.equal(await flowEntry.getAttribute('aria-expanded'), null)
        }
        await header.getByRole('tab', { name: '任务详情', exact: true }).click()
        await detail.getByText('电脑办理 · 手机可看资料', { exact: true }).waitFor()
        assert.equal(await header.getByRole('tab', { name: '任务办理', exact: true }).count(), 0)
        assert.equal(await detail.getByRole('button', { name: '选择处理方式', exact: true }).count(), 0)
        assert.equal(await page.locator('[data-business-action-key="post"]:visible').count(), 0, '工程资料在手机仅查看，不提供事实过账动作')
        await page.locator('.mobile-task-flow-header:visible').getByRole('button', { name: '返回流程跟踪', exact: true }).click()
        await drawer.getByText('全部节点处理记录', { exact: true }).waitFor()
        await drawer.getByText('审批已发起', { exact: true }).waitFor()
        await page.waitForFunction((top) => {
          const body = document.querySelector('.erp-workflow-tracking-drawer .app-panel-body')
          return Math.abs((body?.scrollTop || 0) - top) <= 2
        }, savedDetailTop)
        await drawer.locator('.app-panel-header').getByRole('button', { name: '返回列表', exact: true }).click()
        await drawer.waitFor({ state: 'hidden' })
        await card.waitFor()
        assert.ok(await card.isVisible())
        await waitForFiniteAnimations(page)
        assert.ok(await scroll.evaluate((node) => node.scrollTop) > 500, '从任务办理返回保留已读位置')
        await page.waitForFunction(() => document.querySelector('[data-mobile-tracking-entry="process:10"] .erp-business-card__open') === document.activeElement, null, { timeout: 3000 })
        const history = await page.evaluate(() => window.history.state.mobileWorkflowTracking)
        assert.equal(history.selection, null)
        assert.ok(history.scopes.visible.loadedCount >= 40)
        await clickTaskCardContent(card, documentNumber)
        await drawer.getByText('全部节点处理记录', { exact: true }).waitFor()
        await page.goBack()
        await drawer.waitFor({ state: 'hidden' })
        await scroll.evaluate((node) => { node.scrollTop = 0 })
        const denied = panel.getByRole('alert').getByText('无权查看该单据的流转记录', { exact: true })
        const assertRevoked = async () => {
          await denied.waitFor()
          assert.equal(await panel.locator('[data-mobile-tracking-entry]').count(), 0)
          const counts = await panel.getByRole('group', { name: '流转状态' }).locator('.erp-filter-chip__count').allTextContents()
          assert(counts.length > 0 && counts.every((count) => count === '—'), '撤权后清除各状态的旧计数')
          assert.equal(await panel.locator('.erp-mobile-list-continuation').count(), 0)
          await page.waitForFunction(() => {
            const state = window.history.state.mobileWorkflowTracking.scopes.visible
            return state.loadedCount === 20 && state.scrollTop === 0
          })
          if (readonly) {
            await page.screenshot({ path: path.join(outputDir, `mobile-tracking-denied-${deny}.png`), animations: 'disabled' })
          }
          deny = ''
          offsets.length = 0
          await panel.getByRole('button', { name: '重新读取', exact: true }).click()
          await panel.locator('[data-mobile-tracking-entry="process:101"]').waitFor()
          assert.deepEqual(offsets, [0], '权限恢复从首批读取')
        }
        deny = 'append'
        await continuation.getByRole('button', { name: /^再显示/u }).click()
        await assertRevoked()
        deny = 'refresh'
        await pullToRefresh(page, scroll)
        await assertRevoked()
        await page.getByRole('button', { name: '返回任务列表', exact: true }).click()
        await page.getByRole('tablist', { name: '任务状态', exact: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.has('track_source_id'), false)
        assert.equal(await panel.count(), 0)
        assert.equal(await page.getByRole('button', { name: '查流程与异常', exact: true }).count(), 0)
      },
    }
  })
}
