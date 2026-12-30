import fs from 'node:fs/promises'
import { assertBlockedAction } from './recordActionReasonAssertions.mjs'
import { businessModuleDefinitions } from '../../src/erp/config/businessModules.mjs'
import { chooseSelectOption } from './selectControlActions.mjs'
import { openBusinessTableTool } from './businessTableTools.mjs'
import { yoyoosunRoleFlowMatrix } from '../../../config/customers/yoyoosun/roleFlowMatrix.mjs'
import { installAdminRpcMocks } from './adminRpcMocks.mjs'
import { assertButtonSpacing } from './buttonSpacingAssertions.mjs'
import { assertBusinessToolbarSpacing } from './businessTableAssertions.mjs'
import { assertBusinessModalViewport } from './modalAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { expectHeading } from './pageAssertions.mjs'

const SALES_ORDER_PATH = '/erp/sales/project-orders/sales-orders'
const PURCHASE_ORDER_PATH = '/erp/purchase/accessories'
const PURCHASE_RECEIPT_PATH = '/erp/warehouse/inbound'
const QUALITY_INSPECTION_PATH = '/erp/production/quality-inspections'
const SHIPMENT_PATH = '/erp/warehouse/shipments'
const FINANCE_PAYMENT_PATH = '/erp/finance/payments'
const PRODUCTION_EXCEPTION_PATH = '/erp/production/progress?display=exceptions'

const SALES_ORDER_STATUSES = [
  ['draft', '草稿'],
  ['submitted', '已提交'],
  ['active', '已生效'],
  ['closed', '已关闭'],
  ['canceled', '已取消'],
]

function rpcPage(rows, key, params = {}) {
  const status = String(params.lifecycle_status || params.status || '').trim()
  const keyword = String(params.keyword || '')
    .trim()
    .toLowerCase()
  const filtered = rows.filter((row) => {
    const rowStatus = String(row.lifecycle_status || row.status || '')
    if (status && rowStatus !== status) return false
    if (!keyword) return true
    return Object.values(row)
      .filter((value) => ['string', 'number'].includes(typeof value))
      .some((value) => String(value).toLowerCase().includes(keyword))
  })
  const offset = Math.max(0, Number(params.offset || 0))
  const limit = Math.max(1, Number(params.limit || filtered.length || 100))
  return {
    [key]: filtered.slice(offset, offset + limit),
    total: filtered.length,
    limit,
    offset,
  }
}

async function fulfillRpc(route, id, data) {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      result: { code: 0, message: 'OK', data },
    }),
  })
}

function createSalesOrderRows() {
  return SALES_ORDER_STATUSES.map(([status, label], index) => ({
    id: 1_101 + index,
    order_no: `SO-ACTION-${status.toUpperCase()}`,
    customer_id: 1,
    customer_snapshot: {
      id: 1,
      code: 'CUS-ACTION-L1',
      name: '稳定动作客户',
    },
    customer_order_no: `PO-ACTION-${index + 1}`,
    title: `动作稳定性 ${label}`,
    order_date: 1_784_000_000 + index,
    planned_delivery_date: 1_784_086_400 + index,
    lifecycle_status: status,
    version: index + 1,
    item_count: 0,
    note: '',
    created_at: 1_784_000_000,
    updated_at: 1_784_000_000 + index,
  }))
}

function createPurchaseOrderRows() {
  return [
    ['draft', 'DRAFT'],
    ['approved', 'APPROVED'],
    ['closed', 'CLOSED'],
  ].map(([status, suffix], index) => ({
    id: 1_201 + index,
    purchase_order_no: `PO-ACTION-${suffix}`,
    supplier_id: 1,
    supplier_snapshot: {
      id: 1,
      code: 'SUP-ACTION-L1',
      name: '稳定动作供应商',
    },
    supplier_purchase_order_no: `SUP-ACTION-${index + 1}`,
    purchase_date: 1_784_000_000 + index,
    expected_arrival_date: 1_784_604_800 + index,
    lifecycle_status: status,
    version: index + 1,
    item_count: 0,
    note: '',
    created_at: 1_784_000_000,
    updated_at: 1_784_000_000 + index,
  }))
}

function createQualityInspectionRows() {
  const incomingRows = [
    ['DRAFT', 'DRAFT', ''],
    ['SUBMITTED', 'SUBMITTED', ''],
    ['PASSED', 'PASSED', 'PASS'],
    ['CANCELLED', 'CANCELLED', ''],
  ].map(([status, suffix, result], index) => ({
    id: 1_301 + index,
    inspection_no: `QI-ACTION-${suffix}`,
    purchase_receipt_id: 601,
    purchase_receipt_item_id: 602,
    inventory_lot_id: 401,
    material_id: 1,
    warehouse_id: 1,
    source_type: 'PURCHASE_RECEIPT',
    source_id: 601,
    inspection_type: 'INCOMING',
    subject_type: 'MATERIAL',
    subject_id: 1,
    status,
    result,
    original_lot_status: 'HOLD',
    inspected_at: status === 'PASSED' ? 1_784_000_000 : 0,
    inspector_id: status === 'PASSED' ? 1 : null,
    decision_note: `动作稳定性 ${suffix}`,
    created_at: 1_784_000_000,
    updated_at: 1_784_000_000 + index,
  }))
  return [
    ...incomingRows,
    {
      id: 1_305,
      inspection_no: 'QI-ACTION-OUTSOURCING-REJECTED',
      source_type: 'OUTSOURCING_FACT',
      source_id: 701,
      inspection_type: 'OUTSOURCING_RETURN',
      subject_type: 'PRODUCT',
      subject_id: 1,
      status: 'REJECTED',
      result: 'REJECT',
      original_lot_status: 'HOLD',
      inspected_at: 1_784_000_000,
      inspector_id: 1,
      decision_note: '委外回货不合格',
      created_at: 1_784_000_000,
      updated_at: 1_784_000_004,
    },
    {
      id: 1_306,
      inspection_no: 'QI-ACTION-PRODUCTION-WIP',
      source_type: 'PRODUCTION_WIP',
      source_id: 801,
      inspection_type: 'PRODUCTION_STAGE',
      subject_type: 'PRODUCT',
      subject_id: 1,
      status: 'SUBMITTED',
      result: '',
      original_lot_status: 'HOLD',
      inspected_at: 0,
      inspector_id: null,
      decision_note: '在制品质检无独立关联单据入口',
      created_at: 1_784_000_000,
      updated_at: 1_784_000_005,
    },
  ]
}

function createShipmentRows() {
  return [
    ['DRAFT', 'PENDING', 'DRAFT'],
    ['DRAFT', 'APPROVED', 'DRAFT-APPROVED'],
    ['DRAFT', 'REJECTED', 'DRAFT-REJECTED'],
    ['SHIPPED', 'APPROVED', 'SHIPPED'],
    ['CANCELLED', 'PENDING', 'CANCELLED'],
  ].map(([status, financeReleaseStatus, suffix], index) => ({
    id: 1_401 + index,
    shipment_no: `SHIP-ACTION-${suffix}`,
    status,
    finance_release_status: financeReleaseStatus,
    finance_release_version: financeReleaseStatus === 'PENDING' ? 1 : 2,
    sales_order_id: 1,
    customer_id: 1,
    customer_snapshot: '稳定动作客户',
    planned_ship_at: 1_784_086_400 + index,
    shipped_at: status === 'SHIPPED' ? 1_784_000_000 : null,
    total_net_weight_g: null,
    note: `动作稳定性 ${status}`,
    items: [],
    created_at: 1_784_000_000,
    updated_at: 1_784_000_000 + index,
  }))
}

function createFinancePaymentRows() {
  return ['DRAFT', 'APPROVED', 'POSTED', 'REVERSED', 'CANCELLED'].map(
    (status, index) => ({
      id: 1_501 + index,
      payment_no: `PAY-ACTION-${status}`,
      direction: 'RECEIPT',
      status,
      counterparty_type: 'CUSTOMER',
      counterparty_id: 1,
      amount: '1200.00',
      currency: 'CNY',
      account_ref: '银行账户尾号 6688',
      evidence_ref: `回单 ACTION-${status}`,
      version: index + 1,
      occurred_at: 1_784_000_000 + index,
      allocations:
        status === 'POSTED' || status === 'REVERSED'
          ? [
              {
                id: 1_551 + index,
                finance_fact_no: 'AR-ACTION-001',
                finance_fact_type: 'RECEIVABLE',
                amount: '1200.00',
                currency: 'CNY',
                status: status === 'REVERSED' ? 'REVERSED' : 'POSTED',
              },
            ]
          : [],
    })
  )
}

function createProductionExceptionRows() {
  return [
    ['SUBMITTED-SCRAP', 'SCRAP', 'SUBMITTED', 'PENDING'],
    ['APPROVED-SCRAP', 'SCRAP', 'APPROVED', 'PENDING'],
    ['APPLIED-SCRAP', 'SCRAP', 'APPROVED', 'APPLIED'],
    ['REVERSED-SCRAP', 'SCRAP', 'APPROVED', 'REVERSED'],
    ['SUBMITTED-OVER-ISSUE', 'OVER_ISSUE', 'SUBMITTED', 'PENDING'],
    ['APPROVED-OVER-ISSUE', 'OVER_ISSUE', 'APPROVED', 'PENDING'],
    ['CANCELLED-SCRAP', 'SCRAP', 'CANCELLED', 'PENDING'],
  ].map(([suffix, decisionType, status, executionStatus], index) => ({
    id: 1_701 + index,
    decision_no: `PEX-ACTION-${suffix}`,
    decision_type: decisionType,
    requested_quantity: '2',
    status,
    execution_status: executionStatus,
    requested_by: 1,
    reason: `动作稳定性 ${suffix}`,
    version: index + 1,
  }))
}

