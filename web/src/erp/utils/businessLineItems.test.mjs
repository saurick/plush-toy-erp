import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  buildShipmentProductChangePatch,
  buildShipmentSKUChangePatch,
  buildShipmentSourceItemChangePatch,
  buildPurchaseReceiptItemParams,
  buildShipmentItemParams,
  createBlankPurchaseReceiptItem,
  createDuplicatedDraftLineItem,
  createShipmentItemFromSalesOrderItem,
  filterShipmentInventoryLotOptions,
  filterShipmentProductSKUOptions,
  formatQuantity,
  isBlankPurchaseOrderDraftLine,
  isBlankShipmentItem,
  withoutBlankPurchaseOrderDraftLines,
} from './businessLineItems.mjs'

const styleRoots = ['../styles', '../components'].map((directory) =>
  fileURLToPath(new URL(directory, import.meta.url))
)
const shipmentModalPath = fileURLToPath(
  new URL('../components/shipments/ShipmentEditor.jsx', import.meta.url)
)

test('purchase draft lines: only untouched new rows are blank, ignoring automatic line numbers', () => {
  assert.equal(isBlankPurchaseOrderDraftLine({}), true)
  assert.equal(isBlankPurchaseOrderDraftLine({
    line_no: 7,
    material_id: undefined,
    unit_id: null,
    purchased_quantity: '',
    unit_price: '',
    note: ' \n\t ',
  }), true)
  assert.equal(isBlankPurchaseOrderDraftLine({ id: 21, line_no: 1 }), false)
  assert.equal(isBlankPurchaseOrderDraftLine({ line_status: 'open' }), false)
  assert.equal(isBlankPurchaseOrderDraftLine({ future_business_field: '保留' }), false)
})

test('purchase draft lines: every purchase field protects partial input including numeric zero', () => {
  const values = {
    material_id: 3,
    unit_id: 4,
    material_code_snapshot: 'MAT-1',
    material_name_snapshot: '布料',
    color_snapshot: '蓝色',
    product_order_no_snapshot: 'SO-1',
    product_no_snapshot: 'PRODUCT-1',
    product_name_snapshot: '玩具',
    purchased_quantity: '0',
    unit_price: 0,
    amount: '0.00',
    expected_arrival_date: '2026-11-02',
    note: '待核对单位',
  }
  for (const [key, value] of Object.entries(values)) {
    assert.equal(isBlankPurchaseOrderDraftLine({ line_no: 1, [key]: value }), false, key)
  }
})

test('purchase draft lines: cleanup preserves row order, identities and the original undo snapshot', () => {
  const saved = { id: 21, line_no: 8 }
  const partial = { line_no: 9, purchased_quantity: '2', note: '尚未选料' }
  const selected = { material_id: 3, unit_id: 4, material_name_snapshot: '布料' }
  const lines = [{ line_no: 1 }, saved, { line_no: 2, note: '' }, partial, selected]
  const original = structuredClone(lines)
  const retained = withoutBlankPurchaseOrderDraftLines(lines)
  assert.deepEqual(retained, [saved, partial, selected])
  assert.equal(retained[0] === saved, true)
  assert.equal(retained[1] === partial, true)
  assert.deepEqual(lines, original)
  assert.deepEqual(withoutBlankPurchaseOrderDraftLines([{ line_no: 1 }]), [])
})

function listCSSFiles(directory) {
  return readdirSync(directory).flatMap((entry) => {
    const filePath = join(directory, entry)
    if (statSync(filePath).isDirectory()) return listCSSFiles(filePath)
    return filePath.endsWith('.css') ? [filePath] : []
  })
}

function declarationMap(block) {
  return new Map(
    block
      .split(';')
      .map((declaration) => declaration.trim())
      .filter(Boolean)
      .map((declaration) => {
        const separator = declaration.indexOf(':')
        return [
          declaration.slice(0, separator).trim(),
          declaration.slice(separator + 1).trim(),
        ]
      })
      .filter(([property]) => property)
  )
}

