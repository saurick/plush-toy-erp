import assert from 'node:assert/strict'
import test from 'node:test'

import { buildMaterialPurchaseContractDraftFromPurchaseOrder } from './purchaseOrderPrintDraft.mjs'
import { completeMaterialPurchaseContractDraft } from './contractPrintDraftCompleteness.mjs'

test('masterDataOrderView: purchase order print draft maps current purchase facts only', () => {
  const draft = buildMaterialPurchaseContractDraftFromPurchaseOrder(
    {
      purchase_order_no: ' PO-PRINT-001 ',
      supplier_snapshot: {
        name: ' 供应商 A ',
        contact_name: ' 王采购 ',
        contact_phone: ' 0769-123456 ',
        contact_mobile: ' 13800000000 ',
        address: ' 东莞市样例路 1 号 ',
      },
      purchase_date: 1781654400,
      expected_arrival_date: 1782259200,
    },
    [
      {
        material_id: 11,
        product_order_no_snapshot: ' SO-26001 ',
        product_no_snapshot: ' P-001 ',
        product_name_snapshot: ' 毛绒兔 ',
        material_code_snapshot: ' MAT-001 ',
        material_name_snapshot: ' 面料 ',
        unit_id: 13,
        unit_name_snapshot: ' 米 ',
        purchased_quantity: '10',
        unit_price: '3.50',
        amount: '',
        note: ' 头批 ',
        line_status: 'open',
      },
      {
        material_id: 12,
        material_code_snapshot: '',
        material_name_snapshot: '',
        unit_id: 15,
        color_snapshot: '红色',
        purchased_quantity: '2',
        unit_price: '',
        amount: '',
        line_status: 'open',
      },
      {
        material_id: 13,
        material_name_snapshot: ' 已取消材料 ',
        purchased_quantity: '99',
        line_status: 'canceled',
      },
      {
        material_id: 14,
        material_name_snapshot: ' 旧状态取消材料 ',
        purchased_quantity: '100',
        line_status: 'CANCELLED',
      },
    ],
    {
      materials: [
        {
          id: 12,
          code: 'MAT-002',
          supplier_item_no: '示例配件CD-002#',
          name: '辅料',
          spec: '12mm',
        },
        { id: 13, code: 'MAT-013', name: '不应出现' },
      ],
      unitOptions: [
        { value: 13, label: '米（M）' },
        { value: 15, label: '码（YD）' },
      ],
    }
  )

  assert.equal(draft.contractNo, 'PO-PRINT-001')
  assert.equal(draft.supplierName, '供应商 A')
  assert.equal(draft.supplierContact, '王采购')
  assert.equal(draft.supplierPhone, '0769-123456')
  assert.equal(draft.supplierAddress, '东莞市样例路 1 号')
  assert.match(draft.orderDateText, /2026.*06.*17/)
  assert.match(draft.returnDateText, /2026.*06.*24/)
  assert.equal(draft.lines.length, 2)
  assert(!draft.lines.some((line) => line.materialName === '已取消材料'))
  assert(!draft.lines.some((line) => line.materialName === '旧状态取消材料'))
  assert.deepEqual(draft.lines[0], {
    contractNo: 'PO-PRINT-001',
    productOrderNo: 'SO-26001',
    productNo: 'P-001',
    productName: '毛绒兔',
    materialName: '面料',
    unit: '米',
    unitPrice: '3.50',
    quantity: '10',
    amount: '35.00',
    remark: '头批',
  })
  assert.deepEqual(draft.lines[1], {
    contractNo: 'PO-PRINT-001',
    quantity: '2',
    remark: '红色',
  })

  assert.deepEqual(
    buildMaterialPurchaseContractDraftFromPurchaseOrder(
      { purchase_order_no: 'PO-MISSING-DATE', supplier_snapshot: {} },
      [
        {
          material_name_snapshot: '不应进入打印',
          purchased_quantity: '1',
          line_status: 'cancelled',
        },
      ]
    ),
    {
      contractNo: 'PO-MISSING-DATE',
      currency: '',
      lines: [],
    }
  )
})

test('FL_material_purchase_print_dates__keeps_string_date_snapshots masterDataOrderView: purchase print draft retains string date snapshots', () => {
  const draft = completeMaterialPurchaseContractDraft(
    buildMaterialPurchaseContractDraftFromPurchaseOrder(
      {
        purchase_order_no: 'SIM-PO-DATE',
        supplier_snapshot: {
          name: '合成材料供应商',
          contact_name: '合成供应商联系人',
          contact_phone: '13800000000',
          address: '合成地址-材料区A',
        },
        purchase_date: '2026-06-13',
        expected_arrival_date: '2026-06-24',
      },
      [
        {
          material_name_snapshot: '辅材',
          product_order_no_snapshot: 'SIM-SO-DATE',
          product_no_snapshot: 'SIM-PROD-001',
          product_name_snapshot: '合成玩偶甲',
          unit_name_snapshot: '米',
          purchased_quantity: '1',
          unit_price: '2',
          amount: '2',
          line_status: 'open',
        },
      ]
    )
  )

  assert.equal(draft.orderDateText, '2026-06-13')
  assert.equal(draft.returnDateText, '2026-06-24')
  assert.equal(draft.signDateText, '2026-06-13')
})

