import fs from 'node:fs/promises'
import { chooseWorkspaceTool } from './devWorkspaceNavigation.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { readButtonGroupSpacing } from './buttonSpacingAssertions.mjs'
import { checkToolbarGroups } from './businessTableAssertions.mjs'
import { assertContentTabAffordance } from './controlAffordanceAssertions.mjs'
import {
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_SECONDARY_NAV_ITEMS,
  DEV_UI_DESIGN_ROUTE,
  DEV_VERSION_GUIDE_ROUTE,

  DEV_WORKSPACE_NAV_ITEMS,
} from '../../src/dev-workbench/config/devRoutes.mjs'
import { PRODUCT_CHANGE_API } from '../../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
import { resolveDevWorkspaceTool } from '../../src/dev-workbench/config/devWorkspaceTools.mjs'
import { installPermissionRelationshipMock } from './permissionRelationshipScenarios.mjs'
import { erpPreviewExpectedConsoleErrors } from './devERPDesignPreviewScenarios.mjs'
import { installDatabaseMigrationFixture } from './devDeliveryWorkspaceScenarios.mjs'
import { createDataPreparationBrowserFixture, installDataPreparationBrowserRoutes } from './devDataPreparationScenarios.mjs'
import { assertFulfillmentChainGeometry } from './fulfillmentChainAssertions.mjs'
import { verifyMobileNavigationMotion as verifySlidingMotion } from './slidingMotionAssertions.mjs'
import { createDevDisclosureScenarios } from './devDisclosureScenarios.mjs'
import { assertPlainDirectory, createDevWorkbenchDirectoryScenarios } from './devWorkbenchDirectoryScenarios.mjs'

