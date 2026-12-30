import path from 'node:path'
import { readListWorkbook, selectVisualizationPageSize } from './businessTableTools.mjs'
import { currentBusinessDate } from '../../src/erp/utils/businessDate.mjs'
import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'
import { PermissionCode } from '../../src/common/consts/permissions.generated.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertInViewport } from './pageLayoutViewport.mjs'
import { purchaseFollowupFixture } from './purchaseFollowupFixtures.mjs'

async function respond(route, payload, data) {
  return route.fulfill({
    json: {
      jsonrpc: '2.0',
      id: payload.id,
      result: { code: 0, message: 'OK', data },
    },
  })
}

async function measureFollowupToolbar(panel) {
  return panel.evaluate((root) => {
    const card = root.querySelector('.erp-business-operation-panel')
    const table = root.querySelector('[data-business-view-panel="followup"] .erp-business-data-table-card')
    const toolbar = card.querySelector('.erp-arrival-calendar__followup-toolbar')
    const toolbarBounds = toolbar.getBoundingClientRect()
    const cardBounds = card.getBoundingClientRect()
    const tableHeader = table.querySelector('.ant-table-thead').getBoundingClientRect()
    const calendar = card.querySelector('[aria-label="到货日历"]')?.getBoundingClientRect()
    const days = card.querySelector('.erp-arrival-calendar__days')
    const dayButtons = Array.from(days?.querySelectorAll('button') || [])
    const dates = dayButtons.map((day) => day.querySelector('.erp-arrival-calendar__day-number'))
    const chips = Array.from(toolbar.querySelectorAll('.erp-filter-chip-group button'), (button) => button.getBoundingClientRect())
    const controls = Array.from(toolbar.querySelectorAll('.erp-filter-chip-group button, :scope > button'), (button) => button.getBoundingClientRect())
    const firstRow = table.querySelector('tr[data-row-key]')
    const source = firstRow.querySelector('td a[data-business-cell-interaction="identity"]')
    const tableViewport = firstRow.closest('.ant-table-content, .ant-table-body')
    const bounds = tableViewport.getBoundingClientRect()
    const linkFits = (link) => {
      if (!link) return false
      const cell = link.closest('td').getBoundingClientRect()
      const rect = link.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 &&
        rect.left >= Math.max(bounds.left, cell.left) - 1 &&
        rect.right <= Math.min(bounds.right, cell.right) + 1 &&
        rect.top >= cell.top - 1 && rect.bottom <= cell.bottom + 1
    }
    return {
      viewport: [window.innerWidth, window.innerHeight],
      devicePixelRatio: window.devicePixelRatio,
      toolbarHeight: toolbarBounds.height,
      cardGap: table.getBoundingClientRect().top - cardBounds.bottom,
      separate: !card.contains(table) && [card, table].every((item) =>
        parseFloat(getComputedStyle(item).borderTopWidth) > 0 && parseFloat(getComputedStyle(item).borderRadius) > 0),
      sourceClosed: !card.querySelector('.erp-lineage-panel'),
      exportAligned: Math.abs(card.querySelector('.erp-business-operation-panel__actions').getBoundingClientRect().top -
        card.querySelector('.erp-business-operation-panel__search').getBoundingClientRect().top) < 6,
      chipRows: new Set(chips.map(({ top }) => Math.round(top))).size,
      sourceDistinct: Boolean(source && getComputedStyle(source).color !== getComputedStyle(source.closest('td')).color),
      documentLinksFit: linkFits(source) && !firstRow.querySelector('[data-business-action-key]'),
      calendarHeight: calendar?.height || 0,
      tableTop: tableHeader.top,
      visibleRows: [...table.querySelectorAll('tr[data-row-key]')].filter((row) =>
        row.getBoundingClientRect().bottom <= Math.min(window.innerHeight, root.closest('.erp-admin-content')?.getBoundingClientRect().bottom ?? window.innerHeight)
      ).length,
      dayRows: new Set(dayButtons.map((day) => day.getBoundingClientRect().top)).size,
      dateRows: new Set(dates.map((date) => Math.round(date.getBoundingClientRect().top))).size,
      dayHeight: Math.min(...dayButtons.map((day) => day.getBoundingClientRect().height)),
      daysFit: days && days.scrollWidth <= days.parentElement.clientWidth + 1 &&
        dayButtons.every((day) => day.scrollWidth <= day.clientWidth + 1) &&
        dates.every((date) => date.offsetHeight <= parseFloat(getComputedStyle(date).lineHeight) + 1),
      calendarFits: calendar && calendar.top >= toolbarBounds.bottom - 1 && calendar.bottom <= cardBounds.bottom + 1,
      firstChipTop: chips[0].top,
      lastChipTop: chips.at(-1).top,
      controlCount: controls.length,
      minHeight: Math.min(...controls.map(({ height }) => height)),
      fits: controls.every(({ left, right, top, bottom }) =>
        left >= toolbarBounds.left && right <= toolbarBounds.right + 1 &&
        top >= toolbarBounds.top && bottom <= tableHeader.top &&
        bottom <= toolbarBounds.bottom + 1
      ),
      viewportOverflow: document.documentElement.scrollWidth - window.innerWidth,
    }
  })
}

