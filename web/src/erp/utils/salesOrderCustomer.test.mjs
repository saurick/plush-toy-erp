import assert from 'node:assert/strict'
import test from 'node:test'

import { buildSequentialDraftCode } from './masterDataOrderView.mjs'
import { buildSalesOrderParams } from './sourceOrderParams.mjs'
import {
  buildOrderContactSnapshot,
  buildSalesOrderCustomerSourceValues,
} from './sourcePartySnapshots.mjs'

test('masterDataOrderView: draft numbers use one shared date sequence rule', () => {
  const now = new Date('2026-06-18T10:00:00+08:00')

  assert.equal(
    buildSequentialDraftCode(
      [
        { order_no: 'SO-20260618-001' },
        { order_no: 'SO-20260618-009' },
        { order_no: 'SO-20260617-999' },
        { order_no: 'SIM-YOYOOSUN-TRIAL-SO001' },
      ],
      { prefix: 'SO', field: 'order_no', now }
    ),
    'SO-20260618-010'
  )

  assert.equal(
    buildSequentialDraftCode(
      [
        { purchase_order_no: 'PO-20260618-002' },
        { order_no: 'PO-20260618-099' },
      ],
      { prefix: 'PO', field: 'purchase_order_no', now }
    ),
    'PO-20260618-003'
  )

  assert.equal(
    buildSequentialDraftCode([], { prefix: 'SUP', field: 'code', now }),
    'SUP-20260618-001'
  )
  assert.equal(buildSequentialDraftCode([], { prefix: '', now }), '')
})

test('FL_sales_order_order_no__retains_order_no_snapshot masterDataOrderView: sales order params retain confirmed order no', () => {
  assert.deepEqual(
    buildSalesOrderParams({
      order_no: ' SO-20260618-010 ',
      customer_id: 3,
      order_date: '2026-06-30',
    }),
    {
      order_no: 'SO-20260618-010',
      currency: 'CNY',
      customer_id: 3,
      customer_snapshot: {},
      contact_snapshot: {},
      order_date: '2026-06-30',
    }
  )
})

test('FL_sales_order_order_no__prefills_order_no_from_blank masterDataOrderView: blank draft number is allocated by the server', () => {
  const params = buildSalesOrderParams({
    order_no: '   ',
    customer_id: 3,
    order_date: '2026-06-18',
  })
  assert.equal(Object.hasOwn(params, 'order_no'), false)
  assert.equal(params.customer_id, 3)
})

test('FL_sales_order_customer_snapshot__retains_customer_snapshot masterDataOrderView: sales order params retain customer source snapshot', () => {
  assert.deepEqual(
    buildSalesOrderParams({
      order_no: ' SO-CUST-001 ',
      customer_id: '3',
      customer_snapshot: {
        id: 3,
        code: ' C003 ',
        name: ' 客户三 ',
        short_name: ' 三号客户 ',
      },
    }),
    {
      order_no: 'SO-CUST-001',
      currency: 'CNY',
      customer_id: 3,
      customer_snapshot: {
        id: 3,
        code: ' C003 ',
        name: ' 客户三 ',
        short_name: ' 三号客户 ',
      },
      contact_snapshot: {},
    }
  )
})

test('FL_sales_order_customer_snapshot__prefills_customer_from_blank masterDataOrderView: customer source values rebuild customer snapshot from blank', () => {
  assert.deepEqual(
    buildSalesOrderCustomerSourceValues({
      id: '3',
      code: ' C003 ',
      name: ' 客户三 ',
      short_name: ' 三号客户 ',
      country_region: ' 中国 ',
      default_delivery_recipient: ' 王女士 ',
      default_delivery_phone: ' 13800000000 ',
      default_delivery_address: ' 上海仓 ',
      tax_no: 'not-copied',
    }),
    {
      customer_id: 3,
      customer_snapshot: {
        id: '3',
        code: 'C003',
        name: '客户三',
        short_name: '三号客户',
      },
      delivery_country_region: '中国',
      delivery_recipient: '王女士',
      delivery_phone: '13800000000',
      delivery_address: '上海仓',
    }
  )
})

test('FL_sales_order_customer_master_selection__syncs_customer_snapshot masterDataOrderView: customer master selection syncs business snapshot', () => {
  assert.deepEqual(
    buildSalesOrderParams({
      order_no: 'SO-CUST-002',
      ...buildSalesOrderCustomerSourceValues({
        id: 4,
        code: 'C004',
        name: '客户四',
      }),
    }),
    {
      order_no: 'SO-CUST-002',
      currency: 'CNY',
      customer_id: 4,
      customer_snapshot: {
        id: 4,
        code: 'C004',
        name: '客户四',
      },
      contact_snapshot: {},
    }
  )
})

test('FL_sales_order_customer_snapshot__clears_customer_on_source_clear masterDataOrderView: clearing customer source clears stale customer snapshot', () => {
  const currentOrder = {
    customer_id: 3,
    customer_snapshot: {
      id: 3,
      code: 'C003',
      name: '客户三',
    },
    customer_order_no: 'CUS-PO-001',
  }

  assert.deepEqual(
    {
      ...currentOrder,
      ...buildSalesOrderCustomerSourceValues(null),
    },
    {
      customer_id: undefined,
      customer_snapshot: {},
      customer_order_no: 'CUS-PO-001',
      delivery_country_region: '',
      delivery_recipient: '',
      delivery_phone: '',
      delivery_address: '',
    }
  )

  assert.deepEqual(
    {
      ...currentOrder,
      ...buildSalesOrderCustomerSourceValues({
        id: 5,
        code: 'C005',
        name: '客户五',
        country_region: '美国',
        default_delivery_recipient: 'Jane',
        default_delivery_phone: '+1 555 0100',
        default_delivery_address: 'New York Warehouse',
      }),
    },
    {
      customer_id: 5,
      customer_snapshot: {
        id: 5,
        code: 'C005',
        name: '客户五',
      },
      customer_order_no: 'CUS-PO-001',
      delivery_country_region: '美国',
      delivery_recipient: 'Jane',
      delivery_phone: '+1 555 0100',
      delivery_address: 'New York Warehouse',
    }
  )
})