test('FL_material_purchase_print_party_defaults__uses_customer_config_party_defaults_only masterDataOrderView: purchase print draft may use customer config buyer defaults without overriding supplier snapshots', () => {
  const draft = buildMaterialPurchaseContractDraftFromPurchaseOrder(
    {
      purchase_order_no: 'PO-PRINT-CONFIG',
      supplier_snapshot: {
        name: '真实供应商',
        contact_name: '供应商联系人',
      },
    },
    [
      {
        material_name_snapshot: '拉毛布',
        purchased_quantity: '3',
        unit_price: '2',
        line_status: 'open',
      },
    ],
    {
      printTemplateDefaults: {
        templates: [
          {
            template_key: 'material-purchase-contract',
            party_defaults: {
              buyerCompany: '客户配置买方公司',
              buyerContact: '采购负责人',
              buyerPhone: '0769-00000001',
              buyerAddress: '东莞-茶山',
              buyerSigner: '试用采购负责人',
              supplierName: '不应覆盖供应商',
            },
          },
          {
            template_key: 'processing-contract',
            party_defaults: {
              buyerCompany: '加工合同买方公司',
            },
          },
        ],
      },
    }
  )

  assert.equal(draft.contractNo, 'PO-PRINT-CONFIG')
  assert.equal(draft.buyerCompany, '客户配置买方公司')
  assert.equal(draft.buyerContact, '采购负责人')
  assert.equal(draft.buyerPhone, '0769-00000001')
  assert.equal(draft.buyerAddress, '东莞-茶山')
  assert.equal(draft.buyerSigner, '试用采购负责人')
  assert.equal(draft.supplierName, '真实供应商')
  assert.equal(draft.supplierContact, '供应商联系人')
  assert.equal(draft.supplierSigner, undefined)
  assert.equal(draft.lines[0].materialName, '拉毛布')
  assert.equal(draft.lines[0].amount, '6.00')
})

test('FL_material_purchase_print_party_snapshot__order_snapshot_overrides_customer_defaults masterDataOrderView: purchase print draft reads buyer fields from source order snapshot first', () => {
  const draft = buildMaterialPurchaseContractDraftFromPurchaseOrder(
    {
      purchase_order_no: 'PO-PRINT-SNAPSHOT',
      supplier_snapshot: {
        name: '真实供应商',
      },
      contract_party_snapshot: {
        buyerCompany: '本单订购单位',
        buyerContact: '本单订购人',
        buyerPhone: '本单电话',
        buyerAddress: '本单地址',
        buyerSigner: '本单签字人',
      },
    },
    [
      {
        material_name_snapshot: '拉毛布',
        purchased_quantity: '3',
        unit_price: '2',
        line_status: 'open',
      },
    ],
    {
      printTemplateDefaults: {
        templates: [
          {
            template_key: 'material-purchase-contract',
            party_defaults: {
              buyerCompany: '客户配置买方公司',
              buyerContact: '采购负责人',
              buyerPhone: '0769-00000001',
              buyerAddress: '东莞-茶山',
              buyerSigner: '试用采购负责人',
            },
          },
        ],
      },
    }
  )

  assert.equal(draft.buyerCompany, '本单订购单位')
  assert.equal(draft.buyerContact, '本单订购人')
  assert.equal(draft.buyerPhone, '本单电话')
  assert.equal(draft.buyerAddress, '本单地址')
  assert.equal(draft.buyerSigner, '本单签字人')
})

test('FL_material_purchase_print_snapshot__does_not_fallback_to_raw_ids masterDataOrderView: purchase print draft keeps missing line snapshots blank instead of raw ids', () => {
  const draft = buildMaterialPurchaseContractDraftFromPurchaseOrder(
    {
      id: 99,
      purchase_order_no: 'PO-PRINT-RAW-GUARD',
      supplier_snapshot: {
        id: 7,
        name: '供应商 A',
      },
    },
    [
      {
        id: 88,
        material_id: 77,
        unit_id: 66,
        purchased_quantity: '1',
        unit_price: '2',
        line_status: 'open',
      },
    ],
    {
      materials: [],
      unitOptions: [],
    }
  )

  assert.equal(draft.lines.length, 1)
  assert.deepEqual(draft.lines[0], {
    contractNo: 'PO-PRINT-RAW-GUARD',
    unitPrice: '2',
    quantity: '1',
    amount: '2.00',
  })
  assert.equal(draft.lines[0].productOrderNo, undefined)
  assert.equal(draft.lines[0].productNo, undefined)
  assert.equal(draft.lines[0].productName, undefined)
  assert.equal(draft.lines[0].materialName, undefined)
  assert.equal(draft.lines[0].vendorCode, undefined)
  assert.equal(draft.lines[0].unit, undefined)
})
