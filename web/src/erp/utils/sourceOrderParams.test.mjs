import assert from 'node:assert/strict'
import test from 'node:test'

import {
  BUSINESS_CURRENCY_OPTIONS,
  BUSINESS_ROUTE_PATHS,
} from './masterDataOrderView.mjs'
import {
  buildOutsourcingOrderItemParams,
  buildOutsourcingOrderParams,
  buildPurchaseOrderItemParams,
  buildPurchaseOrderParams,
  buildSalesOrderItemParams,
  buildSalesOrderParams,
} from './sourceOrderParams.mjs'
import {
  buildMasterDataParams,
  buildProcessParams,
  buildProductParams,
} from './masterDataParams.mjs'
import {
  contractPartySnapshotFromPrintTemplateDefaults,
  buildContractPartySnapshot,
} from './sourcePartySnapshots.mjs'
import {
  formatPaymentCondition,
  paymentConditionCompleteness,
} from './paymentConditions.mjs'

test('masterDataOrderView: params trim optional values without adding facts', () => {
  assert.equal(BUSINESS_ROUTE_PATHS.materials, '/erp/master/materials')
  assert.equal(BUSINESS_ROUTE_PATHS.processes, '/erp/engineering/processes')
  assert.equal(BUSINESS_ROUTE_PATHS.purchaseReceipts, '/erp/warehouse/inbound')
  assert.equal(BUSINESS_ROUTE_PATHS.productionOrders, '/erp/production/orders')
  assert.equal(
    BUSINESS_ROUTE_PATHS.processingContracts,
    '/erp/purchase/processing-contracts'
  )

  assert.deepEqual(
    buildMasterDataParams({
      code: ' C001 ',
      name: ' 客户 A ',
      short_name: ' ',
      default_payment_method: ' 现结 ',
      default_payment_term_days: 0,
      tax_no: '',
      note: ' 备注 ',
    }),
    {
      code: 'C001',
      name: '客户 A',
      default_payment_method: '现结',
      default_payment_term_days: 0,
      note: '备注',
    }
  )

  assert.deepEqual(
    buildMasterDataParams({
      code: ' SUP-001 ',
      name: ' 加工厂 ',
      address: ' 测试工业园 1 号 ',
      process_ids: ['3', 5],
    }),
    {
      code: 'SUP-001',
      name: '加工厂',
      address: '测试工业园 1 号',
      process_ids: [3, 5],
    }
  )

  assert.deepEqual(
    buildMasterDataParams({
      code: ' MAT001 ',
      name: ' 面料 ',
      supplier_item_no: ' 示例织造AB-001#-02#米白 ',
      category: ' fabric ',
      spec: ' 75D ',
      color: ' 米白 ',
      default_unit_id: '2',
      tax_no: ' ',
      note: '',
    }),
    {
      code: 'MAT001',
      name: '面料',
      supplier_item_no: '示例织造AB-001#-02#米白',
      category: 'fabric',
      spec: '75D',
      color: '米白',
      default_unit_id: 2,
    }
  )

  assert.deepEqual(
    buildProductParams({
      code: ' P001 ',
      name: ' 毛绒熊 ',
      style_no: ' BEAR-BASE ',
      customer_style_no: '',
      default_unit_id: '2',
    }),
    {
      code: 'P001',
      name: '毛绒熊',
      style_no: 'BEAR-BASE',
      default_unit_id: 2,
      unit_net_weight_g: null,
    }
  )

  assert.deepEqual(
    buildProcessParams({
      code: ' PROC-SEW ',
      name: ' 车缝 ',
      category: ' 委外车缝 ',
      production_route_operation_code: ' SEWING ',
      outsourcing_enabled: true,
      inhouse_enabled: false,
      note: ' ',
    }),
    {
      code: 'PROC-SEW',
      name: '车缝',
      category: '委外车缝',
      production_route_operation_code: 'SEWING',
      outsourcing_enabled: true,
      inhouse_enabled: false,
    }
  )

  assert.deepEqual(
    buildSalesOrderParams({
      order_no: ' SO001 ',
      customer_id: '3',
      order_date: '2026-05-31',
      planned_delivery_date: '',
      customer_snapshot: { id: 3, name: '客户 A' },
      sales_owner: ' 张三 ',
      contact_name: ' 李四 ',
      contact_phone: ' 0574-123456 ',
      contact_email: ' buyer@example.com ',
      payment_method: ' 月结 30 天 ',
      payment_term_days: '30',
      price_condition_note: ' 账期改短，单价已核对 ',
    }),
    {
      order_no: 'SO001',
      currency: 'CNY',
      customer_id: 3,
      customer_snapshot: { id: 3, name: '客户 A' },
      sales_owner: '张三',
      contact_snapshot: {
        name: '李四',
        phone: '0574-123456',
        email: 'buyer@example.com',
      },
      payment_method: '月结 30 天',
      payment_term_days: 30,
      price_condition_note: '账期改短，单价已核对',
      order_date: '2026-05-31',
    }
  )

  assert.deepEqual(
    buildSalesOrderParams({
      order_no: ' SO-FREIGHT ',
      customer_id: '3',
      freight_terms: ' EXCLUDED ',
      quoted_freight_amount: ' 88.500000 ',
      order_date: '2026-05-31',
    }),
    {
      order_no: 'SO-FREIGHT',
      currency: 'CNY',
      customer_id: 3,
      customer_snapshot: {},
      contact_snapshot: {},
      freight_terms: 'EXCLUDED',
      quoted_freight_amount: '88.500000',
      order_date: '2026-05-31',
    }
  )
  assert.equal(
    Object.hasOwn(
      buildSalesOrderParams({
        freight_terms: 'INCLUDED',
        quoted_freight_amount: '88.5',
      }),
      'quoted_freight_amount'
    ),
    false
  )

  assert.deepEqual(
    buildSalesOrderItemParams({
      line_no: '2',
      product_id: '5',
      product_sku_id: '8',
      unit_id: '1',
      product_name_snapshot: ' 玩具 ',
      ordered_quantity: '12.50',
      unit_price: ' 3.20 ',
    }),
    {
      line_no: 2,
      product_id: 5,
      product_sku_id: 8,
      unit_id: 1,
      product_name_snapshot: '玩具',
      ordered_quantity: '12.50',
      unit_price: '3.20',
      amount: '40.00',
    }
  )

  assert.deepEqual(
    buildSalesOrderItemParams(
      {
        line_no: '9',
        product_id: '5',
        unit_id: '1',
        ordered_quantity: '2',
      },
      { line_no: 3 }
    ),
    {
      line_no: 3,
      product_id: 5,
      unit_id: 1,
      ordered_quantity: '2',
    }
  )

  assert.deepEqual(
    buildContractPartySnapshot({
      buyerCompany: ' 永绅 ',
      buyerContact: ' 采购负责人 ',
      buyerPhone: '0769-00000001',
      buyerAddress: '',
      supplierName: '不应进入源单甲方快照',
    }),
    {
      buyerCompany: '永绅',
      buyerContact: '采购负责人',
      buyerPhone: '0769-00000001',
    }
  )

  assert.deepEqual(
    contractPartySnapshotFromPrintTemplateDefaults(
      {
        templates: [
          {
            template_key: 'material-purchase-contract',
            party_defaults: {
              buyerCompany: '永绅',
              buyerContact: '采购负责人',
              buyerPhone: '0769-00000001',
              buyerAddress: '东莞-茶山',
              buyerSigner: '试用采购负责人',
            },
          },
        ],
      },
      'material-purchase-contract'
    ),
    {
      buyerCompany: '永绅',
      buyerContact: '采购负责人',
      buyerPhone: '0769-00000001',
      buyerAddress: '东莞-茶山',
      buyerSigner: '试用采购负责人',
    }
  )

  assert.deepEqual(
    buildPurchaseOrderParams({
      purchase_order_no: ' PO001 ',
      supplier_id: '7',
      supplier_purchase_order_no: '',
      supplier_snapshot: { id: 7, name: '供应商 A' },
      contract_party_snapshot: {
        buyerCompany: ' 永绅 ',
        buyerContact: '采购负责人',
        buyerPhone: '',
      },
      purchase_date: '2026-06-16',
      expected_arrival_date: '',
    }),
    {
      purchase_order_no: 'PO001',
      currency: 'CNY',
      supplier_id: 7,
      supplier_snapshot: { id: 7, name: '供应商 A' },
      contract_party_snapshot: {
        buyerCompany: '永绅',
        buyerContact: '采购负责人',
      },
      purchase_date: '2026-06-16',
    }
  )

  assert.deepEqual(
    buildPurchaseOrderItemParams({
      line_no: '1',
      material_id: '12',
      unit_id: '2',
      material_name_snapshot: ' 面料 ',
      purchased_quantity: '10',
      unit_price: '',
      amount: '',
      expected_arrival_date: '',
    }),
    {
      line_no: 1,
      material_id: 12,
      unit_id: 2,
      material_name_snapshot: '面料',
      purchased_quantity: '10',
    }
  )

  assert.deepEqual(
    buildPurchaseOrderItemParams(
      {
        line_no: '8',
        material_id: '12',
        unit_id: '2',
        purchased_quantity: '10',
      },
      { line_no: 2 }
    ),
    {
      line_no: 2,
      material_id: 12,
      unit_id: 2,
      purchased_quantity: '10',
    }
  )

  assert.deepEqual(
    buildOutsourcingOrderParams({
      outsourcing_order_no: ' OUT-001 ',
      supplier_id: '7',
      supplier_snapshot: { id: 7, name: '加工厂 A' },
      contract_party_snapshot: {
        buyerCompany: ' 永绅 ',
        buyerContact: '委外负责人',
      },
      source_order_no: ' SO-001 ',
      order_date: '2026-06-17',
      expected_return_date: '',
      note: ' ',
    }),
    {
      outsourcing_order_no: 'OUT-001',
      currency: 'CNY',
      supplier_id: 7,
      supplier_snapshot: { id: 7, name: '加工厂 A' },
      contract_party_snapshot: {
        buyerCompany: '永绅',
        buyerContact: '委外负责人',
      },
      source_order_no: 'SO-001',
      order_date: '2026-06-17',
    }
  )

  assert.deepEqual(
    buildOutsourcingOrderItemParams({
      line_no: '1',
      subject_type: ' product ',
      product_id: '12',
      product_sku_id: '34',
      process_id: '8',
      unit_id: '2',
      sku_code_snapshot: ' SKU-RED-M ',
      product_order_no_snapshot: ' SO-26001 ',
      product_name_snapshot: ' 半成品 ',
      process_name_snapshot: ' 车缝 ',
      process_category_snapshot: ' 委外 ',
      outsourcing_quantity: '10',
      unit_price: '3.5',
      amount: '',
      expected_return_date: '',
    }),
    {
      line_no: 1,
      subject_type: 'PRODUCT',
      product_id: 12,
      product_sku_id: 34,
      process_id: 8,
      unit_id: 2,
      sku_code_snapshot: 'SKU-RED-M',
      product_order_no_snapshot: 'SO-26001',
      product_name_snapshot: '半成品',
      process_name_snapshot: '车缝',
      process_category_snapshot: '委外',
      outsourcing_quantity: '10',
      unit_price: '3.5',
    }
  )

  assert.deepEqual(
    buildOutsourcingOrderItemParams(
      {
        line_no: '7',
        subject_type: 'PRODUCT',
        product_id: '12',
        process_id: '8',
        unit_id: '2',
        outsourcing_quantity: '10',
      },
      { line_no: 2 }
    ),
    {
      line_no: 2,
      subject_type: 'PRODUCT',
      product_id: 12,
      process_id: 8,
      unit_id: 2,
      outsourcing_quantity: '10',
    }
  )
})