async function installActionStabilityRpcRows(
  page,
  {
    includeSales = true,
    includePurchase = false,
    includeQuality = false,
    includeShipments = false,
    includeFinance = false,
    includeProductionExceptions = false,
    salesSubmitGate = null,
  } = {}
) {
  const salesOrders = createSalesOrderRows()
  const purchaseOrders = createPurchaseOrderRows()
  const qualityInspections = createQualityInspectionRows()
  const shipments = createShipmentRows()
  const financePayments = createFinancePaymentRows()
  const productionExceptions = createProductionExceptionRows()

  if (includeSales) {
    await page.route('**/rpc/sales_order', async (route) => {
      const body = route.request().postDataJSON() || {}
      const { id = 'action-stability-sales', method, params = {} } = body
      if (method === 'list_sales_orders') {
        await fulfillRpc(
          route,
          id,
          rpcPage(salesOrders, 'sales_orders', params)
        )
        return
      }
      if (method === 'list_sales_order_items') {
        await fulfillRpc(route, id, {
          sales_order_items: [],
          total: 0,
          limit: Number(params.limit || 100),
          offset: Number(params.offset || 0),
        })
        return
      }
      if (method === 'get_sales_order') {
        await fulfillRpc(route, id, {
          sales_order:
            salesOrders.find(
              (order) => Number(order.id) === Number(params.id)
            ) || salesOrders[0],
        })
        return
      }
      await route.fallback()
    })
  }

  if (salesSubmitGate) {
    await page.route('**/rpc/customer_config', async (route) => {
      const body = route.request().postDataJSON() || {}
      if (body.method === 'get_sales_order_acceptance_process') {
        const salesOrderID = Number(body.params?.sales_order_id)
        const salesOrder = salesOrders.find(
          (order) => Number(order.id) === salesOrderID
        )
        await fulfillRpc(route, body.id || 'action-stability-sales-get', {
          process_context: null,
          source_readback: {
            type: 'sales_order',
            id: salesOrderID,
            no: salesOrder?.order_no,
          },
        })
        return
      }
      if (body.method === 'start_sales_order_acceptance_process') {
        await salesSubmitGate
        await fulfillRpc(route, body.id || 'action-stability-sales-start', {
          process_instance: {
            id: 91_001,
            process_key: 'sales_order_acceptance',
            business_ref_type: 'sales_order',
            business_ref_id: Number(body.params?.sales_order_id),
            business_ref_no: body.params?.business_ref_no,
            status: 'active',
          },
          started_node: {
            id: 91_101,
            process_instance_id: 91_001,
            node_key: 'submit_sales_order',
            node_type: 'domain_command',
            version: 1,
            status: 'active',
          },
          nodes: [
            {
              id: 91_101,
              process_instance_id: 91_001,
              node_key: 'submit_sales_order',
              node_type: 'domain_command',
              version: 1,
              status: 'active',
            },
          ],
          runtime_boundary: { fact_boundary: 'no_fact_posting' },
        })
        return
      }
      if (body.method === 'execute_sales_order_acceptance_submit') {
        await fulfillRpc(route, body.id || 'action-stability-sales-execute', {
          completed_node: {
            id: 91_101,
            process_instance_id: 91_001,
            node_key: 'submit_sales_order',
            node_type: 'domain_command',
            status: 'completed',
            outcome: 'sales_order.submitted',
            version: 2,
          },
          next_node: {
            id: 91_102,
            process_instance_id: 91_001,
            node_key: 'order_approval',
            node_type: 'approval',
            status: 'active',
            version: 1,
          },
          linked_task: {
            id: 91_201,
            task_code: 'order_approval',
            owner_role_key: 'boss',
          },
          nodes: [
            {
              id: 91_101,
              process_instance_id: 91_001,
              node_key: 'submit_sales_order',
              node_type: 'domain_command',
              status: 'completed',
              outcome: 'sales_order.submitted',
              version: 2,
            },
            {
              id: 91_102,
              process_instance_id: 91_001,
              node_key: 'order_approval',
              node_type: 'approval',
              status: 'active',
              version: 1,
            },
          ],
        })
        return
      }
      await route.fallback()
    })
  }

  if (includePurchase) {
    await page.route('**/rpc/purchase_order', async (route) => {
      const body = route.request().postDataJSON() || {}
      const { id = 'action-stability-purchase', method, params = {} } = body
      if (method === 'list_purchase_orders') {
        await fulfillRpc(
          route,
          id,
          rpcPage(purchaseOrders, 'purchase_orders', params)
        )
        return
      }
      if (method === 'list_purchase_order_items') {
        await fulfillRpc(route, id, {
          purchase_order_items: [],
          total: 0,
          limit: Number(params.limit || 100),
          offset: Number(params.offset || 0),
        })
        return
      }
      if (method === 'get_purchase_order') {
        await fulfillRpc(route, id, {
          purchase_order:
            purchaseOrders.find(
              (order) => Number(order.id) === Number(params.id)
            ) || purchaseOrders[0],
        })
        return
      }
      await route.fallback()
    })
  }

  if (includeQuality) {
    await page.route('**/rpc/quality', async (route) => {
      const body = route.request().postDataJSON() || {}
      const { id = 'action-stability-quality', method, params = {} } = body
      if (method === 'list_quality_worklist') {
        await fulfillRpc(
          route,
          id,
          rpcPage(qualityInspections, 'quality_inspections', params)
        )
        return
      }
      await route.fallback()
    })
  }

  if (includeShipments || includeFinance || includeProductionExceptions) {
    await page.route('**/rpc/operational_fact', async (route) => {
      const body = route.request().postDataJSON() || {}
      const { id = 'action-stability-shipment', method, params = {} } = body
      if (includeShipments && method === 'list_shipments') {
        await fulfillRpc(route, id, rpcPage(shipments, 'shipments', params))
        return
      }
      if (includeFinance && method === 'list_finance_payments') {
        await fulfillRpc(
          route,
          id,
          rpcPage(financePayments, 'payments', params)
        )
        return
      }
      if (includeFinance && method === 'list_finance_credit_notes') {
        await fulfillRpc(route, id, rpcPage([], 'credit_notes', params))
        return
      }
      if (
        includeProductionExceptions &&
        method === 'list_production_exceptions'
      ) {
        await fulfillRpc(
          route,
          id,
          rpcPage(productionExceptions, 'production_exceptions', params)
        )
        return
      }
      await route.fallback()
    })
  }
}

async function waitForBusinessPage(page, heading) {
  await expectHeading(page, heading)
  await page
    .locator('.erp-business-operation-panel')
    .first()
    .waitFor({ state: 'visible', timeout: 10_000 })
}

async function selectBusinessRow(page, recordNo) {
  const row = page
    .locator('.ant-table-tbody .ant-table-row')
    .filter({ hasText: recordNo })
    .first()
  await row.waitFor({ state: 'visible', timeout: 10_000 })
  const radio = row.getByRole('radio')
  if (await radio.count()) {
    await radio.check()
  } else {
    const checkedRows = page.locator(
      '.ant-table-tbody .ant-table-row.ant-table-row-selected'
    )
    for (let index = (await checkedRows.count()) - 1; index >= 0; index -= 1) {
      await checkedRows.nth(index).getByRole('checkbox').uncheck()
    }
    await row.getByRole('checkbox').check()
  }
  await page.waitForFunction(
    (recordLabel) =>
      Array.from(
        document.querySelectorAll(
          '.ant-table-tbody .ant-table-row.ant-table-row-selected'
        )
      ).some((node) => node.textContent?.includes(recordLabel)),
    recordNo
  )
  await page.waitForTimeout(180)
}

async function captureActionLayout(page) {
  const actionBar = page.locator('.erp-business-module-current-action:visible').first()
  if (await actionBar.count() === 0) return { buttons: [], keys: [], actionOverflow: 0, pageOverflow: 0 }
  if (await actionBar.locator('button').count()) {
    await assertButtonSpacing(actionBar, '当前操作区', {
      contentSized: await page.evaluate(
        () => window.matchMedia('(min-width: 992px)').matches
      ),
    })
  }
  return actionBar.evaluate((bar) => {
    const actions = bar.querySelector(
      '.erp-business-selection-action-bar__actions'
    )
    const isVisible = (node) => {
      const rect = node.getBoundingClientRect()
      const style = window.getComputedStyle(node)
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden'
      )
    }
    const actionsRect = actions?.getBoundingClientRect()
    let statusIndex = 0
    const buttons = Array.from(actions?.querySelectorAll('button') || [])
      .filter(isVisible)
      .map((button) => {
        const rect = button.getBoundingClientRect()
        const text = String(button.textContent || '')
          .replace(/\s+/gu, '')
          .trim()
        const explicitKey = button.classList.contains('erp-business-selection-action-bar__compact-more') ? '更多操作' : button.getAttribute('data-business-action-key')
        const key =
          explicitKey ||
          (button.classList.contains('erp-business-module-status-action')
            ? `status-${statusIndex++}`
            : text)
        return {
          key,
          disabled: button.disabled,
          left: rect.left - (actionsRect?.left || 0),
          top: rect.top - (actionsRect?.top || 0),
          width: rect.width,
          height: rect.height,
        }
      })
    return {
      buttons,
      keys: buttons.map((button) => button.key),
      actionLeft: actionsRect?.left || 0,
      actionTop: actionsRect ? actionsRect.top + window.scrollY : 0,
      actionWidth: actionsRect?.width || 0,
      actionHeight: actionsRect?.height || 0,
      actionOverflow: actions
        ? Math.max(0, actions.scrollWidth - actions.clientWidth)
        : 0,
      pageOverflow: Math.max(
        0,
        document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      ),
    }
  })
}

async function assertDesktopActionState(
  page,
  assert,
  key,
  { visible, disabled, reason }
) {
  const scope =
    '.erp-business-module-current-action, .erp-business-selection-action-menu:visible'
  const selector = `[data-business-action-key="${key}"]:visible`
  let action = page.locator(scope).locator(selector)
  const more = page.locator(
    '.erp-business-module-current-action .erp-business-selection-action-bar__compact-more:visible'
  )
  const opened = (await action.count()) === 0 && (await more.count()) > 0
  if (opened) await openActionMenu(page)
  action = page.locator(scope).locator(selector)
  if (visible) await action.waitFor({ state: 'visible' })
  assert.equal(
    (await action.count()) > 0,
    visible,
    `${key} 可见性应为 ${visible ? '显示' : '隐藏'}`
  )
  if (visible && typeof disabled === 'boolean')
    { assert.equal(
      await action.isDisabled(),
      disabled,
      `${key} 禁用态应为 ${disabled}`
    ) }
  if (visible && reason) {
    const message = await action.evaluate((button) => button.closest('.erp-business-action-tooltip-anchor')?.getAttribute('aria-label'))
    assert.match(message, reason, `${key} 应解释当前阻断条件`)
  }
  if (opened) await closeActionMenu(page)
}

async function assertUnselectedActions(page, assert) {
  await page.locator('.erp-business-selection-action-bar--empty').first().waitFor({ state: 'visible', timeout: 10_000 })
  const layout = await captureActionLayout(page)
  assert.equal(await page.locator('.erp-business-selection-action-bar--empty:visible').count(), 1, '有记录未选择时保留常驻操作栏')
  assert(layout.buttons.filter((button) => button.key !== '更多操作').every((button) => button.disabled), '未选择时记录动作不可执行')
  assert.equal(
    await page.locator('[data-business-action-key="clear-selection"]:visible').count(),
    0,
    '未选择时无需清空已选'
  )
  return layout
}

function assertStableDesktopLayout(
  assert,
  baseline,
  current,
  scenarioName,
  { contextualKeys = [] } = {}
) {
  const contextualKeySet = new Set(contextualKeys)
  const baselineCoreButtons = baseline.buttons.filter(
    (button) => !contextualKeySet.has(button.key)
  )
  const currentCoreButtons = current.buttons.filter(
    (button) => !contextualKeySet.has(button.key)
  )
  assert.deepEqual(
    currentCoreButtons.map((button) => button.key),
    baselineCoreButtons.map((button) => button.key),
    `${scenarioName} 临时加载和恢复不得改变动作顺序`
  )
  assert.equal(
    current.actionOverflow,
    0,
    `${scenarioName} 动作区不应横向溢出: ${JSON.stringify(current)}`
  )
  assert.equal(
    current.pageOverflow,
    0,
    `${scenarioName} 页面不应横向溢出: ${JSON.stringify(current)}`
  )
  if (contextualKeys.length > 0) return
  for (let index = 0; index < baselineCoreButtons.length; index += 1) {
    const before = baselineCoreButtons[index]
    const after = currentCoreButtons[index]
    assert(
      Math.abs(before.left - after.left) <= 2 &&
        Math.abs(before.top - after.top) <= 2 &&
        Math.abs(before.width - after.width) <= 2 &&
        Math.abs(before.height - after.height) <= 2,
      `${scenarioName} 动作 ${before.key} 不应因状态改变位置或尺寸: ${JSON.stringify(
        { before, after, baseline, current }
      )}`
    )
  }
}

