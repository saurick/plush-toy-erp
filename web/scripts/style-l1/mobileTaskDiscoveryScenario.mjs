import { cancelMobileListSearch, mobileSearchPage, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { mobileTaskListOptionsScenario } from './mobileTaskListOptionsScenario.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertMobileFilterDensity } from './mobileFilterPopoverAssertions.mjs'

export function mobileTaskDiscoveryScenario({ assert, path, outputDir }) {
  const base = mobileTaskListOptionsScenario({ assert, path, outputDir })
  const reads = []
  return {
    ...base,
    name: 'mobile-task-discovery-entry',
    deviceScaleFactor: 3,
    beforeNavigate: async (page) => {
      reads.length = 0
      await page.route('**/rpc/workflow', async (route) => {
        const { id, method, params = {} } = route.request().postDataJSON()
        reads.push({ method, params })
        if (method === 'get_task_board' && params.limit === 1) {
          const lanes = ['actionable', 'exception', 'due', 'finished']
          const data = {
            snapshot_at: Math.floor(Date.now() / 1000),
            total: 0,
            counts: Object.fromEntries(lanes.map((key) => [key, 0])),
            lanes: lanes.map((key) => ({ key, total: 0, limit: 1, offset: 0, tasks: [] })),
            source_types: ['sales_order', 'purchase_order', 'production_order', 'shipment', 'purchase_receipt'],
            owner_role_keys: ['engineering'],
            assignees: [{ id: 12, name: '工程小李' }, ...Array.from({ length: 8 }, (_, index) => ({ id: 13 + index, name: `工程同事 ${13 + index}` }))],
          }
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: '', data } } })
        }
        return route.fallback()
      })
    },
    verify: async (page) => {
      page.setDefaultTimeout(15000)
      const tabs = page.getByLabel('任务状态', { exact: true })
      const chooseTab = async (name) => {
        await tabs.getByText(name, { exact: true }).click()
        await waitForFiniteAnimations(page)
      }
      const select = async (root, label, option) => {
        assert.equal(await root.locator('input, select, textarea').count(), 0)
        await root.getByRole('group', { name: label, exact: true }).getByRole('button', { name: option, exact: true }).click()
      }
      const taskToolbar = page.getByTestId('mobile-task-list-toolbar')
      const searchLayer = mobileSearchPage(page)
      const trigger = taskToolbar.getByTestId('mobile-task-list-filter-trigger')
      const searchTrigger = searchLayer.getByTestId('mobile-task-list-filter-trigger')
      const dialog = page.getByRole('dialog', { name: '筛选任务', exact: true })
      const open = async () => {
        await (await searchLayer.isVisible() ? searchTrigger : trigger).click()
        await dialog.waitFor()
        await waitForFiniteAnimations(page)
        await page.waitForFunction(() => {
          const panel = document.querySelector('[role="dialog"][aria-label="筛选任务"]')?.closest('.ant-popover')
          return panel && getComputedStyle(panel).opacity === '1' && !/-(appear|enter|leave)(-|\s|$)/u.test(panel.className)
        })
      }
      const close = async (panel = dialog) => {
        await panel.getByRole('button', { name: '关闭筛选', exact: true }).click()
        await panel.waitFor({ state: 'hidden' })
      }
      await trigger.waitFor()
      assert.equal(await page.getByRole('button', { name: '按模块、环节和办理人查找' }).count(), 0)
      assert.equal(await page.locator('.mobile-task-discovery').count(), 0)
      assert.equal(await tabs.getByText('异常跟踪', { exact: true }).count(), 0)
      assert.deepEqual(
        (await tabs.getByRole('tab').allTextContents()).map((label) => label.replace(/\d+$/u, '').trim()),
        ['待办', '已办', '风险']
      )
      assert.equal(await taskToolbar.getByRole('button', { name: '按单据汇总', exact: true }).count(), 0)
      const taskSearch = searchLayer.getByRole('searchbox')
      await submitMobileListSearch(page, taskSearch, '排序')
      await open()
      for (const label of ['业务模块', '业务流程', '业务环节', '办理人']) assert.equal(await dialog.getByText(label, { exact: true }).count(), 0)
      await assertMobileFilterDensity({ assert, dialog })
      for (const [option, role] of [['阻塞支线', 'blocking_branch'], ['全部路线', undefined]]) {
        await Promise.all([
          page.waitForResponse((response) => {
            if (!response.url().endsWith('/rpc/workflow') || response.request().method() !== 'POST') return false
            const { method, params } = response.request().postDataJSON()
            return method === 'list_role_tasks' && params.keyword === '排序' && params.route_role === role && !params.cursor
          }),
          select(dialog, '任务路线', option),
        ])
      }
      await select(dialog, '单据类型', '销售订单')
      await close()
      await searchLayer.getByTestId('mobile-task-list-filter-trigger').and(page.locator('[title="单据类型：销售订单"]')).waitFor()
      assert(reads.some(({ method, params }) => method === 'list_role_tasks' && params.source_type === 'sales_order' && !params.assignee))
      await open()
      await Promise.all([
        page.waitForResponse((response) => response.url().endsWith('/rpc/workflow') && response.request().postDataJSON()?.method === 'list_role_tasks' && !response.request().postDataJSON()?.params.source_type),
        select(dialog, '单据类型', '全部'),
      ])
      await close()
      assert.equal(reads.findLast(({ method }) => method === 'list_role_tasks').params.source_type || '', '')
      assert.equal(await taskSearch.inputValue(), '排序', '清除来源条件保留已有搜索词')
      await cancelMobileListSearch(page)
      await chooseTab('已办')
      const historyTrigger = page.getByTestId('mobile-history-filter-trigger')
      await historyTrigger.click()
      const historyDialog = page.getByRole('dialog', { name: '筛选已办', exact: true })
      await assertMobileFilterDensity({ assert, dialog: historyDialog })
      assert.equal(await historyDialog.getByText('办理人', { exact: true }).count(), 0)
      assert.equal(await historyDialog.getByRole('button', { name: '自定义日期', exact: true }).count(), 0)
      await close(historyDialog)
      await page.evaluate(() => {
        const saved = window.history.state
        saved.mobileRoleTasksQueryPages.history = { ...saved.mobileRoleTasksQueryPages.history, assignee: '12', moduleKey: 'quality', chainKey: 'fulfillment', stageKey: 'cutting_quality', due: 'noDue', period: 'custom', dateFrom: '2026-09-01', dateTo: '2026-09-30' }
        window.history.replaceState(saved, '')
      })
      await page.reload()
      await historyTrigger.waitFor()
      await page.waitForFunction(() => {
        const query = window.history.state?.mobileRoleTasksQueryPages?.history
        return query && !query.assignee && !query.moduleKey && !query.chainKey && !query.stageKey && !query.due && !query.period && !query.dateFrom && !query.dateTo
      })
      const restoredHistory = reads.findLast(({ method, params }) => method === 'list_role_tasks' && params.view_key === 'history').params
      for (const key of ['module_key', 'chain_key', 'stage_key', 'assignee', 'due', 'date_from', 'date_to']) assert.equal(restoredHistory[key], undefined)
      await chooseTab('待办')
      assert.equal(await taskToolbar.getByRole('button', { name: '按单据汇总', exact: true }).count(), 0)
      assert.equal(await page.getByRole('button', { name: '查流程与异常', exact: true }).count(), 0)
      for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: 844 })
        await open()
        await select(dialog, '单据类型', '销售订单')
        await assertMobileFilterDensity({ assert, dialog })
        const boxes = await dialog.evaluate((el) => ({
          left: el.getBoundingClientRect().left,
right: el.getBoundingClientRect().right,
          width: document.documentElement.clientWidth,
          scroll: document.documentElement.scrollWidth,
          client: el.querySelector('.mobile-filter-fields').clientHeight,
content: el.querySelector('.mobile-filter-fields').scrollHeight,
overflow: getComputedStyle(el.querySelector('.mobile-filter-fields')).overflowY,
        }))
        assert(boxes.left >= 0 && boxes.right <= width + 1 && boxes.scroll <= boxes.width + 1, JSON.stringify(boxes))
        assert(boxes.content <= boxes.client || boxes.overflow === 'auto', JSON.stringify(boxes))
        await close()
        await page.screenshot({ path: path.join(outputDir, `mobile-task-entry-${width}.png`) })
      }
      await open()
      await page.screenshot({ path: path.join(outputDir, 'mobile-task-entry-filter.png') })
      await close()
      assert.equal(reads.some(({ method, params }) => method === 'list_exceptions' || params.document_view), false)
    },
  }
}
