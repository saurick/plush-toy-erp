import { RpcErrorCode } from '../../common/consts/errorCodes.generated.js'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { BusinessPaginationPolicy } from '../../common/consts/policies.generated.mjs'
import { hasActionPermission } from '../../erp/utils/masterDataOrderView.mjs'
import { LIFECYCLE_SCOPE } from '../../erp/utils/lifecycleScope.mjs'
import { REFERENCE_PAGE_SIZE } from '../../erp/utils/referencePagination.mjs'
import { standardUnitForLabel } from '../../erp/utils/unitQuantity.mjs'
import { stylePaginatedRpcData, styleRpcResult } from '../../../scripts/style-l1/rpcMockResult.mjs'
import { unitExamples } from './unitExamples.generated.mjs'

// Match the any-of guard on handleMasterDataReference for the offline preview.
const unitReadPermissions = [
  PermissionCode.MATERIAL_READ,
  PermissionCode.PRODUCT_READ,
  PermissionCode.BOM_READ,
  PermissionCode.SALES_ORDER_ITEM_READ,
  PermissionCode.WAREHOUSE_INBOUND_READ,
  PermissionCode.SALES_ORDER_READ,
  PermissionCode.PURCHASE_ORDER_READ,
  PermissionCode.OUTSOURCING_ORDER_READ,
  PermissionCode.PMC_PLAN_READ,
  PermissionCode.PRODUCTION_WIP_READ,
  PermissionCode.WAREHOUSE_INVENTORY_READ,
  PermissionCode.SHIPMENT_READ,
  PermissionCode.QUALITY_INSPECTION_READ,
  PermissionCode.PRODUCTION_FACT_READ,
  PermissionCode.OUTSOURCING_FACT_READ,
  PermissionCode.PURCHASE_RECEIPT_READ,
]

export function readPreviewUnits(actor, params, productionUnit) {
  if (!unitReadPermissions.some((key) => hasActionPermission(actor, key))) {
    return { code: RpcErrorCode.PERMISSION_DENIED, message: '权限不足', data: {} }
  }
  const { ids } = params
  const scope = String(params.lifecycle_scope ?? '').trim().toLowerCase()
  if (
    (Object.hasOwn(params, 'ids') && (
      !Array.isArray(ids) || !ids.length || ids.length > REFERENCE_PAGE_SIZE ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !Number.isSafeInteger(id) || id <= 0)
    )) ||
    (scope && !Object.values(LIFECYCLE_SCOPE).includes(scope))
  ) {
    return { code: RpcErrorCode.INVALID_PARAM, message: '请求参数错误', data: {} }
  }
  // Existing production fixtures reference this unit by ID.
  const units = unitExamples.some(({ id }) => id === productionUnit.id)
    ? unitExamples
    : [...unitExamples, productionUnit]
  const activeOnly = scope === LIFECYCLE_SCOPE.CURRENT || params.active_only === true
  const keyword = String(params.keyword ?? '').trim()
  const foldedKeyword = keyword.toLowerCase()
  const canonicalName = standardUnitForLabel(keyword)?.name
  const matching = units.filter(({ name, code, is_active }) =>
    (scope === LIFECYCLE_SCOPE.HISTORY ? !is_active : !activeOnly || is_active) &&
    (name.toLowerCase().includes(foldedKeyword) ||
      code.toLowerCase().includes(foldedKeyword) || name === canonicalName)
  ).sort((left, right) => right.id - left.id)
  const { defaultPageSize, maxPageSize } = BusinessPaginationPolicy
  return styleRpcResult(stylePaginatedRpcData(matching, 'units', {
    ids,
    limit: typeof params.limit === 'number' ? Math.trunc(params.limit) : defaultPageSize,
    offset: typeof params.offset === 'number' ? Math.trunc(params.offset) : 0,
  }, defaultPageSize, maxPageSize))
}
