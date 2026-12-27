import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildOutsourcingOrderParams,
  buildPurchaseOrderItemParams,
  buildPurchaseOrderParams,
} from './sourceOrderParams.mjs'
import {
  buildBOMItemSourceValuesFromMaterial,
  buildPurchaseOrderItemSourceValuesFromMaterial,
} from './sourceOrderLineValues.mjs'
import {
  buildPurchaseOrderSupplierDefaults,
  buildSupplierSnapshot,
  buildSupplierSnapshotWithContacts,
  SUPPLIER_CONTACT_OWNER_TYPE,
} from './sourcePartySnapshots.mjs'

test('FL_purchase_order_accessory_material__retains_material_snapshot masterDataOrderView: purchase order item params retain material snapshots', () => {
  assert.deepEqual(
    buildPurchaseOrderItemParams({
      line_no: '1',
      material_id: '21',
      unit_id: '2',
      material_code_snapshot: ' MAT-A01 ',
      material_name_snapshot: ' OPP袋 ',
      color_snapshot: ' 透明 ',
      purchased_quantity: '10',
    }),
    {
      line_no: 1,
      material_id: 21,
      unit_id: 2,
      material_code_snapshot: 'MAT-A01',
      material_name_snapshot: 'OPP袋',
      color_snapshot: '透明',
      purchased_quantity: '10',
    }
  )
})

test('FL_purchase_order_product_snapshot__retains_optional_product_display_snapshot masterDataOrderView: purchase order item params retain product display snapshots', () => {
  assert.deepEqual(
    buildPurchaseOrderItemParams({
      line_no: '1',
      material_id: '21',
      unit_id: '2',
      product_order_no_snapshot: ' SO-26001 ',
      product_no_snapshot: ' P-001 ',
      product_name_snapshot: ' 坐姿小熊 ',
      purchased_quantity: '10',
    }),
    {
      line_no: 1,
      material_id: 21,
      unit_id: 2,
      product_order_no_snapshot: 'SO-26001',
      product_no_snapshot: 'P-001',
      product_name_snapshot: '坐姿小熊',
      purchased_quantity: '10',
    }
  )

  assert.deepEqual(
    buildPurchaseOrderItemParams({
      line_no: '2',
      material_id: '21',
      unit_id: '2',
      product_order_no_snapshot: ' ',
      product_no_snapshot: '',
      product_name_snapshot: '   ',
      purchased_quantity: '10',
    }),
    {
      line_no: 2,
      material_id: 21,
      unit_id: 2,
      purchased_quantity: '10',
    }
  )
})

test('FL_purchase_order_accessory_material__clears_material_snapshot masterDataOrderView: clearing material source clears purchase line snapshots', () => {
  const currentLine = {
    material_id: 21,
    unit_id: 2,
    material_code_snapshot: 'MAT-A01',
    material_name_snapshot: 'OPP袋',
    color_snapshot: '透明',
    purchased_quantity: '10',
  }

  assert.deepEqual(
    {
      ...currentLine,
      ...buildPurchaseOrderItemSourceValuesFromMaterial(null),
    },
    {
      material_id: undefined,
      unit_id: undefined,
      material_code_snapshot: '',
      material_name_snapshot: '',
      color_snapshot: '',
      purchased_quantity: '10',
    }
  )
})

test('FL_purchase_order_accessory_material__switches_material_source masterDataOrderView: switching material source replaces stale purchase line snapshots', () => {
  const currentLine = {
    material_id: 21,
    unit_id: 2,
    material_code_snapshot: 'MAT-A01',
    material_name_snapshot: 'OPP袋',
    color_snapshot: '透明',
    purchased_quantity: '10',
  }

  assert.deepEqual(
    {
      ...currentLine,
      ...buildPurchaseOrderItemSourceValuesFromMaterial({
        id: '22',
        default_unit_id: '3',
        code: ' MAT-B02 ',
        name: ' 纸箱 ',
        color: '',
        category: 'not-copied',
      }),
    },
    {
      material_id: 22,
      unit_id: 3,
      material_code_snapshot: 'MAT-B02',
      material_name_snapshot: '纸箱',
      color_snapshot: '',
      purchased_quantity: '10',
    }
  )
})

test('FL_bom_main_material__retains_material_source masterDataOrderView: BOM item material source keeps material and default unit ids', () => {
  assert.deepEqual(
    buildBOMItemSourceValuesFromMaterial({
      id: '31',
      default_unit_id: '4',
      code: 'MAT-MAIN-01',
      name: '主面料',
    }),
    {
      material_id: 31,
      unit_id: 4,
    }
  )
})

test('FL_bom_main_material__clears_material_source masterDataOrderView: clearing BOM item material source clears stale unit id', () => {
  const currentLine = {
    material_id: 31,
    unit_id: 4,
    quantity: '2.5',
    loss_rate: '0.03',
  }

  assert.deepEqual(
    {
      ...currentLine,
      ...buildBOMItemSourceValuesFromMaterial(null),
    },
    {
      material_id: undefined,
      unit_id: undefined,
      quantity: '2.5',
      loss_rate: '0.03',
    }
  )
})

