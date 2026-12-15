import assert from 'node:assert/strict'
import test from 'node:test'
import { incomingChecksIssue } from '../../utils/incomingAcceptance.mjs'
import {
  initialReceiptDecisionChecks,
  incomingReceiptItem,
  incomingReceiptQuantityCheck,
  isIncomingReceiptDecision,
  recordReceiptFullCheck,
  updateReceiptCheck,
} from './incomingReceiptDecision.mjs'

const inspection = {
  source_type: 'PURCHASE_RECEIPT',
  inspection_type: 'INCOMING',
  purchase_receipt_id: 6,
  purchase_receipt_item_id: 8,
}

test('uses the exact receipt item and compares decimals without treating missing labels as zero', () => {
  assert.equal(isIncomingReceiptDecision('pass', inspection), true)
  assert.equal(isIncomingReceiptDecision('cancel', inspection), false)
  assert.equal(isIncomingReceiptDecision('pass', { ...inspection, purchase_receipt_item_id: null }), false)
  const row = { id: 8, receipt_id: 6, quantity: '12345678901234.123456', declared_quantity: '12345678901234.123455' }
  assert.equal(incomingReceiptItem(inspection, { id: 7, items: [row] }), null)
  assert.equal(incomingReceiptItem(inspection, { id: 6, items: [{ ...row, receipt_id: 7 }] }), null)
  assert.equal(incomingReceiptItem(inspection, { id: 6, items: [{ ...row, id: 9 }, row] }), row)
  assert.match(incomingReceiptQuantityCheck(row, '米').summary, /多 0\.000001 米/u)
  assert.equal(incomingReceiptQuantityCheck({ ...row, declared_quantity: null }).mismatch, false)
  assert.equal(incomingReceiptQuantityCheck({ ...row, declared_quantity: '0' }).mismatch, true)
  assert.equal(incomingReceiptQuantityCheck({ quantity: '20', declared_quantity: '20.000000' }).matched, true)
})

test('uses quick observations only for the original presets and real equal quantities', () => {
  const [material, count] = initialReceiptDecisionChecks()
  const quantity = incomingReceiptQuantityCheck({ quantity: '20', declared_quantity: '20' }, '条')
  assert.equal(recordReceiptFullCheck(material, quantity).observation, '规格与确认样一致')
  assert.match(recordReceiptFullCheck(count, quantity).observation, /实点 20 条与送货标示 20 条一致/u)
  const custom = recordReceiptFullCheck({ name: '幅宽', requirement: '146–150 cm' }, quantity)
  assert.equal(custom.result, 'PASS')
  assert.equal(custom.scope, 'FULL')
  assert.equal(custom.observation, '')
  assert.equal(incomingChecksIssue([custom], 'PASS').field, 'observation')
  assert.equal(recordReceiptFullCheck({ ...material, requirement: '实测 146–150 cm' }, quantity).observation, '')
})

test('changing a recorded basis invalidates evidence and leaves a new quick selection intact', () => {
  const [material] = initialReceiptDecisionChecks()
  const done = { ...recordReceiptFullCheck(material, {}), scope: 'SAMPLE', note: '抽查首尾各一条' }
  const changed = updateReceiptCheck(done, 'requirement', '改用客户确认样')
  assert.deepEqual([changed.result, changed.scope, changed.observation, changed.note], ['NOT_CHECKED', '', '', ''])
  const newItem = recordReceiptFullCheck({ result: 'NOT_CHECKED' }, {})
  const named = updateReceiptCheck(newItem, 'name', '幅宽')
  assert.deepEqual([named.result, named.scope, named.observation], ['PASS', 'FULL', ''])
  assert.equal(updateReceiptCheck(done, 'scope', 'FULL').note, '')
  assert.equal(updateReceiptCheck(done, 'result', 'NOT_APPLICABLE').observation, '')
})
