import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { createRequire } from 'node:module'
import { BUSINESS_ROUTE_PATHS as routes } from '../../web/src/erp/utils/masterDataOrderView.mjs'
import { warehouseOptionFromRecord } from '../../web/src/erp/utils/referenceSelectOptions.mjs'
import { FULFILLMENT_CATALOG_CASES as catalog } from './transaction-fulfillment-catalog.mjs'
import { prepareTransactionProductionSource, prepareTransactionPurchase } from './transaction-real-backend-fixture.mjs'
import { submitDocument } from './transaction-fulfillment-branches.mjs'
import { clickRPC, modal, navigate, openDesktopTaskRow, pageAction, selectOption, settleRPCPage } from './transaction-browser-ui.mjs'

const { expect } = createRequire(new URL('../../web/package.json', import.meta.url))('playwright/test')
const field = (scope, name) => scope.getByLabel(name, { exact: true })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const number = id => { assert(Number.isSafeInteger(id) && id > 0); return id }
const today = () => new Date().toISOString().slice(0, 10)
const corrections = catalog.purchase_posting.steps
const cases = {
  reject: ['purchase_task:returns:purchase_rejected', 'boss', 'reject_task_action'],
  auto: ['purchase_order:creates_fact_draft:purchase_receipt', 'warehouse', 'create_purchase_receipt_from_purchase_order'],
  correct: ['purchase_quality:creates_fact_draft:purchase_quality_correction', 'quality', 'correct_quality_inspection_result'],
  pass: ['purchase_quality_correction:posts_fact:purchase_accepted', 'quality', 'pass_quality_inspection'],
  vendor: [catalog.purchase_reject.steps.vendor, 'purchase', 'post_purchase_rejection_disposition'],
  counted: [catalog.purchase_replace.steps.counted, 'warehouse', 'post_purchase_rejection_disposition'],
  inspection: [catalog.purchase_replace.steps.inspection, 'warehouse', 'post_purchase_rejection_disposition'],
  returnPost: [corrections.returnPost, 'warehouse', 'post_purchase_return'],
  payable: [corrections.payable, 'finance', 'create_payable_from_purchase_receipt'],
  reverseReturn: [corrections.reverseReturn, 'warehouse', 'cancel_purchase_return'],
  adjustmentPost: [corrections.adjustmentPost, 'warehouse', 'post_purchase_receipt_adjustment'],
  difference: [corrections.difference, 'finance', 'create_finance_source_adjustment'],
  balance: [corrections.balance, 'finance', 'list_finance_facts'],
  reverseAdjustment: [corrections.reverseAdjustment, 'warehouse', 'cancel_purchase_receipt_adjustment'],
}

export function assertPurchaseBranches(report) {
  const proofs = report.branchSteps
  assert.equal(proofs.length, Object.keys(cases).length)
  const calls = new Map(report.browserRPC.map(c => [c.requestID, c]))
  const used = new Set()
  for (const [name, [key, role, method]] of Object.entries(cases)) {
    const step = proofs.find(row => row.name === name)
    assert(step && step.key === key && step.role === role)
    assert.equal(step.screenshot, 'branch-' + name + '.png')
    assert.match(step.digest, /^[a-f0-9]{64}$/u)
    assert(step.observed && step.readback && step.requestID)
    const call = calls.get(step.requestID)
    assert(call && call.role === role && call.method === method && call.code === 0 && call.http === 200, name)
    if (name === 'inspection') assert.equal(step.requestID, proofs.find(row => row.name === 'counted').requestID)
    else assert(!used.has(step.requestID), name)
    used.add(step.requestID)
  }
  assertPurchaseBranchBalances(Object.fromEntries(proofs.map(x => [x.name, x.readback])))
}

