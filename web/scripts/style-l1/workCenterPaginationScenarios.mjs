import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'
import { createDashboardTaskScenarios } from './dashboardTaskScenarios.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

const assertNear = (assert, actual, expected, label) => {
  assert.ok(Math.abs(actual - expected) <= 1, `${label}：${actual}px，预期 ${expected}px`)
}

function readShortcutToolbar(command) {
  return command.evaluate((toolbar) => {
    const { scrollTop } = toolbar.closest('.erp-admin-content')
    const box = (node) => {
      const { left, right, top, bottom, width, height } = node.getBoundingClientRect()
      return { left, right, top: top + scrollTop, bottom: bottom + scrollTop, width, height }
    }
    const rail = toolbar.querySelector('.erp-task-progress-rail')
    const searchSlot = toolbar.querySelector('.erp-business-operation-panel__search')
    const search = searchSlot.querySelector('.erp-business-filter-control--search')
    const filter = toolbar.querySelector('.erp-business-operation-panel__filter')
    const chips = [...rail.querySelectorAll('button[data-lane]')].map((chip) => ({
      ...box(chip),
      count: chip.querySelector('.erp-task-progress-rail__value').textContent,
    }))
    const style = getComputedStyle(toolbar)
    const gap = parseFloat(style.columnGap)
    const availableWidth = toolbar.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    const children = [...toolbar.children].filter((child) => box(child).width > 0)
    const chipGap = parseFloat(getComputedStyle(rail).columnGap)
    const railWidth = chips.reduce((total, chip) => total + chip.width, 0) + (chips.length - 1) * chipGap
    const requiredWidth = children.reduce((total, child) => {
      if (child.contains(rail)) return total + railWidth
      if (child === searchSlot) return total + parseFloat(getComputedStyle(searchSlot).flexBasis)
      return total + box(child).width
    }, (children.length - 1) * gap)
    return {
      chips,
      gap,
      requiredWidth,
      search: box(search),
      filter: box(filter),
      toolbar: box(toolbar),
      availableWidth,
      quick: box(rail.parentElement),
    }
  })
}

function assertShortcutToolbarRow(assert, layout, label) {
  const center = ({ top, bottom }) => (top + bottom) / 2
  for (const chip of layout.chips) {
    assertNear(assert, center(chip), center(layout.search), `${label}快捷按钮 ${chip.count} 与搜索同行`)
  }
  assertNear(assert, center(layout.filter), center(layout.search), `${label}筛选入口与搜索同行`)
  assertNear(assert, layout.search.left - layout.chips.at(-1).right, layout.gap, `${label}末个快捷按钮到搜索框的间距`)
}

