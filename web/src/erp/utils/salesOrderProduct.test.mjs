import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { buildSalesOrderItemParams } from './sourceOrderParams.mjs'
import { buildSalesOrderItemSourceValuesFromSKU } from './sourceOrderLineValues.mjs'

test('FL_sales_order_item_source_snapshot__retains_product_sku_snapshots masterDataOrderView: sales order item params retain product SKU source snapshots', () => {
  assert.deepEqual(
    buildSalesOrderItemParams({
      line_no: '4',
      product_id: '12',
      product_sku_id: '34',
      unit_id: '2',
      product_code_snapshot: ' SKU-001 ',
      product_name_snapshot: ' 坐姿小熊 ',
      color_snapshot: ' 棕色 ',
      ordered_quantity: '6',
    }),
    {
      line_no: 4,
      product_id: 12,
      product_sku_id: 34,
      unit_id: 2,
      product_code_snapshot: 'SKU-001',
      product_name_snapshot: '坐姿小熊',
      color_snapshot: '棕色',
      ordered_quantity: '6',
    }
  )

  assert.deepEqual(
    buildSalesOrderItemParams({
      line_no: '5',
      product_id: '12',
      product_sku_id: '34',
      unit_id: '2',
      product_code_snapshot: '',
      product_name_snapshot: '   ',
      color_snapshot: '',
      ordered_quantity: '6',
    }),
    {
      line_no: 5,
      product_id: 12,
      product_sku_id: 34,
      unit_id: 2,
      ordered_quantity: '6',
    }
  )
})