async function captureMobileActionLayout(page) {
  const actionBar = page.locator('.erp-business-module-current-action').first()
  return actionBar.evaluate((bar) => {
    const visible = Array.from(
      bar.querySelectorAll(
        '.erp-business-selection-action-bar__compact-visible button'
      )
    ).map(
      (button) =>
        button.getAttribute('data-business-action-key') ||
        String(button.textContent || '')
          .replace(/\s+/gu, '')
          .trim()
    )
    const more = bar.querySelector(
      '.erp-business-selection-action-bar__compact-more'
    )
    const rect = bar.getBoundingClientRect()
    const visibleButton = bar.querySelector(
      '.erp-business-selection-action-bar__compact-visible button'
    )
    const visibleRect = visibleButton?.getBoundingClientRect()
    const moreRect = more?.getBoundingClientRect()
    return {
      visible,
      moreDisabled: more?.disabled === true,
      barWidth: rect.width,
      visibleLeft: visibleRect ? visibleRect.left - rect.left : 0,
      visibleTop: visibleRect ? visibleRect.top - rect.top : 0,
      moreLeft: moreRect ? moreRect.left - rect.left : 0,
      moreTop: moreRect ? moreRect.top - rect.top : 0,
      pageOverflow: Math.max(
        0,
        document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      ),
    }
  })
}

async function captureActionMenuKeys(page) {
  return page
    .locator('.erp-business-selection-action-menu')
    .evaluate((list) => {
      let statusIndex = 0
      return Array.from(
        list.querySelectorAll('.erp-business-selection-action-menu__item')
      ).map((item) => {
        const button = item.querySelector('button')
        const explicitKey = button?.getAttribute('data-business-action-key')
        const text = String(button?.textContent || '')
          .replace(/\s+/gu, '')
          .trim()
        return (
          explicitKey ||
          (button?.classList.contains('erp-business-module-status-action')
            ? `status-${statusIndex++}`
            : text)
        )
      })
    })
}

async function openActionMenu(page) {
  const button = page
    .locator('.erp-business-module-current-action')
    .first()
    .locator('.erp-business-selection-action-bar__compact-more')
  await waitForFiniteAnimations(page)
  if ((await button.getAttribute('aria-expanded')) !== 'true')
    { await button.click() }
  await page
    .locator('.erp-business-selection-action-menu')
    .waitFor({ state: 'visible', timeout: 10_000 })
  await waitForFiniteAnimations(page)
  await page
    .locator('.erp-business-selection-action-menu .ant-btn')
    .first()
    .waitFor({ state: 'visible' })
}

async function closeActionMenu(page) {
  await page.locator('.erp-business-selection-action-menu').focus()
  await page.keyboard.press('Escape')
  await page
    .locator('.erp-business-selection-action-menu')
    .waitFor({ state: 'hidden', timeout: 10_000 })
  await waitForFiniteAnimations(page)
}

async function settleActionSpace(page) {
  await waitForFiniteAnimations(page)
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
}

function assertInlineLimits(assert, buttons, name) {
  const direct = buttons.filter((button) => !button.menu && button.group)
  assert.ok(direct.length <= 10, `${name} 整栏最多直接展示十项`)
  for (const [group, limit] of Object.entries({
    collaboration: 1, business: 4, query: 3, output: 2, lifecycle: 2, other: 0,
  })) {
    assert.ok(direct.filter((button) => button.group === group).length <= limit, `${name} ${group} 超过 ${limit} 项`)
  }
}

async function assertRecordActionIcons(page, assert, name) {
  const issues = await page.locator('[data-selection-action-index] button').evaluateAll((buttons) => {
    const errors = []
    for (const button of buttons) {
      if (button.classList.contains('ant-btn-loading')) continue
      const icons = button.querySelectorAll(':scope > .ant-btn-icon > .anticon')
      const icon = icons[0]
      const style = getComputedStyle(button)
      const iconStyle = icon && getComputedStyle(icon)
      if (
        !button.textContent.trim() || icons.length !== 1 ||
        icon.getAttribute('aria-hidden') !== 'true' ||
        iconStyle.fontSize !== '14px' || iconStyle.color !== style.color ||
        style.columnGap !== '6px'
      ) {
        errors.push({
          action: button.dataset.businessActionKey || button.textContent,
          count: icons.length,
          size: iconStyle?.fontSize,
          gap: style.columnGap,
          color: iconStyle?.color,
          textColor: style.color,
        })
      }
    }
    return errors
  })
  assert.deepEqual(issues, [], `${name} 主栏和更多操作均应有同色的语义图标与文字`)
}

async function assertActionSpace(page, assert, name) {
  await settleActionSpace(page)
  await assertRecordActionIcons(page, assert, name)
  const metrics = await page.locator('.erp-business-selection-action-bar__record-actions').first().evaluate((bar) => {
    const root = bar.querySelector('.erp-business-selection-action-bar__actions--responsive')
    const rect = root.getBoundingClientRect()
    const buttons = [...root.querySelectorAll('.erp-business-selection-action-bar__compact-visible button, .erp-business-selection-action-bar__compact-more')].map((button) => {
      const box = button.getBoundingClientRect()
      return { text: button.textContent.trim(), key: button.dataset.businessActionKey, group: button.closest('[data-action-category]')?.dataset.actionCategory, left: box.left, right: box.right, top: box.top, height: box.height }
    })
    return {
      width: window.innerWidth,
      left: rect.left,
      right: rect.right,
      buttons,
      inline: buttons.filter((item) => item.key).map((item) => item.key),
      overflow: [...document.querySelectorAll('.erp-business-selection-action-menu [data-business-action-key]')].map((item) => item.dataset.businessActionKey),
      more: Boolean(root.querySelector('.erp-business-selection-action-bar__compact-more')),
    }
  })
  assertInlineLimits(assert, metrics.buttons, name)
  assert.ok(metrics.buttons.every((button) => button.left >= metrics.left - 1 && button.right <= metrics.right + 1), `${name} 按钮必须在容器内: ${JSON.stringify(metrics)}`)
  assert.ok(new Set(metrics.buttons.map((button) => Math.round(button.top))).size <= 1, `${name} 动作必须保持一行: ${JSON.stringify(metrics)}`)
  assert.equal(new Set([...metrics.inline, ...metrics.overflow]).size, metrics.inline.length + metrics.overflow.length, `${name} 每个合法动作只渲染一次`)
  assert.equal(metrics.more, metrics.overflow.length > 0, `${name} 仅溢出时显示更多操作`)
  if (metrics.width < 992) assert.ok(metrics.buttons.every((button) => button.height >= 44), `${name} 保留44px触控高度`)
  return metrics
}

async function screenshot(page, path, outputDir, fileName) {
  await page.screenshot({
    path: path.join(outputDir, fileName),
    fullPage: true,
  })
}

