import assert from 'node:assert/strict'
import path from 'node:path'
import { writeFile } from 'node:fs/promises'
import { expect } from 'playwright/test'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'
import { isTransparentColor, parseRgb } from './colorAssertions.mjs'
import { openERPAppearance } from './themeAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { closeBusinessFormPage } from './businessFormPageAssertions.mjs'

export async function assertStickyToolbarSurfaces(page, required = false) {
  const toolbars = page.locator('.erp-admin-content :is([data-page-table-toolbar], .erp-business-operation-panel.ant-card):visible')
  const surfaces = await toolbars.evaluateAll((nodes) => nodes
    .filter((node) => getComputedStyle(node).position === 'sticky')
    .map((toolbar) => {
      const panelSelector = '.erp-business-operation-panel.ant-card'
      const panel = toolbar.matches(panelSelector) ? toolbar : toolbar.querySelector(panelSelector)
      if (!panel) return { toolbar: toolbar.className, panel: null }

      const wrappers = []
      for (let node = panel.parentElement; node && toolbar.contains(node); node = node.parentElement) {
        const style = getComputedStyle(node)
        wrappers.push({ background: style.backgroundColor, image: style.backgroundImage, shadow: style.boxShadow })
      }
      const style = getComputedStyle(panel)
      return {
        toolbar: toolbar.className,
        wrappers,
        panel: {
          background: style.backgroundColor,
          shadow: style.boxShadow,
          radii: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomLeftRadius, style.borderBottomRightRadius],
        },
      }
    }))

  if (required) assert(surfaces.length > 0, `${page.url()} 应有可见的吸顶工具栏`)
  for (const { toolbar, wrappers, panel } of surfaces) {
    assert(panel, `${page.url()} 的吸顶工具栏 ${toolbar} 应使用共享圆角面板`)
    assert(wrappers.every(({ background, image, shadow }) => isTransparentColor(background) && image === 'none' && shadow === 'none'),
      `${page.url()} 的吸顶外层应透出圆角：${JSON.stringify(wrappers)}`)
    assert(panel.radii.every((radius) => Number.parseFloat(radius) > 0) && parseRgb(panel.background)?.[3] === 1 && panel.shadow !== 'none',
      `${page.url()} 的圆角面板应绘制完整底色和阴影：${JSON.stringify(panel)}`)
  }
  return surfaces
}

export async function assertStickyGeometry(page) {
  await page.waitForFunction(() => {
    const root = document.querySelector('.erp-admin-content')
    const toolbar = document.querySelector('.erp-business-operation-panel')
    const header = document.querySelector('.ant-table-sticky-holder')
    const row = document.querySelector('.ant-table-body tr.ant-table-row')
    const headings = [...(header?.querySelectorAll('th') || [])]
    const cells = [...(row?.cells || [])]
    const aligned = headings.length > 0 && headings.length === cells.length && headings.every((cell, index) =>
      Math.abs(cell.getBoundingClientRect().left - cells[index].getBoundingClientRect().left) <= 1 &&
      Math.abs(cell.getBoundingClientRect().width - cells[index].getBoundingClientRect().width) <= 1)
    return root.scrollTop > 50 && header &&
      Math.abs(header.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom) <= 1 && aligned
  })
  const metrics = await page.locator('.erp-business-page-layout').evaluate((node) => {
    const root = node.closest('.erp-admin-content')
    const toolbar = node.querySelector('.erp-business-operation-panel')
    const header = node.querySelector('.ant-table-sticky-holder')
    const body = node.querySelector('.ant-table-body')
    const row = body.querySelector('tr.ant-table-row')
    const cells = [...row.cells].map((cell) => cell.getBoundingClientRect())
    const headings = [...header.querySelectorAll('th')].map((cell) => cell.getBoundingClientRect())
    return {
      top: root.getBoundingClientRect().top,
      toolbarTop: toolbar.getBoundingClientRect().top,
      toolbarBottom: toolbar.getBoundingClientRect().bottom,
      headerTop: header.getBoundingClientRect().top,
      titleBottom: root.querySelector('.erp-business-page-header-card').getBoundingClientRect().bottom,
      columnsAligned: headings.length === cells.length && headings.every((cell, index) =>
        Math.abs(cell.left - cells[index].left) <= 1 && Math.abs(cell.width - cells[index].width) <= 1),
      documentOverflow: document.documentElement.scrollWidth - innerWidth,
    }
  })
  assert(Math.abs(metrics.toolbarTop - metrics.top) <= 1, JSON.stringify(metrics))
  assert(metrics.titleBottom < metrics.top, '模块页头应滚走，操作栏与表头保持吸顶')
  assert(metrics.columnsAligned, `表头和数据列必须对齐: ${JSON.stringify(metrics)}`)
  assert(metrics.documentOverflow <= 1, '页面不能出现横向溢出')
  await assertStickyToolbarSurfaces(page, true)
}

