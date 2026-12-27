import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildMaterialDraftCode,
  formatProductUnitNetWeight,
  buildTextSelectOptions,
  buildUnitSelectOptions,
  formatUnitDisplayName,
  formatUnitShortDisplayName,
  inferDefaultUnitID,
  inferProductDefaultUnitID,
} from './masterDataOrderView.mjs'
import {
  buildOutsourcingOrderItemParams,
  buildOutsourcingOrderParams,
  buildPurchaseOrderParams,
  buildSalesOrderParams,
} from './sourceOrderParams.mjs'
import { OUTSOURCING_ORDER_SUBJECT_TYPES } from './sourceOrderLineValues.mjs'
import {
  buildMasterDataParams,
  buildProcessParams,
  buildProductParams,
  buildProductSKUParams,
} from './masterDataParams.mjs'

test('masterDataOrderView: blank supplier item numbers clear without falling back to system code', () => {
  for (const supplier_item_no of [null, '', '   ']) {
    assert.deepEqual(
      buildMasterDataParams({ code: 'MAT-1', supplier_item_no }),
      { code: 'MAT-1' }
    )
  }
})

test('FL_product_master_style_no__retains_style_no_snapshot masterDataOrderView: product master params retain style no fields', () => {
  assert.deepEqual(
    buildProductParams({
      code: ' P-STYLE-001 ',
      name: ' 款式毛绒熊 ',
      style_no: ' BEAR-2026 ',
      customer_style_no: ' YOYOO-BEAR-01 ',
      default_unit_id: '2',
      unit_net_weight_g: ' 425.000000 ',
    }),
    {
      code: 'P-STYLE-001',
      name: '款式毛绒熊',
      style_no: 'BEAR-2026',
      customer_style_no: 'YOYOO-BEAR-01',
      default_unit_id: 2,
      unit_net_weight_g: '425.000000',
    }
  )
})

test('masterDataOrderView: blank product unit net weight is an explicit null', () => {
  assert.deepEqual(
    buildProductParams({
      code: 'P-WEIGHT-UNKNOWN',
      name: '未维护单重产品',
      default_unit_id: 2,
      unit_net_weight_g: ' ',
    }),
    {
      code: 'P-WEIGHT-UNKNOWN',
      name: '未维护单重产品',
      default_unit_id: 2,
      unit_net_weight_g: null,
    }
  )
})

test('order form snapshots keep explicit clears and reject malformed supplied snapshots', () => {
  for (const [build, field] of [
    [buildSalesOrderParams, 'customer_snapshot'],
    [buildSalesOrderParams, 'contact_snapshot'],
    [buildPurchaseOrderParams, 'supplier_snapshot'],
    [buildPurchaseOrderParams, 'contract_party_snapshot'],
    [buildOutsourcingOrderParams, 'supplier_snapshot'],
    [buildOutsourcingOrderParams, 'contract_party_snapshot'],
  ]) {
    for (const value of [[], false, 'bad', 0]) {
      assert.throws(() => build({ [field]: value }), /单据信息格式有误/u)
    }
    assert.deepEqual(build({ [field]: null })[field], {})
  }
  assert.deepEqual(
    buildSalesOrderParams({ contact_snapshot: null, contact_name: '旧联系人' })
      .contact_snapshot,
    {}
  )
  assert.deepEqual(
    buildSalesOrderParams({ contact_name: '当前联系人' }).contact_snapshot,
    { name: '当前联系人' }
  )
  assert.throws(
    () =>
      buildPurchaseOrderParams(
        { supplier_snapshot: {} },
        { supplier_snapshot: 'bad' }
      ),
    /单据信息格式有误/u
  )
})

