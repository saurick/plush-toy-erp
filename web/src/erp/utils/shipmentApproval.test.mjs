import assert from 'node:assert/strict'
import test from 'node:test'
import { shipmentApprovalSource, shipmentApprovalState } from './shipmentApproval.mjs'

test('shipment approval displays authoritative release states without inventing submission or shipment facts', () => {
  for (const [status, label] of [['PENDING', '待放行'], ['APPROVED', '已放行'], ['REJECTED', '已退回']]) {
    assert.equal(shipmentApprovalState({ finance_release_status: status }).label, label)
  }
  assert.equal(shipmentApprovalState({ status: 'SHIPPED' }).label, '待核对')
  assert.equal(shipmentApprovalState({ finance_release_status: 'unknown' }).label, '待核对')
})

test('出货审批按出货单查阅，已有流程只读对应实例，不把销售订单当出货单', () => {
  const pending = shipmentApprovalSource({ id: 21, sales_order_id: 9 })
  assert.equal(pending.sourceID, 21)
  assert.equal(pending.sourceType, 'shipment')
  assert.equal(pending.processID, null)
  const approved = shipmentApprovalSource({ id: 22, shipment_no: 'S-22', finance_release_process_instance_id: 7 })
  assert.deepEqual(approved, { sourceID: 22, sourceType: 'shipment', sourceNo: 'S-22', processID: 7 })
  for (const record of [null, {}, { id: 0 }, { id: '21' }]) assert.equal(shipmentApprovalSource(record).sourceID, null)
})
