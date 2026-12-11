import fs from 'node:fs/promises'
import {
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_PRODUCT_CORE_ROUTE,
  DEV_SECONDARY_NAV_ITEMS,
  DEV_WORKBENCH_AREA_KEYS,
  DEV_WORKSPACE_NAV_ITEMS,
} from '../../src/dev-workbench/config/devRoutes.mjs'
import { PRODUCT_CHANGE_API } from '../../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
import { getDevWorkspaceAreaTools } from '../../src/dev-workbench/config/devWorkspaceTools.mjs'
import { installPermissionRelationshipMock } from './permissionRelationshipScenarios.mjs'
import { installDatabaseMigrationFixture } from './devDeliveryWorkspaceScenarios.mjs'
import { createDataPreparationBrowserFixture, installDataPreparationBrowserRoutes } from './devDataPreparationScenarios.mjs'
import { assertFulfillmentChainGeometry } from './fulfillmentChainAssertions.mjs'
import { verifyMobileNavigationMotion as verifySlidingMotion } from './slidingMotionAssertions.mjs'
import { createDevDisclosureScenarios } from './devDisclosureScenarios.mjs'
import { assertPlainDirectory, createDevWorkbenchDirectoryScenarios } from './devWorkbenchDirectoryScenarios.mjs'

async function assertSidebarSelection(page, assert) {
  const selection = await page.locator('.erp-dev-workspace-nav').evaluate(async (nav) => {
    const current = nav.querySelector('[aria-current="page"]')
    await Promise.all(current.getAnimations().map((animation) => animation.finished.catch(() => {})))
    const idle = nav.querySelector('a:not([aria-current])')
    const style = getComputedStyle(current)
    const idleStyle = getComputedStyle(idle)
    const label = current.querySelector(':scope > span:last-child') || current
    return {
      count: nav.querySelectorAll('[aria-current="page"]').length,
      label: current.textContent.trim(),
      distinct:
        style.backgroundColor !== idleStyle.backgroundColor &&
        style.color !== idleStyle.color,
      visibleBorder: ['Top', 'Right', 'Bottom', 'Left'].some(
        (side) =>
          parseFloat(style[`border${side}Width`]) > 0 &&
          style[`border${side}Style`] !== 'none' &&
          style[`border${side}Color`] !== 'rgba(0, 0, 0, 0)'
      ),
      appearance: {
        background: style.backgroundColor,
        color: style.color,
        radius: style.borderRadius,
        shadow: style.boxShadow,
        weight: getComputedStyle(label).fontWeight,
      },
    }
  })
  assert.equal(selection.count, 1, '侧栏应只标记一个当前页面')
  assert(selection.distinct, `${selection.label}应以主题浅底和文字突出`)
  assert.equal(selection.visibleBorder, false, '侧栏选中项不应有描边')
  assert.equal(selection.appearance.shadow, 'none', '侧栏选中项不应有底部粗线')
  assert.equal(selection.appearance.radius, '8px', '侧栏沿用电脑版圆角')
  assert.equal(selection.appearance.weight, '650', '侧栏沿用电脑版选中文字字重')
  return selection
}

function sidebarItemGeometry(link) {
  return link.evaluate((item) => {
    const routes = item.closest('.erp-dev-workspace-nav__routes')
    const viewport = routes.getBoundingClientRect()
    const bounds = item.getBoundingClientRect()
    return {
      scrollTop: routes.scrollTop,
      topGap: bounds.top - viewport.top,
      bottomGap: viewport.bottom - bounds.bottom,
      height: bounds.height,
      x: bounds.left + bounds.width / 2,
      y: (Math.max(bounds.top, viewport.top) + Math.min(bounds.bottom, viewport.bottom)) / 2,
    }
  })
}

