import assert from 'node:assert/strict'
import test from 'node:test'

import {
  canRunPurchaseOrderLifecycleAction,
  canRunSalesOrderLifecycleAction,
  canRunOutsourcingOrderLifecycleAction,
  formatUnixDateTime,
  hasActionPermission,
  statusText,
  unixToDateInputValue,
} from './masterDataOrderView.mjs'
import { buildCustomerSnapshot } from './sourcePartySnapshots.mjs'
import {
  calculateSalesOrderAmounts,
  deriveOutsourcingOrderItemAmount,
  deriveSalesOrderItemAmount,
  summarizeOutsourcingOrderLines,
  summarizePurchaseOrderLines,
  summarizeSalesOrderLines,
} from './sourceOrderAmounts.mjs'

test('masterDataOrderView: action permissions fail closed without projected actions', () => {
  assert.equal(
    hasActionPermission({ is_super_admin: true }, 'sales_order.create'),
    false
  )
  assert.equal(
    hasActionPermission({ is_super_admin: true }, 'unknown.future.action'),
    false
  )
  assert.equal(
    hasActionPermission(
      { permissions: ['sales_order.read', 'sales_order.update'] },
      'sales_order.update'
    ),
    false
  )
  assert.equal(
    hasActionPermission(
      { permissions: ['sales_order.read'] },
      'contact.create'
    ),
    false
  )
})

test('masterDataOrderView: active session actions narrow every account', () => {
  assert.equal(
    hasActionPermission(
      {
        is_super_admin: true,
        effective_session: { actions: ['sales_order.update'] },
      },
      'sales_order.create'
    ),
    false
  )
  assert.equal(
    hasActionPermission(
      {
        permissions: ['sales_order.create', 'sales_order.update'],
        effective_session: { actions: ['sales_order.update'] },
      },
      'sales_order.update'
    ),
    true
  )
  assert.equal(
    hasActionPermission(
      {
        permissions: ['sales_order.create'],
        effective_session: { actions: ['sales_order.update'] },
      },
      'sales_order.update'
    ),
    false
  )
})

test('masterDataOrderView: diagnostic and narrowed projections fail closed for every account', () => {
  assert.equal(
    hasActionPermission(
      {
        is_super_admin: true,
        effective_session: {
          source: 'effective_session_sync_failed',
          pages: [],
          actions: [],
        },
      },
      'sales_order.create'
    ),
    false
  )
  assert.equal(
    hasActionPermission(
      {
        permissions: ['sales_order.create'],
        effective_session: {
          source: 'effective_session_sync_failed',
          pages: [],
          actions: [],
        },
      },
      'sales_order.create'
    ),
    false
  )
  assert.equal(
    hasActionPermission(
      {
        is_super_admin: true,
        permissions: ['workflow.task.complete'],
        effective_session: {
          source: 'active_customer_config_revision',
          pages: ['global-dashboard'],
          actions: ['workflow.task.read'],
        },
      },
      'workflow.task.complete'
    ),
    false
  )
})

test('masterDataOrderView: order lifecycle actions expose real transitions only', () => {
  assert.equal(canRunSalesOrderLifecycleAction('draft', 'submitted'), true)
  assert.equal(canRunSalesOrderLifecycleAction('draft', 'canceled'), true)
  assert.equal(canRunSalesOrderLifecycleAction('submitted', 'active'), true)
  assert.equal(canRunSalesOrderLifecycleAction('active', 'closed'), true)
  assert.equal(canRunSalesOrderLifecycleAction('closed', 'closed'), false)
  assert.equal(canRunSalesOrderLifecycleAction('closed', 'canceled'), false)
  assert.equal(canRunSalesOrderLifecycleAction('draft', 'active'), false)
  assert.equal(canRunSalesOrderLifecycleAction('active', 'shipped'), false)

  assert.equal(canRunPurchaseOrderLifecycleAction('draft', 'submitted'), true)
  assert.equal(canRunPurchaseOrderLifecycleAction('draft', 'canceled'), true)
  assert.equal(
    canRunPurchaseOrderLifecycleAction('submitted', 'approved'),
    true
  )
  assert.equal(canRunPurchaseOrderLifecycleAction('approved', 'closed'), true)
  assert.equal(canRunPurchaseOrderLifecycleAction('closed', 'closed'), false)
  assert.equal(canRunPurchaseOrderLifecycleAction('closed', 'canceled'), false)
  assert.equal(canRunPurchaseOrderLifecycleAction('draft', 'approved'), false)
  assert.equal(canRunPurchaseOrderLifecycleAction('approved', 'posted'), false)

  assert.equal(
    canRunOutsourcingOrderLifecycleAction('draft', 'submitted'),
    true
  )
  assert.equal(canRunOutsourcingOrderLifecycleAction('draft', 'canceled'), true)
  assert.equal(
    canRunOutsourcingOrderLifecycleAction('submitted', 'confirmed'),
    true
  )
  assert.equal(
    canRunOutsourcingOrderLifecycleAction('confirmed', 'closed'),
    true
  )
  assert.equal(canRunOutsourcingOrderLifecycleAction('closed', 'closed'), false)
  assert.equal(
    canRunOutsourcingOrderLifecycleAction('closed', 'canceled'),
    false
  )
  assert.equal(
    canRunOutsourcingOrderLifecycleAction('draft', 'confirmed'),
    false
  )
  assert.equal(
    canRunOutsourcingOrderLifecycleAction('confirmed', 'posted'),
    false
  )
})

