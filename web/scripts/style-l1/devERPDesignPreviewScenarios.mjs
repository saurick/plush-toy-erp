import { readFileSync } from 'node:fs'
import { expect } from 'playwright/test'
import { chooseUIDesignMode, chooseUIDesignReading } from './devUIDesignNavigation.mjs'

const design = '/__dev/ui-design'
const frameSelector = 'iframe.erp-dev-erp-design-frame'
const purchase = '/erp/purchase/accessories'
const warehouse = '/m/warehouse/tasks'
const orderNo = 'PO-DEMO-0002'
const arrivalTask = /查看登记采购到货实点/u
// Vite's development client shares the CSS loader. The frame deliberately rejects its HMR socket.
export const erpPreviewExpectedConsoleErrors = [
  /Connecting to 'wss?:\/\/(?:127\.0\.0\.1|localhost):\d+\/\?token=[^']+' violates the following Content Security Policy directive: "connect-src 'none'".*@ https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/@vite\/client:/u,
]
const openFrame = (page) => page.frameLocator(frameSelector)
const button = (scope, name) =>
  scope.getByRole('button', { name, exact: typeof name === 'string' })
const tab = (scope, name) =>
  scope.getByRole('tab', { name, exact: typeof name === 'string' })
const at = (frame, path) =>
  frame
    .locator(`#root[data-erp-path=${JSON.stringify(path)}]`)
    .waitFor({ state: 'attached', timeout: 20000 })
const location = (page) => new URL(page.url()).searchParams

function loginBookmark(from, erp = '/admin-login') {
  return `${design}?${new URLSearchParams({ page: 'login', erp, from })}`
}

function observeFrameRequests(page) {
  const requests = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (
      /^\/(?:rpc|templates|__dev\/api)(?:\/|$)/u.test(url.pathname) &&
      request.frame().url().includes('/erp-design-preview.html')
    ) {
      requests.push(url.pathname)
    }
  })
  return requests
}

async function assertNoHorizontalOverflow(scope) {
  const dimensions = await scope.locator('html').evaluate((node) => ({
    content: node.scrollWidth,
    viewport: node.clientWidth,
  }))
  if (dimensions.content > dimensions.viewport + 1) {
    throw new Error(`预览发生横向溢出 ${JSON.stringify(dimensions)}`)
  }
}

async function verifyCalendarYearPreview(page, mode, path) {
  const route = new URL(path, page.url())
  route.searchParams.set('layout', 'calendar')
  route.searchParams.set('month', '2026-04')
  route.searchParams.set('day', '2026-04-23')
  const erp = route.pathname + route.search
  await page.goto(new URL(`${design}?${new URLSearchParams({ page: mode, erp })}`, page.url()).href)
  if (mode === 'desktop') {
    await expect(openFrame(page).getByRole('tablist', { name: '待办显示方式' })).toHaveClass(/erp-navigation-tabs--boxed/u)
  }
  const calendar = openFrame(page).getByRole('region', { name: '待办日历' })
  const idle = calendar.locator('.workflow-task-calendar__agenda[aria-busy="false"]')
  await calendar.locator('[data-date="2026-04-23"][aria-pressed="true"]').waitFor()
  await idle.waitFor()
  await expect(calendar.getByRole('alert')).toHaveCount(0)
  await button(calendar, '2026年4月，选择年份').click()
  await button(calendar, '2025年').click()
  await calendar.locator('[data-date^="2025-04-"][aria-pressed="true"]').waitFor()
  await idle.waitFor()
  await expect(calendar.getByRole('alert')).toHaveCount(0)
  await expect(calendar.locator('.workflow-task-calendar__heading')).toContainText('到期 ·')
}

