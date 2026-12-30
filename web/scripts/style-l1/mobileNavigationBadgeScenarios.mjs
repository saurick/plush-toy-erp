import path from 'node:path'
import { cancelMobileListSearch, mobileSearchPage, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { pullToRefresh } from './mobileGestureAssertions.mjs'
import { openMobileTaskView } from './mobileTaskNavigation.mjs'
import { progressFixtureData } from './businessProgressFixtures.mjs'
import { getContrastRatio, parseRgb } from './colorAssertions.mjs'

export function createMobileNavigationBadgeScenarios({
  assert,
  assertNoHorizontalOverflow,
  customerRuntimeEffectiveSession,
  outputDir,
}) {
  const badges = [false, true].map((withProgress) => {
    const role = withProgress ? 'pmc' : 'warehouse'
    const permissions = [
      `mobile.${role}.access`,
      'workflow.task.read',
      ...(withProgress
        ? [
            'erp.business_dashboard.read',
            'pmc.plan.read',
            'production.wip.read',
          ]
        : []),
    ]
    const task = {
      id: 701,
      version: 1,
      task_code: 'TASK-0701',
      task_name: '确认面料到货',
      task_group: 'material_check',
      owner_role_key: role,
      task_status_key: 'ready',
      source_type: 'sales_order',
      source_id: 1,
      source_no: 'SO-0001',
      created_at: 1788840000,
      payload: {},
    }
    const summary = (todo, risk, overdue = 0) => ({
      ready: todo,
      blocked: 0,
      todo,
      done: 0,
      rejected: 0,
      withdrawn: 0,
      history: 0,
      total: todo,
      approval: 0,
      risk,
      overdue,
    })
    let currentCounts
    let fail
    const countRequests = []
    const name = `mobile-nav-badges-${withProgress ? 'four' : 'three'}`
    return {
      name,
      path: `/m/${role}/tasks`,
      auth: 'admin',
      customerKey: 'yoyoosun',
      hasTouch: true,
      themeMode: withProgress ? 'dark' : 'light',
      viewport: { width: withProgress ? 390 : 360, height: 844 },
      adminProfile: {
        username: name,
        is_super_admin: false,
        roles: [{ role_key: role }],
        permissions,
        menus: [],
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: permissions,
        workflow_visible_owner_role_keys_by_capability: {
          'workflow.task.read': [role],
        },
      },
      workflowTaskFixtures: [task],
      beforeNavigate: async (page) => {
        currentCounts = summary(22, 124, 3)
        fail = withProgress
        countRequests.length = 0
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method !== 'list_role_tasks' || params.limit !== 1) {
            return route.fallback()
          }
          countRequests.push(params)
          const hasMore = currentCounts.todo > 1
          return route.fulfill({
            contentType: 'application/json',
            body: JSON.stringify({
              jsonrpc: '2.0',
              id,
              result: fail
                ? { code: 50000, message: '模拟计数更新失败' }
                : {
                    code: 0,
                    data: {
                      items: currentCounts.todo ? [task] : [],
                      next_cursor: hasMore ? 'badge-next-page' : '',
                      has_more: hasMore,
                      counts: currentCounts,
                      status_counts: { ready: currentCounts.ready, blocked: currentCounts.blocked },
                      risk_scope: 'role',
                      server_time: Math.floor(Date.now() / 1000),
                    },
                  },
            }),
          })
        })
        await page.route('**/rpc/business', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method !== 'list_progress') return route.fallback()
          return route.fulfill({
            contentType: 'application/json',
            body: JSON.stringify({
              jsonrpc: '2.0',
              id,
              result: { code: 0, data: progressFixtureData(params) },
            }),
          })
        })
      },
      verify: async (page) => {
        const nav = page.getByTestId('mobile-role-bottom-nav')
        const todo = page.getByTestId('mobile-nav-todo-count')
        const risk = page.getByTestId('mobile-task-risk-count')
        const retry = page.getByRole('button', {
          name: '角标更新失败 · 点此重试',
          exact: true,
        })
        const expectCounts = async (expectedTodo, expectedRisk) => {
          await page.waitForFunction(
            ([a, b]) => {
              const taskCount = document.querySelector('[data-testid="mobile-nav-todo-count"]')
              const riskCount = document.querySelector('[data-testid="mobile-task-risk-count"]')
              const riskSelected = document.querySelector('.mobile-workspace-task-views [role="tab"][aria-selected="true"]')?.textContent.startsWith('风险')
              return taskCount?.textContent === a && (riskSelected ? !riskCount : riskCount?.textContent === b)
            },
            [expectedTodo, expectedRisk]
          )
        }
        await nav.waitFor()
        if (withProgress) {
          await retry.waitFor()
          assert.equal(await todo.count(), 0, 'unknown is not a zero badge')
          assert.equal(await risk.count(), 0)
          fail = false
          await retry.tap()
        }
        await expectCounts('22', '124')
        assert.deepEqual(
          await nav
            .getByRole('tab')
            .evaluateAll((nodes) =>
              nodes.map((node) => node.getAttribute('aria-label'))
            ),
          withProgress
            ? ['待办', '进度', '我的']
            : ['待办', '我的']
        )
        assert.equal(
          await nav
            .getByRole('tab', { name: '待办', exact: true })
            .evaluate(
              (node) =>
                document.getElementById(node.getAttribute('aria-describedby'))
                  ?.textContent
            ),
          '22 项待办'
        )
        assert.equal(await nav.locator('.mobile-navigation-badge').count(), 1)
        await page.getByTestId('mobile-role-nav-tasks').tap()
        await page.locator('.erp-mobile-list-item').first().waitFor()
        await nav.evaluate(async (node) => {
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve))
          )
          await Promise.allSettled(
            node
              .getAnimations({ subtree: true })
              .map((animation) => animation.finished)
          )
        })
        await assertNoHorizontalOverflow(page, name)
        await page.screenshot({
          path: path.join(outputDir, `${name}-tasks.png`),
        })
        await openMobileTaskView(page, '风险', 'tap')
        await nav.evaluate(async (node) => {
          await Promise.allSettled(
            node
              .getAnimations({ subtree: true })
              .map((animation) => animation.finished)
          )
        })
        const boxes = await nav.getByRole('tab').evaluateAll((nodes) =>
          nodes.map((node) => {
            const tab = node.getBoundingClientRect()
            const badge = node
              .querySelector('.mobile-navigation-badge')
              ?.getBoundingClientRect()
            const icon = node
              .querySelector('.mobile-navigation-icon')
              ?.getBoundingClientRect()
            const glyph = node
              .querySelector('.mobile-navigation-icon > svg')
              ?.getBoundingClientRect()
            const label = node
              .querySelector('.mobile-role-bottom-nav__label')
              ?.getBoundingClientRect()
            const badgeOverlap =
              badge && glyph
                ? {
                    horizontal: Math.max(
                      0,
                      Math.min(badge.right, glyph.right) -
                        Math.max(badge.left, glyph.left)
                    ),
                    vertical: Math.max(
                      0,
                      Math.min(badge.bottom, glyph.bottom) -
                        Math.max(badge.top, glyph.top)
                    ),
                  }
                : null
            return {
              tab: tab.toJSON(),
              badge: badge?.toJSON(),
              width: tab.width,
              height: tab.height,
              contentInsets:
                icon && label
                  ? {
                      top: icon.top - tab.top,
                      bottom: tab.bottom - label.bottom,
                      gap: label.top - icon.bottom,
                    }
                  : null,
              badgeGlyphOcclusion:
                badgeOverlap && glyph
                  ? (badgeOverlap.horizontal * badgeOverlap.vertical) /
                    (glyph.width * glyph.height)
                  : 0,
              badgeGlyphHorizontalOverlap: badgeOverlap?.horizontal || 0,
              contained:
                !badge ||
                (badge.left >= tab.left &&
                  badge.right <= tab.right &&
                  badge.top >= tab.top &&
                  badge.bottom <= tab.bottom),
            }
          })
        )
        for (const box of boxes) {
          assert(box.width >= 44 && box.height >= 44)
          assert(
            box.contentInsets &&
              box.contentInsets.bottom >= 7 &&
              box.contentInsets.gap >= 2 &&
              Math.abs(box.contentInsets.top - box.contentInsets.bottom) <= 1.5,
            `底部导航图标与文字应垂直居中并保留底部留白: ${JSON.stringify(box)}`
          )
          assert(
            box.badgeGlyphHorizontalOverlap <= 4 &&
              box.badgeGlyphOcclusion <= 0.12,
            `底部导航角标只能轻触图标右上角，不得遮挡图标主体: ${JSON.stringify(box)}`
          )
          assert(
            box.contained,
            `badge must stay inside the tab touch target: ${JSON.stringify(box)}`
          )
        }
        const bounds = await nav.boundingBox()
        assert(bounds.y + bounds.height <= 844)
        const paints = await nav
          .locator('.mobile-navigation-badge')
          .evaluateAll((nodes) =>
            nodes.map((node) => {
              const style = getComputedStyle(node)
              return {
                foreground: style.color,
                background: style.backgroundColor,
                notification: style.getPropertyValue(
                  '--erp-visual-danger-text'
                ),
              }
            })
          )
        for (const paint of paints) {
          assert.deepEqual(
            parseRgb(paint.background),
            parseRgb(paint.notification),
            '底部仅待办角标使用通知色'
          )
          assert.ok(
            getContrastRatio(
              parseRgb(paint.foreground),
              parseRgb(paint.background)
            ) >= 4.5,
            '浅色和深色主题的角标数字保持可读'
          )
        }
        await nav.screenshot({
          path: path.join(outputDir, `${name}-navigation.png`),
        })
        await page.screenshot({ path: path.join(outputDir, `${name}.png`) })
        await openMobileTaskView(page, '待办', 'tap')
        await page.locator('.erp-mobile-list-item').first().waitFor()

        const searchResponse = page.waitForResponse((response) => {
          if (!response.url().endsWith('/rpc/workflow')) return false
          const body = response.request().postDataJSON()
          return (
            body?.method === 'list_role_tasks' &&
            body.params?.keyword === '没有匹配的任务'
          )
        })
        await submitMobileListSearch(page, page.getByLabel('搜索任务编号、订单、产品、物料或款号'), '没有匹配的任务')
        await searchResponse
        await mobileSearchPage(page).getByText('没有找到符合条件的记录', { exact: true }).waitFor()
        await cancelMobileListSearch(page)
        await expectCounts('22', '124')
        await openMobileTaskView(page, '风险', 'tap')
        await expectCounts('22', '124')
        await page.getByTestId('mobile-role-nav-mine').tap()
        await expectCounts('22', '124')
        await page.getByTestId('mobile-role-nav-tasks').tap()
        await page
          .getByLabel('任务状态', { exact: true })
          .getByText('已办', { exact: true })
          .tap()
        await page.getByRole('region', { name: '已办任务', exact: true }).waitFor()
        await expectCounts('22', '124')

        fail = true
        await page.evaluate(() => window.dispatchEvent(new Event('online')))
        await retry.waitFor()
        await expectCounts('22', '124')
        assert.equal(
          await nav
            .getByRole('tab', { name: '待办', exact: true })
            .evaluate(
              (node) =>
                document.getElementById(node.getAttribute('aria-describedby'))
                  ?.textContent
            ),
          '22 项待办，数量待更新'
        )
        await page.screenshot({
          path: path.join(outputDir, `${name}-retry.png`),
        })
        fail = false
        currentCounts = summary(9, 2)
        await retry.tap()
        await expectCounts('9', '2')
        await retry.waitFor({ state: 'hidden' })

        currentCounts = summary(0, 0)
        await pullToRefresh(page, page.getByTestId('mobile-role-scroll'))
        await todo.waitFor({ state: 'hidden' })
        await risk.waitFor({ state: 'hidden' })
        assert.equal(
          await nav
            .getByRole('tab', { name: '待办', exact: true })
            .evaluate(
              (node) =>
                document.getElementById(node.getAttribute('aria-describedby'))
                  ?.textContent
            ),
          '0 项待办'
        )
        assert(countRequests.length >= 4)
        for (const query of countRequests) {
          assert.equal(query.role_key, role)
          assert.equal(query.view_key, 'todo')
          assert.equal(query.keyword || '', '')
          assert.equal(query.status_key || '', '')
          assert.equal(query.cursor || '', '')
        }
      },
    }
  })
  const riskCases = ['warehouse', 'boss'].map((role) => {
    const supervisor = role === 'boss'
    const actions = [`mobile.${role}.access`, 'workflow.task.read', ...(supervisor ? ['workflow.task.supervise'] : [])]
    const now = Math.floor(Date.now() / 1000)
    const samples = [['雾蓝填充棉', '1015'], ['黑色眼睛', '1005'], ['白色填充棉', '1004'], ['浅粉提花布', '1002'], ['米白短毛绒', '1001']]
    const tasks = Array.from({ length: 46 }, (_, index) => {
      const [material, code] = samples[index % samples.length]
      const sourceNo = `TEST-YS-261229V10-PR${String(102 - index).padStart(3, '0')}`
      return {
        id: 9200 - index,
version: 1,
task_name: '确认材料入库',
task_code: `RISK-${index}`,
        task_group: 'warehouse_inbound',
task_status_key: 'blocked',
owner_role_key: 'warehouse',
        source_type: 'purchase_receipt',
source_id: 102 - index,
source_no: sourceNo,
        blocked_reason: '等待其余收货行检验或拒收处置',
created_at: now - 7200 - index,
        due_at: index >= 22 ? now - 3600 : null,
payload: {},
        display_context: { available: true,
source_no: sourceNo,
items: [
          { kind: 'material', name: material, code: `MAT-${code}`, supplier_item_no: `CL-${code}` },
        ] },
      }
    })
    tasks.push({
      ...tasks[0],
id: 9601,
owner_role_key: 'quality',
task_name: '复核来料差异',
      task_code: 'RISK-QUALITY',
created_at: now - 1200,
task_group: 'purchase_quality_exception',
      blocked_reason: '等待供应商确认色样',
    })
    // 保留一批可见的普通待办，以验证任务角标并未改成风险数量。
    for (let i = 0; i < 56; i++) {
      tasks.push({
        ...tasks[0],
id: 9500 - i,
task_code: `REGULAR-${i}`,
source_id: 500 + i,
        created_at: now - 600 - i,
task_status_key: 'ready',
blocked_reason: '',
        source_no: `TEST-PR-${500 + i}`,
        display_context: { ...tasks[0].display_context, source_no: `TEST-PR-${500 + i}` },
      })
    }
    const name = `mobile-risk-${role}`
    const queries = []
    return {
      name,
path: `/m/${role}/tasks`,
auth: 'admin',
customerKey: 'yoyoosun',
      hasTouch: true,
viewport: { width: 390, height: 844 },
deviceScaleFactor: 3,
      adminProfile: {
        username: name,
is_super_admin: false,
roles: [{ role_key: role }],
permissions: actions,
menus: [],
        erp_preferences: { appearance: { accent: 'mauve' } },
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
actions,
        workflow_visible_owner_role_keys_by_capability: {
          'workflow.task.read': supervisor ? ['boss', 'warehouse', 'quality'] : ['warehouse'],
        },
      },
      workflowTaskFixtures: tasks,
      beforeNavigate: async (page) => {
        queries.length = 0
        page.on('request', (request) => {
          if (!request.url().endsWith('/rpc/workflow')) return
          const body = request.postDataJSON()
          if (body.method === 'list_role_tasks' && body.params.view_key === 'risk') queries.push(body.params)
        })
      },
      verify: async (page) => {
        const nav = page.getByTestId('mobile-role-bottom-nav')
        const switchHome = () => page.getByTestId('mobile-role-nav-tasks').tap({ timeout: 10000 })
        const riskLabel = supervisor ? '跨岗风险' : '风险'
        const total = supervisor ? 47 : 46
        const risk = page.getByRole('region', { name: `${riskLabel}任务`, exact: true })
        const capture = async (state) => {
          await assertNoHorizontalOverflow(page, name)
          await page.screenshot({ path: path.join(outputDir, `${name}-${state}.png`), animations: 'disabled' })
        }
        await switchHome()
        await page.getByTestId('mobile-role-list-heading').waitFor({ state: 'attached' })
        assert.equal(await page.locator('.mobile-task-count-scope').count(), 0)
        assert.deepEqual(await nav.getByRole('tab').evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute('aria-label'))), ['待办', '我的'])
        assert.equal(await nav.locator('.mobile-navigation-badge').count(), supervisor ? 0 : 1)
        if (!supervisor) {
          assert.equal(await nav.getByTestId('mobile-nav-todo-count').innerText(), '99+')
          assert.equal(await page.getByTestId('mobile-role-nav-tasks').evaluate((node) => document.getElementById(node.getAttribute('aria-describedby')).textContent), '102 项待办')
        }
        assert.equal(await page.getByTestId('mobile-role-nav-workbench').count(), 0)
        await capture('home')
        await openMobileTaskView(page, '风险', 'tap')
        await page.getByTestId('mobile-role-risk-filter-warning').getByText(String(total), { exact: true }).waitFor()
        await page.getByTestId('mobile-role-risk-filter-notice').getByText('24', { exact: true }).waitFor()
        await risk.locator('[data-mobile-task-id="9200"]').waitFor({ timeout: 8000 })
        assert.equal(await page.getByTestId('mobile-role-nav-tasks').getAttribute('aria-selected'), 'true')
        assert.equal(await risk.getByText('复核来料差异', { exact: true }).count(), supervisor ? 1 : 0)
        assert.equal(await risk.locator('.erp-task-reason--waiting').count(), await risk.locator('.mobile-role-message-card').count())
        assert.equal(await risk.getByText(/受阻原因：/u).count(), 0)
        assert.ok((await risk.innerText()).includes('等待其余收货行检验或拒收处置'))
        assert.equal(queries.at(-1).role_key, role)
        if (!supervisor) {
          const rows = await risk.locator('.mobile-role-message-card').evaluateAll((cards) => {
            const limit = document.querySelector('.mobile-role-bottom-nav').getBoundingClientRect().top
            return cards.filter((card) => card.getBoundingClientRect().bottom <= limit).length
          })
          assert.ok(rows >= 5, `首屏只显示了 ${rows} 张完整的入库卡片`)
        }
        await capture('all')
        await page.setViewportSize({ width: 320, height: 720 })
        await capture('narrow')
        await page.setViewportSize({ width: 390, height: 844 })
        await switchHome()
        await openMobileTaskView(page, '风险', 'tap')
        await page.getByTestId('mobile-role-risk-filter-notice').tap()
        const overdue = page.getByRole('region', { name: '超时任务', exact: true })
        await overdue.locator('[data-mobile-task-id="9178"]').waitFor({ timeout: 8000 })
        assert.equal(queries.at(-1).due, 'overdue')
        assert.equal(await overdue.locator('.erp-task-reason--waiting').count(), 0)
        assert.ok(await overdue.locator('.erp-task-reason--danger').count() > 0)
        assert.equal(await page.getByTestId('mobile-role-risk-filter-warning').locator('.erp-filter-chip__count').innerText(), String(total))
        await capture('overdue')
        await page.getByRole('button', { name: '筛选风险', exact: true }).tap()
        const riskOptions = page.getByRole('dialog', { name: '筛选风险' })
        await riskOptions.getByRole('button', { name: '截止最早', exact: true }).tap()
        await riskOptions.getByRole('button', { name: '关闭筛选', exact: true }).tap()
        await overdue.locator('[data-mobile-task-id="9178"]').waitFor()
        await page.getByTestId('mobile-role-risk-filter-warning').getByText(String(total), { exact: true }).waitFor()
        await page.getByTestId('mobile-role-risk-filter-notice').getByText('24', { exact: true }).waitFor()
        assert.equal(queries.at(-1).due, 'overdue')
        assert.equal(queries.at(-1).sort_key, 'due', '切换截止最早时必须真的按到期日排序')
        await switchHome()
        await openMobileTaskView(page, '风险', 'tap')
        await page.getByTestId('mobile-role-risk-filter-warning').tap()
        await risk.locator('[data-mobile-task-id="9178"]').waitFor({ timeout: 8000 })
        assert.ok(!queries.at(-1).due, '改排序后返回全部，查询不应带超时条件')
        await page.getByTestId('mobile-role-risk-filter-warning').getByText(String(total), { exact: true }).waitFor()
        await page.getByRole('button', { name: '筛选风险，已应用 1 项', exact: true }).tap()
        await riskOptions.getByRole('button', { name: '最近进入', exact: true }).tap()
        await riskOptions.getByRole('button', { name: '关闭筛选', exact: true }).tap()
        await risk.locator('[data-mobile-task-id="9200"]').waitFor({ timeout: 8000 })
        assert.ok(!queries.at(-1).due, '在风险列表选全部时清除超时条件')
        await openMobileTaskView(page, '待办')
        assert.equal(await page.getByText('复核来料差异', { exact: true }).count(), 0)
        if (supervisor) await page.getByTestId('mobile-role-filter-overdue').getByText('跨岗超时', { exact: true }).waitFor({ timeout: 5000 })
        await capture('tasks')
      },
    }
  })
  return [...badges, ...riskCases]
}
