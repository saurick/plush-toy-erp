#!/usr/bin/env node
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs/promises'
import path from 'node:path'
import { verifyCycleInventory } from './lib/production-cycle-map.mjs'
import { RpcErrorCode as CODE } from '../../web/src/common/consts/errorCodes.generated.js'
import { BUSINESS_ROUTE_PATHS as routes } from '../../web/src/erp/utils/masterDataOrderView.mjs'
import { workflowTaskActionInput } from '../../web/src/erp/utils/workflowTaskActionContract.mjs'
import { getWorkflowTaskActionMeta } from '../../web/src/erp/utils/workflowTaskActionPresentation.mjs'
import { workflowTaskBusinessContract } from '../../web/src/erp/utils/workflowTaskBusinessContract.mjs'
import { getBusinessDocumentTitle } from '../../web/src/erp/config/businessModules.mjs'
import { materialWarehouseOptions } from '../../web/src/erp/utils/warehouseClassification.mjs'
import { warehouseOptionFromRecord } from '../../web/src/erp/utils/referenceSelectOptions.mjs'
import {
  createTransactionClient,
  prepareTransactionProductionSource,
  prepareTransactionRoles,
} from './transaction-real-backend-fixture.mjs'
import {
  businessFormPage,
  captureFailure,
  clickRPC,
  closePage,
  login,
  modal,
  navigate,
  openDesktopTaskRow,
  pageAction,
  selectOption,
  selectRow,
  settleRPCPage,
} from './transaction-browser-ui.mjs'
import { openDesktopOutsourcingIssue, openProductionPostReview, selectProductionReferences } from './transaction-production-shipment-browser.mjs'

const require = createRequire(new URL('../../web/package.json', import.meta.url))
const { chromium } = require('playwright')
const { expect } = require('playwright/test')
const button = (page, name) => page.getByRole('button', { name, exact: true })
const field = (page, name) => page.getByLabel(name, { exact: true })
const date = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)

async function prepareCycle(client, options) {
  const configHash = await prepareTransactionRoles(client, options)
  const prefix = `SIM-E2E-${options.runID.toUpperCase()}`
  const master = (method, params) => client.rpc('admin', 'masterdata', method, params)
  const { units } = await master('list_units', { limit: 100 })
  const unit = (code) => units.find((item) => item.is_active && item.code === code).id
  const { warehouses } = await master('list_warehouses', { limit: 100 })
  const { customer } = await master('create_customer', { code: prefix + '-C', name: prefix + ' 模拟客户' })
  const { product } = await master('create_product', {
    code: prefix + '-BEAR',
    name: '模拟毛绒熊',
    default_unit_id: unit('EA'),
  })
  async function cloth(key, name, stock, code) {
    const { supplier } = await master('create_supplier', {
      code: prefix + '-' + key + '-S',
      name: prefix + ' ' + name + '供应商',
      default_payment_term_days: 30,
      default_payment_method: '银行转账',
    })
    const warehouse = materialWarehouseOptions(warehouses, { stock_category: stock }).find(
      (row) => row.code === 'SIM-E2E-RM-WH'
    )
    assert.ok(warehouse)
    const { material } = await master('create_material', {
      code: prefix + '-' + key,
      name,
      default_unit_id: unit(code),
      stock_category: stock,
      default_warehouse_id: warehouse.id,
      supplier_id: supplier.id,
    })
    return { material, supplier, warehouse }
  }
  const main = await cloth('MAIN', '裁片主布', 'MAIN', 'YD')
  // The ERP uses whole strips for fixed-length cuts. No conversion of yards into metres.
  const aux = await cloth('AUX', '手工辅布（每条一米）', 'AUXILIARY', 'STRIP')
  const source = await prepareTransactionProductionSource(client, options, {
    prefix,
    ...main,
    customer,
    productID: product.id,
    orderedQuantity: 100,
    productionQuantity: 100,
    extraWarehouseIDs: [aux.warehouse.id],
    extraRequirements: [
      {
        material_id: aux.material.id,
        unit_id: aux.material.default_unit_id,
        quantity: '1',
        loss_rate: '0.1',
        position: '手工辅布',
      },
    ],
  })
  const req = await client.rpc('engineering', 'sales_order', 'get_engineering_material_request', {
    sales_order_id: source.salesOrder.id,
  })
  assert.equal(req.status, 'APPROVED')
  assert.equal(req.purchase_orders.length, 2)
  for (const item of [main, aux]) {
    const rows = client.query(
      `SELECT json_agg(json_build_object('id',purchase_order_id,'qty',purchased_quantity)) FROM purchase_order_items WHERE purchase_order_id IN (${req.purchase_orders.map((row) => row.id).join(',')}) AND material_id=${item.material.id}`
    )
    assert.equal(rows.length, 1)
    assert.equal(Number(rows[0].qty), item === main ? 100 : 110)
    item.orderID = rows[0].id
  }
  return { ...source, main, aux, configHash }
}

