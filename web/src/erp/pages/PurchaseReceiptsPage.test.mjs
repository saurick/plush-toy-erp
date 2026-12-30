import assert from 'node:assert/strict'

import test from 'node:test'
import { purchaseFactActionPresentation } from '../utils/businessFactActionPresentation.mjs'
import { PurchaseSourceActions } from '../../common/consts/purchaseSourceActions.mjs'
import { isPartiallyPostedPurchaseReceipt, purchaseReceiptLineInboundLabel, purchaseReceiptQuantitySummary } from '../utils/purchaseReceiptPresentation.mjs'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'

const source = readFileSync(
  new URL('./PurchaseReceiptsPage.jsx', import.meta.url),
  'utf8'
)
const exceptionRecordsSource = readFileSync(
  new URL(
    '../components/purchase-receipts/PurchaseReceiptExceptionRecordsModal.jsx',
    import.meta.url
  ),
  'utf8'
)

test('posted receipt keeps line-level totals after rejected quantities are disposed', () => {
  const units = [{ value: 1, label: '米' }, { value: 2, label: '卷' }]
  const posted = { unit_id: 1, quantity: '100', posted: true }
  const disposed = { unit_id: 1, quantity: '20', posted: false, rejection_disposed: true }
  const separateUnit = { unit_id: 2, quantity: '3', posted: true }
  assert.equal(isPartiallyPostedPurchaseReceipt({ pending_inbound_lines: 0, items: [posted, disposed, separateUnit] }), true)
  assert.deepEqual(purchaseReceiptQuantitySummary([posted, disposed, separateUnit], units), {
    received: '120 米 / 3 卷',
    posted: '100 米 / 3 卷',
    disposed: '20 米',
  })
  assert.equal(isPartiallyPostedPurchaseReceipt({ pending_inbound_lines: 0, items: [posted, separateUnit] }), false)
  assert.equal(purchaseReceiptQuantitySummary([posted, separateUnit], units).posted, '100 米 / 3 卷')
  assert.equal(purchaseReceiptQuantitySummary([{ ...disposed, rejection_disposed: false }], units).posted, '0')
  const historical = { unit_id: 1, quantity: '20' }
  assert.equal(purchaseReceiptQuantitySummary([posted, historical], units).posted, '待核对')
  assert.equal(purchaseReceiptLineInboundLabel(historical), '入库结果待核对')
  assert.equal(purchaseReceiptLineInboundLabel(disposed), '已拒收处置')
})

test('purchase receipt exception actions follow backend read and manage permission projections', () => {
  assert.equal(PurchaseSourceActions.receiptReturn.permission, 'purchase.return.create')
  assert.equal(PurchaseSourceActions.receiptAdjustment.permission, 'purchase.receipt.adjustment.create')
  for (const key of ['receiptReturn', 'receiptAdjustment']) assert.match(source, new RegExp(`sourceActionAccess\\(adminProfile, PurchaseSourceActions.${key}\\)`, 'u'))
  for (const permission of [
    'purchase.return.post',
    'purchase.return.cancel',
    'purchase.return.read',
    'purchase.receipt.adjustment.read',
    'purchase.receipt.adjustment.post',
    'purchase.receipt.adjustment.cancel',
  ]) {
    assert.match(source, new RegExp(permission.replaceAll('.', '\\.'), 'u'))
  }
  assert.match(source, /canPostReturns=\{canPostReturn\}/u)
  assert.match(source, /canCancelReturns=\{canCancelReturn\}/u)
  assert.match(source, /canPostAdjustments=\{canPostAdjustment\}/u)
  assert.match(source, /canCancelAdjustments=\{canCancelAdjustment\}/u)
})

test('purchase receipt exception history reads every reversal page', () => {
  assert.match(exceptionRecordsSource, /listAllPurchaseReturns/u)
  assert.match(exceptionRecordsSource, /listAllPurchaseReceiptAdjustments/u)
  assert.doesNotMatch(exceptionRecordsSource, /limit:\s*100/u)
})