async function assertSidebarScrollRestoration(page, nav, assert) {
  const routes = nav.locator('.erp-dev-workspace-nav__routes')
  const link = (name) => nav.getByRole('link', { name, exact: true })
  const current = (name) => link(name).and(nav.locator('a[aria-current="page"]'))
  const heading = (name) => page.getByRole('heading', { level: 1, exact: true, name })
  const version = '版本与环境'
  const coverage = '用例与覆盖'
  const execution = '执行与证据'
  await page.setViewportSize({ width: 1280, height: 575 })
  await page.goto(new URL('/__dev/version-center', page.url()).href)
  await heading('版本发布').waitFor()
  const initial = await sidebarItemGeometry(current(version))
  assert(initial.scrollTop > 0 && initial.topGap >= 0 && initial.bottomGap >= 0, '首次直达显示当前目录项')

  const box = await routes.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 24)
  await page.waitForFunction((initialScrollTop) => document.querySelector('.erp-dev-workspace-nav__routes').scrollTop > initialScrollTop, initial.scrollTop)
  const before = await sidebarItemGeometry(link(coverage))
  assert(before.topGap >= 0 && before.bottomGap >= 0, '手动滚动后报告入口已完整可见')
  // locator.click() scrolls the target into view before clicking.
  await page.mouse.click(before.x, before.y)
  await heading('用例与覆盖').waitFor()
  assert.equal((await sidebarItemGeometry(current(coverage))).scrollTop, before.scrollTop, '跨页保留可见目录项的手动滚动位置')

  await page.goBack()
  await heading('版本发布').waitFor()
  assert.equal((await sidebarItemGeometry(current(version))).scrollTop, before.scrollTop, '后退到可见目录项时保留原位')
  await page.goForward()
  await heading('用例与覆盖').waitFor()
  assert.equal((await sidebarItemGeometry(current(coverage))).scrollTop, before.scrollTop, '前进到可见目录项时保留原位')
  const tabs = page.getByRole('tablist', { name: '用例与覆盖视图', exact: true })
  await tabs.getByRole('tab', { name: '业务覆盖', exact: true }).click()
  await tabs.getByRole('tab', { name: '业务覆盖', selected: true, exact: true }).waitFor()
  assert.equal((await sidebarItemGeometry(current(coverage))).scrollTop, before.scrollTop, '专题切签时持续使用同一目录位置')
  await page.goBack()
  await tabs.getByRole('tab', { name: '用例规则', selected: true, exact: true }).waitFor()
  assert.equal((await sidebarItemGeometry(current(coverage))).scrollTop, before.scrollTop, '从页签返回仍使用同一目录位置')

  await link(execution).evaluate((item) => {
    const scroller = item.closest('.erp-dev-workspace-nav__routes')
    scroller.scrollTop += item.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom - 12
  })
  const clipped = await sidebarItemGeometry(link(execution))
  assert(clipped.topGap > 0 && clipped.bottomGap < 0 && clipped.bottomGap > -clipped.height, '同路由的完整回归入口被底边部分裁剪')
  await page.mouse.click(clipped.x, clipped.y)
  await heading('执行与证据').waitFor()
  const revealed = await sidebarItemGeometry(current(execution))
  assert(revealed.bottomGap >= 0 && revealed.bottomGap <= 1, '同路由切换仅滚动到刚好可见')
  assert(Math.abs(revealed.scrollTop - (clipped.scrollTop - clipped.bottomGap)) <= 1, '最小滚动量等于被裁剪高度')

  await page.goBack()
  await heading('用例与覆盖').waitFor()
  await routes.evaluate((scroller) => { scroller.scrollTop = 0 })
  const outside = await sidebarItemGeometry(link(version))
  assert(outside.bottomGap < -outside.height, '后退目标位于目录可见区下方')
  await page.goBack()
  await heading('版本发布').waitFor()
  const restored = await sidebarItemGeometry(current(version))
  assert(restored.bottomGap >= 0 && restored.bottomGap <= 1, '后退时只滚动到当前目录项刚好可见')
}

