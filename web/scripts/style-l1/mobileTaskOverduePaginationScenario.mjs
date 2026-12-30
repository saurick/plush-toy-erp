import path from 'node:path'
import { writeFile } from 'node:fs/promises'
import { cancelMobileListSearch, mobileSearchPage, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { openMobileTaskView, returnFromMobileTaskAction } from './mobileTaskNavigation.mjs'
import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'

export function mobileTaskOverduePaginationScenario({ assert, outputDir }) {
  const now = Math.floor(Date.now() / 1000)
  const makeTask = (id, index, overdue) => ({
    id,
    version: 1,
    task_code: `STYLE-L1-DEADLINE-${id}`,
    task_name: overdue ? `超时模拟任务 ${index}${index === 94 ? ' 跨页末尾核对' : ''}` : `未设截止任务 ${index}`,
    task_group: 'engineering_check',
    owner_role_key: 'engineering',
    task_status_key: overdue && index % 3 === 0 ? 'blocked' : 'ready',
    required_capability_key: 'workflow.task.approve',
    source_type: 'style_task',
    source_id: id,
    source_no: `DEADLINE-${id}`,
    created_at: now - (overdue ? 1000 : 0) - index,
    updated_at: now - index,
    due_at: overdue ? now - 3600 - index : null,
    priority: 3,
    blocked_reason: overdue && index % 3 === 0 ? '等待确认包装资料。' : '',
    handling_note: '核对订单要求并补齐记录。',
    payload: {},
  })
  const undated = Array.from({ length: 65 }, (_, i) => makeTask(200000 + i, i, false))
  const overdue = Array.from({ length: 95 }, (_, i) => makeTask(100000 + i, i, true))
  const permissions = ['mobile.engineering.access', 'workflow.task.read', 'workflow.task.approve']
  let requests = []
  let failNextOverdueBatch = false
  let holdNextOverdue = false
  let releaseHeldRequest
  return {
    name: 'mobile-task-overdue-server-pagination',
    path: '/m/engineering/tasks',
    auth: 'admin',
    customerKey: 'yoyoosun',
    viewport: { width: 393, height: 852 },
    hasTouch: true,
    adminProfile: {
      username: 'style-l1-overdue',
      is_super_admin: false,
      roles: [{ role_key: 'engineering', name: '工程' }],
      permissions,
      menus: [],
    },
    effectiveSession: {
      configRevision: 'style-l1-overdue',
      configHash: 'style-l1-overdue-hash',
      customer: { key: 'yoyoosun', name: '永绅' },
      pages: [],
      actions: permissions,
      workflow_visible_owner_role_keys_by_capability: {
        'workflow.task.read': ['engineering'],
        'workflow.task.approve': ['engineering'],
      },
      fieldPolicies: {},
      workPools: [],
      source: 'active_customer_config_revision',
    },
    workflowTaskFixtures: [
      ...undated,
      ...overdue,
      { ...makeTask(300000, 0, true), owner_role_key: 'quality' },
    ],
    beforeNavigate: async (page) => {
      requests = []
      failNextOverdueBatch = false
      holdNextOverdue = false
      releaseHeldRequest = null
      await page.route('**/rpc/workflow', async (route) => {
        const body = route.request().postDataJSON()
        if (body?.method === 'list_role_tasks' && body.params.limit > 1) {
          requests.push(body.params)
          if (failNextOverdueBatch && body.params.due === 'overdue' && body.params.cursor) {
            failNextOverdueBatch = false
            return route.fulfill({ json: {
              jsonrpc: '2.0', id: body.id, result: { code: RpcErrorCode.INTERNAL, message: '模拟续载失败' },
            } })
          }
          if (holdNextOverdue && body.params.due === 'overdue' && !body.params.cursor) {
            holdNextOverdue = false
            await new Promise((resolve) => { releaseHeldRequest = resolve })
          }
        }
        await route.fallback()
      })
    },
    verify: async (page) => {
      const rows = page.locator('[data-mobile-task-id]')
      const ids = () => rows.evaluateAll((nodes) => nodes.map((node) => Number(node.dataset.mobileTaskId)))
      const waitFirst = (id) => page.waitForFunction((expected) => Number(document.querySelector('[data-mobile-task-id]')?.dataset.mobileTaskId) === expected, id)
      const latestQuery = () => requests.at(-1)
      const taskAll = page.getByTestId('mobile-role-filter-all')
      const taskOverdue = page.getByTestId('mobile-role-filter-overdue')
      const riskAll = page.getByTestId('mobile-role-risk-filter-warning')
      const riskOverdue = page.getByTestId('mobile-role-risk-filter-notice')
      const trigger = page.getByTestId('mobile-task-list-filter-trigger')
      const scroll = page.getByTestId('mobile-role-scroll')
      const expandAll = async (count) => {
        for (let attempt = 0; await rows.count() < count && attempt < 30; attempt++) {
          const previous = await rows.count()
          await scroll.locator('.erp-mobile-list-continuation').getByRole('button', { name: /^再显示/u }).click()
          await page.waitForFunction((before) => document.querySelectorAll('[data-mobile-task-id]').length > before, previous)
        }
        assert.equal(await rows.count(), count, '点击可续载完整筛选结果')
        assert.equal(new Set(await ids()).size, count, '追加没有重复任务')
      }
      const openFilters = async () => {
        await trigger.click()
        const dialog = page.getByRole('dialog', { name: /^筛选(任务|风险)$/ })
        await dialog.waitFor()
        return dialog
      }
      const closeFilters = (dialog) => dialog.getByRole('button', { name: '关闭筛选', exact: true }).click()
      const chooseDue = async (label) => {
        const dialog = await openFilters()
        await dialog.getByRole('group', { name: '截止时间', exact: true }).getByRole('button', { name: label, exact: true }).click()
        await closeFilters(dialog)
      }
      const assertOverdueQuery = () => {
        assert.equal(latestQuery().view_key, 'risk')
        assert.equal(latestQuery().due, 'overdue')
        assert(!latestQuery().cursor, '切换筛选重新查询第一页')
      }
      const assertWidth = async (name) => {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        assert(overflow <= 1, `${name} 不产生横向溢出`)
        await page.screenshot({ path: path.join(outputDir, `${name}.png`) })
      }

      await waitFirst(200000)
      const firstMore = scroll.getByRole('button', { name: '再显示 12 条任务', exact: true })
      const beforeScroll = requests.length
      await firstMore.scrollIntoViewIfNeeded()
      await page.waitForTimeout(250)
      assert.equal(requests.length, beforeScroll, '滚到底不请求下一批')
      assert.equal(await rows.count(), 12, '滚到底保持首批记录')
      assert.equal(await scroll.getByRole('button', { name: /^(上一页|下一页)$/u }).count(), 0)
      await page.screenshot({ path: path.join(outputDir, 'mobile-task-show-next-12.png'), animations: 'disabled' })
      await firstMore.click()
      assert.deepEqual(await ids(), undated.slice(0, 24).map((task) => task.id), '缓存中有结果时，一次点击只再显示 12 条')
      assert.equal(requests.length, beforeScroll, '已读到本地的任务无需再请求')
      assert.match(await taskOverdue.innerText(), /95/u, '超时总量来自服务端')
      await taskOverdue.click()
      await waitFirst(100000)
      assertOverdueQuery()
      assert(!(await page.locator('body').innerText()).includes('当前筛选下暂无任务'))
      assert.equal(await trigger.getAttribute('aria-label'), '筛选任务', '快捷项不重复计入额外条件')
      await expandAll(50)
      failNextOverdueBatch = true
      const continuation = scroll.locator('.erp-mobile-list-continuation')
      const more = continuation.getByRole('button', { name: /^再显示/u })
      await more.scrollIntoViewIfNeeded()
      await page.waitForTimeout(250)
      assert.equal(requests.filter((query) => query.due === 'overdue').length, 1, '滚到底且缓存已展示完时也不请求')
      await more.click()
      await continuation.getByText('继续加载失败', { exact: true }).waitFor()
      assert.deepEqual(await ids(), overdue.slice(0, 50).map((task) => task.id), '续载失败保留原先 50 条')
      const retry = continuation.getByRole('button', { name: '重试', exact: true })
      await retry.scrollIntoViewIfNeeded()
      const retryTop = await scroll.evaluate((node) => node.scrollTop)
      await retry.click()
      await page.waitForFunction(() => document.querySelectorAll('[data-mobile-task-id]').length === 62)
      assert(Math.abs(await scroll.evaluate((node) => node.scrollTop) - retryTop) <= 1, '重试后保留阅读位置')
      assert.deepEqual(await ids(), overdue.slice(0, 62).map((task) => task.id), '成功时只再显示一批')
      await expandAll(95)
      assert.deepEqual(await ids(), overdue.map((task) => task.id))
      const pages = requests.filter((query) => query.due === 'overdue')
      assert.equal(pages.length, 3, '首批、失败的下一批、同批重试各发一次')
      assert(pages[1].cursor, '后续请求带游标')
      assert.deepEqual(pages[2], pages[1], '重试续取同一查询和游标')

      const openLast = rows.last().locator('.erp-business-card__open')
      const detail = page.getByTestId('mobile-task-detail-screen')
      const back = page.locator('.mobile-task-flow-header:visible').getByRole('button', { name: '返回任务列表', exact: true })
      await openLast.scrollIntoViewIfNeeded()
      const savedTop = await scroll.evaluate((node) => node.scrollTop)
      assert(savedTop > 0)
      await openLast.click()
      await returnFromMobileTaskAction(page)
      await detail.getByRole('heading', { name: overdue.at(-1).task_name, exact: true }).waitFor()
      await back.click()
      await openLast.waitFor()
      await page.waitForFunction((top) => Math.abs(document.querySelector('[data-testid="mobile-role-scroll"]').scrollTop - top) <= 1, savedTop)
      assert.equal(await rows.count(), 95, '返回保留已追加的记录')
      await openLast.click()
      await returnFromMobileTaskAction(page)
      await detail.getByRole('heading', { name: overdue.at(-1).task_name, exact: true }).waitFor()
      failNextOverdueBatch = true
      const beforeRestore = requests.length
      await page.reload()
      const retryRestore = page.getByRole('button', { name: '重试并返回原任务' })
      await retryRestore.waitFor()
      await page.getByText(/已保留前 50 项/u).waitFor()
      assert.equal(await scroll.getByRole('button', { name: '重试', exact: true }).count(), 0)
      await scroll.evaluate((node) => { node.scrollTop = 150 })
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
      assert.equal(requests.slice(beforeRestore).filter((query) => query.cursor).length, 1)
      await retryRestore.click()
      await returnFromMobileTaskAction(page)
      await detail.getByRole('heading', { name: overdue.at(-1).task_name, exact: true }).waitFor()
      const restored = requests.slice(beforeRestore).filter((query) => query.cursor)
      assert.equal(restored.length, 2)
      assert.deepEqual(restored[1], restored[0], '等待手动恢复，重用原筛选与续页游标')
      await back.click()
      await page.waitForFunction(() => document.querySelectorAll('[data-mobile-task-id]').length === 95)
      await page.waitForFunction(() => document.activeElement?.closest('[data-mobile-task-id]')?.dataset.mobileTaskId === '100094')
      assert(Math.abs(await scroll.evaluate((node) => node.scrollTop) - savedTop) <= 2, '恢复过程中浏览临时列表不覆盖原位置')
      assert.equal(await taskOverdue.getAttribute('aria-pressed'), 'true')
      await page.reload()
      await waitFirst(100000)
      assert.equal(await taskOverdue.getAttribute('aria-pressed'), 'true')
      await expandAll(95)
      assert.deepEqual(await ids(), overdue.map((task) => task.id), '刷新恢复超时条件，后续分页持续使用同一条件')

      await taskAll.click()
      await waitFirst(200000)
      holdNextOverdue = true
      await Promise.all([
        page.waitForRequest((request) => request.url().endsWith('/rpc/workflow') && request.postDataJSON()?.params?.due === 'overdue' && request.postDataJSON()?.params?.limit === 50),
        taskOverdue.click(),
      ])
      await taskAll.click()
      await waitFirst(200000)
      assert.equal(typeof releaseHeldRequest, 'function')
      const oldResponse = page.waitForResponse((response) => response.request().postDataJSON()?.params?.due === 'overdue')
      releaseHeldRequest()
      await oldResponse
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      assert.equal((await ids())[0], 200000, '迟到超时响应不能覆盖已切回的全部列表')
      assert.equal(await taskAll.getAttribute('aria-pressed'), 'true')

      await taskOverdue.click()
      await waitFirst(100000)
      await openMobileTaskView(page, '风险')
      await waitFirst(200000)
      assert.equal(await riskAll.getAttribute('aria-pressed'), 'true', '风险页不继承任务页的超时条件')
      await riskOverdue.click()
      await waitFirst(100000)
      assertOverdueQuery()
      await expandAll(95)
      assert.deepEqual(await ids(), overdue.map((task) => task.id), '风险页超时同样完整分页')

      await chooseDue('未设置到期')
      await waitFirst(200000)
      assert.equal(latestQuery().due, 'noDue')
      assert.equal(await riskOverdue.getAttribute('aria-pressed'), 'false')
      await openMobileTaskView(page, '待办')
      await waitFirst(100000)
      assert.equal(await taskOverdue.getAttribute('aria-pressed'), 'true', '任务页保持自己的超时查询')
      await openMobileTaskView(page, '风险')
      await waitFirst(200000)
      assert.equal(latestQuery().due, 'noDue', '返回风险页恢复其独立截止条件')

      await riskOverdue.click()
      await waitFirst(100000)
      const dialog = await openFilters()
      await dialog.getByText('阻塞', { exact: true }).click()
      await page.waitForFunction(() => document.querySelector('[data-testid="mobile-role-risk-filter-notice"]')?.textContent.includes('32'))
      await closeFilters(dialog)
      assert.equal(latestQuery().due, 'overdue')
      assert.equal(latestQuery().status_key, 'blocked')
      assert(!latestQuery().cursor)
      await expandAll(32)
      assert.deepEqual(await ids(), overdue.filter((task) => task.task_status_key === 'blocked').map((task) => task.id))
      const resetDialog = await openFilters()
      await resetDialog.getByRole('button', { name: '重置筛选', exact: true }).click()
      await closeFilters(resetDialog)
      await waitFirst(100000)
      assert.equal(await riskOverdue.getAttribute('aria-pressed'), 'true', '面板重置保留超时快捷项')
      assert.equal(latestQuery().due, 'overdue')
      assert(!latestQuery().status_key)

      const searchPage = mobileSearchPage(page)
      const search = searchPage.getByRole('searchbox')
      const results = searchPage.locator('[data-mobile-task-id]')
      const savedRiskCount = await riskOverdue.innerText()
      await submitMobileListSearch(page, search, '跨页末尾核对')
      await searchPage.locator('[data-mobile-task-id="100094"]').waitFor()
      assert.equal(await results.count(), 1)
      assert.equal(latestQuery().keyword, '跨页末尾核对')
      assert.equal(latestQuery().due, 'overdue')
      assert(!latestQuery().cursor)
      await submitMobileListSearch(page, search, '没有匹配的超时任务')
      await searchPage.getByText('没有找到符合条件的记录', { exact: true }).waitFor()
      assert.equal(await results.count(), 0)
      await cancelMobileListSearch(page)
      assert.equal(await riskOverdue.innerText(), savedRiskCount)
      await waitFirst(100000)
      for (const width of [393, 320]) {
        await page.setViewportSize({ width, height: 852 })
        await assertWidth(`overdue-risk-${width}`)
        await openMobileTaskView(page, '待办')
        await waitFirst(100000)
        await assertWidth(`overdue-tasks-${width}`)
        await openMobileTaskView(page, '风险')
        await waitFirst(100000)
      }
      assert(!(await ids()).includes(300000), '跨页查询保留岗位可见范围')
      await writeFile(path.join(outputDir, 'overdue-pagination-requests.json'), JSON.stringify(requests, null, 2))
    },
  }
}
