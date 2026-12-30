import { writeFile } from 'node:fs/promises'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'
import { assertBusinessListSurfaceSpacing, assertBusinessToolbarSpacing, checkToolbarInsets } from './businessTableAssertions.mjs'
import { readButtonGroupSpacing } from './buttonSpacingAssertions.mjs'
import { assertStickyToolbarSurfaces } from './businessListStickyScenarios.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { INVENTORY_VIEWS } from '../../src/common/consts/inventoryViews.mjs'
import { WAREHOUSE_HANDLING_VIEWS } from '../../src/erp/utils/warehouseViews.mjs'
import { createOutsourcingSummaryScenarios } from './outsourcingSummaryScenarios.mjs'

export function createBusinessToolbarCompositionScenarios({ assert, assertNoHorizontalOverflow, customerRuntimeEffectiveSession, gotoScenarioPath, outputDir, path }) {
  const session = customerRuntimeEffectiveSession
  async function verifyPayableWrapping(page) {
    const command = page.locator('.erp-business-operation-panel__command')
    const search = command.getByRole('textbox')
    await command.getByRole('button', { name: '不限状态，共 51 条', exact: true }).waitFor()
    await search.fill('未提交的查询')
    await search.press('Tab')
    const original = await search.elementHandle()
    // 先量当前字体与计数下的临界宽度，在两侧验证分组并反向恢复。
    let boundary
    for (const step of ['wide', 'below', 'above', 'restore']) {
      const width = step === 'wide' ? 2200 : step === 'restore' ? 1920 : boundary + (step === 'below' ? -5 : 5)
      await page.setViewportSize({ width, height: 1080 })
      await waitForFiniteAnimations(page)
      const [spacing] = await assertBusinessToolbarSpacing(page, `应付 ${width}`)
      assert.ok(spacing.sourceGap, '应付的数据来源和表格工具必须同排')
      const layout = await command.evaluate((bar) => {
        const part = (key) => bar.querySelector(`.erp-business-operation-panel__${key}`).getBoundingClientRect()
        const search = part('search')
        const quick = part('quick')
        return {
          left: part('content-switch').left,
          quickLeft: quick.left,
          quickTop: quick.top,
          searchWidth: search.width,
          searchBottom: search.bottom,
          centers: ['content-switch', 'search', 'filter', 'tools'].map((key) => part(key).top + part(key).height / 2),
        }
      })
      if (step === 'wide') boundary = Math.ceil(width - (layout.searchWidth - 268))
      assert.ok(layout.searchWidth >= 268)
      assert.ok(Math.max(...layout.centers) - Math.min(...layout.centers) <= 1, '视图、搜索、筛选、来源和工具保持同排')
      if (width < boundary) {
        assert.ok(layout.quickTop >= layout.searchBottom && layout.quickLeft === layout.left, '临界宽度不足时状态整组在下一行左对齐')
      } else {
        assert.ok(layout.quickTop < layout.searchBottom && layout.quickLeft > layout.left, '宽度足够时状态回到视图旁')
      }
      assert.equal(await search.evaluate((node, first) => node === first, original), true)
      assert.equal(await search.inputValue(), '未提交的查询')
      if (step === 'below' || step === 'restore') await command.screenshot({ path: path.join(outputDir, `payables-toolbar-${step}.png`) })
    }
    await original.dispose()
  }
  async function verifyOutsourcingReturn(page) {
    const navigation = page.getByRole('tablist', { name: '委外订单内容分类' })
    const workspace = page.locator('.erp-outsourcing-orders-page .erp-business-toolbar-workspace')
    const body = workspace.locator('[data-business-view-panel="contracts"] tbody.ant-table-tbody')
    const original = await body.elementHandle()
    const search = workspace.locator('.erp-business-operation-panel__search input')
    const input = await search.elementHandle()
    const command = workspace.locator('.erp-business-operation-panel__command')
    const viewport = page.viewportSize()
    await command.getByRole('button', { name: /^不限状态，共 294 /u }).waitFor()
    await search.focus()
    for (const width of [2200, 1680, viewport.width]) {
      await page.setViewportSize({ ...viewport, width })
      await waitForFiniteAnimations(page)
      await assertBusinessToolbarSpacing(page, `委外加工单 ${width}`)
      const layout = await command.evaluate((bar) => {
        const rect = (key) => bar.querySelector(`[data-toolbar-group="${key}"]`).getBoundingClientRect()
        const quick = rect('quick')
        const search = rect('search')
        const last = bar.querySelector('[aria-label="页面主操作"] button').getBoundingClientRect()
        return {
          inline: quick.top < search.bottom && quick.right < search.left,
          wrapped: quick.top >= search.bottom,
          right: bar.getBoundingClientRect().right - last.right,
          focused: bar.querySelector('input') === document.activeElement,
        }
      })
      assert.equal(layout.focused, true, '改变宽度不丢失输入焦点')
      assert.ok(Math.abs(layout.right - 12) <= 1, `末项到操作区内沿 ${JSON.stringify(layout)}`)
      if (width === 2200) assert.ok(layout.inline, '空间足够时委外快捷条件回到搜索前')
      if (width === 1680) assert.ok(layout.wrapped, '空间不足时委外快捷条件下移')
      await search.press('Escape')
      await command.screenshot({ path: path.join(outputDir, `outsourcing-toolbar-${width}.png`) })
    }
    for (const top of [0, 360]) {
      await navigation.getByRole('tab', { name: '加工明细', exact: true }).click()
      await workspace.locator('[data-business-view-panel="items"] tr[data-row-key]').first().waitFor()
      await workspace.locator('.ant-spin-spinning:visible').waitFor({ state: 'hidden' })
      assert.equal(await original.evaluate((node) => Boolean(node.closest('[hidden][inert]'))), true)
      assert.equal(await workspace.getByRole('group', { name: '当前记录操作' }).count(), 0)
      const source = workspace.getByRole('button', { name: '数据来源', exact: true })
      assert.equal(await source.getAttribute('aria-expanded'), 'false')
      assert.ok(await workspace.locator('.erp-business-operation-panel__search').evaluate((el) => el.clientWidth > 340))
      const keyword = await search.inputValue()
      await source.click()
      const panel = workspace.getByRole('region', { name: '数据来源' })
      await panel.getByRole('button', { name: '委外订单', exact: true }).waitFor()
      assert.doesNotMatch(await panel.innerText(), /应付与对账|库存查询/u)
      await panel.getByRole('button', { name: '关闭数据来源' }).click()
      assert.equal(await search.inputValue(), keyword)
      await page.locator('.erp-admin-content').evaluate((node, y) => { node.scrollTop = y }, top)
      await waitForFiniteAnimations(page)
      // 从点击前开始采样，不能只比较等待动画结束后的两张静态图。
      await workspace.evaluate((root) => {
        const box = (selector) => {
          const rect = root.querySelector(selector)?.getBoundingClientRect()
          return rect ? [rect.x, rect.y, rect.width, rect.height] : []
        }
        const sample = () => {
          const header = box('[data-business-view-panel="contracts"]:not([hidden]) .ant-table-sticky-holder')
          return {
            controls: ['content-switch', 'search', 'filter'].flatMap((key) => box(`.erp-business-operation-panel__${key}`)),
            header: header[1],
            bottom: root.querySelector('.erp-business-operation-panel').getBoundingClientRect().bottom,
            actions: root.querySelectorAll('.erp-business-selection-action-bar__compact-visible button').length,
          }
        }
        window.__orderFrames = [sample()]
        const tick = () => {
          window.__orderFrames.push(sample())
          window.__orderFrame = requestAnimationFrame(tick)
        }
        window.__orderFrame = requestAnimationFrame(tick)
      })
      await navigation.getByRole('tab', { name: '委外加工单', exact: true }).click()
      await body.waitFor()
      await waitForFiniteAnimations(page)
      const frames = await page.evaluate(() => {
        cancelAnimationFrame(window.__orderFrame)
        return window.__orderFrames
      })
      const orders = frames.filter((frame) => frame.header !== undefined)
      await writeFile(path.join(outputDir, `outsourcing-return-${top}.json`), JSON.stringify(frames, null, 2))
      assert.ok(orders.length > 1, '应采集订单出现后的连续帧')
      // 两视图的工具不同，输入宽度可随视图改变一次，切换过程中不能出现第三种布局。
      for (const frame of frames) {
        assert.equal(frame.controls.length, 12)
        const expected = frame.header === undefined ? frames[0] : orders.at(-1)
        assert.ok(frame.controls.slice(0, 4).every((value, i) => Math.abs(value - frames[0].controls[i]) <= 1), '页签位置和尺寸保持不变')
        assert.ok(frame.controls.every((value, i) => Math.abs(value - expected.controls[i]) <= 1),
          `搜索与筛选须从各自首帧排稳 ${JSON.stringify([frame.controls, expected.controls])}`)
      }
      for (const frame of orders) {
        assert.ok(Math.abs(frame.header - orders.at(-1).header) <= 1, '订单表头首次可见即在最终位置')
        if (top) assert.ok(Math.abs(frame.header - frame.bottom) <= 1, '吸顶表头紧贴操作栏')
        assert.equal(frame.actions, orders.at(-1).actions, '操作按钮首帧已完成分组')
      }
      assert.equal(await search.evaluate((node, first) => node === first, input), true)
      assert.equal(await body.evaluate((node, first) => node === first, original), true)
      assert.equal(await workspace.locator('[data-table-scroll-toolbar]').count(), 1)
    }
    await input.dispose()
    await original.dispose()
  }
  async function inspect(page, label, width) {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await checkToolbarInsets(page, `${label} ${width}`)
    const command = page.locator('.erp-business-operation-panel__command').first()
    const metrics = await command.evaluate((element) => {
      const box = element.getBoundingClientRect()
      const groups = [...element.children].flatMap((child) => child.classList.contains('erp-business-operation-panel__command-host') ? [...child.children] : [child])
      const pageRoot = element.closest('.erp-business-page-layout')
      const heading = pageRoot?.querySelector(':scope > .erp-business-page-header-card')
      const panel = element.closest('.erp-business-operation-panel')
      const headingBox = heading?.getBoundingClientRect()
      const panelBox = panel?.getBoundingClientRect()
      const headerSpacing = headingBox?.height > 0 && panelBox?.height > 0
        ? { actual: panelBox.top - headingBox.bottom, expected: parseFloat(getComputedStyle(pageRoot).getPropertyValue('--erp-page-gap')) }
        : null
      return { command: box.toJSON(), headerSpacing, groups: groups.map((group) => ({ name: group.className, ...group.getBoundingClientRect().toJSON() })).filter((group) => group.width > 1) }
    })
    for (const group of metrics.groups) {
      assert.ok(group.left >= metrics.command.left - 1 && group.right <= metrics.command.right + 1, `${label} 工具组应在所属栏内: ${JSON.stringify(metrics)}`)
      assert.ok(group.top >= metrics.command.top - 1 && group.bottom <= metrics.command.bottom + 1, `${label} 工具组应完整可见: ${JSON.stringify(metrics)}`)
    }
    if (metrics.headerSpacing) {
      assert.ok(Math.abs(metrics.headerSpacing.actual - metrics.headerSpacing.expected) <= 1, `${label} 标题与查询区沿用页面标准间距: ${JSON.stringify(metrics.headerSpacing)}`)
    }
    assert.equal(await page.locator('.erp-business-page-header-card--secondary').count(), 0, `${label} 内容分类不另起页头`)
    assert.doesNotMatch(await page.locator('.erp-admin-outlet').first().innerText(), /业务决定|共用交互|共用位置|按权限出现|扩展分类 [A-E]/u)
    await assertNoHorizontalOverflow(page, `${label}-${width}`)
    return { label, width, ...metrics }
  }
  const orderExamples = [
    { key: 'purchase', path: '/erp/purchase/accessories', labels: ['订单列表', '采购明细'] },
    { key: 'sales', path: '/erp/sales/project-orders/sales-orders', labels: ['销售订单'] },
  ].map((example) => ({
    name: `business-toolbar-composition-${example.key}`,
    path: example.path,
auth: 'admin',
effectiveSession: session,
    viewport: { width: 1920, height: 1080 },
deviceScaleFactor: 2,
    verify: async (page) => {
      const navigation = example.labels.length > 1
        ? page.locator('.erp-business-operation-panel__content-switch').getByRole('tablist', { name: '查询视图', exact: true })
        : null
      await navigation?.getByRole('tab', { name: example.labels[0], selected: true, exact: true }).waitFor()
      await navigation?.evaluate((element) => { window.__toolbarContentNavigation = element })
      await page.locator('.erp-business-operation-panel__search input').first().waitFor()
      await page.locator('.erp-business-operation-panel__command').first().evaluate((element) => { window.__toolbarCommand = element })
      const evidence = []
      for (const width of [1920, 1366, 820, 760, 390]) {
        await page.setViewportSize({ width, height: 1080 })
        for (const label of navigation ? [...example.labels.slice(1), example.labels[0]] : example.labels) {
          await navigation?.getByRole('tab', { name: label, exact: true }).click()
          await navigation?.getByRole('tab', { name: label, selected: true, exact: true }).waitFor()
          await page.locator('.erp-business-operation-panel__search input').first().waitFor()
          if (navigation) assert.equal(await navigation.evaluate((element) => element === window.__toolbarContentNavigation), true, `${label} 分类条保持挂载`)
          assert.equal(await page.locator('.erp-business-operation-panel__command').first().evaluate((element) => element === window.__toolbarCommand), true, `${label} 工具栏保持挂载`)
          evidence.push(await inspect(page, `${example.key}-${label}`, width))
          if (width === 760 && (example.key === 'sales' || label === '采购明细')) {
            await waitForFiniteAnimations(page)
            const centers = await page.locator('.erp-business-operation-panel__command').first().evaluate((bar, first) =>
              [first, 'search', 'filter'].map((part) => {
                const rect = bar.querySelector(`.erp-business-operation-panel__${part}`).getBoundingClientRect()
                return rect.top + rect.height / 2
              }), navigation ? 'content-switch' : 'quick')
            assert.ok(Math.max(...centers) - Math.min(...centers) <= 1, `${label} 的分类、搜索、筛选应同排 ${JSON.stringify(evidence.at(-1))}`)
          }
          await assertStickyToolbarSurfaces(page)
        }
      }
      await page.setViewportSize({ width: 1920, height: 1080 })
      const search = page.locator('.erp-business-operation-panel__search input').first()
      await search.fill('STYLE')
      await search.press('Enter')
      if (navigation) {
        await navigation.getByRole('tab', { name: example.labels[1], exact: true }).click()
        await navigation.getByRole('tab', { name: example.labels[0], exact: true }).click()
      }
      assert.equal(await search.inputValue(), 'STYLE', '操作栏保留本页已提交查询')
      const tools = page.getByRole('button', { name: '表格工具', exact: true })
      await tools.click()
      await page.getByRole('menuitem', { name: /列设置/u }).waitFor()
      await page.keyboard.press('Escape')
      await page.getByRole('menuitem', { name: /列设置/u }).waitFor({ state: 'hidden' })
      await page.screenshot({ path: path.join(outputDir, `toolbar-${example.key}-4k.png`) })
      const headingBox = await page.locator('.erp-business-page-header-card').first().boundingBox()
      const commandBox = await page.locator('.erp-business-operation-panel__command').first().boundingBox()
      await page.screenshot({ path: path.join(outputDir, `toolbar-${example.key}-header.png`), clip: { x: headingBox.x, y: headingBox.y, width: headingBox.width, height: commandBox.y + commandBox.height - headingBox.y } })
      await writeFile(path.join(outputDir, `toolbar-${example.key}-geometry.json`), JSON.stringify(evidence, null, 2))
    },
  }))
  return [
    ...orderExamples,
    ...[
      { key: 'light', width: 1920 },
      { key: 'dark-narrow', width: 1024, themeMode: 'dark' },
      { key: 'phone-width', width: 390 },
    ].map(({ key, width, themeMode = 'light' }) => ({
      name: `business-list-surface-spacing-${key}`,
      path: '/erp/purchase/processing-contracts',
      auth: 'admin',
      effectiveSession: session,
      themeMode,
      viewport: { width, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await createOutsourcingSummaryScenarios({ assert, assertNoHorizontalOverflow, customerRuntimeEffectiveSession, outputDir })[0].beforeNavigate(page)
        if (key !== 'light') return
        // 同时覆盖一位和两位计数，避免用加载占位符推算临界宽度。
        const counts = { DRAFT: 3, POSTED: 40, SETTLED: 4, CANCELLED: 4 }
        const facts = Object.entries(counts).flatMap(([status, count]) => Array(count).fill(status))
          .map((status, index) => ({
            id: index + 1, fact_no: `SIM-PAY-${index + 1}`, fact_type: 'PAYABLE', status,
            counterparty_type: 'SUPPLIER', counterparty_id: 1, amount: '100', currency: 'CNY',
            outstanding_amount: status === 'POSTED' ? '100' : '0', version: 1,
          }))
        await page.route('**/rpc/operational_fact', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'list_finance_facts' || params.fact_type !== 'PAYABLE') return route.fallback()
          const result = styleRpcResult({ ...stylePaginatedRpcData(facts, 'finance_facts', params), status_counts: counts })
          await route.fulfill({ json: { jsonrpc: '2.0', id, result } })
        })
        const orderCounts = { draft: 90, submitted: 90, confirmed: 114 }
        const orders = Object.entries(orderCounts).flatMap(([status, count]) => Array(count).fill(status))
          .map((status, index) => ({
            id: index + 1,
            outsourcing_order_no: `SIM-OUT-${index + 1}`,
            supplier_id: 1,
            supplier_snapshot: { name: '模拟加工厂' },
            currency: 'CNY',
            lifecycle_status: status,
            version: 1,
            item_count: 4,
            order_date: 1788883200,
            updated_at: 1788883200,
          }))
        await page.route('**/rpc/outsourcing_order', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'list_outsourcing_orders') return route.fallback()
          const result = styleRpcResult({ ...stylePaginatedRpcData(orders, 'outsourcing_orders', params), status_counts: orderCounts })
          await route.fulfill({ json: { jsonrpc: '2.0', id, result } })
        })
      },
      verify: async (page) => {
        const entries = [
          { key: 'outsourcing', path: '/erp/purchase/processing-contracts', navigation: '委外订单内容分类', labels: ['委外加工单', '加工明细'] },
          ...Object.entries(WAREHOUSE_HANDLING_VIEWS).map(([direction, views]) => ({ key: direction, path: `/erp/warehouse/${direction}`, navigation: direction === 'inbound' ? '收货入库分类' : '发料领用分类', labels: views.map(({ label }) => label) })),
          { key: 'inventory', path: '/erp/warehouse/inventory', navigation: '库存台账分类', labels: INVENTORY_VIEWS.map(({ label }) => label) },
          { key: 'purchase', path: '/erp/purchase/accessories', navigation: '查询视图', labels: ['订单列表', '采购明细'] },
          { key: 'sales', path: '/erp/sales/project-orders/sales-orders', labels: ['销售订单'] },
          { key: 'payables', path: '/erp/finance/payables', navigation: '查询视图', labels: ['账款列表'] },
        ]
        const evidence = []
        for (const entry of entries) {
          if (new URL(page.url()).pathname !== entry.path) await gotoScenarioPath(page, entry.path, { waitUntil: 'domcontentloaded' })
          const navigation = entry.navigation ? page.getByRole('tablist', { name: entry.navigation, exact: true }) : null
          await navigation?.waitFor()
          // 往返后重新测量，保留已加载样式及共享工具栏。
          for (const label of navigation && entry.labels.length > 1 ? [...entry.labels, entry.labels[0]] : entry.labels) {
            await navigation?.getByRole('tab', { name: label, exact: true }).click()
            await navigation?.getByRole('tab', { name: label, selected: true, exact: true }).waitFor()
            await page.locator('.erp-business-operation-panel__search input').first().waitFor()
            await waitForFiniteAnimations(page)
            await page.locator('.erp-admin-content').evaluate((node) => { node.scrollTop = 0 })
            const spacing = await assertBusinessListSurfaceSpacing(page, `${entry.key}-${label}-${key}`)
            if (entry.key === 'outsourcing' && key === 'light') {
              const [tools] = spacing.toolbars
              const group = await readButtonGroupSpacing(page.locator('.erp-business-operation-panel__command'))
              assert.deepEqual(group.gaps, [8], `${label} 应测到两个同组工具按钮，横滚连体按钮不拆开量`)
              assert.ok(tools?.sourceGap, `${label} 宽屏应测到数据来源和列表工具`)
              if (label === '委外加工单') assert.ok(tools.primaryGap, '宽屏应测到列表工具和新建加工合同')
            }
            evidence.push(spacing)
            await assertStickyToolbarSurfaces(page)
            await assertNoHorizontalOverflow(page, `${entry.key}-${label}-${key}`)
          }
          if (['outsourcing', 'inbound', 'outbound'].includes(entry.key)) await page.screenshot({ path: path.join(outputDir, `list-spacing-${entry.key}-${key}.png`) })
          if (entry.key === 'outsourcing' && key === 'light') await verifyOutsourcingReturn(page)
          if (entry.key === 'payables' && key === 'light') await verifyPayableWrapping(page)
        }
        await writeFile(path.join(outputDir, `list-spacing-${key}.json`), JSON.stringify(evidence, null, 2))
      },
    })),
    {
      name: 'business-list-surface-spacing-recovery',
      path: '/erp/purchase/processing-contracts',
      auth: 'admin',
      effectiveSession: session,
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await page.route('**/rpc/outsourcing_order', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method !== 'list_outsourcing_orders' || params.keyword !== 'SPACING-NO-RESULT') return route.fallback()
          await new Promise((resolve) => setTimeout(resolve, 1000))
          await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(stylePaginatedRpcData([], 'outsourcing_orders', params)) } })
        })
      },
      verify: async (page) => {
        const evidence = []
        const rows = page.locator('.erp-outsourcing-orders-page .erp-business-data-table-card tbody tr.ant-table-row')
        await rows.first().waitFor()
        await rows.first().click()
        await page.locator('.erp-outsourcing-orders-page tr.ant-table-row-selected').waitFor()
        await waitForFiniteAnimations(page)
        evidence.push(await assertBusinessListSurfaceSpacing(page, '已选择当前记录'))
        const search = page.locator('.erp-business-operation-panel__search input').first()
        await search.fill('SPACING-NO-RESULT')
        await search.press('Enter')
        await page.locator('.erp-business-data-table-card .ant-spin-spinning').waitFor()
        evidence.push(await assertBusinessListSurfaceSpacing(page, '列表加载中'))
        await page.getByText('暂无加工合同', { exact: true }).waitFor()
        evidence.push(await assertBusinessListSurfaceSpacing(page, '空结果'))
        await search.fill('')
        await search.press('Enter')
        await rows.first().waitFor()
        await waitForFiniteAnimations(page)
        evidence.push(await assertBusinessListSurfaceSpacing(page, '清空搜索后恢复'))
        await page.screenshot({ path: path.join(outputDir, 'list-spacing-recovery-4k.png') })
        await writeFile(path.join(outputDir, 'list-spacing-recovery.json'), JSON.stringify(evidence, null, 2))
      },
    },
    {
      name: 'business-toolbar-form-entry',
path: '/erp/warehouse/shipments',
auth: 'admin',
effectiveSession: session,
      viewport: { width: 1920, height: 1080 },
deviceScaleFactor: 2,
      verify: async (page) => {
        const navigation = page.locator('.erp-business-module-tabs')
        await navigation.getByRole('tab', { name: '成品出货', selected: true, exact: true }).waitFor()
        await navigation.evaluate((element) => { window.__toolbarFormNavigation = element })
        await page.getByRole('button', { name: '新建出货单' }).click()
        const editor = page.locator('.erp-business-form-page:not([hidden])')
        await editor.getByRole('heading', { name: '新建出货单', exact: true }).waitFor()
        await page.waitForFunction(() => document.querySelector('.erp-business-form-page:not([hidden])')?.getAttribute('aria-busy') === 'false')
        assert.equal(await page.locator('.erp-shipments-page .erp-business-operation-panel').isVisible(), false, '整页编辑隐藏父工作区的查询和分类')
        await page.screenshot({ path: path.join(outputDir, 'toolbar-form-entry-4k.png') })
        await editor.getByRole('button', { name: '返回列表', exact: true }).click()
        await editor.waitFor({ state: 'hidden' })
        await navigation.waitFor()
        assert.equal(await navigation.evaluate((element) => element === window.__toolbarFormNavigation), true, '返回列表复用仓储页签')
        await page.getByRole('button', { name: '表格工具', exact: true }).waitFor()
        await inspect(page, 'warehouse-form-return', 1920)
      },
    },
    {
      name: 'business-toolbar-dynamic-options-growth',
path: '/erp/warehouse/inventory?view=balances',
auth: 'admin',
effectiveSession: session,
      viewport: { width: 1366, height: 900 },
      beforeNavigate: async (page) => {
        await page.route('**/rpc/**', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (!['list_warehouses', 'list_material_warehouses'].includes(method)) return route.fallback()
          const warehouses = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, code: `WH-TOOLBAR-${index + 1}`, name: `布局核对仓库 ${String(index + 1).padStart(2, '0')} · 长名称材料与成品存放区`, status: 'ACTIVE', is_active: true }))
          await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(stylePaginatedRpcData(warehouses, 'warehouses', params)) } })
        })
      },
      verify: async (page) => {
        const categories = page.getByRole('tablist', { name: '库存台账分类', exact: true })
        await categories.getByRole('tab', { name: '库存余额', selected: true, exact: true }).waitFor()
        await page.getByRole('button', { name: '筛选', exact: true }).click()
        const picker = page.getByRole('combobox', { name: '仓库', exact: true })
        await page.locator('.ant-select').filter({ has: picker }).locator('.ant-select-selector').click()
        await picker.fill('仓库 30')
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({ hasText: '布局核对仓库 30 · 长名称材料与成品存放区' }).click()
        await page.getByRole('button', { name: '收起', exact: true }).click()
        assert.equal(await categories.getByRole('tab').count(), 3, '动态仓库名单增长不增加库存内容分类')
        const evidence = await inspect(page, 'inventory-30-warehouses', 1366)
        await page.screenshot({ path: path.join(outputDir, 'toolbar-dynamic-options-growth.png') })
        await writeFile(path.join(outputDir, 'toolbar-dynamic-options-growth.json'), JSON.stringify(evidence, null, 2))
      },
    },
  ]
}