function cssRulesTargetingClass(cssSource, className) {
  const escapedClassName = className.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const rulePattern = new RegExp(
    `([^{}]*${escapedClassName}(?![\\w-])[^{}]*)\\{([^{}]*)\\}`,
    'gu'
  )
  const targetPattern = new RegExp(
    `${escapedClassName}(?![\\w-])\\)*(?:[:\\[].*)?$`,
    'u'
  )

  return Array.from(cssSource.matchAll(rulePattern)).flatMap((match) => {
    const declarations = declarationMap(match[2])
    return match[1]
      .split(',')
      .map((selector) => selector.replace(/\/\*[\s\S]*?\*\//gu, '').trim())
      .filter((selector) => targetPattern.test(selector))
      .map((selector) => ({ declarations, selector }))
  })
}

const horizontalLayoutContracts = [
  {
    className: '.erp-sales-order-lines-form__list',
    expected: {
      width: '100%',
      'min-width': '0',
      'max-width': '100%',
      overflow: 'auto',
    },
    forbiddenInBase: ['height', 'max-height', 'overflow-x', 'overscroll-behavior'],
    protectedProperties: [
      'width',
      'min-width',
      'max-width',
      'overflow',
      'overflow-x',
      'height',
      'max-height',
      'overflow-y',
    ],
  },
  {
    className: '.erp-sales-order-lines-form__row',
    // tbody 使用原生表格布局，不需要空的 CSS 基线。
    baseRuleCount: 0,
    expected: {},
    forbiddenInBase: ['width', 'min-width', 'max-width', 'height', 'max-height', 'overflow', 'overflow-x', 'overflow-y'],
    protectedProperties: [
      'width',
      'min-width',
      'max-width',
      'overflow',
      'overflow-x',
    ],
  },
  {
    className: '.erp-line-item-table',
    expected: {
      width: '100%',
      'table-layout': 'fixed',
    },
    forbiddenInBase: ['max-height', 'height', 'overflow', 'overflow-x', 'overflow-y'],
    protectedProperties: [
      'width',
      'min-width',
      'max-width',
      'overflow',
      'overflow-x',
    ],
  },
]

function findPageLevelOverrides(rules, contract) {
  return rules.flatMap((rule) => {
    if (rule.selector === contract.className) return []
    return contract.protectedProperties
      .filter((property) => rule.declarations.has(property))
      .map((property) => ({
        filePath: rule.filePath,
        property,
        selector: rule.selector,
        value: rule.declarations.get(property),
      }))
  })
}

test('businessLineItems: CSS guard detects page-level row geometry overrides', () => {
  const rowContract = horizontalLayoutContracts.find(
    (contract) => contract.className === '.erp-sales-order-lines-form__row'
  )
  const rules = cssRulesTargetingClass(
    `
      .erp-bom-modal-items .erp-sales-order-lines-form__row {
        width: 100%;
        max-width: 100%;
      }
      .erp-sales-order-lines-form__row .ant-form-item {
        width: 180px;
      }
      .erp-bom-modal-items :where(.erp-sales-order-lines-form__row) {
        overflow: hidden;
      }
    `,
    rowContract.className
  ).map((rule) => ({ ...rule, filePath: 'synthetic.css' }))

  assert.deepEqual(findPageLevelOverrides(rules, rowContract), [
    {
      filePath: 'synthetic.css',
      property: 'width',
      selector: '.erp-bom-modal-items .erp-sales-order-lines-form__row',
      value: '100%',
    },
    {
      filePath: 'synthetic.css',
      property: 'max-width',
      selector: '.erp-bom-modal-items .erp-sales-order-lines-form__row',
      value: '100%',
    },
    {
      filePath: 'synthetic.css',
      property: 'overflow',
      selector: '.erp-bom-modal-items :where(.erp-sales-order-lines-form__row)',
      value: 'hidden',
    },
  ])
})

test('businessLineItems: shared table owns horizontal geometry without a second vertical scroller', () => {
  const cssFiles = styleRoots.flatMap(listCSSFiles)

  for (const contract of horizontalLayoutContracts) {
    const rules = cssFiles.flatMap((filePath) =>
      cssRulesTargetingClass(
        readFileSync(filePath, 'utf8'),
        contract.className
      ).map((rule) => ({ ...rule, filePath }))
    )
    const baseRules = rules.filter(
      (rule) => rule.selector === contract.className
    )

    assert.equal(
      baseRules.length,
      contract.baseRuleCount ?? 1,
      `${contract.className} 的共享基线规则数量必须为 ${contract.baseRuleCount ?? 1}，当前为 ${JSON.stringify(
        baseRules.map((rule) => rule.filePath)
      )}`
    )

    for (const baseRule of baseRules) {
      for (const [property, expectedValue] of Object.entries(contract.expected)) {
        assert.equal(
          baseRule.declarations.get(property),
          expectedValue,
          `${contract.className} 的 ${property} 必须由共享基线保持为 ${expectedValue}`
        )
      }
      for (const property of contract.forbiddenInBase) {
        assert.equal(
          baseRule.declarations.has(property),
          false,
          `${contract.className} 的共享基线不应声明 ${property}`
        )
      }
    }

    const pageLevelOverrides = findPageLevelOverrides(rules, contract)

    assert.deepEqual(
      pageLevelOverrides,
      [],
      `${contract.className} 的横向尺寸和 overflow 只能由共享基线定义，禁止页面私有覆盖: ${JSON.stringify(
        pageLevelOverrides
      )}`
    )
  }
})

test('businessLineItems: purchase receipt item keeps source line as display only', () => {
  assert.deepEqual(
    buildPurchaseReceiptItemParams('9', {
      material_id: '12',
      warehouse_id: '3',
      unit_id: '2',
      purchase_order_item_id: '15',
      source_line_no: ' old line ',
      quantity: ' 5.5 ',
      unit_price: '',
      amount: '12.30',
    }),
    {
      receipt_id: 9,
      material_id: 12,
      warehouse_id: 3,
      unit_id: 2,
      purchase_order_item_id: 15,
      source_line_no: 'old line',
      quantity: '5.5',
      amount: '12.30',
    }
  )
})

test('businessLineItems: blank purchase receipt item starts as unsaved draft detail', () => {
  assert.deepEqual(createBlankPurchaseReceiptItem(), {
    receipt_id: undefined,
    material_id: undefined,
    warehouse_id: undefined,
    unit_id: undefined,
    lot_id: undefined,
    purchase_order_item_id: undefined,
    lot_no: '',
    quantity: '',
    unit_price: '',
    amount: '',
    source_line_no: '',
    note: '',
  })
})

test('businessLineItems: duplicated draft line item clears identity and status fields', () => {
  const source = {
    id: 31,
    line_no: 4,
    line_status: 'closed',
    created_at: 100,
    updated_at: 200,
    material_id: 12,
    unit_id: 2,
    purchased_quantity: '10',
    unit_price: '3.5',
    note: ' 同批 ',
  }

  assert.deepEqual(createDuplicatedDraftLineItem(source), {
    material_id: 12,
    unit_id: 2,
    purchased_quantity: '10',
    unit_price: '3.5',
    note: ' 同批 ',
  })
  assert.equal(source.id, 31)
  assert.equal(source.line_no, 4)
})

test('businessLineItems: shipment item preserves SKU traceability from sales order line', () => {
  const item = createShipmentItemFromSalesOrderItem({
    id: 31,
    product_id: 7,
    product_sku_id: 11,
    unit_id: 2,
    ordered_quantity: '20',
    product_name_snapshot: '小熊',
  })

  item.package_description = ' 2 个 / 箱 '
  item.case_no = ' A01-A10 '

  assert.equal(item.product_sku_id, 11)
  assert.equal(isBlankShipmentItem(item), false)
  assert.deepEqual(buildShipmentItemParams(item), {
    sales_order_item_id: 31,
    product_id: 7,
    product_sku_id: 11,
    warehouse_id: 0,
    unit_id: 2,
    quantity: '20',
    package_description: '2 个 / 箱',
    case_no: 'A01-A10',
    note: '来源销售订单行：小熊',
  })
})

test('businessLineItems: shipment import defaults to remaining source quantity', () => {
  const item = createShipmentItemFromSalesOrderItem({
    id: 31,
    product_id: 7,
    product_sku_id: 11,
    unit_id: 2,
    ordered_quantity: '20',
    remainingQuantity: 11.5,
    product_name_snapshot: '小熊',
  })

  assert.equal(item.quantity, 11.5)
})

test('businessLineItems: quantity display preserves numeric(20,6) boundaries', () => {
  assert.equal(formatQuantity('0.000001'), '0.000001')
  assert.equal(formatQuantity('99999999999999.999999'), '99999999999999.999999')
})

test('businessLineItems: shipment source switching replaces dependent SKU fields and clears stale values', () => {
  const sourceItems = [
    {
      id: 31,
      product_id: 7,
      product_sku_id: 11,
      unit_id: 2,
      ordered_quantity: '20',
      remainingQuantity: '11.5',
      selectable: true,
      disabledReason: '',
      product_name_snapshot: '小熊',
    },
  ]

  assert.deepEqual(buildShipmentSourceItemChangePatch(31, sourceItems), {
    sales_order_item_id: 31,
    product_id: 7,
    product_sku_id: 11,
    warehouse_id: undefined,
    lot_id: undefined,
    unit_id: 2,
    quantity: '11.5',
    package_description: '',
    case_no: '',
    note: '来源销售订单行：小熊',
  })
  assert.deepEqual(buildShipmentSourceItemChangePatch('', sourceItems), {
    sales_order_item_id: undefined,
    product_id: undefined,
    product_sku_id: undefined,
    unit_id: undefined,
    lot_id: undefined,
    quantity: '',
    note: '',
  })
  assert.equal(
    buildShipmentSourceItemChangePatch(31, [
      {
        id: 31,
        product_id: 7,
        product_sku_id: 11,
        unit_id: 2,
        ordered_quantity: '20',
      },
    ]).sales_order_item_id,
    undefined
  )
  assert.deepEqual(
    buildShipmentSourceItemChangePatch(31, [
      {
        ...sourceItems[0],
        selectable: false,
        disabledReason: '已全部确认出货',
        remainingQuantity: '0',
      },
    ]),
    {
      sales_order_item_id: undefined,
      product_id: undefined,
      product_sku_id: undefined,
      unit_id: undefined,
      lot_id: undefined,
      quantity: '',
      note: '',
    }
  )
})

test('businessLineItems: manual product and SKU changes clear incompatible source and lot values', () => {
  assert.deepEqual(
    buildShipmentProductChangePatch(8, [{ id: 8, default_unit_id: 3 }]),
    {
      sales_order_item_id: undefined,
      product_id: 8,
      product_sku_id: undefined,
      unit_id: 3,
      lot_id: undefined,
    }
  )
  assert.deepEqual(
    buildShipmentSKUChangePatch(12, [
      { id: 12, product_id: 8, default_unit_id: 4 },
    ]),
    { product_sku_id: 12, unit_id: 4, lot_id: undefined }
  )
  assert.deepEqual(buildShipmentSKUChangePatch('', []), {
    product_sku_id: undefined,
    lot_id: undefined,
  })
})

test('businessLineItems: shipment SKU and lot options stay inside the selected product grain', () => {
  const skuOptions = [
    { value: 11, label: 'SKU-A' },
    { value: 12, label: 'SKU-B' },
  ]
  const skus = [
    { id: 11, product_id: 7 },
    { id: 12, product_id: 8 },
  ]
  assert.deepEqual(filterShipmentProductSKUOptions(skuOptions, skus, 7), [
    skuOptions[0],
  ])
  assert.deepEqual(filterShipmentProductSKUOptions(skuOptions, skus, ''), [])
})

test('shipment lot choices require the exact warehouse, unit and SKU with stock ready to ship', () => {
  const common = {
    subject_type: 'PRODUCT',
subject_id: 7,
product_sku_id: 11,
warehouse_id: 5,
unit_id: 2,
    lot_status: 'ACTIVE',
ready_to_ship_quantity: '18',
  }
  const balances = [
    { ...common, lot_id: 21 },
    { ...common, lot_id: 22, warehouse_id: 8 },
    { ...common, lot_id: 23, product_sku_id: null },
    { ...common, lot_id: 24, lot_status: 'HOLD' },
    { ...common, lot_id: 25, ready_to_ship_quantity: '0' },
    { ...common, lot_id: 26, unit_id: 3 },
  ]
  const options = balances.map(({ lot_id: value }) => ({ value, label: `LOT-${value}` }))
  const context = { productID: 7, productSkuID: 11, warehouseID: 5, unitID: 2 }
  assert.deepEqual(filterShipmentInventoryLotOptions(options, balances, context), [
    { value: 21, label: 'LOT-21 · 本批可用 18', available: '18' },
  ])
  assert.deepEqual(
    filterShipmentInventoryLotOptions(options, balances, { ...context, productSkuID: undefined }).map(({ value }) => value),
    [23]
  )
  assert.deepEqual(filterShipmentInventoryLotOptions(options, balances, { ...context, warehouseID: undefined }), [])
})

test('shipment lot choices preserve the source line’s own reservation without exposing stock held by others', () => {
  const balances = [{
    subject_type: 'PRODUCT',
    subject_id: 7,
    product_sku_id: 11,
    warehouse_id: 5,
    unit_id: 2,
    lot_id: 31,
    lot_status: 'ACTIVE',
    quantity: '10',
    active_reserved_quantity: '10',
    ready_to_ship_quantity: '0',
    pending_inspection_quantity: '1',
    pending_packaging_quantity: '2',
  }]
  const reservation = {
    status: 'ACTIVE',
    sales_order_id: 6,
    sales_order_item_id: 61,
    product_id: 7,
    product_sku_id: 11,
    warehouse_id: 5,
    unit_id: 2,
    lot_id: 31,
  }
  const reservations = [{ ...reservation, quantity: '6' }, { ...reservation, quantity: '4' }]
  const options = [{ value: 31, label: 'LOT-31' }]
  const context = { productID: 7, productSkuID: 11, warehouseID: 5, unitID: 2, reservations }
  const ownOptions = () => filterShipmentInventoryLotOptions(options, balances, { ...context, salesOrderID: 6, sourceItemID: 61 })
  assert.equal(ownOptions()[0].disabled, true)
  assert.match(ownOptions()[0].label, /预留 10，.*调整预留/u)
  assert.equal(ownOptions()[0].available, undefined)
  assert.deepEqual(filterShipmentInventoryLotOptions(options, balances, { ...context, salesOrderID: 6, sourceItemID: 62 }), [])
  assert.deepEqual(filterShipmentInventoryLotOptions(options, balances, { ...context, salesOrderID: 8, sourceItemID: 61 }), [])
  balances[0].pending_inspection_quantity = '0'
  balances[0].pending_packaging_quantity = '0'
  assert.equal(ownOptions()[0].available, '10')
  reservations[1].quantity = '1'
  balances[0].active_reserved_quantity = '7'
  balances[0].pending_packaging_quantity = '3'
  assert.equal(ownOptions()[0].available, '7')
  balances[0].pending_packaging_quantity = '3.000001'
  assert.equal(ownOptions()[0].disabled, true)
  balances[0].pending_packaging_quantity = '2'
  reservations.push({ ...reservation, sales_order_id: 8, sales_order_item_id: 80, quantity: '0.5' })
  balances[0].active_reserved_quantity = '7.5'
  balances[0].ready_to_ship_quantity = '0.5'
  reservations.push({ ...reservation, lot_id: 32, quantity: '4' })
  assert.equal(ownOptions()[0].label, 'LOT-31 · 本批可用 7.5，本行预留 7 须一次用完')
  assert.deepEqual(filterShipmentInventoryLotOptions(options, balances, { ...context, salesOrderID: 6, sourceItemID: 62 }), [{ value: 31, label: 'LOT-31 · 本批可用 0.5', available: '0.5' }])
  assert.deepEqual(filterShipmentInventoryLotOptions(options, balances, { ...context, salesOrderID: 8, sourceItemID: 61 }), [{ value: 31, label: 'LOT-31 · 本批可用 0.5', available: '0.5' }])
})

test('businessLineItems: shipment modal wires source clearing and no longer claims backend quantity validation is missing', () => {
  const source = readFileSync(shipmentModalPath, 'utf8')
  assert.match(source, /buildShipmentSourceItemChangePatch/u)
  assert.match(source, /filterShipmentProductSKUOptions/u)
  assert.match(source, /filterShipmentInventoryLotOptions/u)
  assert.match(source, /sourceLocked/u)
  assert.match(source, /label="销售订单行追溯"/u)
  assert.doesNotMatch(source, /剩余量强校验仍需后续后端规则补齐/u)
})