export async function verifyStickyToolbarFilter(page) {
  const trigger = page.getByRole('button', { name: '筛选', exact: true })
  await trigger.press('Enter')
  const filter = page.getByRole('dialog', { name: '筛选条件', exact: true })
  await expect(filter).toBeFocused()
  const bounds = await filter.boundingBox()
  assert(bounds && bounds.y >= 0 && bounds.y + bounds.height <= page.viewportSize().height + 1, '吸顶后的筛选内容须可达')
  await page.keyboard.press('Escape')
  await filter.waitFor({ state: 'hidden' })
  await expect(trigger).toBeFocused()
  return trigger
}

async function verifySplitCollapseHeader(page, outputDir, layout, collapsedRail = false) {
  const root = page.locator('.erp-admin-content')
  const workspace = root.locator('.erp-split-workspace')
  const left = workspace.locator('.erp-split-pane--left')
  await root.evaluate((pane) => { pane.scrollTop = 0 })
  await page.getByRole('button', { name: '分栏', exact: true }).click()
  await expect(workspace).toHaveAttribute('data-split-open', 'true')
  await expect(left.locator('[data-erp-list-operation-rail]')).toHaveCount(0)
  await left.evaluate((pane) => { pane.scrollTop = 500 })
  await waitForFiniteAnimations(page)

  const probe = await workspace.evaluateHandle((node) => {
    const frames = []
    const capture = () => {
      const open = node.dataset.splitOpen === 'true'
      const pane = open ? node.querySelector('.erp-split-pane--left') : node.closest('.erp-admin-content')
      const header = pane.querySelector('.ant-table-sticky-holder')
      const toolbar = pane.querySelector('.erp-business-operation-panel')
      const headerBox = header?.getBoundingClientRect()
      const record = header && [...pane.querySelectorAll('.ant-table-tbody > tr[data-row-key]')]
        .find((row) => row.getBoundingClientRect().bottom > headerBox.bottom + 1)
      const headings = [...(header?.querySelectorAll('th') || [])]
      const columnError = record && headings.length > 0 && headings.length === record.cells.length
        ? Math.max(...headings.map((cell, index) => {
          const heading = cell.getBoundingClientRect()
          const data = record.cells[index].getBoundingClientRect()
          return Math.max(Math.abs(heading.left - data.left), Math.abs(heading.width - data.width))
        }))
        : null
      const paneTop = pane.getBoundingClientRect().top + pane.clientTop
      const rail = pane.querySelector('[data-erp-list-operation-rail]')
      frames.push({
        open,
        side: Boolean(rail),
        railWidth: rail?.getBoundingClientRect().width ?? 0,
        scroll: pane.scrollTop,
        headerTop: headerBox?.top ?? null,
        toolbarBottom: toolbar?.getBoundingClientRect().bottom ?? null,
        paneTop,
        record: record?.dataset.rowKey ?? null,
        columnError,
      })
    }
    capture()
    let frame = requestAnimationFrame(function sample() {
      capture()
      if (frames.length < 120) frame = requestAnimationFrame(sample)
    })
    return { frames, stop: () => cancelAnimationFrame(frame) }
  })
  try {
    await workspace.getByRole('button', { name: '收起分栏', exact: true }).click()
    await expect(workspace).toHaveAttribute('data-split-open', 'false')
    const frames = await probe.evaluate(async ({ frames }) => {
      for (let i = 0; i < 8; i += 1) await new Promise(requestAnimationFrame)
      return frames
    })
    const pageKey = new URL(page.url()).pathname.split('/').at(-1)
    await writeFile(path.join(outputDir, `desktop-list-split-collapse-${pageKey}-${layout}.json`), JSON.stringify(frames, null, 2))
    const before = frames.findLast(({ open }) => open)
    const closed = frames.filter(({ open }) => !open)
    assert(before?.record && before.scroll > 200 && closed.length >= 3, '采集分栏内的吸顶状态和收起后的连续帧')
    for (const frame of closed) {
      const target = layout === 'side' ? frame.paneTop : frame.toolbarBottom
      assert.equal(frame.side, layout === 'side', '还原后的首帧应使用当前偏好的布局')
      if (collapsedRail) assert.equal(frame.railWidth, 40, '收起分栏后首帧恢复已收起的侧栏')
      assert.equal(frame.record, before.record, '收起后每一帧保留分栏内正在阅读的记录')
      assert(frame.headerTop !== null && target !== null && Math.abs(frame.headerTop - target) <= 1, `表头首帧与工具栏边缘对齐：${JSON.stringify(frame)}`)
      assert(frame.columnError !== null && frame.columnError <= 1, `表头首帧与数据列对齐：${JSON.stringify(frame)}`)
    }
  } finally {
    await probe.evaluate(({ stop }) => stop())
    await probe.dispose()
  }
}

