import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createTransactionClient, prepareTransactionFixture } from './transaction-real-backend-fixture.mjs'
import { approvePurchaseOrderThroughProcess } from './purchase-order-approval-process.mjs'
import { login, navigate, closePage, selectRow, selectOption, pageAction, modal, clickRPC, captureFailure, settleRPCPage } from './transaction-browser-ui.mjs'
import { verifyIncomingHandoff } from './lib/incoming-handoff.mjs'

const { chromium, expect } = createRequire(new URL('../../web/package.json', import.meta.url))('playwright/test')
assert.equal(process.argv[2], '--environment')
const options = JSON.parse(await fs.readFile(process.argv[3], 'utf8'))
options.fourK = true
options.outputDir = path.join(options.outputDir, 'receiving')
const client = createTransactionClient(options)
const { query, rpc } = client
const report = {
  runID: options.runID, simulatedOnly: true, sourceIdentity: options.sourceIdentity, status: 'running',
  flows: [], browserRPC: [], fixtureRPC: client.calls, pageErrors: [], stages: [], entries: [],
}
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const field = (scope, name) => scope.getByLabel(name, { exact: true })
const save = () => fs.writeFile(path.join(options.outputDir, 'report.json'), JSON.stringify(report, null, 2), { mode: 0o600 })

async function receive() {
  const { prefix, order, warehouse } = await prepareTransactionFixture(client, { ...options, purchaseDraftOnly: true })
  report.frontendIdentity = await client.verifyFrontend()
  await approvePurchaseOrderThroughProcess({
    purchaseOrder: order, customerKey: 'yoyoosun', idempotencyPrefix: prefix + ':purchase',
    invoke: ({ actor, domain, method, params }) => rpc(actor, domain, method, params),
  })
  const { purchase_order_items: items } = await rpc('purchase', 'purchase_order', 'list_purchase_order_items', { purchase_order_id: order.id, limit: 100 })
  assert.equal(items.length, 1)
  const { purchase_receipt: receipt } = await rpc('warehouse', 'purchase', 'create_purchase_receipt_from_purchase_order', {
    purchase_order_id: order.id, receipt_no: prefix + '-IN', received_at: new Date().toISOString().slice(0, 10),
    idempotency_key: prefix + ':receipt',
    items: ['4', '6'].map((quantity, i) => ({
      purchase_order_item_id: items[0].id, warehouse_id: warehouse.id, quantity,
      declared_quantity: i ? '7' : quantity, lot_no: prefix + '-ROLL' + (i + 1),
    })),
  })
  assert.ok(Number.isSafeInteger(receipt.id) && receipt.id > 0)
  report.receipt = { id: receipt.id, no: receipt.receipt_no, order: order.id }
  return prefix
}

// Read both sides of the source linkage. Looking only at correctly tagged transactions could hide a stray posting.
async function snapshot(key) {
  const id = report.receipt.id
  const rows = sql => query(`SELECT coalesce(json_agg(r), '[]') FROM (${sql}) r`)
  const lines = rows(`SELECT i.id, i.quantity, i.declared_quantity, i.material_id, i.warehouse_id, i.unit_id, u.name AS unit,
    i.lot_id, l.status AS lot, q.id AS inspection, q.inspection_no, q.status, q.result, q.inspector_id,
    q.inventory_lot_id, q.purchase_receipt_id, q.source_id, q.source_type, q.inspection_type,
    (SELECT coalesce(sum(quantity),0) FROM inventory_balances WHERE lot_id=i.lot_id) AS balance
    FROM purchase_receipt_items i JOIN units u ON u.id=i.unit_id JOIN inventory_lots l ON l.id=i.lot_id
    LEFT JOIN quality_inspections q ON q.purchase_receipt_item_id=i.id WHERE i.receipt_id=${id} ORDER BY i.id`)
  const tasks = rows(`SELECT id, task_group, owner_role_key, source_type, source_id, task_status_key, version, payload->>'entry_path' AS entry
    FROM workflow_tasks WHERE task_group IN ('handoff_receipt_quality','handoff_receipt_inbound','handoff_receipt_exception')
    AND ((source_type='purchase_receipt' AND source_id=${id}) OR (source_type='quality_inspection'
    AND source_id IN (SELECT id FROM quality_inspections WHERE purchase_receipt_id=${id}))) ORDER BY id`)
  const txns = rows(`SELECT id, source_type, source_id, source_line_id, lot_id, subject_id, warehouse_id, unit_id, txn_type, direction, quantity, created_by
    FROM inventory_txns WHERE (source_type='PURCHASE_RECEIPT' AND source_id=${id})
    OR lot_id IN (SELECT lot_id FROM purchase_receipt_items WHERE receipt_id=${id}) ORDER BY id`)
  const dispositions = rows(`SELECT id, purchase_receipt_id, purchase_receipt_item_id, quality_inspection_id, disposition_type, quantity, status, posted_by
    FROM purchase_rejection_dispositions WHERE purchase_receipt_id=${id} ORDER BY id`)
  report.stages.push({ key, lines, tasks, txns, dispositions })
  await save()
}