export function assertPurchaseBranchBalances(by) {
  for (const step of [by.correct, by.pass, by.inspection, by.auto, by.vendor]) assert.equal(step.stock, 0)
  assert.notEqual(number(by.correct.original), number(by.correct.id))
  assert.notEqual(number(by.counted.originalReceipt), number(by.counted.receipt))
  assert.equal(Number(by.counted.quantity), 10)
  const lot = number(by.returnPost.lot)
  for (const step of [by.reverseReturn, by.adjustmentPost, by.reverseAdjustment]) assert.equal(step.lot, lot)
  assert.equal(by.pass.correctionOf, by.correct.original)
  assert.equal(by.pass.id, by.correct.id)
  assert.equal(by.inspection.receipt, by.counted.receipt)
  assert.notEqual(by.inspection.id, by.counted.originalInspection)
  assert.equal(by.returnPost.id, by.reverseReturn.id)
  assert.equal(by.adjustmentPost.id, by.reverseAdjustment.id)
  assert.equal(by.adjustmentPost.id, by.difference.source)
  assert.equal(by.difference.payable, by.balance.id)
  assert.deepEqual([by.returnPost.stock, by.payable.amount, by.reverseReturn.stock, by.adjustmentPost.stock, by.difference.amount, by.balance.original, by.balance.outstanding, by.reverseAdjustment.stock, by.reverseAdjustment.outstanding], [9,31.5,10,8,7,35,28,10,35])
  assert.equal(by.reject.status, 'canceled')
  assert.equal(by.auto.approvalTasks, 0)
}