export function createDevWorkbenchDensityScenarios({
  assert,
  assertNoHorizontalOverflow,
  outputDir,
  path,
}) {
  return [
    {
      name: 'dev-workbench-action-placement-desktop-light',
      path: '/__dev/customer-config?customer=yoyoosun',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await installPermissionRelationshipMock(page)
        await installDatabaseMigrationFixture(page)
        await installDataPreparationBrowserRoutes(page, createDataPreparationBrowserFixture())
        await page.route(`**${PRODUCT_CHANGE_API}`, (route) => route.fulfill({ json: { records: [] } }))
        await page.route('**/__dev/api/qa/coverage{,/snapshot}', (route) => route.fulfill({ json: {
          status: 'missing', message: '布局验证不包含覆盖报告',
        } }))
      },
      verify: async (page) => {
        const routes = Object.keys(DEV_PAGE_TITLE_BY_ROUTE)
        const withNavigation = new Set([
          '/__dev', '/__dev/development-resources', '/__dev/delivery',
          '/__dev/customer-config', '/__dev/business-chain-audit',
          '/__dev/quality-gates', '/__dev/data-preparation', '/__dev/drill-recovery',
          '/__dev/integration', '/__dev/ui-design', '/__dev/status-flows',
          '/__dev/version-center', '/__dev/version-center/guide', '/__dev/database-migration',
          DEV_PRODUCT_CORE_ROUTE,
        ])
        const measurements = []
        for (const route of routes) {
          await page.goto(new URL(route, page.url()).href)
          const root = page.locator('.erp-dev-workspace-page, .erp-dev-version-guide-page').first()
          await root.locator(':scope > header h1').waitFor()
          if (route === '/__dev/data-preparation') {
            await page.getByRole('tablist', { name: '测试数据视图', exact: true }).waitFor()
          }
          for (const width of [1024, 1280, 1920]) {
            await page.setViewportSize({ width, height: 1080 })
            const geometry = await root.evaluate((element) => {
              const visible = (node) => node.getBoundingClientRect().height > 0
              const header = element.querySelector(':scope > header')
              const headerBox = header.getBoundingClientRect()
              const titleBox = header.querySelector('.erp-dev-page-header__title').getBoundingClientRect()
              const navigation = [...header.querySelectorAll('.erp-dev-page-header__navigation [role="tablist"]')].filter(visible)
              const tools = [...header.querySelectorAll(':scope > .erp-dev-workbench-tools')].filter(visible)
              return {
                sharedHeaders: element.querySelectorAll(':scope > .erp-dev-page-header').length,
                separateNavigation: [...element.querySelectorAll(':scope > .erp-dev-workbench-toolbar [role="tablist"]')].filter(visible).length,
                headerHeight: headerBox.height,
                headerRightGap: element.getBoundingClientRect().right - headerBox.right,
                pagePaddingRight: parseFloat(getComputedStyle(element).paddingRight),
                titleFontSize: getComputedStyle(header.querySelector('h1')).fontSize,
                navigation: navigation.map((nav) => {
                  const box = nav.getBoundingClientRect()
                  const sameRow = Math.abs(box.top + box.height / 2 - titleBox.top - titleBox.height / 2) <= 1
                  return { label: nav.getAttribute('aria-label'), sameRow, left: box.left - headerBox.left, gap: box.left - titleBox.right, top: box.top - headerBox.top, bottom: headerBox.bottom - box.bottom }
                }),
                tools: tools.map((node) => ({ label: node.textContent.trim(), right: headerBox.right - node.getBoundingClientRect().right })),
              }
            })
            assert.equal(geometry.sharedHeaders, 1, `${route}使用一个共享页头`)
            assert(Math.abs(geometry.headerRightGap - geometry.pagePaddingRight) <= 1, `${route}页头铺满内容区，不继承旧宽度上限`)
            assert.equal(geometry.titleFontSize, '18px', `${route}沿用共享标题字号`)
            assert.equal(geometry.separateNavigation, 0, `${route}一级页签合并到页头`)
            assert.equal(geometry.navigation.length, withNavigation.has(route) ? 1 : 0, `${route}保留原有一级导航`)
            if (width === 1920) {
              const maximumHeight = ['/__dev/version-center', '/__dev/docs'].includes(route) ? 96 : 52
              assert(geometry.headerHeight <= maximumHeight, `${route}宽屏页头保持紧凑：${geometry.headerHeight}px`)
            }
            if (['/__dev/quality-gates', '/__dev/data-preparation', '/__dev/drill-recovery', '/__dev/version-center', '/__dev/database-migration', '/__dev/project-skills', '/__dev/permission-relationships'].includes(route)) {
              assert.equal(geometry.tools.length, 1, `${route}保留可见的辅助工具区`)
            }
            for (const nav of geometry.navigation) {
              assert(nav.top >= 4 && nav.bottom >= 4, `${route}导航完整位于页头内：${JSON.stringify(nav)}`)
              if (nav.sameRow) assert(nav.gap >= 8 && nav.gap <= 20, `${route}导航紧接标题：${JSON.stringify(nav)}`)
              else assert(nav.left >= 12 && nav.left <= 14, `${route}换行后从页头左侧开始：${JSON.stringify(nav)}`)
            }
            for (const tools of geometry.tools) {
              assert(tools.right >= 12 && tools.right <= 14, `${route}辅助工具保留在右侧：${JSON.stringify(tools)}`)
            }
            measurements.push({ route, width, ...geometry })
            await assertNoHorizontalOverflow(page, `${route} ${width}px 操作布局`)
          }
          if (withNavigation.has(route)) {
            const nav = root.locator('.erp-dev-page-header__navigation [role="tablist"]')
            if (route === DEV_PRODUCT_CORE_ROUTE) {
              assert.deepEqual(await nav.getByRole('tab').allTextContents(), ['能力目录', '需求变更'])
            }
            const current = await nav.getByRole('tab', { selected: true }).innerText()
            const other = nav.locator('[role="tab"]:not([aria-selected="true"]):not([disabled])').first()
            const strip = await nav.elementHandle()
            const position = () => nav.evaluate((node) => {
              const { x, y, width, height } = node.getBoundingClientRect()
              return { x: x + window.scrollX, y: y + window.scrollY, width, height }
            })
            const before = await position()
            await other.click()
            assert(await strip.evaluate((node) => node.isConnected), `${route}切换保留原页签条`)
            await nav.getByRole('tab', { name: current, exact: true }).click()
            await nav.getByRole('tab', { name: current, exact: true, selected: true }).waitFor()
            const after = await position()
            for (const key of ['x', 'y', 'width', 'height']) assert(Math.abs(before[key] - after[key]) <= 1, `${route}往返恢复导航${key}`)
            await assertNoHorizontalOverflow(page, `${route}页签往返`)
            if (route === DEV_PRODUCT_CORE_ROUTE) {
              await page.setViewportSize({ width: 1024, height: 800 })
              const tabSelector = '.erp-dev-product-core-page > header [aria-label="能力与变更视图"]'
              await verifySlidingMotion(page, assert, tabSelector, 1)
              await verifySlidingMotion(page, assert, tabSelector, 0, true)
            }
          }
          if (route === '/__dev/customer-config') {
            const sections = page.getByRole('tablist', { name: '配置核对内容', exact: true })
            const strip = await sections.elementHandle()
            const before = await sections.boundingBox()
            await page.screenshot({ path: path.join(outputDir, 'workbench-customer-config-4k.png') })
            await sections.getByRole('tab', { name: '流程与策略', exact: true }).click()
            await sections.getByRole('tab', { name: '配置字段', exact: true }).click()
            assert(await strip.evaluate((node) => node.isConnected), '往返切换保留同一核对页签条')
            const after = await sections.boundingBox()
            for (const key of ['x', 'y', 'width', 'height']) assert(Math.abs(before[key] - after[key]) <= 1, `往返切换保持核对页签${key}`)
            await page.setViewportSize({ width: 390, height: 844 })
            await assertNoHorizontalOverflow(page, '客户配置字段核对 390px')
            await page.setViewportSize({ width: 1920, height: 1080 })
          }
        }
        await fs.writeFile(path.join(outputDir, 'workbench-action-placement.json'), JSON.stringify(measurements, null, 2))
        await page.goto(new URL('/__dev/customer-config?customer=unknown', page.url()).href)
        await page.getByRole('heading', { name: '客户配置', exact: true }).waitFor()
        assert.equal(await page.locator('.erp-dev-customer-page > header [role="tablist"]').count(), 0, '无效客户不留下空的任务导航栏')
        await assertNoHorizontalOverflow(page, '无效客户配置')
      },
    },
    ...createDevWorkbenchDirectoryScenarios({ assert, assertNoHorizontalOverflow, outputDir, path }),
    ...createDevDisclosureScenarios({ assert, assertNoHorizontalOverflow, outputDir, path }),
    {
      name: 'dev-workbench-sidebar-selection-desktop-light',
      path: '/__dev',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await page.route('**/__dev/api/qa/coverage{,/snapshot}', (route) => route.fulfill({ json: {
          status: 'missing', message: '导航验证不包含覆盖报告',
        } }))
      },
      verify: async (page) => {
        const nav = page.locator('.erp-dev-workspace-nav')
        const groups = nav.getByRole('group', { name: /工作入口$/u })
        const testing = nav.getByRole('group', { name: '质量验证工作入口', exact: true })
        const testingPrimary = nav.getByRole('link', { name: '验证总览', exact: true })
        const testingViews = page.getByRole('tablist', { name: '验证总览视图', exact: true })
        const testingOverview = testingViews.getByRole('tab', { name: '质量概览', exact: true, selected: true })
        const testingReports = testing.getByRole('link', { name: '用例与覆盖', exact: true })
        const coverageHeading = page.getByRole('heading', { name: '用例与覆盖', exact: true, level: 1 })
        await page.getByRole('heading', { name: '工作总览', exact: true }).waitFor()
        assert.deepEqual(await testing.getByRole('link').allTextContents(), getDevWorkspaceAreaTools(DEV_WORKBENCH_AREA_KEYS.quality).map(({ label }) => label), '首次打开总览时可直接进入测试区工具')
        assert.equal((await assertSidebarSelection(page, assert)).label, '工作总览')
        const groupContents = (menuGroups = groups) => menuGroups.evaluateAll((elements) => elements.map((group) => ({
          name: group.getAttribute('aria-label'),
          links: [...group.querySelectorAll('a')].map((link) => link.textContent.trim()),
        })))
        const expandedMenu = await groupContents()
        assert.deepEqual(expandedMenu.map(({ name }) => name), [
          '业务梳理工作入口', '研发资源工作入口', '质量验证工作入口', '交付实施工作入口',
        ])
        const assertExpandedMenu = async (message) => {
          assert.deepEqual(await groupContents(), expandedMenu, message)
        }
        const testingBox = await testingPrimary.boundingBox()
        const routesBox = await nav.locator('.erp-dev-workspace-nav__routes').boundingBox()
        assert(testingBox.y >= routesBox.y && testingBox.y + testingBox.height <= routesBox.y + routesBox.height, '测试工具在桌面首屏可点击')
        await testingPrimary.click()
        await testingOverview.waitFor()
        assert.equal((await assertSidebarSelection(page, assert)).label, '验证总览')
        await assertExpandedMenu('进入测试验证后各组的二级菜单与顺序保持一致')
        await testingReports.click()
        await coverageHeading.waitFor()
        assert.equal(new URL(page.url()).searchParams.get('view'), 'coverage')
        assert.equal((await assertSidebarSelection(page, assert)).label, '用例与覆盖')
        await assertExpandedMenu('打开测试报告后各组二级入口继续可用')
        await page.goBack()
        await testingOverview.waitFor()
        await assertExpandedMenu('返回测试总览后保留完整二级菜单')
        await page.goBack()
        await page.getByRole('heading', { name: '工作总览', exact: true }).waitFor()
        await assertExpandedMenu('返回总览后保留完整二级菜单')
        assert.equal((await assertSidebarSelection(page, assert)).label, '工作总览')
        await page.goForward()
        await testingOverview.waitFor()
        await page.goForward()
        await coverageHeading.waitFor()
        await page.reload()
        await coverageHeading.waitFor()
        assert.equal((await assertSidebarSelection(page, assert)).label, '用例与覆盖')
        await assertExpandedMenu('刷新测试报告后保留完整二级菜单')

        const primary = nav.getByRole('link', { name: '工作总览', exact: true })
        const secondary = nav.getByRole('link', { name: '能力与变更', exact: true })
        await primary.click()
        await page.getByRole('heading', { name: '工作总览', exact: true }).waitFor()
        const initial = await assertSidebarSelection(page, assert)
        assert.equal(initial.label, '工作总览')
        await assertExpandedMenu('切换责任区后保留完整二级菜单')
        assert.equal(await nav.getByRole('group', { name: '业务梳理工作入口' }).count(), 1)
        assert.equal(await nav.getByRole('button', { name: '页面工具', exact: true }).count(), 0)
        assert.equal(await page.getByRole('group', { name: '页面工具', exact: true }).count(), 0)
        await nav.getByRole('button', { name: '外观与密度', exact: true }).waitFor()
        const originalBox = await secondary.boundingBox()
        await secondary.click()
        await page.getByRole('heading', { name: '产品能力', exact: true }).waitFor()
        const selected = await assertSidebarSelection(page, assert)
        assert.equal(selected.label, '能力与变更')
        assert.deepEqual(selected.appearance, initial.appearance, '两级侧栏共用选中外观')
        assert.deepEqual(await secondary.boundingBox(), originalBox, '切换不改变菜单位置或尺寸')
        await secondary.press('Shift+Tab')
        const focus = await primary.evaluate((element) => ({
          visible: element.matches(':focus-visible'),
          outline: getComputedStyle(element).outlineWidth,
        }))
        assert(focus.visible && focus.outline === '2px', '键盘聚焦仍有清晰边框')
        await primary.press('Enter')
        await page.getByRole('heading', { name: '工作总览', exact: true }).waitFor()
        assert.equal((await assertSidebarSelection(page, assert)).label, '工作总览')
        await page.goBack()
        await page.getByRole('heading', { name: '产品能力', exact: true }).waitFor()
        assert.equal((await assertSidebarSelection(page, assert)).label, '能力与变更')
        await page.reload()
        await page.getByRole('heading', { name: '产品能力', exact: true }).waitFor()
        await assertSidebarSelection(page, assert)
        await assertExpandedMenu('刷新其他责任区后保留完整二级菜单')
        for (const [label, heading] of [
          ['接口与数据', '接口与数据'], ['交付准备', '交付实施'], ['工作总览', '工作总览'], ['能力与变更', '产品能力'],
        ]) {
          await nav.getByRole('link', { name: label, exact: true }).click()
          await page.getByRole('heading', { name: heading, exact: true }).waitFor()
          await assertExpandedMenu(`切换到${label}后保留完整二级菜单`)
          assert.equal((await assertSidebarSelection(page, assert)).label, label)
        }
        await assertNoHorizontalOverflow(page, '效能工作台侧栏选中样式')
        await page.setViewportSize({ width: 1024, height: 640 })
        await testingPrimary.click()
        await testingOverview.waitFor()
        await testingReports.click()
        await coverageHeading.waitFor()
        assert.equal((await assertSidebarSelection(page, assert)).label, '用例与覆盖')
        await assertExpandedMenu('桌面窄窗口的测试专题保留各组二级入口')
        await assertNoHorizontalOverflow(page, '窄窗口测试报告')
        await assertSidebarScrollRestoration(page, nav, assert)
        await page.goForward()
        await coverageHeading.waitFor()
        await page.setViewportSize({ width: 412, height: 820 })
        await page.getByRole('button', { name: '打开工作台导航', exact: true }).click()
        const drawer = page.getByRole('dialog', { name: '开发页面导航', exact: true })
        const drawerGroups = drawer.getByRole('group', { name: /工作入口$/u })
        await drawerGroups.first().waitFor()
        assert.deepEqual(await groupContents(drawerGroups), expandedMenu, '窄屏抽屉与桌面使用完整二级菜单')
        await drawer.getByRole('link', { name: '文档与规范', exact: true }).click()
        await page.waitForURL('**/__dev/docs')
        await drawer.waitFor({ state: 'hidden' })
        await page.setViewportSize({ width: 1024, height: 720 })
        await assertExpandedMenu('从窄屏测试报告直接切到项目文档后仍有完整目录')
      },
    },
    {
      name: 'dev-workbench-density-desktop-light',
      path: '/__dev',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await installPermissionRelationshipMock(page)
        await installDatabaseMigrationFixture(page)
        await page.route('**/__dev/api/qa/coverage{,/snapshot}', (route) => route.fulfill({ json: {
          status: 'missing', message: '当前布局样例没有覆盖报告',
        } }))
      },
      verify: async (page) => {
        const routes = [...DEV_WORKSPACE_NAV_ITEMS, ...DEV_SECONDARY_NAV_ITEMS]
        const measurements = []
        for (const { route, label } of routes) {
          if (new URL(page.url()).pathname !== route) {
            await page.goto(new URL(route, page.url()).href)
          }
          const root = page.locator('.erp-dev-workspace-page')
          await root.locator(':scope > header h1').waitFor()
          if (route === '/__dev/project-skills') {
            await root.locator('.erp-dev-skills__health').waitFor()
          }
          const geometry = await root.evaluate((element) => {
            const header = element.querySelector(':scope > header')
            const headerBox = header.getBoundingClientRect()
            const content = [...element.children].find(
              (child) =>
                child !== header &&
                child.tagName !== 'NAV' &&
                child.getBoundingClientRect().height > 0 &&
                getComputedStyle(child).visibility !== 'hidden'
            )
            const currentRoute = element.querySelector(
              '.erp-dev-workspace-nav [aria-current="page"]'
            )
            const currentStyle = currentRoute
              ? getComputedStyle(currentRoute)
              : null
            return {
              headerHeight: headerBox.height,
              headerAccentWidth: Number.parseFloat(
                getComputedStyle(header).borderInlineStartWidth
              ),
              themedHeader:
                getComputedStyle(header).backgroundColor !==
                getComputedStyle(element).backgroundColor,
              hasExactRoute: Boolean(currentRoute),
              currentRouteDistinct: currentRoute
                ? (() => {
                    const idle = element.querySelector(
                      '.erp-dev-workspace-nav a:not([aria-current])'
                    )
                    const idleStyle = getComputedStyle(idle)
                    return (
                      currentStyle.backgroundColor !==
                        idleStyle.backgroundColor &&
                      currentStyle.color !== idleStyle.color
                    )
                  })()
                : true,
              currentRouteColor: currentStyle?.color,
              currentRouteBackground: currentStyle?.backgroundColor,
              gap: content.getBoundingClientRect().top - headerBox.bottom,
              toolbar: (() => {
                const toolbar = header.querySelector('.erp-dev-page-header__navigation')
                const nav = toolbar?.querySelector('[role="tablist"]')
                if (!nav) return null
                return { height: nav.getBoundingClientRect().height }
              })(),
              headerContext: Boolean(
                header.querySelector('.erp-dev-workbench-header-context')
              ),
              standaloneContext: Boolean(
                element.querySelector(':scope > .erp-dev-delivery-context')
              ),
            }
          })
          measurements.push({ route, label, ...geometry })
          // 多组筛选、配置步骤及固定目标按内容换行，仍只占一个页头。
          const maximumHeaderHeight = [
            '/__dev/customer-config',
            '/__dev/product-core',
            '/__dev/version-center',
          ].includes(route)
            ? 96
            : 52
          assert(
            geometry.headerHeight <= maximumHeaderHeight,
            `${label}页头应保持紧凑：${geometry.headerHeight}px`
          )
          assert(
            geometry.gap >= 7 && geometry.gap <= 9,
            `${label}页头后只保留一层区块间距：${geometry.gap}px`
          )
          assert.equal(
            geometry.headerAccentWidth,
            1,
            `${label}页头应保留细边框`
          )
          assert(geometry.themedHeader, `${label}页头沿用主题内容面`)
          if (geometry.hasExactRoute) {
            assert(geometry.currentRouteDistinct, `${label}当前导航应有主题浅底和文字强调`)
            await assertSidebarSelection(page, assert)
          }
          const headerControls = {
            '/__dev/project-skills': '.erp-dev-skills__health',
          }[route]
          if (headerControls) {
            assert.equal(
              await root.locator(`:scope > header ${headerControls}`).count(),
              1,
              `${label}的检查状态应与标题同组`
            )
          }
          if (route === '/__dev/product-core') {
            assert.equal(await root.locator('header .erp-dev-product-core-toolbar').count(), 0, '页头与能力筛选各自服务相应范围')
            await page.getByRole('tab', { name: '能力清单', exact: true }).click()
            assert.equal(await root.locator('main .erp-dev-product-core-toolbar:visible').count(), 1, '能力筛选位于能力清单正文')
          }
          if (route === '/__dev/project-skills') {
            await assertPlainDirectory(page, '.erp-dev-skills__item', assert)
            const size = await root
              .locator('.erp-dev-skills__item[aria-pressed="true"]')
              .evaluate((element) => Number.parseFloat(
                getComputedStyle(element.querySelector('strong')).fontSize
              ))
            assert(
              size >= 14,
              'Skill 目录保留可读的任务名称'
            )
          }
          if (route === '/__dev/testing') {
            assert.equal(
              await root.locator('.erp-dev-testing-reader__toolbar').count(),
              0,
              '测试执行不应保留空的辅助操作栏'
            )
          }
          if (
            ['/__dev/drill-recovery', '/__dev/database-migration'].includes(
              route
            )
          ) {
            assert(geometry.toolbar, `${label}的页签应并入共享页头`)
            assert(
              geometry.toolbar.height <= 52,
              `${label}合并后的操作栏应保持一行`
            )
            if (route === '/__dev/database-migration') {
              assert.equal(await root.locator('header [aria-label="数据库迁移视图"]').count(), 1, '迁移页签在页头，版本事实继续在内容区可见')
            } else {
              assert(geometry.headerContext, '安全与恢复的客户范围与标题同组')
            }
            await verifySlidingMotion(
              page,
              assert,
              route === '/__dev/drill-recovery'
                ? '.erp-dev-page-header [aria-label="安全与恢复任务"]'
                : '.erp-dev-page-header__navigation [role="tablist"]',
              1
            )
            await verifySlidingMotion(
              page,
              assert,
              route === '/__dev/drill-recovery'
                ? '.erp-dev-page-header [aria-label="安全与恢复任务"]'
                : '.erp-dev-page-header__navigation [role="tablist"]',
              0,
              true
            )
          }
          if (
            [
              '/__dev/customer-config',
              '/__dev/version-center',
              '/__dev/delivery',
            ].includes(route)
          ) {
            assert(geometry.headerContext, `${label}范围应合并到页头`)
            assert.equal(
              geometry.standaloneContext,
              false,
              `${label}不应重复单列范围栏`
            )
          }
          await assertNoHorizontalOverflow(page, label)
        }

        for (const [route, action] of [
          ['/__dev/drill-recovery', '核验目标'],
          ['/__dev/version-center', '刷新状态'],
        ]) {
          await page.goto(new URL(`${route}?customer=unknown`, page.url()).href)
          await page.getByText('未登记甲方：unknown', { exact: true }).waitFor()
          assert.equal(
            await page
              .getByRole('button', { name: action, exact: true })
              .isEnabled(),
            false
          )
          const warning = page.locator('.erp-dev-customer-scope > .ant-alert')
          const geometry = await warning.evaluate((element) => {
            const parent = element
              .closest('.erp-dev-workbench-toolbar, header')
              .getBoundingClientRect()
            const alert = element.getBoundingClientRect()
            return {
              bottom: alert.bottom,
              parentBottom: parent.bottom,
              clipped: element.scrollHeight > element.clientHeight + 1,
            }
          })
          assert(
            geometry.bottom <= geometry.parentBottom + 1 && !geometry.clipped,
            '合并范围后仍需完整显示无效客户警告'
          )
          await assertNoHorizontalOverflow(page, `${route} 无效客户`)
        }

        await page.goto(new URL('/__dev?view=tools', page.url()).href)
        const directory = page.getByRole('table', { name: '全部开发工具' })
        await directory.locator('tbody tr').first().waitFor()
        const rows = await directory
          .locator('tbody tr')
          .evaluateAll((elements) =>
            elements.map((element) => element.getBoundingClientRect().height)
          )
        assert(rows.length > 0)
        assert(
          rows.every((height) => height <= 44),
          '工具目录应使用紧凑行高'
        )
        await page
          .getByRole('textbox', { name: '搜索全部开发工具' })
          .fill('不存在的工具名称')
        await page
          .getByRole('textbox', { name: '搜索全部开发工具' }).press('Enter')
        await page.getByText('没有匹配的工具', { exact: true }).waitFor()
        await page
          .getByRole('button', { name: '清除筛选', exact: true })
          .first()
          .click()
        await directory.waitFor()

        await page.goto(
          new URL('/__dev/status-flows?view=chain&chain=all', page.url()).href
        )
        const guide = page.locator('.erp-dev-fulfillment-guide')
        await guide.waitFor()
        await assertFulfillmentChainGeometry(guide)
        const chain = await guide.evaluate((element) => ({
          height: element.getBoundingClientRect().height,
          cards: [...element.querySelectorAll('[data-stage-card]')].map(
            (card) => card.getBoundingClientRect().height
          ),
          details: [...element.querySelectorAll('[data-stage-card]')].map((card) => {
            const stage = card.closest('[data-chain-stage]')
            const entry = stage.querySelector('[data-stage-exception]')
            return {
              stage: stage.dataset.chainStage,
              height: card.getBoundingClientRect().height,
              exceptionHeight: entry?.getBoundingClientRect().height || null,
              exceptionGap: entry ? entry.getBoundingClientRect().top - card.getBoundingClientRect().bottom : null,
            }
          }),
        }))
        await fs.writeFile(path.join(outputDir, 'dev-density-chain-geometry.json'), `${JSON.stringify(chain, null, 2)}\n`)
        assert(chain.height <= 760, '桌面总链应在一屏内保留主要结构')
        assert(
          chain.cards.every((height) => height >= 52 && height <= 88),
          '正常入口遵循 52px 最小高度，保留标题与完整点击区域'
        )
        assert(chain.details.every((item) => item.exceptionGap === null || item.exceptionGap >= 8), '异常入口在主按钮外保留间距')
        await assertNoHorizontalOverflow(page, '压缩后的业务链')

        for (const route of [
          '/__dev',
          '/__dev/product-core',
          '/__dev/customer-config',
          '/__dev/drill-recovery',
          '/__dev/project-skills',
        ]) {
          await page.setViewportSize({ width: 1024, height: 800 })
          await page.goto(new URL(route, page.url()).href)
          await page.locator('.erp-dev-workspace-page > header h1').waitFor()
          await assertNoHorizontalOverflow(page, `${route} 窄窗口换行`)
        }
        await fs.writeFile(
          path.join(outputDir, 'workbench-layout-metrics.json'),
          JSON.stringify(measurements, null, 2)
        )
        await page.setViewportSize({ width: 1920, height: 1080 })
        for (const [route, name] of [
          ['/__dev', 'overview'],
          ['/__dev/product-core', 'product-core'],
          ['/__dev/customer-config', 'customer'],
          ['/__dev/drill-recovery', 'recovery'],
          ['/__dev/project-skills', 'skills'],
        ]) {
          await page.goto(new URL(route, page.url()).href)
          await page.locator('.erp-dev-workspace-page > header h1').waitFor()
          if (name === 'skills') {
            await page.locator('.erp-dev-skills__health').waitFor()
          }
          await page.screenshot({
            path: path.join(outputDir, `workbench-${name}-native.png`),
            fullPage: false,
          })
        }
      },
    },
  ]
}
