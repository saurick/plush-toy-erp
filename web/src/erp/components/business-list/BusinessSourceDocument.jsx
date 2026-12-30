import React, { useState } from 'react'
import { Button } from 'antd'
import { useInRouterContext } from 'react-router-dom'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { PermissionCode } from '@/common/consts/permissions.generated.mjs'
import { BUSINESS_ROUTE_PATHS } from '@/common/consts/businessRoutePaths.mjs'
import { getFinanceFact } from '@/common/api/financeReadApi.mjs'
import useDesktopDocumentAccess from '../../hooks/useDesktopDocumentAccess.js'
import useBusinessNavigate from '../../hooks/useBusinessNavigate.js'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { canReadProductionExceptionDecisions } from '../../utils/productionRecordViews.mjs'
import { businessSourceRouteFor, normalizedSourceType } from '../../utils/businessSourceNavigation.mjs'
import { relatedDocumentRoute } from '../../utils/relatedDocumentNavigation.mjs'
import { BusinessSourceDocument } from '../help/BusinessContextHelp.jsx'

const sourcePermissions = {
  SALES_ORDER: PermissionCode.SALES_ORDER_READ,
  PURCHASE_ORDER: PermissionCode.PURCHASE_ORDER_READ,
  QUALITY_INSPECTION: PermissionCode.QUALITY_INSPECTION_READ,
  FINANCE_PAYMENT: PermissionCode.FINANCE_PAYMENT_READ,
  SHIPMENT: PermissionCode.SHIPMENT_READ,
  PURCHASE_RECEIPT: PermissionCode.PURCHASE_RECEIPT_READ,
  PRODUCTION_FACT: PermissionCode.PRODUCTION_FACT_READ,
  OUTSOURCING_ORDER: PermissionCode.OUTSOURCING_ORDER_READ,
  OUTSOURCING_FACT: (profile) => hasActionPermission(profile, PermissionCode.OUTSOURCING_ORDER_READ) && hasActionPermission(profile, PermissionCode.OUTSOURCING_FACT_READ),
  PRODUCTION_ORDER: [PermissionCode.PMC_PLAN_READ, PermissionCode.PRODUCTION_WIP_READ],
  INVENTORY_OPERATION: [PermissionCode.WAREHOUSE_ADJUSTMENT_CREATE, PermissionCode.WAREHOUSE_ADJUSTMENT_APPROVE],
  PRODUCTION_EXCEPTION: canReadProductionExceptionDecisions,
}

const financeTargets = {
  RECEIVABLE: [BUSINESS_ROUTE_PATHS.receivables, PermissionCode.FINANCE_RECEIVABLE_READ],
  PAYABLE: [BUSINESS_ROUTE_PATHS.payables, PermissionCode.FINANCE_PAYABLE_READ],
  INVOICE: [BUSINESS_ROUTE_PATHS.invoices, PermissionCode.FINANCE_INVOICE_READ],
}

// Reconciliation rows identify a finance fact, but do not say which ledger owns it.
// Resolve on activation so a page of records never triggers a request per row.
function FinanceSource({ id, children }) {
  const canOpen = useDesktopDocumentAccess()
  const navigate = useBusinessNavigate()
  const begin = useLatestRequestCoordinator()
  const [loading, setLoading] = useState(false)
  if (!Object.values(financeTargets).some(([path, permission]) => canOpen(path, permission))) return children
  const open = async (event) => {
    event.stopPropagation()
    const request = begin('finance-source')
    setLoading(true)
    try {
      const fact = await getFinanceFact({ id }, { signal: request.signal })
      if (!request.isCurrent()) return
      const target = financeTargets[fact?.fact_type]
      if (fact?.id !== id || !target || !canOpen(...target) || !fact.source_type || !fact.source_id) {
        message.warning('当前无法打开来源账款，请核对来源和查看权限')
        return
      }
      navigate(relatedDocumentRoute(target[0], {
        fact_id: id, source_type: fact.source_type, source_id: fact.source_id,
      }, { keyword: fact.fact_no, source: 'finance-fact' }))
    } catch (error) {
      if (request.isCurrent()) message.error(getActionErrorMessage(error, '读取核对来源'))
    } finally {
      if (request.isCurrent()) setLoading(false)
      request.finish()
    }
  }
  return <Button data-business-cell-interaction="identity" type="link" size="small" loading={loading} onClick={open}>{children}</Button>
}

export default function RelatedSourceDocument(props) {
  const inRouter = useInRouterContext()
  const { showType = true, number, fallback, label: sourceLabel, type } = props
  const label = showType ? sourceLabel : null
  if (!inRouter) return <BusinessSourceDocument label={label} number={number || fallback} />
  return <SourceNumber {...props} type={normalizedSourceType(type)} label={label} />
}

function SourceNumber({ type, id, label, number, source, fallback, factType }) {
  const canOpen = useDesktopDocumentAccess()
  if (type === 'FINANCE_FACT' && number && Number.isSafeInteger(id) && id > 0) {
    if (!factType) {
      return <BusinessSourceDocument label={label} number={<FinanceSource id={id}>{number}</FinanceSource>} />
    }
    const ledger = Object.hasOwn(financeTargets, factType) && financeTargets[factType]
    const to = ledger && canOpen(...ledger) ? relatedDocumentRoute(ledger[0], { fact_id: id }) : ''
    return <BusinessSourceDocument label={label} number={number} to={to} />
  }
  const path = businessSourceRouteFor(type, id, { keyword: number, source })
  const permission = sourcePermissions[type]
  const target = number && path && permission && canOpen(path, permission) ? path : ''
  const content = number || fallback
  return <BusinessSourceDocument label={label} number={content} to={target} />
}
