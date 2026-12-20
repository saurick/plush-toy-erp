import assert from 'node:assert/strict'

const stages = [
  ['received', 'ready', 'ready', 'blocked'],
  ['pass', 'done', 'ready', 'ready'],
  ['reject', 'done', 'done', 'ready', 'ready'],
  ['inbound', 'done', 'done', 'blocked', 'ready'],
  ['draft', 'done', 'done', 'blocked', 'ready'],
  ['disposed', 'done', 'done', 'done', 'done'],
]

export function verifyIncomingHandoff(report) {
  assert.equal(report.simulatedOnly, true)
  assert.deepEqual(report.pageErrors, [])
  assert.deepEqual(report.assetErrors ?? [], [])
  assert.equal(report.stages.length, stages.length)
  const id = report.receipt.id
  const initial = report.stages[0].lines
  const [a, b] = initial
  assert.notEqual(a.lot_id, b.lot_id)
  assert.notEqual(a.inspection, b.inspection)
  assert.deepEqual(initial.map(row => [row.quantity, row.declared_quantity]), [[4, 4], [6, 7]])
  const identities = [
    ['quality', 'quality_inspection', a.inspection, 'quality', a.inspection],
    ['quality', 'quality_inspection', b.inspection, 'quality', b.inspection],
    ['warehouse', 'purchase_receipt', id, 'inbound', id],
    ['purchase', 'purchase_receipt', id, 'exception', b.inspection],
  ]
  assert.equal(report.entries.length, identities.length)
  report.stages.forEach(({ key, lines, tasks, txns, dispositions }, index) => {
    const [stage, ...states] = stages[index]
    assert.equal(key, stage)
    assert.equal(tasks.length, states.length, key)
    states.forEach((status, i) => {
      const [role, type, source, group, rowID] = identities[i]
      const task = tasks.find(t => t.task_group === 'handoff_receipt_' + group && t.source_id === source)
      assert.deepEqual([task?.owner_role_key, task?.source_type, task?.task_status_key], [role, type, status], key + '/' + group)
      assert.deepEqual(report.entries[i], { role, sourceID: source, task: task.id, entry: task.entry, rowID })
    })
    assert.equal(lines.length, 2)
    lines.forEach((line, i) => {
      const frozen = initial[i]
      for (const field of ['id', 'quantity', 'declared_quantity', 'material_id', 'warehouse_id', 'unit_id', 'lot_id', 'inspection']) {
        assert.equal(line[field], frozen[field], key + '/' + field)
      }
      assert.deepEqual([line.source_type, line.source_id, line.purchase_receipt_id, line.inventory_lot_id, line.inspection_type],
        ['PURCHASE_RECEIPT', id, id, line.lot_id, 'INCOMING'])
      if (index <= i) assert.equal(line.status, 'SUBMITTED')
      else {
        assert.deepEqual([line.status, line.result], i ? ['REJECTED', 'REJECT'] : ['PASSED', 'PASS'])
        assert.ok(line.inspector_id > 0)
      }
      assert.equal(line.balance, index >= 3 && i === 0 ? 4 : 0)
    })
    if (index >= 2) assert.equal(lines[1].lot, 'REJECTED')
    assert.equal(txns.length, index >= 3 ? 1 : 0)
    if (index >= 3) {
      assert.equal(lines[0].lot, 'ACTIVE')
      const [t] = txns
      assert.deepEqual([t.source_type, t.source_id, t.source_line_id, t.lot_id, t.subject_id, t.warehouse_id, t.unit_id, t.direction, t.quantity],
        ['PURCHASE_RECEIPT', id, a.id, a.lot_id, a.material_id, a.warehouse_id, a.unit_id, 1, 4])
      assert.equal(t.txn_type, 'IN')
      assert.deepEqual(txns, report.stages[3].txns)
    }
    assert.equal(dispositions.length, index >= 4 ? 1 : 0)
    if (index >= 4) {
      const [d] = dispositions
      assert.equal(d.disposition_type, 'RETURN_TO_VENDOR')
      assert.deepEqual([d.id, d.purchase_receipt_id, d.purchase_receipt_item_id, d.quality_inspection_id, d.quantity, d.status],
        [report.stages[4].dispositions[0].id, id, b.id, b.inspection, 6, index === 4 ? 'DRAFT' : 'POSTED'])
    }
  })
  for (const [role, method] of [
    ['quality', 'pass_quality_inspection'], ['quality', 'reject_quality_inspection'],
    ['warehouse', 'post_purchase_receipt'], ['purchase', 'create_purchase_rejection_disposition'],
    ['purchase', 'post_purchase_rejection_disposition'],
  ]) {
    const calls = report.browserRPC.filter(call => call.method === method)
    assert.deepEqual(calls.map(call => [call.role, call.http, call.code]), [[role, 200, 0]], method)
  }
}