test('masterDataOrderView: purchase supplier defaults freeze only explicit payment and invoice preferences', () => {
  assert.deepEqual(
    buildPurchaseOrderSupplierDefaults({
      default_payment_term_days: '30',
      default_payment_method: ' Wire ',
      default_invoice_required: true,
      default_invoice_category: ' VAT_SPECIAL_13 ',
      address: '不应自动充当收货地址',
    }),
    {
      payment_term_days: 30,
      payment_method: 'Wire',
      invoice_required: true,
      invoice_category: 'VAT_SPECIAL_13',
    }
  )
  assert.deepEqual(
    buildPurchaseOrderParams({
      purchase_order_no: 'PO-INVOICE-CLEAR',
      supplier_id: 7,
      invoice_required: false,
      invoice_category: 'VAT_SPECIAL_13',
    }),
    {
      purchase_order_no: 'PO-INVOICE-CLEAR',
      currency: 'CNY',
      supplier_id: 7,
      supplier_snapshot: {},
      invoice_required: false,
    }
  )
})

test('FL_purchase_supplier_master_selection__syncs_supplier_snapshot masterDataOrderView: supplier and processor master selection syncs supplier snapshot', () => {
  const supplierSnapshot = buildSupplierSnapshot({
    id: '7',
    code: ' SUP-007 ',
    name: ' 供应商 A ',
    short_name: ' 东莞厂 ',
    contact_name: ' 王采购 ',
    contact_phone: ' 0769-123456 ',
    contact_mobile: ' 13800000000 ',
    address: ' 东莞市样例路 1 号 ',
    tax_no: 'not-copied',
  })
  assert.deepEqual(supplierSnapshot, {
    id: '7',
    code: 'SUP-007',
    name: '供应商 A',
    short_name: '东莞厂',
    contact_name: '王采购',
    contact_phone: '0769-123456',
    contact_mobile: '13800000000',
    address: '东莞市样例路 1 号',
  })
  assert.deepEqual(
    buildPurchaseOrderParams({
      purchase_order_no: 'PO-SUP-001',
      supplier_id: '7',
      supplier_snapshot: supplierSnapshot,
    }),
    {
      purchase_order_no: 'PO-SUP-001',
      currency: 'CNY',
      supplier_id: 7,
      supplier_snapshot: {
        id: '7',
        code: 'SUP-007',
        name: '供应商 A',
        short_name: '东莞厂',
        contact_name: '王采购',
        contact_phone: '0769-123456',
        contact_mobile: '13800000000',
        address: '东莞市样例路 1 号',
      },
    }
  )

  assert.deepEqual(
    buildPurchaseOrderParams(
      {
        purchase_order_no: 'PO-SUP-EDIT-001',
        currency: 'HKD',
        supplier_id: '7',
        supplier_snapshot: {},
      },
      {
        id: 12,
        supplier_snapshot: supplierSnapshot,
      }
    ),
    {
      id: 12,
      purchase_order_no: 'PO-SUP-EDIT-001',
      currency: 'HKD',
      supplier_id: 7,
      supplier_snapshot: supplierSnapshot,
    },
    'the save-time supplier snapshot must not be overwritten by stale form state'
  )

  const processorSnapshot = buildSupplierSnapshot({
    id: 8,
    code: ' PRC-008 ',
    name: ' 加工厂 A ',
    short_name: ' 外协车缝厂 ',
    primary_contact_name: ' 李厂长 ',
    primary_contact_mobile: ' 13900000000 ',
    address: ' 宁波加工园 ',
  })
  assert.deepEqual(
    buildOutsourcingOrderParams({
      outsourcing_order_no: 'OUT-SUP-001',
      supplier_id: '8',
      supplier_snapshot: processorSnapshot,
    }),
    {
      outsourcing_order_no: 'OUT-SUP-001',
      currency: 'CNY',
      supplier_id: 8,
      supplier_snapshot: {
        id: 8,
        code: 'PRC-008',
        name: '加工厂 A',
        short_name: '外协车缝厂',
        contact_name: '李厂长',
        contact_mobile: '13900000000',
        address: '宁波加工园',
      },
    }
  )
})

test('FL_print_supplier_contact_snapshot__prefills_from_primary_supplier_contact masterDataOrderView: supplier snapshot uses primary contact truth for print drafts', () => {
  assert.equal(SUPPLIER_CONTACT_OWNER_TYPE, 'SUPPLIER')
  const snapshot = buildSupplierSnapshotWithContacts(
    {
      id: 7,
      code: 'SUP-007',
      name: '供应商 A',
      contact_name: '旧联系人',
      contact_phone: '旧电话',
    },
    [
      {
        name: '非主联系人',
        phone: '0574-111111',
        mobile: '13811111111',
        is_primary: false,
      },
      {
        name: '主联系人',
        phone: '0574-222222',
        mobile: '13822222222',
        is_primary: true,
      },
    ]
  )

  assert.deepEqual(snapshot, {
    id: 7,
    code: 'SUP-007',
    name: '供应商 A',
    contact_name: '主联系人',
    contact_phone: '0574-222222',
    contact_mobile: '13822222222',
  })
  assert.deepEqual(
    buildSupplierSnapshotWithContacts({ id: 7, name: '供应商 A' }, []),
    {
      id: 7,
      name: '供应商 A',
    }
  )
})