export function createBusinessListStickyScenarios({ customerRuntimeEffectiveSession, outputDir }) {
  const scenarios = ['purchase', 'sales'].map((kind) => {
    const purchase = kind === 'purchase'
    const endpoint = `**/rpc/${kind}_order`
    const listKey = `${kind}_orders`
    const numberKey = purchase ? 'purchase_order_no' : 'order_no'
    const prefix = purchase ? 'PO' : 'SO'
    const rows = Array.from({ length: 45 }, (_, index) => ({
      id: index + 1,
      [numberKey]: `${prefix}-STICKY-${String(index + 1).padStart(3, '0')}`,
      customer_id: 1,
      supplier_id: 1,
      customer_snapshot: { id: 1, name: '用于核对长名称和操作栏换行的模拟客户' },
      supplier_snapshot: { id: 1, name: '用于核对长名称和操作栏换行的模拟供应商' },
      lifecycle_status: 'draft',
      currency: 'CNY',
      version: 1,
      item_count: 1,
      created_at: 1790430000,
      updated_at: 1790430000,
    }))
    return {
      name: `business-list-sticky-${kind}`,
      path: purchase ? '/erp/purchase/accessories' : '/erp/sales/project-orders/sales-orders',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await page.route(endpoint, async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method !== `list_${listKey}`) return route.fallback()
          const matching = rows.filter((row) => !params.keyword || row[numberKey].includes(params.keyword))
          await route.fulfill({
            json: {
              jsonrpc: '2.0',
              id,
              result: styleRpcResult(stylePaginatedRpcData(matching, listKey, params)),
            },
          })
        })
      },
      verify: async (page) => {
        const root = page.locator('.erp-admin-content')
        const table = page.locator('.erp-business-data-table-card--sticky')
        const actions = page.locator('.erp-business-selection-action-bar')
        await table.locator('tr[data-row-key="20"]').waitFor()
        await table.locator('tr[data-row-key="20"] input').check()
        await root.evaluate((node) => { node.scrollTop = node.scrollHeight })
        await assertStickyGeometry(page)
        assert((await actions.innerText()).includes(`${prefix}-STICKY-020`), '吸顶栏必须保留选中单号')

        const filterButton = await verifyStickyToolbarFilter(page)

        await actions.locator('[data-business-action-key="related-tasks"]').click()
        const tasks = page.getByRole('dialog', { name: '相关任务', exact: true })
        await tasks.waitFor({ state: 'visible' })
        await tasks.getByRole('button', { name: '关闭', exact: true }).click()
        await tasks.waitFor({ state: 'hidden' })
        await assertStickyGeometry(page)
        await page.screenshot({ path: path.join(outputDir, `business-list-sticky-${kind}-scrolled.png`) })

        await page.setViewportSize({ width: 1280, height: 600 })
        await root.evaluate((node) => { node.scrollTop = node.scrollHeight })
        await assertStickyGeometry(page)
        const tabKey = process.platform === 'darwin' && page.context().browser().browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab'
        await filterButton.press(`Shift+${tabKey}`)
        assert(await filterButton.evaluate((node) => {
          const toolbar = node.closest('.erp-business-operation-panel')
          return toolbar.contains(document.activeElement) && document.activeElement.matches(':focus-visible')
        }), '窄窗吸顶时可用键盘返回前一个工具栏控件')
        await page.keyboard.press(tabKey)
        assert(await filterButton.evaluate((node) => document.activeElement === node && node.matches(':focus-visible')), '正向 Tab 返回可见的筛选焦点')
        await assertStickyGeometry(page)
        const body = table.locator('.ant-table-body')
        await body.evaluate((node) => { node.scrollLeft = node.scrollWidth })
        await assertStickyGeometry(page)

        await page.setViewportSize({ width: 1280, height: 480 })
        await page.waitForFunction(() => !document.querySelector('.ant-table-sticky-holder'))
        assert((await actions.innerText()).includes(`${prefix}-STICKY-020`), '短窗口切换保留选择')
        await page.setViewportSize({ width: 1440, height: 900 })
        await table.waitFor()
        await root.evaluate((node) => { node.scrollTop = node.scrollHeight })
        await assertStickyGeometry(page)
        await actions.getByRole('button', { name: /^清空(?:已选)?$/u }).click()
        assert(await actions.locator('[data-business-action-key="related-tasks"]').isDisabled())
        const search = page.locator('.erp-business-operation-panel').getByRole('textbox')
        await search.fill('NO-STICKY-MATCH')
        await search.press('Enter')
        await table.locator('.ant-empty').waitFor()
        assert.equal(await page.locator('tr.ant-table-row').count(), 0)
        await search.fill('')
        await search.press('Enter')
        await table.locator('tr[data-row-key="20"]').waitFor()
        await root.evaluate((node) => { node.scrollTop = node.scrollHeight })
        await assertStickyGeometry(page)
        await root.evaluate((node) => { node.scrollTop = 0 })
        assert(await page.getByRole('heading', { name: purchase ? '采购订单' : '销售订单', exact: true }).isVisible())
      },
    }
  })
  const sales = scenarios[1]
  const customers = Array.from({ length: 45 }, (_, index) => ({
    id: index + 1,
    code: `C-RAIL-${index + 1}`,
    name: `列表布局测试客户 ${index + 1}`,
    status: 'active',
  }))
  const auditEvents = Array.from({ length: 45 }, (_, index) => ({
    id: index + 1,
    source: 'workflow',
    event_key: 'workflow_task.reassign',
    created_at: 1790430000 - index * 100,
    actor_label: '布局测试管理员',
    target_label: `测试任务 ${index + 1}`,
  }))
  const inventoryLots = Array.from({ length: 45 }, (_, index) => ({
    id: 401 + index,
    subject_type: 'MATERIAL',
    subject_id: 1,
    warehouse_id: 1,
    lot_no: `LOT-RAIL-${index + 1}`,
    status: 'ACTIVE',
    received_at: 1790430000,
  }))

  return [...scenarios, {
    ...sales,
    name: 'desktop-list-rail-workspace',
    viewport: { width: 2560, height: 900 },
    deviceScaleFactor: 1,
    adminProfile: { erp_preferences: { appearance: { listOperationLayout: 'side' } } },
    verify: async (page) => {
      const root = page.locator('.erp-admin-content')
      const left = root.locator('.erp-split-pane--left')
      const right = root.locator('.erp-split-pane--right')
      const toggle = (pane) => pane.getByRole('button', { name: /^(收起|展开)操作区$/u })
      const openSplit = () => root.getByRole('button', { name: '分栏', exact: true }).click()
      await expect(toggle(left)).toHaveAccessibleName('收起操作区')
      await openSplit()
      await right.getByRole('combobox', { name: '选择右栏页面' }).click()
      await page.locator('.ant-select-dropdown:visible').getByText('销售订单', { exact: true }).click()
      await expect(toggle(right)).toHaveAccessibleName('收起操作区')
      await expect(toggle(left)).toHaveAccessibleName('收起操作区')
      await right.locator('tr[data-row-key="20"] input').check()
      await right.evaluate((pane) => { pane.scrollTop = 660 })
      await waitForFiniteAnimations(page)
      await toggle(right).click()
      await expect(toggle(right)).toHaveAccessibleName('展开操作区')
      await expect(toggle(left)).toHaveAccessibleName('收起操作区')
      const readScroll = () => right.evaluate((pane) => pane.scrollTop)
      const scrolled = await readScroll()
      assert(scrolled > 500, '验证右栏处于滚动后的收起状态')
      const rightBody = right.locator('.ant-table-body')
      const rightHeader = right.locator('.ant-table-sticky-holder')
      const rightColumn = await rightBody.evaluate((node) => {
        node.scrollLeft = node.scrollWidth
        return node.scrollLeft
      })
      assert(rightColumn > 0, '右栏需要横向滚动才能查看最后一列')
      const assertIndependentColumns = async () => {
        await expect.poll(() => rightBody.evaluate((node) => node.scrollLeft)).toBe(rightColumn)
        await expect.poll(() => rightHeader.evaluate((node) => node.scrollLeft)).toBe(rightColumn)
        assert.equal(await left.locator('.ant-table-body').evaluate((node) => node.scrollLeft), 0)
      }
      await assertIndependentColumns()
      await page.setViewportSize({ width: 1920, height: 900 })
      await expect(root.locator('[data-erp-list-operation-rail]')).toHaveCount(0)
      await waitForFiniteAnimations(page)
      await page.setViewportSize({ width: 2560, height: 900 })
      await expect(toggle(right)).toHaveAccessibleName('展开操作区')
      await expect(toggle(left)).toHaveAccessibleName('收起操作区')
      await expect.poll(readScroll).toBe(scrolled)
      await assertIndependentColumns()
      await expect(left.locator('tr[data-row-key="20"] input')).not.toBeChecked()
      const close = right.getByRole('button', { name: '收起分栏', exact: true })
      // Preserve the current row when activating the page header by keyboard.
      await close.evaluate((button) => button.focus({ preventScroll: true }))
      await page.keyboard.press('Enter')
      await expect(toggle(right)).toHaveCount(0)
      await openSplit()
      await expect(toggle(right)).toHaveAccessibleName('展开操作区')
      await expect(right.locator('tr[data-row-key="20"] input')).toBeChecked()
      await expect.poll(readScroll).toBe(scrolled)
      await assertIndependentColumns()
      await expect(toggle(left)).toHaveAccessibleName('收起操作区')
    },
  }, {
    name: 'desktop-list-rail-permissions',
    path: '/erp/system/permissions?tab=admins',
    auth: 'admin',
    adminProfile: { erp_preferences: { appearance: { listOperationLayout: 'side' } } },
    viewport: { width: 1300, height: 900 },
    verify: async (page) => {
      for (const tab of ['员工账号', '审批责任']) {
        const panel = page.locator('.erp-permission-page > [role="tabpanel"]:visible')
        const rail = panel.locator('[data-erp-list-operation-rail]')
        await page.getByRole('tab', { name: tab, exact: true }).click()
        const table = panel.locator('.erp-business-data-table-card .ant-table-body')
        await table.locator('tr[data-row-key]').first().waitFor()
        await rail.waitFor()
        await waitForFiniteAnimations(page)
        const railBox = await rail.boundingBox()
        const tableBox = await panel.locator('.erp-business-data-table-card .ant-table-wrapper').boundingBox()
        assert(tableBox.x >= railBox.x + railBox.width && tableBox.y < railBox.y + railBox.height,
          `${tab}的表格与侧栏并排显示`)
        const previous = await table.evaluate((node) => {
          node.scrollLeft = node.scrollWidth
          return node.scrollLeft
        })
        assert(previous > 100, `${tab}列表应能横向查看后续列`)
        await waitForFiniteAnimations(page)
        await rail.getByRole('button', { name: '收起操作区', exact: true }).click()
        await expect.poll(() => table.evaluate((node) => node.scrollLeft)).toBeLessThan(previous)
        await rail.getByRole('button', { name: '展开操作区', exact: true }).click()
        await expect.poll(() => table.evaluate((node) => node.scrollLeft)).toBe(previous)
        await expect.poll(() => table.evaluate((node) => node.parentElement.querySelector('.ant-table-header').scrollLeft)).toBe(previous)
      }
    },
  }, {
    ...sales,
    name: 'desktop-list-operation-layout',
    viewport: { width: 1920, height: 818 },
    beforeNavigate: async (page) => {
      await sales.beforeNavigate(page)
      for (const [domain, methodName, key, rows] of [
        ['masterdata', 'list_customers', 'customers', customers],
        ['admin', 'audit_logs', 'events', auditEvents],
        ['inventory', 'list_inventory_lots', 'inventory_lots', inventoryLots],
      ]) {
        await page.route(`**/rpc/${domain}`, async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method !== methodName || Array.isArray(params.ids)) return route.fallback()
          const result = styleRpcResult(stylePaginatedRpcData(rows, key, params))
          return route.fulfill({ json: { jsonrpc: '2.0', id, result } })
        })
      }
    },
    verify: async (page) => {
      const desktop = { width: 1920, height: 818 }
      const root = page.locator('.erp-admin-content')
      const table = root.locator('.erp-business-data-table-card--sticky')
      const rail = root.locator('[data-erp-list-operation-rail]')
      const toolbar = root.locator('.erp-business-operation-panel.ant-card')
      const search = toolbar.getByRole('textbox').first()
      const railToggle = root.getByRole('button', { name: /^(展开|收起)操作区$/u })
      const setLayout = async (name) => {
        await openERPAppearance(page)
        const dialog = page.getByRole('dialog', { name: '外观与密度' })
        const option = dialog.getByRole('radio', { name, exact: true })
        const side = name === '侧栏操作区'
        await waitForFiniteAnimations(page)
        await option.press('Space')
        await expect(option).toBeChecked()
        await page.waitForFunction((value) => JSON.parse(localStorage.getItem('admin_erp_preferences') || '{}').appearance?.listOperationLayout === value, side ? 'side' : 'top')
        await dialog.getByRole('button', { name: '关闭', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        await expect(rail).toHaveCount(side ? 1 : 0)
      }
      const scrollList = async () => {
        const box = await root.boundingBox()
        const target = await root.evaluate((node) => Math.min(node.scrollTop + 700, node.scrollHeight - node.clientHeight))
        await page.mouse.move(box.x + box.width - 150, box.y + 380)
        await page.mouse.wheel(0, 700)
        await expect.poll(() => root.evaluate((node) => node.scrollTop)).toBeGreaterThanOrEqual(target - 1)
      }
      const readingRow = () => root.evaluate((node) => {
        const wrapper = [...node.querySelectorAll('.ant-table-wrapper')].find((entry) => entry.offsetHeight)
        if (!wrapper) return null
        const header = wrapper.querySelector('.ant-table-sticky-holder')
        const edge = Math.max(node.getBoundingClientRect().top, wrapper.getBoundingClientRect().top, header?.getBoundingClientRect().bottom ?? 0)
        return [...wrapper.querySelectorAll('.ant-table-tbody tr[data-row-key]')].find((row) => row.getBoundingClientRect().bottom > edge + 1)?.dataset.rowKey
      })
      const confirmSide = async () => {
        await page.waitForFunction(() => {
          const pane = document.querySelector('.erp-admin-content')
          const operations = pane.querySelector('[data-erp-list-operation-rail]')
          const header = [...pane.querySelectorAll('.ant-table-sticky-holder')].find((entry) => entry.offsetHeight)
          if (!operations || !header) return false
          const panel = operations.getBoundingClientRect()
          const head = header.getBoundingClientRect()
          const { top } = pane.getBoundingClientRect()
          return pane.scrollTop > 300 && Math.abs(panel.top - top) <= 1 && Math.abs(head.top - top) <= 1 &&
            head.left >= panel.right && pane.scrollWidth <= pane.clientWidth + 1
        })
      }
      const verifyHorizontalReturn = async () => {
        const body = table.locator('.ant-table-body')
        const header = table.locator('.ant-table-sticky-holder')
        const expectLeft = async (left) => {
          await expect.poll(() => body.evaluate((node) => node.scrollLeft)).toBe(left)
          await expect.poll(() => header.evaluate((node) => node.scrollLeft)).toBe(left)
        }
        const metrics = () => railToggle.evaluate((button) => {
          const pane = button.closest('.erp-admin-content')
          const body = pane.querySelector('.ant-table-body')
          const rect = button.getBoundingClientRect()
          return {
            x: rect.x + rect.width / 2,
            y: rect.y + rect.height / 2,
            left: body.scrollLeft,
            max: body.scrollWidth - body.clientWidth,
            header: pane.querySelector('.ant-table-sticky-holder').scrollLeft,
          }
        })
        await body.evaluate((node) => { node.scrollLeft = node.scrollWidth })
        await waitForFiniteAnimations(page)
        const before = await metrics()
        await railToggle.click()
        await waitForFiniteAnimations(page)
        const collapsed = await metrics()
        await railToggle.click()
        await waitForFiniteAnimations(page)
        const expanded = await metrics()
        await writeFile(path.join(outputDir, 'list-rail-scroll-sales.json'), JSON.stringify({ before, collapsed, expanded }, null, 2))
        assert(before.left > 0 && collapsed.max < before.left, '收起操作区使原列位置超出横向滚动范围')
        assert(Math.abs(expanded.left - before.left) <= 1, `展开操作区后恢复正在查看的列：${JSON.stringify({ before, collapsed, expanded })}`)
        assert(Math.abs(before.x - collapsed.x) <= 1 && Math.abs(before.y - collapsed.y) <= 1, '收起和展开图标在同一位置')
        await expectLeft(before.left)
        const firstRow = await readingRow()
        await page.setViewportSize({ ...desktop, height: 480 })
        await expect(root.locator('.ant-table-content')).toBeVisible()
        await expect(railToggle).toHaveCount(0)
        await expect.poll(readingRow).toBe(firstRow)
        await page.setViewportSize(desktop)
        await confirmSide()
        await expect.poll(readingRow).toBe(firstRow)
        await expectLeft(before.left)

        await page.setViewportSize({ ...desktop, width: 1366 })
        await confirmSide()
        await body.evaluate((node) => { node.scrollLeft = node.scrollWidth })
        await waitForFiniteAnimations(page)
        await railToggle.click()
        await expect(railToggle).toHaveAccessibleName('展开操作区')
        await body.evaluate((node) => { node.scrollLeft = 75 })
        await expectLeft(75)
        await railToggle.click()
        await expect(railToggle).toHaveAccessibleName('收起操作区')
        await waitForFiniteAnimations(page)
        await expectLeft(75)
        await body.evaluate((node) => { node.scrollLeft = 0 })
        await expectLeft(0)
        await page.setViewportSize(desktop)
        await confirmSide()
        await expectLeft(0)
      }
      const verifyRailCollapse = async (view, fallbackSizes, verifyPageState) => {
        const preference = await page.evaluate(() => localStorage.getItem('admin_erp_preferences'))
        const firstRow = await readingRow()
        assert(firstRow, '收起前记录正在阅读的数据行')
        await expect(railToggle).toHaveAccessibleName('收起操作区')
        await expect(railToggle).toHaveAttribute('aria-expanded', 'true')
        const originalWidth = (await table.boundingBox()).width
        assert(Math.abs((await rail.boundingBox()).width - 246) <= 1, '侧栏默认展开至 246px')

        await railToggle.click()
        const assertCollapsed = async () => {
          await expect(railToggle).toHaveAccessibleName('展开操作区')
          await expect(railToggle).toHaveAttribute('aria-expanded', 'false')
          await confirmSide()
          await expect.poll(async () => (await rail.boundingBox()).width).toBe(40)
          await expect(rail.getByRole('button')).toHaveCount(1)
          const button = await railToggle.boundingBox()
          const pane = await root.boundingBox()
          assert(button.y >= pane.y - 1 && button.y + button.height <= pane.y + 40, '展开入口随窄条吸顶')
          await expect.poll(readingRow).toBe(firstRow)
        }
        await assertCollapsed()
        assert(Math.abs((await table.boundingBox()).width - originalWidth - 206) <= 1, '收起后释放 206px 给表格')
        await page.screenshot({ path: path.join(outputDir, `desktop-list-operations-collapsed-${view}.png`) })

        for (const size of fallbackSizes) {
          await page.setViewportSize({ ...desktop, ...size })
          await expect(rail).toHaveCount(0)
          await expect(railToggle).toHaveCount(0)
          await verifyPageState()
          await expect.poll(readingRow).toBe(firstRow)
          await page.setViewportSize(desktop)
          await assertCollapsed()
        }

        await railToggle.press('Enter')
        await expect(railToggle).toHaveAccessibleName('收起操作区')
        await expect(railToggle).toHaveAttribute('aria-expanded', 'true')
        await confirmSide()
        await expect.poll(readingRow).toBe(firstRow)
        assert(Math.abs((await rail.boundingBox()).width - 246) <= 1, '展开后恢复原侧栏宽度')
        await verifyPageState()
        assert.equal(await page.evaluate(() => localStorage.getItem('admin_erp_preferences')), preference, '收起和展开是本页状态')
      }

      await table.locator('tr[data-row-key="20"]').waitFor()
      await search.fill('SO-STICKY-')
      await search.press('Enter')
      await table.locator('tr[data-row-key="20"] input').check()
      await scrollList()
      await assertStickyGeometry(page)
      await expect(railToggle).toHaveCount(0)
      await verifySplitCollapseHeader(page, outputDir, 'top')
      const salesRow = await readingRow()
      await setLayout('侧栏操作区')
      await confirmSide()
      await expect.poll(readingRow).toBe(salesRow)
      await expect(search).toHaveValue('SO-STICKY-')
      await expect(table.locator('tr[data-row-key="20"] input')).toBeChecked()
      await verifyStickyToolbarFilter(page)
      await page.screenshot({ path: path.join(outputDir, 'desktop-list-operation-layout-sales.png') })
      await verifyHorizontalReturn()
      await expect.poll(readingRow).toBe(salesRow)
      await toolbar.getByRole('button', { name: /新建订单$/u }).click()
      const editor = page.locator('.erp-business-form-page:not([hidden])')
      await editor.waitFor()
      await waitForFiniteAnimations(page)
      const editorGeometry = await editor.evaluate((node) => {
        const layout = node.closest('.erp-business-page-layout')
        const bounds = node.getBoundingClientRect()
        return { width: bounds.width, available: layout.clientWidth, leftGap: bounds.left - layout.getBoundingClientRect().left }
      })
      assert(Math.abs(editorGeometry.width - editorGeometry.available) <= 1 && Math.abs(editorGeometry.leftGap) <= 1,
        `编辑页释放列表侧栏占位：${JSON.stringify(editorGeometry)}`)
      await closeBusinessFormPage(page, editor)
      await confirmSide()
      await expect.poll(readingRow).toBe(salesRow)
      await verifyRailCollapse('sales', [{ width: 1120 }, { width: 720 }, { height: 600 }], async () => {
        await expect(search).toBeVisible()
        await expect(search).toHaveValue('SO-STICKY-')
        await expect(root.locator('.erp-business-data-table-card tr[data-row-key="20"] input')).toBeChecked()
      })

      await page.setViewportSize({ ...desktop, width: 1120 })
      await expect(rail).toHaveCount(0)
      await page.setViewportSize({ ...desktop, height: 600 })
      await expect(rail).toHaveCount(0)
      await page.setViewportSize(desktop)
      await confirmSide()
      await expect(railToggle).toHaveAccessibleName('收起操作区')
      await expect.poll(readingRow).toBe(salesRow)
      await expect(table.locator('tr[data-row-key="20"] input')).toBeChecked()

      await page.setViewportSize({ ...desktop, width: 720 })
      await expect(railToggle).toHaveCount(0)
      await expect(root.locator('.ant-table-content')).toBeVisible()
      await expect.poll(readingRow).toBe(salesRow)
      await root.locator('.ant-table-wrapper').evaluate((wrapper) => { wrapper.scrollTop += 260 })
      await waitForFiniteAnimations(page)
      const narrowRow = await readingRow()
      assert(narrowRow && narrowRow !== salesRow, '窄窗内继续向下阅读')
      await page.setViewportSize(desktop)
      await confirmSide()
      await expect.poll(readingRow).toBe(narrowRow)

      await page.goto(new URL('/erp/master/partners/customers', page.url()).href)
      await expect(rail).toHaveCount(1)
      await search.fill('C-RAIL-')
      await search.press('Enter')
      await table.locator('tr[data-row-key="20"] input').check()
      await scrollList()
      await confirmSide()
      await verifyRailCollapse('customers', [{ width: 1120 }], async () => {
        await expect(search).toBeVisible()
        await expect(search).toHaveValue('C-RAIL-')
        await expect(table.locator('tr[data-row-key="20"] input')).toBeChecked()
      })
      const customerRow = await readingRow()
      await setLayout('顶部操作区')
      await assertStickyGeometry(page)
      await expect.poll(readingRow).toBe(customerRow)
      await expect(table.locator('tr[data-row-key="20"] input')).toBeChecked()
      await verifySplitCollapseHeader(page, outputDir, 'top')

      await page.goto(new URL('/erp/system/audit-logs', page.url()).href)
      const auditSource = toolbar.getByRole('button', { name: '流程与任务', exact: true })
      const auditOperation = toolbar.getByRole('button', { name: '协同任务转交', exact: true })
      await auditSource.click()
      await auditOperation.click()
      await table.locator('tr[data-row-key="20"]').waitFor()
      await scrollList()
      await assertStickyGeometry(page)
      const auditRow = await readingRow()
      await setLayout('侧栏操作区')
      await confirmSide()
      await expect.poll(readingRow).toBe(auditRow)
      await expect(auditSource).toHaveAttribute('aria-pressed', 'true')
      await expect(auditOperation).toHaveAttribute('aria-pressed', 'true')
      await verifyRailCollapse('audit', [{ height: 600 }], async () => {
        await expect(auditSource).toHaveAttribute('aria-pressed', 'true')
        await expect(auditOperation).toHaveAttribute('aria-pressed', 'true')
      })
      await railToggle.click()
      await verifySplitCollapseHeader(page, outputDir, 'side', true)
      await expect(railToggle).toHaveAccessibleName('展开操作区')
      await railToggle.press('Enter')
      await expect(auditOperation).toHaveAttribute('aria-pressed', 'true')
      await page.screenshot({ path: path.join(outputDir, 'desktop-list-operation-layout-audit.png') })

      await page.goto(new URL('/erp/warehouse/inventory', page.url()).href)
      await root.locator('[data-business-view-panel="balances"] .ant-table-sticky-holder').waitFor()
      await toolbar.getByRole('tab', { name: '库存批次', exact: true }).click()
      await root.locator('tr[data-row-key="lots-420"] input').check()
      await scrollList()
      await confirmSide()
      await verifyRailCollapse('lots', [{ height: 600 }], async () => {
        await expect(root.locator('tr[data-row-key="lots-420"] input')).toBeChecked()
        await expect(toolbar.getByRole('tab', { name: '库存批次', exact: true })).toHaveAttribute('aria-selected', 'true')
      })
    },
  }]
}
