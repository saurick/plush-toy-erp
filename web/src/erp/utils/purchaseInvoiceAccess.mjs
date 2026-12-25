import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { RpcDomain, RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { SourceActionReadPermissions } from '../../common/consts/sourceActionPermissions.generated.mjs'
import { hasActionPermission } from './masterDataOrderView.mjs'

export function purchaseInvoiceAccess(profile) {
  const can = (permission) => hasActionPermission(profile, permission)
  const sources = (method) =>
    SourceActionReadPermissions[`${RpcDomain.PURCHASE}.${method}`].every(({ permission }) => can(permission))
  const read = can(PermissionCode.FINANCE_INVOICE_READ) && sources(RpcMethod.purchase.GET_PURCHASE_INVOICE_CHECK)
  return {
    read,
    save: read && can(PermissionCode.FINANCE_INVOICE_CONFIRM) && sources(RpcMethod.purchase.SAVE_PURCHASE_INVOICE_CHECK),
  }
}