export async function runPurchaseBranches({ client, options, report, fixture, pageFor, open, writeReport, inspect }) {
  const { rpc, query } = client
  const { prefix } = fixture
  const fresh = (tag, draft = false) => prepareTransactionPurchase(client, { ...options, runID: options.runID + '-' + tag, purchaseDraftOnly: draft }, fixture.configHash)
  const stock = lot => query('SELECT json_build_array(COALESCE(sum(direction*quantity),0),count(*)) FROM inventory_txns WHERE lot_id=' + number(lot))
  const ledger = (lot, expected, movements) => {
    const [net, count] = stock(lot)
    const balance = query('SELECT to_json(COALESCE(sum(quantity),0)) FROM inventory_balances WHERE lot_id=' + number(lot))
    assert.deepEqual([net,count,balance], [expected,movements,expected])
    return balance
  }
  report.branchSteps = []
  let page, start
  const mark = async (name, observed, readback) => {
    await settleRPCPage(page)
    const [key, role, method] = cases[name]
    const request = report.browserRPC.slice(start).findLast(c => c.method === method && c.role === role && c.code === 0)
    assert(request?.requestID, name + ' missing a successful browser response')
    const screenshot = 'branch-' + name + '.png'
    const bytes = await page.screenshot({ path: path.join(options.outputDir, screenshot), animations: 'disabled' })
    report.branchSteps.push({ name, key, role, requestID: request.requestID, screenshot, digest: createHash('sha256').update(bytes).digest('hex'), observed, readback })
    await writeReport()
  }
  const popup = (method,label) => clickRPC(page,method,()=>button(page.locator('.ant-popover:visible'),label).click())
  const quality = (role, id) => open(role, routes.qualityInspections + '?quality_inspection_id=' + number(id), id, false, true)
  const rejected = async tag => {
    const f = await fresh(tag)
    const { quality_inspection: old } = await rpc('quality','quality','reject_quality_inspection',{
      id:f.inspection.id,result:'REJECT',check_items:[{name:'外观',requirement:'符合确认样',observation:'模拟外观不符',result:'FAIL',scope:'FULL'}],
      defect_rate_operator:'GT',defect_rate_percent:'50',decision_note:'模拟来料不合格',
    })
    assert.equal(old.status,'REJECTED')
    return f
  }
  // Disjoint receipts are necessary: sending goods back and superseding their
  // inspection are mutually exclusive outcomes of the same rejected line.
  const failed = await rejected('FIX')
  const { receipt, inspection } = failed
  const line = receipt.items[0]
  const lot = number(line.lot_id)
  page = await quality('quality', inspection.id)
  await pageAction(page,'发起纠正复检')
  const check = await modal(page,'发起纠正复检')
  await field(check,'复检单号').fill(prefix+'-NEW-IQC')
  await field(check,'纠正原因').fill('模拟抽样记录偏差，保留原记录并重新检验')
  start = report.browserRPC.length
  const {quality_inspection: corrected} = await clickRPC(page,'correct_quality_inspection_result',()=>button(check,'发起复检').click())
  assert.equal(corrected.correction_of_inspection_id,inspection.id)
  assert.equal(corrected.status,'SUBMITTED')
  const original = (await rpc('quality','quality','get_quality_inspection',{id:inspection.id})).quality_inspection
  assert.equal(original.status,'REJECTED')
  assert(original.superseded_at)
  await mark('correct','原判定保留，新检验单独待检',{ original:original.id,id:corrected.id,stock:ledger(lot,0,0) })
  page = await quality('quality',corrected.id)
  start = report.browserRPC.length
  await inspect(page)
  const accepted = (await rpc('quality','quality','get_quality_inspection',{id:corrected.id})).quality_inspection
  assert.equal(accepted.status,'PASSED')
  await mark('pass','纠正复检通过，仓库确认前库存仍为 0',{id:accepted.id,correctionOf:accepted.correction_of_inspection_id,stock:ledger(lot,0,0)})
  const warehouse = (method,params)=>rpc('warehouse','purchase',method,params)
  const finance = (method,params)=>rpc('finance','operational_fact',method,params)
  const posted=await warehouse('post_purchase_receipt',{id:receipt.id})
  assert.equal(posted.purchase_receipt.status,'POSTED')
  const change = async (id, kind, cancel) => {
    page = await open('warehouse',routes.purchaseReceipts,receipt.id,false,true)
    await pageAction(page,'相关单据')
    await page.getByText('退货与调整记录',{exact:true}).click()
    const dialog=await modal(page,'退货与调整记录 · '+receipt.receipt_no)
    const ret=kind==='return'
    await dialog.getByRole('tab',{name:ret?/采购退货/u:/入库调整/u}).click()
    const label=(cancel?'撤销':'确认')+(ret?'采购退货':'入库调整')
    const method=(cancel?'cancel_':'post_')+(ret?'purchase_return':'purchase_receipt_adjustment')
    const row=dialog.locator('tr.ant-table-row:visible[data-row-key="'+number(id)+'"]')
    await button(row,label).click()
    start=report.browserRPC.length
    const result=await popup(method,label)
    const fact=result[ret?'purchase_return':'purchase_receipt_adjustment']
    assert.equal(fact.id,id)
    assert.equal(fact.status,cancel?'CANCELLED':'POSTED')
    if(cancel){
      const type=ret?'PURCHASE_RETURN':'PURCHASE_RECEIPT_ADJUSTMENT'
      const matched=query("SELECT to_json(count(*)) FROM inventory_txns a JOIN inventory_txns b ON b.reversal_of_txn_id=a.id WHERE a.source_type='"+type+"' AND a.source_id="+id+" AND a.lot_id="+lot+" AND b.lot_id=a.lot_id AND a.quantity=b.quantity AND a.direction=-b.direction")
      assert.equal(matched,1)
    }
  }
  const {purchase_return: returned}=await warehouse('create_purchase_return_from_receipt',{
    purchase_receipt_id:receipt.id,return_no:prefix+'-RET',returned_at:today(),idempotency_key:prefix+'-ret',items:[{purchase_receipt_item_id:line.id,quantity:'1'}],
  })
  assert.equal(returned.items[0].purchase_receipt_item_id,line.id)
  ledger(lot,10,1)
  await change(returned.id,'return',false)
  await mark('returnPost','原批退回 1 个，库存由 10 降至 9',{id:returned.id,lot,stock:ledger(lot,9,2)})
  page=await open('finance',routes.purchaseReceipts,receipt.id,false,true)
  await pageAction(page,'生成应付')
  const form=await modal(page,'从采购入库生成应付')
  await field(form,'业务编号').fill(prefix+'-NET')
  start=report.browserRPC.length
  const {finance_fact: net}=await clickRPC(page,'create_payable_from_purchase_receipt',()=>button(form,'生成应付草稿').click())
  assert.equal(net.source_id,receipt.id)
  assert.equal(net.status,'DRAFT')
  assert.equal(Number(net.amount),31.5)
  await mark('payable','净收 9 个，按原价生成 31.50 元应付草稿',{receipt:receipt.id,id:net.id,amount:Number(net.amount)})
  await finance('cancel_finance_fact',{id:net.id,expected_version:net.version,reason:'模拟撤销差额前先释放应付草稿'})
  await change(returned.id,'return',true)
  await mark('reverseReturn','退货冲正，原批库存恢复至 10',{id:returned.id,lot,stock:ledger(lot,10,3)})
  const {finance_fact: full}=await finance('create_payable_from_purchase_receipt',{purchase_receipt_id:receipt.id,fact_no:prefix+'-ALL',idempotency_key:prefix+'-full'})
  const {finance_fact: ap}=await finance('post_finance_fact',{id:full.id,expected_version:full.version})
  assert.equal(Number(ap.amount),35)
  assert.equal(ap.status,'POSTED')
  const {purchase_receipt_adjustment: adj}=await warehouse('create_purchase_receipt_adjustment_from_receipt',{
    purchase_receipt_id:receipt.id,adjustment_no:prefix+'-ADJ',adjusted_at:today(),reason:'模拟入库复核少两件',idempotency_key:prefix+'-adjust',
    items:[{purchase_receipt_item_id:line.id,adjust_type:'QUANTITY_DECREASE',quantity:'2'}],
  })
  await change(adj.id,'adjustment',false)
  await mark('adjustmentPost','少收 2 个，调整后原批库存为 8',{id:adj.id,lot,stock:ledger(lot,8,4)})
  page=await pageFor('finance')
  await navigate(page,options.baseURL+'/erp/finance/payables?workspace=source-adjustments')
  await page.locator('tr[data-row-key="PURCHASE_RECEIPT_ADJUSTMENT:'+number(adj.id)+'"]').getByRole('radio').check()
  await button(page.locator('.erp-business-selection-action-bar:visible'),'确认差额').click()
  const adjust=await modal(page,'确认采购应付差额')
  await field(adjust,'调整单号').fill(prefix+'-AP-CORR')
  await field(adjust,'调整原因').fill('模拟核对两件入库差额')
  start=report.browserRPC.length
  const {credit_note:credit}=await clickRPC(page,'create_finance_source_adjustment',()=>button(adjust,'确认调整').click())
  assert.equal(credit.source_id,adj.id)
  assert.equal(credit.finance_fact_id,ap.id)
  assert.equal(credit.balance_direction,'DECREASE')
  assert.equal(Number(credit.amount),7)
  await mark('difference','按原调整单确认应付调减 7 元',{id:credit.id,source:adj.id,payable:ap.id,amount:Number(credit.amount)})
  start=report.browserRPC.length
  page=await open('finance','/erp/finance/payables',ap.id,false,true)
  const readAP=async()=> (await finance('get_finance_fact',{id:ap.id})).finance_fact
  const after=await readAP()
  assert.equal(Number(after.amount),35)
  assert.equal(Number(after.outstanding_amount),28)
  await mark('balance','原应付 35 元不变，未结余额为 28 元',{id:ap.id,original:Number(after.amount),outstanding:Number(after.outstanding_amount)})
  await finance('reverse_finance_credit_note',{credit_note_id:credit.id,credit_note_no:prefix+'-REV',reason:'模拟调整撤销',idempotency_key:prefix+'-reverse'})
  await change(adj.id,'adjustment',true)
  await mark('reverseAdjustment','先冲回账款调整，再撤销入库调整，库存恢复至 10，应付余额恢复至 35 元',{id:adj.id,lot,stock:ledger(lot,10,5),outstanding:Number((await readAP()).outstanding_amount)})

  for (const replacement of [false,true]) {
    const f=await rejected(replacement?'SWAP':'SEND')
    const old=f.receipt.items[0]
    const {purchase_rejection_disposition: draft}=await rpc('purchase','purchase','create_purchase_rejection_disposition',{
      disposition_no:f.prefix+'-DIS',quality_inspection_id:f.inspection.id,disposition_type:replacement?'REPLACE':'RETURN_TO_VENDOR',
      quantity:old.quantity,reason:'模拟未入库不合格处置',idempotency_key:f.prefix+'-reject',
    })
    assert.equal(draft.purchase_receipt_item_id,old.id)
    page=await quality(replacement?'warehouse':'purchase',f.inspection.id)
    await pageAction(page,'不合格处置')
    const disposition=await modal(page,'首次来料不合格退厂处置')
    if (replacement) {
      const count=field(disposition,'补换实际到货数量')
      await expect(count).toHaveValue('')
      await count.fill(String(old.quantity))
    }
    await button(disposition,'确认处置').click()
    start=report.browserRPC.length
    const {purchase_rejection_disposition: postedDisposition}=await popup('post_purchase_rejection_disposition','确认处置')
    assert.equal(postedDisposition.status,'POSTED')
    assert.equal(postedDisposition.id,draft.id)
    assert.equal(postedDisposition.quality_inspection_id,f.inspection.id)
    const rejectedStock = ledger(old.lot_id,0,0)
    if(!replacement){
      await mark('vendor','首次拒收退厂，原批从未入库，不扣库存',{id:draft.id,originalInspection:f.inspection.id,stock:rejectedStock})
      continue
    }
    const next=(await warehouse('get_purchase_receipt',{id:number(postedDisposition.replacement_receipt_id)})).purchase_receipt
    assert.notEqual(next.id,f.receipt.id)
    assert.equal(next.status,'DRAFT')
    assert.equal(next.items.length,1)
    for (const k of ['material_id','unit_id','quantity','purchase_order_item_id','warehouse_id']) assert.equal(next.items[0][k],old[k])
    await mark('counted','补换数量与仓库实点相符，已产生新待收，库存未增加',{originalReceipt:f.receipt.id,originalInspection:f.inspection.id,receipt:next.id,quantity:next.items[0].quantity})
    const {quality_inspections: checks}=await rpc('quality','quality','list_quality_inspections',{purchase_receipt_id:next.id,limit:10})
    assert.equal(checks.length,1)
    assert.equal(checks[0].purchase_receipt_item_id,next.items[0].id)
    assert.equal(checks[0].inspection_type,'INCOMING')
    assert.ok(['SUBMITTED','DRAFT'].includes(checks[0].status))
    page=await quality('quality',checks[0].id)
    await mark('inspection','同一次补换实点自动产生新批待检，品质按新收货行核对',{receipt:next.id,id:checks[0].id,stock:ledger(next.items[0].lot_id,0,0)})
    await writeReport()
  }
  const denied=await fresh('BACK',true)
  await submitDocument(client,'purchase_order',denied.order,denied.prefix)
  const task=(await rpc('boss','workflow','list_tasks',{source_type:'purchase_order',source_id:denied.order.id,limit:50})).tasks.find(t=>t.task_status_key==='ready')
  assert.equal(task.owner_role_key,'boss')
  page=await pageFor('boss')
  await navigate(page,options.baseURL+'/erp/task-board')
  const search=page.getByPlaceholder('搜单号、产品、物料',{exact:true})
  await search.fill(denied.order.purchase_order_no)
  await search.press('Enter')
  await openDesktopTaskRow(page,task,denied.order.purchase_order_no)
  const panel=page.locator('.erp-task-action-drawer:visible')
  await button(panel,'任务办理').click()
  await panel.getByRole('radio').filter({hasText:'退回'}).click()
  await panel.getByRole('textbox',{name:/退回原因/u}).fill('模拟采购条件不符，退回且不放行收货')
  await button(panel,'核对并确认').click()
  start=report.browserRPC.length
  await clickRPC(page,'reject_task_action',()=>button(panel,'确认退回').click())
  const stopped=(await rpc('purchase','purchase_order','get_purchase_order',{id:denied.order.id})).purchase_order
  assert.equal(stopped.lifecycle_status,'canceled')
  assert.equal(query('SELECT to_json(count(*)) FROM purchase_receipt_items i JOIN purchase_order_items p ON p.id=i.purchase_order_item_id WHERE p.purchase_order_id='+number(stopped.id)),0)
  await mark('reject','审批退回后采购单取消，没有收货行',{order:stopped.id,status:stopped.lifecycle_status})
  const sale=await prepareTransactionProductionSource(client,options,{...fixture,prefix:fixture.prefix+'-AUTO',orderedQuantity:10,productionQuantity:10})
  const request=await rpc('engineering','sales_order','get_engineering_material_request',{sales_order_id:sale.salesOrder.id})
  assert.equal(request.status,'APPROVED')
  assert.equal(request.purchase_orders.length,1)
  const po=number(request.purchase_orders[0].id)
  const auto=(await rpc('purchase','purchase_order','get_purchase_order',{id:po})).purchase_order
  assert.equal(auto.lifecycle_status,'approved')
  const tasks=(await rpc('boss','workflow','list_tasks',{source_type:'purchase_order',source_id:po,limit:100})).tasks
  // Approved material requests still have downstream follow-up work. Only
  // the purchase approval process and its tasks must be absent.
  const approvalTasks=tasks.filter(t=>t.task_group==='purchase_order_approval' || t.process_instance_id>0)
  const approvalCount=id=>query("SELECT to_json(count(*)) FROM process_instances WHERE process_key='material_supply' AND business_ref_type='purchase_order' AND business_ref_id="+number(id))
  assert.equal(approvalCount(fixture.order.id),1)
  assert.equal(approvalCount(po),0)
  assert.equal(approvalTasks.length,0)
  page=await pageFor('warehouse')
  await navigate(page,options.baseURL+routes.purchaseOrders)
  await page.locator('tr.ant-table-row[data-row-key="'+po+'"]:visible').getByRole('checkbox').check()
  await pageAction(page,'登记到货')
  const arrival=await modal(page,'登记采购到货')
  await field(arrival,'入库单号').fill(prefix+'-AUTO-IN')
  await selectOption(page,arrival.getByRole('combobox',{name:'第1条入库仓库',exact:true}),warehouseOptionFromRecord(fixture.warehouse).label)
  for(const name of ['第1条实点数量','第1条标示数量'])await arrival.getByRole('spinbutton',{name,exact:true}).fill('10')
  await field(arrival,'第1条批次号').fill(prefix+'-AUTO-LOT')
  start=report.browserRPC.length
  const {purchase_receipt: incoming}=await clickRPC(page,'create_purchase_receipt_from_purchase_order',()=>button(arrival,'保存到货并送检').click())
  const originalOrder=query('SELECT to_json(purchase_order_id) FROM purchase_order_items WHERE id='+number(incoming.items[0].purchase_order_item_id))
  assert.equal(originalOrder,po)
  assert.equal(Number(incoming.items[0].quantity),10)
  await mark('auto','用料已批准生成采购单，直接按原行收货，未重复审批',{order:po,receipt:incoming.id,approvalTasks:approvalTasks.length,otherTasks:tasks.map(t=>t.task_group),stock:ledger(incoming.items[0].lot_id,0,0)})
  assertPurchaseBranches(report)
}