export function createBusinessActionStabilityScenarios(deps) {
  let releaseSalesSubmit
  const {
    assert,
    assertERPThemeMode,
    assertNoHorizontalOverflow,
    customerRuntimeEffectiveSession,
    gotoScenarioPath,
    outputDir,
    path,
  } = deps
  const roleIdentity = (roleKey) => {
    const role = yoyoosunRoleFlowMatrix.roles.find(
      (item) => item.roleKey === roleKey
    )
    if (!role) {
      throw new Error(`未找到永绅角色：${roleKey}`)
    }
    return {
      adminProfile: {
        id: 1,
        username: `style-l1-${roleKey}`,
        is_super_admin: false,
        roles: [{ role_key: role.roleKey, name: role.displayName }],
        permissions: [...role.capabilityKeys],
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: [...role.capabilityKeys],
      },
    }
  }
  const financeIdentity = roleIdentity('finance')
  const warehouseIdentity = roleIdentity('warehouse')
  const productionIdentity = roleIdentity('production')

  return [
    ...[
      {
        key: 'finance',
        route: FINANCE_PAYMENT_PATH,
        identity: financeIdentity,
        cases: [
          ['PAY-ACTION-DRAFT', 'payment-reverse', /已入账/u],
          ['PAY-ACTION-APPROVED', 'payment-reverse', /已入账/u],
          ['PAY-ACTION-REVERSED', 'payment-reverse', /已冲销/u],
          ['PAY-ACTION-CANCELLED', 'payment-reverse', /已取消/u],
        ],
      },
      {
        key: 'exception',
        route: PRODUCTION_EXCEPTION_PATH,
        identity: productionIdentity,
        cases: [
          ['PEX-ACTION-APPROVED-OVER-ISSUE', 'production-exception-reverse', /超领/u],
          ['PEX-ACTION-CANCELLED-SCRAP', 'production-exception-execute', /取消/u],
          ['PEX-ACTION-CANCELLED-SCRAP', 'production-exception-reverse', /取消/u],
          ['PEX-ACTION-APPLIED-SCRAP', 'production-exception-execute', /已执行/u],
          ['PEX-ACTION-REVERSED-SCRAP', 'production-exception-reverse', /已冲正/u],
        ],
      },
    ].map((profile) => ({
      name: `business-action-reasons-${profile.key}`,
      path: profile.route,
      auth: 'admin',
      ...profile.identity,
      viewport: { width: 1920, height: 1080 },
      beforeNavigate: (page) => installActionStabilityRpcRows(page, { includeSales: false, includeFinance: true, includeProductionExceptions: true }),
      verify: async (page) => {
        for (const [row, key, expected] of profile.cases) {
          await page.setViewportSize({ width: 1920, height: 1080 })
          await selectBusinessRow(page, row)
          await settleActionSpace(page)
          await assertBlockedAction(page, assert, { key, expected })
          // The primary execution action still fits at 320px. Stress a narrower pane for its menu path.
          await page.setViewportSize({ width: key === 'production-exception-execute' ? 230 : 320, height: 900 })
          await settleActionSpace(page)
          await assertBlockedAction(page, assert, { key, expected, overflow: true })
        }
      },
    })),
    {
      name: 'business-action-catalog-desktop',
      path: businessModuleDefinitions[0].path,
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const results = []
        for (const [index, entry] of businessModuleDefinitions.entries()) {
          if (index) await gotoScenarioPath(page, entry.path)
          const bar = page.locator('.erp-business-selection-action-bar').first()
          await bar.waitFor({ state: 'attached', timeout: 10000 })
          await page.locator('.ant-table-tbody .ant-table-row:visible, .ant-empty:visible').first().waitFor({ timeout: 10000 })
          await settleActionSpace(page)
          const controls = page.locator('.ant-table-tbody .ant-table-row:visible input:is([type="radio"], [type="checkbox"]):enabled')
          const rows = Math.min(await controls.count(), 2)
          const result = { page: entry.key, rows, states: [] }
          const read = async () => {
            await settleActionSpace(page)
            await assertRecordActionIcons(page, assert, entry.key)
            return bar.evaluate((node) => ({
              height: node.getBoundingClientRect().height,
              buttons: [...node.querySelectorAll('.erp-business-selection-action-bar__compact-visible button, .erp-business-selection-action-bar__compact-more'), ...document.querySelectorAll('.erp-business-selection-action-menu button')].map((button) => ({
                name: button.textContent.trim(),
                icon: button.querySelector('.ant-btn-icon svg')?.dataset.icon,
                action: button.dataset.businessActionKey || button.getAttribute('aria-label') || button.textContent.trim(),
                group: button.closest('[data-action-category]')?.dataset.actionCategory,
                menu: Boolean(button.closest('.erp-business-selection-action-menu')),
              })),
              count: node.querySelector('.erp-record-action-summary')?.innerText,
            }))
          }
          if (rows) {
            await bar.locator('.erp-record-action-summary').waitFor({ timeout: 5000 })
            const baseline = await read()
            assert.ok(baseline.height > 0 && baseline.height <= 76, JSON.stringify({ page: entry.key, baseline }))
            assert.ok(baseline.buttons.length > 0 && baseline.count, entry.key)
            assertInlineLimits(assert, baseline.buttons, entry.key)
            result.states.push(baseline)
            for (let row = 0; row < rows; row++) {
              const control = controls.nth(row)
              if (row && await control.getAttribute('type') === 'checkbox') await controls.first().uncheck()
              await control.check({ timeout: 5000 })
              await bar.locator('[data-business-action-key="clear-selection"]').waitFor({ timeout: 5000 })
              const selected = await read()
              assert.deepEqual(selected.buttons, baseline.buttons, entry.key)
              assertInlineLimits(assert, selected.buttons, entry.key)
              assert.ok(selected.height <= 76 && Math.abs(selected.height - baseline.height) <= 2, JSON.stringify({ page: entry.key, baseline, selected }))
              result.states.push(selected)
            }
          }
          results.push(result)
          await fs.writeFile(path.join(outputDir, 'business-action-catalog.json'), JSON.stringify(results, null, 2))
        }
        assert.equal(results.length, businessModuleDefinitions.length)
      },
    },
    {
      name: 'business-action-inspection-guide',
      path: QUALITY_INSPECTION_PATH,
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => installActionStabilityRpcRows(page, { includeSales: false, includeQuality: true }),
      verify: async (page) => {
        await waitForBusinessPage(page, '质量检验')
        const bar = page.locator('.erp-business-module-current-action:visible').first()
        let baseline
        for (const status of ['SUBMITTED', 'PASSED', 'CANCELLED']) {
          await selectBusinessRow(page, `QI-ACTION-${status}`)
          await settleActionSpace(page)
          const current = await captureActionLayout(page)
          if (!baseline) baseline = current
          assertStableDesktopLayout(assert, baseline, current, status)
          assert.ok((await bar.boundingBox()).height <= 76)
          await bar.screenshot({ path: path.join(outputDir, `inspection-${status}.png`) })
          const pass = bar.locator('[data-business-action-key="pass"]')
          assert.equal(await pass.isEnabled(), status === 'SUBMITTED')
          const quality = await assertActionSpace(page, assert, '质检宽屏')
          assert.deepEqual(quality.overflow, ['quality-disposition'])
          assert.ok(quality.inline.includes('quality-correction'))
          assert.equal(quality.inline.length, 8)
          if (status !== 'PASSED') continue
          const anchor = pass.locator('..')
          const reason = await anchor.getAttribute('aria-label')
          assert.ok(reason)
          assert.match(reason, /已完成判定/u)
          await anchor.click()
          const explanation = page.getByRole('tooltip').filter({ hasText: reason })
          await explanation.waitFor({ timeout: 3000 })
          await page.mouse.move(0, 0)
          await bar.getByRole('button', { name: /操作说明/u }).focus()
          await anchor.focus()
          await explanation.waitFor({ timeout: 3000 })
          await page.keyboard.press('Enter')
          assert.equal(await page.getByRole('dialog').count(), 0)
          const guide = bar.getByRole('button', { name: /操作说明/u })
          await guide.focus()
          await explanation.waitFor({ state: 'hidden', timeout: 3000 })
          await guide.click()
          const list = page.locator('.erp-record-action-guide:visible')
          await list.waitFor({ timeout: 3000 })
          await waitForFiniteAnimations(page)
          assert.ok((await list.innerText()).includes(reason))
          const items = list.locator('.erp-record-action-guide__item')
          assert.equal(await items.count(), 9)
          assert.ok((await guide.innerText()).includes('4/9'))
          assert.equal(await list.getByText('不合格处置', { exact: true }).count(), 1)
          await list.screenshot({ path: path.join(outputDir, 'inspection-reasons.png') })
          await page.screenshot({ path: path.join(outputDir, 'inspection-guide-4k.png') })
          await guide.click()
        }
        await page.setViewportSize({ width: 390, height: 844 })
        await settleActionSpace(page)
        const summary = bar.getByRole('button', { name: /操作说明/u })
        await summary.click()
        const narrowItems = page.locator('.erp-record-action-guide:visible .erp-record-action-guide__item')
        await narrowItems.first().waitFor({ timeout: 5000 })
        assert.equal(await narrowItems.count(), 9)
        await summary.click()
        await openActionMenu(page)
        const disabled = page.locator('.erp-business-selection-action-menu:visible .erp-business-action-tooltip-anchor[aria-disabled="true"]').first()
        const reason = await disabled.getAttribute('aria-label')
        assert.ok(reason)
        await disabled.focus()
        await page.getByRole('tooltip').filter({ hasText: reason }).waitFor({ timeout: 3000 })
        await closeActionMenu(page)
      },
    },
    ...['light', 'dark'].map((themeMode) => ({
      name: `business-action-inline-groups-sales-${themeMode}`,
      themeMode,
      path: SALES_ORDER_PATH,
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page)
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '销售订单')
        await selectBusinessRow(page, 'SO-ACTION-ACTIVE')
        const bar = page.locator('.erp-business-selection-action-bar__record-actions').first()
        const groups = bar.locator('.erp-business-selection-action-bar__group')
        await settleActionSpace(page)
        assert.deepEqual(await groups.locator('.erp-business-selection-action-bar__group-heading').allTextContents(), ['任务协作', '业务办理', '查看与关联', '单据处理'])
        assert.equal(await groups.filter({ has: page.locator('[data-business-action-key="reserve-stock"]') }).getAttribute('data-business-action-group'), 'business')
        assert.equal(await groups.filter({ has: page.locator('[data-business-action-key="view-details"]') }).getAttribute('data-business-action-group'), 'query')
        const wide = await assertActionSpace(page, assert, '销售分类1920')
        assert.equal(wide.inline.length, 10)
        assert.deepEqual(wide.overflow, ['engineering-material', 'lifecycle-cancel'])
        assert.equal(await bar.locator('.erp-business-selection-action-bar__compact-more').getAttribute('aria-label'), '更多操作，共 2 项')
        await page.screenshot({ path: path.join(outputDir, `sales-action-visible-groups-${themeMode}-4k.png`), fullPage: false })
        await page.locator('.erp-business-module-current-action:visible').screenshot({ path: path.join(outputDir, `sales-action-visible-groups-${themeMode}-detail.png`) })
        await openActionMenu(page)
        const menu = page.locator('.erp-business-selection-action-menu:visible')
        await assertRecordActionIcons(page, assert, '销售订单展开更多操作')
        assert.deepEqual(await menu.locator('.erp-business-selection-action-menu__heading').allTextContents(), ['业务办理', '单据处理'])
        await page.screenshot({ path: path.join(outputDir, `sales-action-more-${themeMode}-4k.png`) })
        await closeActionMenu(page)
        const expected = [...wide.inline, ...wide.overflow].sort()
        for (const width of [1440, 1280, 991, 768, 390, 320, 1920]) {
          await page.setViewportSize({ width, height: 1080 })
          const current = await assertActionSpace(page, assert, `销售分类${width}`)
          assert.ok(current.inline.every((key) => wide.inline.includes(key)), '缩窄时不补入已超限的动作')
          assert.deepEqual([...current.inline, ...current.overflow].sort(), expected, '分类与收纳不丢失操作')
          const geometry = await groups.evaluateAll((nodes) => nodes.map((node) => {
            const caption = node.querySelector('.erp-business-selection-action-bar__group-heading')
            const body = node.querySelector('.erp-business-selection-action-bar__group-actions')
            const rect = node.getBoundingClientRect()
            return { label: caption?.textContent, headingBottom: caption?.getBoundingClientRect().bottom, bodyTop: body.getBoundingClientRect().top, left: rect.left, right: rect.right, captionWidth: caption?.scrollWidth, groupWidth: rect.width }
          }))
          assert.ok(geometry.every((group) => group.headingBottom <= group.bodyTop && group.captionWidth <= group.groupWidth + 1), `分类标题与按钮不重叠或裁切: ${JSON.stringify(geometry)}`)
          await assertNoHorizontalOverflow(page, `销售分类${width}`)
        }
      },
    })),
    {
      name: 'business-action-space-shipments-wide-narrow',
      path: SHIPMENT_PATH,
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page, { includeSales: false, includeShipments: true })
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '成品出货')
        await assertUnselectedActions(page, assert)
        for (const suffix of ['DRAFT', 'DRAFT-APPROVED', 'SHIPPED', 'CANCELLED']) {
          await page.setViewportSize({ width: 1920, height: 1080 })
          await selectBusinessRow(page, `SHIP-ACTION-${suffix}`)
          const wide = await assertActionSpace(page, assert, `出货${suffix}-1920`)
          await assertDesktopActionState(page, assert, 'shipment-edit', {
            visible: true,
            disabled: suffix !== 'DRAFT',
            reason: suffix === 'DRAFT-APPROVED' ? /财务放行/u : undefined,
          })
          assert.equal(wide.more, true)
          assert.ok(wide.inline.includes('related-tasks'))
          assert.deepEqual(wide.overflow, ['shipment-release', 'shipment-invoice'])
          const expected = [...wide.inline, ...wide.overflow].sort()
          if (wide.inline.includes('shipment-cancel')) assert.equal(wide.inline.at(-1), 'shipment-reverse', '危险动作排在末尾')
          if (suffix === 'SHIPPED') await page.screenshot({ path: path.join(outputDir, 'business-action-space-shipments-4k.png'), fullPage: false })
          for (const width of [1440, 1280, 1100, 1024, 992, 991, 768, 390, 320, 1920]) {
            await page.setViewportSize({ width, height: 1080 })
            const current = await assertActionSpace(page, assert, `出货${suffix}-${width}`)
            assert.deepEqual([...current.inline, ...current.overflow].sort(), expected, '缩放只调整位置，不遗漏或新增动作')
            if (current.more && suffix === 'DRAFT' && width >= 768) {
              const directBusinessActions = current.inline.filter((key) => key !== 'related-tasks')
              assert.ok(directBusinessActions.some((key) => ['shipment-release', 'shipment-ship'].includes(key)) || directBusinessActions.length === 0, '保留任务协作后，剩余空间优先分配当前办理动作')
            }
            await assertNoHorizontalOverflow(page, `出货${suffix}-${width}`)
          }
          if (suffix === 'CANCELLED') {
            for (const key of ['shipment-edit', 'shipment-ship', 'shipment-cancel', 'shipment-reverse']) {
              await assertDesktopActionState(page, assert, key, { visible: true, disabled: true })
            }
          }
        }
        await selectBusinessRow(page, 'SHIP-ACTION-DRAFT-APPROVED')
        const canceledRequests = []
        page.on('request', (request) => {
          if (request.method() === 'POST' && request.url().endsWith('/rpc/operational_fact') && request.postDataJSON()?.method === 'cancel_shipment') canceledRequests.push(request)
        })
        await page.locator('[data-business-action-key="shipment-cancel"]:visible').click()
        const confirmation = page.locator('.ant-popconfirm:visible')
        await confirmation.waitFor({ state: 'visible' })
        await page.setViewportSize({ width: 320, height: 900 })
        await settleActionSpace(page)
        assert.equal(await confirmation.count(), 1, '缩窄后确认浮层保留，不迁移触发按钮')
        await confirmation.getByRole('button', { name: '取消', exact: true }).click()
        await confirmation.waitFor({ state: 'hidden' })
        await assertActionSpace(page, assert, '出货确认取消后重新适配320')
        assert.equal(canceledRequests.length, 0, '取消确认不发出业务写入')
        await page.getByRole('button', { name: '清空已选', exact: true }).click()
        await assertUnselectedActions(page, assert)
        await page.setViewportSize({ width: 1920, height: 1080 })
      },
    },
    {
      name: 'business-action-space-shipments-readonly',
      path: SHIPMENT_PATH,
      auth: 'admin',
      adminProfile: {
        username: 'style-l1-shipment-readonly',
        is_super_admin: false,
        roles: [{ role_key: 'warehouse', name: '仓库' }],
        permissions: ['erp.workbench.read', 'shipment.read', 'sales_order.read'],
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: ['shipment.read', 'sales_order.read'],
      },
      viewport: { width: 1280, height: 900 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page, { includeSales: false, includeShipments: true })
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '成品出货')
        for (const suffix of ['DRAFT', 'SHIPPED', 'CANCELLED']) {
          await selectBusinessRow(page, `SHIP-ACTION-${suffix}`)
          for (const width of [1280, 768, 390, 320, 1280]) {
            await page.setViewportSize({ width, height: 900 })
            const metrics = await assertActionSpace(page, assert, `出货只读${suffix}-${width}`)
            assert.equal(metrics.more, false, '少量只读按钮放得下时不出现更多操作')
            assert.deepEqual(metrics.inline, ['shipment-details', 'related-records'])
            assert.equal(await page.locator('.erp-business-selection-action-bar__compact-visible .erp-business-selection-action-bar__group-heading').count(), 0, '只有一个类别时不重复增加分类标题')
            await assertNoHorizontalOverflow(page, `出货只读${suffix}-${width}`)
          }
        }
      },
    },
    {
      name: 'purchase-order-batch-print-selection-desktop',
      path: PURCHASE_ORDER_PATH,
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page, {
          includeSales: false,
          includePurchase: true,
        })
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '采购订单')
        const selectableRows = page.locator(
          '.ant-table-tbody .ant-table-row input[type="checkbox"]:not(:disabled)'
        )
        const selectedCount = await selectableRows.count()
        assert.ok(selectedCount > 1)
        assert.equal(
          await page
            .locator('[data-business-action-key="select-page-for-print"]')
            .count(),
          0
        )
        for (let index = 0; index < selectedCount; index += 1) {
          await selectableRows.nth(index).check()
        }
        await page
          .getByText(`已选择 ${selectedCount} 张采购订单`, { exact: true })
          .waitFor({ state: 'visible' })
        assert.equal(
          await page
            .locator(
              '.ant-table-tbody .ant-table-row input[type="checkbox"]:checked'
            )
            .count(),
          selectedCount
        )
        let printButton = page.locator(
          '.erp-business-module-current-action [data-business-action-key="print-contract"]:visible'
        )
        const printActionInMenu = (await printButton.count()) === 0
        if (printActionInMenu) await openActionMenu(page)
        printButton = page.locator(
          '.erp-business-module-current-action [data-business-action-key="print-contract"]:visible, .erp-business-selection-action-menu [data-business-action-key="print-contract"]:visible'
        )
        assert.equal(await printButton.count(), 1)
        assert.equal(await printButton.isEnabled(), true)
        assert.match(await printButton.textContent(), /^打印合同$/u)
        if (printActionInMenu) await closeActionMenu(page)
        await assertDesktopActionState(page, assert, 'purchase-details', {
          visible: true,
          disabled: true,
        })
        await page.screenshot({
          path: path.join(
            outputDir,
            'purchase-order-batch-print-selection-desktop.png'
          ),
          fullPage: true,
        })
        await assertNoHorizontalOverflow(
          page,
          'purchase-order-batch-print-selection-desktop'
        )
      },
    },
    {
      name: 'engineering-summary-purchase-batch-print',
      path: `${SALES_ORDER_PATH}?sales_order_id=1103&material_request_id=5`,
      auth: 'admin',
      ...financeIdentity,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page, { includePurchase: true })
        const orders = Array.from({ length: 21 }, (_, index) => ({
          ...createPurchaseOrderRows().find((order) => order.id === 1202),
          id: 1400 + index,
          supplier_id: 1400 + index,
          purchase_order_no: `PO-SUMMARY-${index + 1}`,
          currency: 'CNY',
          item_count: 1,
        }))
        await page.route('**/rpc/sales_order', async (route) => {
          const { id, method } = route.request().postDataJSON()
          if (method !== 'get_engineering_material_request')
            { return route.fallback() }
          return fulfillRpc(route, id, {
            id: 5,
            sales_order_id: 1103,
            order_no: 'SO-ACTION-ACTIVE',
            order_status: 'active',
            status: 'APPROVED',
            version: 3,
            issues: [],
            sources: [],
            items: [],
            purchase_orders: orders.map((order) => ({
              id: order.id,
              purchase_order_no: order.purchase_order_no,
              supplier_id: order.supplier_id,
            })),
          })
        })
        await page.route('**/rpc/purchase_order', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method === 'get_purchase_order') {
            return fulfillRpc(route, id, {
              purchase_order: orders.find(
                (order) => order.id === Number(params.id)
              ),
            })
          }
          if (method === 'list_purchase_order_items') {
            return fulfillRpc(
              route,
              id,
              rpcPage(
                [
                  {
                    id: Number(params.purchase_order_id),
                    purchase_order_id: Number(params.purchase_order_id),
                    line_no: 1,
                    display_order: 1,
                    material_id: 1,
                    unit_id: 1,
                    material_name_snapshot: '模拟缺价材料',
                    purchased_quantity: '20',
                    unit_price: null,
                    amount: null,
                    line_status: 'open',
                  },
                ],
                'purchase_order_items',
                params
              )
            )
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        const button = page.getByRole('button', {
          name: '打印本次采购合同',
          exact: true,
        })
        await button.waitFor({ state: 'visible' })
        await installAdminRpcMocks(page.context(), {
          baseURL: new URL(page.url()).origin,
          adminProfileOverride: financeIdentity.adminProfile,
          effectiveSessionOverride: financeIdentity.effectiveSession,
        })
        const popupPromise = page.waitForEvent('popup')
        await button.click()
        const popup = await popupPromise
        try {
          await popup
            .getByText('共 21 份，已选 21 份', { exact: true })
            .waitFor({ state: 'visible', timeout: 15_000 })
          assert.equal(
            await popup
              .getByRole('checkbox', { name: /^选择合同 PO-SUMMARY-/u })
              .count(),
            21
          )
          assert.equal(
            await popup
              .locator('.erp-material-contract-batch__document')
              .count(),
            20
          )
          const checkedContracts = []
          const verifyBlankPrice = async (number) => {
            const orderNo = `PO-SUMMARY-${number}`
            const document = popup.locator(`[data-purchase-order-no="${orderNo}"]`)
            assert.equal(await document.count(), 1)
            assert.equal(await document.getAttribute('data-purchase-order-id'), String(1399 + number))
            const row = document.locator('tr[data-print-blank-row]').filter({ hasText: '模拟缺价材料' })
            assert.equal(await row.count(), 1)
            const value = async (key) => (await row.locator(`[data-print-blank-field="${key}"]`).innerText()).trim()
            const fields = { orderNo, contractNo: await value('contractNo'), quantity: await value('quantity'), unitPrice: await value('unitPrice'), amount: await value('amount') }
            assert.equal(fields.contractNo, orderNo)
            assert.equal(fields.quantity, '20')
            assert.equal(fields.unitPrice, '', '未知单价必须保持留白，不能被样例或零补齐')
            assert.equal(fields.amount, '', '未知行金额必须保持留白')
            assert.equal((await document.locator('.erp-contract-table__total-value').nth(1).innerText()).trim(), '')
            assert.equal(await document.locator('[data-print-blank-notice]').count(), 0, '留白提示不得进入纸面')
            checkedContracts.push(fields)
          }
          await popup.locator('[data-print-blank-notice]').waitFor({ state: 'visible' })
          for (let number = 1; number <= 20; number++) await verifyBlankPrice(number)
          await chooseSelectOption(popup
            .getByRole('combobox', { name: '输出批次', exact: true }), '1')
          await popup
            .locator('[data-purchase-order-no="PO-SUMMARY-21"]')
            .waitFor({ state: 'visible' })
          assert.equal(await popup.locator('.erp-material-contract-batch__document').count(), 1)
          await verifyBlankPrice(21)
          assert.equal(new Set(checkedContracts.map((contract) => contract.orderNo)).size, 21)
          await fs.writeFile(path.join(outputDir, 'engineering-summary-purchase-batch-print-values.json'), `${JSON.stringify({ selectedContracts: 21, batches: [20, 1], checkedContracts }, null, 2)}\n`)
          await assertNoHorizontalOverflow(
            popup,
            'engineering-summary-purchase-batch-print'
          )
          await popup.screenshot({
            path: path.join(
              outputDir,
              'engineering-summary-purchase-batch-print.png'
            ),
            fullPage: true,
          })
          assert.match(page.url(), /material_request_id=5/u)
        } finally {
          await popup.close()
        }
      },
    },
    {
      name: 'finance-purchase-order-read-and-print-desktop',
      path: `${SALES_ORDER_PATH}?sales_order_id=1103&material_request_id=5`,
      auth: 'admin',
      ...financeIdentity,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page, { includePurchase: true })
        await page.route('**/rpc/sales_order', async (route) => {
          const { id, method } = route.request().postDataJSON()
          if (method !== 'get_engineering_material_request')
            { return route.fallback() }
          return fulfillRpc(route, id, {
            id: 5,
            sales_order_id: 1103,
            order_no: 'SO-ACTION-ACTIVE',
            order_status: 'active',
            status: 'APPROVED',
            version: 3,
            issues: [],
            sources: [],
            items: [],
            purchase_orders: [
              {
                id: 1202,
                purchase_order_no: 'PO-ACTION-APPROVED',
                supplier_id: 1,
              },
            ],
          })
        })
        await page.route('**/rpc/purchase_order', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          const approvedOrder = {
            ...createPurchaseOrderRows().find((order) => order.id === 1202),
            currency: 'CNY',
            item_count: 1,
          }
          if (method === 'list_purchase_orders') {
            return fulfillRpc(
              route,
              id,
              rpcPage([approvedOrder], 'purchase_orders', params)
            )
          }
          if (method === 'get_purchase_order' && Number(params.id) === 1202) {
            return fulfillRpc(route, id, { purchase_order: approvedOrder })
          }
          if (
            method !== 'list_purchase_order_items' ||
            Number(params.purchase_order_id) !== 1202
          )
            { return route.fallback() }
          return fulfillRpc(route, id, {
            purchase_order_items: [
              {
                id: 1,
                purchase_order_id: 1202,
                line_no: 1,
                display_order: 1,
                material_id: 1,
                material_code_snapshot: 'MAT-FINANCE-READ',
                material_name_snapshot: '核价短绒',
                unit_id: 1,
                purchased_quantity: '20',
                unit_price: '3.50',
                amount: '70.00',
                line_status: 'open',
              },
            ],
            total: 1,
            limit: Number(params.limit || 100),
            offset: 0,
          })
        })
      },
      verify: async (page) => {
        const requestDialog = page.getByRole('dialog')
        await requestDialog
          .getByRole('link', { name: 'PO-ACTION-APPROVED', exact: true })
          .click()
        await waitForBusinessPage(page, '采购订单')
        assert.equal(
          new URL(page.url()).searchParams.get('purchase_order_id'),
          '1202'
        )
        await page
          .locator('[data-business-action-key="purchase-details"]')
          .click()
        await page
          .locator('.erp-business-detail-items__items')
          .filter({ hasText: '核价短绒' })
          .first()
          .waitFor({ state: 'visible' })
        await page.getByRole('button', { name: '关闭', exact: true }).click()
        const printButton = page.locator(
          '[data-business-action-key="print-contract"]'
        )
        await printButton.waitFor({ state: 'visible' })
        assert.equal(await printButton.isEnabled(), true)
        assert.equal(
          await page
            .getByRole('button', { name: '新建采购订单', exact: true })
            .count(),
          0
        )
        for (const key of [
          'purchase-edit',
          'lifecycle-primary',
          'lifecycle-normal_close',
          'lifecycle-short_close',
          'lifecycle-cancel',
          'generate-inbound',
        ]) {
          await assertDesktopActionState(page, assert, key, { visible: false })
        }
        await installAdminRpcMocks(page.context(), {
          baseURL: new URL(page.url()).origin,
          adminProfileOverride: financeIdentity.adminProfile,
          effectiveSessionOverride: financeIdentity.effectiveSession,
        })
        const popupPromise = page.waitForEvent('popup')
        await printButton.click()
        const popup = await popupPromise
        try {
          await popup
            .getByText('模板内容', { exact: true })
            .waitFor({ state: 'visible', timeout: 15_000 })
          await popup
            .getByText('核价短绒', { exact: true })
            .waitFor({ state: 'visible' })
          assert.match(
            popup.url(),
            /print-workspace\/material-purchase-contract/u
          )
          await popup
            .getByRole('button', { name: '打印', exact: true })
            .waitFor({ state: 'visible' })
          await popup.screenshot({
            path: path.join(outputDir, 'finance-purchase-print-workspace.png'),
            fullPage: true,
          })
        } catch (error) {
          await popup.screenshot({
            path: path.join(outputDir, 'finance-purchase-print-failed.png'),
          })
          throw new Error(
            `${error.message}\n${await popup.locator('body').innerText()}`
          )
        } finally {
          await popup.close()
        }
        await screenshot(
          page,
          path,
          outputDir,
          'finance-purchase-order-read-and-print-desktop.png'
        )
        await assertNoHorizontalOverflow(
          page,
          'finance-purchase-order-read-and-print-desktop'
        )
      },
    },
    ...['light', 'dark'].map((themeMode) => ({
      name: `business-button-spacing-${themeMode}`,
      path: FINANCE_PAYMENT_PATH,
      auth: 'admin',
      themeMode,
      ...financeIdentity,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page, {
          includeSales: false,
          includeFinance: true,
        })
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '收付款')
        await assertERPThemeMode(page, {
          scenarioName: `button-spacing-${themeMode}`,
          expectedMode: themeMode,
          expectedEffectiveTheme: themeMode,
        })
        await selectBusinessRow(page, 'PAY-ACTION-DRAFT')
        for (const width of [1440, 1280, 1024, 992, 991, 768, 390, 320]) {
          await page.setViewportSize({ width, height: 900 })
          const compact = width < 992
          const actions = page
            .locator('.erp-business-selection-action-bar__record-actions')
            .first()
          await settleActionSpace(page)
          await actions.evaluate(async (element) => {
            await Promise.allSettled(
              element
                .getAnimations({ subtree: true })
                .map((animation) => animation.finished)
            )
          })
          const name = `button-spacing-${themeMode}-${width}`
          const metrics = await assertButtonSpacing(actions, name, {
            contentSized: !compact,
          })
          if (!compact) {
            assert(
              Math.max(...metrics.map((button) => button.height)) -
                Math.min(...metrics.map((button) => button.height)) <=
                1,
              `${name} 同一操作区的按钮高度应一致: ${JSON.stringify(metrics)}`
            )
          }
          assert(
            Math.max(...metrics.map((button) => button.top)) -
              Math.min(...metrics.map((button) => button.top)) <= 1,
            `${name} 直接动作和更多操作应保持一行: ${JSON.stringify(metrics)}`
          )
          if (compact) {
            assert(
              metrics.every((button) => button.height >= 44),
              `${name} 窄屏按钮应保留 44px 触控高度: ${JSON.stringify(metrics)}`
            )
          }
          if (await actions.locator('.erp-business-selection-action-bar__compact-more').isVisible()) {
            await openActionMenu(page)
            const actionMenu = page.locator(
              '.erp-business-selection-action-menu'
            )
            await actionMenu.waitFor({ state: 'visible' })
            await waitForFiniteAnimations(page)
            await assertButtonSpacing(actionMenu, `${name}-more`, { contentSized: false })
            await closeActionMenu(page)
            await actionMenu.waitFor({ state: 'hidden' })
            const restored = await assertButtonSpacing(
              actions,
              `${name}-restored`,
              { contentSized: !compact }
            )
            assert.deepEqual(
              restored.map((button) => button.text),
              metrics.map((button) => button.text),
              `${name} 关闭更多操作后应保留原按钮`
            )
          }
          await assertNoHorizontalOverflow(page, name)
          if (width === 1440 || width === 320) {
            await screenshot(page, path, outputDir, `${name}.png`)
          }
        }

        await page.setViewportSize({ width: 1440, height: 900 })
        await openBusinessTableTool(page, '列设置')
        const modal = page.getByRole('dialog', {
          name: /^列设置/u,
        })
        await modal.waitFor({ state: 'visible' })
        await waitForFiniteAnimations(page, { selector: '.ant-modal-root' })
        await assertButtonSpacing(
          modal.locator('.ant-modal-footer'),
          `button-spacing-${themeMode}-modal`
        )
        await modal.locator('.ant-modal-close').click()
        await modal.waitFor({ state: 'hidden' })

        await gotoScenarioPath(page, '/erp/finance/receivables', {
          waitUntil: 'domcontentloaded',
        })
        await waitForBusinessPage(page, '应收')
        await assertUnselectedActions(page, assert)
        await selectBusinessRow(page, 'AR-STYLE-L1')
        const shortActions = page
          .locator('.erp-business-selection-action-bar__record-actions')
          .first()
        await assertDesktopActionState(page, assert, 'finance-fact-confirm', {
          visible: true,
          disabled: true,
          reason: /只有财务草稿可以确认/u,
        })
        await assertRecordActionIcons(page, assert, '应收已过账')
        await assertButtonSpacing(
          shortActions,
          `button-spacing-${themeMode}-short`
        )
        await assertNoHorizontalOverflow(
          page,
          `button-spacing-${themeMode}-short`
        )
        await screenshot(
          page,
          path,
          outputDir,
          `button-spacing-${themeMode}-short.png`
        )
      },
    })),
    {
      name: 'business-action-stability-sales-five-states-desktop',
      path: SALES_ORDER_PATH,
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        const salesSubmitGate = new Promise((resolve) => {
          releaseSalesSubmit = resolve
        })
        await installActionStabilityRpcRows(page, {
          includeSales: true,
          salesSubmitGate,
        })
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '销售订单')
        const emptyLayout = await assertUnselectedActions(page, assert)
        let draftLayout = null
        for (const [status] of SALES_ORDER_STATUSES) {
          await selectBusinessRow(page, `SO-ACTION-${status.toUpperCase()}`)
          await assertDesktopActionState(page, assert, 'edit', {
            visible: true,
            disabled: status !== 'draft',
          })
          await assertDesktopActionState(page, assert, 'reserve-stock', {
            visible: true,
            disabled: status !== 'active',
          })
          await assertDesktopActionState(page, assert, 'lifecycle-primary', {
            visible: true,
            disabled: status !== 'draft',
          })
          await assertDesktopActionState(page, assert, 'lifecycle-cancel', {
            visible: true,
            disabled: !['draft', 'submitted', 'active'].includes(status),
          })
          await assertDesktopActionState(
            page,
            assert,
            'lifecycle-short_close',
            {
              visible: true,
              disabled: status !== 'active',
            }
          )
          const currentLayout = await captureActionLayout(page)
          assertStableDesktopLayout(assert, emptyLayout, currentLayout, `销售订单 ${status}`)
          if (status === 'draft') draftLayout = currentLayout
          await assertNoHorizontalOverflow(page, `销售订单 ${status}`)
          await screenshot(
            page,
            path,
            outputDir,
            `business-action-stability-sales-${status}-desktop.png`
          )
        }

        await selectBusinessRow(page, 'SO-ACTION-ACTIVE')
        if (await page.locator('[data-business-action-key="lifecycle-short_close"]:visible').count() === 0) await openActionMenu(page)
        await page
          .locator('.erp-business-module-current-action:visible, .erp-business-selection-action-menu:visible')
          .getByRole('button', { name: '提前关闭', exact: true })
          .click()
        await page.locator('.erp-business-selection-action-menu').waitFor({
          state: 'hidden',
        })
        const closeDialog = page.getByRole('dialog', {
          name: '确认提前关闭销售订单',
        })
        await closeDialog.waitFor({ state: 'visible', timeout: 5_000 })
        const closeReason = closeDialog.getByRole('textbox', {
          name: '业务原因',
        })
        assert.equal(await closeReason.getAttribute('maxlength'), '255')
        assert.equal(
          await closeReason.getAttribute('placeholder'),
          '请填写未履完即关闭的业务原因'
        )
        await closeDialog.getByRole('button', { name: '确认提前关闭' }).click()
        await page
          .getByText('请填写业务原因', { exact: true })
          .last()
          .waitFor({ state: 'visible', timeout: 5_000 })
        await closeDialog.waitFor({ state: 'visible', timeout: 5_000 })
        await closeReason.fill('客户缩减本批需求，未交数量不再继续履行')
        await screenshot(
          page,
          path,
          outputDir,
          'business-action-stability-sales-short-close-reason-desktop.png'
        )
        await page.setViewportSize({ width: 390, height: 844 })
        const closeDialogElement = await closeDialog.elementHandle()
        assert(closeDialogElement, '销售订单提前关闭弹窗节点应存在')
        await page.waitForFunction(
          (element) =>
            element
              .getAnimations({ subtree: true })
              .every(
                (animation) =>
                  !['pending', 'running'].includes(animation.playState)
              ),
          closeDialogElement,
          { timeout: 5_000 }
        )
        const narrowDialogMetrics = await closeDialog.evaluate(
          async (element) => {
            await new Promise((resolve) =>
              window.requestAnimationFrame(() =>
                window.requestAnimationFrame(resolve)
              )
            )
            const rect = element.getBoundingClientRect()
            const style = window.getComputedStyle(element)
            return {
              left: rect.left,
              right: rect.right,
              top: rect.top,
              bottom: rect.bottom,
              width: rect.width,
              height: rect.height,
              viewportWidth: window.innerWidth,
              viewportHeight: window.innerHeight,
              pageOverflow:
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth,
              computedWidth: style.width,
              computedMaxWidth: style.maxWidth,
              transform: style.transform,
              transition: style.transition,
            }
          }
        )
        assert(
          narrowDialogMetrics.left >= 0 &&
            narrowDialogMetrics.right <= narrowDialogMetrics.viewportWidth &&
            narrowDialogMetrics.top >= 0 &&
            narrowDialogMetrics.bottom <= narrowDialogMetrics.viewportHeight &&
            narrowDialogMetrics.pageOverflow <= 1,
          `销售订单提前关闭弹窗应完整留在窄屏视口内: ${JSON.stringify(
            narrowDialogMetrics
          )}`
        )
        await screenshot(
          page,
          path,
          outputDir,
          'business-action-stability-sales-short-close-reason-mobile.png'
        )
        await page
          .locator('.ant-modal-confirm-btns .ant-btn-default')
          .last()
          .click()
        await closeDialog.waitFor({ state: 'hidden', timeout: 5_000 })
        if (
          await page
            .locator('.erp-business-selection-action-menu:visible')
            .count()
        )
          { await closeActionMenu(page) }
        await page.setViewportSize({ width: 1440, height: 900 })

        await page
          .locator('.erp-business-module-current-action')
          .first()
          .locator('[data-business-action-key="clear-selection"]')
          .click()
        assertStableDesktopLayout(
          assert,
          emptyLayout,
          await captureActionLayout(page),
          '销售订单清空选择恢复'
        )
        await selectBusinessRow(page, 'SO-ACTION-DRAFT')
        const submitButton = page
          .locator('.erp-business-module-current-action')
          .first()
          .locator('[data-business-action-key="lifecycle-primary"]')
        await submitButton.click()
        await submitButton
          .locator('.ant-btn-loading-icon')
          .waitFor({ state: 'visible', timeout: 5_000 })
        const savingLayout = await captureActionLayout(page)
        assertStableDesktopLayout(
          assert,
          draftLayout,
          savingLayout,
          '销售订单保存中'
        )
        for (const key of ['lifecycle-primary', 'edit']) {
          await assertDesktopActionState(page, assert, key, {
            visible: true,
            disabled: true,
          })
        }
        assert(
          savingLayout.keys.includes('更多操作'),
          '保存中仍可查看辅助动作与原因'
        )
        await screenshot(
          page,
          path,
          outputDir,
          'business-action-stability-sales-saving-desktop.png'
        )
        releaseSalesSubmit()
        await page
          .getByText('销售订单已提交，已进入审批流程')
          .waitFor({ state: 'visible', timeout: 10_000 })
        await assertNoHorizontalOverflow(
          page,
          'business-action-stability-sales-five-states-desktop'
        )
      },
    },
    {
      name: 'business-action-stability-sales-no-capability-desktop',
      path: SALES_ORDER_PATH,
      auth: 'admin',
      adminProfile: {
        username: 'style-l1-sales-read-only',
        is_super_admin: false,
        roles: [{ role_key: 'sales', name: '业务' }],
        permissions: ['sales_order.read', 'sales_order_item.read'],
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: ['sales_order.read', 'sales_order_item.read'],
      },
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page)
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '销售订单')
        await selectBusinessRow(page, 'SO-ACTION-DRAFT')
        const actionBar = page
          .locator('.erp-business-module-current-action')
          .first()
        for (const key of [
          'edit',
          'reserve-stock',
          'lifecycle-primary',
          'lifecycle-normal_close',
          'lifecycle-short_close',
          'lifecycle-cancel',
        ]) {
          assert.equal(
            await actionBar
              .locator(`[data-business-action-key="${key}"]`)
              .count(),
            0,
            `只读账号不应看到 ${key} 能力入口`
          )
        }
        assert.equal(
          await actionBar
            .locator('[data-business-action-key="view-details"]')
            .count(),
          1,
          '只读账号仍应看到已授权的查看入口'
        )
        await assertBusinessToolbarSpacing(page, '销售只读账号')
        await assertNoHorizontalOverflow(
          page,
          'business-action-stability-sales-no-capability-desktop'
        )
      },
    },
    {
      name: 'business-action-quality-outsourcing-read-only-desktop',
      path: QUALITY_INSPECTION_PATH,
      auth: 'admin',
      adminProfile: {
        username: 'demo_boss',
        is_super_admin: false,
        roles: [{ role_key: 'boss', name: '老板 / 管理层' }],
        permissions: ['quality.inspection.read', 'outsourcing.fact.read', 'purchase.receipt.read'],
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: ['quality.inspection.read', 'outsourcing.fact.read', 'purchase.receipt.read'],
      },
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page, {
          includeSales: false,
          includeQuality: true,
        })
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '质量检验')
        const actionBar = page
          .locator('.erp-business-module-current-action')
          .first()
        const viewDisposition = actionBar.locator(
          '[data-business-action-key="outsourcing-disposition-view"]'
        )
        assert.equal(await viewDisposition.isDisabled(), true)
        assert.equal(
          await actionBar
            .locator('[data-business-action-key="quality-disposition"]')
            .count(),
          0,
          '委外只读权限不能显示不合格处置写入口'
        )

        await selectBusinessRow(page, 'QI-ACTION-DRAFT')
        assert.equal(
          await viewDisposition.isDisabled(),
          true,
          '来料质检保留委外处置查看入口并说明来源限制'
        )

        await selectBusinessRow(page, 'QI-ACTION-OUTSOURCING-REJECTED')
        await assertDesktopActionState(page, assert, 'outsourcing-disposition-view', { visible: true, disabled: false })
        assert.equal(
          await actionBar
            .getByRole('button', {
              name: '委外返厂',
            })
            .count(),
          0,
          '只读账号不能借查看权限获得委外写操作文案'
        )
        await actionBar.scrollIntoViewIfNeeded()
        await screenshot(
          page,
          path,
          outputDir,
          'business-action-quality-outsourcing-read-only-desktop.png'
        )
        await assertNoHorizontalOverflow(
          page,
          'business-action-quality-outsourcing-read-only-desktop'
        )
      },
    },
    {
      name: 'business-action-quality-outsourcing-source-recovery-desktop',
      path: QUALITY_INSPECTION_PATH,
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page, { includeSales: false })
        const sourceA = createQualityInspectionRows().find((row) => row.id === 1305)
        const sourceB = { ...sourceA, id: 1312, source_id: 702, inspection_no: 'QI-ACTION-OUTSOURCING-NEXT' }
        await page.route('**/rpc/quality', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'list_quality_worklist') return route.fallback()
          await fulfillRpc(route, id, rpcPage([sourceA, sourceB], 'quality_inspections', params))
        })
        let failed = false
        await page.route('**/rpc/operational_fact', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'list_outsourcing_return_dispositions') return route.fallback()
          if (params.quality_inspection_id === sourceB.id && !failed) {
            failed = true
            await route.fulfill({
              json: { jsonrpc: '2.0', id, result: { code: 50000, message: 'read failed' } },
            })
            return
          }
          await fulfillRpc(route, id, {
            outsourcing_return_dispositions: params.quality_inspection_id === sourceA.id
              ? [{
                  id: 9881,
                  disposition_no: 'OUT-DISP-SOURCE-A',
                  status: 'DRAFT',
                  disposition_type: 'RETURN_TO_VENDOR',
                  quantity: '1',
                  version: 1,
                }]
              : [],
          })
        })
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '质量检验')
        const action = page.locator('.erp-business-selection-action-menu:visible [data-business-action-key="quality-disposition"]')
        await selectBusinessRow(page, 'QI-ACTION-OUTSOURCING-REJECTED')
        await openActionMenu(page)
        await action.click()
        const dialog = page.getByRole('dialog')
        await dialog.getByText('OUT-DISP-SOURCE-A', { exact: true }).waitFor()
        assert.equal(await dialog.getByRole('button', { name: '确认执行' }).isEnabled(), true)
        await dialog.getByRole('button', { name: '关闭', exact: true }).click()
        await selectBusinessRow(page, 'QI-ACTION-OUTSOURCING-NEXT')
        await openActionMenu(page)
        await action.click()
        const retry = dialog.getByRole('button', { name: '重试读取' })
        await retry.waitFor()
        assert.equal(await dialog.getByText('OUT-DISP-SOURCE-A').count(), 0)
        assert.equal(await dialog.getByRole('button', { name: '确认执行' }).count(), 0)
        assert.equal(await dialog.getByRole('button', { name: '取消 / 冲正' }).count(), 0)
        assert.equal(await dialog.getByRole('button', { name: '生成处置草稿' }).isEnabled(), false)
        await retry.click()
        await retry.waitFor({ state: 'hidden' })
        await dialog.getByRole('button', { name: '生成处置草稿' }).and(dialog.locator(':enabled')).waitFor()
        assert.equal(await dialog.getByText('OUT-DISP-SOURCE-A').count(), 0)
      },
    },
    {
      name: 'business-action-stability-representative-pages-desktop',
      path: PURCHASE_ORDER_PATH,
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page, {
          includeSales: false,
          includePurchase: true,
          includeQuality: true,
          includeShipments: true,
        })
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '采购订单')
        await assertUnselectedActions(page, assert)
        for (const status of ['DRAFT', 'APPROVED', 'CLOSED']) {
          await selectBusinessRow(page, `PO-ACTION-${status}`)
          await assertDesktopActionState(page, assert, 'purchase-details', {
            visible: true,
            disabled: false,
          })
          await assertDesktopActionState(page, assert, 'purchase-edit', {
            visible: true,
            disabled: status !== 'DRAFT',
          })
          await assertDesktopActionState(page, assert, 'generate-inbound', {
            visible: true,
            disabled: status !== 'APPROVED',
          })
          await assertDesktopActionState(page, assert, 'lifecycle-primary', {
            visible: true,
            disabled: status !== 'DRAFT',
          })
          await assertDesktopActionState(page, assert, 'lifecycle-cancel', {
            visible: true,
            disabled: status === 'CLOSED',
          })
          await assertDesktopActionState(
            page,
            assert,
            'lifecycle-short_close',
            {
              visible: true,
              disabled: status !== 'APPROVED',
            }
          )
          await assertNoHorizontalOverflow(page, `采购订单 ${status}`)
        }
        await gotoScenarioPath(page, PURCHASE_RECEIPT_PATH)
        await page.getByRole('tab', { name: '采购收货', exact: true, selected: true }).waitFor()
        await assertUnselectedActions(page, assert)
        await selectBusinessRow(page, 'PR-STYLE-L1-DRAFT')
        await assertDesktopActionState(page, assert, 'post', {
          visible: true,
          disabled: false,
        })
        for (const key of ['create-return', 'create-adjustment'])
          { await assertDesktopActionState(page, assert, key, { visible: true, disabled: true }) }
        await selectBusinessRow(page, 'PR-STYLE-L1-CANCELLED')
        for (const key of [
          'create-return',
          'create-adjustment',
          'create-payable',
          'post',
          'cancel',
        ])
          { await assertDesktopActionState(page, assert, key, { visible: true, disabled: true }) }
        await gotoScenarioPath(page, QUALITY_INSPECTION_PATH)
        await waitForBusinessPage(page, '质量检验')
        await assertUnselectedActions(page, assert)
        for (const status of ['DRAFT', 'SUBMITTED', 'CANCELLED']) {
          await selectBusinessRow(page, `QI-ACTION-${status}`)
          await assertDesktopActionState(page, assert, 'submit', {
            visible: true,
            disabled: status !== 'DRAFT',
          })
          for (const key of ['pass', 'reject'])
            { await assertDesktopActionState(page, assert, key, {
              visible: true,
              disabled: status !== 'SUBMITTED',
            }) }
          await assertDesktopActionState(page, assert, 'quality-disposition', {
            visible: true, disabled: true,
          })
          await assertDesktopActionState(page, assert, 'cancel', {
            visible: true,
            disabled: status === 'CANCELLED',
          })
          if (status === 'SUBMITTED') {
            for (const width of [1440, 991, 768, 390, 320, 1440]) {
              await page.setViewportSize({ width, height: 900 })
              const metrics = await assertActionSpace(page, assert, `质检成对判定-${width}`)
              assert.equal(metrics.inline.includes('pass'), metrics.inline.includes('reject'), '合格与不合格始终成组显示或收纳')
              assert.equal([...metrics.inline, ...metrics.overflow].filter((key) => ['pass', 'reject'].includes(key)).length, 2, '判定动作完整可达')
              await assertNoHorizontalOverflow(page, `质检成对判定-${width}`)
            }
          }
          await assertNoHorizontalOverflow(page, `质检 ${status}`)
        }
        await selectBusinessRow(page, 'QI-ACTION-PRODUCTION-WIP')
        await assertDesktopActionState(page, assert, 'related-records', {
          visible: false,
        })
        await gotoScenarioPath(page, SHIPMENT_PATH)
        await waitForBusinessPage(page, '成品出货')
        await assertUnselectedActions(page, assert)
        await selectBusinessRow(page, 'SHIP-ACTION-CANCELLED')
        for (const key of [
          'shipment-edit',
          'shipment-quality',
          'shipment-release',
          'shipment-ship',
          'shipment-cancel',
          'shipment-receivable',
          'shipment-invoice',
        ])
          { await assertDesktopActionState(page, assert, key, { visible: true, disabled: true }) }
        await assertNoHorizontalOverflow(page, '取消出货')
        await screenshot(
          page,
          path,
          outputDir,
          'business-action-stability-representative-pages-desktop.png'
        )
      },
    },
    {
      name: 'business-action-stability-finance-payments-desktop',
      path: FINANCE_PAYMENT_PATH,
      auth: 'admin',
      ...financeIdentity,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page, {
          includeSales: false,
          includeFinance: true,
        })
        await page.route('**/rpc/customer_config', async (route) => {
          const {
            id,
            method,
            params = {},
          } = route.request().postDataJSON() || {}
          if (method !== 'get_finance_payment_approval_process') {
            await route.fallback()
            return
          }
          await fulfillRpc(route, id, {
            source_readback: createFinancePaymentRows().find(
              (row) => row.id === Number(params.finance_payment_id)
            ),
            process_context: null,
          })
        })
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '收付款')
        await assertUnselectedActions(page, assert)
        const states = {
          DRAFT: {
            allocation: true,
            approval: false,
            cancel: false,
            reverse: true,
          },
          APPROVED: { allocation: false, cancel: false, reverse: true },
          POSTED: { reverse: false },
          REVERSED: {},
          CANCELLED: {},
        }
        for (const [status, actions] of Object.entries(states)) {
          await selectBusinessRow(page, `PAY-ACTION-${status}`)
          for (const action of [
            'allocation',
            'approval',
            'cancel',
            'reverse',
          ]) {
            await assertDesktopActionState(page, assert, `payment-${action}`, {
              visible: true,
              disabled: actions[action] ?? true,
              reason: status === 'CANCELLED' ? /已取消/u : status === 'REVERSED' ? /已冲销/u
                : action === 'reverse' && status !== 'POSTED' ? /已入账/u : undefined,
            })
          }
          await assertDesktopActionState(page, assert, 'payment-details', {
            visible: true,
            disabled: false,
          })
          await assertNoHorizontalOverflow(page, `收付款 ${status}`)
        }
        await selectBusinessRow(page, 'PAY-ACTION-DRAFT')
        if (
          (await page
            .locator('[data-business-action-key="payment-cancel"]:visible')
            .count()) === 0
        ) {
          await openActionMenu(page)
        }
        await page
          .locator('[data-business-action-key="payment-cancel"]:visible')
          .click()
        const cancelDialog = page
          .getByRole('dialog')
          .filter({ hasText: '取消收款登记' })
          .last()
        await assertBusinessModalViewport(page, cancelDialog, {
          label: 'finance-cancel-compact',
          maxWidth: 480,
        })
        await page.screenshot({
          path: path.join(outputDir, 'finance-cancel-compact.png'),
          fullPage: true,
        })
        const reason = cancelDialog.getByRole('textbox')
        await reason.fill('模拟取消原因'.repeat(30))
        assert.ok(
          (await reason.boundingBox()).width > 350,
          '简短确认中的原因应占满可用正文宽度'
        )
        await page.setViewportSize({ width: 390, height: 600 })
        await assertBusinessModalViewport(page, cancelDialog, {
          label: 'finance-cancel-narrow',
          maxWidth: 480,
        })
        await page.screenshot({
          path: path.join(outputDir, 'finance-cancel-narrow.png'),
          fullPage: true,
        })
        await cancelDialog.getByRole('button', { name: /^返\s*回$/u }).click()
        await cancelDialog.waitFor({ state: 'hidden' })
        await page.setViewportSize({ width: 1440, height: 900 })
        await page
          .locator('[data-business-action-key="clear-selection"]')
          .click()
        await assertUnselectedActions(page, assert)
        await screenshot(
          page,
          path,
          outputDir,
          'business-action-stability-finance-none-desktop.png'
        )
      },
    },
    {
      name: 'business-action-stability-finance-superadmin-narrowed-desktop',
      path: FINANCE_PAYMENT_PATH,
      auth: 'admin',
      adminProfile: {
        id: 2,
        username: 'style-l1-superadmin-read-only',
        is_super_admin: true,
        roles: [],
        permissions: [],
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: ['finance.payment.read'],
      },
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page, {
          includeSales: false,
          includeFinance: true,
        })
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '收付款')
        await selectBusinessRow(page, 'PAY-ACTION-DRAFT')
        for (const key of [
          'payment-allocation',
          'payment-approval',
          'payment-cancel',
          'payment-reverse',
        ]) {
          await assertDesktopActionState(page, assert, key, {
            visible: false,
          })
        }
        await assertDesktopActionState(page, assert, 'payment-details', {
          visible: true,
          disabled: false,
        })
        await screenshot(
          page,
          path,
          outputDir,
          'business-action-stability-finance-superadmin-narrowed-desktop.png'
        )
        await assertNoHorizontalOverflow(
          page,
          'business-action-stability-finance-superadmin-narrowed-desktop'
        )
      },
    },
    {
      name: 'business-action-stability-warehouse-shipments-desktop',
      path: SHIPMENT_PATH,
      auth: 'admin',
      ...warehouseIdentity,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page, {
          includeSales: false,
          includeShipments: true,
        })
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '成品出货')
        await assertUnselectedActions(page, assert)
        for (const [suffix, visible, disabled] of [
          ['DRAFT', true, true],
          ['DRAFT-APPROVED', true, false],
          ['DRAFT-REJECTED', false],
          ['SHIPPED', false],
          ['CANCELLED', false],
        ]) {
          await selectBusinessRow(page, `SHIP-ACTION-${suffix}`)
          await assertDesktopActionState(page, assert, 'shipment-ship', {
            visible: warehouseIdentity.adminProfile.permissions.includes('shipment.ship'),
            disabled: !visible || disabled,
          })
          await assertDesktopActionState(page, assert, 'shipment-cancel', {
            visible: warehouseIdentity.adminProfile.permissions.includes('shipment.cancel'),
            disabled: !suffix.startsWith('DRAFT'),
          })
          await assertDesktopActionState(page, assert, 'shipment-release', {
            visible: warehouseIdentity.adminProfile.permissions.includes('shipment.create'),
            disabled: suffix !== 'DRAFT',
          })
          for (const key of [
            'shipment-receivable',
            'shipment-invoice',
            'shipment-quality',
          ]) {
            await assertDesktopActionState(page, assert, key, {
              visible: false,
            })
          }
          await assertBusinessToolbarSpacing(page, `仓库出货 ${suffix}`)
          await assertNoHorizontalOverflow(page, `仓库出货 ${suffix}`)
        }
        await screenshot(
          page,
          path,
          outputDir,
          'business-action-stability-warehouse-shipments-desktop.png'
        )
      },
    },
    {
      name: 'business-action-stability-production-exceptions-desktop',
      path: PRODUCTION_EXCEPTION_PATH,
      auth: 'admin',
      ...productionIdentity,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page, {
          includeSales: false,
          includeProductionExceptions: true,
        })
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '异常处理')
        await assertUnselectedActions(page, assert)
        const cases = {
          'SUBMITTED-SCRAP': {
            approval: true,
            withdraw: true,
            execute: true,
            reverse: true,
          },
          'APPROVED-SCRAP': { execute: false, reverse: true },
          'APPLIED-SCRAP': { reverse: false },
          'REVERSED-SCRAP': {},
          'SUBMITTED-OVER-ISSUE': { approval: false, withdraw: false },
          'APPROVED-OVER-ISSUE': { 'revoke-quota': false },
          'CANCELLED-SCRAP': {},
        }
        for (const [suffix, actions] of Object.entries(cases)) {
          await selectBusinessRow(page, `PEX-ACTION-${suffix}`)
          for (const action of [
            'approval',
            'withdraw',
            'execute',
            'reverse',
            'revoke-quota',
            'decide',
          ]) {
            await assertDesktopActionState(
              page,
              assert,
              `production-exception-${action}`,
              {
                visible: action !== 'decide',
                disabled: actions[action] ?? true,
                reason: suffix === 'REVERSED-SCRAP' ? /已冲正/u : suffix === 'CANCELLED-SCRAP' ? /取消/u
                  : suffix === 'APPLIED-SCRAP' && action === 'execute' ? /已执行/u
                    : suffix === 'APPROVED-OVER-ISSUE' && action === 'reverse' ? /超领/u : undefined,
              }
            )
          }
          await assertNoHorizontalOverflow(page, `生产异常 ${suffix}`)
        }
        await screenshot(
          page,
          path,
          outputDir,
          'business-action-stability-production-exceptions-desktop.png'
        )
      },
    },
    {
      name: 'business-action-stability-sales-mobile-dark',
      path: SALES_ORDER_PATH,
      auth: 'admin',
      themeMode: 'dark',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 390, height: 844 },
      beforeNavigate: async (page) => {
        await installActionStabilityRpcRows(page)
      },
      verify: async (page) => {
        await waitForBusinessPage(page, '销售订单')
        await assertERPThemeMode(page, {
          scenarioName: 'business-action-stability-sales-mobile-dark',
          expectedMode: 'dark',
          expectedEffectiveTheme: 'dark',
        })
        await assertUnselectedActions(page, assert)
        await selectBusinessRow(page, 'SO-ACTION-DRAFT')
        assert.ok((await captureMobileActionLayout(page)).visible.includes('lifecycle-primary'))
        await openActionMenu(page)
        const draftKeys = [
          ...(await captureMobileActionLayout(page)).visible,
          ...await captureActionMenuKeys(page),
        ]
        assert(draftKeys.includes('edit'))
        assert(draftKeys.includes('reserve-stock'))
        assert(draftKeys.includes('lifecycle-cancel'))
        assert.equal(
          await page.getByRole('button', { name: /其他状态操作/u }).count(),
          0
        )
        const reserve = page.locator(
          '[data-business-action-key="reserve-stock"]:visible'
        )
        assert.equal(await reserve.isDisabled(), true)
        await reserve.evaluate((button) => button.parentElement.focus())
        await page
          .getByRole('tooltip')
          .filter({ hasText: '销售订单生效后可预留库存' })
          .waitFor({ state: 'visible' })
        await closeActionMenu(page)
        await selectBusinessRow(page, 'SO-ACTION-ACTIVE')
        assert.ok((await captureMobileActionLayout(page)).visible.includes('related-tasks'), '任务协作在窄屏仍直接可见')
        await assertDesktopActionState(page, assert, 'lifecycle-normal_close', { visible: true, disabled: false })
        assert.equal(await page.locator('[data-business-action-key="lifecycle-normal_close"]').evaluate((button) => button.classList.contains('ant-btn-primary')), false, '正常关闭不使用填色主按钮')
        await assertDesktopActionState(page, assert, 'edit', { visible: true, disabled: true })
        await assertDesktopActionState(page, assert, 'reserve-stock', {
          visible: true,
          disabled: false,
        })
        await selectBusinessRow(page, 'SO-ACTION-CLOSED')
        for (const key of [
          'edit',
          'reserve-stock',
          'lifecycle-primary',
          'lifecycle-normal_close',
          'lifecycle-short_close',
          'lifecycle-cancel',
        ])
          { await assertDesktopActionState(page, assert, key, { visible: true, disabled: true }) }
        await assertDesktopActionState(page, assert, 'view-details', {
          visible: true,
          disabled: false,
        })
        await assertNoHorizontalOverflow(page, '终态销售订单手机暗色')
        await screenshot(
          page,
          path,
          outputDir,
          'business-action-stability-sales-mobile-dark.png'
        )
      },
    },
  ]
}