export function createDevERPDesignPreviewScenarios({ assert }) {
  return [
    {
      name: 'dev-erp-design-preview-unit-examples',
      path: '/__dev/integration?q=masterdata.list_units',
      viewport: { width: 1440, height: 940 },
      expectedConsoleErrorPatterns: erpPreviewExpectedConsoleErrors,
      async beforeNavigate(page) {
        await page.route('**/__dev/api/permission-relationships', (route) =>
          route.fulfill({ json: {
            source: 'local_development_read_only',
            customer_key: 'demo',
            read_at: new Date().toISOString(),
            accounts: [],
            roles: [],
            permissions: [],
            warehouse_options: [],
            access_by_role_key: {},
            approval_settings: { items: [] },
          } })
        )
      },
      async verify(page) {
        const source = JSON.parse(readFileSync(new URL(
          '../../../server/cmd/public-contracts/testdata/rpc_examples.json',
          import.meta.url
        ), 'utf8'))
        const expected = source['masterdata.list_units'].data.units
        const method = page.locator('tr[data-row-key="masterdata.list_units"]')
        await method.click()
        await expect(method).toHaveAttribute('aria-selected', 'true')
        const detail = page.getByRole('dialog').filter({
          has: page.getByRole('region', { name: '当前接口详情', exact: true }),
        })
        await tab(detail, '返回结果').click()
        await detail.getByRole('button', { name: '响应示例', exact: true }).click()
        const response = await detail.getByRole('region', { name: '响应示例', exact: true }).locator('pre').innerText()
        const documented = JSON.parse(response).result.data.units
        assert.deepEqual(documented, expected)

        const material = '/erp/master/materials'
        const requests = observeFrameRequests(page)
        const previewURL = `${design}?${new URLSearchParams({ page: 'desktop', erp: material })}`
        await page.goto(new URL(previewURL, page.url()).href)
        const frame = openFrame(page)
        await at(frame, material)
        const table = frame.locator('.erp-master-data-page table')
        const row = table.locator('tbody tr[data-row-key="1"]').filter({
          hasText: '样式材料',
        })
        await row.waitFor({ timeout: 10000 })
        const headers = await table.locator('thead th').allTextContents()
        const unitIndex = headers.findIndex((label) => label.trim() === '默认单位')
        const fixtureUnit = documented.find(({ id }) => id === 1)
        assert(unitIndex >= 0 && fixtureUnit)
        const unitCell = row.locator('td').nth(unitIndex)
        await expect(unitCell).toHaveText(fixtureUnit.name, { timeout: 10000 })
        console.log(`[unit-examples] API=${fixtureUnit.name} preview=${await unitCell.innerText()}`)
        assert.deepEqual(requests, [])
      },
    },
    {
      name: 'dev-erp-design-preview-arrival-readback',
      path: `${design}?${new URLSearchParams({ page: 'desktop', erp: purchase })}`,
      viewport: { width: 1440, height: 940 },
      expectedConsoleErrorPatterns: erpPreviewExpectedConsoleErrors,
      async verify(page) {
        const frame = openFrame(page)
        const requests = observeFrameRequests(page)
        await at(frame, purchase)
        await frame.getByText(orderNo, { exact: true }).click()
        await frame.locator('[data-business-action-key="generate-inbound"]').click()
        const form = frame.locator('form.erp-purchase-arrival__form')
        const receiptNo = 'IN-DEMO-PREVIEW-READBACK'
        const note = '预览收货保存后的读回备注'
        await form.getByLabel(/入库单号/u).fill(receiptNo)
        await form.getByPlaceholder('填写送货备注').fill(note)
        await form.getByRole('spinbutton', { name: '第1条实点数量', exact: true }).fill('2')
        const sourcePath = await frame.locator('#root').getAttribute('data-erp-path')
        await button(frame, /保存到货并送检/u).click()
        await frame.getByText('到货已登记，已生成待检记录；检验通过后由仓库确认入库', { exact: true }).first().waitFor()

        const confirmation = frame.getByRole('status').filter({ hasText: '到货已登记' })
        await expect(confirmation).toContainText(receiptNo)
        assert.equal(await frame.locator('#root').getAttribute('data-erp-path'), sourcePath)
        await button(frame, '打开采购收货单').click()
        await frame.locator('#root[data-erp-path^="/erp/warehouse/inbound?"]').waitFor({ state: 'attached', timeout: 10000 })
        const row = frame.locator('.erp-business-module-table-card tbody tr').filter({ hasText: receiptNo })
        await expect(row).toContainText(/收货\s*2\b/u, { timeout: 10000 })
        await frame.locator('[data-business-action-key="view-details"]').click({ timeout: 10000 })
        const detail = frame.getByRole('dialog', { name: /^采购收货单详情/u })
        await detail.getByText(receiptNo, { exact: true }).first().waitFor()
        await detail.getByText(note, { exact: true }).waitFor()
        console.log(`[arrival-readback] list=${receiptNo} detail=${note}`)
        assert.deepEqual(requests, [])
      },
    },
    {
      name: 'dev-erp-design-preview-desktop',
      path: `${design}?view=preview`,
      viewport: { width: 1440, height: 940 },
      expectedConsoleErrorPatterns: erpPreviewExpectedConsoleErrors,
      async verify(page) {
        const frame = openFrame(page)
        const views = page.getByRole('tablist', { name: '设计与组件视图' })
        await views.waitFor()
        assert.deepEqual(await views.getByRole('tab').allTextContents(), [
          '组件样例',
          '设计规范',
          '可交互设计',
        ])
        await at(frame, '/erp/dashboard')
        await frame.getByText('演示管理员', { exact: true }).first().waitFor()
        const work = frame.locator('.erp-admin-menu > .ant-menu-item-group').first()
        await expect(work.locator('.ant-menu-item-group-title')).toHaveText('工作中心')
        await expect(work.getByRole('menuitem')).toHaveCount(3)
        assert.deepEqual(await work.getByRole('menuitem').evaluateAll((items) =>
          items.map((item) => item.getAttribute('aria-label'))), ['任务管理', '交付进度', '业务汇总'])
        await frame.getByText('财务管理', { exact: true }).first().waitFor()
        await frame.getByText('SO-STYLE-L1', { exact: true }).first().waitFor()
        const requests = observeFrameRequests(page)
        const storage = await frame.locator('html').evaluate((node) => {
          const preview = node.ownerDocument.defaultView
          return {
            isolatedLocal: preview.localStorage !== preview.parent.localStorage,
            isolatedSession:
              preview.sessionStorage !== preview.parent.sessionStorage,
            isolatedIndexedDB: preview.indexedDB !== preview.parent.indexedDB,
          }
        })
        assert.deepEqual(storage, {
          isolatedLocal: true,
          isolatedSession: true,
          isolatedIndexedDB: true,
        })
        await frame.getByText('销售管理', { exact: true }).first().click()
        await at(frame, '/erp/sales/project-orders/sales-orders')
        await frame.getByRole('heading', { name: '销售订单（SO）', exact: true }).waitFor()
        assert.equal(await frame.getByRole('tab', { name: '销售订单', exact: true }).count(), 0)
        await frame.getByText('SO-STYLE-L1', { exact: true }).first().waitFor()
        await frame.getByText('采购管理', { exact: true }).first().click()
        await at(frame, purchase)
        await frame.getByText(orderNo, { exact: true }).waitFor()
        assert.equal(location(page).get('erp'), purchase)
        await tab(page, '组件样例').click()
        await page.getByText('组件使用指南', { exact: true }).first().waitFor()
        for (const name of ['设计说明', '设计依据']) {
          await chooseUIDesignReading(page, name)
          await page.getByRole('region', { name, exact: true })
            .locator('.erp-design-document-shell').waitFor()
        }
        await tab(page, '可交互设计').click()
        await at(frame, purchase)
        const blocked = await frame.locator('html').evaluate(async (node) => {
          const preview = node.ownerDocument.defaultView
          const rpc = await preview.fetch('/rpc/purchase_order', {
            method: 'POST',
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 'probe',
              method: 'unconfigured_write',
            }),
          })
          const print = await preview.fetch('/templates/render-pdf', {
            method: 'POST',
          })
          return {
            unknown: (await rpc.json()).result.code,
            print: print.status,
            popup: preview.open('about:blank'),
          }
        })
        assert.equal(blocked.unknown > 0, true)
        assert.equal(blocked.print, 403)
        assert.equal(blocked.popup, null)
        await verifyCalendarYearPreview(page, 'desktop', '/erp/task-board?mode=todo')
        assert.deepEqual(requests, [])
        assert.equal(await page.locator('iframe').count(), 1)
      },
    },
    {
      name: 'dev-erp-design-preview-links',
      path: `/__dev/docs?${new URLSearchParams({ path: 'docs/design/ui-design/交互设计说明.md' })}#预览入口--previews`,
      viewport: { width: 1440, height: 940 },
      expectedConsoleErrorPatterns: erpPreviewExpectedConsoleErrors,
      async verify(page) {
        const readme = page.locator('.erp-dev-docs-markdown')
        const entries = readme.getByRole('table').filter({
          has: page.getByRole('columnheader', { name: '操作对象', exact: true }),
        })
        const frame = openFrame(page)
        for (const [title, route, role, target] of [
          ['生产订单', '/erp/production/orders', 'tab', '生产订单'],
          ['任务管理', '/erp/task-board', 'heading', '任务管理'],
          ['模板打印中心', '/erp/print-center', 'heading', '模板打印中心'],
        ]) {
          const link = entries.getByRole('link', { name: title, exact: true })
          await link.click()
          await page.waitForURL((url) =>
            url.pathname === design && url.searchParams.get('erp')?.split(/[?#]/u)[0] === route
          )
          await frame.getByRole(role, { name: target, exact: true }).first().waitFor()
          await page.goBack()
          await link.waitFor()
          assert.equal(decodeURIComponent(new URL(page.url()).hash), '#预览入口--previews')
        }
        const workbench = entries.getByRole('link', { name: '研发控制台', exact: true })
        await workbench.click()
        await page.waitForURL((url) => url.pathname === '/__dev')
        await page.goBack()
        await workbench.waitFor()
      },
    },
    {
      name: 'dev-erp-design-preview-mobile',
      path: `${design}?page=mobile-tasks&role=warehouse`,
      viewport: { width: 1440, height: 940 },
      expectedConsoleErrorPatterns: erpPreviewExpectedConsoleErrors,
      async verify(page) {
        const frame = openFrame(page)
        const requests = observeFrameRequests(page)
        await at(frame, warehouse)
        for (const width of [390, 320]) {
          if (width === 320) {
            await button(page, '重置演示').click()
            await at(frame, warehouse)
            await page.setViewportSize({ width, height: 940 })
            await assertNoHorizontalOverflow(page)
            const previewWidth = await frame
              .locator('html')
              .evaluate(() => window.innerWidth)
            await page.setViewportSize({
              width: width + (width - previewWidth),
              height: 940,
            })
          }
          assert.equal(
            await frame.locator('html').evaluate(() => window.innerWidth),
            width
          )
          await frame.getByTestId('mobile-role-nav-workbench').click()
          const search = frame.getByRole('region', { name: '顶栏搜索', exact: true })
          const checkSummaryMatch = async (keyword) => {
            await button(frame, '展开搜索栏').click()
            const input = search.getByRole('searchbox')
            await input.fill(keyword)
            await input.press('Enter')
            await expect(search.locator('mark.erp-search-match')).toHaveText(keyword)
            await assertNoHorizontalOverflow(frame)
            await button(search, '取消').click()
            await expect(search).toBeHidden()
          }
          await tab(frame, '销售订单汇总').click()
          await frame.getByText('SO-STYLE-L1 · 暗色客户', { exact: true }).waitFor()
          await checkSummaryMatch('PROD-STYLE-L1')
          await tab(frame, '材料核对').click()
          await frame.getByRole('region', { name: '用料核对' }).getByText('示例短毛绒').waitFor()
          await checkSummaryMatch('短毛绒')
          await tab(frame, '收付款汇总').click()
          await frame.getByText('CNY 1200.00', { exact: true }).waitFor()
          await assertNoHorizontalOverflow(frame)
          await frame.getByTestId('mobile-role-nav-tasks').click()
          await frame
            .getByTestId('mobile-list-search-toggle')
            .filter({ visible: true })
            .click()
          const query = search.getByPlaceholder('搜任务或单号')
          await query.fill(orderNo)
          await query.press('Enter')
          await button(search, arrivalTask).click()
          await tab(frame, '任务详情').click()
          const form = frame.locator('form.erp-purchase-arrival__form')
          await form
            .getByRole('region', { name: '收货信息', exact: true })
            .waitFor()
          await assertNoHorizontalOverflow(frame)
          const save = button(frame, '保存到货并送检')
          const geometry = await save.evaluate((node) => {
            const range = document.createRange()
            range.selectNodeContents(node)
            const box = node.getBoundingClientRect()
            return {
              height: box.height,
              textHeight: range.getBoundingClientRect().height,
              lineHeight: parseFloat(getComputedStyle(node).lineHeight),
            }
          })
          assert(
            geometry.height >= 44 &&
              geometry.textHeight <= geometry.lineHeight + 1,
            JSON.stringify({ width, geometry })
          )
          await save.click()
          await form
            .getByText('请至少填写一条实点数量；未到货的材料可留空。')
            .waitFor()
          const quantity = (index) =>
            form.getByRole('spinbutton', {
              name: `第${index}条实点数量`,
              exact: true,
            })
          await quantity(1).fill('10')
          await quantity(2).fill('4')
          if (width === 320) {
            await button(page, '演示设置').click()
            await button(page, '模拟下次到货提交失败').click()
            await save.click()
            await frame
              .getByText(/暂时无法确认是否处理成功/u)
              .first()
              .waitFor()
            assert.equal(await quantity(1).inputValue(), '10')
          }
          await save.click()
          await frame
            .getByText('到货已登记，已生成待检记录；检验通过后由仓库确认入库', {
              exact: true,
            })
            .first()
            .waitFor()
          await frame.getByTestId('workflow-task-action-receipt').waitFor()
          await button(
            frame.locator('.mobile-task-flow-header:visible'),
            '返回搜索结果'
          ).click()
          assert.equal(await query.inputValue(), orderNo)
          await search
            .getByText('没有找到符合条件的记录', { exact: true })
            .waitFor()
          // 桌面预览中鼠标停在成功提示上会暂停消失计时，并挡住手机顶栏。
          await page.mouse.move(0, 0)
          await expect(frame.locator('.ant-message-notice')).toHaveCount(0)
          await button(search, '取消').click()
          await expect(search).toBeHidden()
          await tab(frame, /^已办/u).click()
          await button(frame, arrivalTask).waitFor()
        }
        await button(page, /^预览岗位：/u).click()
        await button(page.getByRole('dialog', { name: '选择预览岗位' }), '品质').click()
        await at(frame, '/m/quality/tasks')
        await frame.getByTestId('mobile-role-nav-mine').waitFor()
        assert.equal(location(page).get('role'), 'quality')
        await verifyCalendarYearPreview(page, 'mobile-tasks', '/m/quality/tasks')
        assert.deepEqual(requests, [])
      },
    },
    {
      name: 'dev-erp-design-preview-login',
      path: loginBookmark(
        `${purchase}?purchase_order_id=2`,
        '/admin-login?review=desktop#source'
      ),
      viewport: { width: 1440, height: 940 },
      expectedConsoleErrorPatterns: erpPreviewExpectedConsoleErrors,
      async verify(page) {
        const frame = openFrame(page)
        const requests = observeFrameRequests(page)
        const login = button(frame, '登录')
        const account = frame.getByPlaceholder('请输入账号')
        const password = frame.getByPlaceholder('请输入密码')
        const desktopSource = `${purchase}?purchase_order_id=2`
        await at(frame, '/admin-login?review=desktop#source')
        await login.click()
        await frame.getByText('请输入账号', { exact: true }).waitFor()
        await account.fill('erp-preview')
        await password.fill('demo-wrong')
        await login.click()
        await frame
          .getByText(/账号或密码|密码错误|密码不正确/u)
          .first()
          .waitFor()
        await frame
          .getByRole('link', { name: '个人信息处理规则', exact: true })
          .click()
        await at(frame, '/legal/privacy')
        await frame
          .getByRole('link', { name: '系统使用规则', exact: true })
          .click()
        await at(frame, '/legal/system-rules')
        await page.waitForURL(
          (url) =>
            url.searchParams.get('erp') === '/legal/system-rules' &&
            url.searchParams.get('from') === desktopSource
        )
        await page.reload()
        await button(frame, /返回系统/u).click()
        await at(frame, '/admin-login?review=desktop#source')
        assert.equal(location(page).get('from'), desktopSource)
        await account.fill('erp-preview')
        await password.fill('demo123456')
        await password.press('Enter')
        await at(frame, desktopSource)
        await button(frame, /账号菜单[：:]/u).click()
        await frame.getByRole('menuitem', { name: /退出登录/u }).click()
        await at(frame, '/admin-login')
        const { origin } = new URL(page.url())
        await page.goto(origin + loginBookmark(warehouse))
        await at(frame, '/admin-login')
        await button(page, '演示账号').click()
        await page.getByRole('checkbox', { name: '显示短信登录' }).uncheck()
        await tab(frame, '短信登录').waitFor({ state: 'detached' })
        await page.getByRole('checkbox', { name: '显示短信登录' }).check()
        await button(page, '演示账号').click()
        await tab(frame, '短信登录').click()
        await frame.getByPlaceholder('请输入手机号').fill('19900000000')
        await button(frame, '获取验证码').click()
        await frame
          .getByText('本次登录验证码：123456', { exact: true })
          .waitFor()
        const code = frame.getByPlaceholder('请输入验证码')
        await code.fill('111111')
        await login.click()
        await frame
          .getByText(/验证码.*错误|验证码.*无效/u)
          .first()
          .waitFor()
        await code.fill('123456')
        await login.click()
        await at(frame, warehouse)
        await frame.getByTestId('mobile-role-nav-mine').click()
        await frame.getByTestId('mobile-role-logout-button').click()
        await frame.getByRole('dialog', { name: '退出登录？' }).getByRole('button', { name: '退出登录' }).click()
        await at(frame, '/admin-login')
        await chooseUIDesignMode(page, '手机版')
        await at(frame, warehouse)
        assert.deepEqual(requests, [])
      },
    },
  ]
}