async function run(input) {
  const options = {
    ...input,
    mobile: false,
    fourK: true,
    outputDir: path.join(input.outputDir, 'production-cycle'),
  }
  const client = createTransactionClient(options)
  const report = {
    simulatedOnly: true,
    runID: input.runID,
    status: 'running',
    flows: [],
    browserRPC: [],
    pageErrors: [],
    steps: [],
  }
  await fs.mkdir(options.outputDir, { recursive: true, mode: 0o700 })
  const save = () =>
    fs.writeFile(path.join(options.outputDir, 'report.json'), JSON.stringify(report, null, 2), { mode: 0o600 })
  let browser, page, source, order
  let activeRoute
  const sessions = new Map()
  async function open(role, url, id, checkbox = false) {
    activeRoute = undefined
    if (!sessions.has(role)) sessions.set(role, await login(browser, options, role, report))
    page = sessions.get(role).page
    page.setDefaultTimeout(9000)
    await navigate(page, new URL(url, options.baseURL).href)
    if (id && checkbox)
      await page.locator(`tr.ant-table-row[data-row-key="${id}"]:visible`).getByRole('checkbox').check()
    else if (id) await selectRow(page, id)
    return page
  }
  const raw = (key, id) => {
    assert.ok(['product_sku_id', 'subject_id', 'lot_id'].includes(key))
    assert.ok(Number.isSafeInteger(id) && id > 0)
    const value = key === 'subject_id' ? `${id} AND subject_type='MATERIAL'` : id
    return client.query(
      `SELECT json_build_object('balance',COALESCE((SELECT sum(quantity) FROM inventory_balances WHERE ${key}=${value}),0),'net',COALESCE((SELECT sum(direction*quantity) FROM inventory_txns WHERE ${key}=${value}),0),'entries',(SELECT count(*) FROM inventory_txns WHERE ${key}=${value}))`
    )
  }
  const balances = () => {
    const fg = raw('product_sku_id', source.salesItem.product_sku_id)
    const aux = raw('subject_id', source.aux.material.id)
    assert.equal(fg.net, fg.balance)
    assert.equal(aux.net, aux.balance)
    return { fg, aux }
  }
  async function record(role, label, rows, payload = {}, capture = true) {
    await settleRPCPage(page)
    const shot = capture ? `${String(report.steps.length + 1).padStart(2, '0')}-${role}.png` : null
    const screenshot = shot ? await page.screenshot({ path: path.join(options.outputDir, shot), fullPage: false }) : null
    const calls = report.browserRPC.slice(report.lastCall ?? 0)
    report.lastCall = report.browserRPC.length
    report.steps.push({
      role,
      label,
      rows,
      orderID: order?.id,
      sequence: report.steps.length + 1,
      operations: calls.filter(call => call.role === role && /^(confirm_production_rework_handover$|create_|pass_|submit_|update_|post_|release_|adjust_|complete_|execute_|reject_|start_|get_production_order_preparation$|list_inventory_balances$)/u.test(call.method)).map(({requestID,method,code})=>({requestID,method,code})),
      ...payload,
      ...balances(),
      shot,
      imageDigest:screenshot?createHash('sha256').update(screenshot).digest('hex'):null,
      requests: calls.map((x) => x.requestID),
    })
    await save()
  }
  const popup = (method, label) =>
    clickRPC(page, method, () => button(page.locator('.ant-popover:visible'), label).click())
  async function pass(inspection) {
    const p = await open(
      'quality',
      `${routes.qualityInspections}?quality_inspection_id=${inspection.id}`,
      inspection.id
    )
    const staged = inspection.inspection_type === 'PRODUCTION_STAGE'
    if (inspection.status === 'DRAFT') {
      await pageAction(p, '提交质检')
      await popup('submit_quality_inspection', '确认')
    }
    await pageAction(p, '判定合格')
    const form = staged ? await modal(p, '判定合格') : p.getByRole('dialog', { name: /^来料质检/u })
    if (staged) {
      await selectOption(p, field(form, '检查结果'), '符合')
      await selectOption(p, field(form, '检查范围'), '全检')
      await field(form, '实际情况').fill('模拟检验，各项符合要求')
      await button(form.getByRole('group', { name: '判定结果', exact: true }), '合格').click()
      await field(form, '检验日期').click()
      await p.locator(`.ant-picker-dropdown:visible td[title="${date()}"]`).click()
      await form.getByRole('radio', { name: '0%（未发现不良）', exact: true }).check()
    } else {
      assert.equal(inspection.inspection_type, 'INCOMING')
      assert.equal(inspection.source_type, 'PURCHASE_RECEIPT')
      await expect(form).toBeVisible()
      await button(form, '物料与规格 全检符合').click()
      await button(form, '数量核对 确认数量一致').click()
      await button(form, '外观与包装 全检符合').click()
    }
    await field(form, '判定备注').fill('模拟批次按单核对合格')
    const before = balances()
    const { quality_inspection: saved } = await clickRPC(p, 'pass_quality_inspection', () =>
      button(form, staged ? '确认合格' : '0% 未发现不良，确认合格').click()
    )
    assert.equal(saved.id, inspection.id)
    assert.equal(saved.status, 'PASSED')
    assert.deepEqual(balances(), before)
    await expect(form).toBeHidden()
    return saved
  }
  async function receive(item, suffix, qty) {
    const { orderID, warehouse, material } = item
    const p = await open('warehouse', routes.purchaseOrders, orderID, true)
    await pageAction(p, '登记到货')
    const form = await modal(p, '登记采购到货')
    const lotNo = source.prefix + '-' + suffix
    await field(form, '入库单号').fill(lotNo + '-IN')
    await selectOption(
      p,
      form.getByRole('combobox', { name: '第1条入库仓库', exact: true }),
      warehouseOptionFromRecord(warehouse).label
    )
    await form.getByRole('spinbutton', { name: '第1条实点数量', exact: true }).fill(String(qty))
    await form.getByRole('spinbutton', { name: '第1条标示数量', exact: true }).fill(String(qty))
    await form.getByRole('textbox', { name: '第1条批次号', exact: true }).fill(lotNo)
    const { purchase_receipt: receipt } = await clickRPC(p, 'create_purchase_receipt_from_purchase_order', () =>
      button(form, '保存到货并送检').click()
    )
    await expect(form).toBeHidden()
    const entry = receipt.items[0]
    assert.equal(entry.material_id, material.id)
    assert.equal(Number(entry.quantity), qty)
    await record('warehouse', '采购到货点数 ' + suffix, [6], {
      receiptID: receipt.id,
      qty,
      lotNo,
      lotID: entry.lot_id,
    })
    const {
      quality_inspections: [inspection],
    } = await client.rpc('quality', 'quality', 'list_quality_inspections', {
      purchase_receipt_id: receipt.id,
      limit: 10,
    })
    await pass(inspection)
    await record('quality', '来料检验 ' + suffix, [6], { inspectionID: inspection.id })
    await open('warehouse', '/erp/warehouse/inbound', receipt.id)
    await pageAction(page, '确认材料入库')
    await popup('post_purchase_receipt', '确认材料入库')
    assert.deepEqual(raw('lot_id', entry.lot_id), { balance: qty, net: qty, entries: 1 })
    await record('warehouse', '确认材料入库 ' + suffix, [6], { receiptID: receipt.id, qty })
    return { lotNo, lotID: entry.lot_id, receiptID: receipt.id, receiptNo: receipt.receipt_no, receiptLineID: entry.id, qty }
  }

  const orderURL = () => `${routes.productionOrders}?production_order_id=${order.id}`
  async function viewOrder(role) {
    await open(role, orderURL(), order.id)
    await pageAction(page, /^查看$/u)
    return businessFormPage(page, '查看生产订单')
  }
  async function release() {
    const p = await open('pmc', routes.productionOrders)
    await pageAction(p, /^新建生产订单$/u)
    const form = await businessFormPage(p, '新建生产订单')
    await field(form, '生产单号').fill(source.prefix + '-MO')
    await selectProductionReferences(p, form, source)
    await field(form, '计划数量').fill('100')
    await settleRPCPage(p)
    const created = await clickRPC(p, 'create_production_order', () => button(form, '创建草稿').click())
    order = created.production_order
    assert.equal(created.production_order_items[0].sales_order_item_id, source.salesItem.id)
    assert.equal(Number(created.production_order_items[0].planned_quantity), 100)
    assert.equal(order.status, 'DRAFT')
    await expect(form).toBeHidden()
    await selectRow(p, order.id)
    await pageAction(p, /^发布$/u)
    const dialog = await modal(p, '确认发布生产订单？')
    await record('pmc', '创建生产单并核对 100 只', [2], {
      orderNo: order.order_no,
      orderLineID: created.production_order_items[0].id,
    })
    const result = await clickRPC(p, 'release_production_order', () => button(dialog, '确认发布').click())
    assert.equal(result.production_order.id, order.id)
    assert.equal(result.production_order.status, 'RELEASED')
    await expect(dialog).toBeHidden()
    await record('pmc', '发布生产单', [1], { version: result.production_order.version })
    return result
  }
  async function preparation(gap, adjustment, expectedAvailable, expectedVersion) {
    const view = await viewOrder('pmc')
    const read = () =>
      page
        .waitForResponse(
          (res) =>
            res.url().includes('/rpc/') &&
            res.request().postDataJSON().method === 'get_production_order_preparation'
        )
        .then(async (res) => (await res.json()).result.data)
    const request = read()
    if (adjustment) {
      await button(view, '调整生产计划').click()
      const adjust = await modal(page, '调整生产计划')
      await field(adjust, '调整后的计划数量').fill(String(adjustment))
      await field(adjust, '调整原因').fill('模拟开工前核对销售计划和辅布缺口')
      const result = await clickRPC(page, 'adjust_production_order_plan', () =>
        button(adjust, '保存并重新核对').click()
      )
      assert.equal(result.production_order.id, order.id)
      assert.equal(Number(result.production_order_items[0].planned_quantity), adjustment)
    } else await button(view, '物料齐套').click()
    const restricted = await request
    assert.equal(restricted.production_order_id, order.id)
    assert.equal(restricted.inventory_scope, 'NONE')
    assert.equal(restricted.state, 'UNKNOWN')
    assert.equal(restricted.unknown_reason, 'INVENTORY_NOT_VISIBLE')
    assert.ok(
      restricted.items.every((item) => item.shortage_quantity === null && item.issuable_quantity === null)
    )
    const hidden = await modal(page, `物料齐套 · ${order.order_no}`)
    await expect(hidden.getByText('当前账号没有可核对的库存范围', { exact: true })).toBeVisible()
    await record(
      'pmc',
      adjustment ? '调整计划，库存交仓库核对' : '无库存读权，不能判断是否齐套',
      adjustment ? [7] : [3, 4],
      { scope: restricted.inventory_scope, version: restricted.order_version, plan: adjustment ?? 100 }
    )
    await button(hidden, '关闭').click()
    const warehouseView = await viewOrder('warehouse')
    const [data] = await Promise.all([read(), button(warehouseView, '物料齐套').click()])
    assert.equal(data.order_version, restricted.order_version)
    if (expectedVersion !== undefined) assert.equal(data.order_version, expectedVersion)
    assert.equal(data.inventory_scope, 'ASSIGNED')
    assert.equal(data.production_order_id, order.id)
    const aux = data.items.find((item) => item.material_id === source.aux.material.id)
    assert.equal(Number(aux.shortage_quantity), gap)
    assert.equal(Number(aux.planned_quantity), adjustment === 90 ? 99 : 110)
    assert.equal(data.state, gap ? 'SHORT' : 'ENOUGH')
    const dlg = await modal(page, `物料齐套 · ${order.order_no}`)
    await expect(dlg.getByText(gap ? '可见仓库有缺料' : '可见仓库库存够领', { exact: true })).toBeVisible()
    if (expectedAvailable !== undefined) {
      assert.equal(Number(aux.issuable_quantity), expectedAvailable)
      const cloth = dlg.getByRole('row').filter({ hasText: source.aux.material.code })
      await expect(cloth.getByRole('cell').nth(2)).toHaveText(String(gap))
      await expect(cloth.getByRole('cell').nth(4)).toHaveText(String(expectedAvailable))
    }
    await record('warehouse', adjustment ? '调整计划再查料' : '核对物料齐套', adjustment ? [7] : [3, 4], {
      version: data.order_version,
      gap,
      plan: adjustment ?? 100,
      available: Number(aux.issuable_quantity),
      need: Number(aux.planned_quantity),
    })
    await button(dlg, '关闭').click()
    return aux
  }

  function productionReadbackFromPG() {
    return client.query(`
      SELECT json_build_object(
        'order', json_build_object('id', o.id, 'number', o.order_no, 'status', o.status, 'version', o.version),
        'items', (SELECT json_agg(json_build_array(i.id, i.planned_quantity) ORDER BY i.id)
                  FROM production_order_items i WHERE i.production_order_id = o.id),
        'operations', (SELECT json_agg(json_build_array(p.id, p.production_order_item_id, p.operation_code) ORDER BY p.id)
                       FROM production_order_operations p WHERE p.production_order_id = o.id),
        'batches', (SELECT json_agg(json_build_array(b.id, b.production_order_item_id, b.production_order_operation_id,
                                                   b.batch_no, b.status, b.version, b.quantity) ORDER BY b.id)
                    FROM production_wip_batches b WHERE b.production_order_id = o.id))
      FROM production_orders o WHERE o.id = ${order.id}`)
  }
  function assertSameWip(data, pg) {
    const { production_order: result, production_order_operations: operations, production_wip_batches: batches } = data
    assert.deepEqual({ id: result.id, number: result.order_no, status: result.status, version: result.version }, pg.order)
    assert.deepEqual(operations.map(op => [op.id, op.production_order_item_id, op.operation_code]).sort((a, b) => a[0] - b[0]), pg.operations)
    assert.deepEqual(batches.map(batch => [
      batch.id, batch.production_order_item_id, batch.production_order_operation_id,
      batch.batch_no, batch.status, batch.version, Number(batch.quantity),
    ]).sort((a, b) => a[0] - b[0]), pg.batches)
    assert.ok(batches.length > 0, 'released production order must have an initial WIP batch')
  }
  async function mapReadback(refill, expected, pg) {
    const scene = '/__dev/flow-explorer?scene=production_to_inventory&stage=prepare'
    const openReadback = async (role) => {
      const p = await open(role, scene)
      const origin = p.url()
      await button(p, '单据核对').click()
      const panel = p.getByRole('dialog', { name: '单据核对', exact: true })
      await panel.getByRole('tab', { name: '生产齐套核对' }).click()
      await expect(panel).toBeVisible()
      await expect(p).toHaveURL(origin)
      await field(panel, '生产单号或 ID').fill(order.order_no)
      return panel
    }
    const panel = await openReadback('warehouse')
    await field(panel, '采购收货单号或 ID（选填）').fill(refill.receiptNo)

    const [wipResponse, data] = await Promise.all([
      page.waitForResponse(res => res.url().includes('/rpc/production_wip') &&
        res.request().postDataJSON()?.method === 'get_production_wip'),
      clickRPC(page, 'get_production_order_preparation', () => button(panel, '读取 ERP 记录').click()),
    ])
    assert.equal(data.production_order_id, order.id)
    assert.equal(data.order_version, pg.order.version)
    assert.equal(wipResponse.status(), 200)
    const { result: wipResult } = await wipResponse.json()
    assert.equal(wipResult.code, 0)
    assertSameWip(wipResult.data, pg)
    await expect(panel.getByRole('region', { name: '生产单', exact: true })).toContainText(`单据版本 ${pg.order.version}`)
    const wipSection = panel.getByRole('region', { name: '在制批次与工序' })
    for (const batch of wipResult.data.production_wip_batches) {
      const operation = wipResult.data.production_order_operations.find(row => row.id === batch.production_order_operation_id)
      await expect(wipSection.getByRole('row').filter({ hasText: batch.batch_no })).toContainText(operation.process_name_snapshot)
    }
    const cloth = data.items.find((item) => item.material_id === source.aux.material.id)
    assert.ok(cloth)
    const fields = ['planned_quantity', 'issued_quantity', 'remaining_quantity', 'issuable_quantity', 'shortage_quantity']
    assert.deepEqual(fields.map((key) => Number(cloth[key])), [110, 80, 30, 20, 10])
    assert.deepEqual(fields.map((key) => cloth[key]), fields.map((key) => expected[key]))
    const line = panel.getByRole('row').filter({ hasText: source.aux.material.code })
    await expect(line.getByRole('cell').nth(2)).toHaveText('20')
    await expect(line.getByRole('cell').nth(3)).toHaveText('10')
    const inbound = panel.getByRole('region', { name: '采购入库流水' })
    await expect(inbound).toContainText('手工辅布（每条一米） · 入库 20 条')
    await expect(inbound).toContainText(`收货行 #${refill.receiptLineID}`)
    const txnID = client.query(
      `SELECT to_json(id) FROM inventory_txns WHERE source_type='PURCHASE_RECEIPT' AND source_id=${refill.receiptID} AND source_line_id=${refill.receiptLineID} AND lot_id=${refill.lotID} AND txn_type='IN' AND quantity=20`
    )
    assert.ok(Number.isSafeInteger(txnID) && txnID > 0)
    await expect(inbound).toContainText(`流水 #${txnID}`)
    await expect(inbound).toContainText(`收货单 #${refill.receiptID}`)
    await expect(panel.locator('[href]')).toHaveCount(0)
    const refreshed = await clickRPC(page, 'get_production_order_preparation', () =>
      button(panel, '重新核对').click()
    )
    assert.equal(refreshed.production_order_id, order.id)
    assert.equal(refreshed.order_version, pg.order.version)
    const refreshedCloth = refreshed.items.find((item) => item.material_id === cloth.material_id)
    assert.deepEqual(fields.map((key) => refreshedCloth[key]), fields.map((key) => cloth[key]))
    await expect(inbound).toContainText(`流水 #${txnID}`)
    await expect(panel.getByRole('region', { name: '生产单', exact: true })).toContainText(order.order_no)
    await expect(panel.locator('[href]')).toHaveCount(0)
    // ERP 页面单独验权。工作台只在当前面板读回，不再提供跨页办理入口。
    const original = await page.context().newPage()
    try {
      await original.goto(new URL(orderURL(), options.baseURL).href)
      await expect(original.locator(`tr.ant-table-row[data-row-key="${order.id}"]:visible`)).toContainText(order.order_no)
    } finally {
      await original.close()
    }
    await record('warehouse', '从建模工作台核对同一张生产单和首批入库流水', [4, 6], {
      productionOrderID: order.id, purchaseOrderID: source.aux.orderID, materialID: cloth.material_id,
      unitID: cloth.unit_id, receiptID: refill.receiptID, receiptLineID: refill.receiptLineID,
      lotID: refill.lotID, txnID, available: Number(cloth.issuable_quantity), shortage: Number(cloth.shortage_quantity),
    })

    const target = new URL(routes.productionProgress, options.baseURL)
    target.search = new URLSearchParams({ display: 'process', source_type: 'PRODUCTION_ORDER', source_id: order.id })
    const progressPopup = await page.context().newPage()
    try {
      const [progressResponse] = await Promise.all([
        progressPopup.waitForResponse(res => res.url().includes('/rpc/production_wip') &&
          res.request().method() === 'POST' &&
          res.request().postDataJSON()?.params?.production_order_id === order.id &&
          res.request().postDataJSON()?.method === 'get_production_wip'),
        progressPopup.goto(target.href),
      ])
      await progressPopup.waitForURL(target.href)
      await expect(progressPopup.getByRole('region', { name: '生产执行' })).toBeVisible()
      assert.equal(progressResponse.status(), 200)
      const { result } = await progressResponse.json()
      assert.equal(result.code, 0)
      assertSameWip(result.data, pg)
      report.browserRPC.push({
        role: 'warehouse', surface: 'desktop', method: 'get_production_wip', code: result.code,
        http: progressResponse.status(), requestID: (await progressResponse.allHeaders())['x-request-id'],
      })
    } finally {
      await progressPopup.close()
    }
    await record('warehouse', '双权限打开同单工序进度', [1], { target: target.pathname + target.search, wipBatches: pg.batches.map(batch => batch[0]) })

    const restricted = await openReadback('pmc')
    const hidden = await clickRPC(page, 'get_production_order_preparation', () =>
      button(restricted, '读取 ERP 记录').click()
    )
    assert.equal(hidden.production_order_id, order.id)
    assert.equal(hidden.unknown_reason, 'INVENTORY_NOT_VISIBLE')
    const hiddenLine = restricted.getByRole('row').filter({ hasText: source.aux.material.code })
    await expect(hiddenLine.getByRole('cell').nth(2)).toHaveText('待核对')
    await expect(hiddenLine.getByRole('cell').nth(3)).toHaveText('待核对')
    await record('pmc', '流程图沿用 ERP 仓库读权', [4], { productionOrderID: order.id, scope: hidden.inventory_scope })

    const wipOnlyPanel = await openReadback('finance')
    const receivedWip = await clickRPC(page, 'get_production_wip', () => button(wipOnlyPanel, '读取 ERP 记录').click())
    assertSameWip(receivedWip, pg)
    await expect(wipOnlyPanel.locator('[href]')).toHaveCount(0)
    const denied = await page.context().newPage()
    try {
      await denied.goto(target.href)
      await denied.waitForURL(url => url.origin === target.origin && url.pathname.startsWith('/erp/') && url.pathname !== target.pathname)
      await expect(denied.getByRole('region', { name: '生产执行' })).toHaveCount(0)
      await record('finance', '仅在制读权可读批次，工序进度入口被拒', [1], { redirectedTo: new URL(denied.url()).pathname })
    } finally {
      await denied.close()
    }
  }
  async function reviseRemainder() {
    const before = balances()
    let view = await viewOrder('pmc')
    await button(view, '申请在制变更').click()
    const request = await modal(page, '申请在制变更')
    await field(request, '调整后的计划数量').fill('100')
    await field(request, '调整原因').fill('已领辅布八十条，恢复客户确认的计划数量')
    const submitted = await clickRPC(page, 'adjust_production_order_plan', () => button(request, '提交生产经理审批').click())
    const pending = submitted.production_order.plan_review
    assert.equal(Number(submitted.production_order_items[0].planned_quantity), 90)
    assert.equal(pending.decision, '')
    const line = pending.materials.find(row => row.material_id === source.aux.material.id)
    assert.deepEqual([line.ordered, line.issued, line.required, line.remaining].map(Number), [110, 80, 110, 30])
    assert.deepEqual(balances(), before)
    await expect(button(view, '撤回在制变更')).toBeVisible()
    await record('pmc', '按已领数量提交在制变更，原计划仍有效', [12], {
      reviewAction: 'submit', reviewVersion: pending.review_version, plan: 90, ordered: line.ordered, issued: line.issued, remaining: line.remaining,
    })
    view = await viewOrder('production')
    await button(view, '审批在制变更').click()
    const decision = await modal(page, '在制变更核对')
    await expect(decision).toContainText('待领 30')
    await field(decision, '办理意见').fill('原领料与采购单不变，只补齐待领余量')
    const approved = await clickRPC(page, 'adjust_production_order_plan', () => button(decision, '批准并复查齐套').click())
    assert.equal(Number(approved.production_order_items[0].planned_quantity), 100)
    const updated = approved.production_order.plan_review
    assert.equal(updated.decision, 'approve')
    assert.notEqual(updated.applicant_id, updated.decision_by)
    assert.equal(updated.review_version, pending.review_version)
    assert.equal(approved.production_order.version, pending.review_version + 1)
    assert.deepEqual(balances(), before)
    await modal(page, '物料齐套 · ' + order.order_no)
    await record('production', '生产经理批准余量调整，计划恢复到 100 只', [12], {
      reviewAction: 'approve', reviewVersion: updated.review_version, plan: 100, version: approved.production_order.version,
    })
    return approved.production_order.version
  }
  async function checkCommittedPlan() {
    const before = await state()
    const stock = balances()
    const view = await viewOrder('pmc')
    await button(view, '调整生产计划').click()
    const adjust = await modal(page, '调整生产计划')
    await field(adjust, '调整后的计划数量').fill('99')
    await field(adjust, '调整原因').fill('核对已分派的在制批不可直接改量')
    await clickRPC(
      page,
      'adjust_production_order_plan',
      () => button(adjust, '保存并重新核对').click(),
      CODE.BUSINESS_RULE_VIOLATION
    )
    await expect(page.getByText(/该生产行已有工序、外发或完工安排/u)).toBeVisible()
    await expect(field(adjust, '调整后的计划数量')).toHaveValue('99')
    assert.deepEqual(await state(), before)
    assert.deepEqual(balances(), stock)
    await record('pmc', '在制改量被拦截，已领和已做保持原状', [12], { attempt: 99, plan: 100 })
    await button(adjust, '取消').click()
  }
  async function delivery() {
    const id = source.aux.orderID
    const p = await open('purchase', routes.purchaseOrders, id, true)
    await pageAction(p, '维护交期')
    const dialog = p.getByRole('dialog').filter({ hasText: '维护交期' })
    const eta = date(1)
    await field(dialog, '第1行预计到货日期').click()
    await p.locator(`.ant-picker-dropdown:visible td[title="${eta}"]`).click()
    await clickRPC(p, 'update_purchase_order_delivery', () => button(dialog, '保存').click())
    await expect(dialog).toBeHidden()
    assert.equal(
      client.query(
        `SELECT to_json(expected_arrival_date::date) FROM purchase_order_items WHERE purchase_order_id=${id}`
      ),
      eta
    )
    await record('purchase', '维护采购行预计交期', [5], { orderID: order.id, purchaseOrderID: id, eta })
  }
  async function post(role, fact, label, modelRows) {
    const p = await open(role, `${routes.productionProgress}?fact_id=${fact.id}`, fact.id)
    const review = await openProductionPostReview(p, fact, label)
    await record(role, '过账前核对 · ' + label, modelRows, { draftID: fact.id, batchID: fact.production_wip_batch_id, lotID: fact.lot_id })
    const result = await clickRPC(p, 'post_production_fact', () => button(review, label).click())
    assert.equal(result.production_fact.status, 'POSTED')
    assert.equal(result.production_fact.id, fact.id)
    await expect(review).toBeHidden()
    return result.production_fact
  }
  async function ordinary(lot) {
    const view = await viewOrder('warehouse')
    await settleRPCPage(page)
    const target = view.locator('tr.ant-table-row').filter({ hasText: source.aux.material.code })
    await target.getByRole('button', { name: /^领\s*料$/u }).click()
    const dlg = await modal(page, '生产领料')
    await selectOption(page, field(dlg, '领料仓库'), new RegExp(source.aux.warehouse.name, 'u'))
    await selectOption(page, field(dlg, '材料批次'), new RegExp(lot.lotNo, 'u'))
    await field(dlg, '本次领料数量').fill(String(lot.qty))
    const { production_fact: fact } = await clickRPC(page, 'create_production_material_issue_from_order', () =>
      button(dlg, '生成领料记录').click()
    )
    assert.equal(fact.status, 'DRAFT')
    await expect(dlg).toBeHidden()
    assert.equal(fact.lot_id, lot.lotID)
    assert.equal(raw('lot_id', lot.lotID).balance, lot.qty)
    const saved = await post('warehouse', fact, '确认领料出库',[8])
    assert.deepEqual(raw('lot_id', lot.lotID), { net: 0, balance: 0, entries: 2 })
    await record('warehouse', '普通领料出库', [8], { factID: fact.id, ...lot })
    return saved
  }
  async function returnCloth(issue) {
    const p = await open('warehouse', `${routes.productionProgress}?fact_id=${issue.id}`, issue.id)
    await pageAction(p, '登记余料退仓')
    const dlg = await modal(p, '登记余料退仓')
    await dlg.getByRole('textbox', { name: '实际退回数量', exact: true }).fill('10')
    await field(dlg, '退仓原因').fill('模拟手工完成，实退原批次定长辅布十条')
    const { production_fact: fact } = await clickRPC(p, 'create_production_material_return', () =>
      button(dlg, '登记退仓').click()
    )
    assert.equal(fact.status, 'DRAFT')
    assert.equal(raw('lot_id', issue.lot_id).balance, 0)
    await record('warehouse', '余料退仓草稿', [13, 14], { sourceIssue: issue.id, factID: fact.id })
    const saved = await post('warehouse', fact, '确认余料入库',[14])
    assert.equal(saved.lot_id, issue.lot_id)
    assert.deepEqual(raw('lot_id', issue.lot_id), { net: 10, balance: 10, entries: 3 })
    await record('warehouse', '余料退回原仓原批', [15], { factID: fact.id, returned: 10, lotID: issue.lot_id })
  }
  async function outsource(lot) {
    const p = await open('warehouse', routes.processingContracts, source.contract.id)
    const dlg = await openDesktopOutsourcingIssue(p, source.contract)
    await selectOption(p, field(dlg, '仓库'), new RegExp(source.warehouse.name, 'u'))
    await selectOption(p, field(dlg, '材料批次'), new RegExp(lot.lotNo, 'u'))
    await field(dlg, '本次办理数量').fill('100')
    const { outsourcing_fact: fact } = await clickRPC(p, 'create_outsourcing_material_issue_from_order', () =>
      button(dlg, '确认委外发料').click()
    )
    await expect(dlg).toBeHidden()
    assert.equal(fact.status, 'DRAFT')
    await open('warehouse', routes.processingContracts, source.contract.id)
    await pageAction(p, getBusinessDocumentTitle('outsourcing_fact'))
    const records = await modal(p, `委外记录 · ${source.contract.outsourcing_order_no}`)
    await records.locator(`tr[data-row-key="${fact.id}"]`).getByRole('radio').check()
    await clickRPC(p, 'post_outsourcing_fact', () => button(records, '确认委外发料').click())
    assert.deepEqual(raw('lot_id', lot.lotID), { net: 0, balance: 0, entries: 2 })
    await record('warehouse', '合同主布全部发出', [9], {
      commission: source.contract.id,
      outsourcingFact: fact.id,
    })
  }

  const state = () =>
    client.rpc('production', 'production_wip', 'get_production_wip', { production_order_id: order.id })
  function findBatch(data, code, origin = 0, quantity = 100) {
    const op = data.production_order_operations.find((row) => row.operation_code === code)
    const rows = data.production_wip_batches.filter(
      (b) =>
        b.production_order_operation_id === op.id &&
        b.status !== 'CANCELLED' &&
        (b.origin_rework_fact_id || 0) === origin
    )
    assert.equal(rows.length, 1, `${code} · ${origin}`)
    assert.equal(Number(rows[0].quantity), quantity)
    return rows[0]
  }
  async function act(role, batch, action, label, step, prepare) {
    // 同一岗位在同一批次连续开工、完工，核对上次办理后窗口回显的可办动作。
    const continuing =
      activeRoute?.role === role &&
      activeRoute.batchID === batch.id &&
      ((activeRoute.action === 'ASSIGN_EXECUTION' && action === 'START_OPERATION') ||
        (activeRoute.action === 'START_OPERATION' && action === 'COMPLETE_OPERATION'))
    const p = continuing ? sessions.get(role).page : await open(role, orderURL(), order.id)
    if (!continuing) await pageAction(p, /^工序办理$/u)
    const form = await modal(p, '生产工序办理')
    const row = form.locator(`tr[data-row-key="${batch.id}"]`)
    await row.getByRole('radio').check()
    await expect(row.getByRole('radio')).toBeChecked()
    await button(form, label).click()
    if (prepare) await prepare(form)
    const before = balances()
    const [request, next] = await Promise.all([
      p.waitForRequest(
        (req) =>
          req.url().includes('/rpc/production_wip') &&
          req.postDataJSON().method === 'execute_production_wip_action'
      ),
      clickRPC(p, 'execute_production_wip_action', () => button(form, '确认办理').click()),
    ])
    const { params } = request.postDataJSON()
    assert.equal(params.production_order_id, order.id)
    assert.equal(params.action, action)
    if (action === 'CONFIRM_PACKAGING_MATERIAL') {
      assert.equal(params.production_order_item_id, batch.production_order_item_id)
      assert.equal(params.production_wip_batch_id, undefined)
      const approved = next.packaging_confirmations.find(
        (c) => c.production_order_item_id === batch.production_order_item_id
      )
      assert.equal(approved.status, 'CONFIRMED')
      assert.equal(approved.packaging_version_snapshot, source.prefix + '-PACK')
    } else assert.equal(params.production_wip_batch_id, batch.id)
    assert.deepEqual(balances(), before)
    await record(
      role,
      label,
      [step],
      {
        batchID: batch.id,
        action: params.action,
        receiptID: params.finished_goods_receipt_id,
        qty: params.quantity,
      },
      true
    )
    activeRoute = { role, batchID: batch.id, action }
    return next
  }
  async function gate(batch, step) {
    const { quality_inspections: rows } = await client.rpc(
      'quality',
      'quality',
      'list_production_stage_quality_inspections',
      { production_wip_batch_id: batch.id, limit: 100 }
    )
    const pending = rows.filter((row) => ['DRAFT', 'SUBMITTED'].includes(row.status))
    assert.equal(pending.length, 1)
    const saved = await pass(pending[0])
    assert.equal(saved.production_wip_batch_id, batch.id)
    await record('quality', '工序质检 ' + saved.gate_code, [step], { batchID: batch.id, inspectionID: saved.id, gate: saved.gate_code })
    return saved.gate_code
  }
  async function finalGates(batch, step) {
    for (const code of ['FINISHED_GOODS', 'SAMPLING']) assert.equal(await gate(batch, step), code)
    const released = (await state()).production_wip_batches.find((item) => item.id === batch.id)
    assert.equal(released.status, 'ACCEPTED')
    return released
  }
  async function completeTask(role, task, sourceNo, note, confirmation = false) {
    const before = balances()
    const meta = getWorkflowTaskActionMeta(task, 'complete')
    const input = workflowTaskActionInput(task, 'complete')
    await open(role, '/erp/task-board')
    const search = page.getByPlaceholder('搜单号、产品、物料', { exact: true })
    await search.fill(sourceNo)
    await search.press('Enter')
    await settleRPCPage(page)
    await openDesktopTaskRow(page, task, sourceNo)
    const drawer = page.locator('.erp-task-action-drawer:visible')
    await drawer.locator('#erp-task-action-step-action-tab').click()
    let panel = drawer
    if (confirmation) {
      const label = workflowTaskBusinessContract(task).workflowConfirmation
      assert.ok(label)
      await button(drawer, label).click()
      panel = await modal(page, meta.title)
    } else {
      await drawer.getByRole('radio', { name: meta.title, exact: true }).click()
    }
    await panel.getByRole('textbox', { name: input.fieldLabel, exact: true }).fill(note)
    await button(panel, '核对并确认').click()
    await clickRPC(page, 'complete_task_action', () => button(panel, meta.buttonLabel).click())
    assert.equal(
      (await client.rpc(role, 'workflow', 'get_task', { task_id: task.id })).task.task_status_key,
      'done'
    )
    assert.deepEqual(balances(), before)
  }
  async function confirmArrangement(role, source_type, source_id, task_group, step, note) {
    const { tasks } = await client.rpc(role, 'workflow', 'list_tasks', {
      source_type,
      source_id,
      task_group,
      limit: 100,
    })
    assert.equal(tasks.length, 1)
    const [task] = tasks
    assert.equal(task.owner_role_key, role)
    assert.equal(task.task_status_key, 'ready')
    await completeTask(role, task, task.source_no, note, true)
    await record(role, workflowTaskBusinessContract(task).workflowConfirmation, [step], {
      taskID: task.id,
      sourceID: source_id,
    })
  }
  async function internal(code, step, origin = 0) {
    const current = findBatch(await state(), code, origin, origin ? 3 : 100)
    await act('production', current, 'ASSIGN_EXECUTION', '安排加工', step, async (form) => {
      await form.getByRole('radio', { name: '本厂生产', exact: true }).check()
    })
    await act('production', current, 'START_OPERATION', '开始工序', step)
    await act('production', current, 'COMPLETE_OPERATION', '登记本厂完工', step)
    const batch = findBatch(await state(), code, origin, origin ? 3 : 100)
    assert.equal(batch.status, 'WAITING_QUALITY')
    return batch
  }
  async function stages() {
    const cut = findBatch(await state(), 'FABRIC_PROCESSING')
    await act('production', cut, 'ASSIGN_EXECUTION', '安排加工', 9, async (form) => {
      await form.getByRole('radio', { name: '外发加工', exact: true }).check()
      await selectOption(page, field(form, '本次外发的材料'), new RegExp(source.material.name, 'u'))
      await selectOption(page, field(form, '布料加工合同'), new RegExp(source.contract.outsourcing_order_no, 'u'))
      await selectOption(
        page,
        field(form, source.material.code + ' ' + source.material.name),
        new RegExp(source.material.name, 'u')
      )
    })
    await act('warehouse', cut, 'START_OPERATION', '确认外发裁片', 9)
    await confirmArrangement(
      'pmc',
      'production-orders',
      order.id,
      'production_scheduling',
      9,
      '本单100只已安排外发裁片，按合同核对回货'
    )
    await checkCommittedPlan()
    await act('warehouse', cut, 'RECEIVE_OUTSOURCING_RETURN', '登记外发回仓', 9, async (form) => {
      await field(form, '仓库实点数量').fill('99')
      await button(form, '确认办理').click()
      await expect(
        form.getByText('实点数量与本批次不一致，请先核对，暂不能整批送检', { exact: true })
      ).toBeVisible()
      assert.equal(findBatch(await state(), 'FABRIC_PROCESSING').status, 'OUTSOURCED')
      assert.ok(!report.browserRPC.slice(report.lastCall).some(call=>call.method==='execute_production_wip_action'))
      await record('warehouse', '少收一只被拦截', [9], { batchID: cut.id,blocked:true })
      await field(form, '仓库实点数量').fill('100')
    })
    await gate(cut, 9)
    await act('production', cut, 'TRANSFER_TO_NEXT_OPERATION', '移交下道工序', 9)
    const sewing = await internal('SEWING', 10)
    await gate(sewing, 10)
    await act('production', sewing, 'TRANSFER_TO_NEXT_OPERATION', '移交下道工序', 10)
    return internal('HANDWORK', 11)
  }
  async function inbound(batch, suffix, qty, step) {
    assert.equal(batch.status, 'ACCEPTED')
    const p = await open('warehouse', orderURL(), order.id)
    await pageAction(p, '登记成品收仓')
    const form = await modal(p, '登记成品收仓')
    await expect(field(form, '本次完工数量')).toHaveValue(String(qty))
    await selectOption(p, field(form, '拟入库仓库'), new RegExp(source.finishedWarehouse.name, 'u'))
    await form.getByRole('radio', { name: '填写新批次号', exact: true }).check()
    const lot = source.prefix + '-' + suffix
    await field(form, '新批次号').fill(lot)
    const before = balances()
    const { production_fact: fact } = await clickRPC(p, 'create_production_completion_from_order', () =>
      button(form, '生成待入库草稿').click()
    )
    assert.equal(fact.status, 'DRAFT')
    assert.equal(fact.production_wip_batch_id, batch.id)
    assert.equal(fact.source_id, order.id)
    assert.deepEqual(balances(), before)
    const saved = await post('warehouse', fact, '确认成品入库',[step])
    assert.equal(balances().fg.balance, before.fg.balance + qty)
    await record('warehouse', step === 16 ? '成品收仓' : '补制成品收仓', [step], {
      batchID: batch.id,
      factID: fact.id,
      qty,
      lot,
    })
    return saved
  }
  async function resolveFailedReinspection(batch) {
    const stock = balances()
    const { quality_inspections: inspections } = await client.rpc(
      'quality',
      'quality',
      'list_production_stage_quality_inspections',
      { production_wip_batch_id: batch.id, limit: 100 }
    )
    const pending = inspections.filter((row) => row.status === 'DRAFT')
    assert.equal(pending.length, 1)
    const id = pending[0].id
    const pathToInspection = `${routes.qualityInspections}?quality_inspection_id=${id}`
    await open('quality', pathToInspection, id)
    await pageAction(page, '提交质检')
    await popup('submit_quality_inspection', '确认')
    await pageAction(page, '判定不合格')
    const reject = await modal(page, '判定不合格')
    await selectOption(page, field(reject, '检查结果'), '异常')
    await selectOption(page, field(reject, '检查范围'), '全检')
    await field(reject, '实际情况').fill('模拟补制批三只均需修整缝线')
    await field(reject, '检验日期').click()
    await page.locator(`.ant-picker-dropdown:visible td[title="${date()}"]`).click()
    await field(reject, '判定备注').fill('模拟补制批整批不合格')
    await reject.getByRole('radio', { name: '自定义', exact: true }).check()
    await reject.getByRole('spinbutton', { name: '自定义不良比例', exact: true }).fill('100')
    const { quality_inspection: failed } = await clickRPC(page, 'reject_quality_inspection', () =>
      button(reject, '确认不合格').click()
    )
    assert.equal(failed.status, 'REJECTED')
    assert.equal(failed.production_wip_batch_id, batch.id)
    await record('quality', '补制批复检失败，本批尚未收仓', [22], { batchID: batch.id, inspectionID: id })
    await open('sales', pathToInspection, id)
    await pageAction(page, '不合格处置')
    const proposal = await modal(page, '决定质量异常处理方案')
    await expect(field(proposal, '异常批次数量')).toHaveValue('3')
    await field(proposal, '异常单号').fill(source.prefix + '-EX')
    await selectOption(page, field(proposal, '处理方案'), '本厂返工（使用原货）')
    await field(proposal, '申请原因').fill('三只未收仓，按本批原货在本厂再次处理，重新全检')
    const { production_exception: decision } = await clickRPC(page, 'submit_production_exception', () =>
      button(proposal, '提交方案审批').click()
    )
    assert.equal(decision.decision_type, 'REWORK_ORIGINAL')
    assert.equal(decision.production_wip_batch_id, batch.id)
    assert.equal(decision.quality_inspection_id, id)
    assert.equal(decision.stock_disposition_required, false)
    await expect(proposal).toBeHidden()
    const link = { batchID: batch.id, inspectionID: id, decisionID: decision.id, originReworkID:batch.origin_rework_fact_id }
    await record('sales', '业务提出未收仓整批本厂返工', [22], link)
    const readDecision = async () =>
      (await client.rpc('production', 'operational_fact', 'get_production_exception', { id: decision.id }))
        .production_exception
    for (const role of ['boss', 'production']) {
      const approval = role === 'boss'
      const { tasks } = await client.rpc(role, 'workflow', 'list_tasks', {
        source_type: 'production_exception_decision',
        source_id: decision.id,
        limit: 100,
      })
      const matches = tasks.filter((t) => t.owner_role_key === role && t.task_status_key === 'ready')
      assert.equal(matches.length, 1)
      const task = matches[0]
      await completeTask(
        role,
        task,
        decision.decision_no,
        approval ? '核对补制三只尚未收仓，同意本厂原货返工' : '按原批核对，待生产执行整批返工'
      )
      const current = await readDecision()
      assert.equal(current.status, 'APPROVED')
      assert.notEqual(current.execution_status, 'APPLIED')
      assert.equal((await state()).production_wip_batches.find((b) => b.id === batch.id).status, 'REJECTED')
      assert.deepEqual(balances(), stock)
      await record(role, approval ? '批准整批处置，尚未执行' : '生产确认处理任务，尚未执行', [22], {
        ...link,
        taskID: task.id,
      })
    }
    await open('production', `${routes.productionExceptions}?production_exception_id=${decision.id}`)
    const detail = page.getByRole('dialog').filter({ hasText: '生产异常详情' })
    await expect(detail).toContainText(decision.decision_no)
    await button(detail, '确认执行').click()
    const execution = await modal(page, '确认生产异常处置')
    await field(execution, '执行原因').fill('按批准方案执行，保留前次三只补制来源')
    await clickRPC(page, 'execute_production_exception_process', () => button(execution, '确认办理').click())
    assert.equal((await readDecision()).execution_status, 'APPLIED')
    const after = await state()
    assert.equal(after.production_wip_batches.find((b) => b.id === batch.id).status, 'CANCELLED')
    const next = findBatch(after, 'HANDWORK', batch.origin_rework_fact_id, 3)
    const retained = (
      await client.rpc('quality', 'quality', 'list_production_stage_quality_inspections', {
        production_wip_batch_id: batch.id,
        limit: 100,
      })
    ).quality_inspections.find((row) => row.id === id)
    assert.equal(retained.status, 'REJECTED')
    assert.equal(retained.result, 'REJECT')
    assert.equal(Number(retained.defect_rate_percent), 100)
    assert.equal(next.source_batch_id, batch.id)
    assert.equal(next.origin_exception_decision_id, decision.id)
    assert.deepEqual(balances(), stock)
    await record('production', '执行整批返工，接续新批，原库存不再扣减', [22], { ...link, newBatchID: next.id })
  }
  async function rework(receipt) {
    const p = await open('production', `${routes.productionProgress}?fact_id=${receipt.id}`, receipt.id)
    await pageAction(p, '发起返工')
    const form = await modal(p, '发起返工')
    await field(form, '本次返工数量').fill('3')
    await field(form, '返工原因').fill('模拟已验收成品中三只缝线需要补制')
    const { production_fact: fact } = await clickRPC(p, 'create_production_rework_from_completion', () =>
      button(form, '生成返工草稿').click()
    )
    assert.equal(fact.source_id, receipt.id)
    assert.equal(fact.status, 'DRAFT')
    assert.equal(balances().fg.balance, 100)
    await record('production', '登记三只成品返工', [18], { factID: fact.id, sourceReceiptID: receipt.id })
    const warehouse = await open('warehouse', routes.productionProgress + '?fact_id=' + fact.id, fact.id)
    await pageAction(warehouse, '核对返工实物')
    const check = await modal(warehouse, '返工退库实物核对')
    await field(check, '仓库实点数量').fill('3')
    const { production_fact: handed } = await clickRPC(warehouse, 'confirm_production_rework_handover', () => button(check, '确认实物交接').click())
    assert.equal(handed.id, fact.id)
    assert.equal(handed.status, 'DRAFT')
    assert.equal(handed.lot_id, receipt.lot_id)
    assert.equal(handed.warehouse_id, receipt.warehouse_id)
    assert.equal(handed.version, fact.version + 1)
    assert.ok(handed.handover_by && handed.handover_at)
    assert.deepEqual(balances().fg, { balance: 100, net: 100, entries: 1 })
    await expect(check).toBeHidden()
    await record('warehouse', '原仓原批实点交接 3 只，未扣库存', [19], {
      reworkID: fact.id, sourceReceiptID: receipt.id, lotID: handed.lot_id, warehouseID: handed.warehouse_id,
      qty: handed.quantity, handoverBy: handed.handover_by, handoverAt: handed.handover_at,
    })
    const posted = await post('production', handed, '确认返工',[18])
    assert.notEqual(posted.posted_by, handed.handover_by)
    assert.deepEqual(balances().fg, { balance: 97, net: 97, entries: 2 })
    const child = findBatch(await state(), 'HANDWORK', fact.id, 3)
    assert.equal(child.status, 'PLANNED')
    await record('production', '确认返工并扣回三只', [19], { batchID: child.id, reworkID: fact.id })
    const rejected = await internal('HANDWORK', 20, fact.id)
    await confirmArrangement(
      'production',
      'production-progress',
      fact.id,
      'production_exception',
      20,
      '三只安排本厂手工补制，后续按新批复检和补收仓'
    )
    await resolveFailedReinspection(rejected)
    const finished = await finalGates(await internal('HANDWORK', 20, fact.id), 20)
    assert.equal(findBatch(await state(), 'HANDWORK', fact.id, 3).id, finished.id)
    assert.equal(balances().fg.balance, 97)
    const fresh = await inbound(finished, 'REPLACEMENT', 3, 21)
    assert.deepEqual(balances().fg, { balance: 100, net: 100, entries: 3 })
    return { finished, fresh, origin: fact.id }
  }
  async function packing(handwork, receipt, qty, origin = 0) {
    const next = await act(
      'warehouse',
      handwork,
      'TRANSFER_TO_NEXT_OPERATION',
      '安排查货包装',
      23,
      async (form) => {
        await selectOption(page, field(form, '成品入库单'), new RegExp(receipt.fact_no, 'u'))
        await field(form, '本次移交数量').fill(String(qty))
      }
    )
    const batch = findBatch(next, 'PACKAGING', origin, qty)
    assert.equal(batch.finished_goods_receipt_id, receipt.id)
    assert.equal(batch.source_batch_id, handwork.id)
    const { tasks } = await client.rpc('warehouse', 'workflow', 'list_tasks', {
      source_type: 'production_wip_batch',
      source_id: handwork.id,
      task_group: 'handoff_production_packaging_transfer',
      limit: 100,
    })
    assert.deepEqual(
      tasks.map((t) => t.task_status_key),
      ['done']
    )
    if (!origin)
      await act('sales', batch, 'CONFIRM_PACKAGING_MATERIAL', '确认包材要求', 23, async (form) => {
        await field(form, '包装版本').fill(source.prefix + '-PACK')
      })
    await act('warehouse', batch, 'ASSIGN_EXECUTION', '安排查货包装', 23, async (form) => {
      await form.getByRole('radio', { name: '本厂生产', exact: true }).check()
    })
    await act('warehouse', batch, 'START_OPERATION', '查货完成，开始包装', 23)
    await act('warehouse', batch, 'COMPLETE_OPERATION', '完成包装', 23)
    assert.equal(findBatch(await state(), 'PACKAGING', origin, qty).status, 'ACCEPTED')
  }
  try {
    report.identity = await client.verify()
    source = await prepareCycle(client, options)
    report.frontendIdentity = await client.verifyFrontend()
    report.source = {
      prefix: source.prefix,
      salesOrder: source.salesOrder.id,
      mainOrder: source.main.orderID,
      auxOrder: source.aux.orderID,
      configHash: source.configHash,
    }
    browser = await chromium.launch({ headless: true })
    const main = await receive(source.main, 'PRIMARY', 100)
    const a = await receive(source.aux, 'A', 80)
    const released = await release()
    if (input.productionCase === 'material-readback') {
      const releasedPG = productionReadbackFromPG()
      assert.deepEqual(releasedPG.order, { id: order.id, number: order.order_no, status: 'RELEASED', version: order.version + 1 })
      assert.equal(releasedPG.order.version, released.production_order.version)
      assert.deepEqual(releasedPG.items, [[released.production_order_items[0].id, 100]])
      assertSameWip(await state(), releasedPG)
      const stale = await client.raw('pmc', 'production_order', 'release_production_order', {
        production_order_id: order.id, expected_version: order.version,
        idempotency_key: `${source.prefix}:stale-release`,
      })
      assert.equal(stale.code, CODE.RESOURCE_VERSION_CONFLICT)
      const deniedWip = await client.raw('engineering', 'production_wip', 'get_production_wip', { production_order_id: order.id })
      assert.equal(deniedWip.code, CODE.PERMISSION_DENIED)
      assert.deepEqual(productionReadbackFromPG(), releasedPG)
      report.releaseReadback = { pg: releasedPG, staleReleaseCode: stale.code, wipDeniedCode: deniedWip.code }
      await preparation(30, undefined, 80, releasedPG.order.version)
      await preparation(19, 90, 80)
      await ordinary(a)
      const revised = await reviseRemainder()
      const refill = await receive(source.aux, 'REFILL-1', 20)
      const revisedPG = productionReadbackFromPG()
      assert.equal(revisedPG.order.version, revised)
      assert.ok(revised > releasedPG.order.version)
      assert.deepEqual(revisedPG.items, releasedPG.items)
      report.planReadback = { pg: revisedPG, previousOrderVersion: releasedPG.order.version }
      const expected = await preparation(10, undefined, 20, revised)
      await mapReadback(refill, expected, revisedPG)
      for (const session of sessions.values()) await closePage(session.page, session.context)
      assert.deepEqual(report.pageErrors, [])
      assert.deepEqual(report.assetErrors ?? [], [])
      assert.ok(report.browserRPC.every((call) => call.http === 200 && call.code === 0))
      assert.equal(client.query('SELECT to_json(count(*)) FROM production_orders'), 1)
      report.flows.push({ key: 'production_material_readback', passed: true, productionOrderID: order.id, receiptID: refill.receiptID })
      report.status = 'passed'
      return report
    }
    await preparation(30)
    await preparation(19, 90)
    await ordinary(a)
    const revised = await reviseRemainder()
    await preparation(30)
    assert.equal(report.steps.at(-1).version, revised)
    report.steps.at(-1).reviewAction = 'recheck'
    await delivery()
    const b = await receive(source.aux, 'B', 30)
    await preparation(0)
    const second = await ordinary(b)
    await outsource(main)
    const pending = await stages()
    await returnCloth(second)
    const beforeQuality = balances()
    const warehouse = await open('warehouse', orderURL(), order.id)
    const beforeAttempt = report.browserRPC.length
    await pageAction(warehouse, '登记成品收仓')
    const blocked = warehouse.getByRole('dialog').filter({ hasText: '暂不能登记成品收仓' })
    await expect(blocked).toContainText('手工完成或回货后先质检，放行后才能登记成品收仓')
    await button(blocked, '知道了').click()
    await expect(blocked).toBeHidden()
    assert.ok(!report.browserRPC.slice(beforeAttempt).some(({ method }) => method === 'create_production_completion_from_order'))
    assert.deepEqual(balances(), beforeQuality)
    const hand = await finalGates(pending, 17)
    assert.equal(findBatch(await state(), 'HANDWORK').id, hand.id)
    assert.deepEqual(balances(), beforeQuality)
    const receipt = await inbound(hand, 'FG', 100, 16)
    const { finished, fresh, origin } = await rework(receipt)
    await packing(hand, receipt, 97)
    await packing(finished, fresh, 3, origin)
    const stock = balances()
    assert.deepEqual(stock.fg, { balance: 100, net: 100, entries: 3 })
    assert.equal(stock.aux.balance, 10)
    assert.equal(raw('lot_id', a.lotID).balance, 0)
    assert.equal(raw('lot_id', b.lotID).balance, 10)
    const { inventory_balances: items, total } = await client.rpc(
      'warehouse',
      'inventory',
      'list_inventory_balances',
      {
        subject_type: 'PRODUCT',
        subject_id: source.salesItem.product_id,
        product_sku_id: source.salesItem.product_sku_id,
        warehouse_id: source.finishedWarehouse.id,
        limit: 100,
      }
    )
    assert.equal(total, 2)
    const lots = []
    for (const [fact, qty] of [
      [receipt, 97],
      [fresh, 3],
    ]) {
      const item = items.find((row) => row.lot_id === fact.lot_id)
      assert.equal(Number(item.quantity), qty)
      assert.equal(Number(item.pending_inspection_quantity), 0)
      assert.equal(Number(item.pending_packaging_quantity), 0)
      assert.equal(Number(item.ready_to_ship_quantity), qty)
      assert.equal(raw('lot_id', fact.lot_id).net, qty)
      lots.push({ receiptID: fact.id, lotID: fact.lot_id, ready: qty })
    }
    await open('warehouse', routes.inventory)
    for (const suffix of ['FG', 'REPLACEMENT'])
      await expect(
        page.locator('tr.ant-table-row').filter({ hasText: source.prefix + '-' + suffix })
      ).toHaveCount(1)
    await record('warehouse', '核对原批与补制批', [23], { stock, lots })
    assert.deepEqual(
      [...new Set(report.steps.flatMap((s) => s.rows))].sort((a, b) => a - b),
      Array.from({ length: 23 }, (_, i) => i + 1)
    )
    for (const session of sessions.values()) await closePage(session.page, session.context)
    assert.deepEqual(report.pageErrors, [])
    assert.deepEqual(report.assetErrors ?? [], [])
    assert.ok(report.browserRPC.every((r) => r.http === 200))
    assert.deepEqual(
      report.browserRPC.filter((r) => r.code !== 0).map(({ role, method, code }) => [role, method, code]),
      [['pmc', 'adjust_production_order_plan', CODE.BUSINESS_RULE_VIOLATION]]
    )
    assert.equal(client.query('SELECT to_json(count(*)) FROM production_orders'), 1)
    report.inventoryChecks = verifyCycleInventory(report, order.id)
    report.flows.push({ key: 'production_cycle', passed: true, productionOrderID: order.id, stock })
    report.status = 'passed'
  } catch (error) {
    report.status = 'failed'
    report.error = error.stack
    if (page && !page.isClosed()) {
      await captureFailure(page, options, report, error)
      report.visibleText = (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-4000)
    }
  } finally {
    await browser?.close()
    report.fixtureRPC = client.calls
    await save()
  }
  return report
}

if (process.argv[1] && pathToFileURL(await fs.realpath(process.argv[1])).href === import.meta.url) {
  assert.equal(process.argv.length, 4)
  assert.equal(process.argv[2], '--environment')
  const result = await run(JSON.parse(await fs.readFile(process.argv[3], 'utf8')))
  process.stdout.write(`production cycle: ${result.status} · ${result.steps.length} steps`)
  if (result.status !== 'passed') process.exitCode = 1
}
