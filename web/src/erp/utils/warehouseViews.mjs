import { INVENTORY_VIEWS } from '../../common/consts/inventoryViews.mjs'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { WarehouseProductionKind } from '../../common/consts/statuses.generated.mjs'
import { hasActionPermission } from './masterDataOrderView.mjs'

export const reservationReadPermissions = [PermissionCode.WAREHOUSE_INVENTORY_READ, PermissionCode.SALES_ORDER_READ]

export const WAREHOUSE_HANDLING_VIEWS = {
  inbound: [
    { key: 'purchase', label: '采购收货', permissions: [PermissionCode.PURCHASE_RECEIPT_READ, PermissionCode.WAREHOUSE_INBOUND_READ] },
    { key: 'receipt-review', label: '收货核对', permissions: [PermissionCode.PURCHASE_RECEIPT_READ, PermissionCode.WAREHOUSE_INBOUND_READ], requires: PermissionCode.QUALITY_INSPECTION_READ },
    { key: 'completion', label: '成品入库', permissions: [PermissionCode.PRODUCTION_FACT_READ], workKind: WarehouseProductionKind.RECEIPT },
    { key: 'outsourcing-return', label: '委外回货', permissions: [PermissionCode.OUTSOURCING_FACT_READ], view: 'outsourcing', factType: 'RETURN_RECEIPT' },
  ],
  outbound: [
    { key: 'material-issue', label: '生产领料', permissions: [PermissionCode.PRODUCTION_FACT_READ], view: 'production', factType: 'MATERIAL_ISSUE' },
    { key: 'outsourcing-issue', label: '委外发料', permissions: [PermissionCode.OUTSOURCING_FACT_READ], view: 'outsourcing', factType: 'MATERIAL_ISSUE' },
  ],
}

// 页头与内容使用同一份分类及权限投影，URL 决定当前子视图。
export function resolveWarehouseView(pathname, search, adminProfile) {
  const params = new URLSearchParams(search)
  if (pathname === '/erp/warehouse/inventory') {
    const allowed = (permission) => hasActionPermission(adminProfile, permission)
    const items = allowed(PermissionCode.WAREHOUSE_INVENTORY_READ) ? [...INVENTORY_VIEWS] : []
    if (allowed(PermissionCode.WAREHOUSE_ADJUSTMENT_CREATE) || allowed(PermissionCode.WAREHOUSE_ADJUSTMENT_APPROVE)) {
      items.push({ key: 'operations', label: '库存作业' })
    }
    if (allowed(PermissionCode.WAREHOUSE_OUTBOUND_READ) && reservationReadPermissions.some(allowed)) {
      items.push({ key: 'reservations', label: '库存预留' })
    }
    const requested = params.get('workspace') === 'operations' || params.has('inventory_operation_id')
      ? 'operations' : params.get('view')
    return {
      label: '库存台账分类',
      items,
      activeKey: (items.find(({ key }) => key === requested) || items[0])?.key,
      parameter: 'view',
      pathname,
      search,
    }
  }
  const direction = pathname === '/erp/warehouse/inbound' ? 'inbound'
    : pathname === '/erp/warehouse/outbound' ? 'outbound' : ''
  if (!direction) return null
  const items = WAREHOUSE_HANDLING_VIEWS[direction]
    .filter(({ permissions, requires }) => (!requires || hasActionPermission(adminProfile, requires)) && permissions.some((code) => hasActionPermission(adminProfile, code)))
  const requested = params.get('warehouse_view') || (params.has('receipt_id') ? 'purchase' : '')
  return {
    label: direction === 'inbound' ? '收货入库分类' : '发料领用分类',
    items,
    activeKey: (items.find(({ key }) => key === requested) || items[0])?.key,
    parameter: 'warehouse_view',
    pathname,
    search,
  }
}

export function warehouseViewPath(navigation, key) {
  if (key === navigation.activeKey || !navigation.items.some((item) => item.key === key)) return null
  // 只有三种台账查询可共用批次与来源定位，办理和预留各用自己的来源。
  const isLedger = (value) => INVENTORY_VIEWS.some((item) => item.key === value)
  const current = new URLSearchParams(navigation.search)
  const keepSource = isLedger(key) && !current.has('workspace') &&
    !current.has('inventory_operation_id') && (!current.has('view') || isLedger(current.get('view')))
  const params = keepSource ? current : new URLSearchParams()
  params.set(key === 'operations' ? 'workspace' : navigation.parameter, key)
  return `${navigation.pathname}?${params}`
}