let browser, session
async function openTask(role, sourceID, rowID) {
  if (session && session.role !== role) {
    await closePage(session.page, session.context)
    session = null
  }
  const source_type = role === 'quality' ? 'quality_inspection' : 'purchase_receipt'
  const { tasks } = await rpc(role, 'workflow', 'list_tasks', { source_type, source_id: sourceID, limit: 100 })
  const ready = report.stages.at(-1).tasks.filter(t => t.owner_role_key === role && t.source_id === sourceID && t.task_status_key === 'ready')
  assert.equal(ready.length, 1, role + ' must have a single ready handoff')
  const task = tasks.find(t => t.id === ready[0].id)
  assert.equal(task?.task_status_key, 'ready', role + ' must see the handoff')
  assert.equal(task.owner_role_key, role)
  assert.equal(task.source_id, sourceID)
  assert.equal(task.source_type, source_type)
  assert.match(ready[0].entry, /^\/erp\//u)
  if (!session) session = { role, ...await login(browser, options, role, report) }
  const { page } = session
  await navigate(page, options.baseURL + ready[0].entry)
  await selectRow(page, rowID)
  report.entries.push({ role, task: task.id, sourceID, rowID, entry: ready[0].entry })
  return page
}

async function decide({ inspection }, reject) {
  const page = await openTask('quality', inspection, inspection)
  await pageAction(page, reject ? '判定不合格' : '判定合格')
  const form = page.getByRole('dialog', { name: /^来料质检/u })
  const choose = (name, value) => selectOption(page, form.getByRole('combobox', { name, exact: true }), value)
  await button(form, '物料与规格 全检符合').click()
  await button(form, '外观与包装 全检符合').click()
  if (reject) {
    const quantity = form.getByRole('article', { name: '数量核对', exact: true })
    await expect(quantity).toContainText('仓库实点 6 个 · 送货标示 7 个 · 少 1 个')
    await expect(button(quantity, '数量核对 确认数量一致')).toHaveCount(0)
    await choose('数量核对 检查结果', '异常')
    await selectOption(page, quantity.getByRole('combobox', { name: '检查范围', exact: true }), '全检')
    await field(quantity, '实际情况').fill('实点 6，送货标示 7，短少 1')
    await form.getByRole('radiogroup', { name: '判定结果' }).getByText('不合格', { exact: true }).click()
    await choose('估算不良比例', '自定义')
    await form.getByRole('spinbutton', { name: '自定义不良比例' }).fill('14.3')
    await field(form, '不合格原因').fill('核实来料短缺，整卷拒收')
  } else {
    await button(form, '数量核对 确认数量一致').click()
  }
  const key = reject ? 'reject' : 'pass'
  await page.screenshot({ path: path.join(options.outputDir, key + '.png') })
  const { quality_inspection } = await clickRPC(page, key + '_quality_inspection', () =>
    button(form, reject ? '确认不合格' : '0% 未发现不良，确认合格').click())
  assert.equal(quality_inspection.id, inspection)
  await expect(form).toBeHidden()
  await settleRPCPage(page)
  await snapshot(key)
}

async function confirm(page, method, name, key) {
  const popup = page.locator('.ant-popover:visible')
  await expect(button(popup, name)).toBeVisible()
  await page.screenshot({ path: path.join(options.outputDir, key + '.png') })
  await clickRPC(page, method, () => button(popup, name).click())
  await settleRPCPage(page)
  await snapshot(key)
}

await fs.mkdir(options.outputDir, { recursive: true, mode: 0o700 })
try {
  report.identity = await client.verify()
  const prefix = await receive()
  await snapshot('received')
  const [first, second] = report.stages[0].lines
  browser = await chromium.launch({ headless: true })
  await decide(first, false)
  await decide(second, true)
  const warehouse = await openTask('warehouse', report.receipt.id, report.receipt.id)
  await pageAction(warehouse, '确认材料入库')
  await confirm(warehouse, 'post_purchase_receipt', '确认材料入库', 'inbound')
  const purchase = await openTask('purchase', report.receipt.id, second.inspection)
  await pageAction(purchase, '不合格处置')
  const dialog = await modal(purchase, '首次来料不合格退厂处置')
  await field(dialog, '处置单号').fill(prefix + '-REJECT')
  await field(dialog, '处置数量').fill('6')
  await field(dialog, '处置原因').fill('模拟短缺拒收，整卷退厂')
  await clickRPC(purchase, 'create_purchase_rejection_disposition', () => button(dialog, '生成处置草稿').click())
  await snapshot('draft')
  await button(dialog, '确认处置').click()
  await confirm(purchase, 'post_purchase_rejection_disposition', '确认处置', 'disposed')
  await closePage(purchase, session.context)
  session = null
  verifyIncomingHandoff(report)
  report.flows.push({ key: 'incoming-quality-handoff', passed: true })
  report.status = 'passed'
} catch (error) {
  report.status = 'failed'
  if (session && !session.page.isClosed()) await captureFailure(session.page, options, report, error)
  throw error
} finally {
  await browser?.close()
  await save()
}