test('masterDataOrderView: payment condition display preserves saved zero-day and month-end terms', () => {
  assert.equal(formatPaymentCondition({ payment_term_days: 0 }), '发生即到期')
  assert.equal(
    formatPaymentCondition({
      payment_method: '月结 30 天',
      payment_term_days: 30,
    }),
    '月结 30 天'
  )
})

test('masterDataOrderView: source orders share finite currency and explicit term contracts', () => {
  assert.deepEqual(BUSINESS_CURRENCY_OPTIONS, [
    { value: 'CNY', label: '人民币（CNY）' },
    { value: 'USD', label: '美元（USD）' },
    { value: 'HKD', label: '港币（HKD）' },
  ])

  assert.equal(buildSalesOrderParams({}).currency, 'CNY')
  assert.equal(buildSalesOrderParams({ currency: ' usd ' }).currency, 'USD')
  assert.deepEqual(
    buildPurchaseOrderParams(
      { currency: 'hkd', payment_term_days: '30' },
      { id: 7 }
    ),
    {
      id: 7,
      currency: 'HKD',
      supplier_id: 0,
      supplier_snapshot: {},
      payment_term_days: 30,
    }
  )
  assert.equal(
    buildOutsourcingOrderParams(
      { currency: 'cny', payment_term_days: 0 },
      { id: 8 }
    ).payment_term_days,
    0
  )
  for (const build of [
    buildSalesOrderParams,
    buildPurchaseOrderParams,
    buildOutsourcingOrderParams,
  ]) {
    assert.throws(() => build({}, { id: 1 }), /币种必须明确选择/u)
    assert.throws(() => build({ currency: 'EUR' }), /币种必须明确选择/u)
  }
})

test('masterDataOrderView: payment condition completeness requires method and cycle as a pair', () => {
  assert.deepEqual(paymentConditionCompleteness({}), {
    hasMethod: false,
    hasTermDays: false,
    methodRequired: false,
    termDaysRequired: false,
  })
  assert.deepEqual(
    paymentConditionCompleteness({ method: '现结', termDays: 0 }),
    {
      hasMethod: true,
      hasTermDays: true,
      methodRequired: false,
      termDaysRequired: false,
    }
  )
  assert.equal(
    paymentConditionCompleteness({ method: '30天月结' }).termDaysRequired,
    true
  )
  assert.equal(
    paymentConditionCompleteness({ termDays: 30 }).methodRequired,
    true
  )
})
