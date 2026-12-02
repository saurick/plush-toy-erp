import { setTimeout as delay } from 'node:timers/promises'
import { createBusinessStatusCountsScenarios } from './businessStatusCountsScenarios.mjs'
import { createTaskTrackingFilterScenarios } from './taskTrackingFilterScenarios.mjs'
import { mobileTaskListOptionsScenario } from './mobileTaskListOptionsScenario.mjs'
import { DEFAULT_BUSINESS_PAGE_SIZE } from '../../src/erp/utils/businessPagination.mjs'
import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'
import { cancelMobileListSearch, mobileListSearchToggle, mobileSearchPage, openMobileListSearch, submitMobileListSearch } from './mobileListSearchActions.mjs'

export function createSearchSubmissionScenarios(deps) {
  const { assert, path, outputDir, assertNoHorizontalOverflow } = deps
  const desktop = createBusinessStatusCountsScenarios(deps).find((item) => item.name === 'business-status-counts-query')
  const mobile = mobileTaskListOptionsScenario(deps)
  const tracking = createTaskTrackingFilterScenarios(deps)[0]
  return [
    ...[320, 390].map((width) => ({
      name: `search-submit-direct-mobile-${width}`,
      path: '/m/boss/handle/help-center?view=reference&book=operations&ref=manual:operations:overview',
      auth: 'admin',
      adminProfile: { is_super_admin: true },
      effectiveSession: deps.customerRuntimeEffectiveSession,
      viewport: { width, height: 844 },
      deviceScaleFactor: 2,
      hasTouch: true,
      beforeNavigate: async (page) => {
        await page.route('**/rpc/admin', async (route) => {
          const body = route.request().postDataJSON()
          if (body.method !== 'help_content') return route.fallback()
          const document = { id: 'manual:operations:overview', book: 'operations', title: '使用说明', source_hash: 'a'.repeat(64), supplement: true, can_edit: true, can_publish: true }
          return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: styleRpcResult({ documents: [document], published: [] }) } })
        })
      },
      verify: async (page) => {
        const root = page.locator('.erp-help-center-page')
        const input = root.locator('.erp-mobile-search input')
        const directory = root.locator('.erp-help-mobile-directory-button')
        await input.waitFor()
        const before = await directory.evaluate((node) => getComputedStyle(node).visibility)
        assert.equal(before, 'visible')
        await input.fill('未提交的搜索')
        await directory.waitFor({ state: 'hidden' })
        const expandedState = await input.evaluate((node) => ({ focused: node === document.activeElement, searchClass: node.closest('.erp-mobile-search').className, row: { ...node.closest('.erp-mobile-search-row').dataset }, holders: [...node.closest('.erp-mobile-search-row').children].map((child) => ({ tag: child.tagName, active: child.dataset.mobileSearchActive, visibility: getComputedStyle(child).visibility })) }))
        assert.equal(await directory.evaluate((node) => getComputedStyle(node).visibility), 'hidden', JSON.stringify(expandedState))
        await root.getByRole('button', { name: '取消搜索', exact: true }).click()
        await directory.waitFor({ state: 'visible' })
        assert.equal(await input.inputValue(), '')
        assert.equal(await directory.evaluate((node) => getComputedStyle(node).visibility), before)
        await input.fill('材料')
        await root.getByRole('button', { name: '搜索', exact: true }).click()
        await directory.waitFor({ state: 'visible' })
        assert.equal(await input.inputValue(), '材料')
        assert.equal(await input.evaluate((node) => node === document.activeElement), false)
        assert.equal(await directory.evaluate((node) => getComputedStyle(node).visibility), before)
        await assertNoHorizontalOverflow(page, `search-direct-mobile-${width}`)
        await page.screenshot({ path: path.join(outputDir, `search-direct-mobile-${width}.png`) })
      },
    })),
    {
      ...tracking,
      name: 'search-submit-tracking',
      beforeNavigate: async (page) => {
        await tracking.beforeNavigate(page)
        page.searchRPCs = []
        await page.route('**/rpc/workflow', async (route) => {
          const body = route.request().postDataJSON()
          if (body.method === 'list_tracking') page.searchRPCs.push(body.params)
          return route.fallback()
        })
      },
      verify: async (page) => {
        const panel = page.locator('.erp-workflow-tracking-panel')
        const controls = page.locator('.erp-workflow-tracking-controls')
        const search = controls.getByPlaceholder('搜单号、任务、产品')
        await panel.getByRole('region', { name: '流程记录', exact: true }).getByText('SO-FILTER-801', { exact: true }).waitFor()
        const before = page.searchRPCs.length
        await search.fill('小熊')
        await delay(450)
        assert.equal(page.searchRPCs.length, before)
        const response = page.waitForResponse((item) => item.request().postDataJSON()?.method === 'list_tracking' && item.request().postDataJSON()?.params?.keyword === '小熊')
        await controls.getByRole('button', { name: '搜索', exact: true }).click()
        await response
        await page.waitForFunction(() => new URLSearchParams(location.search).get('track_search_started') === '小熊')
        await page.waitForLoadState('networkidle')
        assert.equal(page.searchRPCs.length, before + 1)
        assert.equal(page.searchRPCs.at(-1).keyword, '小熊')
        await search.fill('尚未提交')
        await search.press('Escape')
        assert.equal(await search.inputValue(), '小熊')
        await controls.getByRole('button', { name: '清除搜索', exact: true }).click()
        await page.waitForFunction(() => !new URLSearchParams(location.search).has('track_search_started'))
        await page.waitForLoadState('networkidle')
        assert.equal(page.searchRPCs.at(-1).scope, 'started')
        await search.fill('没有匹配的任务')
        await search.press('Enter')
        await panel.getByText('当前筛选下没有匹配记录', { exact: true }).waitFor()
        const trackingLink = page.url()
        await page.locator('.erp-task-management-scope').getByText('待我处理', { exact: true }).click()
        await page.locator('.erp-task-management-scope').getByRole('tab', { name: '任务查询', exact: true }).click()
        assert.equal(await page.getByRole('button', { name: '查流程与异常', exact: true }).count(), 0)
        await page.goto(trackingLink)
        await panel.getByText('当前筛选下没有匹配记录', { exact: true }).waitFor()
        assert.equal(await search.inputValue(), '没有匹配的任务')
      },
    },
    {
      ...desktop,
      name: 'search-submit-desktop',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await desktop.beforeNavigate(page)
        page.searchRPCs = []
        await page.route('**/rpc/**', async (route) => {
          const body = route.request().postDataJSON()
          page.searchRPCs.push(body)
          if (body.method === 'list_customers') {
            const customers = [1, 2].filter((id) => body.params?.ids?.includes(id)).map((id) => ({ id, code: `SEARCH-C${id}`, name: `搜索验证客户${id}`, active: true }))
            return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: styleRpcResult(stylePaginatedRpcData(customers, 'customers', body.params)) } })
          }
          if (body.method === 'list_sales_orders') {
            const { params = {}, id } = body
            page.statusCountRequests.push({ method: body.method, params })
            const orders = Array.from({ length: DEFAULT_BUSINESS_PAGE_SIZE + 3 }, (_, index) => ({
              id: index + 1,
              order_no: `SO-COUNT-${String(index + 1).padStart(3, '0')}`,
              customer_id: 1,
              customer_snapshot: { id: 1, code: 'SEARCH-C', name: '搜索验证客户' },
              customer_order_no: index === 0 || index === DEFAULT_BUSINESS_PAGE_SIZE + 2 ? '指定' : '',
              lifecycle_status: index === DEFAULT_BUSINESS_PAGE_SIZE + 2 ? 'submitted' : 'draft',
              version: 1,
              item_count: 0,
              order_date: 1790430000,
            })).filter((order) => !params.keyword || JSON.stringify(order).includes(params.keyword))
            if (params.keyword === '另一客户') {
              orders.push({
                id: 10000,
                order_no: 'SO-SEARCH-OTHER-CUSTOMER',
                customer_id: 2,
                customer_snapshot: { id: 2, code: 'SEARCH-C2', name: '搜索验证客户2' },
                lifecycle_status: 'draft',
                version: 1,
                item_count: 0,
                order_date: 1790430000,
              })
            }
            const status_counts = {}
            for (const order of orders) status_counts[order.lifecycle_status] = (status_counts[order.lifecycle_status] || 0) + 1
            const filtered = orders.filter((order) => !params.lifecycle_status || order.lifecycle_status === params.lifecycle_status)
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ ...stylePaginatedRpcData(filtered, 'sales_orders', params), status_counts }) } })
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        const search = page.locator('.erp-business-operation-panel__search input')
        await page.locator('.ant-table-tbody').getByText('SO-COUNT-001', { exact: true }).waitFor()
        await page.waitForLoadState('networkidle')
        const references = () => page.searchRPCs.filter((call) => ['list_customers', 'list_product_skus', 'list_units'].includes(call?.method)).map((call) => call.method)
        const baseline = references()
        assert.deepEqual(baseline.toSorted(), ['list_customers', 'list_units'], 'initial hydration loads the visible customer and units without preloading every SKU')
        assert.deepEqual(page.searchRPCs.find((call) => call.method === 'list_customers').params.ids, [1], 'customer readback is bounded by the displayed order IDs')
        const before = page.statusCountRequests.length
        const client = await page.context().newCDPSession(page)
        try {
          await search.click()
          await client.send('Input.imeSetComposition', { text: 'zhi', selectionStart: 3, selectionEnd: 3 })
          await client.send('Input.imeSetComposition', { text: 'zhiding', selectionStart: 7, selectionEnd: 7 })
          assert.equal(await search.inputValue(), 'zhiding', 'submitted search retains the active composition')
          assert.equal(page.statusCountRequests.length, before, 'composition must not request the order list')
          await client.send('Input.insertText', { text: '指定' })
          assert.equal(await search.inputValue(), '指定', 'candidate confirmation must not append to unfinished pinyin')
        } finally {
          await client.detach()
        }
        await delay(450)
        assert.equal(page.statusCountRequests.length, before, 'typing must not request the order list')
        await page.locator('.erp-business-operation-panel__search').getByRole('button', { name: '搜索', exact: true }).click()
        await page.getByRole('button', { name: '不限状态，共 2 张', exact: true }).waitFor()
        assert.equal(page.statusCountRequests.length, before + 1, 'button submits once')
        await search.press('Enter')
        await delay(80)
        assert.equal(page.statusCountRequests.length, before + 1, 'same query must not be duplicated')
        await page.getByRole('button', { name: '草稿，共 1 张', exact: true }).click()
        await page.getByRole('button', { name: '清除搜索', exact: true }).click()
        await page.locator('.ant-table-tbody').getByText('SO-COUNT-001', { exact: true }).waitFor()
        await page.locator('.ant-pagination-item-2').click()
        await page.locator('.ant-pagination-item-2.ant-pagination-item-active').waitFor()
        await page.waitForLoadState('networkidle')
        assert.equal(page.statusCountRequests.at(-1).params.lifecycle_status, 'draft', 'clear preserves status')
        assert.deepEqual(references(), baseline, 'search, status and pagination must not reload base data')
        const refreshResponse = page.waitForResponse((item) => item.request().postDataJSON()?.method === 'list_customers')
        await page.getByRole('button', { name: '刷新当前页', exact: true }).click()
        await refreshResponse
        await page.waitForLoadState('networkidle')
        assert.deepEqual(references(), [...baseline, 'list_customers'], 'manual refresh must reload the visible customer without reloading units or SKUs')
        await search.fill('另一客户')
        await search.press('Enter')
        await page.locator('.ant-table-tbody').getByText('SO-SEARCH-OTHER-CUSTOMER', { exact: true }).waitFor()
        await page.waitForLoadState('networkidle')
        assert.deepEqual(references(), [...baseline, 'list_customers', 'list_customers'], 'a new visible customer must be hydrated once')
        assert.deepEqual(page.searchRPCs.filter((call) => call.method === 'list_customers').at(-1).params.ids, [2])
        await page.getByRole('button', { name: '清除搜索', exact: true }).click()
        await page.locator('.ant-table-tbody').getByText('SO-COUNT-001', { exact: true }).waitFor()
        await page.waitForLoadState('networkidle')
        assert.deepEqual(references(), [...baseline, 'list_customers', 'list_customers'], 'returning to a known customer reuses the page reference records')
        await search.fill('不存在的搜索结果')
        await search.press('Enter')
        await page.getByRole('button', { name: '不限状态，共 0 张', exact: true }).waitFor()
        assert.equal(await search.inputValue(), '不存在的搜索结果')
        await assertNoHorizontalOverflow(page, 'search-submit-desktop')
        await page.screenshot({ path: path.join(outputDir, 'search-submit-desktop.png') })
      },
    },
    {
      ...mobile,
      name: 'search-mobile-browser-back',
      verify: async (page) => {
        const tasks = page.url()
        const precedingPage = new URL('/legal/privacy', tasks).href
        await page.goto(precedingPage)
        await page.goto(tasks)
        const search = mobileSearchPage(page)
        const input = search.getByRole('searchbox')
        const scroll = page.getByTestId('mobile-role-scroll')
        await scroll.locator('.mobile-task-list-row').first().waitFor()
        const beforeSearch = await scroll.evaluate((node) => {
          node.scrollTop = 280
          return node.scrollTop
        })
        assert(beforeSearch > 0)
        await submitMobileListSearch(page, input, 'SORT-0')
        await search.locator('mark').filter({ hasText: 'SORT-0' }).first().waitFor()

        await page.goBack()
        await search.waitFor({ state: 'hidden' })
        assert.equal(page.url(), tasks)
        assert.equal(await scroll.evaluate((node) => node.scrollTop), beforeSearch)
        assert(await mobileListSearchToggle(page).evaluate((node) => document.activeElement === node))

        await page.goForward()
        await search.locator('mark').filter({ hasText: 'SORT-0' }).first().waitFor()
        assert.equal(await input.inputValue(), 'SORT-0')
        await cancelMobileListSearch(page)
        await search.waitFor({ state: 'hidden' })
        await page.goBack()
        assert.equal(page.url(), precedingPage)
      },
    },
    {
      ...mobile,
      name: 'search-mobile-pagination-recovery',
      verify: async (page) => {
        const keyword = '排序模拟任务'
        const reads = []
        let rejected = false
        let restarted = false
        await page.route('**/rpc/workflow', async (route) => {
          const body = route.request().postDataJSON()
          if (body?.method !== 'list_role_tasks' || body.params?.keyword !== keyword) return route.fallback()
          const cursor = body.params.cursor || ''
          reads.push(cursor)
          if (!cursor && rejected) restarted = true
          if (!cursor || restarted) return route.fallback()
          rejected = true
          return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: {
            code: RpcErrorCode.INVALID_PARAM,
            message: '任务列表已更新，请重新加载',
          } } })
        })
        const search = mobileSearchPage(page)
        const results = search.getByRole('region', { name: '搜索结果', exact: true })
        const more = search.getByRole('button', { name: '加载更多', exact: true })
        await submitMobileListSearch(page, search.getByRole('searchbox'), keyword)
        await more.click()
        const retry = search.getByRole('button', { name: '重试', exact: true })
        await retry.waitFor()
        assert.equal(reads[0], '')
        assert(reads[1], '追加查询携带分页游标')
        await retry.click()
        await more.waitFor()
        assert.equal(reads[2], '', '游标失效后按相同关键词重读第一页')
        await more.click()
        await results.locator('.mobile-task-list-row').last().waitFor()
        await results.getByRole('status').getByText('64 条结果', { exact: true }).waitFor()
        await page.waitForFunction(() => document.querySelectorAll('.erp-mobile-search-page .mobile-task-list-row').length === 64)

        const requestCount = reads.length
        const resubmitted = page.waitForRequest((request) => {
          const body = request.postDataJSON()
          return body?.method === 'list_role_tasks' && body.params?.keyword === keyword && !body.params.cursor
        })
        await search.getByRole('button', { name: '搜索', exact: true }).click()
        await resubmitted
        await results.and(page.locator('[aria-busy="false"]')).waitFor()
        assert.equal(reads[requestCount], '', '再次提交同一关键词会重查')
        assert.equal(await results.locator('.mobile-task-list-row').count(), 64, '刷新后保留原已读条数')
      },
    },
    ...['light', 'dark'].map((themeMode) => ({
      ...mobile,
      name: `search-submit-mobile-${themeMode}`,
      themeMode,
      deviceScaleFactor: 3,
      beforeNavigate: async (page) => {
        page.searchRPCs = []
        page.releaseSearch = null
        await page.route('**/rpc/**', async (route) => {
          const body = route.request().postDataJSON()
          page.searchRPCs.push(body)
          if (body?.params?.keyword?.startsWith('慢搜索')) {
            await new Promise((resolve) => { page.releaseSearch = resolve })
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        const root = page.getByRole('region', { name: '顶栏搜索', exact: true })
        const input = root.getByRole('searchbox')
        const shortcuts = root.getByRole('group', { name: '搜索快捷筛选', exact: true })
        const toggle = mobileListSearchToggle(page)
        const scroller = page.getByTestId('mobile-role-scroll')
        const keywordReads = () => page.searchRPCs.filter(({ method, params }) => method === 'list_role_tasks' && params?.keyword)
        await toggle.waitFor()
        await page.locator('.mobile-task-list-row').first().waitFor()
        for (const width of [320, 393, 430]) {
          await page.setViewportSize({ width, height: 844 })
          const tabs = page.getByRole('tablist', { name: '任务状态' })
          const triggerBox = await toggle.boundingBox()
          const tabsBefore = await tabs.boundingBox()
          assert.equal(await root.isVisible(), false)
          assert(triggerBox.width >= 44 && triggerBox.height >= 44)
          assert(Math.abs(tabsBefore.y - triggerBox.y) <= 1)
          const savedTop = await scroller.evaluate((node) => {
            node.scrollTop = 280
            return node.scrollTop
          })
          assert(savedTop > 0)
          const before = keywordReads().length
          await openMobileListSearch(page)
          assert.equal(await input.evaluate((node) => document.activeElement === node), true)
          await root.getByText('输入关键词后搜索', { exact: true }).waitFor()
          assert.equal(await tabs.isVisible(), false)
          assert.equal(await root.locator('.mobile-task-list-row').count(), 0)
          const expanded = await root.boundingBox()
          assert(expanded.y <= triggerBox.y && expanded.width >= tabsBefore.width)
          await input.fill(`慢搜索${width}`)
          await delay(250)
          assert.equal(keywordReads().length, before, 'mobile typing must not submit keywords')
          assert(await root.getByRole('button', { name: /^筛选任务/ }).isVisible())
          for (const button of await root.getByRole('search').getByRole('button').all()) {
            const box = await button.boundingBox()
            assert(box.width >= 44 && box.height >= 44, JSON.stringify(box))
          }
          await page.screenshot({ path: path.join(outputDir, `search-mobile-${themeMode}-${width}-expanded.png`) })
          const submitted = page.waitForRequest((request) => request.postDataJSON()?.params?.keyword === `慢搜索${width}`)
          await root.getByRole('button', { name: '搜索', exact: true }).click()
          await submitted
          try {
            await root.getByText('正在搜索…', { exact: true }).waitFor()
            assert.equal(await root.locator('.mobile-task-list-row').count(), 0)
          } finally { page.releaseSearch?.(); page.releaseSearch = null }
          await root.getByText('没有找到符合条件的记录', { exact: true }).waitFor()
          await input.fill('sort-0')
          await input.press('Enter')
          const marks = root.locator('mark.erp-search-match')
          await marks.first().waitFor()
          assert((await marks.allTextContents()).every((match) => match === 'SORT-0'))
          if (width === 393) {
            await page.screenshot({ path: path.join(outputDir, `search-mobile-${themeMode}-results.png`) })
          }
          await input.fill('这段文字暂未提交')
          assert(await marks.first().isVisible(), 'typing retains the last submitted results')
          if (width === 393) {
            await root.locator('.erp-task-card__open').first().click()
            const back = page.getByRole('button', { name: '返回搜索结果', exact: true })
            await back.waitFor()
            await back.click()
            await marks.first().waitFor()
            assert.equal(await input.inputValue(), '这段文字暂未提交')
          }
          await root.getByRole('button', { name: '清除搜索', exact: true }).click()
          await root.getByText('输入关键词后搜索', { exact: true }).waitFor()
          assert.equal(await root.locator('.mobile-task-list-row').count(), 0)
          await root.getByRole('button', { name: '取消', exact: true }).click()
          await toggle.waitFor()
          assert.equal(await root.isVisible(), false)
          assert.equal(await scroller.evaluate((node) => node.scrollTop), savedTop)
          assert(await toggle.evaluate((node) => document.activeElement === node))
          await assertNoHorizontalOverflow(page, `search-mobile-${width}`)
        }
        const beforeShortcutSearch = await scroller.evaluate((node) => node.scrollTop)
        await openMobileListSearch(page)
        assert.equal(await shortcuts.getByRole('button', { name: '全部', exact: true }).getAttribute('aria-pressed'), 'true')
        const todoOverdue = shortcuts.getByRole('button', { name: '超时', exact: true })
        const beforePreset = keywordReads().length
        await todoOverdue.click()
        await root.getByText('输入关键词后搜索', { exact: true }).waitFor()
        assert.equal(await todoOverdue.getAttribute('aria-pressed'), 'true')
        assert.equal(keywordReads().length, beforePreset)
        const keyword = '排序模拟任务'
        const firstRequest = page.waitForRequest((request) => request.postDataJSON()?.params?.keyword === keyword)
        await submitMobileListSearch(page, input, keyword)
        const firstParams = (await firstRequest).postDataJSON().params
        assert.equal(firstParams.view_key, 'risk')
        assert.equal(firstParams.due, 'overdue')
        await root.locator('mark').filter({ hasText: keyword }).first().waitFor()
        await input.fill('还没提交的新词')
        const narrowedRequest = page.waitForRequest((request) => {
          const params = request.postDataJSON()?.params
          return params?.keyword === keyword && params.view_key === 'todo'
        })
        await shortcuts.getByRole('button', { name: '全部', exact: true }).click()
        assert.equal((await narrowedRequest).postDataJSON().params.due, undefined)
        await root.locator('mark').filter({ hasText: keyword }).first().waitFor()
        assert.equal(await input.inputValue(), '还没提交的新词')
        await todoOverdue.click()
        await root.getByRole('button', { name: '取消', exact: true }).click()
        assert.equal(await page.getByTestId('mobile-role-filter-all').getAttribute('aria-pressed'), 'true')
        assert.equal(await scroller.evaluate((node) => node.scrollTop), beforeShortcutSearch)
        await page.screenshot({ path: path.join(outputDir, `search-mobile-${themeMode}-collapsed.png`) })
        await page.getByTestId('mobile-role-nav-messages').click()
        const risks = page.getByTestId('mobile-role-risk-filters')
        const overdue = page.getByTestId('mobile-role-risk-filter-notice')
        await overdue.click()
        await page.locator('.mobile-role-message-card').first().waitFor()
        const riskTop = await scroller.evaluate((node) => {
          node.scrollTop = 250
          return node.scrollTop
        })
        const [riskBox, riskSearchBox] = await Promise.all([risks.boundingBox(), toggle.boundingBox()])
        assert(Math.abs(riskBox.y - riskSearchBox.y) <= 1)
        const riskRequest = page.waitForRequest((request) => request.postDataJSON()?.params?.keyword === '排序模拟任务')
        await submitMobileListSearch(page, input, '排序模拟任务')
        const riskParams = (await riskRequest).postDataJSON().params
        assert.equal(riskParams.view_key, 'risk')
        assert.equal(riskParams.due, 'overdue')
        const riskResults = root.getByRole('region', { name: '搜索结果' })
        await riskResults.locator('mark').filter({ hasText: '排序模拟任务' }).first().waitFor()
        assert.equal(await shortcuts.getByRole('button', { name: '超时', exact: true }).getAttribute('aria-pressed'), 'true')
        const warning = shortcuts.getByRole('button', { name: /^(跨岗)?风险$/u })
        const warningRequest = page.waitForRequest((request) => {
          const params = request.postDataJSON()?.params
          return params?.keyword === keyword && params.view_key === 'risk' && !params.due
        })
        await warning.click()
        await warningRequest
        await riskResults.locator('mark').filter({ hasText: keyword }).first().waitFor()
        assert.equal(await warning.getAttribute('aria-pressed'), 'true')
        await root.getByRole('button', { name: '取消', exact: true }).click()
        assert.equal(await overdue.getAttribute('aria-pressed'), 'true')
        assert.equal(await scroller.evaluate((node) => node.scrollTop), riskTop)

        await page.getByTestId('mobile-role-nav-tasks').click()
        await page.getByRole('tablist', { name: '任务状态' }).getByRole('tab', { name: /^已办/u }).click()
        await openMobileListSearch(page)
        await shortcuts.getByRole('button', { name: '近 7 天', exact: true }).click()
        const historyRequest = page.waitForRequest((request) => {
          const params = request.postDataJSON()?.params
          return params?.keyword === '已办模拟' && params.view_key === 'history'
        })
        await submitMobileListSearch(page, input, '已办模拟')
        assert.equal((await historyRequest).postDataJSON().params.period, '7d')
        await root.getByRole('button', { name: '取消', exact: true }).click()
        const historyFilters = page.getByRole('group', { name: '已办快捷筛选' })
        assert.equal(await historyFilters.getByRole('button', { name: '全部时间', exact: true }).getAttribute('aria-pressed'), 'true')
      },
    })),
  ]
}