test('FL_sales_order_item_amount__derives_from_quantity_and_unit_price masterDataOrderView: sales order item amount derives from quantity and unit price', () => {
  assert.equal(
    deriveSalesOrderItemAmount({
      ordered_quantity: '12.5',
      unit_price: '3.2',
      amount: '999',
    }),
    '40.00'
  )
  assert.equal(
    deriveSalesOrderItemAmount({
      ordered_quantity: '123.11',
      unit_price: '12.11',
      amount: '',
    }),
    '1490.8621'
  )
  assert.equal(
    deriveSalesOrderItemAmount({
      ordered_quantity: '0.1',
      unit_price: '0.2',
      amount: '',
    }),
    '0.02'
  )
  assert.equal(
    deriveSalesOrderItemAmount({
      ordered_quantity: '1.005',
      unit_price: '1',
      amount: '',
    }),
    '1.005'
  )
  assert.equal(
    deriveSalesOrderItemAmount({
      ordered_quantity: '0',
      unit_price: '3.2',
      amount: '',
    }),
    '0.00'
  )
  assert.equal(
    deriveSalesOrderItemAmount({
      ordered_quantity: '3',
      unit_price: '0',
      amount: '',
    }),
    '0.00'
  )
  assert.equal(
    deriveSalesOrderItemAmount({
      ordered_quantity: '-1',
      unit_price: '3.2',
      amount: '',
    }),
    undefined
  )
})

test('FL_sales_order_item_amount__keeps_manual_snapshot_without_inputs masterDataOrderView: sales order item amount keeps manual snapshot without complete inputs', () => {
  const readOnly = { allowSnapshotFallback: true }
  assert.equal(
    deriveSalesOrderItemAmount(
      {
        ordered_quantity: '',
        unit_price: '3.2',
        amount: ' 88 ',
      },
      readOnly
    ),
    '88'
  )
  assert.equal(
    deriveSalesOrderItemAmount(
      {
        ordered_quantity: '3',
        unit_price: '',
        amount: ' 99.50 ',
      },
      readOnly
    ),
    '99.50'
  )
  assert.equal(
    deriveSalesOrderItemAmount(
      {
        ordered_quantity: '',
        unit_price: '',
        amount: ' 0 ',
      },
      readOnly
    ),
    '0'
  )
  assert.equal(
    deriveSalesOrderItemAmount({
      ordered_quantity: '3',
      unit_price: '',
      amount: '99.50',
    }),
    undefined
  )
})

test('masterDataOrderView: sales order totals include separately quoted freight without double counting included freight', () => {
  const items = [{ ordered_quantity: '2', unit_price: '50' }]
  assert.deepEqual(
    calculateSalesOrderAmounts({
      items: [],
      taxMode: 'NONE',
      freightTerms: 'INCLUDED',
    }),
    {
      complete: false,
      goodsAmount: '',
      taxAmount: '',
      orderTotal: '',
    }
  )
  assert.deepEqual(
    calculateSalesOrderAmounts({
      items,
      taxMode: 'NONE',
      freightTerms: 'INCLUDED',
    }),
    {
      complete: true,
      goodsAmount: '100',
      taxAmount: '0',
      orderTotal: '100',
    }
  )
  assert.deepEqual(
    calculateSalesOrderAmounts({
      items,
      taxMode: 'EXCLUSIVE',
      taxRate: '13',
      freightTerms: 'EXCLUDED',
      quotedFreightAmount: '10',
    }),
    {
      complete: true,
      goodsAmount: '100',
      taxAmount: '14.3',
      orderTotal: '124.3',
    }
  )
  assert.deepEqual(
    calculateSalesOrderAmounts({
      items: [{ ordered_quantity: '1', unit_price: '113' }],
      taxMode: 'INCLUSIVE',
      taxRate: '13',
      freightTerms: 'INCLUDED',
    }),
    {
      complete: true,
      goodsAmount: '113',
      taxAmount: '13',
      orderTotal: '113',
    }
  )
  assert.deepEqual(
    calculateSalesOrderAmounts({
      items: [{ ordered_quantity: '2', unit_price: '' }],
      taxMode: 'EXCLUSIVE',
      taxRate: '13',
      freightTerms: 'EXCLUDED',
      quotedFreightAmount: '10',
    }),
    {
      complete: false,
      goodsAmount: '',
      taxAmount: '',
      orderTotal: '',
    }
  )
  assert.deepEqual(
    calculateSalesOrderAmounts({
      items,
      taxMode: 'EXCLUSIVE',
      taxRate: '13',
      freightTerms: 'EXCLUDED',
      quotedFreightAmount: '',
    }),
    {
      complete: false,
      goodsAmount: '100',
      taxAmount: '',
      orderTotal: '',
    }
  )
})

