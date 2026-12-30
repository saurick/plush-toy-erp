import assert from 'node:assert/strict'
import { BUSINESS_SEARCH_SCOPES } from '../../src/erp/utils/businessSearchScopes.mjs'

const moduleTabs = (page) => page.locator('.erp-business-module-tabs')
const switchTab = async (page, label) => {
  await moduleTabs(page).getByRole('tab', { name: label, exact: true }).click()
  await moduleTabs(page)
    .getByRole('tab', { name: label, exact: true, selected: true })
    .waitFor()
}

async function verifyModuleMotion(page, targetLabel, reduced = false) {
  await page.emulateMedia({
    reducedMotion: reduced ? 'reduce' : 'no-preference',
  })
  const result = await moduleTabs(page).evaluate(async (root, label) => {
    const group = root.querySelector('.ant-tabs-nav-list')
    const target = [...group.querySelectorAll('[role="tab"]')].find(
      (tab) => tab.textContent === label
    )
    const before = root.getBoundingClientRect()
    const read = () => {
      const style = getComputedStyle(group, '::before')
      return {
        x: new DOMMatrixReadOnly(
          style.transform === 'none' ? undefined : style.transform
        ).m41,
        duration: style.transitionDuration,
      }
    }
    const start = read().x
    const destination = target.closest('.ant-tabs-tab').offsetLeft
    const frames = []
    target.click()
    const began = performance.now()
    await new Promise((resolve) => {
      const tick = () => {
        frames.push(read())
        if (performance.now() - began < 650) requestAnimationFrame(tick)
        else resolve()
      }
      requestAnimationFrame(tick)
    })
    const after = root.getBoundingClientRect()
    return {
      start,
      destination,
      frames,
      mounted: root.isConnected && group.isConnected,
      selected: target.getAttribute('aria-selected'),
      deltaWidth: after.width - before.width,
      deltaHeight: after.height - before.height,
    }
  }, targetLabel)
  assert(result.mounted && result.selected === 'true', JSON.stringify(result))
  assert(
    Math.abs(result.deltaWidth) < 1 && Math.abs(result.deltaHeight) < 1,
    JSON.stringify(result)
  )
  assert(
    Math.abs(result.frames.at(-1).x - result.destination) < 1.5,
    JSON.stringify(result)
  )
  if (reduced) {
    assert(
      result.frames.every((frame) =>
        frame.duration.split(',').every((value) => parseFloat(value) === 0)
      ),
      JSON.stringify(result)
    )
  } else {
    assert(
      result.frames.some(
        (frame) =>
          frame.x > Math.min(result.start, result.destination) + 2 &&
          frame.x < Math.max(result.start, result.destination) - 2
      ),
      JSON.stringify(result)
    )
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' })
}

export function createBusinessModuleNavigationScenarios({
  customerRuntimeEffectiveSession,
  assertNoHorizontalOverflow,
  outputDir,
  path,
}) {
  return [
    ...[
      ['master', '/erp/master/partners/customers', ['客户档案', '供应商与加工厂', '产品档案', '材料档案', '加工环节'], '客户档案', '供应商与加工厂'],
      ['warehouse', '/erp/warehouse/inventory', ['库存台账', '收货入库', '发料领用', '成品出货'], '库存台账', '收货入库'],
    ].map(([key, route, labels, firstHeading, secondHeading]) => ({
      name: `module-${key}-navigation`,
      path: route,
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const search = () => page.locator('.erp-admin-outlet input.ant-input').first()
        await moduleTabs(page).getByRole('tab', { name: firstHeading, exact: true, selected: true }).waitFor()
        assert.deepEqual(await moduleTabs(page).getByRole('tab').allTextContents(), labels)
        const moduleName = { master: '基础资料', warehouse: '仓储与发运' }[key]
        assert.equal(await page.locator('.erp-business-module-header').getByRole('heading', { name: moduleName, exact: true }).count(), 1)
        await search().fill(`${key}第一页面查询`)
        await search().press('Enter')
        await switchTab(page, labels[1])
        await moduleTabs(page).getByRole('tab', { name: secondHeading, exact: true, selected: true }).waitFor()
        assert.equal(await search().inputValue(), '')
        await search().fill(`${key}第二页面查询`)
        await search().press('Enter')
        await switchTab(page, labels[0])
        await moduleTabs(page).getByRole('tab', { name: firstHeading, exact: true, selected: true }).waitFor()
        assert.equal(await search().inputValue(), `${key}第一页面查询`)
        await verifyModuleMotion(page, labels[1])
        await moduleTabs(page).getByRole('tab', { name: secondHeading, exact: true, selected: true }).waitFor()
        assert.equal(await search().inputValue(), `${key}第二页面查询`)
        await verifyModuleMotion(page, labels[0], true)
        await assertNoHorizontalOverflow(page)
      },
    })),
    {
      name: 'module-purchase-navigation',
      path: '/erp/purchase/accessories',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const direct = async (title, label, views) => {
          await page.getByRole('heading', { name: title, exact: true }).waitFor()
          assert.equal(await moduleTabs(page).count(), 0)
          const navigation = page.getByRole('tablist', { name: label, exact: true })
          await navigation.getByRole('tab', { name: views[0], selected: true, exact: true }).waitFor()
          assert.deepEqual(await navigation.getByRole('tab').allTextContents(), views)
          assert.equal(await navigation.evaluate((node) => node.classList.contains('erp-navigation-tabs')), true)
          await navigation.getByRole('tab', { name: views[1], exact: true }).click()
          await navigation.getByRole('tab', { name: views[1], exact: true, selected: true }).waitFor()
          await navigation.getByRole('tab', { name: views[0], exact: true }).click()
          await navigation.getByRole('tab', { name: views[0], exact: true, selected: true }).waitFor()
        }
        const search = (key) => page.getByPlaceholder(BUSINESS_SEARCH_SCOPES[key].placeholder, { exact: true }).filter({ visible: true })
        await direct('采购订单（PO）', '查询视图', ['订单列表', '采购明细'])
        await search('purchase').fill('采购查询')
        await search('purchase').press('Enter')
        await page.getByRole('menuitem', { name: '委外管理', exact: true }).click()
        await direct('委外管理', '委外订单内容分类', ['委外加工单', '加工明细'])
        assert.equal(await search('outsourcing').inputValue(), '')
        await search('outsourcing').fill('委外查询')
        await search('outsourcing').press('Enter')
        await page.getByRole('menuitem', { name: '采购管理', exact: true }).click()
        await page.waitForURL('**/erp/purchase/accessories')
        assert.equal(await search('purchase').inputValue(), '采购查询')
        await page.getByRole('menuitem', { name: '委外管理', exact: true }).click()
        await page.waitForURL('**/erp/purchase/processing-contracts')
        assert.equal(await search('outsourcing').inputValue(), '委外查询')
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'module-outsourcing-production-only',
      path: '/erp/purchase/processing-contracts',
      auth: 'admin',
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        pages: ['processing-contracts'],
        roles: ['production'],
        actions: ['outsourcing.order.read'],
      },
      adminProfile: {
        is_super_admin: false,
        roles: [{ role_key: 'production' }],
        permissions: ['outsourcing.order.read'],
        menus: ['/erp/purchase/processing-contracts'],
      },
      viewport: { width: 1280, height: 800 },
      verify: async (page) => {
        const menu = page.locator('.erp-admin-sider')
        await menu.getByRole('menuitem', { name: '委外管理', exact: true }).waitFor()
        assert.equal(await menu.getByRole('menuitem', { name: '采购管理', exact: true }).count(), 0)
        assert.equal(await moduleTabs(page).count(), 0)
        await page.goto(new URL('/erp/purchase/accessories', page.url()).href)
        await page.waitForURL('**/erp/purchase/processing-contracts')
        await page.getByRole('heading', { name: '委外管理', exact: true }).waitFor()
      },
    },
    {
      name: 'module-engineering-navigation',
      path: '/erp/purchase/material-bom',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await page.getByRole('heading', { name: '物料清单（BOM）', exact: true }).waitFor()
        assert.equal(await moduleTabs(page).count(), 0)
        await page.getByRole('menuitem', { name: '基础资料', exact: true }).click()
        await switchTab(page, '加工环节')
        await page.waitForURL('**/erp/engineering/processes')
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'module-master-limited-access',
      path: '/erp/master/materials',
      auth: 'admin',
      viewport: { width: 1440, height: 900 },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        pages: ['materials'],
        actions: ['material.read'],
        roles: ['warehouse'],
      },
      adminProfile: {
        is_super_admin: false,
        roles: [{ role_key: 'warehouse', name: '仓库' }],
        permissions: ['material.read'],
        menus: ['/erp/master/materials'],
      },
      verify: async (page) => {
        await page.getByRole('heading', { name: '基础资料', exact: true }).waitFor()
        await page.getByRole('columnheader', { name: /材料编号/u }).first().waitFor()
        assert.equal(await moduleTabs(page).count(), 0)
        const menu = page.locator('.erp-admin-sider .erp-admin-menu')
        assert.equal(await menu.getByRole('menuitem').filter({ hasText: /^基础资料$/u }).count(), 1)
        assert.equal(await menu.getByRole('menuitem').filter({ hasText: /^(财务管理|采购管理|委外管理)$/u }).count(), 0)
        await page.goto(new URL('/erp/master/partners/customers', page.url()).href)
        await page.waitForURL('**/erp/master/materials')
        await page.getByRole('heading', { name: '基础资料', exact: true }).waitFor()
        await page.getByRole('columnheader', { name: /材料编号/u }).first().waitFor()
      },
    },
    ...['light', 'dark'].map((themeMode) => ({
      name: `module-sidebar-boundaries-${themeMode}`,
      path: '/erp/finance/receivables',
      auth: 'admin',
      themeMode,
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const verifyBoundary = async (sidebar) => {
          const outsourcing = sidebar
            .getByRole('menuitem')
            .filter({ hasText: /^委外管理$/u })
          await outsourcing.waitFor()
          const metrics = await sidebar.evaluate((root) => {
            const menu = root.querySelector('.erp-admin-menu')
            const labels = ['采购管理', '委外管理', '生产管理', '仓储与发运', '财务管理']
            const items = labels.map((label) =>
              [...menu.querySelectorAll('[role="menuitem"]')].find(
                (item) => item.textContent.trim() === label
              )
            )
            const businessGroup = items[0]?.closest('.ant-menu-item-group')
            return {
              peers: items.every((item) => item?.parentElement === items[0]?.parentElement),
              businessGroup: businessGroup?.querySelector('.ant-menu-item-group-title')?.textContent,
              areas: [...menu.children].map((section) => section.querySelector('.ant-menu-item-group-title')?.textContent),
              modules: [...(businessGroup?.querySelectorAll('[role="menuitem"]') || [])].map((item) => item.textContent.trim()),
              widths: items.map((item) => item?.getBoundingClientRect().width),
              lefts: items.map((item) => item?.getBoundingClientRect().left),
            }
          })
          assert(metrics.peers && metrics.businessGroup === '业务模块', JSON.stringify(metrics))
          assert.deepEqual(metrics.areas, ['工作中心', '业务模块', '工具与查询', '系统管理'])
          assert.deepEqual(metrics.modules, ['基础资料', '销售管理', '产品工程', '采购管理', '委外管理', '生产管理', '仓储与发运', '质检管理', '财务管理'])
          assert(
            metrics.widths.every(
              (width) => Math.abs(width - metrics.widths[0]) < 1
            ),
            JSON.stringify(metrics)
          )
          assert(
            metrics.lefts.every(
              (left) => Math.abs(left - metrics.lefts[0]) < 1
            ),
            JSON.stringify(metrics)
          )
          return outsourcing
        }
        const sidebar = page.locator('.erp-admin-sider')
        const outsourcing = await verifyBoundary(sidebar)
        await outsourcing.click()
        await page.waitForURL('**/erp/purchase/processing-contracts')
        await page.getByRole('heading', { name: '委外管理', exact: true }).waitFor()
        assert.equal(await moduleTabs(page).count(), 0)
        assert.deepEqual(await page.getByRole('tablist', { name: '委外订单内容分类' }).getByRole('tab').allTextContents(), ['委外加工单', '加工明细'])
        assert.equal(
          await sidebar.locator('.ant-menu-item-selected').textContent(),
          '委外管理'
        )
        await sidebar
          .getByRole('menuitem')
          .filter({ hasText: /^财务管理$/u })
          .click()
        await moduleTabs(page)
          .getByRole('tab', { name: '应收与对账', exact: true })
          .waitFor()
        await assertNoHorizontalOverflow(page)
        await page.screenshot({
          path: path.join(
            outputDir,
            `module-sidebar-boundaries-${themeMode}.png`
          ),
          fullPage: false,
        })
        await page.setViewportSize({ width: 390, height: 844 })
        await page
          .getByRole('button', { name: '打开导航菜单', exact: true })
          .click()
        const drawer = page.locator('.erp-admin-drawer')
        await drawer.locator('.erp-admin-menu').waitFor({ state: 'visible' })
        await verifyBoundary(drawer)
        await page.keyboard.press('Escape')
        await drawer.locator('.app-panel-content').waitFor({ state: 'hidden' })
        await assertNoHorizontalOverflow(page)
      },
    })),
    {
      name: 'desktop-sidebar-collapse',
      path: '/erp/dashboard',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await page.locator('.erp-admin-sider').waitFor({ state: 'visible' })
        await page
          .locator('.erp-admin-sider .ant-menu-item-selected')
          .waitFor({ state: 'visible' })
        const readMetrics = () =>
          page.evaluate(() => {
            const sider = document.querySelector('.erp-admin-sider')
            const main = document.querySelector(
              '.erp-admin-shell > .ant-layout'
            )
            const header = document.querySelector('.erp-business-page-header-card')
            const outlet = document.querySelector('.erp-admin-outlet')
            const menu = sider?.querySelector('.erp-admin-menu')
            const selected = sider?.querySelector('.ant-menu-item-selected')
            const selectedIcon = selected?.querySelector('.anticon')
            const collapse = sider?.querySelector('.erp-admin-brand__collapse')
            const account = sider?.querySelector('.erp-admin-account')
            const siderBox = sider?.getBoundingClientRect()
            const mainBox = main?.getBoundingClientRect()
            const headerBox = header?.getBoundingClientRect()
            const outletBox = outlet?.getBoundingClientRect()
            const selectedBox = selected?.getBoundingClientRect()
            const iconBox = selectedIcon?.getBoundingClientRect()
            const selectedStyle = selected ? getComputedStyle(selected) : null
            const title = selected?.querySelector('.ant-menu-title-content')
            const titleBox = title?.getBoundingClientRect()
            const titleStyle = title ? getComputedStyle(title) : null
            const visibleGroupTitleCount = [
              ...(sider?.querySelectorAll('.ant-menu-item-group-title') || []),
            ].filter((node) => {
              const box = node.getBoundingClientRect()
              const style = getComputedStyle(node)
              return (
                style.display !== 'none' &&
                style.visibility !== 'hidden' &&
                box.width > 0 &&
                box.height > 0
              )
            }).length
            return {
              collapsed: sider?.dataset.sidebarCollapsed,
              siderWidth: siderBox?.width || 0,
              mainLeft: mainBox?.left || 0,
              mainWidth: mainBox?.width || 0,
              headerWidth: headerBox?.width || 0,
              outletWidth: outletBox?.width || 0,
              menuCollapsed:
                menu?.classList.contains('ant-menu-inline-collapsed') === true,
              brandCopyVisible: Boolean(
                sider?.querySelector('.erp-admin-brand__logo-copy')
              ),
              visibleGroupTitleCount,
              selectedText: selected?.textContent?.trim() || '',
              selectedBox: selectedBox
                ? {
                    x: selectedBox.x,
                    width: selectedBox.width,
                    paddingInline: selectedStyle.paddingInline,
                    justifyContent: selectedStyle.justifyContent,
                  }
                : null,
              selectedIconBox: iconBox
                ? { x: iconBox.x, width: iconBox.width }
                : null,
              selectedTitleBox: titleBox
                ? {
                    x: titleBox.x,
                    width: titleBox.width,
                    display: titleStyle.display,
                    opacity: titleStyle.opacity,
                  }
                : null,
              selectedIconCenterDelta:
                selectedBox && iconBox
                  ? Math.abs(
                      selectedBox.left +
                        selectedBox.width / 2 -
                        (iconBox.left + iconBox.width / 2)
                    )
                  : Number.POSITIVE_INFINITY,
              collapseLabel: collapse?.getAttribute('aria-label') || '',
              collapseFocused: document.activeElement === collapse,
              accountText: account?.textContent?.trim() || '',
              accountLabel: account?.getAttribute('aria-label') || '',
              documentOverflow:
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth,
            }
          })

        const expanded = await readMetrics()
        assert.equal(expanded.collapsed, undefined)
        assert.equal(expanded.menuCollapsed, false)
        assert.equal(expanded.brandCopyVisible, true)
        assert(expanded.visibleGroupTitleCount > 0, JSON.stringify(expanded))
        assert.equal(expanded.collapseLabel, '')
        assert.match(expanded.accountLabel, /^账号菜单：/u)
        assert(
          Math.abs(expanded.siderWidth - 206) < 1,
          JSON.stringify(expanded)
        )
        assert(Math.abs(expanded.mainLeft - 206) < 1, JSON.stringify(expanded))

        assert.equal(await page.locator('.erp-admin-brand__collapse').count(), 0)
        for (const width of [1280, 1920, 1440]) {
          await page.setViewportSize({ width, height: 900 })
          await page.locator('.erp-admin-sider .ant-menu-item-selected').waitFor()
          const current = await readMetrics()
          assert.equal(current.menuCollapsed, false)
          assert.equal(current.brandCopyVisible, true)
          assert.equal(current.selectedText, expanded.selectedText)
          assert.equal(current.accountLabel, expanded.accountLabel)
          assert.equal(current.visibleGroupTitleCount, expanded.visibleGroupTitleCount)
          assert(Math.abs(current.siderWidth - 206) < 1)
          assert(Math.abs(current.mainLeft - current.siderWidth) < 1)
          assert(Math.abs(current.mainWidth + current.siderWidth - width) < 1)
          await assertNoHorizontalOverflow(page)
        }
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'module-shipment-navigation',
      path: '/erp/finance/receivables',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const sidebar = page.locator('.erp-admin-sider')
        const shipmentMenu = sidebar
          .getByRole('menuitem')
          .filter({ hasText: /^仓储与发运$/u })
        const financeMenu = sidebar
          .getByRole('menuitem')
          .filter({ hasText: /^财务管理$/u })
        await shipmentMenu.waitFor()
        assert.equal(await shipmentMenu.count(), 1)
        assert.equal(await financeMenu.count(), 1)
        assert.equal(
          await sidebar
            .getByRole('menuitem')
            .filter({ hasText: /^(出货单|出货放行|库存预留|出库管理)$/u })
            .count(),
          0
        )
        const peers = await sidebar.evaluate((root) => {
          const items = [...root.querySelectorAll('[role="menuitem"]')]
          const shipping = items.find(
            (item) => item.textContent.trim() === '仓储与发运'
          )
          const finance = items.find(
            (item) => item.textContent.trim() === '财务管理'
          )
          return shipping?.parentElement === finance?.parentElement
        })
        assert.equal(peers, true)
        await shipmentMenu.click()
        await switchTab(page, '成品出货')
        await page.waitForURL('**/erp/warehouse/shipments')
        await moduleTabs(page)
          .getByRole('tab', { name: '成品出货', exact: true, selected: true })
          .waitFor()
        assert.deepEqual(
          await moduleTabs(page).getByRole('tab').allTextContents(),
          ['库存台账', '收货入库', '发料领用', '成品出货']
        )
        const search = page.getByPlaceholder(
          BUSINESS_SEARCH_SCOPES.shipment.placeholder,
          { exact: true }
        )
        await search.fill('出货导航查询')
        await search.press('Enter')
        await switchTab(page, '库存台账')
        await page.getByRole('tab', { name: '库存预留', exact: true }).click()
        await page.getByRole('tablist', { name: '库存台账分类' })
          .getByRole('tab', { name: '库存预留', exact: true, selected: true })
          .waitFor()
        assert.equal(
          await page
            .getByRole('button', { name: '确认出货', exact: true })
            .count(),
          0
        )
        await verifyModuleMotion(page, '成品出货', true)
        await search.waitFor()
        assert.equal(await search.inputValue(), '出货导航查询')
        await switchTab(page, '库存台账')
        await page.getByRole('tab', { name: '库存预留', exact: true }).click()
        await financeMenu.click()
        await moduleTabs(page)
          .getByRole('tab', { name: '应收与对账', exact: true })
          .waitFor()
        await shipmentMenu.click()
        await page.waitForURL('**/erp/warehouse/inventory?view=reservations')
        await page.getByRole('tablist', { name: '库存台账分类' })
          .getByRole('tab', { name: '库存预留', exact: true, selected: true })
          .waitFor()
        await shipmentMenu.click()
        assert.equal(new URL(page.url()).pathname, '/erp/warehouse/inventory')
        await page.screenshot({
          path: path.join(outputDir, 'module-shipment-navigation.png'),
        })
        await assertNoHorizontalOverflow(page)
        await page.setViewportSize({ width: 390, height: 844 })
        await switchTab(page, '成品出货')
        await search.waitFor()
        assert.equal(await search.inputValue(), '出货导航查询')
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'module-shipment-limited-access',
      path: '/erp/warehouse/inventory',
      auth: 'admin',
      viewport: { width: 1440, height: 900 },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        pages: ['inventory'],
        actions: ['warehouse.outbound.read'],
        roles: ['warehouse'],
      },
      adminProfile: {
        is_super_admin: false,
        roles: [{ role_key: 'warehouse', name: '仓库' }],
        permissions: ['warehouse.outbound.read'],
        menus: ['/erp/warehouse/inventory'],
      },
      verify: async (page) => {
        await page.getByRole('tablist', { name: '库存台账分类' })
          .getByRole('tab', { name: '库存预留', exact: true })
          .waitFor()
        assert.deepEqual(
          await page.getByRole('tablist', { name: '库存台账分类' }).getByRole('tab').allTextContents(),
          ['库存预留']
        )
        assert.equal(
          await page
            .locator('.erp-admin-sider')
            .getByRole('menuitem')
            .filter({ hasText: /^财务管理$/u })
            .count(),
          0
        )
        await page.getByText('查看库存预留还需库存台账或销售订单的读取权限', { exact: true }).waitFor()
        assert.equal(await moduleTabs(page).count(), 0)
        await page.goto(new URL('/erp/warehouse/shipments', page.url()).href)
        await page.waitForURL('**/erp/warehouse/inventory')
        await page.getByRole('tablist', { name: '库存台账分类' })
          .getByRole('tab', { name: '库存预留', exact: true, selected: true })
          .waitFor()
        assert.deepEqual(
          await page.getByRole('tablist', { name: '库存台账分类' }).getByRole('tab').allTextContents(),
          ['库存预留']
        )
        await assertNoHorizontalOverflow(page)
      },
    },
    ...['light', 'dark'].map((themeMode) => ({
      name: `module-finance-navigation-${themeMode}`,
      path: '/erp/finance/receivables',
      auth: 'admin',
      themeMode,
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: themeMode === 'dark' ? 1280 : 1440, height: 900 },
      verify: async (page) => {
        const nav = moduleTabs(page)
        await nav
          .getByRole('tab', { name: '应收与对账', exact: true, selected: true })
          .waitFor()
        assert.deepEqual(await nav.getByRole('tab').allTextContents(), [
          '应收与对账',
          '应付与对账',
          '收付款',
        ])
        assert.equal(
          await page
            .locator('.erp-admin-sider [role="menuitem"]')
            .filter({ hasText: /^财务管理$/u })
            .count(),
          1
        )
        const search = page.getByPlaceholder(
          BUSINESS_SEARCH_SCOPES.finance.placeholder,
          { exact: true }
        )
        await search.fill('模块应收查询')
        await search.press('Enter')
        await switchTab(page, '应付与对账')
        await search.waitFor()
        assert.equal(await search.inputValue(), '')
        await search.fill('模块应付查询')
        await search.press('Enter')
        await switchTab(page, '应收与对账')
        await search.waitFor()
        assert.equal(await search.inputValue(), '模块应收查询')
        await verifyModuleMotion(page, '应付与对账')
        assert.equal(await search.inputValue(), '模块应付查询')
        await verifyModuleMotion(page, '应收与对账', true)
        await switchTab(page, '收付款')
        await search.waitFor()
        await search.fill('模块收付款查询')
        await search.press('Enter')
        await switchTab(page, '应付与对账')
        await search.waitFor()
        await switchTab(page, '收付款')
        await search.waitFor()
        assert.equal(await search.inputValue(), '模块收付款查询')
        const beforeURL = page.url()
        await page
          .locator('.erp-admin-sider [role="menuitem"]')
          .filter({ hasText: /^财务管理$/u })
          .click()
        assert.equal(page.url(), beforeURL)
        assert.equal(await search.inputValue(), '模块收付款查询')
        await assertNoHorizontalOverflow(page)
      },
    })),
    {
      name: 'module-finance-limited-access',
      path: '/erp/finance/payables',
      auth: 'admin',
      viewport: { width: 1440, height: 900 },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        pages: ['payables'],
        actions: ['finance.payable.read'],
        roles: ['finance'],
      },
      adminProfile: {
        is_super_admin: false,
        roles: [{ role_key: 'finance', name: '财务' }],
        permissions: ['finance.payable.read'],
        menus: ['/erp/finance/payables'],
      },
      verify: async (page) => {
        await page.getByRole('heading', { name: '应付与对账', exact: true }).waitFor()
        assert.equal(await moduleTabs(page).count(), 0)
        assert.deepEqual(await page.getByRole('tablist', { name: '查询视图' }).getByRole('tab').allTextContents(), ['账款列表', '到期顺序'])
        assert.equal(
          await page
            .locator('.erp-admin-sider [role="menuitem"]')
            .filter({ hasText: /^财务管理$/u })
            .count(),
          1
        )
        await assertNoHorizontalOverflow(page)
        await page.goto(new URL('/erp/finance/receivables', page.url()).href)
        await page.waitForURL('**/erp/finance/payables')
        await page.getByRole('heading', { name: '应付与对账', exact: true }).waitFor()
        assert.equal(await moduleTabs(page).count(), 0)
        assert.deepEqual(await page.getByRole('tablist', { name: '查询视图' }).getByRole('tab').allTextContents(), ['账款列表', '到期顺序'])
      },
    },
    {
      name: 'module-production-navigation',
      path: '/erp/production/orders',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const nav = moduleTabs(page)
        await nav
          .getByRole('tab', { name: '生产订单', exact: true, selected: true })
          .waitFor()
        assert.deepEqual(await nav.getByRole('tab').allTextContents(), [
          '生产订单',
          '生产执行与异常',
        ])
        const search = page.getByPlaceholder(
          BUSINESS_SEARCH_SCOPES.production.placeholder,
          { exact: true }
        )
        await search.fill('模块生产查询')
        await search.press('Enter')
        const queryURL = page.url()
        await switchTab(page, '生产执行与异常')
        await page
          .getByPlaceholder(
            BUSINESS_SEARCH_SCOPES.production_fact.placeholder,
            { exact: true }
          )
          .waitFor()
        await switchTab(page, '生产订单')
        await search.waitFor()
        assert.equal(await search.inputValue(), '模块生产查询')
        assert.equal(page.url(), queryURL)
        await verifyModuleMotion(page, '生产执行与异常')
        await verifyModuleMotion(page, '生产订单', true)
        await page
          .locator('.erp-admin-sider [role="menuitem"]')
          .filter({ hasText: /^财务管理$/u })
          .click()
        await moduleTabs(page)
          .getByRole('tab', { name: '应收与对账', exact: true })
          .waitFor()
        await page
          .locator('.erp-admin-sider [role="menuitem"]')
          .filter({ hasText: /^生产管理$/u })
          .click()
        await search.waitFor()
        assert.equal(page.url(), queryURL)
        assert.equal(await search.inputValue(), '模块生产查询')
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'module-production-unsaved-guard',
      path: '/erp/production/orders',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await page.getByRole('button', { name: /新建生产订单/u }).click()
        await page
          .getByLabel('生产单号', { exact: true })
          .fill('未保存生产导航验证')
        await moduleTabs(page)
          .getByRole('tab', { name: '生产执行与异常', exact: true })
          .click()
        const confirmation = page
          .getByRole('dialog')
          .filter({ hasText: '放弃未保存的修改？' })
        await confirmation
          .getByRole('button', { name: '继续编辑', exact: true })
          .click()
        assert(new URL(page.url()).pathname === '/erp/production/orders')
        assert.equal(
          await page.getByLabel('生产单号', { exact: true }).inputValue(),
          '未保存生产导航验证'
        )
        await moduleTabs(page)
          .getByRole('tab', { name: '生产执行与异常', exact: true })
          .click()
        await confirmation
          .getByRole('button', { name: '放弃修改', exact: true })
          .click()
        await page.waitForURL('**/erp/production/progress')
        await moduleTabs(page)
          .getByRole('tab', { name: '生产执行与异常', selected: true })
          .waitFor()
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'module-finance-narrow-navigation',
      path: '/erp/finance/receivables',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 390, height: 844 },
      verify: async (page) => {
        await switchTab(page, '应付与对账')
        await page
          .getByPlaceholder(BUSINESS_SEARCH_SCOPES.finance.placeholder, {
            exact: true,
          })
          .waitFor()
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'module-navigation-deeplink-race',
      path: '/erp/production/progress',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await moduleTabs(page)
          .getByRole('tab', { name: '生产执行与异常', exact: true, selected: true })
          .waitFor()
        let finishRequest
        let requestStarted
        let requestFinished
        const started = new Promise((resolve) => {
          requestStarted = resolve
        })
        const release = new Promise((resolve) => {
          finishRequest = resolve
        })
        const finished = new Promise((resolve) => {
          requestFinished = resolve
        })
        const delayedHandler = async (route) => {
          const body = route.request().postDataJSON()
          if (body?.method !== 'list_production_orders') return route.fallback()
          requestStarted()
          await release
          await route
            .fulfill({
              status: 503,
              contentType: 'application/json',
              body: '{"message":"delayed test failure"}',
            })
            .catch(() => {})
          requestFinished()
        }
        await page.route('**/rpc/production_order', delayedHandler)
        await switchTab(page, '生产订单')
        await Promise.race([
          started,
          new Promise((_, reject) =>
            setTimeout(
              () => reject(new Error('production list request not observed')),
              10000
            )
          ),
        ])
        await switchTab(page, '生产执行与异常')
        finishRequest()
        await finished
        await page.evaluate(() => new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        }))
        await page
          .getByPlaceholder(
            BUSINESS_SEARCH_SCOPES.production_fact.placeholder,
            { exact: true }
          )
          .waitFor()
        assert.equal(await page.locator('.ant-message-error').count(), 0)
        await assertNoHorizontalOverflow(page)
      },
    },
  ]
}
