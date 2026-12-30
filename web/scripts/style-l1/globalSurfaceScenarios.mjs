import { writeFile } from 'node:fs/promises'
import { pageLayoutScenarios, checkPageLayout, businessContentSelector } from './pageLayout.mjs'
import { openBusinessTableTool } from './businessTableTools.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

const BUSINESS_ROUTES = [
  'dashboard',
  'task-board',
  'business-dashboard',
  'master/partners/customers',
  'master/partners/suppliers',
  'master/materials',
  'master/products',
  'sales/project-orders/sales-orders',
  'purchase/accessories',
  'purchase/material-bom',
  'engineering/processes',
  'purchase/processing-contracts',
  'production/orders',
  'production/progress',
  'production/progress?display=exceptions',
  'production/progress?display=process',
  'production/progress?display=process-return',
  'production/quality-inspections',
  'warehouse/inbound',
  'warehouse/inventory',
  'warehouse/shipments',
  'warehouse/outbound',
  'finance/receivables?workspace=records',
  'finance/payments',
  'finance/payables',
  'finance/receivables',
  'finance/invoices',
  'system/permissions',
  'system/audit-logs',
  'print-center',
]

export function createGlobalSurfaceScenarios({
  assert,
  customerRuntimeEffectiveSession,
  outputDir,
  path,
}) {
  const pages = ['light', 'dark'].map((themeMode) => ({
    name: `global-surfaces-${themeMode}`,
    path: '/erp/dashboard',
    auth: 'admin',
    // 巡检包含产品通用发票页，客户菜单未启用该页时会被路由送回首页。
    effectiveSession: {
      ...customerRuntimeEffectiveSession,
      pages: [...customerRuntimeEffectiveSession.pages, 'invoices'],
    },
    themeMode,
    viewport: { width: 1440, height: 900 },
    verify: async (page) => {
      const report = []
      for (const route of BUSINESS_ROUTES) {
        if (!page.url().endsWith(`/erp/${route}`)) {
          await page.goto(new URL(`/erp/${route}`, page.url()).href)
        }
        await page.locator('.erp-admin-outlet').waitFor()
        await page.waitForLoadState('networkidle')
        // 模块懒加载和表格挂载可能晚于网络空闲。先核对实际结果面，再测量两道间距。
        const resultSurface = page.locator('.erp-admin-outlet').locator(`:is(${businessContentSelector}):visible`).first()
        await resultSurface.waitFor({ state: 'visible', timeout: 12000 })
        await waitForFiniteAnimations(page)
        const result = await page.evaluate(() => {
          const root = document.querySelector('.erp-admin-outlet')
          const rendered = (node) => {
            const box = node.getBoundingClientRect()
            const css = getComputedStyle(node)
            return (
              box.width > 0 &&
              box.height > 0 &&
              css.display !== 'none' &&
              css.visibility !== 'hidden'
            )
          }
          const paint = (node) => {
            const css = getComputedStyle(node)
            const box = node.getBoundingClientRect()
            return {
              tag: node.tagName,
              class: typeof node.className === 'string' ? node.className : '',
              background: css.backgroundColor,
              image: css.backgroundImage,
              color: css.color,
              radius: css.borderRadius,
              padding: css.padding,
              borderWidth: css.borderWidth,
              overflow: css.overflow,
              paper: Boolean(
                node.closest(
                  '.erp-template-guide__thumbnail, .erp-template-choice > .erp-template-miniature[inert]'
                )
              ),
              box: { x: box.x, y: box.y, width: box.width, height: box.height },
            }
          }
          const visible = [...root.querySelectorAll('*')].filter((node) => {
            const r = node.getBoundingClientRect()
            const css = getComputedStyle(node)
            return (
              r.width > 15 &&
              r.height > 10 &&
              r.bottom > 0 &&
              r.y < innerHeight &&
              r.right > 0 &&
              r.x < innerWidth &&
              css.visibility !== 'hidden' &&
              css.display !== 'none'
            )
          })
          const strayLight = visible.map(paint).filter((item) => {
            if (item.paper) return false
            const channels = item.background.match(
              /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/
            )
            return (
              channels &&
              channels.slice(1, 4).every((value) => Number(value) >= 225) &&
              (channels[4] === undefined || Number(channels[4]) > 0.7)
            )
          })
          const surfaces = [
            ...root.querySelectorAll(
              '.erp-business-page-header-card:not(.erp-business-page-header-card--secondary),' +
                '.erp-business-operation-panel,.erp-business-data-table-card,' +
                '.erp-dashboard-surface,[data-page-area],.erp-permission-section,.erp-audit-command,' +
                '.erp-business-visualization,.erp-permission-tabs>.ant-tabs-nav'
            ),
          ].filter(rendered).map(paint)
          const navigationSurfaces = [
            ...root.querySelectorAll(
              '.erp-workbench-view-toolbar, .erp-statistics-toolbar, ' +
                '.erp-business-view-surface__toolbar, ' +
                '.erp-business-page-navigation'
            ),
          ].filter(rendered).map(paint)
          const nestedSurfaces = [
            ...root.querySelectorAll(
              '.erp-task-board-lanes, .erp-task-board-lane, .erp-business-module-tabs, ' +
                '.erp-business-page-header-card--secondary'
            ),
          ].filter(rendered).map((node) => {
            let parent = node.parentElement
            let background = 'rgba(0, 0, 0, 0)'
            while (parent && background === 'rgba(0, 0, 0, 0)') {
              background = getComputedStyle(parent).backgroundColor
              parent = parent.parentElement
            }
            return {
              ...paint(node),
              parentBackground: background,
              parentSurface: node.closest('.erp-business-page-header-card--secondary')
                ? 'page'
                : 'content',
            }
          })
          const navigationAlignment = [
            ...root.querySelectorAll(
              '.erp-workbench-view-toolbar, .erp-progress-toolbar'
            ),
          ].filter(rendered).map((node) => {
            const box = node.getBoundingClientRect()
            const control = node.firstElementChild.getBoundingClientRect()
            const css = getComputedStyle(node)
            return {
              class: node.className,
              inset: control.x - box.x,
              contentInset: parseFloat(css.paddingLeft) + parseFloat(css.borderLeftWidth),
            }
          })
          const topNavigation = [
            ...root.querySelectorAll(
              '.erp-business-module-tabs, .erp-workbench-view-toolbar .erp-sliding-tab-list, ' +
                '.erp-progress-toolbar .erp-sliding-tab-list, .erp-permission-tabs'
            ),
          ].filter(rendered).map((node) => {
            const tabs = node.classList.contains('erp-sliding-tabs')
            const segmented = node.classList.contains('erp-sliding-segmented')
            const group = tabs
              ? node.querySelector('.ant-tabs-nav-list')
              : segmented
                ? node.querySelector('.ant-segmented-group')
                : node
            const track = tabs ? group : node
            const selected = group.querySelector(
              '.ant-tabs-tab-active, .erp-segmented-item-selected, [role="tab"][aria-selected="true"]'
            )
            const label =
              selected.querySelector(
                '.ant-tabs-tab-btn, .ant-segmented-item-label'
              ) || selected
            const trackStyle = getComputedStyle(track)
            const sliderStyle = getComputedStyle(group, '::before')
            const labelStyle = getComputedStyle(label)
            return {
              background: trackStyle.backgroundColor,
              border: trackStyle.border,
              radius: trackStyle.borderRadius,
              height: track.getBoundingClientRect().height,
              padding: trackStyle.padding,
              selectedBackground: sliderStyle.backgroundColor,
              selectedRadius: sliderStyle.borderRadius,
              selectedShadow: sliderStyle.boxShadow,
              selectedHeight: selected.getBoundingClientRect().height,
              fontSize: labelStyle.fontSize,
              fontWeight: labelStyle.fontWeight,
              color: labelStyle.color,
            }
          })
          const tableNavigationInsets = [
            ...root.querySelectorAll(
              '.erp-business-data-table-card .ant-tabs-nav-list, ' +
                '.erp-business-page-navigation .ant-tabs-nav-list, ' +
                '.erp-business-page-layout > .erp-sliding-tabs .ant-tabs-nav-list'
            ),
          ].filter(rendered).map((node) => {
            const surface =
              node.closest('.erp-business-data-table-card') ||
              node.closest('.erp-business-page-navigation') ||
              node.closest('.erp-business-page-layout > .erp-sliding-tabs')
            const box = surface.getBoundingClientRect()
            const control = node.getBoundingClientRect()
            const css = getComputedStyle(surface)
            return {
              labels: node.innerText,
              left: control.left - box.left - parseFloat(css.borderLeftWidth),
              top: control.top - box.top - parseFloat(css.borderTopWidth),
            }
          })
          const tokenColor = (name) => {
            const hex = getComputedStyle(root)
              .getPropertyValue(name)
              .trim()
              .replace('#', '')
            const full =
              hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
            return `rgb(${[0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16)).join(', ')})`
          }
          const corners = [
            ...root.querySelectorAll(
              '.erp-business-page-header-card:not(.erp-business-page-header-card--secondary), ' +
                '.erp-business-data-table-card'
            ),
          ].filter(rendered).map((node) => {
            const box = node.getBoundingClientRect()
            const hit = document.elementFromPoint(box.left + 1, box.top + 1)
            const outside = hit && !node.contains(hit)
            let background = 'rgba(0, 0, 0, 0)'
            for (
              let parent = hit;
              parent && background === 'rgba(0, 0, 0, 0)';
              parent = parent.parentElement
            ) {
              background = getComputedStyle(parent).backgroundColor
            }
            return { class: node.className, outside, background, hitClass: hit?.className, radius: getComputedStyle(node).borderRadius, box: { x: box.x, y: box.y, width: box.width, height: box.height } }
          })
          const panelSpacing = document.createElement('div')
          panelSpacing.style.cssText =
            'position:absolute;visibility:hidden;padding:var(--erp-panel-padding-block, 10px) var(--erp-panel-padding-inline, 12px)'
          root.append(panelSpacing)
          const navigationPadding = getComputedStyle(panelSpacing).padding
          panelSpacing.remove()
          return {
            taskContainer: root.querySelector('.erp-dashboard-task-board-card') && paint(root.querySelector('.erp-dashboard-task-board-card')),
            title: root.innerText.slice(0, 160),
            miniaturePapers: [...root.querySelectorAll('.erp-template-choice > .erp-template-miniature[inert]')].filter(rendered).map(paint),
            strayLight,
            surfaces,
            navigationSurfaces,
            navigationPadding,
            nestedSurfaces,
            navigationAlignment,
            topNavigation,
            tableNavigationInsets,
            corners,
            surfaceColor: tokenColor('--erp-surface-bg'),
            pageColor: tokenColor('--erp-page-bg'),
            theme: document.documentElement.dataset.erpTheme,
            paper: visible
              .filter((node) => node.matches('.erp-material-contract-paper'))
              .map(paint),
          }
        })
        if (route === 'print-center') {
          assert(result.miniaturePapers.length > 0, '宽屏模板目录显示纸面缩略图')
          for (const miniature of result.miniaturePapers) {
            assert.equal(miniature.background, 'rgb(255, 255, 255)', '缩略图纸张在两种主题下均保持白底')
          }
        }
        result.separation = await checkPageLayout(page, route, assert)
        if (result.taskContainer) {
          assert.equal(result.taskContainer.background, 'rgba(0, 0, 0, 0)', '任务表滚动容器应露出页底，内部操作和表格独立铺底')
        }
        assert.equal(result.theme, themeMode, `${route} 使用指定主题`)
        assert.ok(
          result.title.length > 20 &&
            !/页面不存在|页面加载失败/.test(result.title),
          `${route} 内容已加载`
        )
        for (const surface of result.surfaces) {
          assert.equal(
            surface.background,
            result.surfaceColor,
            `${route}: ${surface.class} 使用内容面`
          )
        }
        for (const surface of result.navigationSurfaces) {
          assert.equal(
            surface.background,
            result.surfaceColor,
            `${route}: ${surface.class} 使用完整操作区内容面`
          )
          assert.equal(surface.padding, result.navigationPadding)
          assert.equal(surface.radius, '10px')
          assert.equal(surface.borderWidth, '1px')
        }
        for (const surface of result.nestedSurfaces) {
          assert.equal(
            surface.background,
            'rgba(0, 0, 0, 0)',
            `${route}: ${surface.class} 在已有内容面内不重复铺底`
          )
          assert.equal(
            surface.parentBackground,
            surface.parentSurface === 'page' ? result.pageColor : result.surfaceColor,
            `${route}: ${surface.class} 由所属外层承载底色`
          )
        }
        for (const navigation of result.navigationAlignment) {
          assert.ok(
            Math.abs(navigation.inset - navigation.contentInset) < 1,
            `${route}: ${navigation.class} 与操作区内部左边界对齐`
          )
        }
        for (const navigation of result.topNavigation) {
          assert(navigation.selectedHeight >= 36, `${route}: 内容页签点击区域至少 36px`)
          assert(navigation.height >= navigation.selectedHeight, `${route}: 页签容器完整承载选项`)
          assert.equal(navigation.radius, '0px')
          assert.equal(navigation.selectedRadius, '0px')
          assert.equal(navigation.padding, '0px')
          assert.equal(navigation.fontSize, '14px')
          assert.equal(navigation.fontWeight, '500')
          assert.equal(navigation.background, 'rgba(0, 0, 0, 0)')
          assert.equal(navigation.selectedBackground, 'rgba(0, 0, 0, 0)')
          assert(navigation.selectedShadow.includes('0px -2px 0px 0px inset'), `${route}: 内容导航保留 2px 下划线`)
          const first = report.find((item) => item.topNavigation.length)
            ?.topNavigation[0]
          if (first) {
            const appearance = (value) => Object.fromEntries(Object.entries(value).filter(([key]) => !['height', 'selectedHeight'].includes(key)))
            assert.deepEqual(appearance(navigation), appearance(first), `${route}: 与控制台共用内容页签外观，几何尺寸由页面布局负责`)
          }
        }
        for (const navigation of result.tableNavigationInsets) {
          assert.ok(
            navigation.left >= 11.5 && navigation.top >= 5.5,
            `${route}: 页签与卡片左上边缘保留阅读间距 ${JSON.stringify(navigation)}`
          )
        }
        for (const corner of result.corners) {
          assert.ok(corner.outside, `${route} 卡片内部不能越过圆角绘制 ${JSON.stringify(corner)}`)
          assert.equal(
            corner.background,
            result.pageColor,
            `${route} 圆角外沿用页面底色`
          )
        }
        for (const paper of result.paper) {
          assert.equal(
            paper.background,
            'rgb(255, 255, 255)',
            '主题切换保留真实打印纸面白底'
          )
        }
        report.push({ route, ...result })
        if (
          [
            'dashboard',
            'business-dashboard',
            'production/orders',
            'finance/receivables?workspace=records',
            'task-board',
            'master/products',
            'purchase/processing-contracts',
            'warehouse/inventory',
            'finance/payments',
            'sales/project-orders/sales-orders',
            'system/permissions',
          ].includes(route)
        ) {
          await page.screenshot({
            path: path.join(
              outputDir,
              `global-surfaces-${themeMode}-${route.replace(/[^a-z0-9-]/gu, '-')}.png`
            ),
          })
        }
      }
      await writeFile(
        path.join(outputDir, `global-surfaces-${themeMode}.json`),
        JSON.stringify(report, null, 2)
      )
      assert.equal(report.length, BUSINESS_ROUTES.length)
      if (themeMode === 'dark') {
        const failures = report.filter((item) => item.strayLight.length)
        assert.deepEqual(
          failures.map((item) => ({
            route: item.route,
            surfaces: item.strayLight.map((node) => ({
              class: node.class,
              background: node.background,
            })),
          })),
          [],
          '暗色页面不残留浅色背景块'
        )
      }
    },
  }))
  const overlays = ['light', 'dark'].map((themeMode) => ({
    name: `global-surface-overlays-${themeMode}`,
    path: '/erp/master/materials',
    auth: 'admin',
    effectiveSession: customerRuntimeEffectiveSession,
    themeMode,
    viewport: { width: 1440, height: 900 },
    verify: async (page) => {
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 })
        const trigger = await openBusinessTableTool(page, '列设置')
        const dialog = page.getByRole('dialog', { name: /^列设置/u })
        await dialog.waitFor()
        await waitForFiniteAnimations(page)
        const metrics = await dialog.evaluate((node) => {
          const container = node.querySelector('.ant-modal-content')
          const box = node.getBoundingClientRect()
          const css = getComputedStyle(container)
          const color = (token) => {
            const hex = css.getPropertyValue(token).trim().replace('#', '')
            const full =
              hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
            return `rgb(${[0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)).join(', ')})`
          }
          return {
            expected: color('--erp-surface-bg'),
            rowBackground: color('--erp-surface-bg-soft'),
            background: css.backgroundColor,
            overflow: css.overflow,
            inViewport:
              box.left >= 0 &&
              box.right <= innerWidth &&
              box.top >= 0 &&
              box.bottom <= innerHeight,
            rows: [
              ...node.querySelectorAll('.erp-business-column-order-modal__row'),
            ].map((row) => getComputedStyle(row).backgroundColor),
          }
        })
        assert.ok(metrics.inViewport, `${width}px 列设置完整可见`)
        assert.equal(metrics.overflow, 'hidden', '弹窗内容按外层圆角裁切')
        assert.equal(
          metrics.background,
          metrics.expected,
          '列设置弹窗使用主题内容面'
        )
        assert.ok(metrics.rows.length > 0, '已加载可设置列')
        for (const color of metrics.rows) {
          assert.equal(
            color,
            metrics.rowBackground,
            '列设置条目在明暗主题中均使用弱分组底色'
          )
        }
        await page.screenshot({
          path: path.join(
            outputDir,
            `global-surface-columns-${themeMode}-${width}.png`
          ),
        })
        assert.ok(
          await dialog.evaluate((node) => node.contains(document.activeElement)),
          '列设置打开后焦点应留在弹窗内'
        )
        await dialog.press('Escape')
        await dialog.waitFor({ state: 'hidden' })
        assert.ok(
          await trigger.evaluate((node) => node === document.activeElement),
          '关闭列设置恢复原触发按钮焦点'
        )

        const filter = page.locator(
          '.erp-business-operation-panel button[aria-haspopup="dialog"]'
        )
        await filter.click()
        const filterDialog = page.getByRole('dialog', { name: '筛选条件' })
        await filterDialog.waitFor()
        await waitForFiniteAnimations(page)
        const filterSurface = await filterDialog.evaluate((node) => {
          const surface = node.closest('.ant-popover-inner')
          const css = getComputedStyle(surface)
          const box = surface.getBoundingClientRect()
          return {
            background: css.backgroundColor,
            inViewport: box.left >= 0 && box.right <= innerWidth,
          }
        })
        assert.ok(filterSurface.inViewport, `${width}px 筛选浮层没有越出屏幕`)
        assert.notEqual(
          filterSurface.background,
          'rgba(0, 0, 0, 0)',
          '浮层背景不透出底层内容'
        )
        if (themeMode === 'dark') {
          assert.notEqual(
            filterSurface.background,
            'rgb(255, 255, 255)',
            '暗色筛选浮层不残留白底'
          )
        }
        await page.keyboard.press('Escape')
        await filterDialog.waitFor({ state: 'hidden' })
      }
    },
  }))
  return [...pages, ...overlays, ...pageLayoutScenarios({ assert, customerRuntimeEffectiveSession, outputDir, path }, process.argv.includes('--ci-parallel'))]
}