function createShortcutFlowScenario(base, assert) {
  const matchedTask = '快捷布局检索样例'
  return {
    ...base,
    name: 'work-center-shortcut-toolbar-flow',
    path: '/erp/task-board?mode=todo',
    effectiveSession: { ...base.effectiveSession, actions: [...base.effectiveSession.actions, 'erp.workbench.read'] },
    workflowTaskFixtures: Array.from({ length: 1587 }, (_, index) => ({
      ...base.workflowTaskFixtures[0],
      id: 110000 + index,
      task_code: `STYLE-SHORTCUT-${index}`,
      task_name: index === 1500 ? matchedTask : `复核出货资料 ${index + 1}`,
      source_no: `SHIP-SHORTCUT-${index}`,
      task_status_key: index < 155 ? 'blocked' : index === 1586 ? 'done' : 'ready',
      due_at: index >= 155 && index < 279 ? Date.UTC(2020, 0, 1) / 1000 : null,
    })),
    viewport: { width: 1920, height: 900 },
    verify: async (page) => {
      const command = page.locator('[data-page-table-toolbar] .erp-business-operation-panel__command')
      const search = command.getByPlaceholder('搜单号、产品、物料')
      const scope = page.getByRole('tablist', { name: '任务范围', exact: true })
      const expectCounts = async (counts) => page.waitForFunction((expected) => {
        const values = [...document.querySelectorAll('.erp-task-progress-rail__value')]
        return values.length === expected.length && values.every((node, index) => node.textContent === expected[index])
      }, counts)
      const desktop = page.viewportSize()
      for (const [name, counts] of [
        ['待我处理', ['1586', '155', '124']],
        ['待我审批', ['1586', '155']],
        ['风险任务', ['279', '124', '155']],
        ['任务查询', ['1587', '1586', '1']],
      ]) {
        const tab = scope.getByRole('tab', { name, exact: true })
        await tab.click()
        await expectCounts(counts)
        assertShortcutToolbarRow(assert, await readShortcutToolbar(command), name)

        await page.setViewportSize({ width: 390, height: 844 })
        const narrow = await readShortcutToolbar(command)
        assert.ok(narrow.search.top >= Math.max(...narrow.chips.map((chip) => chip.bottom)) - 1,
          `${name}窄窗搜索在快捷按钮组下方`)
        assert.ok([...narrow.chips, narrow.search, narrow.filter].every((node) =>
          node.left >= narrow.toolbar.left - 1 && node.right <= narrow.toolbar.right + 1),
          `${name}窄窗的快捷筛选、搜索和筛选入口完整显示`)
        assert.ok(narrow.chips.every((chip) => chip.left >= narrow.quick.left - 1 &&
          chip.right <= narrow.quick.right + 1 && chip.height >= 44),
          `${name}窄窗的快捷按钮保留触控高度且未被工具组裁切`)
        await page.setViewportSize(desktop)
      }

      const counts = ['1586', '155', '124']
      await scope.getByRole('tab', { name: '待我处理', exact: true }).click()
      await expectCounts(counts)
      await page.setViewportSize({ width: 1060, height: 900 })
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const { availableWidth, requiredWidth } = await readShortcutToolbar(command)
        const slack = availableWidth - requiredWidth
        if (slack >= 1 && slack <= 4) break
        const viewport = page.viewportSize()
        await page.setViewportSize({ ...viewport, width: Math.ceil(viewport.width - slack + 2) })
      }
      const justFits = await readShortcutToolbar(command)
      assert.ok(justFits.availableWidth >= justFits.requiredWidth &&
        justFits.availableWidth - justFits.requiredWidth <= 4,
        `应测到工具栏刚好能排下的宽度，剩余 ${justFits.availableWidth - justFits.requiredWidth}px`)
      assertShortcutToolbarRow(assert, justFits, '临界宽度的待我处理')
      await page.setViewportSize({ width: 620, height: 900 })
      await waitForFiniteAnimations(page)
      const compact = await readShortcutToolbar(command)
      assertNear(assert, compact.search.top + compact.search.height / 2, compact.filter.top + compact.filter.height / 2, '窄栏保留搜索和筛选同排')
      assert.ok(compact.search.width >= 248 && compact.search.width < compact.availableWidth)
      await page.setViewportSize(desktop)
      await waitForFiniteAnimations(page)

      const searchNode = await search.elementHandle()
      const before = await readShortcutToolbar(command)
      const exception = command.getByRole('button', { name: '异常待办，共 155 项', exact: true })
      await exception.press('Enter')
      await command.getByRole('button', { name: '异常待办，共 155 项', exact: true, pressed: true }).waitFor()
      await expectCounts(counts)
      const selected = await readShortcutToolbar(command)
      assertShortcutToolbarRow(assert, selected, '选中异常待办')
      assert.equal(await search.evaluate((node, previous) => node === previous, searchNode), true, '搜索框保持挂载')
      for (const key of ['left', 'right', 'top', 'height']) {
        assertNear(assert, selected.search[key], before.search[key], `同计数切换时搜索框 ${key}`)
        assertNear(assert, selected.filter[key], before.filter[key], `同计数切换时筛选操作 ${key}`)
      }
      await searchNode.dispose()
      await command.getByRole('button', { name: '全部待办，共 1586 项', exact: true }).click()

      await search.fill(matchedTask)
      await search.press('Enter')
      await expectCounts(['1', '0', '0'])
      assert.equal(await search.evaluate((node) => node === document.activeElement), true, '查询保持输入焦点')
      const narrowed = await readShortcutToolbar(command)
      assertShortcutToolbarRow(assert, narrowed, '单项搜索')
      assert.ok(narrowed.search.width > before.search.width, '短计数将剩余空间留给搜索框')
      assertNear(assert, narrowed.search.right, before.search.right, '计数改变时搜索框右缘')
      assertNear(assert, narrowed.filter.left, before.filter.left, '计数改变时相邻筛选位置')
      await command.getByRole('button', { name: '清除搜索', exact: true }).click()
      await expectCounts(counts)
      const restored = await readShortcutToolbar(command)
      assertShortcutToolbarRow(assert, restored, '清除搜索')
      assertNear(assert, restored.search.left, before.search.left, '恢复计数后搜索框左缘')
    },
  }
}

