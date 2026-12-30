import path from 'node:path'
import { writeFile } from 'node:fs/promises'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { openMobileTaskView } from './mobileTaskNavigation.mjs'
import { progressFixtureData, progressFixtureRow } from './businessProgressFixtures.mjs'

const shortOwner = '小李'
const mediumOwner = '业务核对人欧阳小明'
const longOwner = '华东区域客户资料与包装确认负责人张小明'
const unbrokenOwner = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.repeat(3)
const owners = [shortOwner, mediumOwner, longOwner, unbrokenOwner, '']

export async function assertSeparateCards(cards, assert) {
  const result = await cards.evaluateAll((rows) => rows.map((item, index) => {
    const style = getComputedStyle(item)
    const edge = item.getBoundingClientRect()
    const content = item.querySelector(':scope > .erp-business-card__content').getBoundingClientRect()
    const last = item.querySelector(':scope > .erp-business-card__actions')?.getBoundingClientRect() ?? content
    return {
      compact: item.matches('.mobile-task-list-row') || Boolean(item.querySelector('.mobile-progress-line-identity')),
      insets: [content.top - edge.top - item.clientTop, edge.right - content.right - item.clientLeft,
        edge.bottom - last.bottom - item.clientTop, content.left - edge.left - item.clientLeft],
      bounds: [edge.left, edge.right],
      borders: ['Top', 'Right', 'Bottom', 'Left'].map((side) => parseFloat(style[`border${side}Width`])),
      corners: ['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].map((side) => parseFloat(style[`border${side}Radius`])),
      gap: index ? edge.top - rows[index - 1].getBoundingClientRect().bottom : null,
      overflow: item.scrollWidth - item.clientWidth,
      background: style.backgroundColor,
    }
  }))
  assert.ok(result.length > 0)
  for (const row of result) {
    const vertical = row.compact ? 6 : 8
    assert.deepEqual(row.insets, [vertical, 10, vertical, 10], '卡片外框到正文和末尾操作只留一份内边距')
    assert.ok(row.borders.every((v) => v >= 1) && row.corners.every((v) => v >= 10), JSON.stringify(row))
    assert.ok((row.gap === null || row.gap >= 5) && row.overflow <= 1, JSON.stringify(row))
    assert.notEqual(row.background, 'rgba(0, 0, 0, 0)')
  }
  return result
}

export function createMobileCardFooterScenarios({ base, assert, assertNoHorizontalOverflow, outputDir }) {
  const now = Math.floor(Date.now() / 1000)
  const task = (id, status, extra = {}) => ({
    ...base.workflowTaskFixtures[0],
    id,
    task_code: `TASK-${id}`,
    source_id: id,
    task_name: `核对资料 ${id}`,
    task_status_key: status,
    due_at: now - 60,
    completed_at: status === 'done' ? now : null,
    priority: 3,
    payload: {},
    blocked_reason: '',
    ...extra,
  })
  const fixtures = [
    task(100, 'blocked', { task_name: '订单审批', blocked_reason: '等待客户补充资料。' }),
    task(103, 'blocked', { assignee_id: 8, discovery: { assignee_name: longOwner } }),
    task(101, 'ready', { due_at: null, assignee_id: 9, discovery: { assignee_name: shortOwner } }),
    task(114, 'ready', { assignee_id: 10, discovery: { assignee_name: unbrokenOwner } }),
    task(115, 'blocked', { task_name: '看一下报价', due_at: now - 7 * 24 * 3600 }),
    task(109, 'done', { assignee_id: 9, discovery: { assignee_name: shortOwner } }),
    task(110, 'done', { assignee_id: 8, discovery: { assignee_name: longOwner } }),
  ]
  const activeTasks = fixtures.filter((item) => item.task_status_key !== 'done')
  for (const item of fixtures.filter((row) => row.id === 101 || row.id === 114)) {
    item.task_name = '确认加工回货入库'
    item.source_no = `SC-20261213-${item.id}-LONG-20261213-20261213`
  }
  const historyTasks = fixtures.filter((item) => item.task_status_key === 'done')
  return ['light', 'dark'].map((themeMode) => ({
    ...base,
    name: `mobile-card-footer-${themeMode}`,
    themeMode,
    workflowTaskFixtures: fixtures,
    beforeNavigate: async (page) => {
      await base.beforeNavigate(page)
      await page.route('**/rpc/business', async (route) => {
        const { id, method, params = {} } = route.request().postDataJSON()
        if (method !== 'list_progress') return route.fallback()
        const rows = [0, 3, 4].map((index) => progressFixtureRow(index, params.view || 'orders'))
        rows.forEach((row, index) => Object.assign(row, {
          open_tasks: 1,
          blocked_tasks: index < 2 ? 1 : 0,
          unassigned_tasks: index === 1 ? 0 : 1,
          blocked: index < 2,
          attention_task_id: fixtures[index].id,
          attention_task: fixtures[index].task_name,
          attention_reason: fixtures[index].blocked_reason,
          attention_role: 'boss',
          attention_owner: index === 1 ? longOwner : '',
        }))
        owners.forEach((owner, index) => rows.push({
          ...progressFixtureRow(index + 5, params.view || 'orders'),
          active: true,
          sales_owner: owner,
        }))
        // 先确定场景内的订单集合，再统一筛选、统计和分页。
        const data = progressFixtureData(params, { boardRows: rows })
        await route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: '', data } } })
      })
    },
    verify: async (page) => {
      const footerMeasurements = []
      const verifyFooter = async (root, view, width, id, { singleLine = false, wrapped = false, owner } = {}) => {
        const footer = root.locator('.erp-progress-attention-heading, .mobile-task-list-row__footer')
        const metrics = await footer.evaluate((node) => {
          const rect = node.getBoundingClientRect()
          const groups = [...node.children].map((group) => {
            const box = group.getBoundingClientRect()
            const walker = document.createTreeWalker(group, NodeFilter.SHOW_TEXT)
            const textRects = []
            for (let text = walker.nextNode(); text; text = walker.nextNode()) {
              if (!text.textContent.trim()) continue
              const range = document.createRange()
              range.selectNodeContents(text)
              textRects.push(...range.getClientRects())
            }
            return {
              text: group.textContent,
              left: box.left,
              right: box.right,
              top: box.top,
              bottom: box.bottom,
              overflow: group.scrollWidth - group.clientWidth,
              clipped: group.scrollHeight > group.clientHeight + 1,
              textOutside: textRects.some((r) => r.left < box.left - 1 || r.right > box.right + 1 || r.bottom > box.bottom + 1),
            }
          })
          return { left: rect.left, right: rect.right, width: rect.width, groups }
        })
        assert.equal(metrics.groups.length, 2, `${view}/${id} 普通底栏包含两组信息`)
        const [left, right] = metrics.groups
        const sameRow = right.top < left.bottom - 1
        assert(Math.abs(left.left - metrics.left) <= 1, `${view}/${id} 左组贴齐底栏边界：${JSON.stringify(metrics)}`)
        assert(metrics.groups.every((group) => group.overflow <= 1 && !group.clipped && !group.textOutside), `${view}/${id} 长文本完整且不溢出：${JSON.stringify(metrics)}`)
        if (sameRow) {
          assert(right.left - left.right >= 11.5 && Math.abs(right.right - metrics.right) <= 1, `${view}/${id} 同行两端对齐且至少留 12px`)
        } else {
          assert(right.top - left.bottom >= 3.5, `${view}/${id} 换行后两组不重叠`)
          assert(Math.abs(right.left - metrics.left) <= 1, `${view}/${id} 换行后上下左对齐，不形成斜向排列：${JSON.stringify(metrics)}`)
        }
        if (singleLine) assert(sameRow, `${view}/${id} 空间足够时保持同行：${JSON.stringify(metrics)}`)
        if (wrapped) assert(!sameRow, `${view}/${id} 空间不足时右组整体换行`)
        if (owner) assert(metrics.groups.some((group) => group.text.includes(owner)), `${view}/${id} 姓名完整显示`)
        footerMeasurements.push({ view, themeMode, viewportWidth: width, id, sameRow, ...metrics })
      }
      const verifyCards = async (root, tasks, view, width) => {
        for (const item of tasks) {
          const card = root.locator(`[data-mobile-task-id="${item.id}"]`)
          await card.waitFor()
          if (width === 320 && view === 'todo' && item.id === 101) {
            await assertSeparateCards(root.locator('.mobile-task-list-row:visible'), assert)
            await root.getByText(/暂无可见说明/u).first().waitFor({ timeout: 5000 })
            await root.getByText(/等待客户补充资料/u).first().scrollIntoViewIfNeeded({ timeout: 5000 })
            await page.screenshot({ path: path.join(outputDir, `reason-320-${themeMode}.png`), animations: 'disabled' })
            await root.locator('[data-mobile-task-id="115"]').scrollIntoViewIfNeeded()
            await page.screenshot({ path: path.join(outputDir, `tasks-320-${themeMode}.png`), animations: 'disabled' })
          }
          await verifyFooter(card, view, width, item.id, {
            singleLine: item.id === 101,
            wrapped: item.id === 115 && width <= 393,
            owner: item.discovery?.assignee_name,
          })
          if (view === 'todo' && item.id === 115 && [393, 320].includes(width)) {
            await card.screenshot({ path: path.join(outputDir, `footer-unassigned-${themeMode}-${width}.png`) })
          }
        }
        await assertNoHorizontalOverflow(page, `footer-${view}-${width}`)
      }
      const progress = page.getByTestId('mobile-progress-panel')
      for (const width of [393, 320, 360, 430]) {
        await page.setViewportSize({ width, height: 852 })
        await page.getByTestId('mobile-role-nav-progress').click()
        for (const view of ['订单交付', '生产进度']) {
          await progress.getByRole('tab', { name: view, exact: true }).click()
          const metrics = progress.locator('.mobile-progress-metrics')
          await metrics.first().waitFor()
          const layout = await metrics.evaluateAll((groups) => groups.map((group) => {
            const due = group.querySelector('.erp-progress-due').getBoundingClientRect()
            const delivery = group.querySelector('.erp-progress-delivery').getBoundingClientRect()
            const card = group.closest('article')
            const style = getComputedStyle(card)
            return {
              paired: due.right < delivery.left && Math.abs(due.top + due.bottom - delivery.top - delivery.bottom) <= 2,
              neutral: style.borderLeftColor === style.borderRightColor,
              overflow: group.scrollWidth - group.clientWidth,
              copyHeight: card.querySelector('.erp-business-copy-button').getBoundingClientRect().height,
            }
          }))
          assert(layout.every((row) => row.paired && row.neutral && row.overflow <= 1 && row.copyHeight >= 44), JSON.stringify(layout))
          const entries = progress.locator('button.mobile-progress-task-entry')
          await entries.nth(2).waitFor()
          await assertSeparateCards(progress.locator('.mobile-progress-card:visible'), assert)
          if (width === 320 && view === '订单交付') {
            const blocked = progress.getByRole('group', { name: '进度快捷筛选' }).getByRole('button', { name: /受阻/u })
            await blocked.scrollIntoViewIfNeeded()
            const visible = await blocked.evaluate((button) => {
              const rect = button.getBoundingClientRect()
              const box = button.closest('.mobile-progress-risks').getBoundingClientRect()
              return rect.left >= box.left - 1 && rect.right <= box.right + 1
            })
            assert.ok(visible, '受阻筛选可见且可达')
            const orderCards = progress.locator('.mobile-progress-card:visible')
            const assertCounts = async (total) => {
              const filter = progress.getByRole('button', { name: '仅看任务受阻 2', exact: true })
              await filter.waitFor({ timeout: 5000 })
              await page.waitForFunction((n) => document.querySelectorAll('[data-testid="mobile-progress-panel"] .mobile-progress-card').length === n, total, { timeout: 5000 })
              await waitForFiniteAnimations(page)
              assert.equal(await orderCards.count(), total)
              const hits = orderCards.filter({ has: page.getByText('受阻', { exact: true }) })
              assert.equal(await hits.count(), 2)
              const numbers = await hits.locator('.erp-progress-reference .erp-business-copy-field__text').allTextContents()
              assert.deepEqual(numbers, ['SO-0001', 'SO-0004'])
            }
            await assertCounts(8)
            await page.screenshot({ path: path.join(outputDir, `progress-320-${themeMode}.png`), animations: 'disabled' })
            await blocked.click()
            await assertCounts(2)
            await page.screenshot({ path: path.join(outputDir, `blocked-320-${themeMode}.png`), animations: 'disabled' })
            await blocked.click()
            await assertCounts(8)
            await page.screenshot({ path: path.join(outputDir, `cleared-320-${themeMode}.png`), animations: 'disabled' })
          }
          for (let index = 0; index < 3; index++) {
            await verifyFooter(entries.nth(index), `progress-${view}`, width, index, {
              wrapped: true, owner: index === 1 ? longOwner : undefined,
            })
          }
          const emptyEntries = progress.locator('.mobile-progress-task-entry--empty')
          for (const [index, owner] of owners.entries()) {
            await verifyFooter(emptyEntries.nth(index), `progress-empty-${view}`, width, index, {
              wrapped: true,
              owner: owner || '业务负责人未提供',
            })
          }
          await assertNoHorizontalOverflow(page, `footer-progress-${view}-${width}`)
        }
        await openMobileTaskView(page, '待办')
        await verifyCards(page.getByTestId('mobile-role-task-list'), activeTasks, 'todo', width)
        await openMobileTaskView(page, '已办')
        await verifyCards(page.getByRole('region', { name: '已办任务', exact: true }), historyTasks, 'history', width)
        await openMobileTaskView(page, '风险')
        await page.getByTestId('mobile-role-risk-filter-warning').click()
        await verifyCards(page.getByRole('region', { name: /^(跨岗风险任务|风险任务)$/ }), activeTasks, 'risk', width)
        await page.getByTestId('mobile-role-risk-filter-notice').click()
        await verifyCards(page.getByRole('region', { name: '超时任务', exact: true }), activeTasks.filter((item) => item.due_at), 'overdue', width)
      }
      await writeFile(path.join(outputDir, `footer-geometry-${themeMode}.json`), JSON.stringify(footerMeasurements, null, 2))
    },
  }))
}
