import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createBlankOutsourcingLine,
  normalizeOutsourcingLineFormValue,
} from './masterDataOrderView.mjs'
import {
  buildOutsourcingOrderItemParams,
  buildOutsourcingOrderParams,
} from './sourceOrderParams.mjs'
import {
  OUTSOURCING_ORDER_SUBJECT_TYPES,
  buildOutsourcingOrderItemSourceValuesFromMaterial,
  buildOutsourcingOrderItemSourceValuesFromProduct,
  buildOutsourcingOrderItemSourceValuesFromProductSKU,
  buildOutsourcingOrderSubjectSwitchValues,
} from './sourceOrderLineValues.mjs'
import {
  buildOutsourcingSupplierSnapshot,
  buildSupplierSnapshot,
} from './sourcePartySnapshots.mjs'

test('FL_outsourcing_subject_switch__clears_other_subject_and_snapshots masterDataOrderView: 加工对象切换清理主体残值但保留独立来源订单号', () => {
  assert.deepEqual(createBlankOutsourcingLine(3), {
    line_no: 3,
    subject_type: OUTSOURCING_ORDER_SUBJECT_TYPES.PRODUCT,
    product_id: undefined,
    product_sku_id: undefined,
    material_id: undefined,
    process_id: undefined,
    unit_id: undefined,
    product_no_snapshot: '',
    sku_code_snapshot: '',
    product_order_no_snapshot: '',
    product_name_snapshot: '',
    material_code_snapshot: '',
    material_name_snapshot: '',
    processing_item: '',
    process_name_snapshot: '',
    process_category_snapshot: '',
    unit_name_snapshot: '',
    outsourcing_quantity: '',
    unit_price: '',
    amount: '',
    expected_return_date: '',
    note: '',
  })

  assert.deepEqual(buildOutsourcingOrderSubjectSwitchValues(' material '), {
    subject_type: OUTSOURCING_ORDER_SUBJECT_TYPES.MATERIAL,
    product_id: undefined,
    product_sku_id: undefined,
    material_id: undefined,
    product_no_snapshot: '',
    sku_code_snapshot: '',
    product_name_snapshot: '',
    material_code_snapshot: '',
    material_name_snapshot: '',
    unit_id: undefined,
    unit_name_snapshot: '',
  })

  assert.deepEqual(
    buildOutsourcingOrderItemSourceValuesFromProduct(
      {
        id: 12,
        code: ' PROD-012 ',
        name: ' 玩具熊半成品 ',
        default_unit_id: 2,
      },
      { id: 2, name: ' 只 ' }
    ),
    {
      subject_type: OUTSOURCING_ORDER_SUBJECT_TYPES.PRODUCT,
      product_id: 12,
      product_sku_id: undefined,
      material_id: undefined,
      product_no_snapshot: 'PROD-012',
      sku_code_snapshot: '',
      product_name_snapshot: '玩具熊半成品',
      material_code_snapshot: '',
      material_name_snapshot: '',
      unit_id: 2,
      unit_name_snapshot: '只',
    }
  )

  assert.deepEqual(
    buildOutsourcingOrderItemSourceValuesFromProductSKU(
      {
        id: 34,
        sku_code: ' SKU-RED-M ',
        default_unit_id: 5,
      },
      { id: 5, name: ' 箱 ' }
    ),
    {
      product_sku_id: 34,
      sku_code_snapshot: 'SKU-RED-M',
      unit_id: 5,
      unit_name_snapshot: '箱',
    }
  )

  assert.deepEqual(
    buildOutsourcingOrderItemSourceValuesFromProductSKU(undefined, {
      id: 2,
      name: ' 只 ',
    }),
    {
      product_sku_id: undefined,
      sku_code_snapshot: '',
      unit_id: 2,
      unit_name_snapshot: '只',
    }
  )

  assert.deepEqual(
    buildOutsourcingOrderItemSourceValuesFromMaterial(
      {
        id: 18,
        code: ' MAT-018 ',
        name: ' 短毛绒布 ',
        default_unit_id: 4,
      },
      { id: 4, name: ' 米 ' }
    ),
    {
      subject_type: OUTSOURCING_ORDER_SUBJECT_TYPES.MATERIAL,
      product_id: undefined,
      product_sku_id: undefined,
      material_id: 18,
      product_no_snapshot: '',
      sku_code_snapshot: '',
      product_name_snapshot: '',
      material_code_snapshot: 'MAT-018',
      material_name_snapshot: '短毛绒布',
      unit_id: 4,
      unit_name_snapshot: '米',
    }
  )
})