export function createWorkCenterPaginationScenarios(deps) {
  const { assert } = deps
  const base = createDashboardTaskScenarios(deps).find((item) => item.name === 'erp-task-board-desktop')
  const tasks = Array.from({ length: 105 }, (_, index) => ({
    ...base.workflowTaskFixtures[0],
    id: 94000 + index,
    task_code: `STYLE-PAGINATION-${index}`,
    task_name: `核对出货资料与数量 ${index + 1}`,
    source_no: `SHIP-PAGINATION-${index}`,
    due_at: index === 0 ? null : Date.UTC(2099, 0, index + 1) / 1000,
  }))
  const pagination = ['tasks', 'risk'].map((kind) => ({
    ...base,
    name: `work-center-pagination-${kind}`,
    path: kind === 'risk' ? '/erp/task-board?view=risk' : '/erp/task-board?mode=todo&lane=actionable',
    effectiveSession: { ...base.effectiveSession, actions: [...base.effectiveSession.actions, 'erp.workbench.read'] },
    workflowTaskFixtures: kind === 'risk' ? tasks.map((task, index) => ({
      ...task,
      task_name: `${task.task_name}${index >= 70 && index < 95 ? ' 补发批次' : ''}`,
      task_status_key: index === 10 || (index >= 85 && index <= 90) ? 'blocked' : 'ready',
      due_at: index > 0 && index <= 26 ? Date.UTC(2020, 0, index) / 1000 : task.due_at,
      urge_count: 1,
    })) : tasks,
    verify: async (page) => {
      const rows = page.locator('.ant-table-tbody tr[data-row-key]')
      const pager = page.locator('.erp-task-pagination')
      const rail = page.getByRole('group', { name: '关注事项', exact: true })
      const assertNear = (actual, expected, label) => {
        assert.ok(Math.abs(actual - expected) <= 1, `${label}：${actual}px，预期 ${expected}px`)
      }
      const expectShortcutSpacing = async () => {
        const layout = await rail.evaluate((group) => {
          const { columnGap, rowGap } = getComputedStyle(group)
          const groupBox = group.getBoundingClientRect()
          const chips = [...group.querySelectorAll('button[data-lane]')].map((chip) => {
            const label = chip.querySelector('.erp-task-progress-rail__label')
            const value = chip.querySelector('.erp-task-progress-rail__value')
            const range = document.createRange()
            range.selectNodeContents(label)
            const labelBox = range.getBoundingClientRect()
            range.selectNodeContents(value)
            const valueBox = range.getBoundingClientRect()
            const { left, right, top, bottom, width, height } = chip.getBoundingClientRect()
            const style = getComputedStyle(chip)
            return {
              name: label.textContent,
              count: value.textContent,
              left,
              right,
              top,
              bottom,
              width,
              height,
              before: labelBox.left - left - parseFloat(style.borderLeftWidth),
              between: valueBox.left - labelBox.right,
              after: right - valueBox.right - parseFloat(style.borderRightWidth),
              inlinePadding: parseFloat(style.paddingInlineStart),
              textGap: parseFloat(getComputedStyle(value.parentElement).columnGap),
            }
          })
          return {
            chips,
            left: groupBox.left,
            right: groupBox.right,
            columnGap: parseFloat(columnGap),
            rowGap: parseFloat(rowGap),
          }
        })
        assert.equal(layout.chips.length, 3)
        const { inlinePadding, textGap } = layout.chips[0]
        for (const [index, chip] of layout.chips.entries()) {
          assertNear(chip.before, inlinePadding, `${chip.name}标签左侧留白`)
          assertNear(chip.between, textGap, `${chip.name}标签到计数的间距`)
          assertNear(chip.after, inlinePadding, `${chip.name}计数 ${chip.count} 右侧留白`)
          assert.ok(chip.left >= layout.left - 1 && chip.right <= layout.right + 1, `${chip.name}在快捷筛选组内完整显示`)
          const previous = layout.chips[index - 1]
          if (!previous) continue
          if (Math.abs(chip.top - previous.top) <= 1) {
            assertNear(chip.left - previous.right, layout.columnGap, `${previous.name}与${chip.name}的间距`)
          } else {
            assertNear(chip.top - previous.bottom, layout.rowGap, `${previous.name}与${chip.name}的换行间距`)
          }
        }
        return layout.chips
      }
      const method = kind === 'risk' ? 'get_workbench' : 'get_task_board'
      const readPage = (limit, offset, filters) => page.waitForResponse((response) => {
        if (!response.url().endsWith('/rpc/workflow')) return false
        const body = response.request().postDataJSON()
        return body?.method === method && body.params?.limit === limit && body.params?.offset === offset &&
          (!filters || (body.params.keyword === filters.keyword && body.params.attention === filters.attention))
      })
      const assertRows = async (count) => {
        await page.waitForFunction((expected) => document.querySelectorAll('.ant-table-tbody tr[data-row-key]').length === expected, count)
        assert.equal(await rows.count(), count)
      }
      const selectSize = async (size) => {
        await pager.locator('.ant-select-selector').click()
        const options = page.locator('.ant-select-dropdown:visible .ant-select-item-option-content')
        await options.first().waitFor()
        assert.deepEqual((await options.allTextContents()).map((value) => Number(value.match(/^\d+/u)?.[0])), [20, 50, 100])
        await options.filter({ hasText: new RegExp(`^${size}\\s`, 'u') }).click()
      }
      await assertRows(20)
      const originalID = await rows.first().getAttribute('data-task-id')
      if (kind === 'risk') {
        await rail.getByRole('button', { name: '全部风险，共 105 项', exact: true }).waitFor()
        await rail.getByRole('button', { name: '受阻，共 7 项', exact: true }).waitFor()
        await expectShortcutSpacing()
      }
      const nextPage = readPage(20, 20)
      await pager.getByRole('button', { name: '下一页', exact: true }).click()
      await nextPage
      await pager.getByText('第 21-40 条 / 共 105 条', { exact: true }).waitFor()
      const header = page.locator('.erp-work-center-table th.ant-table-column-has-sorters:visible').filter({ hasText: '任务时间' }).first()
      for (const [direction, sortKey, expectedID] of [
        ['ascending', 'time_asc', 94001], ['descending', 'time_desc', 94104], [null, kind === 'tasks' ? 'smart' : undefined, originalID],
      ]) {
        const read = readPage(20, 0)
        await header.press('Enter')
        const response = await read
        assert.equal(response.request().postDataJSON().params.sort, sortKey)
        await page.waitForFunction((id) => document.querySelector('.erp-work-center-table tr[data-task-id]')?.dataset.taskId === id, String(expectedID))
        await pager.getByText('第 1-20 条 / 共 105 条', { exact: true }).waitFor()
        assert.equal(await header.getAttribute('aria-sort'), direction)
      }
      for (const size of [50, 100]) {
        const [pageResponse] = await Promise.all([readPage(size, 0), selectSize(size)])
        const response = await pageResponse.json()
        assert.equal(response.result.code, 0)
        const data = kind === 'risk' ? response.result.data : response.result.data.lanes[0]
        assert.equal(data.total, 105)
        assert.equal(data.limit, size)
        assert.equal(data.offset, 0)
        if (kind === 'risk') assert.deepEqual(data.attention_counts, { overdue: 26, blocked: 7 })
        await assertRows(size)
      }
      const nextRead = readPage(100, 100)
      await pager.getByRole('button', { name: '下一页', exact: true }).click()
      await nextRead
      await assertRows(5)
      assert.equal(await pager.getByRole('button', { name: '下一页', exact: true }).isDisabled(), true)
      const firstRead = readPage(20, 0)
      await selectSize(20)
      await firstRead
      await assertRows(20)
      assert.equal(await pager.getByRole('button', { name: '上一页', exact: true }).isDisabled(), true)
      if (kind === 'risk') {
        const toolbar = page.locator('[data-page-table-toolbar]')
        const command = toolbar.locator('.erp-business-operation-panel__command')
        const search = toolbar.getByPlaceholder('搜单号、产品、物料')
        const blocked = toolbar.getByRole('button', { name: /^受阻/u })
        const overdue = toolbar.getByRole('button', { name: /^逾期/u })
        const allTab = page.getByRole('tab', { name: '任务查询', exact: true })
        const riskTab = page.getByRole('tab', { name: '风险任务', exact: true })
        const sortFilter = toolbar.getByRole('button', { name: '筛选', exact: true })
        const searchSlot = toolbar.locator('.erp-business-operation-panel__search')
        const expectAttentionCounts = async (overdueCount, blockedCount) => {
          await toolbar.getByRole('button', { name: `逾期，共 ${overdueCount} 项`, exact: true }).waitFor()
          await toolbar.getByRole('button', { name: `受阻，共 ${blockedCount} 项`, exact: true }).waitFor()
          assert.equal(await overdue.locator('.erp-task-progress-rail__value').textContent(), String(overdueCount))
          assert.equal(await blocked.locator('.erp-task-progress-rail__value').textContent(), String(blockedCount))
        }
        const expectUnavailableCounts = async (description) => {
          await toolbar.getByRole('button', { name: `逾期，${description}`, exact: true }).waitFor()
          await toolbar.getByRole('button', { name: `受阻，${description}`, exact: true }).waitFor()
          assert.equal(await overdue.locator('.erp-task-progress-rail__value').textContent(), '—')
          assert.equal(await blocked.locator('.erp-task-progress-rail__value').textContent(), '—')
        }
        await expectAttentionCounts(26, 7)
        const initialLayout = await readShortcutToolbar(command)
        const initialChips = await expectShortcutSpacing()
        const expectStableControls = async () => {
          const chips = await expectShortcutSpacing()
          const layout = await readShortcutToolbar(command)
          assertShortcutToolbarRow(assert, layout, '风险任务')
          for (const [index, chip] of chips.entries()) {
            assertNear(chip.height, initialChips[index].height, `${chip.name}按钮高度`)
            assertNear(chip.top - chips[0].top, initialChips[index].top - initialChips[0].top, `${chip.name}行内对齐`)
          }
          if (chips.every((chip, index) => chip.count === initialChips[index].count)) {
            assertNear(layout.search.left, initialLayout.search.left, '相同计数时搜索框左缘')
            for (const [index, chip] of chips.entries()) {
              assertNear(chip.left, initialChips[index].left, `${chip.name}计数恢复后的位置`)
              assertNear(chip.width, initialChips[index].width, `${chip.name}计数恢复后的宽度`)
            }
          }
          for (const key of ['right', 'top', 'height']) {
            assertNear(layout.search[key], initialLayout.search[key], `搜索框 ${key}`)
          }
          for (const key of ['left', 'right', 'top', 'height']) {
            assertNear(layout.filter[key], initialLayout.filter[key], `相邻筛选入口 ${key}`)
          }
        }
        const initialNextPage = readPage(20, 20, {})
        await pager.getByRole('button', { name: '下一页', exact: true }).click()
        await initialNextPage
        await pager.getByText('第 21-40 条 / 共 105 条', { exact: true }).waitFor()
        await expectAttentionCounts(26, 7)
        const keyword = '补发批次'
        let releaseKeywordRead
        const keywordReadPending = new Promise((resolve) => { releaseKeywordRead = resolve })
        const holdKeywordRead = async (route) => {
          const body = route.request().postDataJSON()
          if (body?.method === method && body.params?.keyword === keyword) await keywordReadPending
          return route.fallback()
        }
        await page.route('**/rpc/workflow', holdKeywordRead)
        const searchRead = readPage(20, 0, { keyword })
        try {
          await search.fill(keyword)
          await expectAttentionCounts(26, 7)
          await search.press('Enter')
          await expectUnavailableCounts('数量读取中')
          await expectStableControls()
        } finally {
          releaseKeywordRead()
        }
        const searchResponse = await searchRead
        await page.unroute('**/rpc/workflow', holdKeywordRead)
        const { result: { data: matched } } = await searchResponse.json()
        assert.equal(matched.total, 25)
        assert.equal(matched.counts.risk, 105)
        assert.deepEqual(matched.attention_counts, { overdue: 0, blocked: 6 })
        await expectAttentionCounts(0, 6)
        await pager.getByText('第 1-20 条 / 共 25 条', { exact: true }).waitFor()
        const filteredNextPage = readPage(20, 20, { keyword })
        await pager.getByRole('button', { name: '下一页', exact: true }).click()
        await filteredNextPage
        await assertRows(5)
        await pager.getByText('第 21-25 条 / 共 25 条', { exact: true }).waitFor()
        await expectAttentionCounts(0, 6)
        const [blockedResponse] = await Promise.all([readPage(20, 0, { keyword, attention: 'blocked' }), blocked.click()])
        const { result: { data: blockedData } } = await blockedResponse.json()
        assert.equal(blockedData.total, 6)
        assert.deepEqual(blockedData.attention_counts, { overdue: 0, blocked: 6 })
        await assertRows(6)
        assert.equal(await blocked.getAttribute('aria-pressed'), 'true')
        assert.equal(await rows.first().getAttribute('data-task-id'), '94085')
        await expectAttentionCounts(0, 6)
        await expectStableControls()

        await rows.first().click({ position: { x: 5, y: 5 } })
        const taskDrawer = page.locator('.ant-drawer').filter({ hasText: '核对出货资料与数量 86' })
        await taskDrawer.waitFor()
        await page.waitForFunction(() => Boolean(document.activeElement?.closest('.erp-task-action-drawer-root')))
        await page.keyboard.press('Escape')
        await taskDrawer.waitFor({ state: 'hidden' })
        assert.equal(await search.inputValue(), keyword)
        await assertRows(6)

        await search.fill('未提交的风险检索')
        await allTab.click()
        await page.getByRole('tab', { name: '任务查询', exact: true, selected: true }).waitFor()
        await blocked.waitFor({ state: 'hidden' })
        const otherSearch = page.getByPlaceholder('搜单号、产品、物料')
        await otherSearch.waitFor()
        assert.equal(await otherSearch.inputValue(), '')
        await Promise.all([readPage(20, 0, { keyword, attention: 'blocked' }), riskTab.click()])
        await assertRows(6)
        assert.equal(await search.inputValue(), keyword)
        assert.equal(await blocked.getAttribute('aria-pressed'), 'true')

        await Promise.all([readPage(20, 0, { keyword, attention: 'overdue' }), overdue.click()])
        await page.getByText('当前筛选下暂无匹配的风险任务', { exact: true }).waitFor()
        assert.equal(await blocked.getAttribute('aria-pressed'), 'false')
        await expectAttentionCounts(0, 6)
        await expectStableControls()
        await Promise.all([
          readPage(20, 0, { attention: 'overdue' }),
          toolbar.getByRole('button', { name: '清除搜索', exact: true }).click(),
        ])
        await pager.getByText('第 1-20 条 / 共 26 条', { exact: true }).waitFor()
        await expectAttentionCounts(26, 7)
        await Promise.all([readPage(20, 0, {}), overdue.click()])
        await pager.getByText('第 1-20 条 / 共 105 条', { exact: true }).waitFor()
        await expectAttentionCounts(26, 7)
        await expectStableControls()

        const rejectRiskRead = (route) => {
          const body = route.request().postDataJSON()
          return body?.method === method
            ? route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: RpcErrorCode.INTERNAL, message: '风险任务暂时无法读取', data: {} } } })
            : route.fallback()
        }
        await page.route('**/rpc/workflow', rejectRiskRead)
        await overdue.click()
        await page.locator('.ant-alert').filter({ hasText: '风险任务加载失败' }).waitFor()
        await expectUnavailableCounts('数量暂不可用')
        await expectStableControls()
        await page.unroute('**/rpc/workflow', rejectRiskRead)
        await Promise.all([
          readPage(20, 0, { attention: 'overdue' }),
          page.getByRole('button', { name: '重新加载', exact: true }).click(),
        ])
        await expectAttentionCounts(26, 7)
        await expectStableControls()

        const desktop = page.viewportSize()
        const narrow = { width: 390, height: 844 }
        await page.setViewportSize(narrow)
        const narrowChips = await expectShortcutSpacing()
        assert.ok(narrowChips.every((chip) => chip.height >= 44), '窄窗快捷按钮保留触控高度')
        const [narrowRail, narrowSearch, narrowFilter] = await Promise.all([
          rail.boundingBox(), searchSlot.boundingBox(), sortFilter.boundingBox(),
        ])
        assert.ok(narrowRail && narrowSearch && narrowFilter && narrowSearch.y >= narrowRail.y + narrowRail.height - 1,
          '窄窗搜索与筛选仍可用，搜索自然换到快捷按钮组下方')
        assert.ok([narrowSearch, narrowFilter].every((box) => box.x >= 0 && box.x + box.width <= narrow.width + 1),
          '窄窗搜索与筛选完整显示在视口内')
        await page.setViewportSize(desktop)
        await expectStableControls()
      }
      if (kind === 'tasks') {
        let failNext = true
        const rejectReadOnce = async (route) => {
          const body = route.request().postDataJSON()
          if (failNext && body?.method === method && body.params?.limit === 50) {
            failNext = false
            return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: RpcErrorCode.INTERNAL, message: '任务列表暂时无法读取', data: {} } } })
          }
          return route.fallback()
        }
        await page.route('**/rpc/workflow', rejectReadOnce)
        await selectSize(50)
        await page.locator('.ant-alert').filter({ hasText: '任务管理加载失败' }).waitFor()
        const retryRead = readPage(50, 0)
        await page.getByRole('button', { name: '重新加载', exact: true }).click()
        await retryRead
        await assertRows(50)
        await page.unroute('**/rpc/workflow', rejectReadOnce)
      }
    },
  }))
  return [...pagination, createShortcutFlowScenario(base, assert)]
}