test('FL_sales_order_customer_master_selection__clears_customer_snapshot masterDataOrderView: clearing customer master selection clears business snapshot', () => {
  assert.deepEqual(
    buildSalesOrderParams({
      order_no: 'SO-CUST-003',
      ...buildSalesOrderCustomerSourceValues(null),
    }),
    {
      order_no: 'SO-CUST-003',
      currency: 'CNY',
      customer_snapshot: {},
      contact_snapshot: {},
    }
  )
})

test('FL_sales_order_partner_contacts__syncs_contact_snapshot masterDataOrderView: partner contact fields sync to order contact snapshot', () => {
  const contactSnapshot = buildOrderContactSnapshot({
    contact_name: ' 王五 ',
    contact_phone: ' 0574-888888 ',
    contact_mobile: ' 13800000000 ',
    contact_email: ' buyer@example.com ',
    contact_title: ' 采购 ',
    note: 'not-copied',
  })
  assert.deepEqual(contactSnapshot, {
    name: '王五',
    phone: '0574-888888',
    mobile: '13800000000',
    email: 'buyer@example.com',
    title: '采购',
  })
  assert.deepEqual(
    buildSalesOrderParams({
      order_no: 'SO-CONTACT-001',
      customer_id: '3',
      customer_snapshot: { id: 3, name: '客户 A' },
      contact_snapshot: contactSnapshot,
    }),
    {
      order_no: 'SO-CONTACT-001',
      currency: 'CNY',
      customer_id: 3,
      customer_snapshot: { id: 3, name: '客户 A' },
      contact_snapshot: {
        name: '王五',
        phone: '0574-888888',
        mobile: '13800000000',
        email: 'buyer@example.com',
        title: '采购',
      },
    }
  )
})

test('FL_sales_order_partner_contacts__clears_contact_snapshot masterDataOrderView: clearing partner contact fields clears order contact snapshot', () => {
  const currentOrder = {
    order_no: 'SO-CONTACT-002',
    customer_id: 3,
    customer_snapshot: { id: 3, name: '客户 A' },
    contact_snapshot: {
      name: '王五',
      phone: '0574-888888',
      mobile: '13800000000',
      email: 'buyer@example.com',
      title: '采购',
    },
  }
  const clearedContactSnapshot = buildOrderContactSnapshot({
    contact_name: '',
    contact_phone: ' ',
    contact_mobile: '',
    contact_email: '',
    contact_title: '',
  })
  assert.deepEqual(clearedContactSnapshot, {})
  assert.deepEqual(
    buildSalesOrderParams({
      ...currentOrder,
      contact_snapshot: clearedContactSnapshot,
    }),
    {
      order_no: 'SO-CONTACT-002',
      currency: 'CNY',
      customer_id: 3,
      customer_snapshot: { id: 3, name: '客户 A' },
      contact_snapshot: {},
    }
  )
})

test('FL_sales_order_source_no__retains_customer_order_no_snapshot masterDataOrderView: sales order params retain customer source no', () => {
  assert.deepEqual(
    buildSalesOrderParams({
      order_no: 'SO-SRC-001',
      customer_id: 3,
      customer_order_no: ' CUS-PO-001 ',
      order_date: '2026-06-30',
    }),
    {
      order_no: 'SO-SRC-001',
      currency: 'CNY',
      customer_id: 3,
      customer_order_no: 'CUS-PO-001',
      customer_snapshot: {},
      contact_snapshot: {},
      order_date: '2026-06-30',
    }
  )
})

test('FL_sales_order_source_no__prefills_customer_order_no_from_blank masterDataOrderView: blank source no can be rebuilt before save', () => {
  const blankParams = buildSalesOrderParams({
    order_no: 'SO-SRC-002',
    customer_id: 3,
    customer_order_no: '',
    order_date: '2026-06-30',
  })
  assert.equal(
    Object.hasOwn(blankParams, 'customer_order_no'),
    false,
    'blank source no must not create a stale source snapshot'
  )

  assert.deepEqual(
    buildSalesOrderParams({
      order_no: 'SO-SRC-002',
      customer_id: 3,
      customer_order_no: ' CUS-PO-002 ',
      order_date: '2026-06-30',
    }),
    {
      order_no: 'SO-SRC-002',
      currency: 'CNY',
      customer_id: 3,
      customer_order_no: 'CUS-PO-002',
      customer_snapshot: {},
      contact_snapshot: {},
      order_date: '2026-06-30',
    }
  )
})

test('FL_sales_order_source_no__clears_customer_order_no_on_source_clear masterDataOrderView: clearing source no removes stale save param', () => {
  const params = buildSalesOrderParams({
    order_no: 'SO-SRC-003',
    customer_id: 3,
    customer_order_no: '   ',
    order_date: '2026-06-30',
  })

  assert.equal(
    Object.hasOwn(params, 'customer_order_no'),
    false,
    'cleared source no should rely on backend nil clear path'
  )
  assert.deepEqual(params, {
    order_no: 'SO-SRC-003',
    currency: 'CNY',
    customer_id: 3,
    customer_snapshot: {},
    contact_snapshot: {},
    order_date: '2026-06-30',
  })
})