test('purchase receipt actions keep a permission-stable DOM across record states', () => {
  for (const actionKey of [
    'related-records',
    'view-details',
    'create-return',
    'create-adjustment',
    'view-payable',
    'create-payable',
    'post',
    'cancel',
  ]) {
    assert.match(
      source,
      new RegExp(`data-business-action-key="${actionKey}"`, 'u')
    )
  }
  assert.match(
    source,
    /buttonProps=\{\{ 'data-business-action-key': 'attachments' \}\}/u
  )
  assert.doesNotMatch(
    source,
    /\{can(?:CreateReturn|CreateAdjustment|ViewPayable|CreatePayable|Post)\s*&&\s*\(!selectedRow/u
  )
  assert.match(source, /key: 'exception-records',[\s\S]*?label: <span[\s\S]*?>退货与调整记录<\/span>/u)
  assert.match(source, /key === 'exception-records'[\s\S]*?\(canReadReturn \|\| canReadAdjustment\) && !saving[\s\S]*?setReceiptExceptionRecordsOpen\(true\)/u)
  assert.match(source, /selectedRow\.status !== 'POSTED'/u)
  assert.match(source, /已取消入库记录不能再次取消/u)
})

test('purchase receipt exception creation binds the customer and validates the returned draft', () => {
  assert.match(
    source,
    /adminProfile\?\.effective_session\?\.customer\?\.key \|\| ''/u
  )
  assert.match(source, /customer_key: activeCustomerKey \|\| undefined/u)
  assert.match(source, /Number\(createdRecord\?\.id \|\| 0\) <= 0/u)
  assert.match(source, /createdRecord\?\.purchase_receipt_id/u)
  assert.match(source, /createdRecord\?\.status \|\| ''/u)
  assert.match(source, /error\.isInvalidResponse = true/u)
  assert.match(source, /customerKey=\{activeCustomerKey\}/u)
})

test('purchase receipt exception creation only opens a records view the user may read', () => {
  assert.match(
    source,
    /\(mode === 'return' && canReadReturn\)[\s\S]*\(mode === 'adjustment' && canReadAdjustment\)/u
  )
  assert.match(source, /setReceiptExceptionRecordsOpen\(true\)/u)
})

test('posted purchase receipt payable uses the exact permission and source-bound request', () => {
  assert.equal(PurchaseSourceActions.payable.permission, 'finance.payable.confirm')
  assert.match(source, /sourceActionAccess\(adminProfile, PurchaseSourceActions.payable\)/u)
  assert.match(source, /selectedRow\.status !== 'POSTED'/u)
  assert.match(source, /生成应付/u)
  assert.match(source, /查看应付/u)
  assert.match(source, /buildPurchaseReceiptPayablePayload\(values, receipt\)/u)
  assert.match(source, /createPayableFromPurchaseReceipt\(attempt\.params\)/u)
  assert.match(source, /financeSourceAttemptsRef\.current\.settle/u)
  assert.match(source, /source_type: 'PURCHASE_RECEIPT'/u)
  assert.doesNotMatch(
    source,
    /warehouse\.inbound\.confirm[\s\S]{0,160}生成应付/u
  )
})

test('purchase receipt rows remain source-generated and cannot append manual lines', () => {
  assert.doesNotMatch(source, /addPurchaseReceiptItem/u)
  assert.doesNotMatch(source, /添加明细|添加入库明细/u)
  assert.match(source, /相关单据/u)
  assert.match(source, /采购订单/u)
})

test('purchase receipt drafts have a truthful no-inventory cancellation exit', () => {
  assert.match(
    source,
    /\(canPost \? \['DRAFT', 'POSTED'\] : \['DRAFT'\]\)\.includes\(\s*selectedRow\.status\s*\)/u
  )
  const cancellation = purchaseFactActionPresentation('receipt', { status: 'DRAFT' }, 'cancel')
  assert.match(cancellation.success, /草稿已作废，库存未发生变动/u)
  assert.match(source, /草稿作废不更新库存/u)
  assert.equal(cancellation.label, '作废材料入库草稿')
  assert.match(source, /purchaseFactActionPresentation\('receipt', selectedRow, 'cancel'\)\.title/u)
})

test('purchase receipt quantity display and sorting use exact numeric helpers', () => {
  assert.match(source, /sumPurchaseReceiptQuantities\(receipt\.items\)/u)
  assert.match(source, /comparePurchaseReceiptQuantityTotals/u)
  assert.match(source, /formatQuantity\(item\?\.quantity\)/u)
  assert.doesNotMatch(source, /decimalNumber\(item\?\.quantity\)/u)
})

test('采购入库在具名列定位采购订单，关联菜单只提供下游和台账', () => {
  assert.match(source, /title: '采购订单',[\s\S]*?dataIndex: 'purchase_order_no',[\s\S]*?copyable: true,[\s\S]*?sortType: 'text'/u)
  assert.match(source, /<BusinessSourceDocument\s+type="PURCHASE_ORDER"\s+id=\{record\.purchase_order_id\}\s+number=\{record\.purchase_order_no\}\s+showType=\{false\}/u)
  assert.match(source, /exportValue: \(record\) => record\.purchase_order_no \|\| ''/u)
  assert.doesNotMatch(source, /key: 'purchase-orders'|'purchase-orders': relatedDocumentRoute/u)
  for (const key of ['quality-inspections', 'inventory', 'exception-records']) {
    assert.ok(source.includes(`key: '${key}'`))
  }
})