test('SKU and outsourcing reference pickers distinguish an empty selection from a malformed reference', () => {
  for (const value of [undefined, null, '']) {
    assert.equal(
      Object.hasOwn(
        buildProductSKUParams({ default_unit_id: value }),
        'default_unit_id'
      ),
      false
    )
  }
  for (const value of [0, -1, 1.5, true, 'text', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(
      () => buildProductSKUParams({ default_unit_id: value }),
      /所选档案编号无效/u
    )
    assert.throws(
      () =>
        buildOutsourcingOrderItemParams({
          subject_type: OUTSOURCING_ORDER_SUBJECT_TYPES.PRODUCT,
          product_id: 1,
          product_sku_id: value,
        }),
      /所选档案编号无效/u
    )
  }
  for (const value of [23, true, {}, []]) {
    assert.throws(
      () => buildProductSKUParams({ color: value }),
      /规格资料须填写文本/u
    )
  }
  assert.equal(buildProductSKUParams({ color: ' 红 ' }).color, '红')
  assert.equal(
    Object.hasOwn(buildProductSKUParams({ color: '  ' }), 'color'),
    false
  )
})

test('process form defaults apply only to empty values and preserve supplied types for RPC validation', () => {
  assert.equal(buildProcessParams({}).inhouse_enabled, true)
  assert.equal(buildProcessParams({}).outsourcing_enabled, false)
  assert.equal(
    buildProcessParams({ inhouse_enabled: false }).inhouse_enabled,
    false
  )
  assert.equal(
    buildProcessParams({ outsourcing_enabled: true }).outsourcing_enabled,
    true
  )
  assert.equal(
    buildProcessParams({ inhouse_enabled: 'false' }).inhouse_enabled,
    'false'
  )
  assert.equal(
    buildProcessParams({ outsourcing_enabled: 1 }).outsourcing_enabled,
    1
  )
})

test('masterDataOrderView: SKU unit net weight remains a decimal string and blank clears it explicitly', () => {
  assert.deepEqual(
    buildProductSKUParams({
      product_id: '7',
      sku_code: ' SKU-WEIGHT-001 ',
      default_unit_id: '2',
      unit_net_weight_g: ' 375.000000 ',
    }),
    {
      product_id: 7,
      sku_code: 'SKU-WEIGHT-001',
      default_unit_id: 2,
      unit_net_weight_g: '375.000000',
    }
  )
  assert.deepEqual(
    buildProductSKUParams({
      product_id: '7',
      sku_code: 'SKU-WEIGHT-001',
      unit_net_weight_g: ' ',
    }),
    {
      product_id: 7,
      sku_code: 'SKU-WEIGHT-001',
      unit_net_weight_g: null,
    }
  )
})

test('masterDataOrderView: product unit net weight uses the selected default unit label', () => {
  assert.equal(formatProductUnitNetWeight('425'), '425 克')
  assert.equal(formatProductUnitNetWeight(null), '-')
})

test('FL_product_master_style_no__prefills_from_blank_source masterDataOrderView: blank product style no can rebuild before save', () => {
  assert.deepEqual(
    buildProductParams({
      code: ' P-STYLE-002 ',
      name: ' 空白款式 ',
      style_no: ' ',
      customer_style_no: '',
    }),
    {
      code: 'P-STYLE-002',
      name: '空白款式',
      unit_net_weight_g: null,
    }
  )

  assert.deepEqual(
    buildProductParams({
      code: ' P-STYLE-002 ',
      name: ' 空白款式 ',
      style_no: ' RABBIT-2026 ',
      customer_style_no: ' YOYOO-RABBIT-01 ',
    }),
    {
      code: 'P-STYLE-002',
      name: '空白款式',
      style_no: 'RABBIT-2026',
      customer_style_no: 'YOYOO-RABBIT-01',
      unit_net_weight_g: null,
    }
  )
})

test('masterDataOrderView: unit display shares concise labels, sorting and alias search', () => {
  const units = [
    { id: 12, code: 'YD', name: '码', precision: 6, is_active: true },
    { id: 13, code: 'EA', name: '个', precision: 0, is_active: true },
    { id: 15, code: 'KG', name: '千克', precision: 3, is_active: true },
    { id: 14, code: 'BOX', name: '箱', precision: 0, is_active: false },
  ]
  const byID = new Map(units.map((unit) => [unit.id, unit]))
  assert.equal(formatUnitDisplayName(12, byID), '码')
  assert.equal(formatUnitShortDisplayName(15, byID), '千克')
  assert.equal(formatUnitDisplayName(undefined, byID), '-')
  assert.equal(formatUnitDisplayName(99, byID), '单位已关联')
  const options = buildUnitSelectOptions(units)
  assert.deepEqual(
    options.map(({ value, label, precision }) => ({ value, label, precision })),
    [
      { value: 13, label: '个', precision: 0 },
      { value: 12, label: '码', precision: 6 },
      { value: 15, label: '千克', precision: 3 },
    ]
  )
  assert.match(options[0].searchText, /PCS/)
  assert.match(options[1].searchText, /Y/)
  assert.match(options[2].searchText, /kg/)
})

test('masterDataOrderView: material create helpers reduce repetitive manual entry', () => {
  const records = [
    {
      code: 'MAT-20260618-001',
      category: '面料',
      color: '米白',
      default_unit_id: 12,
    },
    {
      code: 'MAT-20260618-002',
      category: '填充',
      color: '米白',
      default_unit_id: 12,
    },
    {
      code: 'SIM-OLD-CODE',
      category: '面料',
      color: '浅灰',
      default_unit_id: 13,
    },
  ]
  const unitOptions = [
    { value: 12, label: '米（M）' },
    { value: 13, label: 'PCS' },
  ]

  assert.equal(
    buildMaterialDraftCode(records, new Date('2026-06-18T10:00:00+08:00')),
    'MAT-20260618-003'
  )
  assert.deepEqual(buildTextSelectOptions(records, 'category'), [
    { value: '面料', label: '面料' },
    { value: '填充', label: '填充' },
  ])
  assert.deepEqual(buildTextSelectOptions(records, 'color'), [
    { value: '米白', label: '米白' },
    { value: '浅灰', label: '浅灰' },
  ])
  assert.equal(inferDefaultUnitID(records, unitOptions), 12)
  assert.equal(inferDefaultUnitID([], unitOptions), 12)
  assert.equal(
    inferProductDefaultUnitID(records, [
      { value: 12, label: '千克（KG）' },
      { value: 13, label: '件（PCS）' },
    ]),
    13
  )
  assert.equal(inferProductDefaultUnitID(records, unitOptions), 13)
  assert.equal(
    inferProductDefaultUnitID(records, [
      { value: 12, label: '米（M）' },
      { value: 15, label: '千克（KG）' },
    ]),
    12
  )
})