test('FL_sales_order_line_summary__derives_header_totals_from_items masterDataOrderView: sales order line summary derives header totals from current items', () => {
  assert.deepEqual(
    summarizeSalesOrderLines([
      {
        ordered_quantity: ' 12.5 ',
        unit_price: '3.2',
        amount: '999',
      },
      {
        ordered_quantity: '2',
        unit_price: '',
        amount: ' 8.50 ',
      },
      {
        ordered_quantity: 'bad-value',
        unit_price: '10',
        amount: '',
      },
    ]),
    {
      count: 3,
      quantity: '14.5',
      amount: '48.5',
    }
  )
  assert.deepEqual(summarizeSalesOrderLines(null), {
    count: 0,
    quantity: '0',
    amount: '0',
  })
})

test('FL_sales_order_line_summary__keeps_header_snapshot_without_current_items masterDataOrderView: sales order line summary keeps header snapshot when current items are unavailable', () => {
  assert.deepEqual(
    summarizeSalesOrderLines([], {
      item_count: '2',
      quantity_total: ' 5.5 ',
      amount_total: '88.10',
    }),
    {
      count: 2,
      quantity: '5.5',
      amount: '88.1',
    }
  )
  assert.deepEqual(
    summarizeSalesOrderLines(
      [
        {
          ordered_quantity: '3',
          unit_price: '4',
          amount: '999',
        },
      ],
      {
        item_count: '2',
        quantity_total: '5.5',
        amount_total: '88.10',
      }
    ),
    {
      count: 1,
      quantity: '3',
      amount: '12',
    }
  )
})

test('source document line summaries preserve numeric(20,6) boundary values exactly', () => {
  const lines = [
    {
      purchased_quantity: '99999999999999.999999',
      outsourcing_quantity: '99999999999999.999999',
      unit_price: '',
      amount: '99999999999999.999999',
    },
    {
      purchased_quantity: '0.000001',
      outsourcing_quantity: '0.000001',
      unit_price: '',
      amount: '0.000001',
    },
  ]
  const expected = {
    count: 2,
    quantity: '100000000000000',
    amount: '100000000000000',
  }
  assert.deepEqual(summarizePurchaseOrderLines(lines), {
    ...expected,
    amount: undefined,
  })
  assert.deepEqual(
    summarizePurchaseOrderLines(
      lines.map((line) => ({ ...line, unit_price: '1' }))
    ),
    expected
  )
  assert.equal(
    summarizePurchaseOrderLines([{ purchased_quantity: '2', unit_price: '0' }])
      .amount,
    '0'
  )
  assert.equal(
    summarizePurchaseOrderLines([
      { purchased_quantity: '2', unit_price: '4' },
      { purchased_quantity: '5', amount: '100' },
    ]).amount,
    undefined
  )
  assert.deepEqual(summarizeOutsourcingOrderLines(lines), {
    ...expected,
    amount: '0',
  })
})

test('masterDataOrderView: outsourcing order item amount derives from quantity and unit price', () => {
  assert.equal(
    deriveOutsourcingOrderItemAmount({
      outsourcing_quantity: '12.5',
      unit_price: '3.2',
      amount: '999',
    }),
    '40.00'
  )
})

test('masterDataOrderView: status display and snapshots are read models only', () => {
  assert.equal(statusText('active', { active: '已生效' }), '已生效')
  assert.equal(
    statusText('unknown_status_key', { active: '已生效' }),
    '业务状态'
  )
  assert.equal(
    statusText('unknown_line_status_key', { open: '未关闭' }, '明细状态'),
    '明细状态'
  )
  assert.equal(statusText('', { active: '已生效' }), '-')
  assert.deepEqual(
    buildCustomerSnapshot({
      id: 9,
      code: ' C009 ',
      name: ' 客户九 ',
      short_name: '',
      tax_no: 'not-copied',
    }),
    { id: 9, code: 'C009', name: '客户九' }
  )
  assert.equal(unixToDateInputValue(1780185600), '2026-05-31')
  for (const value of [undefined, null, '', 0, '0']) {
    assert.equal(unixToDateInputValue(value), '')
  }
  assert.equal(formatUnixDateTime(0), '-')
  assert.match(formatUnixDateTime(1780185600), /2026.*05.*31/)
})