test('masterDataOrderView: editing does not infer a SKU for a historical unallocated line', () => {
  const params = buildSalesOrderItemParams({
    line_no: 6,
    product_id: 12,
    product_sku_id: null,
    unit_id: 2,
    product_code_snapshot: '',
    product_name_snapshot: '历史未分规格产品',
    color_snapshot: '',
    ordered_quantity: '6',
  })

  assert.deepEqual(params, {
    line_no: 6,
    product_id: 12,
    unit_id: 2,
    product_name_snapshot: '历史未分规格产品',
    ordered_quantity: '6',
  })
  assert.equal(Object.hasOwn(params, 'product_sku_id'), false)

  const formSource = readFileSync(
    new URL('../components/sales-orders/SalesOrderForm.jsx', import.meta.url),
    'utf8'
  )
  assert.doesNotMatch(formSource, /function findOrderLineSKU\b/u)
  assert.doesNotMatch(
    formSource,
    /const matchedSKU = findOrderLineSKU[\s\S]*product_sku_id: matchedSKU\.id/u
  )
  assert.match(
    formSource,
    /name=\{\[field\.name, 'product_sku_id'\]\}[\s\S]*onChange=\{\(value, option\) => \{[\s\S]*setOrderLineSourceFromSKU\(form, field\.name, sku\)/u
  )
})

test('FL_sales_order_item_source_snapshot__prefills_product_sku_from_blank masterDataOrderView: SKU source values rebuild product snapshots from blank', () => {
  assert.deepEqual(
    buildSalesOrderItemSourceValuesFromSKU({
      id: '34',
      product_id: '12',
      default_unit_id: '2',
      sku_code: ' SKU-001 ',
      sku_name: ' 坐姿小熊 ',
      customer_sku: 'CUS-001',
      barcode: 'BAR-001',
      color: ' 棕色 ',
    }),
    {
      product_sku_id: 34,
      product_id: 12,
      unit_id: 2,
      product_code_snapshot: 'SKU-001',
      product_name_snapshot: '坐姿小熊',
      color_snapshot: '棕色',
    }
  )

  assert.deepEqual(
    buildSalesOrderItemSourceValuesFromSKU({
      id: 35,
      product_id: 13,
      default_unit_id: 3,
      sku_code: '',
      sku_name: '',
      customer_sku: ' 客户款-35 ',
      barcode: 'BAR-035',
      color: '',
    }),
    {
      product_sku_id: 35,
      product_id: 13,
      unit_id: 3,
      product_code_snapshot: '',
      product_name_snapshot: '客户款-35',
      color_snapshot: '',
    }
  )
})

test('FL_sales_order_product_description__mirrors_sku_description_snapshot masterDataOrderView: product description mirrors SKU name with controlled fallbacks', () => {
  assert.deepEqual(
    buildSalesOrderItemSourceValuesFromSKU({
      id: '41',
      product_id: '14',
      default_unit_id: '2',
      sku_code: 'SKU-DESC-001',
      sku_name: ' 坐姿小熊中文描述 ',
      customer_sku: 'CUS-DESC-001',
      barcode: 'BAR-DESC-001',
      color: '浅棕',
    }),
    {
      product_sku_id: 41,
      product_id: 14,
      unit_id: 2,
      product_code_snapshot: 'SKU-DESC-001',
      product_name_snapshot: '坐姿小熊中文描述',
      color_snapshot: '浅棕',
    }
  )

  assert.equal(
    buildSalesOrderItemSourceValuesFromSKU({
      id: 42,
      product_id: 14,
      sku_name: '',
      customer_sku: ' 客户款描述-42 ',
      barcode: 'BAR-DESC-042',
    }).product_name_snapshot,
    '客户款描述-42'
  )
  assert.equal(
    buildSalesOrderItemSourceValuesFromSKU({
      id: 43,
      product_id: 14,
      sku_name: ' ',
      customer_sku: '',
      barcode: ' BAR-DESC-043 ',
    }).product_name_snapshot,
    'BAR-DESC-043'
  )

  const params = buildSalesOrderItemParams({
    line_no: 6,
    product_id: 14,
    product_sku_id: 41,
    unit_id: 2,
    product_code_snapshot: 'SKU-DESC-001',
    product_name_snapshot: '坐姿小熊中文描述',
    ordered_quantity: '12',
  })
  assert.equal(params.product_name_snapshot, '坐姿小熊中文描述')
  assert.equal(Object.hasOwn(params, 'product_description_snapshot'), false)
  assert.equal(Object.hasOwn(params, 'product_description'), false)
})

test('FL_sales_order_product_master_selection__syncs_product_sku_selection masterDataOrderView: SKU master selection syncs product ids and unit', () => {
  assert.deepEqual(
    buildSalesOrderItemSourceValuesFromSKU({
      id: '34',
      product_id: '12',
      default_unit_id: '2',
      sku_code: ' SKU-001 ',
      sku_name: ' 坐姿小熊 ',
      color: ' 棕色 ',
    }),
    {
      product_sku_id: 34,
      product_id: 12,
      unit_id: 2,
      product_code_snapshot: 'SKU-001',
      product_name_snapshot: '坐姿小熊',
      color_snapshot: '棕色',
    }
  )
})

test('FL_sales_order_product_master_selection__clears_product_sku_selection masterDataOrderView: clearing SKU master selection clears product ids and unit', () => {
  const currentLine = {
    product_sku_id: 34,
    product_id: 12,
    unit_id: 2,
    product_code_snapshot: 'SKU-001',
    product_name_snapshot: '坐姿小熊',
    color_snapshot: '棕色',
    ordered_quantity: '6',
  }

  assert.deepEqual(
    {
      ...currentLine,
      ...buildSalesOrderItemSourceValuesFromSKU(null),
    },
    {
      product_sku_id: undefined,
      product_id: undefined,
      unit_id: undefined,
      product_code_snapshot: '',
      product_name_snapshot: '',
      color_snapshot: '',
      ordered_quantity: '6',
    }
  )
})

test('FL_sales_order_item_source_snapshot__clears_product_sku_on_source_clear masterDataOrderView: clearing SKU source clears stale product snapshots', () => {
  const currentLine = {
    product_sku_id: 34,
    product_id: 12,
    unit_id: 2,
    product_code_snapshot: 'SKU-001',
    product_name_snapshot: '坐姿小熊',
    color_snapshot: '棕色',
    ordered_quantity: '6',
  }

  assert.deepEqual(
    {
      ...currentLine,
      ...buildSalesOrderItemSourceValuesFromSKU(null),
    },
    {
      product_sku_id: undefined,
      product_id: undefined,
      unit_id: undefined,
      product_code_snapshot: '',
      product_name_snapshot: '',
      color_snapshot: '',
      ordered_quantity: '6',
    }
  )
  const clearedParams = buildSalesOrderItemParams({
    line_no: 1,
    ordered_quantity: '6',
    ...buildSalesOrderItemSourceValuesFromSKU(null),
  })
  assert.equal(
    Object.hasOwn(clearedParams, 'product_sku_id'),
    false,
    'cleared SKU source must not serialize product_sku_id as 0'
  )
  assert.equal(
    Object.hasOwn(clearedParams, 'product_id'),
    false,
    'cleared SKU source must not serialize product_id as 0'
  )
  assert.equal(
    Object.hasOwn(clearedParams, 'unit_id'),
    false,
    'cleared SKU source must not serialize unit_id as 0'
  )
  assert.deepEqual(clearedParams, {
    line_no: 1,
    ordered_quantity: '6',
  })

  assert.deepEqual(
    {
      ...currentLine,
      ...buildSalesOrderItemSourceValuesFromSKU({
        id: 36,
        product_id: 15,
        default_unit_id: 4,
        sku_code: 'SKU-NEW',
        sku_name: '趴姿小熊',
        color: '米白',
      }),
    },
    {
      product_sku_id: 36,
      product_id: 15,
      unit_id: 4,
      product_code_snapshot: 'SKU-NEW',
      product_name_snapshot: '趴姿小熊',
      color_snapshot: '米白',
      ordered_quantity: '6',
    }
  )
})
