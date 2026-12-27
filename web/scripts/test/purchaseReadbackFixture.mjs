import assert from 'node:assert/strict'

// 第二张单据故意携带别单明细，财务待办也故意错单。
export function purchaseReadbackFixture() {
  const readers = new Map()
  const mock = (domain, read) => readers.set(domain, read)
  const receipt = {
    id: 61,
    receipt_no: 'PR-READBACK',
    posted_lines: 1,
    pending_inbound_lines: 1,
    items: [
      { id: 71, receipt_id: 61 },
      { id: 72, receipt_id: 61 },
    ],
  }
  const pageOf = (key, records, limit) => ({
    code: 0,
    data: { [key]: records, total: records.length, limit, offset: 0 },
  })
  mock('purchase', (method, params) =>
    method === 'get_purchase_receipt'
      ? { code: 0, data: { purchase_receipt: params.id === 61 ? receipt : { ...receipt, id: 62 } } }
      : null
  )
  mock('workflow', (method, params) => {
    if (method === 'list_tasks') {
      assert.equal(params.source_id, 61)
      assert.equal(params.source_type, 'purchase_receipt')
      const row =
        params.task_group === 'handoff_receipt_inbound'
          ? [
              {
                id: 81,
                task_name: '确认材料入库',
                task_status_key: 'blocked',
                source_type: 'purchase_receipt',
                source_id: 61,
                task_group: params.task_group,
              },
            ]
          : [
              {
                id: 82,
                task_name: '别单的应付待办',
                source_type: 'purchase_receipt',
                source_id: 62,
                task_group: params.task_group,
              },
            ]
      return pageOf('tasks', row, params.limit)
    }
    if (method !== 'list_task_events') return null
    return {
      code: 0,
      data: {
        items: [
          { id: 91, task_id: 81, event_type: 'status_changed', to_status_key: 'ready' },
          { id: 90, task_id: 81, event_type: 'created', to_status_key: 'blocked' },
        ],
        truncated: false,
      },
    }
  })
  mock('inventory', (method, params) =>
    method === 'list_inventory_txns'
      ? pageOf(
          'inventory_txns',
          [
            {
              id: 101,
              source_type: 'PURCHASE_RECEIPT',
              source_id: 61,
              source_line_id: 71,
              txn_type: 'IN',
              quantity: '4',
            },
          ],
          params.limit
        )
      : null
  )
  mock('operational_fact', (method, params) =>
    method === 'list_finance_facts' ? pageOf('finance_facts', [], params.limit) : null
  )

  return (domain, method, params) => readers.get(domain)?.(method, params)
}