export function createPurchaseFollowupScenarios({
  assert,
  customerRuntimeEffectiveSession,
  outputDir,
}) {
  const today = currentBusinessDate()
  const common = {
    auth: 'admin',
    mockAdminRpc: true,
    viewport: { width: 3840, height: 2160 },
    effectiveSession: {
      ...customerRuntimeEffectiveSession,
      actions: customerRuntimeEffectiveSession.actions.filter(
        (code) => code !== PermissionCode.FIELD_PROCUREMENT_COMMERCIAL_READ
      ),
    },
  }
  let deliveryCalls = []
  let boardCalls = []
  let failBoard = false
  let supplierSaveCalls = 0
  let materialQueries = []
  const followups = Array.from({ length: 51 }, (_, index) => ({
    purchased_quantity: '10',
    key: `purchase_order:93001:${index + 1}`,
    kind: 'overdue',
    source_type: 'purchase_order',
    source_id: 93001,
    source_no: 'PO-FOLLOWUP',
    order_id: 93001,
    order_no: 'PO-FOLLOWUP',
    line_id: index + 1,
    line_no: index + 1,
    supplier_id: 1,
    supplier_name: '采购明细模拟厂商',
    material_code: `MAT-${index + 1}`,
    material_name: `待到货面料 ${index + 1}`,
    unit_name: '米',
    quantity: '6',
    due_date: today,
    date_source: 'line',
  }))
  return [
    {
      ...common,
      name: 'purchase-order-receipt-progress',
      path: '/erp/purchase/accessories',
      viewport: { width: 1920, height: 900 },
      deviceScaleFactor: 2,
      effectiveSession: customerRuntimeEffectiveSession,
      beforeNavigate: async (page) => {
        const receiptSummary = {
          has_registered: true,
          all_registered: false,
          has_inbound: true,
          all_inbound: false,
          awaiting_inspection: false,
          needs_review: false,
        }
        const base = { supplier_id: 1, supplier_snapshot: { name: '模拟材料厂' }, lifecycle_status: 'approved', version: 1, currency: 'CNY' }
        const multi = { ...base, id: 93051, purchase_order_no: 'PO-PROGRESS-MIXED', receipt_progress: receiptSummary }
        const single = {
          ...base,
          id: 93052,
          purchase_order_no: 'PO-PROGRESS-SINGLE',
          receipt_progress: { ...receiptSummary, single_line: { purchased_quantity: '100', registered_quantity: '60', effective_received_quantity: '40', unit_name: '米' } },
        }
        const pending = {
          ...base,
          id: 93053,
          purchase_order_no: 'PO-PROGRESS-PENDING',
          receipt_progress: { ...receiptSummary, all_registered: true, has_inbound: false, awaiting_inspection: true },
        }
        const closed = { ...single, id: 93054, purchase_order_no: 'PO-PROGRESS-CLOSED', lifecycle_status: 'closed', settlement_mode: 'short' }
        const items = [
          {
            material_name: '布料',
            material_code: 'FABRIC',
            unit_name: '米',
            purchased_quantity: '100',
            registered_quantity: '60',
            effective_received_quantity: '40',
            draft_reserved_quantity: '20',
            remaining_receivable_quantity: '60',
            remaining_generatable_quantity: '40',
          },
          {
            material_name: '扣子',
            material_code: 'BUTTON',
            unit_name: '个',
            purchased_quantity: '200',
            registered_quantity: '0',
            effective_received_quantity: '0',
            draft_reserved_quantity: '0',
            remaining_receivable_quantity: '200',
            remaining_generatable_quantity: '200',
          },
        ].map((line, index) => ({
          ...line,
          purchase_order_item_id: 931 + index,
          line_no: index + 1,
          material_id: 931 + index,
          unit_id: index + 1,
          unit_code: `U${index + 1}`,
          line_status: 'open',
          can_generate: true,
          disabled_reason: '',
        }))
        let mixedReadFailed = false
        await page.route('**/rpc/purchase_order', async (route) => {
          const request = route.request().postDataJSON()
          if (request.method === 'list_purchase_orders') {
            assert.equal(request.params.include_receipt_progress, true)
            const source = request.params.lifecycle_scope === 'history' ? [closed] : [multi, single, pending]
            const rows = request.params.id ? source.filter((row) => row.id === request.params.id) : source
            return respond(route, request, { purchase_orders: rows, total: rows.length, limit: request.params.limit, offset: 0 })
          }
          if (request.method === 'get_purchase_order') {
            assert.deepEqual(request.params, { id: single.id })
            const { receipt_progress: _, ...order } = single
            return respond(route, request, { purchase_order: order })
          }
          if (request.method === 'get_purchase_order_receipt_progress') {
            const order = [multi, single, closed].find((row) => row.id === request.params.id)
            assert.ok(order, 'progress lookup must use the clicked order ID')
            if (order === multi && !mixedReadFailed) {
              mixedReadFailed = true
              return respond(route, request, {})
            }
            const progressItems = order === multi ? items : items.slice(0, 1)
            return respond(route, request, { purchase_order_receipt_progress: {
              purchase_order_id: order.id,
              purchase_order_no: order.purchase_order_no,
              lifecycle_status: order.lifecycle_status,
              items: order === closed ? progressItems.map((line) => ({
                ...line, line_status: 'closed', can_generate: false, disabled_reason: '采购订单已关闭',
              })) : progressItems,
            } })
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        const header = page.getByRole('columnheader', { name: '收货进度', exact: true })
        await header.or(page.getByText('页面暂时无法显示', { exact: true })).first().waitFor({ state: 'visible' })
        assert.ok(await header.isVisible(), 'the purchase order route must render the list')
        assert.match(await header.evaluate((cell) => cell.previousElementSibling.textContent), /^状态/u)
        const progress = page.getByRole('button', { name: '查看收货进度', exact: true })
        const orderRow = (number) => page.locator('tr[data-row-key]').filter({ has: page.getByText(number, { exact: true }) })
        const openProgress = async (number, text) => {
          const row = orderRow(number)
          const cell = row.getByText(text, { exact: true })
          await cell.waitFor()
          assert.ok(await cell.evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
          await cell.click()
          await progress.click()
        }
        await page.getByText('已到齐 · 待检', { exact: true }).waitFor()
        await openProgress('PO-PROGRESS-MIXED', '部分到货 · 部分入库')
        const detail = page.getByRole('dialog', { name: /收货进度 · PO-PROGRESS-MIXED/u })
        await detail.getByRole('button', { name: '重试' }).click()
        await detail.getByText('扣子', { exact: true }).waitFor({ state: 'visible' })
        const cells = (name) => detail.getByRole('row').filter({ hasText: name }).getByRole('cell').allTextContents()
        assert.deepEqual(await cells('布料'), ['1', '布料', '米', '100', '60', '40', '40'])
        assert.deepEqual(await cells('扣子'), ['2', '扣子', '个', '200', '0', '0', '200'])
        await page.screenshot({ path: path.join(outputDir, 'purchase-order-receipt-progress-detail.png'), animations: 'disabled' })
        await page.keyboard.press('Escape')
        await detail.waitFor({ state: 'hidden' })
        assert.ok(await progress.evaluate((element) => element === document.activeElement), 'closing returns focus to the toolbar')
        await page.setViewportSize({ width: 1280, height: 900 })
        await openProgress('PO-PROGRESS-SINGLE', '已登记 60 / 100 米 · 已入库 40 米')
        const nextDetail = page.getByRole('dialog', { name: /收货进度 · PO-PROGRESS-SINGLE/u })
        await nextDetail.getByText('布料', { exact: true }).waitFor({ state: 'visible' })
        assert.equal(await nextDetail.getByText('扣子', { exact: true }).count(), 0)
        assert.ok(await nextDetail.evaluate((dialog) => dialog.getBoundingClientRect().right <= window.innerWidth))
        await nextDetail.getByRole('button', { name: '关闭', exact: true }).last().click()
        await nextDetail.waitFor({ state: 'hidden' })

        const historyURL = new URL(page.url())
        historyURL.searchParams.set('scope', 'history')
        await page.goto(historyURL.toString())
        await openProgress('PO-PROGRESS-CLOSED', '提前关闭 · 未收齐')
        const closedDetail = page.getByRole('dialog', { name: /收货进度 · PO-PROGRESS-CLOSED/u })
        await closedDetail.getByText('布料', { exact: true }).waitFor({ state: 'visible' })
        const closedOutstanding = closedDetail.getByRole('row').filter({ hasText: '布料' }).getByRole('cell').last()
        assert.equal(await closedOutstanding.innerText(), '—')
        await closedDetail.getByRole('button', { name: '关闭', exact: true }).last().click()
        await closedDetail.waitFor({ state: 'hidden' })

        historyURL.searchParams.delete('scope')
        historyURL.searchParams.set('purchase_order_id', '93052')
        await page.goto(historyURL.toString())
        await orderRow('PO-PROGRESS-SINGLE').getByText('已登记 60 / 100 米 · 已入库 40 米', { exact: true }).waitFor()
        assert.equal(await orderRow('PO-PROGRESS-MIXED').count(), 0)
      },
    },
    {
      ...common,
      name: 'purchase-supplier-switch-guard',
      path: '/erp/purchase/accessories',
      effectiveSession: customerRuntimeEffectiveSession,
      beforeNavigate: async (page) => {
        supplierSaveCalls = 0
        materialQueries = []
        const suppliers = [1, 2].map((id) => ({
          id,
          code: `SUP-${id}`,
          name: `防错厂商${id}`,
          is_active: true,
          default_payment_term_days: 0,
        }))
        const materials = [
          {
            id: 1,
            code: 'MAT-A',
            name: '防错材料',
            supplier_id: 1,
            supplier_item_no: 'FACTORY-A-1',
            unit_id: 1,
            is_active: true,
          },
        ]
        const order = {
          id: 93011,
          purchase_order_no: 'PO-SUPPLIER',
          supplier_id: 1,
          supplier_snapshot: { name: '防错厂商1' },
          lifecycle_status: 'draft',
          version: 1,
          currency: 'CNY',
          payment_term_days: 0,
          purchase_date: Date.parse(`${today}T00:00:00+08:00`) / 1000,
          item_count: 1,
        }
        const items = [
          {
            id: 93012,
            purchase_order_id: order.id,
            line_no: 1,
            line_status: 'open',
            material_id: 1,
            unit_id: 1,
            material_code_snapshot: 'MAT-A',
            material_name_snapshot: '防错材料',
            purchased_quantity: '10',
            unit_price: null,
            amount: null,
          },
        ]
        await page.route('**/rpc/masterdata', async (route) => {
          const p = route.request().postDataJSON()
          if (p.method === 'list_suppliers') {
            const rows = suppliers.filter(
              (supplier) => !p.params.ids || p.params.ids.includes(supplier.id)
            )
            return respond(route, p, {
              suppliers: rows,
              total: rows.length,
              limit: p.params.limit,
              offset: 0,
            })
          }
          if (p.method === 'list_materials') {
            materialQueries.push(p.params)
            const rows = materials.filter(
              (m) =>
                !p.params.purchase_supplier_id ||
                m.supplier_id === Number(p.params.purchase_supplier_id)
            )
            return respond(route, p, {
              materials: rows,
              total: rows.length,
              limit: p.params.limit,
              offset: 0,
            })
          }
          return route.fallback()
        })
        await page.route('**/rpc/purchase_order', async (route) => {
          const p = route.request().postDataJSON()
          if (p.method === 'list_purchase_orders') {
            return respond(route, p, {
              purchase_orders: [order],
              total: 1,
              limit: p.params.limit,
              offset: 0,
              status_counts: { draft: 1 },
            })
          }
          if (p.method === 'get_purchase_order') {
            return respond(route, p, { purchase_order: order })
          }
          if (p.method === 'list_purchase_order_items') {
            return respond(route, p, {
              purchase_order_items: items,
              total: 1,
              limit: p.params.limit,
              offset: 0,
            })
          }
          if (p.method === 'save_purchase_order_with_items') supplierSaveCalls++
          return route.fallback()
        })
      },
      verify: async (page) => {
        const row = page
          .locator('.ant-table-tbody tr')
          .filter({ hasText: 'PO-SUPPLIER' })
          .first()
        await row.locator('input[type="checkbox"], input[type="radio"]').check()
        await page.locator('[data-business-action-key="purchase-edit"]').click()
        const dialog = page.getByRole('region', {
          name: '编辑采购订单',
          exact: true,
        })
        const supplier = dialog.getByLabel('供应商', { exact: true })
        await supplier.press('ArrowDown')
        await page
          .locator('.ant-select-dropdown:visible .ant-select-item-option')
          .filter({ hasText: '防错厂商2' })
          .click()
        await dialog
          .getByRole('button', { name: '保存草稿', exact: true })
          .click()
        await dialog
          .getByText('材料属于其他厂商，请重新选择', { exact: true })
          .waitFor()
        assert.equal(supplierSaveCalls, 0)
        await Promise.all([
          page.waitForResponse(
            (response) =>
              response.request().postDataJSON()?.method === 'list_materials' &&
              Number(
                response.request().postDataJSON()?.params?.purchase_supplier_id
              ) === 2
          ),
          dialog.getByLabel('材料名称', { exact: true }).press('ArrowDown'),
        ])
        assert.ok(
          materialQueries.some((q) => Number(q.purchase_supplier_id) === 2)
        )
        await page.keyboard.press('Escape')
        await waitForFiniteAnimations(page)
        await page.screenshot({
          path: path.join(outputDir, 'purchase-supplier-guard-4k.png'),
        })
      },
    },
    {
      ...common,
      name: 'purchase-delivery-without-prices',
      path: '/erp/purchase/accessories',
      beforeNavigate: async (page) => {
        deliveryCalls = []
        const order = {
          id: 93001,
          purchase_order_no: 'PO-DELIVERY',
          supplier_id: 1,
          supplier_snapshot: { name: '交期模拟厂商' },
          lifecycle_status: 'approved',
          version: 1,
          currency: 'CNY',
          purchase_date: Date.parse(`${today}T00:00:00+08:00`) / 1000,
          item_count: 1,
        }
        const items = [
          {
            id: 93002,
            purchase_order_id: order.id,
            line_no: 1,
            line_status: 'open',
            material_id: 1,
            unit_id: 1,
            material_code_snapshot: 'MAT-DELIVERY',
            material_name_snapshot: '交期模拟面料',
            purchased_quantity: '10',
            unit_price: null,
            amount: null,
          },
        ]
        await page.route('**/rpc/purchase_order', async (route) => {
          const p = route.request().postDataJSON()
          if (p.method === 'list_purchase_orders') {
            return respond(route, p, {
              purchase_orders: [order],
              total: 1,
              limit: p.params.limit,
              offset: 0,
              status_counts: { approved: 1 },
            })
          }
          if (p.method === 'get_purchase_order') {
            return respond(route, p, { purchase_order: order })
          }
          if (p.method === 'list_purchase_order_items') {
            return respond(route, p, {
              purchase_order_items: items,
              total: 1,
              limit: p.params.limit,
              offset: 0,
            })
          }
          if (p.method === 'update_purchase_order_delivery') {
            deliveryCalls.push(p.params)
            return respond(route, p, {
              purchase_order: { ...order, version: 2 },
            })
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        const row = page
          .locator('.ant-table-tbody tr')
          .filter({ hasText: 'PO-DELIVERY' })
          .first()
        await row.locator('input[type="checkbox"], input[type="radio"]').check()
        let action = page.getByRole('button', { name: '维护交期', exact: true })
        if (!(await action.isVisible())) {
          await page
            .getByRole('button', { name: /^更多操作，共/u })
            .first()
            .click()
          action = page
            .getByRole('button', { name: '维护交期', exact: true })
            .last()
        }
        await action.click()
        const dialog = page.getByRole('dialog', { name: /维护交期/u })
        await dialog.getByText('交期模拟面料', { exact: false }).waitFor()
        assert.equal(
          await dialog.getByRole('spinbutton').count(),
          0,
          '无价格权限时不显示价格输入'
        )
        await dialog.getByLabel('第1行预计到货日期', { exact: true }).click()
        await page
          .locator(`.ant-picker-dropdown:visible td[title="${today}"]`)
          .click()
        await waitForFiniteAnimations(page)
        await page.screenshot({
          path: path.join(outputDir, 'purchase-delivery-only-4k.png'),
        })
        await dialog.getByRole('button', { name: '保存', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        assert.equal(deliveryCalls.length, 1)
        assert.equal(deliveryCalls[0].items[0].unit_price, undefined)
        assert.ok(deliveryCalls[0].items[0].expected_arrival_date)
        assert.ok(deliveryCalls[0].idempotency_key)
      },
    },
    {
      ...common,
      name: 'purchase-followup-server-pagination',
      path: '/erp/purchase/accessories',
      beforeNavigate: async (page) => {
        boardCalls = []
        failBoard = false
        await page.route('**/rpc/purchase_order', async (route) => {
          const p = route.request().postDataJSON()
          if (p.method !== 'list_purchase_followups') return route.fallback()
          boardCalls.push(p.params)
          if (failBoard) {
            return route.fulfill({
              json: {
                jsonrpc: '2.0',
                id: p.id,
                error: { code: -32603, message: '模拟读取失败' },
              },
            })
          }
          let all = followups
          if (p.params.keyword) {
            all = all.filter((row) => row.material_code === p.params.keyword)
          }
          const total = all.length
          return respond(route, p, {
            rows: all.slice(p.params.offset, p.params.offset + p.params.limit),
            total,
            counts: { po_stage: total, overdue: total },
            days: { [today]: total },
            as_of_date: today,
            access: { quality: false, commercial: false, finance: false },
            limit: p.params.limit,
            offset: p.params.offset,
          })
        })
      },
      verify: async (page) => {
        await page.getByRole('tab', { name: '采购明细', exact: true }).click()
        const panel = page.getByRole('region', {
          name: '采购明细',
          exact: true,
        })
        const exportButton = panel.getByRole('button', {
          name: '导出当前结果',
          exact: true,
        })
        await panel.getByRole('button', { name: /^全部采购明细\s*51/u }).waitFor()
        assert.equal(
          await panel.locator('[data-business-view-panel="followup"] .ant-table-tbody > tr[data-row-key]').count(),
          25
        )
        await panel.locator('[data-business-view-panel="followup"] .ant-pagination-next button').click()
        await panel
          .getByText('MAT-26 · 待到货面料 26', { exact: true })
          .waitFor()
        assert.equal(boardCalls.at(-1).offset, 25)
        const calendar = panel.locator('.erp-arrival-calendar__calendar')
        const pageTwoQuery = { ...boardCalls.at(-1) }
        assert.equal(await calendar.count(), 0)
        assert.equal(await panel.getByRole('button', { name: /收货后卡点/ }).count(), 0)
        await panel.getByRole('button', { name: '14天到货日历' }).click()
        await calendar.waitFor({ state: 'visible' })
        assert.equal(await calendar.getByRole('button').count(), 14)
        assert.equal(await calendar.isVisible(), true)
        await panel.getByText('MAT-26 · 待到货面料 26', { exact: true }).waitFor()
        assert.deepEqual(boardCalls.at(-1), pageTwoQuery)
        await selectVisualizationPageSize(page, panel.locator('[data-business-view-panel="followup"] .ant-pagination'), 50)
        await panel.getByText('第 1-50 条 / 共 51 条').waitFor()
        assert.equal(boardCalls.at(-1).limit, 50)
        assert.equal(boardCalls.at(-1).offset, 0)
        await panel.locator('[data-business-view-panel="followup"] .ant-pagination-next button').click()
        await panel.getByText('第 51-51 条 / 共 51 条').waitFor()
        assert.equal(boardCalls.at(-1).offset, 50)
        const [download, registration] = await Promise.all([
          page.waitForEvent('download'),
          page.waitForResponse((response) => response.url().endsWith('/rpc/admin') &&
            response.request().method() === 'POST' &&
            response.request().postDataJSON().method === 'record_list_export'),
          exportButton.click(),
        ])
        assert.deepEqual(registration.request().postDataJSON().params, {
          export_key: 'purchase-followups-export',
          filename: `采购明细_${today}`,
          row_count: 51,
          column_count: 8,
        })
        assert.equal((await registration.json()).result.data.recorded, true)
        assert.equal(
          (await readListWorkbook(download)).length,
          52
        )
        const search = page.getByPlaceholder('搜单号、供应商、材料', {
          exact: true,
        })
        await search.fill('MAT-3')
        await search.press('Enter')
        await panel.getByRole('button', { name: /^全部采购明细\s*1\s/u }).waitFor()
        assert.equal(boardCalls.at(-1).offset, 0)
        assert.equal(boardCalls.at(-1).keyword, 'MAT-3')
        assert.equal(boardCalls.at(-1).limit, 50)
        await page
          .getByRole('button', { name: '清除搜索', exact: true })
          .click()
        await panel.getByRole('button', { name: /^全部采购明细\s*51/u }).waitFor()
        await waitForFiniteAnimations(page)
        await page.screenshot({
          path: path.join(outputDir, 'purchase-followups-4k.png'),
        })
        failBoard = true
        const beforeRefresh = boardCalls.length
        const activeQuery = boardCalls.at(-1)
        await page
          .getByRole('button', { name: '刷新当前页', exact: true })
          .click()
        await panel
          .getByRole('button', { name: '重新加载', exact: true })
          .waitFor()
        assert.equal(
          await panel.locator('[data-business-view-panel="followup"] .ant-table-tbody > tr[data-row-key]').count(),
          0
        )
        assert.equal(await exportButton.isDisabled(), true)
        await waitForFiniteAnimations(page)
        assert.equal(boardCalls.length, beforeRefresh + 1)
        assert.deepEqual(boardCalls.at(-1), activeQuery)
        assert.equal(await page.getByText('当前页面数据已刷新', { exact: true }).count(), 0)
        failBoard = false
        await panel
          .getByRole('button', { name: '重新加载', exact: true })
          .click()
        await panel.getByRole('button', { name: /^全部采购明细\s*51/u }).waitFor()
        assert.equal(await exportButton.isEnabled(), true)
        const success = page.getByText('当前页面数据已刷新', { exact: true })
        await page.getByRole('button', { name: '刷新当前页', exact: true }).click()
        await success.waitFor()
        assert.equal(await success.count(), 1)
        assert.deepEqual(boardCalls.at(-1), activeQuery)
        assert.equal(
          await page.getByText('到货计划', { exact: true }).count(),
          0
        )
        assert.equal(
          await page.getByText('异常汇总', { exact: true }).count(),
          0
        )
        await panel.getByRole('button', { name: /^全部采购明细/ }).click()
        await panel.getByRole('button', { name: /^全部采购明细.*51/u }).waitFor()
        assert.equal(boardCalls.at(-1).kind, 'po_stage')
        for (const label of ['缺少单价', '待核对应付', '拒收待处理', '待质检', '待入库']) {
          assert.equal(
            await panel
              .getByRole('button', { name: new RegExp(label) })
              .count(),
            0
          )
        }
        assert.equal(boardCalls.at(-1).view, undefined)
        for (const width of [1440, 768]) {
          await page.setViewportSize({ width, height: 1000 })
          assert.equal(
            await page.evaluate(
              () => document.documentElement.scrollWidth > window.innerWidth
            ),
            false
          )
        }
      },
    },
    {
      ...common,
      name: 'purchase-followup-origin-roundtrip',
      path: '/erp/purchase/accessories',
      viewport: { width: 1440, height: 740 },
      effectiveSession: customerRuntimeEffectiveSession,
      beforeNavigate: async (page) => {
        const order = { id: 93001, purchase_order_no: 'PO-FOLLOWUP', supplier_id: 1, supplier_snapshot: { name: '模拟材料厂' }, lifecycle_status: 'approved', version: 1, currency: 'CNY' }
        const other = { ...order, id: 93009, purchase_order_no: 'PO-OTHER' }
        let visits = 0
        let listed = 0
        await page.route('**/rpc/purchase_order', async (route) => {
          const p = route.request().postDataJSON()
          if (p.method === 'list_purchase_followups') {
            if (p.params.kind === 'overdue' && p.params.offset === 25 && !p.params.order_id) visits++
            const current = followups.map((row) => row.line_id === 27
              ? { ...row, material_name: `材料版本 ${visits}` } : row)
            if (visits === 3 && !p.params.order_id) {
              return route.fulfill({ json: { jsonrpc: '2.0', id: p.id, result: { code: RpcErrorCode.PERMISSION_DENIED, message: '模拟撤权' } } })
            }
            return respond(route, p, purchaseFollowupFixture(current, p.params, today))
          }
          if (p.method === 'list_purchase_orders') {
            if (!p.params.id) listed++
            const rows = p.params.id ? [order] : [{ ...other, purchase_order_no: `PO-OTHER-${listed}` }, order]
            return respond(route, p, { purchase_orders: rows, total: rows.length, offset: 0, limit: p.params.limit })
          }
          if (p.method === 'get_purchase_order' && p.params.id === order.id) {
            return respond(route, p, { purchase_order: { ...order, version: visits } })
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        const list = page.getByRole('tab', { name: '订单列表', exact: true })
        const details = page.getByRole('tab', { name: '采购明细', exact: true })
        const other = page.locator('tr[data-row-key="93009"]')
        const checked = other.getByRole('checkbox')
        await checked.check()
        await details.click()
        const overdue = page.getByRole('button', { name: /^已逾期\s*51/u })
        await overdue.waitFor()
        await list.click()
        await other.getByText('PO-OTHER-2', { exact: true }).waitFor()
        assert.equal(await checked.isChecked(), true)
        const selected = page.locator('.erp-business-selection-action-bar__tag:visible')
        await selected.filter({ hasText: 'PO-OTHER-2' }).waitFor()
        await page.screenshot({ path: path.join(outputDir, 'order-return.png'), animations: 'disabled' })
        await details.click()
        await overdue.click()
        const panel = page.locator('[data-business-view-panel="followup"]')
        await page.getByRole('button', { name: /^已逾期/u, pressed: true }).waitFor()
        await panel.locator('.ant-pagination-next button').click()
        const row = panel.locator('tr[data-row-key="purchase_order:93001:27"]')
        await row.getByRole('radio').check()
        const orderLink = row.getByRole('link', { name: 'PO-FOLLOWUP', exact: true })
        const view = page.getByRole('button', { name: '查看采购单详情', exact: true })
        await selected.filter({ hasText: '材料版本 1' }).waitFor()
        await waitForFiniteAnimations(page)
        const here = page.url()
        const before = await row.boundingBox()
        const openAndBack = async () => {
          await orderLink.click()
          await page.locator('tr[data-row-key="93001"]:visible').filter({ hasText: 'PO-FOLLOWUP' }).waitFor()
          assert.equal(new URL(page.url()).searchParams.get('purchase_order_id'), '93001')
          await page.goBack()
          await page.waitForURL(here)
        }
        await openAndBack()
        await selected.filter({ hasText: /PO-FOLLOWUP.*第 27 行.*材料版本 2/u }).waitFor()
        await page.getByRole('button', { name: /^已逾期/u, pressed: true }).waitFor()
        await panel.getByText('第 26-50 条 / 共 51 条').waitFor()
        await waitForFiniteAnimations(page)
        const after = await row.boundingBox()
        assert.equal(await row.getByRole('radio').isChecked(), true)
        assert.equal(await orderLink.evaluate((link) => link === document.activeElement), true)
        assert(Math.abs(after.y - before.y) <= 1, `采购明细原行偏移 ${after.y - before.y}px`)
        await view.waitFor()
        assert.equal(await view.isEnabled(), true)
        console.log('[style:l1:purchase-roundtrip]', JSON.stringify({ row: await row.getAttribute('data-row-key'), selected: await selected.innerText(), before: before.y, after: after.y, focused: true }))
        await page.screenshot({ path: path.join(outputDir, 'purchase-return.png'), animations: 'disabled' })
        await openAndBack()
        const reload = panel.getByRole('alert').getByRole('button', { name: '重新加载', exact: true })
        await reload.waitFor()
        assert.equal(await row.count(), 0)
        assert.equal(await view.count(), 0, '撤权后操作区不能保留原单入口')
        assert.equal(await selected.count(), 0)
        await page.screenshot({ path: path.join(outputDir, 'purchase-denied.png'), animations: 'disabled' })
        await reload.click()
        await row.waitFor()
        assert.equal(await row.getByRole('radio').isChecked(), false)
        assert.equal(await view.isDisabled(), true)
        const explicit = new URL(here)
        explicit.searchParams.set('purchase_order_id', '93001')
        explicit.searchParams.set('view', 'followup')
        await page.goto(explicit.href)
        await page.getByRole('tab', { name: '采购明细', exact: true, selected: true }).waitFor()
        await panel.getByRole('link', { name: 'PO-FOLLOWUP', exact: true }).first().waitFor()
      },
    },
    {
      ...common,
      name: 'purchase-receipt-origin-roundtrip',
      path: '/erp/purchase/accessories',
      viewport: { width: 1440, height: 800 },
      effectiveSession: customerRuntimeEffectiveSession,
      beforeNavigate: async (page) => {
        boardCalls = []
        const order = { id: 93001, purchase_order_no: 'PO-FOLLOWUP', supplier_id: 1, supplier_snapshot: { name: '模拟材料厂' }, lifecycle_status: 'approved', version: 1, currency: 'CNY' }
        const receipts = followups.map((row, index) => ({
          ...row,
          kind: 'rejected',
          key: `rejected:purchase_receipt:${94001 + index}:1`,
          source_type: 'purchase_receipt',
          source_id: 94001 + index,
          source_no: `PR-${94001 + index}`,
          line_no: 1,
          date_source: '',
          due_date: '',
        }))
        let removeOrigin = false
        await page.route('**/rpc/purchase_order', async (route) => {
          const p = route.request().postDataJSON()
          if (p.method === 'list_purchase_followups') {
            boardCalls.push(p.params)
            return respond(route, p, purchaseFollowupFixture([...followups, ...receipts.filter((row) => !removeOrigin || row.source_id !== 94047)], p.params, today))
          }
          if (p.params?.id === order.id) {
            if (p.method === 'get_purchase_order') {
              removeOrigin = boardCalls.filter((call) => call.kind === 'rejected' && call.offset === 25).length >= 2
              return respond(route, p, { purchase_order: order })
            }
            if (p.method === 'list_purchase_orders') return respond(route, p, { purchase_orders: [order], total: 1, limit: 1, offset: 0 })
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        await page.getByRole('tab', { name: '采购明细', exact: true }).click()
        await page.getByRole('button', { name: /^已逾期\s*51/u }).click()
        await page.getByRole('button', { name: /^已逾期/u, pressed: true }).waitFor()
        await page.getByRole('menuitem', { name: '仓储与发运', exact: true }).click()
        await page.getByRole('tab', { name: '收货入库', exact: true }).click()
        await page.getByRole('tab', { name: '收货核对', exact: true }).click()
        const rejected = page.getByRole('button', { name: /^拒收待处理\s*51/u })
        await rejected.click()
        await page.getByRole('button', { name: /^拒收待处理/u, pressed: true }).waitFor()
        await page.locator('.ant-pagination-next:visible button').click()
        const target = page.locator('tr[data-row-key="rejected:purchase_receipt:94047:1"]')
        const linked = target.getByRole('link', { name: 'PO-FOLLOWUP', exact: true })
        const radio = target.getByRole('radio')
        await radio.check()
        await waitForFiniteAnimations(page)
        assert.equal(boardCalls.at(-1).offset, 25)
        assert.equal(boardCalls.at(-1).kind, 'rejected')
        assert.match(await target.getByRole('link', { name: 'PR-94047' }).getAttribute('href'), /receipt_id=94047\b/u)
        const origin = page.url()
        await linked.scrollIntoViewIfNeeded()
        const position = await target.boundingBox()
        await linked.click()
        await page.getByRole('tab', { name: '订单列表', selected: true, exact: true }).waitFor()
        await page.locator('tr[data-row-key="93001"]').filter({ hasText: 'PO-FOLLOWUP' }).first().waitFor()
        assert.equal(new URL(page.url()).searchParams.get('purchase_order_id'), '93001')
        assert.ok(!boardCalls.some((call) => call.order_id === 93001))
        await page.goBack()
        await page.waitForURL(origin)
        await linked.waitFor()
        await waitForFiniteAnimations(page)
        const after = await target.boundingBox()
        const state = { kind: boardCalls.at(-1).kind, offset: boardCalls.at(-1).offset, checked: await radio.isChecked(), focused: await linked.evaluate((link) => link === document.activeElement), y: after.y, initialY: position.y }
        console.log('[style:l1:receipt-roundtrip]', JSON.stringify(state))
        assert.equal(state.kind, 'rejected')
        assert.equal(state.offset, 25)
        assert.equal(state.checked, true)
        assert.equal(state.focused, true)
        assert(Math.abs(after.y - position.y) <= 1, '从第 47 条拒收记录查原单后应回到同一阅读位置')
        await page.screenshot({ path: path.join(outputDir, 'receipt-return-selected.png') })
        await linked.click()
        await page.locator('tr[data-row-key="93001"]').first().waitFor()
        await page.goBack()
        await page.waitForURL(origin)
        await page.getByRole('button', { name: /^拒收待处理\s*50/u, pressed: true }).waitFor()
        assert.equal(await target.count(), 0)
        assert.equal(await page.locator('tr[data-row-key] input[type="radio"]:checked').count(), 0)
        assert.ok(await page.getByRole('button', { name: '查看收货单', exact: true }).isDisabled())
      },
    },
    {
      ...common,
      name: 'purchase-followup-unified-kinds',
      path: '/erp/purchase/accessories',
      effectiveSession: customerRuntimeEffectiveSession,
      beforeNavigate: async (page) => {
        boardCalls = []
        const rows = [
          ...followups,
          {
            ...followups[0],
            key: 'due_soon:purchase_order:93001:52',
            kind: 'due_soon',
            line_id: 52,
            material_code: 'MAT-SOON',
            material_name: '近期到货材料',
          },
          {
            ...followups[0],
            key: 'purchase_order:93001:53',
            line_id: 53,
            line_no: 53,
            kind: 'not_due',
            price_status: 'missing',
            quantity: '0',
            material_code: 'MAT-PRICE',
            material_name: '待补价材料',
          },
          {
            ...followups[0],
            key: 'rejected:purchase_receipt:93002:1',
            kind: 'rejected',
            source_type: 'purchase_receipt',
            source_id: 93002,
            source_no: 'PR-FOLLOWUP',
            date_source: '',
            due_date: '',
            material_code: 'MAT-REJECT',
            material_name: '拒收材料',
          },
        ]
        await page.route('**/rpc/purchase_order', async (route) => {
          const p = route.request().postDataJSON()
          if (p.method !== 'list_purchase_followups') return route.fallback()
          boardCalls.push(p.params)
          return respond(
            route,
            p,
            purchaseFollowupFixture(rows, p.params, today)
          )
        })
      },
      verify: async (page) => {
        await page.getByRole('tab', { name: '采购明细', exact: true }).click()
        const panel = page.getByRole('region', {
          name: '采购明细',
          exact: true,
        })
        const kinds = panel.getByRole('group', { name: '跟进类别', exact: true })
        const all = kinds.getByRole('button', { name: /^全部采购明细\s*53/u })
        const resultScope = panel.getByRole('status').filter({ hasText: / · \d+ 项$/u })
        const exportButton = panel.getByRole('button', {
          name: '导出当前结果',
          exact: true,
        })
        await all.waitFor()
        assert.equal(await all.getAttribute('aria-pressed'), 'true')
        assert.equal(await resultScope.count(), 0)
        const calendarToggle = panel.getByRole('button', { name: '14天到货日历', exact: true })
        const closeCalendar = panel.getByRole('button', { name: '收起日历', exact: true })
        assert.equal(await kinds.getByRole('button').count(), 6)
        assert.equal(await panel.locator('.erp-arrival-calendar__day').count(), 0)
        assert.equal(await panel.getByText('PR-FOLLOWUP').count(), 0)
        assert.equal(await panel.getByRole('button', { name: /^已逾期\s*51/u }).count(), 1)
        assert.equal(await panel.getByRole('button', { name: /^拒收待处理/u }).count(), 0)
        await panel.getByRole('button', { name: /^未排交期\s*0/u }).click()
        await panel.getByText('当前筛选条件下无匹配记录', { exact: true }).waitFor()
        assert.equal(await panel.getByRole('region', { name: '到货日历' }).count(), 0)
        assert.equal(await panel.getByRole('group', { name: '交期来源' }).count(), 0)
        assert.equal(await exportButton.isDisabled(), true)
        assert.equal(await resultScope.count(), 0)
        await panel.getByRole('button', { name: /^7 天内到货\s*1/u }).click()
        await panel
          .getByText('MAT-SOON · 近期到货材料', { exact: true })
          .waitFor()
        await panel.getByRole('button', { name: /^缺少单价\s*1/u }).click()
        await panel
          .getByText('MAT-PRICE · 待补价材料', { exact: true })
          .waitFor()
        assert.equal(await panel.locator('[data-business-view-panel="followup"] tr[data-row-key]').count(), 1)
        assert.equal(boardCalls.at(-1).kind, 'missing_price')
        assert.equal(await panel.getByRole('region', { name: '到货日历' }).count(), 0)
        assert.equal(await calendarToggle.count(), 0)
        await all.click()
        await calendarToggle.click()
        await panel.getByRole('region', { name: '到货日历' }).waitFor()
        await panel
          .getByRole('button', {
            name: `${today}，52 条待到货明细`,
            exact: true,
          })
          .click()
        await resultScope.filter({ hasText: `${today} · 52 项` }).waitFor()
        assert.equal(boardCalls.at(-1).kind, 'date')
        assert.equal(await all.isVisible(), true, '日期结果数与全部分类数并存')
        assert.equal(
          await panel
            .getByText('MAT-PRICE · 待补价材料', { exact: true })
            .count(),
          0,
          '日历不把同日缺价事项重复计作到货'
        )
        await closeCalendar.click()
        assert.equal(await resultScope.count(), 1)
        await calendarToggle.click()
        assert.equal(await kinds.getByRole('button', { name: /收货后卡点/ }).count(), 0)
        await closeCalendar.click()
        await all.click()
        await calendarToggle.click()
        await panel.getByRole('region', { name: '到货日历' }).waitFor()
        await panel.getByRole('button', { name: '今天', exact: true }).click()
        await panel
          .getByRole('button', { name: '重置到货筛选', exact: true })
          .click()
        await all.waitFor()
        assert.equal(boardCalls.at(-1).kind, 'all', '重置到货筛选清除日期条件，日历继续可见')
        assert.equal(boardCalls.at(-1).selected_date, '')
        assert.equal(boardCalls.at(-1).confirmation, 'all')
        await closeCalendar.click()
        await panel.getByRole('region', { name: '到货日历' }).waitFor({ state: 'hidden' })
        const originalViewport = page.viewportSize()
        await page.setViewportSize({ width: 1920, height: 1080 })
        await waitForFiniteAnimations(page)
        await panel.getByRole('button', { name: '筛选', exact: true }).click()
        const filters = page.getByRole('dialog', { name: '筛选条件', exact: true })
        const sources = filters.getByRole('group', { name: '交期来源', exact: true })
        const expected = sources.getByRole('button', { name: '明细或整单预计', exact: true })
        await filters.getByLabel('跳转到货日期', { exact: true }).waitFor()
        await expected.waitFor()
        await waitForFiniteAnimations(page, { selector: '.erp-business-filter-popover' })
        await assertInViewport(expected, '采购明细交期来源')
        await expected.click()
        await sources.getByRole('button', { name: '明细或整单预计', exact: true, pressed: true }).waitFor()
        await filters.getByRole('button', { name: '收起', exact: true }).click()
        await filters.waitFor({ state: 'hidden' })
        await kinds.getByRole('button', { name: /^全部采购明细.*52/u }).waitFor()
        assert.equal(boardCalls.at(-1).confirmation, 'unconfirmed')
        await panel.getByRole('button', { name: '清空筛选', exact: true }).click()
        await all.waitFor()
        await page.setViewportSize(originalViewport)
        await waitForFiniteAnimations(page)
        await page.screenshot({
          path: path.join(outputDir, 'purchase-followup-unified-4k.png'),
        })
        const heightBudgets = new Map([
          [3840, 55], [1920, 55], [1440, 40], [1280, 100],
          [1024, 145], [768, 145], [390, 325],
        ])
        for (const [width, budget] of heightBudgets) {
          await page.setViewportSize({ width, height: width === 3840 ? 2160 : width === 1920 ? 873 : width === 1440 ? 900 : 1000 })
          await page.evaluate(() => document.fonts.ready.then(() => {
            window.scrollTo(0, 0)
            document.querySelector('.erp-admin-content')?.scrollTo(0, 0)
          }))
          await waitForFiniteAnimations(page)
          const geometry = await measureFollowupToolbar(panel)
          console.log(`[style:l1:purchase-followup-geometry] ${JSON.stringify(geometry)}`)
          assert.equal(geometry.controlCount, 7)
          assert.ok(geometry.separate && geometry.cardGap >= 8, '操作和结果必须是两张独立圆角卡')
          assert.equal(geometry.calendarHeight, 0)
          assert.equal(geometry.fits, true)
          assert.equal(geometry.viewportOverflow, 0)
          assert.ok(geometry.minHeight >= (width <= 767 ? 44 : 32))
          assert.ok(geometry.toolbarHeight <= budget, `${width}px 跟进工具栏占高超出 ${budget}px`)
          if (width === 1024) {
            assert.ok(geometry.chipRows <= 3)
            assert.ok(geometry.toolbarHeight <= 130)
          }
          if (width >= 1024) {
            assert.ok(geometry.documentLinksFit && geometry.sourceDistinct)
          }
          if (width >= 1200) {
            assert.ok(geometry.sourceClosed)
            assert.ok(geometry.exportAligned)
            assert.equal(geometry.lastChipTop, geometry.firstChipTop)
          }
          if (width === 1920 || width === 1440) {
            assert.ok(geometry.tableTop < 250, '默认表头应高于旧版常显日历')
            await assertInViewport(panel.locator('[data-business-view-panel="followup"] tr[data-row-key]').nth(10), '第 11 条跟进事项')
          }
          await calendarToggle.click()
          await waitForFiniteAnimations(page)
          const expanded = await measureFollowupToolbar(panel)
          assert.equal(await panel.locator('.erp-arrival-calendar__day').count(), 14)
          assert.ok(expanded.calendarFits && expanded.calendarHeight > 0)
          if (width === 1440) assert.ok(expanded.toolbarHeight <= 40, '收起日历按钮应与阶段和来源同排')
          if (width === 1920 || width === 1440) {
            assert.ok(geometry.visibleRows > expanded.visibleRows, '默认收起排程后首屏显示更多完整事项')
          }
          assert.ok(expanded.daysFit && expanded.dayHeight >= 44)
          assert.equal(expanded.dayRows, width >= 1280 ? 1 : 2)
          assert.equal(expanded.dateRows, expanded.dayRows)
          if (width >= 1280) assert.ok(expanded.calendarHeight <= 105)
          await closeCalendar.click()
          if (width === 1920 || width === 1440 || width === 390) {
            await page.screenshot({
              path: path.join(outputDir, `purchase-followup-unified-${width}.png`),
              animations: 'disabled',
            })
          }
        }
        await page.setViewportSize({ width: 1920, height: 873 })
        await page.getByRole('button', { name: '分栏', exact: true }).click()
        const closeSplit = page.getByRole('button', { name: '收起分栏', exact: true }).first()
        await closeSplit.waitFor()
        await waitForFiniteAnimations(page)
        await all.waitFor()
        await calendarToggle.click()
        const split = await measureFollowupToolbar(panel)
        assert.ok(split.daysFit && split.dayRows === 2, '分栏后按栏宽切换为两周')
        await closeSplit.click()
        await page.getByRole('button', { name: '分栏', exact: true }).waitFor()
        await waitForFiniteAnimations(page)
        await all.waitFor()
        assert.equal((await measureFollowupToolbar(panel)).dayRows, 1, '退出分栏恢复单行日历')
        await kinds.getByRole('button', { name: /^已逾期/u }).click()
        await kinds.getByRole('button', { name: /^已逾期/u, pressed: true }).waitFor()
        await page.getByRole('menuitem', { name: '仓储与发运', exact: true }).click()
        await page.getByRole('tab', { name: '收货入库', exact: true }).click()
        await page.getByRole('tab', { name: '收货核对', exact: true }).click()
        await page.getByRole('button', { name: /^全部收货明细.*1/u, pressed: true }).waitFor()
        assert.equal(boardCalls.at(-1).kind, 'pr_stage')
        await page.getByRole('button', { name: /^拒收待处理\s*1/u }).click()
        const rejected = page.locator('tr[data-row-key]').filter({ hasText: 'MAT-REJECT' })
        await rejected.getByRole('radio').check()
        assert.equal(boardCalls.at(-1).kind, 'rejected')
        assert.equal(await page.locator('.erp-arrival-calendar__day').count(), 0)
        assert.match(await rejected.getByRole('link', { name: 'PR-FOLLOWUP' }).getAttribute('href'), /receipt_id=93002/u)
        assert.match(await rejected.getByRole('link', { name: 'PO-FOLLOWUP' }).getAttribute('href'), /purchase_order_id=93001\b/u)
        assert.equal(await rejected.getByRole('link', { name: /^去/ }).count(), 0)
        assert.ok(await page.getByRole('button', { name: '查看收货单', exact: true }).isEnabled())
        await page.getByRole('tab', { name: '采购收货', exact: true }).click()
        const receiptURL = page.url()
        await page.getByRole('link', { name: 'PO-STYLE-L1', exact: true }).first().click()
        await page.getByRole('tab', { name: '订单列表', selected: true, exact: true }).waitFor()
        await page.locator('tr[data-row-key="1"]').filter({ hasText: 'PO-STYLE-L1' }).first().waitFor()
        assert.equal(new URL(page.url()).searchParams.get('purchase_order_id'), '1')
        assert.ok(!boardCalls.some((call) => call.order_id === 1), '精确定位不能发送旧明细请求')
        await page.goBack()
        await page.waitForURL(receiptURL)
        await page.getByRole('link', { name: 'PO-STYLE-L1', exact: true }).first().waitFor()
        await page.setViewportSize({ width: 1440, height: 1000 })
        await page.goto(new URL('/erp/production/progress', page.url()).href)
        const productionTabs = page.getByRole('tablist', { name: '生产执行与异常', exact: true })
        await productionTabs.getByRole('tab', { name: '异常处理', exact: true }).click()
        await productionTabs.getByRole('tab', { name: '异常处理', exact: true, selected: true }).waitFor()
        await page.getByRole('group', { name: '异常审批状态', exact: true }).waitFor()
      },
    },
  ]
}