test('FL_outsourcing_subject_echo__uses_migrated_subject_type masterDataOrderView: 既有加工行按迁移后主体类型回显', () => {
  assert.deepEqual(
    normalizeOutsourcingLineFormValue({
      id: 9,
      line_no: 1,
      subject_type: 'PRODUCT',
      product_id: 12,
      material_id: 88,
      product_no_snapshot: 'PROD-012',
      product_order_no_snapshot: 'SO-001',
      product_name_snapshot: '玩具熊半成品',
      material_code_snapshot: 'STALE-MAT',
      material_name_snapshot: '残留材料',
      processing_item: '脸*1',
      process_id: 5,
      unit_id: 2,
      outsourcing_quantity: '10',
      unit_price: '1.5',
      amount: '15',
      expected_return_date: 1782259200,
      line_status: 'open',
    }),
    {
      id: 9,
      line_no: 1,
      subject_type: 'PRODUCT',
      product_id: 12,
      product_sku_id: undefined,
      material_id: undefined,
      process_id: 5,
      unit_id: 2,
      product_no_snapshot: 'PROD-012',
      sku_code_snapshot: '',
      product_order_no_snapshot: 'SO-001',
      product_name_snapshot: '玩具熊半成品',
      material_code_snapshot: '',
      material_name_snapshot: '',
      processing_item: '脸*1',
      process_name_snapshot: '',
      process_category_snapshot: '',
      unit_name_snapshot: '',
      outsourcing_quantity: '10',
      unit_price: '1.5',
      amount: '15',
      expected_return_date: '2026-06-24',
      note: '',
      line_status: 'open',
    }
  )

  const materialLine = normalizeOutsourcingLineFormValue({
    subject_type: 'MATERIAL',
    product_id: 12,
    material_id: 18,
    product_no_snapshot: 'STALE-PRODUCT',
    product_name_snapshot: '残留产品',
    product_order_no_snapshot: 'SO-MATERIAL-001',
    material_code_snapshot: 'MAT-018',
    material_name_snapshot: '短毛绒布',
    processing_item: '复合面料',
  })
  assert.equal(materialLine.product_id, undefined)
  assert.equal(materialLine.product_sku_id, undefined)
  assert.equal(materialLine.product_no_snapshot, '')
  assert.equal(materialLine.sku_code_snapshot, '')
  assert.equal(materialLine.product_name_snapshot, '')
  assert.equal(materialLine.product_order_no_snapshot, 'SO-MATERIAL-001')
  assert.equal(materialLine.material_id, 18)
  assert.equal(materialLine.material_code_snapshot, 'MAT-018')
  assert.equal(materialLine.material_name_snapshot, '短毛绒布')
  assert.equal(materialLine.processing_item, '复合面料')
})

