import {
  stylePaginatedRpcData,
  styleRpcResult,
  unsupportedRpcMethod,
} from './rpcMockResult.mjs'

export function stylePaginatedMasterData(
  records,
  recordKey,
  params = {},
  defaultLimit = 100
) {
  // Match the material keyword fields before paging, as ListMaterials does.
  const keyword = String(params.keyword || '')
  const filtered = recordKey === 'materials' && keyword
    ? records.filter((record) =>
      ['code', 'name', 'category', 'spec', 'color'].some((field) => String(record[field] || '').includes(keyword)) ||
      ['supplier_item_no', 'supplier_name'].some((field) => String(record[field] || '').toLowerCase().includes(keyword.toLowerCase()))
    )
    : records
  const candidates = recordKey === 'materials' && params.stock_category
    ? filtered.filter((record) => record.stock_category === params.stock_category) : filtered
  return stylePaginatedRpcData(candidates, recordKey, params, defaultLimit)
}

export async function installMasterDataRpcMocks(page, context) {
  const { nowUnix, readUnits } = context

  await page.route('**/rpc/masterdata', async (route) => {
    const body = route.request().postDataJSON() || {}
    const { id = 'mock-id', method, params = {} } = body
    const customer = {
      id: 1,
      code: 'CUS-STYLE-L1',
      name: '暗色客户',
      short_name: '暗色',
      tax_no: 'TAX-STYLE-L1',
      note: '',
      is_active: true,
      created_at: nowUnix(),
      updated_at: nowUnix(),
    }
    const supplier = {
      id: 1,
      code: 'SUP-STYLE-L1',
      name: '样式供应商',
      short_name: '样式供',
      supplier_type: '加工厂',
      tax_no: '',
      note: '',
      is_active: true,
      created_at: nowUnix(),
      updated_at: nowUnix(),
    }
    const contact = {
      id: 1,
      owner_type: params.owner_type || 'CUSTOMER',
      owner_id: Number(params.owner_id || 1),
      name: '样式联系人',
      mobile: '13800138000',
      phone: '',
      email: '',
      title: '业务',
      is_primary: true,
      is_active: true,
      note: '',
      created_at: nowUnix(),
      updated_at: nowUnix(),
    }
    const productSKU = {
      id: 1,
      product_id: 1,
      sku_code: 'SKU-STYLE-L1',
      sku_name: '样式产品 SKU',
      barcode: '690000000001',
      customer_sku: 'CUS-SKU-STYLE',
      color: '米白',
      color_no: 'C01',
      size: 'M',
      packaging_version: '基础包装',
      default_unit_id: 1,
      unit_net_weight_g: '375',
      is_active: true,
      note: '',
      created_at: nowUnix(),
      updated_at: nowUnix(),
    }
    const outsourcingTargetProductSKU = {
      ...productSKU,
      id: 201,
      sku_code: 'SKU-OUTSOURCE-CATALOG-L1',
      sku_name: '委外第二页产品规格',
      barcode: '690000000201',
    }
    const productSKUs = [
      productSKU,
      ...Array.from({ length: 199 }, (_, index) => ({
        ...productSKU,
        id: index + 2,
        sku_code: `SKU-PAGE-L1-${String(index + 2).padStart(3, '0')}`,
        sku_name: `分页样例规格 ${index + 2}`,
        barcode: `690000000${String(index + 2).padStart(3, '0')}`,
      })),
      outsourcingTargetProductSKU,
    ]
    const product = {
      id: 1,
      code: 'PROD-STYLE-L1',
      name: '样式产品',
      style_no: 'BEAR-STYLE',
      customer_style_no: 'CUS-BEAR-STYLE',
      default_unit_id: 1,
      unit_net_weight_g: '425',
      is_active: true,
      created_at: nowUnix(),
      updated_at: nowUnix(),
    }
    const material = {
      id: 1,
      code: 'MAT-STYLE-L1',
      name: '样式材料',
      supplier_item_no: '示例织造AB-001#-02#米白',
      category: '面料',
      stock_category: 'MAIN',
      default_warehouse_id: 1,
      spec: '短毛绒 300g',
      color: '米白',
      default_unit_id: 1,
      is_active: true,
      note: '',
      created_at: nowUnix(),
      updated_at: nowUnix(),
    }
    const process = {
      id: 1,
      code: 'PROC-STYLE-L1',
      name: '车缝',
      category: '委外车缝',
      outsourcing_enabled: true,
      inhouse_enabled: true,
      is_active: true,
      note: '',
      created_at: nowUnix(),
      updated_at: nowUnix(),
    }
    const processes = [
      {
        ...process,
        id: 11,
        code: 'PROC-CHECKING-L1',
        name: '查货',
        category: '查货',
      },
      {
        ...process,
        id: 1,
        code: 'PROC-SEWING-L1',
        name: '车缝',
        category: '车缝',
      },
      {
        ...process,
        id: 12,
        code: 'PROC-HANDWORK-L1',
        name: '手工',
        category: '手工',
      },
      {
        ...process,
        id: 13,
        code: 'PROC-PACKAGING-L1',
        name: '包装',
        category: '包装',
      },
    ]
    const unit = {
      id: 1,
      code: 'EA',
      name: '个',
      precision: 0,
      is_active: true,
      created_at: nowUnix(),
      updated_at: nowUnix(),
    }
    const productionUnit = {
      ...unit,
      id: 501,
      code: 'PIECE',
      name: '只',
    }
    const warehouse = {
      id: 1,
      code: 'WH-STYLE-L1',
      name: '样式仓库',
      type: 'MAIN_MATERIAL',
      is_active: true,
      created_at: nowUnix(),
      updated_at: nowUnix(),
    }
    const materials = Array.from({ length: 6 }, (_, index) => ({
      ...material,
      id: index + 1,
      code: index === 0 ? material.code : `MAT-STYLE-L${index + 1}`,
      name: index === 0 ? material.name : `样式材料 ${index + 1}`,
      spec: index === 0 ? material.spec : `短毛绒 ${300 + index * 20}g`,
    }))

    let data = {}
    let result
    switch (method) {
      case 'suggest_business_number':
        data = { suggested_no: `SIM-${params.kind}-001` }
        break
      case 'list_payment_methods':
        data = { methods: ['银行转账', '现金', '银行承兑'].filter((value) => value.includes(String(params.keyword || '').trim())), has_more: false, keyword_exists: false, keyword_inactive: false, can_manage: false }
        break
      case 'list_customers':
        data = stylePaginatedMasterData([customer], 'customers', params)
        break
      case 'list_suppliers':
        data = stylePaginatedMasterData([supplier], 'suppliers', params)
        break
      case 'list_contacts_by_owner':
        data = stylePaginatedMasterData([contact], 'contacts', params)
        break
      case 'list_products':
        data = stylePaginatedMasterData([product], 'products', params)
        break
      case 'list_product_skus':
        data = stylePaginatedMasterData(productSKUs, 'product_skus', params, 50)
        break
      case 'list_processes':
        data = stylePaginatedMasterData(processes, 'processes', params)
        break
      case 'list_materials':
        data = stylePaginatedMasterData(materials, 'materials', params)
        break
      case 'list_units':
        if (readUnits) {
          result = readUnits(params ?? {}, productionUnit)
          break
        }
        data = stylePaginatedMasterData(
          [unit, productionUnit],
          'units',
          params
        )
        break
      case 'list_material_warehouses':
      case 'list_warehouses':
        data = stylePaginatedMasterData([warehouse], 'warehouses', params)
        break
      case 'create_customer':
      case 'update_customer':
      case 'set_customer_active':
      case 'get_customer':
        data = { customer: { ...customer, ...params } }
        break
      case 'create_supplier':
      case 'update_supplier':
      case 'set_supplier_active':
      case 'get_supplier':
        data = { supplier: { ...supplier, ...params } }
        break
      case 'create_product':
      case 'update_product':
      case 'set_product_active':
      case 'get_product':
        data = { product: { ...product, ...params } }
        break
      case 'create_contact':
      case 'update_contact':
      case 'set_primary_contact':
      case 'disable_contact':
        data = { contact: { ...contact, ...params } }
        break
      case 'create_product_sku':
      case 'update_product_sku':
      case 'set_product_sku_active':
      case 'get_product_sku':
        data = { product_sku: { ...productSKU, ...params } }
        break
      case 'create_material':
      case 'update_material':
      case 'set_material_active':
      case 'get_material':
        data = { material: { ...material, ...params } }
        break
      default:
        data = unsupportedRpcMethod('masterdata', method)
        break
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id,
        result: result ?? styleRpcResult(data),
      }),
    })
  })
}