// 用实页区分组内、组间和换行。分隔不能占用点击区域或碰到下一行。
async function verifyOperationGroups(page, assert, outputDir) {
  for (const [path, count] of [
    ['/__dev/docs', 1],
    ['/__dev/permission-relationships', 2],
    ['/__dev/product-core', 2],
    ['/__dev/integration', 1],
    ['/__dev/flow-explorer', 2],
    ['/__dev/flow-explorer?library=all', 2],
    ['/__dev/flow-explorer?scene=production_to_inventory', 2],
    ['/__dev/flow-explorer?chain=purchase_to_inventory', 2],
    ['/__dev/ui-design?page=controls&control=workbench-layout', 1],
    ['/__dev/database-migration', 0],
  ]) {
    await page.goto(new URL(path, page.url()).href)
    const area = page.locator('[data-workbench-area="operations"]:visible, [data-workbench-list]:visible').first()
    await area.waitFor()
    if (path === '/__dev/flow-explorer' || path === '/__dev/flow-explorer?chain=purchase_to_inventory') {
      await page.locator('.erp-diagram-view-controls .erp-map-summary').waitFor()
      await area.getByRole('tablist', { name: '建模内容' }).waitFor()
      await area.locator('.erp-formula-ref').waitFor()
    }
    const atlas = path === '/__dev/flow-explorer'
    const query = atlas ? area.getByRole('searchbox', { name: '查找工位、权限或表名' })
      : path === '/__dev/product-core' ? area.getByRole('textbox', { name: '搜索需求变更' }) : null
    const input = await query?.elementHandle()
    if (query) await query.fill('采购')
    for (const width of atlas ? [1920, 1280, 390, 1440] : [1920, 390, 1440]) {
      await page.setViewportSize({ width, height: 1080 })
      await waitForFiniteAnimations(page, { selector: '[data-workbench-area="operations"], [data-workbench-list]' })
      const result = await area.evaluate((panel) => {
        const lines = [...panel.querySelectorAll('[data-toolbar-divider]')].filter((item) => item.offsetWidth)
        const invalid = lines.filter((item) => {
          const style = getComputedStyle(item, '::before')
          const box = item.getBoundingClientRect()
          const x = box.left + parseFloat(style.left)
          const y = box.top + box.height / 2
          const neighbor = [...item.parentElement.children].some((peer) => {
            const other = peer.getBoundingClientRect()
            return other.width && other.right <= x && other.top <= y && y <= other.bottom
          })
          return !neighbor || style.width !== '1px' || style.height !== '22px' ||
            style.pointerEvents !== 'none' || Math.abs(parseFloat(style.top) + 11 - box.height / 2) > 1
        })
        const controls = [...panel.querySelectorAll('.erp-search-input, .erp-sliding-segmented, .erp-filter-chip, .erp-anchored-control-trigger, .app-select, .erp-business-toolbar-button')]
          .filter((item) => item.offsetWidth).map((item) => item.getBoundingClientRect())
        return {
          count: lines.length,
          invalid: invalid.map((item) => item.className),
          heights: controls.map((box) => box.height),
          centers: controls.map((box) => box.top + box.height / 2),
          overflow: panel.scrollWidth - panel.clientWidth,
        }
      })
      const label = `${path} ${width}`
      await checkToolbarGroups(page, label)
      if (query) {
        assert.equal(await query.evaluate((node, original) => node === original, input), true, `${label} 保持输入框挂载`)
        assert.equal(await query.inputValue(), '采购', `${label} 缩放不丢查询`)
      }
      if (atlas && width >= 768) {
        const rows = await area.locator('[data-toolbar-groups]').first().evaluate((bar) =>
          [...bar.children].filter((group) => group.offsetWidth)
            .map((group) => [group.dataset.toolbarGroup, Math.round(group.getBoundingClientRect().top)]))
        assert.deepEqual(rows.map(([kind]) => kind), ['view', 'controls', 'tools'], `${label} 视图、查询和公式依据分组`)
        const [, controls, tools] = rows
        assert.equal(controls[1], tools[1], `${label} 公式依据跟随查询组`)
        assert.equal(new Set(rows.map(([, top]) => top)).size, width === 1280 ? 2 : 1, `${label} 按画布净宽换行并恢复`)
        await area.screenshot({ path: `${outputDir}/model-toolbar-${width}.png` })
      }
      const groups = await readButtonGroupSpacing(page)
      assert.deepEqual(groups.errors, [], `${label} 同组按钮间距`)
      if (path.includes('control=workbench-layout')) {
        const sample = await readButtonGroupSpacing(page.locator('[data-demo-workbench-area="operations"]'))
        assert.deepEqual(sample.gaps, [8], '各步输入和结果整组靠右，组内间距保持 8px')
      }
      assert.deepEqual(result.invalid, [], `${label} 同排组间居中短线`)
      assert(result.overflow <= 1, `${label} 操作区不溢出`)
      if (width === 1920) assert.equal(result.count, count, `${label} 按操作组分隔`)
      if (path === '/__dev/docs' || path === '/__dev/permission-relationships') {
        if (path === '/__dev/docs') assert.equal(result.heights.length, 5, `${label} 搜索、范围快切、高频快筛与筛选入口`)
        else assert(result.heights.length >= 4, `${label} 保留权限查询和视图控件`)
        if (width === 390) {
          assert.equal(result.count, 0, `${label} 换行不留线`)
          assert(result.heights.every((height) => height >= 44), `${label} 触控尺寸`)
        } else {
          assert(result.heights.every((height) => height === 36), `${label} 控件等高`)
          assert(Math.max(...result.centers) - Math.min(...result.centers) <= 1, `${label} 同排垂直居中`)
          assert.equal(result.count, count, `${label} 放宽后恢复分组`)
        }
      }
    }
    await input?.dispose()
  }
  await page.setViewportSize({ width: 1920, height: 1080 })
}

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
  const version = '执行与证据'
  const coverage = '改动核对'
  const execution = '质量门禁'
  await page.setViewportSize({ width: 1280, height: 640 })
  const navHeight = (await routes.boundingBox()).height
  const row = await sidebarItemGeometry(link(version))
  const height = Math.round(640 - navHeight + row.height * 3)
  await page.setViewportSize({ width: 1280, height })
  await page.goto(new URL('/__dev/business-chain-audit', page.url()).href)
  await heading(version).waitFor()
  const initial = await sidebarItemGeometry(current(version))
  assert(initial.scrollTop > 0 && initial.topGap >= 0 && initial.bottomGap >= 0, '首次直达显示当前目录项')

  const box = await routes.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 4)
  await page.waitForFunction((initialScrollTop) => document.querySelector('.erp-dev-workspace-nav__routes').scrollTop > initialScrollTop, initial.scrollTop)
  const before = await sidebarItemGeometry(link(coverage))
  assert(before.topGap >= 0 && before.bottomGap >= 0, '手动滚动后报告入口已完整可见')
  // locator.click() scrolls the target into view before clicking.
  await page.mouse.click(before.x, before.y)
  await heading(coverage).waitFor()
  assert.equal((await sidebarItemGeometry(current(coverage))).scrollTop, before.scrollTop, '跨页保留可见目录项的手动滚动位置')

  await page.goBack()
  await heading(version).waitFor()
  assert.equal((await sidebarItemGeometry(current(version))).scrollTop, before.scrollTop, '后退到可见目录项时保留原位')
  await page.goForward()
  await heading(coverage).waitFor()
  assert.equal((await sidebarItemGeometry(current(coverage))).scrollTop, before.scrollTop, '前进到可见目录项时保留原位')
  const tabs = page.getByRole('tablist', { name: '改动核对视图', exact: true })
  await tabs.getByRole('tab', { name: '风险与缺口', exact: true }).click()
  await tabs.getByRole('tab', { name: '风险与缺口', selected: true, exact: true }).waitFor()
  assert.equal((await sidebarItemGeometry(current(coverage))).scrollTop, before.scrollTop, '专题切签时持续使用同一目录位置')
  await page.goBack()
  await tabs.getByRole('tab', { name: '本次验证', selected: true, exact: true }).waitFor()
  assert.equal((await sidebarItemGeometry(current(coverage))).scrollTop, before.scrollTop, '从页签返回仍使用同一目录位置')

  await link(execution).evaluate((item) => {
    const scroller = item.closest('.erp-dev-workspace-nav__routes')
    scroller.scrollTop += item.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom - 12
  })
  const clipped = await sidebarItemGeometry(link(execution))
  assert(clipped.topGap > 0 && clipped.bottomGap < 0 && clipped.bottomGap > -clipped.height, '质量门禁入口被底边部分裁剪')
  await page.mouse.click(clipped.x, clipped.y)
  await heading(execution).waitFor()
  const revealed = await sidebarItemGeometry(current(execution))
  assert(revealed.bottomGap >= 0 && revealed.bottomGap <= 1, '切换仅滚动到刚好可见')
  assert(Math.abs(revealed.scrollTop - (clipped.scrollTop - clipped.bottomGap)) <= 1, '最小滚动量等于被裁剪高度')

  await page.goBack()
  await heading(coverage).waitFor()
  await routes.evaluate((scroller) => { scroller.scrollTop = 0 })
  const outside = await sidebarItemGeometry(link(version))
  assert(outside.bottomGap < -outside.height, '后退目标位于目录可见区下方')
  await page.goBack()
  await heading(version).waitFor()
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
      expectedConsoleErrorPatterns: erpPreviewExpectedConsoleErrors,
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
        const routes = [...Object.keys(DEV_PAGE_TITLE_BY_ROUTE), '/__dev/flow-explorer?scene=production_to_inventory']
        const withNavigation = new Set(routes.filter((route) => {
          const { pathname, search } = new URL(route, page.url())
          const selection = resolveDevWorkspaceTool(pathname, search)
          return selection?.tool.views.length > 1 && !selection.view.standaloneDocument
        }))
        withNavigation.add('/__dev')
        const measurements = []
        for (const route of routes) {
          await page.goto(new URL(route, page.url()).href)
          const guide = route === DEV_VERSION_GUIDE_ROUTE
          const root = page.locator(guide ? '.erp-dev-version-guide-page' : '.erp-dev-workspace-page').first()
          if (guide) await root.getByRole('heading', { name: '发布指引', exact: true }).waitFor()
          await root.locator('.erp-dev-page-header h1').waitFor()
          if (route === '/__dev/flow-explorer' || route === '/__dev') {
            await root.locator('.erp-model-page [data-fulfillment-chain]').waitFor()
          }
          for (const width of [1024, 1280, 1440, 1920]) {
            await page.setViewportSize({ width, height: 1080 })
            const geometry = await root.evaluate((element) => {
              const visible = (node) => node.getBoundingClientRect().height > 0
              const header = element.querySelector('.erp-dev-page-header')
              const headerBox = header.getBoundingClientRect()
              const titleBox = header.querySelector('.erp-dev-page-header__title').getBoundingClientRect()
              const pageGap = parseFloat(getComputedStyle(element).getPropertyValue('--erp-page-gap'))
              const headerFill = getComputedStyle(header).backgroundColor
              const operations = [...element.querySelectorAll('[data-workbench-area="operations"]')].filter(visible)
              const unpainted = operations.filter((area) => getComputedStyle(area).backgroundColor !== headerFill)
              const [commands] = operations
              // 背景和区块间距属于内容外框，内部的图形绘图区可以透明。
              const drawing = [...element.querySelectorAll('[data-workbench-area="content"]')].find(visible)
              const sceneGaps = commands && drawing ? [
                commands.getBoundingClientRect().top - headerBox.bottom,
                drawing.getBoundingClientRect().top - commands.getBoundingClientRect().bottom,
              ] : null
              const navigation = [...header.querySelectorAll('.erp-dev-page-header__navigation [role="tablist"]')].filter(visible)
              const tools = [...header.querySelectorAll(':scope > .erp-dev-workbench-tools')].filter(visible)
              return {
                pageGap,
                unpainted: unpainted.map((area) => area.className),
                headerFill,
                sceneGaps,
                drawingFill: drawing && getComputedStyle(drawing).backgroundColor,
                // 只检查操作槽中的独立按钮。搜索、目录和表格等复合控件自行管理内部尺寸。
                actions: [...element.querySelectorAll(
                  ':is(.erp-workbench-toolbar__controls, .erp-workbench-toolbar__actions, .erp-workbench-toolbar__tools, [data-workbench-area="operations"]) > :is(.ant-btn, button, a[href])'
                )].filter(visible).map((button) => ({
                  label: button.getAttribute('aria-label') || button.textContent.trim(),
                  standard: button.matches('.erp-business-toolbar-button:is(.ant-btn-primary, .ant-btn-default)') ||
                    (button.matches('button.erp-formula-ref[aria-expanded]') && getComputedStyle(button).paddingInlineStart === '12px'),
                  height: button.getBoundingClientRect().height,
                })),
                sharedHeaders: element.querySelectorAll('.erp-dev-page-header').length,
                separateNavigation: [...element.querySelectorAll(':scope > .erp-dev-workbench-toolbar [role="tablist"]')].filter(visible).length,
                headingInset: header.querySelector('h1').getBoundingClientRect().left - headerBox.left,
                headerPadding: [getComputedStyle(header).paddingTop, getComputedStyle(header).paddingBottom],
                operationHeights: [...element.querySelectorAll(
                  '[data-workbench-area="operations"] :is(.erp-navigation-tabs--boxed > [role="tab"], .erp-formula-ref, .erp-business-toolbar-button:not(.ant-btn-sm))'
                )].filter(visible).map((node) => node.getBoundingClientRect().height),
                decorations: header.querySelectorAll('[class$="header__icon"]').length,
                compactCanvas: header.hasAttribute('data-compact-canvas'),
                operationHeight: commands?.getBoundingClientRect().height,
                headerHeight: headerBox.height,
                headerRightGap: element.getBoundingClientRect().right - headerBox.right,
                pagePaddingRight: parseFloat(getComputedStyle(element).paddingRight),
                titleFontSize: getComputedStyle(header.querySelector('h1')).fontSize,
                navigation: navigation.map((nav) => {
                  const box = nav.getBoundingClientRect()
                  const sameRow = Math.abs(box.top + box.height / 2 - titleBox.top - titleBox.height / 2) <= 1
                  return { label: nav.getAttribute('aria-label'), height: box.height, sameRow, left: box.left - headerBox.left, gap: box.left - titleBox.right, top: box.top - headerBox.top, bottom: headerBox.bottom - box.bottom }
                }),
                tools: tools.map((node) => ({
                  right: headerBox.right - node.getBoundingClientRect().right,
                  entries: [...node.children].map((tool) => {
                    if (tool.matches('[aria-label="GitLab"]')) return 'GitLab'
                    if (tool.matches('.erp-dev-workspace-search')) return '全局搜索'
                    if (tool.matches('button[data-page-refresh][aria-label][title]')) return '刷新'
                    return tool.outerHTML.slice(0, 120)
                  }),
                })),
              }
            })
            assert.equal(geometry.headerFill, 'rgb(255, 255, 255)', `${route} 浅色页头使用白色内容面`)
            assert.deepEqual(geometry.unpainted, [], `${route} 独立操作区与页头使用同一表面色`)
            if (route === '/__dev/flow-explorer' || route === '/__dev/flow-explorer?scene=production_to_inventory') {
              assert.equal(geometry.drawingFill, geometry.headerFill, '流程图内容使用同一表面色')
              assert(geometry.pageGap > 0 && geometry.sceneGaps?.every((gap) => Math.abs(gap - geometry.pageGap) <= 1), `建模工作台三块间距应一致：${geometry.sceneGaps}`)
            }
            assert.deepEqual(geometry.headerPadding, ['0px', '0px'])
            assert(Math.abs(geometry.headingInset - 13) <= 1, `${route}标题与页头左内边缘对齐`)
            assert(geometry.operationHeights.every((height) => Math.abs(height - 36) <= 1), `${route}操作区控件高度 ${geometry.operationHeights}`)
            assert.equal(geometry.decorations, 0, '工具页标题不重复侧栏图标')
            assert.equal(geometry.sharedHeaders, 1, `${route}使用一个共享页头`)
            assert(Math.abs(geometry.headerRightGap - geometry.pagePaddingRight) <= 1, `${route}页头铺满内容区，不继承旧宽度上限`)
            assert.equal(geometry.titleFontSize, '18px', `${route}沿用共享标题字号`)
            assert.equal(geometry.separateNavigation, 0, `${route}一级页签合并到页头`)
            assert.equal(geometry.navigation.length, withNavigation.has(route) ? 1 : 0, `${route}保留原有一级导航`)
            if (width === 1920) {
              if (['/__dev', '/__dev/flow-explorer'].includes(route)) {
                assert.equal(geometry.compactCanvas, true)
                assert.equal(geometry.operationHeight, 50)
              }
              assert.equal(geometry.headerHeight, geometry.compactCanvas ? 44 : 48, `${route}宽屏统一页头高度`)
            }
            if (['/__dev/quality-gates', '/__dev/drill-recovery', '/__dev/version-center', '/__dev/database-migration', '/__dev/project-skills', '/__dev/permission-relationships'].includes(route)) {
              assert.equal(geometry.tools.length, 1, `${route}保留可见的辅助工具区`)
            }
            for (const nav of geometry.navigation) {
              const inset = 1
              assert(nav.height >= (geometry.compactCanvas ? 42 : 45), `${route}一级页签铺满页头内侧`)
              assert(nav.top >= inset && nav.bottom >= inset, `${route}导航完整位于页头内：${JSON.stringify(nav)}`)
              if (nav.sameRow) assert(nav.gap >= 8 && nav.gap <= 20, `${route}导航紧接标题：${JSON.stringify(nav)}`)
              else assert(nav.left >= 12 && nav.left <= 14, `${route}换行后从页头左侧开始：${JSON.stringify(nav)}`)
            }
            for (const tools of geometry.tools) {
              assert.deepEqual(tools.entries, tools.entries.length === 2 ? ['GitLab', '全局搜索'] : ['GitLab', '全局搜索', '刷新'], `${route} 顶栏只收通用工具和唯一的当前视图刷新`)
              assert(tools.right >= 12 && tools.right <= 14, `${route}辅助工具保留在右侧：${JSON.stringify(tools)}`)
            }
            measurements.push({ route, width, ...geometry })
            await assertNoHorizontalOverflow(page, `${route} ${width}px 操作布局`)
          }
          if (withNavigation.has(route)) {
            const nav = root.locator('.erp-dev-page-header__navigation [role="tablist"]')
            const current = await nav.getByRole('tab', { selected: true }).innerText()
            await assertContentTabAffordance(nav)
            const other = nav.locator('[role="tab"]:not([aria-selected="true"]):not([disabled])').first()
            const strip = await nav.elementHandle()
            const position = async () => {
              await waitForFiniteAnimations(page, { selector: '.erp-dev-page-header' })
              return nav.evaluate((node) => {
                const { x, y, width, height } = node.getBoundingClientRect()
                return { x: x + window.scrollX, y: y + window.scrollY, width, height }
              })
            }
            const before = await position()
            const source = new URL(page.url())
            const sourceView = resolveDevWorkspaceTool(source.pathname, source.search, source.hash)
            const href = await other.getAttribute('href')
            const destination = href && new URL(href, page.url())
            const otherLabel = await other.innerText()
            await other.click()
            if (destination && destination.pathname !== source.pathname) {
              await page.waitForURL((url) => url.pathname === destination.pathname)
              await page.getByRole('tab', { name: otherLabel, exact: true, selected: true }).first().waitFor()
              await page.goBack()
              await page.waitForURL((url) => url.pathname === source.pathname)
            } else {
              await nav.getByRole('tab', { name: otherLabel, exact: true, selected: true }).waitFor()
              assert(await strip.evaluate((node) => node.isConnected), `${route}切换保留原页签条`)
              // 子视图和主视图共用页签。点击主签会回到默认画布，须按原地址核对同一视图。
              if (sourceView?.view.primaryLabel) {
                await page.goBack()
                await page.waitForURL(source.href)
              } else {
                await nav.getByRole('tab', { name: current, exact: true }).click()
              }
            }
            await strip.dispose()
            await nav.getByRole('tab', { name: current, exact: true, selected: true }).waitFor()
            await assertContentTabAffordance(nav)
            const after = await position()
            for (const key of ['x', 'y', 'width', 'height']) assert(Math.abs(before[key] - after[key]) <= 1, `${route}往返恢复导航${key}，切换前 ${before[key]}，返回后 ${after[key]}`)
            await assertNoHorizontalOverflow(page, `${route}页签往返`)
          }
          if (route === DEV_UI_DESIGN_ROUTE) {
            // 预览只在首次选中时加载。实际打开沙箱，再检查预览操作与预期的连接拦截。
            await root.getByRole('tab', { name: '可交互设计', exact: true }).click()
            await root.frameLocator('iframe.erp-dev-erp-design-frame').locator('#root[data-erp-path]').waitFor({ state: 'attached' })
            const reset = root.getByRole('button', { name: '重置演示', exact: true })
            assert.equal(await reset.evaluate((node) => node.matches('.erp-business-toolbar-button') && node.getBoundingClientRect().height === 36), true)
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
        await verifyOperationGroups(page, assert, outputDir)
        await fs.writeFile(path.join(outputDir, 'workbench-action-placement.json'), JSON.stringify(measurements, null, 2))
        const inconsistent = measurements.flatMap(({ route, width, actions }) => actions
          .filter((action) => !action.standard || action.height !== 36)
          .map((action) => ({ route, width, ...action })))
        assert.deepEqual(inconsistent, [], '操作区独立按钮应与样例等高')
        await page.goto(new URL('/__dev/customer-config?customer=unknown', page.url()).href)
        await page.getByRole('heading', { name: '客户配置', exact: true }).waitFor()
        assert.equal(await page.locator('.erp-dev-customer-page > .erp-dev-page-header [role="tablist"]').count(), 0, '无效客户不留下空的任务导航栏')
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
        const domains = {
          业务地图: ['建模工作台', '需求变更', '岗位与任务'],
          规则与契约: ['规则与事实', '接口与数据', '设计与组件'],
          质量与回执: ['用例与覆盖', '改动核对', '执行与证据', '质量门禁'],
          配置与版本: ['客户配置', '版本与发布', '交付核对', '安全与恢复'],
          知识与协作: ['文档与规范', 'Agent 规范与约束', '网络与存储'],
        }
        const checkDomains = async () => {
          const groups = nav.locator('.erp-dev-workspace-nav__group')
          assert.deepEqual(await groups.locator('.erp-dev-workspace-nav__area').allTextContents(), Object.keys(domains))
          assert.deepEqual(await nav.locator('.erp-dev-workspace-nav__routes a').allTextContents(), Object.values(domains).flat())
          assert.equal(await nav.locator('.erp-dev-workspace-nav__routes button').count(), 0)
          for (const [name, labels] of Object.entries(domains)) {
            const group = nav.getByRole('group', { name: `${name}工作入口`, exact: true })
            assert.deepEqual(await group.getByRole('link').allTextContents(), labels)
          }
          await page.locator('.erp-dev-workspace-nav:not([aria-busy="true"])').waitFor()
          const selected = await assertSidebarSelection(page, assert)
          const title = page.locator('.erp-dev-page-header h1:visible')
          await title.waitFor()
          assert.equal(selected.label, await title.innerText())
          assert.equal(await page.locator('.erp-dev-page-header__title [aria-haspopup="menu"]').count(), 0)
          return selected
        }
        const heading = (name) => page.getByRole('heading', { name, exact: true, level: 1 }).waitFor()
        await heading('建模工作台')
        assert.equal(new URL(page.url()).pathname, '/__dev/flow-explorer')
        const initial = await checkDomains()
        assert.equal(initial.label, '建模工作台')
        assert.equal(new Set(Object.values(domains).flat()).size, 17)
        await nav.getByRole('button', { name: '外观与密度', exact: true }).waitFor()
        assert.equal(await nav.getByRole('button', { name: '收起控制台菜单' }).count(), 0)
        assert.equal(await page.getByRole('group', { name: '页面工具', exact: true }).count(), 0)
        const primary = nav.getByRole('link', { name: '建模工作台', exact: true })
        const secondary = nav.getByRole('link', { name: '需求变更', exact: true })
        const originalBox = await primary.boundingBox()
        await secondary.press('Enter')
        await heading('需求变更')
        const selected = await checkDomains()
        assert.equal(selected.label, '需求变更')
        assert.deepEqual(selected.appearance, initial.appearance, '域内切换保留侧栏选中外观')
        assert.deepEqual(await primary.boundingBox(), originalBox, '切换不改变菜单位置或尺寸')
        await primary.press('Tab')
        await secondary.press('Shift+Tab')
        assert(await primary.evaluate((el) => el.matches(':focus-visible') && getComputedStyle(el).outlineWidth === '2px'))
        await primary.press('Enter')
        await heading('建模工作台')
        await page.goBack()
        await heading('需求变更')
        await page.reload()
        await heading('需求变更')
        await checkDomains()
        for (const [name] of Object.values(domains)) {
          const link = nav.getByRole('link', { name, exact: true })
          const box = await link.boundingBox()
          const routes = await nav.locator('.erp-dev-workspace-nav__routes').boundingBox()
          assert(box.y >= routes.y && box.y + box.height <= routes.y + routes.height, '工作域在桌面首屏可点击')
          await link.click()
          await heading(name)
          assert.equal((await checkDomains()).label, name)
        }
        await assertNoHorizontalOverflow(page, '研发控制台侧栏选中样式')
        await page.setViewportSize({ width: 1024, height: 640 })
        await chooseWorkspaceTool(page, '用例与覆盖')
        await heading('用例与覆盖')
        assert.equal(new URL(page.url()).searchParams.get('view'), 'matrix')
        await chooseWorkspaceTool(page, '改动核对')
        await heading('改动核对')
        await checkDomains()
        await page.goBack()
        await heading('用例与覆盖')
        await page.goForward()
        await heading('改动核对')
        await page.reload()
        await heading('改动核对')
        assert.equal((await checkDomains()).label, '改动核对')
        await assertNoHorizontalOverflow(page, '窄窗口测试报告')
        await assertSidebarScrollRestoration(page, nav, assert)
        await page.setViewportSize({ width: 1024, height: 640 })
        await page.goForward()
        await heading('改动核对')
        await chooseWorkspaceTool(page, '用例与覆盖')
        await heading('用例与覆盖')
        await page.setViewportSize({ width: 412, height: 820 })
        await page.getByRole('button', { name: '打开控制台导航', exact: true }).click()
        const drawer = page.getByRole('dialog', { name: '开发页面导航', exact: true })
        const drawerGroups = drawer.getByRole('group', { name: /工作入口$/u })
        await drawerGroups.first().waitFor()
        assert.equal(await drawerGroups.count(), 5)
        for (const [name, labels] of Object.entries(domains)) {
          const group = drawer.getByRole('group', { name: `${name}工作入口`, exact: true })
          assert.deepEqual(await group.getByRole('link').allTextContents(), labels)
        }
        await drawer.getByRole('link', { name: '文档与规范', exact: true }).click()
        await page.waitForURL('**/__dev/docs')
        await drawer.waitFor({ state: 'hidden' })
        await heading('文档与规范')
        await page.setViewportSize({ width: 1024, height: 720 })
        await checkDomains()
      },
    },
    {
      name: 'dev-workbench-density-desktop-light',
      expectedConsoleErrorPatterns: erpPreviewExpectedConsoleErrors,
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
          if (route === '/__dev/ui-design') {
            const preview = await page.request.get(new URL('/erp-design-preview.html', page.url()).href)
            assert.match(preview.headers()['content-security-policy'], /connect-src 'none'/u)
          }
          const root = page.locator('.erp-dev-workspace-page')
          await root.locator('.erp-dev-page-header h1').waitFor()
          if (route === '/__dev/project-skills') {
            await root.getByRole('region', { name: '当前 Skill 详情' }).waitFor()
          }
          const geometry = await root.evaluate((element) => {
            const header = element.querySelector('.erp-dev-page-header')
            const headerBox = header.getBoundingClientRect()
            const content = [...header.parentElement.children].find(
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
              pageGap: Number.parseFloat(getComputedStyle(element).getPropertyValue('--erp-page-gap')),
              gap: content.getBoundingClientRect().top - headerBox.bottom,
              toolbar: (() => {
                const toolbar = header.querySelector('.erp-dev-page-header__navigation')
                const nav = toolbar?.querySelector('[role="tablist"]')
                if (!nav) return null
                return { height: nav.getBoundingClientRect().height }
              })(),
              headerContext: Boolean(
                header.querySelector('.erp-dev-workbench-scope, .erp-dev-customer-scope, .ant-tag, [role="status"]')
              ),
              standaloneContext: Boolean(
                element.querySelector(':scope > .erp-dev-delivery-context')
              ),
            }
          })
          measurements.push({ route, label, ...geometry })
          const maximumHeaderHeight = 48
          assert.equal(geometry.headerContext, false, `${label}页头不承载客户范围`)
          if (['/__dev/customer-config', '/__dev/drill-recovery', '/__dev/delivery', '/__dev/version-center'].includes(route)) {
            const scope = root.locator('[data-workbench-area="operations"]:visible :is(.erp-dev-customer-context, .erp-dev-customer-scope)')
            assert.equal(await scope.count(), 1, `${label}在操作区只展示一组客户范围`)
          }
          assert(
            geometry.headerHeight <= maximumHeaderHeight,
            `${label}页头应保持紧凑：${geometry.headerHeight}px`
          )
          assert(
            Math.abs(geometry.gap - geometry.pageGap) <= 1,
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
          if (route === '/__dev/project-skills') {
            assert.equal(await root.locator('.erp-dev-skills__health:not([role="status"])').count(), 0, '仅异常时在技能正文展示检查状态')
            assert.equal(await root.locator('.erp-dev-page-header .erp-dev-workspace-search').count(), 1, '页头统一保留跨工具搜索')
          }
          if (route === '/__dev/product-core') {
            assert.equal(await root.locator('.erp-dev-page-header [role="tablist"]').count(), 0)
            await root.getByRole('textbox', { name: '搜索需求变更' }).waitFor()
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
              assert.equal(await root.locator('.erp-dev-page-header [aria-label="交付核对视图"]').count(), 1, '迁移保留交付核对页签')
              assert.equal(await root.locator('main [aria-label="数据库迁移视图"]').count(), 1, '升级、运行检查与操作记录在迁移区内切换')
            }
            await verifySlidingMotion(
              page,
              assert,
              route === '/__dev/drill-recovery'
                ? '.erp-dev-page-header [aria-label="安全与恢复视图"]'
                : 'main [aria-label="数据库迁移视图"]',
              1
            )
            await verifySlidingMotion(
              page,
              assert,
              route === '/__dev/drill-recovery'
                ? '.erp-dev-page-header [aria-label="安全与恢复视图"]'
                : 'main [aria-label="数据库迁移视图"]',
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
            if (route === '/__dev/version-center') {
              const scope = root.locator('main > .erp-dev-version-context')
              assert.equal(await scope.count(), 1, '版本发布范围有且只有一组')
              assert.equal(geometry.headerContext, false, '版本与发布的客户、环境在常驻导航后集中呈现')
              const [headBox, scopeBox] = await Promise.all([root.locator('.erp-dev-page-header').boundingBox(), scope.boundingBox()])
              assert(scopeBox.y >= headBox.y + headBox.height && scopeBox.y <= headBox.y + headBox.height + 12, '版本范围紧跟页头')
            }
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
              .closest('[data-workbench-area="operations"]')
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

        await page.goto(
          new URL('/__dev/flow-explorer?workspace=atlas', page.url()).href
        )
        const guide = page.locator('.erp-dev-fulfillment-guide')
        await guide.waitFor()
        const canvas = guide.locator('[data-fulfillment-chain]')
        await assertFulfillmentChainGeometry(canvas)
        const detail = page.getByRole('region', { name: '流程详情' })
        assert.equal(await detail.count(), 0, '未选择环节时只展示总图')
        const chain = await guide.evaluate((element) => ({
          height: element.querySelector('[data-fulfillment-chain]').getBoundingClientRect().bottom - element.getBoundingClientRect().top,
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
        assert(chain.details.every((item) => item.exceptionGap !== null && item.exceptionGap >= -0.5 && item.exceptionHeight >= 28), '每张卡片的异常入口独立命中且不与主按钮重叠')
        await canvas.locator('[data-stage-card]').first().click()
        await detail.waitFor({ state: 'visible' })
        await page.locator('.app-side-layout[data-split-layout="right"]').waitFor()
        const [canvasBox, detailBox] = await Promise.all([canvas.boundingBox(), detail.boundingBox()])
        assert(canvasBox.x + canvasBox.width <= detailBox.x && detailBox.y < page.viewportSize().height / 2, '分栏与总图并排且首屏可见')
        await assertNoHorizontalOverflow(page, '分栏后的业务链')

        const waitForWorkspaceTitle = (route) => page.locator(route === '/__dev'
          ? '.erp-dev-workspace-page > main > .erp-model-page > .erp-dev-page-header h1'
          : '.erp-dev-workspace-page > .erp-dev-page-header h1').waitFor()
        for (const route of [
          '/__dev',
          '/__dev/product-core',
          '/__dev/customer-config',
          '/__dev/drill-recovery',
          '/__dev/project-skills',
        ]) {
          await page.setViewportSize({ width: 1024, height: 800 })
          await page.goto(new URL(route, page.url()).href)
          await waitForWorkspaceTitle(route)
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
          await waitForWorkspaceTitle(route)
          if (name === 'skills') {
            await page.getByRole('region', { name: '当前 Skill 详情' }).waitFor()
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
