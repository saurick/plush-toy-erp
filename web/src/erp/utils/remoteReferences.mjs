import { listBOMVersions, getBOMVersion } from '../api/bomApi.mjs'
import { listProductionOrders, getProductionOrder } from '../api/productionOrderApi.mjs'
import { listFinanceFacts } from '../../common/api/financeReadApi.mjs'
import {
  listProcesses,
  listCustomers,
  listSuppliers,
  listMaterials,
  listProducts,
  listProductSKUs,
  listUnits,
  listSalesOrders,
} from '../api/masterDataOrderApi.mjs'
import { listInventoryLots } from '../api/inventoryApi.mjs'
import { listPurchaseReceipts } from '../api/purchaseApi.mjs'
import {
  processOption,
  customerOption,
  supplierOption,
  materialOption,
  productOption,
  productSKUOption,
  unitOption,
  inventoryLotOption,
  purchaseReceiptOption,
  salesOrderOption,
} from './referenceSelectOptions.mjs'
import { listReferenceRecordsByIDs } from './referencePagination.mjs'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { hasActionPermission } from './masterDataOrderView.mjs'

export const remoteReferences = {
  production_orders: { list: listProductionOrders, option: (row) => ({ value: row.id, label: row.order_no }) },
  processes: { list: listProcesses, option: processOption, active: true },
  bom_versions: { list: listBOMVersions, option: (row) => ({ value: row.id, label: row.version }) },
  finance_facts: {
    list: listFinanceFacts,
    option: (fact) => ({ value: fact.id, label: `${fact.fact_no} / 未核销 ${fact.outstanding_amount} / 原金额 ${fact.amount} ${fact.currency}` }),
  },
  sales_orders: { list: listSalesOrders, option: salesOrderOption, lookupParams: { lifecycle_scope: 'all' } },
  customers: { list: listCustomers, option: customerOption, active: true },
  suppliers: { list: listSuppliers, option: supplierOption, active: true },
  materials: { list: listMaterials, option: materialOption, active: true },
  products: { list: listProducts, option: productOption, active: true },
  product_skus: {
    list: listProductSKUs,
    option: (row) => ({ ...productSKUOption(row), sku: row }),
    active: true,
  },
  units: { list: listUnits, option: unitOption },
  inventory_lots: { list: listInventoryLots, option: inventoryLotOption },
  purchase_receipts: {
    list: listPurchaseReceipts,
    option: purchaseReceiptOption,
  },
}

export function mergeReferenceRecords(current, incoming) {
  return [
    ...new Map(
      [...current, ...incoming].map((record) => [record.id, record])
    ).values(),
  ]
}

export function loadReferenceIDs(type, ids, options = {}) {
  if (type === 'bom_versions' || type === 'production_orders') {
    const keys = [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))]
    const readOne = async (id) => {
      const row = type === 'bom_versions' ? await getBOMVersion({ id }, options) : (await getProductionOrder(id, options)).order
      if (row?.id !== id) throw new Error('已选来源不匹配')
      return row
    }
    // 单条点读接口按小组回补，避免多行订单同时发起所有请求。
    return (async () => {
      const rows = []
      for (let i = 0; i < keys.length; i += 6) {
        options.signal?.throwIfAborted()
        rows.push(...await Promise.all(keys.slice(i, i + 6).map(readOne)))
      }
      return { [type]: rows }
    })()
  }
  if (type === 'finance_facts') {
    return listFinanceFacts({ id: ids[0], limit: 1, offset: 0 }, options)
  }
  return listReferenceRecordsByIDs(
    remoteReferences[type].list,
    remoteReferences[type].lookupParams || {},
    type,
    ids,
    options
  )
}

const referencePermissions = {
  processes: PermissionCode.PROCESS_READ,
  bom_versions: PermissionCode.BOM_READ,
  sales_orders: PermissionCode.SALES_ORDER_READ,
  customers: PermissionCode.CUSTOMER_READ,
  suppliers: PermissionCode.SUPPLIER_READ,
  materials: PermissionCode.MATERIAL_READ,
  products: PermissionCode.PRODUCT_READ,
  product_skus: PermissionCode.PRODUCT_SKU_READ,
  inventory_lots: PermissionCode.WAREHOUSE_INVENTORY_READ,
  purchase_receipts: PermissionCode.PURCHASE_RECEIPT_READ,
}
export function canReadReference(profile, type) {
  if (profile && type === 'finance_facts') return [PermissionCode.FINANCE_RECEIVABLE_READ, PermissionCode.FINANCE_PAYABLE_READ].some((code) => hasActionPermission(profile, code))
  if (profile && type === 'production_orders') return [PermissionCode.PMC_PLAN_READ, PermissionCode.PRODUCTION_WIP_READ].some((code) => hasActionPermission(profile, code))
  if (profile && type === 'units') {
    return [
      PermissionCode.MATERIAL_READ, PermissionCode.PRODUCT_READ, PermissionCode.BOM_READ, PermissionCode.SALES_ORDER_ITEM_READ,
      PermissionCode.WAREHOUSE_INBOUND_READ, PermissionCode.SALES_ORDER_READ, PermissionCode.PURCHASE_ORDER_READ,
      PermissionCode.OUTSOURCING_ORDER_READ, PermissionCode.PMC_PLAN_READ, PermissionCode.PRODUCTION_WIP_READ,
      PermissionCode.WAREHOUSE_INVENTORY_READ, PermissionCode.SHIPMENT_READ, PermissionCode.QUALITY_INSPECTION_READ,
      PermissionCode.PRODUCTION_FACT_READ, PermissionCode.OUTSOURCING_FACT_READ, PermissionCode.PURCHASE_RECEIPT_READ,
    ].some((code) => hasActionPermission(profile, code))
  }
  return (
    !profile ||
    !referencePermissions[type] ||
    hasActionPermission(profile, referencePermissions[type])
  )
}