test('FL_outsourcing_subject_payload__serializes_exactly_one_subject masterDataOrderView: 加工保存只提交当前主体且金额由后端核算', () => {
  assert.deepEqual(
    buildOutsourcingOrderItemParams({
      line_no: 2,
      subject_type: ' material ',
      product_id: 12,
      material_id: 18,
      product_no_snapshot: 'STALE-PRODUCT',
      product_order_no_snapshot: ' SO-MATERIAL-001 ',
      product_name_snapshot: '残留产品',
      material_code_snapshot: ' MAT-018 ',
      material_name_snapshot: ' 短毛绒布 ',
      processing_item: ' 复合面料 ',
      process_id: 6,
      unit_id: 4,
      outsourcing_quantity: '20',
      unit_price: '2.5',
      amount: '999',
    }),
    {
      line_no: 2,
      subject_type: 'MATERIAL',
      material_id: 18,
      process_id: 6,
      unit_id: 4,
      product_order_no_snapshot: 'SO-MATERIAL-001',
      material_code_snapshot: 'MAT-018',
      material_name_snapshot: '短毛绒布',
      processing_item: '复合面料',
      outsourcing_quantity: '20',
      unit_price: '2.5',
    }
  )

  assert.deepEqual(
    buildOutsourcingOrderItemParams({
      line_no: 3,
      subject_type: 'PRODUCT',
      product_id: 12,
      material_id: 18,
      product_no_snapshot: ' PROD-012 ',
      product_name_snapshot: ' 玩具熊半成品 ',
      processing_item: ' 脸*1 ',
      material_code_snapshot: 'STALE-MAT',
      material_name_snapshot: '残留材料',
      process_id: 5,
      unit_id: 2,
      outsourcing_quantity: '10',
    }),
    {
      line_no: 3,
      subject_type: 'PRODUCT',
      product_id: 12,
      process_id: 5,
      unit_id: 2,
      product_no_snapshot: 'PROD-012',
      product_name_snapshot: '玩具熊半成品',
      processing_item: '脸*1',
      outsourcing_quantity: '10',
    }
  )
})

test('FL_outsourcing_return_date__retains_expected_return_date_snapshot masterDataOrderView: outsourcing order keeps expected return dates on header and lines', () => {
  assert.deepEqual(
    buildOutsourcingOrderParams({
      outsourcing_order_no: ' OUT-RET-001 ',
      supplier_id: '7',
      supplier_snapshot: { id: 7, name: '加工厂 A' },
      source_order_no: ' SO-RET-001 ',
      order_date: '2026-06-17',
      expected_return_date: ' 2026-06-24 ',
    }),
    {
      outsourcing_order_no: 'OUT-RET-001',
      currency: 'CNY',
      supplier_id: 7,
      supplier_snapshot: { id: 7, name: '加工厂 A' },
      source_order_no: 'SO-RET-001',
      order_date: '2026-06-17',
      expected_return_date: '2026-06-24',
    }
  )

  assert.deepEqual(
    buildOutsourcingOrderItemParams({
      line_no: '1',
      subject_type: 'PRODUCT',
      product_id: '12',
      process_id: '8',
      unit_id: '2',
      outsourcing_quantity: '10',
      expected_return_date: ' 2026-06-25 ',
    }),
    {
      line_no: 1,
      subject_type: 'PRODUCT',
      product_id: 12,
      process_id: 8,
      unit_id: 2,
      outsourcing_quantity: '10',
      expected_return_date: '2026-06-25',
    }
  )
})

test('FL_outsourcing_contract_party_b_snapshot__preserves_contract_override masterDataOrderView: outsourcing supplier snapshot keeps master identity and contract party B values', () => {
  const master = {
    id: 8,
    code: 'PRC-008',
    name: '加工厂主档名称',
    short_name: '主档简称',
    address: '主档地址',
    primary_contact: {
      id: 18,
      name: '主档联系人',
      mobile: '13800000000',
    },
  }
  assert.deepEqual(buildSupplierSnapshot(master), {
    id: 8,
    code: 'PRC-008',
    name: '加工厂主档名称',
    short_name: '主档简称',
    contact_id: 18,
    contact_name: '主档联系人',
    contact_mobile: '13800000000',
    address: '主档地址',
  })
  assert.deepEqual(
    buildOutsourcingSupplierSnapshot(master, {
      contact_id: 19,
      contact_name: '本合同联系人',
      contact_phone: '0769-123456',
      address: '本合同交付地址',
      signer_name: '乙方签约人',
    }),
    {
      id: 8,
      code: 'PRC-008',
      name: '加工厂主档名称',
      short_name: '主档简称',
      contact_id: 19,
      contact_name: '本合同联系人',
      contact_phone: '0769-123456',
      address: '本合同交付地址',
      signer_name: '乙方签约人',
    }
  )
})
