import { cancelMobileListSearch, mobileSearchPage, openMobileListSearch, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'
import path from 'node:path'
import { writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { assertMobileBackToTop } from './mobileBackToTopAssertions.mjs'
import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { pullToRefresh } from './mobileGestureAssertions.mjs'
import {
  assertContentTabAffordance,
  assertSegmentAffordance,
  assertFilterAffordance,
  assertMobileSearchAffordance,
} from './controlAffordanceAssertions.mjs'
import { progressFixtureData } from './businessProgressFixtures.mjs'
import { statisticsFixtureData } from './businessStatisticsFixtures.mjs'
import { dateFilterButton, openDateFilter } from './dateFilterActions.mjs'
import { chooseSelectOption } from './selectControlActions.mjs'
import { assertMobileFilterOutsideDismissal } from './mobileFilterPopoverAssertions.mjs'
import { createMobileFilterScrollScenarios } from './mobileFilterScrollScenarios.mjs'
import { assertMobileFilterClearControl } from './mobileFilterConsistencyAssertions.mjs'
import { createMobileTaskBlockerScenarios } from './mobileTaskBlockerScenarios.mjs'
import { createMobileCardFooterScenarios } from './mobileCardFooterScenarios.mjs'
import { assertTaskCopy } from './taskCopyAssertions.mjs'

async function assertMobileDetailSurface(root, assert) {
  await root.page().locator('.mobile-task-flow-header:visible .mobile-task-flow-back').click({ trial: true })
  const geometry = await root.evaluate((node) => {
    const header = (node.closest('.mobile-task-step-panels') || node).querySelector('.mobile-task-flow-header')
    const main = node.querySelector('.mobile-detail-content')
    const footer = node.querySelector('.mobile-role-action-bar')
    const title = header?.querySelector('h1')
    const box = (element) => {
      const rect = element?.getBoundingClientRect()
      return rect
        ? {
            top: rect.top,
            bottom: rect.bottom,
            left: rect.left,
            width: rect.width,
          }
        : null
    }
    return {
      progress: node.matches('.erp-progress-drawer--mobile'),
      taskFlow: node.matches('.mobile-role-tasks-page--detail'),
      taskInfo: node.matches('.mobile-role-tasks-page--task-info'),
      header: box(header),
      main: box(main),
      footer: box(footer),
      padding: main ? getComputedStyle(main).paddingLeft : '',
      titleSize: title ? getComputedStyle(title).fontSize : '',
      overflow: main ? main.scrollWidth - main.clientWidth : 0,
      height: window.innerHeight,
      smallTargets: [
        ...header.querySelectorAll('.mobile-task-flow-back'),
        ...node.querySelectorAll('.mobile-role-action-bar button'),
      ]
        .filter((button) => button.getBoundingClientRect().height < 44)
        .map((button) => button.textContent),
    }
  })
  assert.equal(geometry.padding, geometry.progress ? '0px' : geometry.taskFlow && !geometry.taskInfo ? '16px' : '12px')
  assert.equal(geometry.titleSize, '18px')
  assert(Math.abs(geometry.header.left) <= 1)
  assert(geometry.main.top >= geometry.header.bottom - 1)
  if (geometry.footer) {
    assert(geometry.main.bottom <= geometry.footer.top + 1)
    assert(geometry.footer.bottom <= geometry.height + 1)
  }
  assert(geometry.overflow <= 1)
  assert.deepEqual(geometry.smallTargets, [])
  return geometry
}

async function verifyMobilePrimaryTabGeometry(page, assert, outputDir, theme) {
  const progressSelector = '.mobile-progress-view-switch'
  const taskSelector = '.mobile-workspace-task-views .erp-sliding-tab-list'
  const measurements = []
  const read = (selector) => page.locator(selector).evaluate((root) => {
    const box = root.getBoundingClientRect()
    const page = root.closest('.mobile-role-tasks-page').getBoundingClientRect()
    const group = root
    const indicator = getComputedStyle(group, '::before')
    const labels = [...root.querySelectorAll('[role="tab"]')]
    return {
      height: box.height,
      top: box.top - page.top,
      left: box.left - page.left,
      indicatorBottom: group.getBoundingClientRect().top - box.top + new DOMMatrixReadOnly(indicator.transform).m42 + parseFloat(indicator.height),
      labels: labels.map((node) => {
        const style = getComputedStyle(node)
        const range = document.createRange()
        range.selectNodeContents(node)
        const text = range.getBoundingClientRect()
        return { height: node.getBoundingClientRect().height, center: (text.top + text.bottom) / 2 - box.top, font: style.fontSize, lineHeight: style.lineHeight }
      }),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  const equal = (actual, expected, state) => {
    for (const field of ['height', 'top', 'left', 'indicatorBottom']) {
      assert(Math.abs(actual[field] - expected[field]) <= 0.5, `${state} ${field}: ${JSON.stringify({ actual, expected })}`)
    }
    for (const label of actual.labels) {
      assert(label.height >= 44)
      assert(Math.abs(label.center - expected.labels[0].center) <= 0.5, `${state} 文字基线对齐`)
      assert.equal(label.font, expected.labels[0].font)
      assert.equal(label.lineHeight, expected.labels[0].lineHeight)
    }
    assert(actual.overflow <= 1, `${state} 页面不横向溢出`)
  }
  for (const width of [320, 350, 351, 390, 430]) {
    await page.setViewportSize({ width, height: 844 })
    await page.getByTestId('mobile-role-nav-progress').click()
    const progress = page.locator(progressSelector)
    await progress.waitFor()
    await progress.getByText('订单交付', { exact: true }).click()
    await progress.getByRole('tab', { name: '订单交付', exact: true, selected: true }).waitFor()
    await assertContentTabAffordance(progress)
    const expected = await read(progressSelector)
    assert.equal(expected.height, 46, '内容页签保留紧凑高度与 44px 触区')
    assert.equal(expected.top, 2)
    await progress.getByText('生产执行', { exact: true }).click()
    await progress.getByRole('tab', { name: '生产执行', exact: true, selected: true }).waitFor()
    equal(await read(progressSelector), expected, `${width} 生产执行`)
    if (width === 390) await page.screenshot({ path: path.join(outputDir, `primary-tabs-progress-${theme}.png`), clip: { x: 0, y: 0, width, height: 172 } })
    await page.getByTestId('mobile-role-nav-tasks').click()
    const tasks = page.locator(taskSelector)
    for (const state of ['待办', '已办']) {
      await tasks.getByText(state, { exact: true }).click()
      await tasks.getByRole('tab', { name: state, selected: true }).waitFor()
      await assertContentTabAffordance(tasks)
      const actual = await read(taskSelector)
      equal(actual, expected, `${width} ${state}`)
      measurements.push({ width, state, ...actual })
      if (state === '待办' && width === 390) await page.screenshot({ path: path.join(outputDir, `primary-tabs-tasks-${theme}.png`), clip: { x: 0, y: 0, width, height: 172 } })
    }
    assert.equal(await page.getByRole('button', { name: '查流程与异常', exact: true }).count(), 0)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await verifyMobileNavigationMotion(page, assert, taskSelector, 1)
  await verifyMobileNavigationMotion(page, assert, taskSelector, 0, true)
  await page.getByTestId('mobile-role-nav-progress').click()
  await verifyMobileNavigationMotion(page, assert, progressSelector, 0)
  await verifyMobileNavigationMotion(page, assert, progressSelector, 1, true)
  await writeFile(path.join(outputDir, `primary-tab-geometry-${theme}.json`), JSON.stringify(measurements, null, 2))
}

export function createMobileProgressScenarios({
  assert,
  assertNoHorizontalOverflow,
  customerRuntimeEffectiveSession,
  outputDir,
}) {
  const scenarios = [
    ['boss', false], ['pmc', false], ['warehouse', false], ['boss', true],
    ['boss', false, true], ['pmc', false, true],
  ].map(([role, deliveryOnly, continuationOnly]) => {
    let fail = false
    let failDetail = false
    let longDetail = false
    let failRecent = false
    let sparseDetail = false
    let failLinkedTask = false
    let hideTaskAccess = false
    let failureCode = RpcErrorCode.INTERNAL
    let heldListResponse = null
    const calls = []
    const workflowCalls = []
    const imageCalls = []
    const allowed = role !== 'warehouse'
    const permissions = [
      `mobile.${role}.access`,
      'workflow.task.read',
      ...(role === 'boss'
        ? ['workflow.task.update', 'workflow.task.complete']
        : []),
      ...(allowed
        ? [
            'erp.business_dashboard.read',
            'sales_order.read',
            'sales_order_item.read',
            'pmc.plan.read',
            'production.wip.read',
            'product.read',
          ]
        : []),
    ]
    return {
      name: deliveryOnly ? 'mobile-delivery-board' : `mobile-progress-${role}${continuationOnly ? '-continuation' : ''}`,
      path: `/m/${role}/tasks`,
      auth: 'admin',
      customerKey: 'yoyoosun',
      hasTouch: true,
      themeMode: role === 'pmc' ? 'dark' : 'light',
      viewport: { width: role === 'warehouse' ? 360 : 390, height: 844 },
      deviceScaleFactor: 3,
      adminProfile: {
        username: `mobile-progress-${role}`,
        is_super_admin: false,
        roles: [{ role_key: role }],
        permissions,
        menus: [],
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: permissions,
        pages: [...new Set([...(customerRuntimeEffectiveSession.pages||[]).filter(key=>key !== 'business-dashboard'),'task-board',...(allowed ? ['business-dashboard'] : [])])],
        workflow_visible_owner_role_keys_by_capability: {
          'workflow.task.read': [role],
          ...(role === 'boss'
            ? {
                'workflow.task.update': [role],
                'workflow.task.complete': [role],
              }
            : {}),
        },
      },
      workflowTaskFixtures: [
        {
          id: 100,
          version: 1,
          task_code: 'TASK-0100',
          task_name: '确认面料交期',
          task_group: 'material_check',
          owner_role_key: role,
          task_status_key: 'blocked',
          source_type: 'sales_order',
          source_id: 1,
          source_no: 'SO-0001',
          created_at: 1788840000,
          payload: {},
          block_reason: '面料交期尚未确认',
        },
        {
          id: 101,
          version: 1,
          task_code: 'TASK-0101',
          task_name: '核对交付资料',
          task_group: 'business_followup',
          owner_role_key: role,
          assignee_user_id: 1,
          assignee_name: '模拟经办人',
          task_status_key: 'ready',
          source_type: role === 'pmc' ? 'production_order' : 'sales_order',
          source_id: 2,
          source_no: role === 'pmc' ? 'MO-0002' : 'SO-0002',
          created_at: 1788840000,
          payload: {},
        },
      ],
      beforeNavigate: async (page) => {
        page.on('pageerror', (error) =>
          console.error('mobile-progress runtime error:', error.message)
        )
        calls.length = 0
        workflowCalls.length = 0
        imageCalls.length = 0
        fail = false
        failDetail = false
        longDetail = false
        failRecent = false
        sparseDetail = false
        failLinkedTask = false
        hideTaskAccess = false
        failureCode = RpcErrorCode.INTERNAL
        heldListResponse = null
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          workflowCalls.push({ method, params })
          if (
            method === 'get_task' &&
            params.task_id === 101 &&
            failLinkedTask
          ) {
            return route.fulfill({
              json: {
                jsonrpc: '2.0',
                id,
                result: { code: RpcErrorCode.INTERNAL, message: '读取失败' },
              },
            })
          }
          if (method !== 'list_task_events' || !failRecent) {
            return route.fallback()
          }
          return route.fulfill({
            json: {
              jsonrpc: '2.0',
              id,
              result: { code: RpcErrorCode.INTERNAL, message: '读取失败' },
            },
          })
        })
        const productImage = await page.evaluate(() => {
          const canvas = document.createElement('canvas')
          canvas.width = 128
          canvas.height = 128
          const context = canvas.getContext('2d')
          context.fillStyle = '#e7f0eb'
          context.fillRect(0, 0, 128, 128)
          context.fillStyle = '#829e8c'
          for (const [x, y, radius] of [
            [38, 36, 22],
            [90, 36, 22],
            [64, 67, 43],
            [64, 111, 29],
          ]) {
            context.beginPath()
            context.arc(x, y, radius, 0, Math.PI * 2)
            context.fill()
          }
          return canvas.toDataURL('image/png').split(',')[1]
        })
        await page.route('**/rpc/attachment', async (route) => {
          const body = route.request().postDataJSON() || {}
          const { id = 'mobile-progress-image', method, params = {} } = body
          if (
            !['list_product_image_references', 'download_attachment'].includes(
              method
            )
          ) {
            return route.fallback()
          }
          imageCalls.push({ method, params })
          const data =
            method === 'list_product_image_references'
              ? {
                  images: (params.product_ids || []).map((productID) => ({
                    product_id: productID,
                    image_attachment_id: 880000 + productID,
                  })),
                }
              : {
                  attachment: {
                    id: Number(params.id),
                    owner_type: 'product',
                    owner_id: Number(params.id) - 880000,
                    mime_type: 'image/png',
                    content_base64: productImage,
                  },
                }
          await route.fulfill({
            json: {
              jsonrpc: '2.0',
              id,
              result: { code: 0, message: '', data },
            },
          })
        })
        await page.route('**/rpc/business', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method === 'list_progress_tasks' && longDetail && params.offset === 20) {
            calls.push({ method, params })
            const sample = progressFixtureData(params, { detail: true }).sections.tasks[0]
            return route.fulfill({ json: { jsonrpc: '2.0',
id,
result: { code: 0,
data: {
              total: 21, rows: [{ ...sample, id: 101, number: 'TASK-NEXT-101', label: '核对交付资料' }],
            } } } })
          }
          if(method==='list_progress_tasks'){
            const records=progressFixtureData(params,{detail:true}).sections.tasks
            return route.fulfill({json:{jsonrpc:'2.0',id,result:{code:0,data:{rows:records.slice(params.offset,params.offset+params.limit),total:records.length}}}})
          }
          if (!['list_progress', 'get_progress'].includes(method)) {
            return route.fallback()
          }
          calls.push({ method, params })
          if (method === 'list_progress' && heldListResponse) {
            const pending = heldListResponse
            heldListResponse = null
            await pending
          }
          if (params.keyword === '迟到响应') await delay(500)
          const data = progressFixtureData(params, {
            detail: method === 'get_progress',
          })
          if (deliveryOnly && method === 'get_progress') data.sections.lines[0].id = 101
          data.access.tasks = !hideTaskAccess
          for (const row of method === 'get_progress'
            ? [data.row]
            : data.rows) {
            if (row.id === 5) Object.assign(row, { customer: '', product: '', sales_owner: '' })
            if (row.id === 2) {
              Object.assign(row, {
                open_tasks: 1,
                attention_task_id: 101,
                attention_task: '核对交付资料',
                attention_role: role,
                attention_owner: '模拟经办人',
              })
            }
            if (row.id === 4) {
              Object.assign(row, {
                open_tasks: 3,
                attention_task_id: 100,
                attention_task:
                  '确认长名称面料及包装资料的多岗位协同交接与责任归属'.repeat(
                    3
                  ),
                attention_role: 'purchase',
                attention_owner: '模拟跨区域采购负责人',
              })
            }
          }
          if (method === 'get_progress' && longDetail) {
            Object.assign(data.row, {
              product:
                '模拟长名称产品：可拆洗服装与展示底座的周年庆联名毛绒公仔'.repeat(
                  3
                ),
              customer: '模拟客户采购中心与跨区域产品确认负责人',
              attention_reason:
                '模拟异常说明：交期和包装资料仍待责任岗位确认。'.repeat(5),
              product_count: 3,
              ordered_quantity: null,
              shipped_quantity: null,
              completed_quantity: null,
              delivery_known: false,
              unit: '',
            })
          }
          if (method === 'get_progress' && longDetail) {
            const record = data.sections.production[0]
            data.sections.production = Array.from({ length: 12 }, (_, index) => ({ ...record, id: 100 + index, number: `MO-LONG-${index + 1}` }))
            const firstTask = data.sections.tasks[0]
            data.sections.tasks = [firstTask, ...Array.from({ length: 19 }, (_, i) => ({ ...firstTask, id: 210 + i, label: `查看 ${i + 1} 批确认记录`, number: `TASK-BATCH-${i + 1}`, note: '' }))]
            firstTask.note = '这是一条用于验证任务阅读位置的模拟说明。'.repeat(80)
            data.task_total = 21
            data.has_more.tasks = true
          }
          if (method === 'get_progress' && sparseDetail) {
            data.sections.production = []
            data.sections.batches = []
            data.sections.materials = []
            data.sections.tasks = []
            data.task_total = 0
          }
          return route.fulfill({
            contentType: 'application/json',
            body: JSON.stringify({
              jsonrpc: '2.0',
              id,
              result:
                fail || (failDetail && method === 'get_progress')
                  ? { code: failureCode, message: '查询失败' }
                  : {
                      code: 0,
                      data,
                    },
            }),
          })
        })
      },
      verify: async (page) => {
        const nav = page.getByTestId('mobile-role-bottom-nav')
        await nav.waitFor({ timeout: 10000 }).catch(async (error) => {
          console.error(await page.locator('body').innerText())
          throw error
        })
        assert.deepEqual(
          await nav
            .getByRole('tab')
            .evaluateAll((items) =>
              items.map(
                (item) => item.getAttribute('aria-label')?.split('，')[0]
              )
            ),
          allowed ? ['进度', '工作台', '任务管理', '我的'] : ['工作台', '任务管理', '我的']
        )
        if (!allowed) {
          assert.equal(calls.length, 0)
          assert.equal(imageCalls.length, 0)
          const summary = page.getByTestId('mobile-task-list-toolbar').getByRole('button', { name: '按单据汇总', exact: true })
          assert.equal(await summary.count(), 0)
          assert.equal(await page.getByRole('tab', { name: '经营统计', exact: true }).count(), 0)
          await page.getByTestId('mobile-role-nav-tasks').click()
          await page
            .getByLabel('任务状态', { exact: true })
            .getByText('已办', { exact: true })
            .click()
          await page.getByRole('region', { name: '已办任务', exact: true }).waitFor()
          await page
            .getByLabel('任务状态', { exact: true })
            .getByText('待办', { exact: true })
            .click()
          await openMobileTaskView(page, '风险')
          await page.getByTestId('mobile-role-nav-tasks').click()
          await assertNoHorizontalOverflow(page, 'three-tabs')
          await page.screenshot({
            path: path.join(outputDir, 'mobile-progress-three-tabs.png'),
          })
          return
        }
        const panel = page.getByTestId('mobile-progress-panel')
        const searchPage = mobileSearchPage(page)
        const searchInput = searchPage.getByLabel('搜索进度')
        const prefix = role === 'pmc' ? 'MO' : 'SO'
        assert.equal(await panel.getByRole('button', { name: '按单据汇总', exact: true }).count(), 0)
        await panel.getByRole('tab', { name: role === 'pmc' ? '生产执行' : '订单交付', exact: true }).click()
        await panel
          .getByRole('button', {
            name: `查看 ${prefix}-0001 进度`,
            exact: true,
          })
          .waitFor()
        assert.equal(
          calls[0].params.view,
          role === 'pmc' ? 'production' : 'orders'
        )
        if (continuationOnly) {
          const scroll = panel.locator('.mobile-progress-scroll')
          const cards = panel.locator('.mobile-progress-card')
          const tail = panel.locator('.erp-mobile-list-continuation')
          const offsets = () => calls.filter(({ method, params }) => method === 'list_progress' && params.view === (role === 'pmc' ? 'production' : 'orders')).map(({ params }) => params.offset || 0)
          assert.equal(await cards.count(), 20)
          const more = tail.getByRole('button', { name: /^再显示/u })
          const before = offsets()
          await more.scrollIntoViewIfNeeded()
          await page.waitForTimeout(250)
          assert.deepEqual(offsets(), before, '滚到底时保留已读范围')
          fail = true
          await more.click()
          const failure = tail.getByRole('alert')
          await failure.getByText('继续加载失败', { exact: true }).waitFor()
          assert.match(await failure.getAttribute('class'), /\bant-alert-error\b/u)
          assert.equal(await cards.count(), 20)
          assert.deepEqual(offsets(), [...before, 20])
          fail = false
          const retry = tail.getByRole('button', { name: '重试', exact: true })
          await retry.scrollIntoViewIfNeeded()
          const retryTop = await scroll.evaluate((node) => node.scrollTop)
          await retry.click()
          const last = panel.getByRole('button', { name: `查看 ${prefix}-0025 进度`, exact: true })
          await last.waitFor()
          assert.deepEqual(offsets(), [...before, 20, 20], '重试同一批次')
          assert.equal(await cards.count(), 24)
          assert(Math.abs(await scroll.evaluate((node) => node.scrollTop) - retryTop) <= 1)
          const card = cards.filter({ has: page.getByRole('button', { name: `查看 ${prefix}-0025 进度`, exact: true }) })
          const identity = card.locator('.erp-progress-identity strong').first()
          await identity.scrollIntoViewIfNeeded()
          const savedTop = await scroll.evaluate((node) => node.scrollTop)
          await clickTaskCardContent(card, identity)
          const drawer = page.locator('.erp-progress-drawer--mobile')
          await drawer.locator('.mobile-task-flow-header').getByRole('button', { name: '返回进度看板', exact: true }).click()
          await drawer.waitFor({ state: 'hidden' })
          assert.equal(await cards.count(), 24)
          assert(Math.abs(await scroll.evaluate((node) => node.scrollTop) - savedTop) <= 1, '返回到续读位置')
          return
        }
        if (deliveryOnly) {
          const switcher = panel.locator('[aria-label="交付查看方式"]')
          await switcher.getByText('产品明细', { exact: true }).click()
          const line = panel.locator('.mobile-progress-card').first()
          const openLine = line.getByRole('button', { name: /SO-0001.*第 1 行进度/u })
          await openLine.waitFor()
          assert.match(await line.textContent(), /剩余待交.*72 只/u)
          const copy = line.getByRole('button', { name: '复制订单号', exact: true })
          const { width, height } = await copy.boundingBox()
          assert(width >= 44 && height >= 44, '手机行内复制按钮至少有 44px 触区')
          await assertTaskCopy(page, copy, 'SO-0001')
          await page.getByRole('button', { name: '关闭「订单号已复制」提示', exact: true }).click()
          await assertTaskCopy(page, line.getByRole('button', { name: '复制客户款号', exact: true }), 'STYLE-0001')
          await page.getByRole('button', { name: '关闭「客户款号已复制」提示', exact: true }).click()
          assert.equal(await page.locator('.erp-progress-drawer--mobile').count(), 0)
          assert(calls.some(({ params }) => params.display === 'lines'))
          await line.getByRole('button', { name: /查看.+大图/u }).click()
          await page.getByRole('button', { name: '关闭图片预览', exact: true }).click()
          await openLine.click()
          const drawer = page.locator('.erp-progress-drawer--mobile')
          await drawer.locator('[data-progress-line-selected]').waitFor()
          assert.equal(calls.findLast(({ method }) => method === 'get_progress').params.id, 1)
          await drawer.getByLabel('返回进度看板', { exact: true }).click()
          await openLine.waitFor()
          await assertNoHorizontalOverflow(page, 'mobile-delivery-board')
          await page.screenshot({ path: path.join(outputDir, 'mobile-delivery-board.png') })
          await switcher.getByText('整单', { exact: true }).click()
          await panel.getByRole('button', { name: '查看 SO-0001 进度', exact: true }).waitFor()
          return
        }
        const firstCardImage = panel.locator('.mobile-progress-card').first().locator('.erp-product-identity img')
        const missing = panel.locator('.mobile-progress-card').filter({ hasText: `${prefix}-0005` })
        for (const label of ['产品名称未填写', '未定交期', '业务负责人未提供']) await missing.getByText(label, { exact: true }).waitFor()
        assert.match(await missing.locator('.erp-progress-customer').innerText(), /^客户未填写/u)
        await firstCardImage.waitFor()
        await page.waitForFunction(() => {
          const image = document.querySelector('.mobile-progress-card .erp-product-identity img')
          return image?.complete && image.naturalWidth > 0
        })
        assert(imageCalls.some(({ method, params }) => method === 'list_product_image_references' && params.product_ids?.includes(7)), '默认进度列表读取实际产品图片，不依赖搜索命中')
        assert.equal(await panel.locator('.erp-business-image-thumbnail__zoom').count(), 0, '缩略图不覆盖放大镜角标')
        const listImageButton = panel.locator('.mobile-progress-card').first().getByRole('button', { name: /查看.+大图/ })
        await listImageButton.click()
        await page.getByRole('button', { name: '关闭图片预览', exact: true }).waitFor()
        assert.equal(await page.locator('.erp-progress-drawer--mobile').count(), 0, '点图只打开图片，不同时打开进度详情')
        await page.keyboard.press('Escape')
        await page.getByRole('button', { name: '关闭图片预览', exact: true }).waitFor({ state: 'hidden' })
        await panel.locator('.mobile-progress-card').nth(2).getByText('云朵小熊 等 3 项', { exact: true }).waitFor()
        const cardGeometry = await panel.locator('.mobile-progress-card').evaluateAll((cards) => cards.slice(0, 3).map((card) => {
          const delivery = card.querySelector('.erp-progress-delivery')
          const footer = card.querySelector('.mobile-progress-task-entry').getBoundingClientRect()
          const identity = card.querySelector('.mobile-progress-card-identity').getBoundingClientRect()
          const action = delivery.querySelector('button')?.getBoundingClientRect()
          const walker = document.createTreeWalker(delivery, NodeFilter.SHOW_TEXT)
          const textBottoms = []
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.textContent.trim()) continue
            const range = document.createRange()
            range.selectNodeContents(node)
            textBottoms.push(range.getBoundingClientRect().bottom)
          }
          return {
            height: card.getBoundingClientRect().height,
            main: card.querySelector('.mobile-progress-card-main').getBoundingClientRect().height,
            reason: card.querySelector('.erp-task-reason')?.getBoundingClientRect().height || 0,
            taskHeading: card.querySelector('.erp-progress-attention-heading')?.getBoundingClientRect().height || 0,
            imageSize: card.querySelector('.erp-business-image-thumbnail').getBoundingClientRect().width,
            deliveryGap: footer.top - delivery.getBoundingClientRect().bottom,
            textGap: footer.top - Math.max(...textBottoms),
            touchHeight: action?.height ?? null,
            touchOverlapsAdjacent: action ? action.top < identity.bottom - 0.5 || action.bottom > footer.top + 0.5 : false,
            overflow: card.scrollWidth - card.clientWidth,
          }
        }))
        assert(cardGeometry[1].height < 210 && cardGeometry.every((card) => card.overflow <= 1), JSON.stringify(cardGeometry))
        assert(cardGeometry.every((card) => card.imageSize === 64 && card.deliveryGap >= 0 && card.deliveryGap <= 4.5), `图片可辨认，出货进度后不叠加空白：${JSON.stringify(cardGeometry)}`)
        assert(cardGeometry.every((card) => card.textGap >= 6 && card.textGap <= 16.5), `按文字到分隔线核验数量行留白：${JSON.stringify(cardGeometry)}`)
        assert(cardGeometry.every((card) => (card.touchHeight === null || card.touchHeight >= 44) && !card.touchOverlapsAdjacent), `紧凑数量行保留独立且不侵入相邻区域的触区：${JSON.stringify(cardGeometry)}`)
        await writeFile(path.join(outputDir, `progress-quantity-spacing-${role}.json`), JSON.stringify(cardGeometry, null, 2))
        assert(Math.max(...cardGeometry.map((card) => card.main)) - Math.min(...cardGeometry.map((card) => card.main)) <= 1, `进度身份和数量分区应对齐：${JSON.stringify(cardGeometry)}`)
        assert(cardGeometry[0].height <= cardGeometry[1].height + cardGeometry[0].reason + Math.max(0, cardGeometry[0].taskHeading - cardGeometry[1].taskHeading) + 4, `受阻原因和长责任摘要按内容撑高，不额外保留空白：${JSON.stringify(cardGeometry)}`)
        await assertNoHorizontalOverflow(page, role)
        await assertContentTabAffordance(panel.locator('.mobile-progress-view-switch'))
        await assertFilterAffordance(
          panel.locator('.mobile-progress-risks button'),
          34
        )
        const controlMetrics = await panel.evaluate((root) => {
          const read = (element, pseudo) => {
            const style = getComputedStyle(element, pseudo)
            const box = element.getBoundingClientRect()
            return {
              text: element.textContent,
              background: style.backgroundColor,
              border: style.borderColor,
              borderWidth: style.borderWidth,
              color: style.color,
              shadow: style.boxShadow,
              width: box.width,
              height: box.height,
              scrollWidth: element.scrollWidth,
              clientWidth: element.clientWidth,
            }
          }
          const segment = root.querySelector('.mobile-progress-view-switch')
          return {
            segment: read(segment),
            indicator: read(
              segment,
              '::before'
            ),
            items: [...segment.querySelectorAll('[role="tab"]')].map(
              (item) => read(item)
            ),
            chips: [
              ...root.querySelectorAll('.mobile-progress-risks button'),
            ].map((item) => read(item)),
          }
        })
        await writeFile(
          path.join(outputDir, `mobile-progress-${role}-controls.json`),
          JSON.stringify(controlMetrics, null, 2)
        )
        const navBounds = await nav.boundingBox()
        assert(navBounds.y + navBounds.height <= 844)
        const smallTargets = await panel
          .locator('button')
          .evaluateAll((nodes) =>
            nodes
              .filter(
                (node) =>
                  node.offsetParent &&
                  getComputedStyle(node).visibility !== 'hidden' &&
                  node.getBoundingClientRect().height <
                    (node.matches('.erp-filter-chip') ? 34 : 42)
              )
              .map((node) => node.textContent)
          )
        assert.deepEqual(smallTargets, [])
        await page.screenshot({
          path: path.join(outputDir, `mobile-progress-${role}-overview.png`),
        })
        assert(await assertMobileBackToTop(page, panel.locator('.mobile-progress-scroll')), '长进度列表支持回到顶部')
        const taskEntries = panel.locator('.mobile-progress-task-entry')
        assert.equal(
          await taskEntries.nth(0).locator('strong').textContent(),
          '确认面料交期'
        )
        assert.equal(await taskEntries.nth(0).locator('.erp-task-blocked-tag').innerText(), '受阻')
        assert(
          (await taskEntries.nth(0).innerText()).includes(
            '采购 · 办理人未提供 · 共 2 项待办'
          )
        )
        assert.equal(
          await taskEntries.nth(1).locator('strong').textContent(),
          '核对交付资料'
        )
        assert((await taskEntries.nth(1).innerText()).includes('模拟经办人'))
        const emptyEntry = taskEntries.nth(2)
        assert((await emptyEntry.textContent()).includes('暂无可见待办'))
        assert.equal(await emptyEntry.evaluate((node) => node.tagName), 'DIV')
        assert.equal(await emptyEntry.locator('button, .anticon').count(), 0)

        const longTaskEntry = taskEntries.nth(3)
        for (const width of [320, 430]) {
          await page.setViewportSize({ width, height: 844 })
          await longTaskEntry.scrollIntoViewIfNeeded()
          const geometry = await longTaskEntry.evaluate((node) => {
            const arrow = node.querySelector('.anticon')
            const box = node.getBoundingClientRect()
            const arrowBox = arrow.getBoundingClientRect()
            return {
              height: box.height,
              overflow: node.scrollWidth - node.clientWidth,
              arrowWidth: arrowBox.width,
              right: box.right - arrowBox.right,
            }
          })
          assert(
            geometry.height >= 44 &&
              geometry.overflow <= 1 &&
              geometry.arrowWidth > 0 &&
              geometry.right >= -1,
            JSON.stringify(geometry)
          )
          await assertNoHorizontalOverflow(page, `${role}-task-entry-${width}`)
          await page.screenshot({
            path: path.join(
              outputDir,
              `mobile-progress-${role}-long-task-${width}.png`
            ),
          })
        }
        await page.setViewportSize({ width: 390, height: 844 })
        const singleEntry = panel.getByRole('button', {
          name: `查看 ${prefix}-0002 的任务：核对交付资料`,
          exact: true,
        })
        await singleEntry.waitFor()
        await singleEntry.scrollIntoViewIfNeeded()
        const beforeDirect = await panel.evaluate((node) => ({
          query: window.history.state.mobileProgress.query,
          scrollTop: node.querySelector('.mobile-progress-scroll').scrollTop,
        }))
        const progressDetailCalls = calls.filter(
          ({ method }) => method === 'get_progress'
        ).length
        failLinkedTask = true
        await singleEntry.click()
        const linkedFeedback = page.getByRole('region', {
          name: '关联任务',
          exact: true,
        })
        await linkedFeedback.getByRole('alert').waitFor()
        await linkedFeedback
          .getByRole('button', { name: '返回进度', exact: true })
          .waitFor()
        assert.equal(
          await page.locator('.erp-progress-drawer--mobile').count(),
          0
        )
        assert.equal(
          calls.filter(({ method }) => method === 'get_progress').length,
          progressDetailCalls
        )
        assert(
          workflowCalls.some(
            ({ method, params }) =>
              method === 'get_task' && params.task_id === 101
          )
        )
        failLinkedTask = false
        await linkedFeedback
          .getByRole('button', { name: '重试', exact: true })
          .click()
        const directTask = page.getByTestId('mobile-task-detail-screen')
        await directTask
          .getByRole('heading', { name: '核对交付资料', exact: true })
          .waitFor()
        await page.locator('.mobile-task-flow-header:visible')
          .getByRole('button', { name: '返回进度', exact: true })
          .waitFor()
        if (role === 'pmc') {
          assert.equal(
            await directTask
              .getByRole('button', { name: '选择处理方式', exact: true })
              .count(),
            0
          )
        } else {
          await directTask
            .getByRole('button', { name: '选择处理方式', exact: true })
            .waitFor()
        }
        await page.screenshot({
          path: path.join(outputDir, `mobile-progress-${role}-direct-task.png`),
        })
        await page.locator('.mobile-task-flow-header:visible')
          .getByRole('button', { name: '返回进度', exact: true })
          .click()
        await singleEntry.waitFor()
        await page.waitForFunction((expected) => {
          const scroll = document.querySelector(
            '[data-testid="mobile-progress-panel"] .mobile-progress-scroll'
          )
          return scroll && Math.abs(scroll.scrollTop - expected) <= 1
        }, beforeDirect.scrollTop)
        assert.deepEqual(
          await page.evaluate(() => window.history.state.mobileProgress.query),
          beforeDirect.query
        )
        assert.equal(
          await page.locator('.erp-progress-drawer--mobile').count(),
          0
        )
        assert.equal(await searchPage.isVisible(), false)

        await panel.getByRole('button', { name: /7天内/ }).click()
        await singleEntry.waitFor()
        await singleEntry.click()
        await directTask
          .getByRole('heading', { name: '核对交付资料', exact: true })
          .waitFor()
        if (role === 'boss') {
          await directTask
            .getByRole('button', { name: '选择处理方式', exact: true })
            .click()
          const directAction = page.getByTestId('mobile-task-action-screen')
          await directAction.waitFor()
          await directAction
            .locator('textarea')
            .fill('模拟核验：本单交付资料已经核对完成。')
          const completed = page.waitForResponse(
            (response) =>
              response.url().endsWith('/rpc/workflow') &&
              response.request().postDataJSON().method ===
                'complete_task_action' &&
              response.request().postDataJSON().params.task_id === 101
          )
          await directAction.locator('button[type="submit"]').click()
          assert.equal((await (await completed).json()).result.code, 0)
          const directReceipt = page.getByTestId('mobile-task-receipt-screen')
          await directReceipt.waitFor()
          assert.equal(await directReceipt.getAttribute('data-outcome'), 'confirmed')
          await directReceipt.getByText('模拟核验：本单交付资料已经核对完成。', { exact:true }).first().waitFor()
          await page.screenshot({
            path: path.join(
              outputDir,
              `mobile-progress-${role}-direct-receipt.png`
            ),
          })
          await directReceipt
            .locator('.mobile-role-action-bar')
            .getByRole('button', { name: '返回进度', exact: true })
            .click()
        } else {
          await page.goBack()
        }
        await singleEntry.waitFor()
        assert.equal(
          await page.evaluate(
            () => window.history.state.mobileProgress.query.due_status
          ),
          'due_soon'
        )
        assert.equal(await panel.locator('.mobile-progress-card').count(), 1)
        hideTaskAccess = true
        await pullToRefresh(page, panel.locator('.mobile-progress-scroll'))
        await page.waitForFunction(
          () =>
            document.querySelector('[data-testid="mobile-progress-panel"] .mobile-progress-task-entry')?.textContent.includes('任务无查看权限')
        )
        assert.equal(
          await panel.locator('button.mobile-progress-task-entry').count(),
          0
        )
        hideTaskAccess = false
        await pullToRefresh(page, panel.locator('.mobile-progress-scroll'))
        await singleEntry.waitFor()
        await panel.getByRole('button', { name: /^不限交期/ }).click()
        const firstProgressCard = panel.locator('.mobile-progress-card').filter({
          has: page.getByRole('button', { name: `查看 ${prefix}-0001 进度`, exact: true }),
        })
        const openFirstProgress = async () => {
          const productHeading = firstProgressCard.locator('.erp-progress-identity > strong')
          await productHeading.waitFor()
          await productHeading.scrollIntoViewIfNeeded()
          await clickTaskCardContent(firstProgressCard, productHeading)
        }
        await openFirstProgress()
        const drawer = page.locator('.erp-progress-drawer--mobile')
        const progressDetailURL = page.url()
        await drawer
          .getByRole('heading', { name: `${prefix}-0001`, exact: true })
          .waitFor()
        await page.waitForFunction(() => {
          const header = document.querySelector(
            '.erp-progress-drawer--mobile .mobile-task-flow-header'
          )
          return header && Math.abs(header.getBoundingClientRect().left) <= 1
        })
        await drawer.locator('.erp-progress-overview-product img').first().waitFor()
        await page.waitForFunction(() => document.querySelector('.erp-progress-drawer--mobile .erp-progress-overview-product img')?.naturalWidth > 0)
        assert(imageCalls.some(({ method, params }) => method === 'list_product_image_references' && params.product_ids?.includes(7)))
        const detailGeometry = await assertMobileDetailSurface(drawer, assert)
        if (role !== 'pmc') {
          const concerns = drawer.getByRole('region', { name: '本单卡点' })
          await concerns.getByText('面料交期尚未确认', { exact: true }).waitFor()
          assert.equal(await concerns.locator('.erp-progress-concern-row button, .erp-progress-concern-row a').count(), 0)
          await concerns.getByRole('button', { name: '阶段追踪', exact: true }).tap()
        }
        const stageRegion = drawer.getByRole('region', { name: '阶段进度' })
        assert.equal(
          await stageRegion.locator('[data-progress-stage]').count(),
          role === 'pmc' ? 3 : 5
        )
        const factualStage = role === 'pmc' ? 'production' : 'shipment'
        assert.equal(
          await stageRegion
            .locator(
              `[data-progress-stage="${factualStage}"] [role="progressbar"]`
            )
            .getAttribute('aria-valuenow'),
          role === 'pmc' ? '70' : '50'
        )
        assert.equal(
          await stageRegion
            .locator('[data-progress-stage="quality"] [role="progressbar"]')
            .count(),
          0
        )
        const overviewGeometry = await drawer.evaluate((root) => {
          const nav = root.querySelector('.erp-progress-detail-tabs')
          const scroll = root.querySelector('.erp-progress-detail-scroll')
          const header = root.querySelector('.erp-progress-detail-header')
          const footer = root.querySelector('.mobile-progress-detail-actions')
          return {
            tabs: [...nav.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent),
            facts: root.querySelectorAll('.erp-progress-overview-facts > div').length,
            top: scroll.getBoundingClientRect().top,
            navBottom: nav.getBoundingClientRect().bottom,
            headerBottom: header.getBoundingClientRect().bottom,
            navTop: nav.getBoundingClientRect().top,
            paddingRight: parseFloat(getComputedStyle(scroll).paddingRight),
            footerButtons: [...footer.querySelectorAll('button')].map((button) => ({ text: button.textContent, height: button.getBoundingClientRect().height })),
          }
        })
        assert.deepEqual(overviewGeometry.tabs, ['总览', '产品', '生产', '任务'])
        assert.equal(overviewGeometry.facts, 2)
        assert(overviewGeometry.top >= overviewGeometry.navBottom && overviewGeometry.navTop >= overviewGeometry.headerBottom - 1)
        assert(overviewGeometry.paddingRight >= 24)
        assert.deepEqual(overviewGeometry.footerButtons.map((button) => button.text), ['返回进度看板'])
        assert(overviewGeometry.footerButtons.every((button) => button.height >= 44))
        const metricButton = stageRegion.locator(`[data-progress-stage="${factualStage}"] .erp-progress-metric-trigger`)
        await metricButton.tap()
        await page.locator('.ant-popover:visible .erp-progress-metric-hint').getByText(role === 'pmc' ? '560 / 800 只' : '400 / 800 只', { exact: true }).waitFor()
        await metricButton.press('Escape')
        await page.locator('.ant-popover:visible .erp-progress-metric-hint').waitFor({ state: 'hidden' })
        await page.screenshot({ path: path.join(outputDir, `mobile-progress-${role}-detail.png`) })
        if (role === 'boss') {
          assert.equal(await drawer.getByRole('button', { name: '查看全部关联任务', exact: true }).count(), 0)
          await drawer.getByRole('tab', { name: '任务', exact: true }).tap()
          await drawer.getByRole('tab', { name: '任务', exact: true, selected: true }).waitFor()
          const numberCopy = drawer.locator('.erp-progress-record').filter({ hasText: 'TASK-0100' })
            .getByRole('button', { name: '复制任务编号', exact: true })
          await assertTaskCopy(page, numberCopy, 'TASK-0100')
          const box = await numberCopy.boundingBox()
          assert(box && box.width >= 44 && box.height >= 44, '手机端复制编号有独立触区')
          await drawer.getByRole('tab', { name: '总览', exact: true }).tap()
          assert.equal(await drawer.getByRole('button', { name: '阶段追踪', exact: true }).getAttribute('aria-expanded'), 'true')
        }
        await drawer.getByRole('tab', { name: '产品', exact: true }).click()
        assert.equal(await drawer.locator('.erp-progress-record').count(), 1)
        await drawer.getByRole('tab', { name: '生产', exact: true }).click()
        assert.deepEqual(await drawer.locator('.mobile-progress-detail-group-trigger').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))), ['生产单，1 单', '工序批次，1 批次', '领料，1 项'])
        const groups = drawer.locator('.mobile-progress-detail-group-trigger')
        assert((await groups.evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height))).every((height) => height >= 52))
        await drawer.getByRole('button', { name: '工序批次，1 批次', exact: true }).click()
        assert.equal(await drawer.locator('.mobile-progress-detail-group-trigger[aria-expanded="true"]').count(), 1)
        await drawer.getByRole('button', { name: '领料，1 项', exact: true }).click()
        await drawer.getByText('短毛绒面料', { exact: true }).waitFor()
        await drawer.getByRole('button', { name: '生产单，1 单', exact: true }).click()
        if (role === 'pmc') {
          await drawer.getByRole('tabpanel').getByText('MO-0001', { exact: true }).waitFor()
          assert.equal(await drawer.getByRole('button', { name: /^查看生产单进度 /u }).count(), 0)
        } else {
          await drawer.getByRole('button', { name: '查看生产单进度 MO-0010', exact: true }).waitFor()
        }
        assert.equal(await drawer.getByRole('button', { name: '打开原单', exact: true }).count(), 0)
        assert.equal(await drawer.getByRole('button', { name: '查看 1', exact: true }).count(), 0)
        await drawer.getByRole('tab', { name: '任务', exact: true }).click()
        await drawer.getByRole('tab', { name: '任务', exact: true, selected: true }).waitFor()
        await page.waitForTimeout(350)
        await page.screenshot({
          path: path.join(outputDir, `mobile-progress-${role}-tasks.png`),
        })
        await drawer.getByText('TASK-0100', { exact: true }).waitFor()
        const taskDetailEntry = drawer.getByRole('button', { name: '打开任务详情 TASK-0100', exact: true })
        await taskDetailEntry.waitFor()
        if (role === 'boss') {
          const pendingFilter = drawer.getByRole('button', { name: '待处理', exact: true })
          await pendingFilter.click()
          await taskDetailEntry.click()
          await page.getByTestId('mobile-task-detail-screen').getByRole('heading', { name: '确认面料交期', exact: true }).waitFor()
          await page.locator('.mobile-task-flow-header:visible').getByRole('button', { name: '返回关联任务', exact: true }).click()
          await drawer.getByRole('tab', { name: '任务', exact: true, selected: true }).waitFor()
          assert.equal(await pendingFilter.getAttribute('aria-pressed'), 'true')
          await taskDetailEntry.and(page.locator(':focus')).waitFor()
        }
        assert.equal(page.url(), progressDetailURL)
        await drawer.locator('.mobile-task-flow-header').getByRole('button', { name: '返回进度看板', exact: true }).click()
        await drawer.waitFor({ state: 'hidden' })
        await panel.getByRole('button', { name: `查看 ${prefix}-0001 的关联任务`, exact: true }).click()
        const taskList = page.getByRole('region', { name: '本单关联任务', exact: true })
        await taskList.getByRole('button', { name: '打开任务详情 TASK-0100', exact: true }).click()
        await page.getByTestId('mobile-task-detail-screen').waitFor()
        const taskGeometry = await assertMobileDetailSurface(
          page.getByTestId('mobile-task-detail-screen'),
          assert
        )
        const taskSurface = page.getByTestId('mobile-task-detail-screen')
        await taskSurface
          .getByRole('heading', { name: '确认面料交期', exact: true })
          .waitFor()
        const taskActionAllowed = permissions.includes('workflow.task.update')
        await page.waitForFunction((expectedGrow) => {
          const attachment = document.querySelector('button[data-testid="mobile-task-attachment-action"]')
          return attachment && getComputedStyle(attachment).flexGrow === expectedGrow
        }, taskActionAllowed ? '0' : '1')
        const taskLayout = await taskSurface.evaluate((root) => {
          const hero = root.querySelector('.workflow-task-info-card[aria-label="任务信息"]')
          const attachment = root.querySelector(
            'button[data-testid="mobile-task-attachment-action"]'
          )
          const footer = root.querySelector('.mobile-role-action-bar')
          return {
            heroRows: hero.querySelectorAll('.workflow-task-info-facts > div').length,
            currentSummaryCount: hero.querySelectorAll('.workflow-task-current').length,
            attachmentInHero: hero.contains(attachment),
            attachmentInFooter: Boolean(attachment.closest('.mobile-role-action-bar')),
            heroWidth: hero.getBoundingClientRect().width,
            attachmentWidth: attachment.getBoundingClientRect().width,
            attachmentHeight: attachment.getBoundingClientRect().height,
            footerWidth: footer.clientWidth - parseFloat(getComputedStyle(footer).paddingLeft) - parseFloat(getComputedStyle(footer).paddingRight),
            footerButtons: [...footer.querySelectorAll('button')].map((button) => {
              const box = button.getBoundingClientRect()
              return { text: button.textContent, top: box.top, height: box.height, width: box.width }
            }),
            steps: [
              ...(root.closest('.mobile-task-step-panels') || root).querySelectorAll('.mobile-task-flow-header .mobile-task-flow-step__title'),
            ].map((node) => node.textContent),
          }
        })
        assert.equal(taskLayout.heroRows, 2)
        assert.equal(taskLayout.currentSummaryCount, 1)
        assert.equal(taskLayout.attachmentInHero, false)
        assert.equal(taskLayout.attachmentInFooter, true)
        assert(taskLayout.attachmentHeight >= 44, JSON.stringify(taskLayout))
        assert.equal(taskLayout.footerButtons.length, taskActionAllowed ? 2 : 1)
        if (taskActionAllowed) {
          assert(Math.abs(taskLayout.footerButtons[0].top - taskLayout.footerButtons[1].top) <= 1, JSON.stringify(taskLayout))
          assert(Math.abs(taskLayout.footerButtons[0].height - taskLayout.footerButtons[1].height) <= 1, JSON.stringify(taskLayout))
          assert(taskLayout.attachmentWidth < taskLayout.heroWidth / 2, JSON.stringify(taskLayout))
        } else {
          assert(Math.abs(taskLayout.attachmentWidth - taskLayout.footerWidth) <= 1, JSON.stringify(taskLayout))
        }
        assert.deepEqual(taskLayout.steps, ['任务信息', '任务办理', '结果回执'], '任务详情首屏保留完整三步引导')
        await writeFile(
          path.join(outputDir, `mobile-progress-${role}-detail-geometry.json`),
          JSON.stringify(
            { progress: detailGeometry, task: taskGeometry },
            null,
            2
          )
        )
        await page.screenshot({
          path: path.join(outputDir, `mobile-progress-${role}-task-detail.png`),
        })
        assert.equal(await page.getByTestId('mobile-role-bottom-nav').isVisible(), false)
        await page.locator('.mobile-task-flow-header:visible').getByRole('button', { name: '返回单据任务', exact: true }).click()
        await taskList.getByRole('button', { name: '返回进度看板', exact: true }).click()
        failDetail = true
        await openFirstProgress()
        await drawer.getByRole('alert').waitFor()
        assert.equal(
          await drawer
            .getByRole('button', { name: '查看关联任务', exact: true })
            .count(),
          0
        )
        failDetail = false
        longDetail = true
        failRecent = true
        await drawer.getByRole('button', { name: '重试', exact: true }).click()
        await drawer.getByRole('tab', { name: '总览', exact: true }).click()
        await drawer
          .getByRole('button', { name: '重新读取记录', exact: true })
          .waitFor()
        failRecent = false
        await drawer
          .getByRole('button', { name: '重新读取记录', exact: true })
          .click()
        await drawer
          .getByRole('button', { name: '重新读取记录', exact: true })
          .waitFor({ state: 'hidden' })
        await drawer
          .getByRole('heading', { name: `${prefix}-0001`, exact: true })
          .waitFor()
        for (const width of [320, 430]) {
          await page.setViewportSize({ width, height: 844 })
          await assertMobileDetailSurface(drawer, assert)
          assert.equal(
            await drawer
              .locator(
                '[data-progress-stage="shipment"] [role="progressbar"], [data-progress-stage="production"] [role="progressbar"]'
              )
              .count(),
            0
          )
          await page.screenshot({
            path: path.join(
              outputDir,
              `mobile-progress-${role}-long-detail-${width}.png`
            ),
          })
          await drawer
            .getByRole('tab', { name: '生产', exact: true })
            .click()
          assert(await assertMobileBackToTop(page, drawer.locator('.erp-progress-detail-scroll'), { screenshotPath: path.join(outputDir, `mobile-back-top-${role}-detail-${width}.png`), keyboard: true }), '长进度详情支持回到顶部')
          const contentGeometry = await drawer.locator('.erp-progress-detail-scroll').evaluate((node) => ({ height: node.clientHeight, padding: parseFloat(getComputedStyle(node).paddingRight), overflow: node.scrollWidth - node.clientWidth }))
          assert(contentGeometry.height >= 120 && contentGeometry.padding >= 24 && contentGeometry.overflow <= 1, JSON.stringify(contentGeometry))
          const narrowGroupGeometry = await drawer
            .locator('.mobile-progress-detail-groups')
            .evaluate((root) => {
              const rootRect = root.getBoundingClientRect()
              return {
                overflow: root.scrollWidth - root.clientWidth,
                buttons: [
                  ...root.querySelectorAll(
                    '.mobile-progress-detail-group-trigger'
                  ),
                ].map((button) => {
                  const rect = button.getBoundingClientRect()
                  return {
                    height: rect.height,
                    left: rect.left - rootRect.left,
                    right: rootRect.right - rect.right,
                    width: rect.width,
                  }
                }),
              }
            })
          assert(
            narrowGroupGeometry.overflow <= 1 &&
              narrowGroupGeometry.buttons.every(
                ({ height, left, right, width: buttonWidth }) =>
                  height >= 52 &&
                  left >= -1 &&
                  right >= -1 &&
                  buttonWidth >= width - 64
              ),
            `${width}: ${JSON.stringify(narrowGroupGeometry)}`
          )
          await page.screenshot({
            path: path.join(
              outputDir,
              `mobile-progress-${role}-business-detail-${width}.png`
            ),
          })
          await drawer
            .getByRole('tab', { name: '总览', exact: true })
            .click()
        }
        await page.setViewportSize({ width: 320, height: 568 })
        const shortViewport = await drawer.locator('.erp-progress-detail-scroll').evaluate((node) => ({ height: node.clientHeight, overflow: node.scrollWidth - node.clientWidth }))
        assert(shortViewport.height >= 100 && shortViewport.overflow <= 1, JSON.stringify(shortViewport))
        await page.setViewportSize({ width: 390, height: 844 })
        const taskTab = drawer.getByRole('tab', { name: '任务', exact: true })
        await taskTab.click()
        await drawer.getByRole('button', { name: '全部任务', exact: true }).click()
        await drawer.getByText('TASK-0100', { exact: true }).waitFor()
        const scroll = drawer.locator('.erp-progress-detail-scroll')
        await scroll.getByRole('button', { name: /^再显示/u }).click()
        const nextTask = drawer.getByText('TASK-NEXT-101', { exact: true })
        await nextTask.scrollIntoViewIfNeeded()
        const appendedTop = await scroll.evaluate((node) => node.scrollTop)
        assert(appendedTop > 0)
        await drawer.getByRole('tab', { name: '生产', exact: true }).click()
        await taskTab.click()
        await nextTask.waitFor()
        await page.waitForFunction((top) => Math.abs(document.querySelector('.erp-progress-drawer--mobile .erp-progress-detail-scroll').scrollTop - top) <= 1, appendedTop)
        assert.equal(page.url(), progressDetailURL)

        await drawer
          .getByRole('tab', { name: '生产', exact: true })
          .click()
        await drawer
          .getByRole('tabpanel')
          .waitFor()
        await drawer
          .locator('.mobile-task-flow-header')
          .getByRole('button', { name: '返回进度看板', exact: true })
          .click()
        await drawer.waitFor({ state: 'hidden' })
        longDetail = false
        await panel
          .getByRole('button', {
            name: `查看 ${prefix}-0001 的关联任务`,
            exact: true,
          })
          .click()
        await page.getByRole('region',{name:'本单关联任务'}).getByRole('button',{name:'返回进度看板'}).click()
        await openFirstProgress()
        await drawer.getByRole('tab', { name: '生产', exact: true }).click()
        if (role !== 'pmc') {
          const productionEntry = drawer.getByRole('button', { name: '查看生产单进度 MO-0010', exact: true })
          await productionEntry.click()
          await drawer.getByText('MO-0010', { exact: true }).first().waitFor()
          await drawer.getByText(`来源订单 ${prefix}-0001`, { exact: true }).waitFor()
          assert(
            calls.some(
              ({ method, params }) =>
                method === 'get_progress' &&
                params.view === 'production' &&
                params.id === 10
            )
          )
          await drawer.locator('.mobile-progress-detail-actions').getByRole('button', { name: '返回订单进度', exact: true }).click()
          await productionEntry.waitFor()
          assert(await productionEntry.evaluate((node) => node === document.activeElement))
        }
        await drawer
          .getByRole('button', {
            name: '生产单，1 单',
            exact: true,
          })
          .waitFor()
        assert.equal(
          await drawer
            .getByRole('button', {
              name: '生产单，1 单',
              exact: true,
            })
            .getAttribute('aria-expanded'),
          'true'
        )
        await page.goBack()
        await drawer.waitFor({ state: 'hidden' })
        sparseDetail = true
        await openFirstProgress()
        await drawer
          .getByRole('heading', { name: `${prefix}-0001`, exact: true })
          .waitFor()
        assert.equal(
          await drawer
            .getByRole('button', { name: '查看关联任务', exact: true })
            .count(),
          0
        )
        await drawer
          .getByRole('tab', { name: '生产', exact: true })
          .click()
        assert.deepEqual(
          await drawer
            .locator('.mobile-progress-detail-group-trigger')
            .evaluateAll((buttons) =>
              buttons.map((button) => button.getAttribute('aria-label'))
            ),
          ['生产单，0 单', '工序批次，0 批次', '领料，0 项']
        )
        await drawer
          .locator('.mobile-task-flow-header')
          .getByRole('button', { name: '返回进度看板', exact: true })
          .click()
        await drawer.waitFor({ state: 'hidden' })
        sparseDetail = false
        assert.equal(
          await panel
            .getByRole('button', { name: /^(上一页|下一页)$/u })
            .count(),
          0,
          '移动进度不应暴露桌面分页按钮'
        )
        const listOffsets = () => calls.filter(({ method }) => method === 'list_progress').map(({ params }) => params.offset || 0)
        const previousOffsets = listOffsets()
        fail = true
        await panel.locator('.mobile-progress-scroll').evaluate((node) => {
          node.scrollTop = node.scrollHeight
          node.dispatchEvent(new Event('scroll', { bubbles: true }))
        })
        const continuation = panel.locator('.erp-mobile-list-continuation')
        await continuation.getByRole('button', { name: /^再显示/u }).waitFor()
        await page.waitForTimeout(250)
        assert.deepEqual(listOffsets(), previousOffsets, '滚到页尾保持同一批，等待用户点击')
        assert.equal(await panel.locator('.mobile-progress-card').count(), 20, '滚到页尾保持首批进度卡片')
        await page.screenshot({ path: path.join(outputDir, `mobile-progress-${role}-next-batch.png`), animations: 'disabled' })
        await continuation.getByRole('button', { name: /^再显示/u }).click()
        await panel.getByText('继续加载失败', { exact: true }).waitFor()
        assert.equal(
          await panel.locator('.mobile-progress-card').count(),
          20,
          '追加失败时必须保留已经读取的记录'
        )
        assert.deepEqual(listOffsets(), [...previousOffsets, 20], '一次点击只请求一个批次')
        fail = false
        const retry = continuation.getByRole('button', { name: '重试', exact: true })
        await retry.scrollIntoViewIfNeeded()
        const retryTop = await panel.locator('.mobile-progress-scroll').evaluate((node) => node.scrollTop)
        await retry.click()
        await panel
          .getByRole('button', {
            name: `查看 ${prefix}-0025 进度`,
            exact: true,
          })
          .waitFor()
        assert.deepEqual(listOffsets(), [...previousOffsets, 20, 20], '重试再次读取同一批次')
        assert(Math.abs(await panel.locator('.mobile-progress-scroll').evaluate((node) => node.scrollTop) - retryTop) <= 1)
        assert.equal(
          await panel.locator('.mobile-progress-card').count(),
          24,
          '下一批应追加在原列表后而不是替换首批记录'
        )
        await panel.locator('.mobile-progress-scroll').evaluate((node) => {
          node.scrollTop = node.scrollHeight
        })
        await page.waitForTimeout(120)
        await page.screenshot({
          path: path.join(
            outputDir,
            `mobile-progress-${role}-continuous-list.png`
          ),
        })
        const savedScrollTop = await panel.locator('.mobile-progress-scroll').evaluate((node) => node.scrollTop)
        await submitMobileListSearch(panel, searchInput, '查找目标客户')
        await assertMobileSearchAffordance(searchPage.locator('.erp-mobile-search'))
        await searchPage.getByRole('button', { name: `查看 ${prefix}-0025 进度`, exact: true }).waitFor()
        assert(calls.some(({ params }) => params.keyword === '查找目标客户'))
        assert.equal(await searchPage.locator('.mobile-progress-card').count(), 1)
        await cancelMobileListSearch(panel)
        assert.equal(await panel.locator('.mobile-progress-scroll').evaluate((node) => node.scrollTop), savedScrollTop)
        assert.equal(await panel.locator('.mobile-progress-card').count(), 24)
        await page.getByTestId('mobile-role-nav-tasks').click()
        await page.getByLabel('任务状态', { exact: true }).getByText('已办', { exact: true }).click()
        await page.getByRole('region', { name: '已办任务', exact: true }).waitFor()
        await page.getByTestId('mobile-role-nav-progress').click()
        await panel.getByRole('button', { name: `查看 ${prefix}-0001 进度`, exact: true }).waitFor()
        const filterPanel = page.getByRole('dialog', {
          name: '筛选进度',
          exact: true,
        })
        await openMobileListSearch(panel)
        await searchInput.press('Escape')
        await panel.getByRole('button', { name: '筛选进度', exact: true }).waitFor({ state: 'visible' })
        await assertMobileFilterOutsideDismissal({
          page,
          assert,
          trigger: panel.getByRole('button', {
            name: '筛选进度',
            exact: true,
          }),
          dialog: filterPanel,
        })
        await panel
          .getByRole('button', { name: '筛选进度', exact: true })
          .click()
        await filterPanel.waitFor({ state: 'visible' })
        await page.waitForTimeout(350)
        for (const segment of await filterPanel
          .locator('.erp-sliding-segmented')
          .all()) {
          await assertSegmentAffordance(segment)
        }
        await page.screenshot({
          path: path.join(outputDir, `mobile-progress-${role}-filter.png`),
        })
        assert.equal(
          await filterPanel.locator('select').count(),
          0,
          '进度下拉层的有限互斥条件使用共享分段与筛选按钮'
        )
        assert.equal(
          await filterPanel.locator('.ant-picker, input[type="date"]').count(),
          0,
          '移动进度通过独立日期窗口选择，不使用两个小日期输入框'
        )
        await page.setViewportSize({ width: 320, height: 568 })
        await page.waitForTimeout(200)
        const narrowFilter = await page
          .locator('.mobile-filter-popover')
          .evaluate((node) => {
            const panel = node.querySelector('.mobile-filter-panel')
            const rect = (element) => element.getBoundingClientRect().toJSON()
            return {
              viewportHeight: document.documentElement.clientHeight,
              viewportWidth: document.documentElement.clientWidth,
              scrollWidth: document.documentElement.scrollWidth,
              bounds: rect(node),
              panel: rect(panel),
              footer: rect(panel.querySelector('footer')),
              fields: rect(panel.querySelector('.mobile-filter-fields')),
            }
          })
        assert(
          narrowFilter.scrollWidth <= 320 &&
            narrowFilter.bounds.x >= 0 &&
            narrowFilter.bounds.y >= 0 &&
            narrowFilter.bounds.x + narrowFilter.bounds.width <=
              narrowFilter.viewportWidth + 1 &&
            narrowFilter.bounds.y + narrowFilter.bounds.height <=
              narrowFilter.viewportHeight + 1 &&
            narrowFilter.panel.top >= 11 &&
            narrowFilter.panel.bottom <= narrowFilter.viewportHeight - 11 &&
            narrowFilter.fields.top >= narrowFilter.panel.top &&
            narrowFilter.footer.bottom <= narrowFilter.panel.bottom &&
            narrowFilter.fields.height > 0 &&
            narrowFilter.fields.top >= narrowFilter.panel.top &&
            narrowFilter.fields.bottom <= narrowFilter.footer.top,
          `窄屏进度筛选下拉层应保持在视口内：${JSON.stringify(narrowFilter)}`
        )
        const fields = filterPanel.locator('.mobile-filter-fields')
        await fields.evaluate((node) => { node.scrollTop = node.scrollHeight })
        const pinnedActions = await filterPanel.evaluate((node) => ({
          footerBottom: node.querySelector('footer').getBoundingClientRect().bottom,
        }))
        assert.equal(pinnedActions.footerBottom, narrowFilter.footer.bottom, '浏览更多条件时重置入口保持原位')
        await filterPanel.getByRole('button', { name: '关闭筛选', exact: true }).click({ trial: true })
        assert.equal(await filterPanel.getByRole('button', { name: '重置筛选', exact: true }).isDisabled(), true, '没有额外条件时不提供无效重置')
        await fields.evaluate((node) => { node.scrollTop = 0 })
        await page.screenshot({
          path: path.join(
            outputDir,
            `mobile-progress-${role}-filter-dropdown-320.png`
          ),
        })
        await filterPanel.getByText('全部记录', { exact: true }).click()
        const appliedFilter = panel.locator('.mobile-filter-trigger')
        assert.equal(
          await appliedFilter.getAttribute('aria-label'),
          '筛选进度，已应用 1 项'
        )
        assert.equal(
          Number((await appliedFilter.getAttribute('title')).includes('记录范围：全部记录')),
          1,
          '非默认范围具名显示，关闭筛选后仍可核对'
        )
        await filterPanel.getByText('未结束', { exact: true }).click()
        await page.setViewportSize({ width: 390, height: 844 })
        assert.equal(
          await filterPanel.getByRole('textbox', { name: '处理人或业务负责人' }).count(),
          0,
          '手机进度只保留一个主搜索，负责人包含在主搜索中'
        )
        await filterPanel
          .getByRole('button', { name: '关闭筛选', exact: true })
          .click()
        await filterPanel.waitFor({ state: 'hidden' })
        assert.equal(
          await appliedFilter.getAttribute('data-active'),
          'false',
          '恢复默认记录范围后不应保留隐藏条件'
        )
        await submitMobileListSearch(panel, searchInput, '模拟业务员')
        await page.waitForTimeout(380)
        await searchPage
          .getByRole('button', {
            name: `查看 ${prefix}-0001 进度`,
            exact: true,
          })
          .waitFor()
        assert(
          calls.some(
            ({ params }) => params.keyword === '模拟业务员' && !params.owner
          ),
          '主搜索应直接查询负责人且不再发送二次负责人条件'
        )
        await cancelMobileListSearch(panel)
        await panel
          .getByRole('button', {
            name: `查看 ${prefix}-0001 进度`,
            exact: true,
          })
          .waitFor()
        const snapshotCards = () =>
          panel.locator('.mobile-progress-card').evaluateAll((cards) =>
            cards.map((card) => {
              const copy = card.cloneNode(true)
              copy.querySelector('.erp-product-identity__picture')?.remove()
              return copy.textContent
            })
          )
        const previousCards = await snapshotCards()
        fail = true
        await pullToRefresh(page, panel.locator('.mobile-progress-scroll'))
        await panel.getByRole('button', { name: '重试', exact: true }).waitFor()
        assert.deepEqual(
          await snapshotCards(),
          previousCards,
          '刷新失败保留同一筛选下已加载的进度'
        )
        await submitMobileListSearch(panel, searchInput, '查找目标客户')
        await page.waitForTimeout(380)
        await searchPage.getByRole('button', { name: '重试', exact: true }).waitFor()
        assert.equal(
          await searchPage.locator('.mobile-progress-card').count(),
          0,
          '新查询失败不能显示旧条件的结果'
        )
        await cancelMobileListSearch(panel)
        await page.waitForTimeout(380)
        fail = false
        await panel.getByRole('button', { name: '重试', exact: true }).click()
        await panel
          .getByRole('button', {
            name: `查看 ${prefix}-0001 进度`,
            exact: true,
          })
          .waitFor()
        fail = true
        failureCode = RpcErrorCode.PERMISSION_DENIED
        await pullToRefresh(page, panel.locator('.mobile-progress-scroll'))
        await panel.getByRole('button', { name: '重试', exact: true }).waitFor()
        assert.equal(
          await panel.locator('.mobile-progress-card').count(),
          0,
          '明确撤权后清除旧进度，不使用失败保留规则'
        )
        fail = false
        failureCode = RpcErrorCode.INTERNAL
        await panel.getByRole('button', { name: '重试', exact: true }).click()
        await panel
          .getByRole('button', {
            name: `查看 ${prefix}-0001 进度`,
            exact: true,
          })
          .waitFor()
        let releaseListResponse
        await waitForFiniteAnimations(page)
        heldListResponse = new Promise((resolve) => {
          releaseListResponse = resolve
        })
        await pullToRefresh(page, panel.locator('.mobile-progress-scroll'))
        await page.waitForFunction(
          () =>
            document.querySelector('[data-testid="mobile-progress-panel"]')
              .dataset.refreshing === 'true'
        )
        await page.getByTestId('mobile-role-nav-mine').click()
        releaseListResponse()
        await page.getByTestId('mobile-role-nav-progress').click()
        await panel
          .getByRole('button', {
            name: `查看 ${prefix}-0001 进度`,
            exact: true,
          })
          .waitFor()
        await page.waitForFunction(() => {
          const panel = document.querySelector(
            '[data-testid="mobile-progress-panel"]'
          )
          const indicator = panel.querySelector(
            '[data-testid="mobile-task-pull-refresh"]'
          )
          return (
            panel.dataset.refreshing === 'false' &&
            indicator?.dataset.state === 'idle' &&
            indicator.getBoundingClientRect().height === 0
          )
        })
        await submitMobileListSearch(panel, searchInput, '迟到响应')
        await page.waitForTimeout(330)
        await submitMobileListSearch(panel, searchInput, '查找目标客户')
        await searchPage
          .getByRole('button', {
            name: `查看 ${prefix}-0025 进度`,
            exact: true,
          })
          .waitFor()
        await page.waitForTimeout(600)
        assert.equal(await searchPage.locator('.mobile-progress-card').count(), 1)
        await assertNoHorizontalOverflow(page, `${role}-after`)
        await cancelMobileListSearch(panel)
        if (role === 'boss') {
          await verifyMobileNavigationMotion(
            page,
            assert,
            '[data-testid="mobile-role-bottom-nav"]',
            1
          )
          await verifyMobileNavigationMotion(
            page,
            assert,
            '[data-testid="mobile-role-bottom-nav"]',
            2,
            true
          )
          await page.getByTestId('mobile-role-nav-tasks').click()
          await page
            .getByLabel('任务状态', { exact: true })
            .getByText('待办', { exact: true })
            .click()
          await page.waitForTimeout(350)
          await verifyMobileNavigationMotion(
            page,
            assert,
            '.mobile-workspace-task-views .mobile-workspace-primary-tabs',
            1
          )
          await verifyMobileNavigationMotion(
            page,
            assert,
            '.mobile-workspace-task-views .mobile-workspace-primary-tabs',
            0,
            true
          )
          await page.getByTestId('mobile-role-nav-progress').click()
          await submitMobileListSearch(panel, searchInput, '未匹配的模拟订单')
          await searchPage.getByText('没有找到符合条件的记录', { exact: true }).waitFor()
          for (const width of [320, 430]) {
            await page.setViewportSize({ width, height: 844 })
            await assertNoHorizontalOverflow(page, `progress-width-${width}`)
          }
          await cancelMobileListSearch(panel)
          await panel
            .getByRole('button', {
              name: '查看 SO-0001 的关联任务',
              exact: true,
            })
            .click()
          await page.getByRole('region',{name:'本单关联任务'})
            .getByRole('button', { name: '打开任务详情 TASK-0100' })
            .click()
          await page
            .getByTestId('mobile-task-detail-screen')
            .locator('.mobile-role-action-bar')
            .getByRole('button', { name: '选择处理方式', exact: true })
            .click()
          const action = page.getByTestId('mobile-task-action-screen')
          await assertMobileDetailSurface(action, assert)
          await page.screenshot({
            path: path.join(outputDir, `mobile-progress-${role}-action.png`),
          })
          await action.getByRole('button',{name:'更多',exact:true}).click()
          await page.getByRole('menuitem',{name:'解除任务阻塞',exact:true}).click()
          const collaboration=page.getByRole('dialog',{name:'解除任务阻塞',exact:true})
          await collaboration.getByRole('textbox',{name:'处理说明（选填）'}).fill('模拟核验：交期已确认，恢复协同处理。')
          const posted=page.waitForResponse(res=>res.url().endsWith('/rpc/workflow') &&
            res.request().postDataJSON()?.method==='resume_task_action')
          await collaboration.getByRole('button',{name:'解除阻塞',exact:true}).click()
          const resumed=(await (await posted).json()).result
          assert.equal(resumed.code,0)
          assert.equal(resumed.data.task.task_status_key,'ready')
          const outcome=page.getByTestId('workflow-task-action-receipt').filter({visible:true})
          await outcome.waitFor({timeout:6000}).catch(async err=>{throw new Error(err.message+' '+(await page.locator('body').innerText()).slice(-1400))})
          await page.screenshot({path:path.join(outputDir,`mobile-progress-${role}-receipt.png`)})
          await page.getByRole('dialog').filter({has:outcome}).getByRole('button',{name:'关闭',exact:true}).last().click()
          await page.goBack()
          await page.locator('.mobile-task-flow-header:visible').getByRole('button',{name:'返回单据任务',exact:true}).click()
          await page.getByRole('region',{name:'本单关联任务'}).waitFor()
          const rereadResponse = page.waitForResponse(
            (response) =>
              response.url().endsWith('/rpc/workflow') &&
              response.request().postDataJSON().method === 'get_task'
          )
          await page.getByRole('region',{name:'本单关联任务'})
            .getByRole('button', { name: '打开任务详情 TASK-0100' })
            .click()
          const reread = (await (await rereadResponse).json()).result.data.task
          assert.equal(reread.task_status_key, 'ready')
          assert.equal(reread.version, 2)
          await page.getByTestId('mobile-task-detail-screen').waitFor()
          await page.goBack()
          await page.goBack()
        }
      },
    }
  })
  const boss = scenarios.find((scenario) => scenario.name === 'mobile-progress-boss')
  const managementPermissions = ['workflow.task.supervise', 'field.sales_commercial.read', 'finance.receivable.read', 'field.finance_settlement.read']
  const statisticsCalls = []
  let failStatisticsOnce = false
  const managerStatistics = {
    ...boss,
    name: 'mobile-management-progress-statistics',
    adminProfile: {
      ...boss.adminProfile,
      permissions: [...boss.adminProfile.permissions, ...managementPermissions],
      menus: [
        { key: 'sales-orders', path: '/erp/sales/project-orders/sales-orders', label: '销售订单' },
        { key: 'receivables', path: '/erp/finance/receivables', label: '应收管理' },
      ],
    },
    effectiveSession: {
      ...boss.effectiveSession,
      actions: [...boss.effectiveSession.actions, ...managementPermissions],
    },
    workflowTaskFixtures: [...boss.workflowTaskFixtures, {
      ...boss.workflowTaskFixtures[0],
      id: 102,
task_code: 'TASK-0102',
task_name: '核对成品入库异常',
owner_role_key: 'warehouse',
    }],
    beforeNavigate: async (page) => {
      await boss.beforeNavigate(page)
      statisticsCalls.length = 0
      failStatisticsOnce = false
      await page.route('**/rpc/business', (route) => {
        const { id, method, params = {} } = route.request().postDataJSON()
        if (!['get_delivery_statistics', 'get_receivable_statistics', 'list_delivery_statistics_sources', 'list_receivable_statistics_sources'].includes(method)) return route.fallback()
        statisticsCalls.push({ method, params })
        if (failStatisticsOnce) {
          failStatisticsOnce = false
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 99999, message: '查询失败' } } })
        }
        const data = statisticsFixtureData(params, { ages: method.includes('receivable'), sources: method.startsWith('list_') })
        return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: 'OK', data } } })
      })
    },
    verify: async (page) => {
      const panel = page.getByTestId('mobile-progress-panel')
      await page.getByTestId('mobile-role-nav-tasks').click()
      const taskCard = page.locator('.mobile-task-list-row').filter({ hasText: '确认面料交期' })
      await taskCard.waitFor()
      assert.equal(await page.getByRole('button', { name: /核对成品入库异常/u }).count(), 0, '岗位列表使用老板岗位范围')
      await page.getByTestId('mobile-role-nav-progress').click()
      await panel.getByRole('tab', { name: '经营统计', exact: true }).click()
      await panel.getByRole('group', { name: '交付状态筛选', exact: true }).waitFor()
      const stats = panel.locator('.erp-statistics-results')
      const scroll = panel.locator('.mobile-progress-scroll')
      const results = stats.getByRole('list', { name: '统计汇总', exact: true })
      const sourceRows = stats.getByRole('list', { name: '来源记录', exact: true })
      const overview = results.getByRole('button', { name: '晨星礼品', exact: true })
      const filterTrigger = stats.getByRole('button', { name: /^筛选统计/u })
      const filters = page.getByRole('dialog', { name: '筛选统计', exact: true })
      const openFilters = async () => {
        if (!(await filters.isVisible())) await filterTrigger.click()
        await filters.waitFor()
      }
      const assertCardsFit = async (list) => {
        const geometry = await list.evaluate((node) => ({
          width: node.clientWidth,
          scrollWidth: node.scrollWidth,
          firstCardTop: node.firstElementChild.getBoundingClientRect().top,
          scrollBottom: node.closest('.mobile-progress-scroll').getBoundingClientRect().bottom,
        }))
        assert(geometry.scrollWidth <= geometry.width + 1, JSON.stringify(geometry))
        assert(geometry.firstCardTop + 90 < geometry.scrollBottom, '首屏应读到首张卡的主要结果')
        assert.equal(await stats.getByRole('table').count(), 0)
      }
      const summaryGeometry = []
      const verifySummaryLayout = async (report, maxToolbarHeight) => {
        for (const width of [390, 320]) {
          await page.setViewportSize({ width, height: 844 })
          await assertCardsFit(results)
          const layout = await stats.locator('.erp-statistics-toolbar').evaluate((toolbar) => {
            const box = (node) => {
              const { x, y, width, height } = node.getBoundingClientRect()
              return { x, y, width, height }
            }
            const targets = [...toolbar.querySelectorAll(
              '[role="tab"], .erp-supplemental-help-trigger, .mobile-filter-trigger, .ant-segmented-item-label, .erp-statistics-metrics > button'
            )].map((node) => ({
              label: node.textContent.trim(),
              ...box(node),
              overflow: node.scrollWidth - node.clientWidth,
            }))
            const scope = toolbar.querySelector('.erp-statistics-context-label')
            const snapshot = toolbar.querySelector('.erp-statistics-meta')
            return {
              toolbar: box(toolbar),
              scope: { ...box(scope), text: scope.textContent },
              snapshot: { ...box(snapshot), text: snapshot.textContent },
              targets,
            }
          })
          assert(layout.toolbar.height <= maxToolbarHeight, `${width}px ${report} 首屏工具区高度 ${layout.toolbar.height}px`)
          assert(layout.targets.length === 10 && layout.targets.every(({ height, width, overflow }) => height >= 44 && width >= 44 && overflow <= 1),
            `快捷筛选、切换及口径入口完整可点：${JSON.stringify(layout.targets)}`)
          assert.match(layout.scope.text, /CNY/u)
          assert.match(layout.snapshot.text, /^截至 2026-10-02 09:30$/u)
          assert(Math.abs(layout.scope.y - layout.snapshot.y) <= 2, '默认条件与完整时间在手机上保持同行')
          await assertNoHorizontalOverflow(page)
          summaryGeometry.push({ report, width, ...layout })
          const suffix = width === 390 ? '-390' : ''
          await page.screenshot({ path: path.join(outputDir, `mobile-statistics-${report}${suffix}.png`), animations: 'disabled' })
        }
      }
      const assertCompactSource = async () => {
        await assertCardsFit(sourceRows)
        const back = await stats.getByRole('button', { name: '返回汇总', exact: true }).boundingBox()
        const status = await stats.locator('.erp-statistics-source-status').boundingBox()
        assert(Math.abs(back.y + back.height / 2 - status.y - status.height / 2) <= 1, '来源状态和返回汇总同行')
        assert(back.x + back.width <= status.x, '来源状态和返回按钮触区不重叠')
      }
      await page.screenshot({ path: path.join(outputDir, 'mobile-statistics-delivery.png') })
      await openFilters()
      await dateFilterButton(await openDateFilter(page, filters), '不限').click()
      await stats.getByText(/全部交期 · CNY/u).waitFor()
      await openFilters()
      await chooseSelectOption(filters.getByRole('combobox', { name: '统计排序', exact: true }), { label: '名称降序' })
      await openFilters()
      const search = filters.getByRole('searchbox', { name: '搜索客户', exact: true })
      await search.fill('晨星')
      await search.press('Enter')
      await stats.getByText(/搜索 晨星/u).waitFor()
      await overview.waitFor()
      assert.equal(statisticsCalls.at(-1).params.period, 'all')
      assert.equal(statisticsCalls.at(-1).params.direction, 'desc')
      assert.equal(statisticsCalls.at(-1).params.sort, 'name')
      assert.equal(statisticsCalls.at(-1).params.keyword, '晨星')
      await openFilters()
      const currencies = filters.getByRole('group', { name: '统计币种', exact: true })
      await currencies.getByRole('button', { name: 'USD', exact: true }).click()
      await stats.getByText('当前筛选暂无记录', { exact: true }).waitFor()
      await currencies.getByRole('button', { name: 'CNY', exact: true }).click()
      await overview.waitFor()
      assert.equal(statisticsCalls.at(-1).params.keyword, '晨星')
      await filters.getByRole('button', { name: '关闭筛选', exact: true }).click()
      await stats.getByText('图表', { exact: true }).click()
      await stats.getByRole('region', { name: '交付订单分布图' }).waitFor()
      await page.screenshot({ path: path.join(outputDir, 'mobile-statistics-delivery-chart.png'), animations: 'disabled' })
      await stats.locator('.erp-statistics-stack button').first().tap()
      await page.getByRole('button', { name: '查看来源订单', exact: true }).tap()
      await sourceRows.getByRole('button', { name: /^SO-/u }).first().waitFor()
      await assertCompactSource()
      await page.screenshot({ path: path.join(outputDir, 'mobile-statistics-delivery-sources.png'), animations: 'disabled' })
      assert.equal(statisticsCalls.at(-1).method, 'list_delivery_statistics_sources')
      assert.equal(statisticsCalls.at(-1).params.keyword, '晨星')
      await chooseSelectOption(stats.getByRole('combobox', { name: '来源状态', exact: true }), { label: '全部' })
      const sourceContinuation = stats.locator('.erp-mobile-list-continuation')
      await sourceContinuation.getByRole('button', { name: /^再显示/u }).click()
      await sourceContinuation.getByRole('status').filter({ hasText: '已显示 10 / 共 10 条' }).waitFor()
      assert.equal(await sourceRows.getByRole('listitem').count(), 10, '统计来源卡片也按批续载')
      assert.equal(statisticsCalls.at(-1).params.offset, 8)
      await stats.getByRole('button', { name: '返回汇总', exact: true }).click()
      await stats.locator('.erp-statistics-chart').waitFor()
      await stats.getByText('列表', { exact: true }).click()
      await openFilters()
      await filters.getByRole('button', { name: '清除搜索', exact: true }).click()
      await filters.getByRole('button', { name: '关闭筛选', exact: true }).click()
      const continuation = stats.locator('.erp-mobile-list-continuation')
      await continuation.getByRole('status').filter({ hasText: '已显示 8 / 共 10 组' }).waitFor()
      failStatisticsOnce = true
      await continuation.getByRole('button', { name: /^再显示/u }).click()
      await continuation.getByText('继续加载失败', { exact: true }).waitFor()
      assert.equal(await results.getByRole('listitem').count(), 8)
      await continuation.getByRole('button', { name: '重试', exact: true }).click()
      const loadedGroups = continuation.getByRole('status').filter({ hasText: '已显示 10 / 共 10 组' })
      await loadedGroups.waitFor()
      assert.equal(await results.getByRole('listitem').count(), 10)
      assert.deepEqual(statisticsCalls.slice(-2).map(({ params }) => params.offset), [8, 8])
      await page.setViewportSize({ width: 320, height: 620 })
      const lastFields = results.getByRole('listitem').last().locator('details')
      await lastFields.locator('summary').click()
      const lastGroup = results.locator('[data-statistics-group]').last()
      await scroll.evaluate((node) => node.scrollTo(0, 100))
      await lastGroup.scrollIntoViewIfNeeded()
      await lastGroup.evaluate((button) => button.addEventListener('click', () => {
        const container = button.closest('.mobile-progress-scroll')
        container.dataset.statisticsDrillTop = String(container.scrollTop)
      }, { capture: true, once: true }))
      await lastGroup.click()
      const savedTop = Number(await scroll.getAttribute('data-statistics-drill-top'))
      assert(savedTop > 0, '需要实际滚动后再验证返回位置')
      await sourceRows.waitFor()
      await stats.getByRole('button', { name: '返回汇总', exact: true }).click()
      await loadedGroups.waitFor({ state: 'attached' })
      const returnedTop = await scroll.evaluate((node) => node.scrollTop)
      assert(Math.abs(returnedTop - savedTop) <= 2, `返回后应恢复滚动位置 ${returnedTop}/${savedTop}`)
      assert(await lastGroup.evaluate((node) => document.activeElement === node))
      assert(await lastFields.evaluate((node) => node.open))
      await page.setViewportSize({ width: 320, height: 844 })
      failStatisticsOnce = true
      await panel.getByRole('tab', { name: '应收账龄', exact: true }).click()
      await stats.getByRole('button', { name: '重试', exact: true }).click()
      await panel.getByRole('group', { name: '账龄筛选', exact: true }).waitFor()
      await results.getByText('未结金额 · CNY', { exact: true }).first().waitFor()
      await verifySummaryLayout('receivables', 280)
      await writeFile(path.join(outputDir, 'statistics-mobile-geometry.json'), JSON.stringify(summaryGeometry, null, 2))
      const moneyLines = await results.getByRole('listitem').first().locator(':scope > dl .erp-statistics-value').evaluateAll((buttons) =>
        buttons.filter((button) => /\.\d{2}$/u.test(button.textContent)).map((button) => {
          const range = document.createRange()
          range.selectNodeContents(button.querySelector('span'))
          return range.getClientRects().length
        })
      )
      assert.deepEqual(moneyLines, [1, 1], '窄屏完整显示金额小数位')
      await results.locator('[data-statistics-group]').first().click()
      await sourceRows.getByText(/^AR-/u).first().waitFor()
      await assertCompactSource()
      for (const [number, due, bucket, balance] of [
        ['AR-2610-0001', '2026-10-15', '未到期', '18,000.00'],
        ['AR-2610-0002', '2026-09-25', '逾期 1–7 天', '28,000.00'],
        ['AR-2610-0003', '2026-09-24', '逾期 8–30 天', '14,000.00'],
        ['AR-2610-0004', '2026-09-01', '逾期 31–60 天', '12,000.00'],
      ]) {
        const row = sourceRows.getByRole('listitem').filter({ has: page.getByText(number, { exact: true }) })
        for (const text of [due, bucket, balance]) assert.equal(await row.getByText(text, { exact: true }).count(), 1, `${number} 应显示 ${text}`)
      }
      await page.screenshot({ path: path.join(outputDir, 'mobile-statistics-receivables-sources.png'), animations: 'disabled' })
      await sourceRows.getByText('AR-2610-0004', { exact: true }).scrollIntoViewIfNeeded()
      await page.screenshot({ path: path.join(outputDir, 'mobile-statistics-receivables-source-boundaries.png'), animations: 'disabled' })
      assert.equal(statisticsCalls.at(-1).method, 'list_receivable_statistics_sources')
      assert.equal(new URL(page.url()).pathname, '/m/boss/tasks')
      await stats.getByRole('button', { name: '返回汇总', exact: true }).click()
      await results.waitFor()
      await stats.getByText('图表', { exact: true }).click()
      const agingChart = stats.getByRole('region', { name: '客户应收账龄图' })
      await agingChart.waitFor()
      await page.screenshot({ path: path.join(outputDir, 'mobile-statistics-receivables-chart.png'), animations: 'disabled' })
      await agingChart.locator('.erp-statistics-stack button').first().tap()
      const agingTip = page.getByRole('tooltip')
      await agingTip.waitFor()
      assert.match(await agingTip.innerText(), /18,000\.00 CNY.+占本行 25%/su)
      await agingTip.getByRole('button', { name: '查看来源应收', exact: true }).tap()
      await sourceRows.getByText(/^AR-/u).first().waitFor()
      assert.equal(statisticsCalls.at(-1).params.source_status, 'not_due')
      await stats.getByRole('button', { name: '返回汇总', exact: true }).click()
      await agingChart.waitFor()
      await assertNoHorizontalOverflow(page, 'mobile-management-progress-statistics')
    },
  }
  const statisticsContinuation = {
    ...managerStatistics,
    name: 'mobile-management-statistics-continuation',
    verify: async (page) => {
      const panel = page.getByTestId('mobile-progress-panel')
      await page.getByTestId('mobile-role-nav-progress').click()
      await panel.getByRole('tab', { name: '经营统计', exact: true }).click()
      const stats = panel.locator('.erp-statistics-results')
      const scroll = panel.locator('.mobile-progress-scroll')
      const results = stats.getByRole('list', { name: '统计汇总', exact: true })
      const sources = stats.getByRole('list', { name: '来源记录', exact: true })
      const tail = stats.locator('.erp-mobile-list-continuation')
      const more = tail.getByRole('button', { name: /^再显示/u })
      const back = stats.getByRole('button', { name: '返回汇总', exact: true })
      await stats.getByRole('button', { name: /^筛选统计/u }).click()
      const filters = page.getByRole('dialog', { name: '筛选统计', exact: true })
      await dateFilterButton(await openDateFilter(page, filters), '不限').click()
      await stats.getByText(/全部交期 · CNY/u).waitFor()
      if (await filters.isVisible()) await filters.getByRole('button', { name: '关闭筛选', exact: true }).click()
      await tail.getByText('已显示 8 / 共 10 组', { exact: true }).waitFor()
      const prior = statisticsCalls.length
      await more.scrollIntoViewIfNeeded()
      await page.waitForTimeout(250)
      assert.equal(statisticsCalls.length, prior, '统计滚到末尾不请求下一批')
      failStatisticsOnce = true
      await more.click()
      await tail.getByText('继续加载失败', { exact: true }).waitFor()
      assert.equal(await results.getByRole('listitem').count(), 8)
      await tail.getByRole('button', { name: '重试', exact: true }).click()
      await tail.getByText('已显示 10 / 共 10 组', { exact: true }).waitFor()
      assert.deepEqual(statisticsCalls.slice(prior).map(({ params }) => params.offset), [8, 8])
      await results.getByRole('button', { name: '晨星礼品', exact: true }).click()
      await sources.getByRole('button', { name: /^SO-/u }).first().waitFor()
      await chooseSelectOption(stats.getByRole('combobox', { name: '来源状态', exact: true }), { label: '全部' })
      await more.click()
      await tail.getByText('已显示 10 / 共 10 条', { exact: true }).waitFor()
      assert.equal(statisticsCalls.at(-1).params.offset, 8)
      await back.click()
      await tail.getByText('已显示 10 / 共 10 组', { exact: true }).waitFor()
      const last = results.locator('[data-statistics-group]').last()
      await last.scrollIntoViewIfNeeded()
      const savedTop = await scroll.evaluate((node) => node.scrollTop)
      assert(savedTop > 0)
      await last.click()
      await sources.waitFor()
      await back.click()
      await tail.getByText('已显示 10 / 共 10 组', { exact: true }).waitFor()
      assert(Math.abs(await scroll.evaluate((node) => node.scrollTop) - savedTop) <= 2, '统计钻取返回后恢复已读位置')
    },
  }
  return [...scenarios, managerStatistics, statisticsContinuation, ...createMobileTaskBlockerScenarios({ base: scenarios[0], assert, assertNoHorizontalOverflow, outputDir }), ...createMobileCardFooterScenarios({ base: scenarios[0], assert, assertNoHorizontalOverflow, outputDir }), ...['light', 'dark'].map((themeMode) => ({
    ...scenarios.find((scenario) => scenario.name === 'mobile-progress-boss'),
    name: `mobile-primary-tab-geometry-${themeMode}`,
    themeMode,
    verify: (page) => verifyMobilePrimaryTabGeometry(page, assert, outputDir, themeMode),
  })), ...createMobileFilterScrollScenarios({ scenarios, assert, outputDir }), {
    ...scenarios.find((scenario) => scenario.name === 'mobile-progress-boss'),
    name: 'mobile-progress-top-search',
    verify: async (page) => {
      const panel = page.getByTestId('mobile-progress-panel')
      const scroll = panel.locator('.mobile-progress-scroll')
      const search = page.getByRole('region', { name: '顶栏搜索', exact: true })
      const input = search.getByRole('searchbox', { name: '搜索进度', exact: true })
      await panel.getByRole('button', { name: '查看 SO-0001 进度', exact: true }).waitFor()
      for (const [view, prefix] of [['订单交付', 'SO'], ['生产执行', 'MO']]) {
        await panel.getByRole('tab', { name: view, exact: true }).click()
        await panel.getByRole('button', { name: `查看 ${prefix}-0001 进度`, exact: true }).waitFor()
        const top = await scroll.evaluate((node) => {
          node.scrollTop = 390
          return node.scrollTop
        })
        assert(top > 0)
        await openMobileListSearch(panel)
        await search.getByText('输入关键词后搜索', { exact: true }).waitFor()
        assert.equal(await search.locator('.mobile-progress-card').count(), 0)
        await input.fill(`${prefix}-0001`)
        const query = page.waitForRequest((request) => request.postDataJSON()?.method === 'list_progress' && request.postDataJSON()?.params?.keyword)
        await input.press('Enter')
        assert.equal((await query).postDataJSON().params.keyword, `${prefix}-0001`)
        const results = search.getByRole('region', { name: '搜索结果', exact: true })
        const matchedNumber = results.locator('mark').filter({ hasText: new RegExp(`^${prefix}-0001$`, 'u') })
        await matchedNumber.waitFor()
        assert.equal(await results.locator('.mobile-progress-card').count(), 1)
        await clickTaskCardContent(results.locator('.mobile-progress-card-selection'), results.locator('.erp-progress-identity strong').first())
        const back = page.locator('.erp-progress-drawer .mobile-task-flow-header').getByRole('button', { name: '返回进度看板', exact: true })
        await back.click()
        await matchedNumber.waitFor()
        if (prefix === 'SO') {
          const dialog = page.getByRole('dialog', { name: '筛选进度', exact: true })
          await search.getByRole('button', { name: '筛选进度', exact: true }).click()
          await dialog.getByRole('button', { name: '全部记录', exact: true }).click()
          await dialog.getByRole('button', { name: '关闭筛选', exact: true }).click()
          await dialog.waitFor({ state: 'hidden' })
          const searchBatches = []
          await page.route('**/rpc/business', (route) => {
            const { id, method, params } = route.request().postDataJSON()
            if (method === 'list_progress' && params.keyword === 'SO-') {
              searchBatches.push(params)
              if (params.offset === 20 && searchBatches.filter((batch) => batch.offset === 20).length === 1) {
                return route.fulfill({ json: {
                  jsonrpc: '2.0', id, result: { code: RpcErrorCode.INTERNAL, message: '模拟搜索续载失败' },
                } })
              }
            }
            return route.fallback()
          })
          await submitMobileListSearch(panel, input, 'SO-')
          const searchScroll = search.locator('.erp-mobile-search-scroll')
          const cards = results.locator('.mobile-progress-card')
          const searchTail = results.locator('.erp-mobile-list-continuation')
          const searchMore = searchTail.getByRole('button', { name: /^再显示/u })
          const offsets = () => searchBatches.map(({ offset }) => offset || 0)
          await searchMore.scrollIntoViewIfNeeded()
          await page.waitForTimeout(250)
          assert.deepEqual(offsets(), [0], '搜索结果滚到底不请求下一批')
          assert.equal(await cards.count(), 20)
          assert.equal(await searchMore.evaluate((node) => getComputedStyle(node).borderTopStyle), 'dashed')
          await searchMore.click()
          await searchTail.getByText('继续加载失败', { exact: true }).waitFor()
          assert.equal(await cards.count(), 20, '搜索续载失败保留首批')
          assert.deepEqual(offsets(), [0, 20])
          const retry = searchTail.getByRole('button', { name: '重试', exact: true })
          await retry.scrollIntoViewIfNeeded()
          const retryTop = await searchScroll.evaluate((node) => node.scrollTop)
          await retry.click()
          await searchTail.getByText('已全部显示', { exact: true }).waitFor()
          assert.deepEqual(offsets(), [0, 20, 20], '搜索重试只追加失败的下一批')
          assert.deepEqual(searchBatches[2], searchBatches[1])
          const loadedCount = await cards.count()
          assert.equal(loadedCount, progressFixtureData(searchBatches[0]).total)
          assert(Math.abs(await searchScroll.evaluate((node) => node.scrollTop) - retryTop) <= 1)
          const related = search.getByRole('button', { name: '查看 SO-0001 的关联任务', exact: true })
          await related.waitFor()
          await input.fill('还没提交的订单号')
          const tap = await related.evaluate((button) => {
            const scroll = button.closest('.erp-mobile-search-scroll')
            scroll.scrollTop += button.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 24
            const { x, y, width, height } = button.getBoundingClientRect()
            const point = { x: x + width / 2, y: y + height / 2 }
            return { ...point, top: scroll.scrollTop, visible: document.elementFromPoint(point.x, point.y)?.closest('button') === button }
          })
          assert(tap.top > 0 && tap.visible, JSON.stringify(tap))
          await page.touchscreen.tap(tap.x, tap.y)
          const links = page.getByRole('region', { name: '本单关联任务', exact: true })
          await links.getByRole('button', { name: '打开任务详情 TASK-0100', exact: true }).click()
          await page.locator('.mobile-task-flow-header:visible').getByRole('button', { name: '返回单据任务', exact: true }).click()
          await links.getByRole('button', { name: '返回进度看板', exact: true }).click()
          await related.waitFor()
          assert.equal(await input.inputValue(), '还没提交的订单号')
          await results.getByRole('status').getByText('“SO-”', { exact: true }).waitFor()
          await search.getByRole('button', { name: /^筛选进度，已应用 1 项/u }).waitFor()
          assert.equal(await cards.count(), loadedCount, '返回搜索保留已经追加的结果')
          assert.equal(await searchScroll.evaluate((node) => node.scrollTop), tap.top)
        }
        await search.getByRole('button', { name: '取消', exact: true }).click()
        await search.waitFor({ state: 'hidden' })
        assert(await panel.getByRole('tab', { name: view, exact: true }).isVisible())
        assert.equal(await scroll.evaluate((node) => node.scrollTop), top)
      }
      await page.setViewportSize({ width: 320, height: 844 })
      await openMobileListSearch(panel)
      const shortcuts = search.getByRole('group', { name: '搜索快捷筛选', exact: true })
      const filter = search.getByRole('button', { name: '筛选进度', exact: true })
      await filter.click()
      const options = page.getByRole('dialog', { name: '筛选进度', exact: true })
      await options.getByRole('button', { name: /^仅看未关联销售/ }).click()
      await options.getByRole('button', { name: '关闭筛选', exact: true }).click()
      await shortcuts.getByRole('button', { name: '已逾期', exact: true }).click()
      await search.getByText('输入关键词后搜索', { exact: true }).waitFor()
      const narrowed = page.waitForRequest((request) => request.postDataJSON()?.method === 'list_progress' && request.postDataJSON()?.params?.keyword === 'MO')
      await input.fill('MO')
      await input.press('Enter')
      const narrowedParams = (await narrowed).postDataJSON().params
      assert.equal(narrowedParams.unlinked_only, true)
      assert.equal(narrowedParams.due_status, 'overdue')
      const dueSoon = page.waitForRequest((request) => {
        const body = request.postDataJSON()
        return body?.method === 'list_progress' && body.params.keyword === 'MO' && body.params.due_status === 'due_soon'
      })
      await shortcuts.getByRole('button', { name: '7天内', exact: true }).click()
      assert.equal((await dueSoon).postDataJSON().params.unlinked_only, true)
      await search.getByRole('button', { name: '取消', exact: true }).click()
      await panel.getByRole('button', { name: '筛选进度', exact: true }).waitFor()
      assert.equal(await panel.getByRole('group', { name: '进度快捷筛选' }).getByRole('button', { name: /^不限交期/ }).getAttribute('aria-pressed'), 'true')

      await panel.getByRole('tab', { name: '订单交付', exact: true }).click()
      await panel.locator('[aria-label="交付查看方式"]').getByText('产品明细', { exact: true }).click()
      const delivered = panel.getByRole('group', { name: '交付明细状态', exact: true }).getByRole('button', { name: /^已交付/u })
      await delivered.click()
      assert.equal(await delivered.getAttribute('aria-pressed'), 'true')
      await openMobileListSearch(panel)
      const initialSelection = await shortcuts.evaluate((node) => {
        const selected = node.querySelector('button[aria-pressed="true"]')
        const bounds = node.getBoundingClientRect()
        const chip = selected.getBoundingClientRect()
        return { label: selected.textContent, fullyVisible: chip.left >= bounds.left - 1 && chip.right <= bounds.right + 1 }
      })
      assert.deepEqual(initialSelection, { label: '已交付', fullyVisible: true })
      const detailFilterBox = await filter.boundingBox()
      const visual = await shortcuts.evaluate((node) => {
        const bounds = node.getBoundingClientRect()
        const buttons = [...node.querySelectorAll('button')].map((button) => button.getBoundingClientRect())
        node.scrollLeft = node.scrollWidth
        return {
          top: bounds.top,
          bottom: bounds.bottom,
          right: bounds.right,
          width: node.clientWidth,
          scrollWidth: node.scrollWidth,
          scrolled: node.scrollLeft,
          touchArea: buttons.every((button) => button.height >= 44),
        }
      })
      assert(visual.scrollWidth > visual.width && visual.scrolled > 0, JSON.stringify(visual))
      assert(visual.touchArea && visual.right <= detailFilterBox.x, JSON.stringify(visual))
      assert(visual.top <= detailFilterBox.y + 2 && visual.bottom >= detailFilterBox.y + detailFilterBox.height - 2, JSON.stringify(visual))
      assert.deepEqual(await filter.boundingBox(), detailFilterBox)
      const deliverySearch = page.waitForRequest((request) => {
        const body = request.postDataJSON()
        return body?.method === 'list_progress' && body.params.keyword === 'SO'
      })
      await submitMobileListSearch(panel, input, 'SO')
      const deliveryParams = (await deliverySearch).postDataJSON().params
      assert.equal(deliveryParams.display, 'lines')
      assert.equal(deliveryParams.delivery_status, 'delivered')
      await page.screenshot({ path: path.join(outputDir, 'mobile-top-search-shortcuts-320.png') })
      await search.getByRole('button', { name: '取消', exact: true }).click()
      await delivered.waitFor()
      assert.equal(await delivered.getAttribute('aria-pressed'), 'true')
      await assertNoHorizontalOverflow(page, 'mobile-progress-top-search')
    },
  }, {
    ...scenarios.find((scenario) => scenario.name === 'mobile-progress-pmc'),
    name: 'mobile-progress-status-counts',
    verify: async (page) => {
      const panel = page.getByTestId('mobile-progress-panel')
      await panel.getByRole('tab', { name: '生产执行', exact: true }).click()
      await panel.getByRole('button', { name: '查看 MO-0001 进度', exact: true }).waitFor()
      await panel.getByRole('button', { name: '筛选进度', exact: true }).click()
      const filters = page.getByRole('dialog', { name: '筛选进度', exact: true })
      const conditions = filters.locator('.erp-progress-filter-fields')
      const counts = () => conditions.locator('.erp-filter-chip__count').allTextContents()
      const original = await counts()
      assert.equal(original.length, 6)
      assert(original.every((count) => /^\d[\d,]*$/.test(count)), original.join(','))
      assert.equal(await conditions.getByRole('button', { name: /^仅看未关联销售/ }).locator('.erp-filter-chip__count').innerText(), '1')
      await conditions.getByRole('button', { name: /^仅看未关联销售/ }).click()
      await panel.getByRole('button', { name: '查看 MO-0003 进度', exact: true }).waitFor()
      assert.deepEqual(await counts(), ['1', '0', '0', '0', '0', '1'], '数量保留未关联销售条件计算')
      for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: 844 })
        await assertNoHorizontalOverflow(page, `mobile-progress-counts-${width}`)
        const geometry = await conditions.evaluate((node) => ({ width: node.clientWidth, scroll: node.scrollWidth }))
        assert(geometry.scroll <= geometry.width + 1)
      }
      await page.screenshot({ path: path.join(outputDir, 'mobile-progress-state-counts.png') })
      await filters.getByRole('button', { name: '重置筛选', exact: true }).click()
      await filters.getByRole('button', { name: '关闭筛选', exact: true }).click()
      const quick = panel.getByRole('group', { name: '进度快捷筛选', exact: true })
      const dueSoon = quick.getByRole('button', { name: /7天内到期/ })
      await dueSoon.click()
      assert.equal(await dueSoon.getAttribute('aria-pressed'), 'true')
      assert.equal(await dueSoon.locator('.erp-filter-chip__clear').count(), 1)
      assert.equal(await panel.getByLabel('当前进度筛选').count(), 0, '快捷筛选不重复生成摘要标签')
      await dueSoon.click()
      assert.equal(await dueSoon.getAttribute('aria-pressed'), 'false')
      await dueSoon.click()
      const blocked = quick.getByRole('button', { name: /任务受阻/ })
      await blocked.click()
      const applied = panel.getByRole('group', { name: '当前进度筛选', exact: true })
      assert.equal(await applied.count(), 0, '仅有快捷条件时不额外生成条件行')
      await assertMobileFilterClearControl({ assert, trigger: panel.locator('.mobile-filter-trigger'), active: false })
      await panel.getByRole('button', { name: '筛选进度', exact: true }).click()
      await filters.getByRole('button', { name: /^仅看未关联销售/ }).click()
      assert.equal(await panel.locator('.mobile-filter-trigger').getAttribute('aria-label'), '筛选进度，已应用 1 项')
      await filters.getByRole('button', { name: '关闭筛选', exact: true }).click()
      await assertMobileFilterClearControl({ assert, trigger: panel.locator('.mobile-filter-trigger') })
      await panel.getByRole('button', { name: '清空进度筛选', exact: true }).tap()
      assert.equal(await dueSoon.getAttribute('aria-pressed'), 'true', '清空额外条件保留交期快捷项')
      assert.equal(await blocked.getAttribute('aria-pressed'), 'true', '清空额外条件保留受阻快捷项')
      assert.equal(await applied.count(), 0)
      assert.equal(await panel.getByRole('button', { name: '筛选进度', exact: true }).count(), 1)
      await dueSoon.click()
      await blocked.click()
      await panel.getByRole('button', { name: '查看 MO-0001 进度', exact: true }).waitFor()
      await panel.getByRole('button', { name: '筛选进度', exact: true }).click()
      assert.equal(await filters.locator('input, select, textarea').count(), 0)
      assert.equal(await filters.getByRole('button', { name: '自定义交期日期', exact: true }).count(), 0)
      await filters.getByRole('button', { name: '关闭筛选', exact: true }).click()
      await page.evaluate(() => {
        const history = window.history.state
        history.mobileProgress.query = { ...history.mobileProgress.query, owner: '旧负责人', from: '2026-09-01', to: '2026-09-30' }
        window.history.replaceState(history, '')
      })
      await page.reload()
      await panel.getByRole('button', { name: /^筛选进度/ }).waitFor()
      await page.waitForFunction(() => {
        const query = window.history.state?.mobileProgress?.query
        return query && !query.owner && !query.from && !query.to
      })
      await page.screenshot({ path: path.join(outputDir, 'mobile-progress-simple-filters.png') })
    },
  }]
}
