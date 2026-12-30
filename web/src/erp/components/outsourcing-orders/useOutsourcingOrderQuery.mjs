import { useCallback, useEffect, useMemo, useState } from 'react'
import useBusinessPageState from '../../hooks/useBusinessPageState.js'
import useBusinessSearchParams from '../../hooks/useBusinessSearchParams.js'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'

import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { resolveBusinessStatusCounts } from '../../utils/businessStatusCounts.mjs'
import { useBusinessQuerySnapshot } from '../business-list/OrderQueryFeedback.jsx'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import {
  listAllOutsourcingOrders,
  getOutsourcingOrder,
  listOutsourcingOrders,
} from '../../api/masterDataOrderApi.mjs'
import { readOutsourcingFact } from '../../api/operationalFactApi.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import {
  DEFAULT_OUTSOURCING_ORDER_PAGINATION,
  OUTSOURCING_ORDER_STATUS_OPTIONS,
  parseOutsourcingOrderSortValue,
} from './outsourcingOrderPageConfig.mjs'
import { searchParamPositiveInt } from '../../utils/routeQuery.mjs'
import {
  clearLinkedDocumentParams,
  linkedDocumentContext,
  linkedDocumentRequestKeyword,
} from '../../utils/relatedDocumentNavigation.mjs'
import { resolveExactRecordPage } from '../../utils/businessPagination.mjs'
import {
  LIFECYCLE_SCOPE,
  filterLifecycleStatusOptions,
  lifecycleScopeFromSearchParams,
  lifecycleScopeIncludesStatus,
  withLifecycleScopeSearchParam,
} from '../../utils/lifecycleScope.mjs'

export function useOutsourcingOrderQuery({ adminProfile }) {
  const [searchParams, setSearchParams] = useBusinessSearchParams()
  const { sourceOnly, reportSourceReadError } = useBusinessPageContext()?.taskBusiness || {}

  const [statusCounts, setStatusCounts] = useState(null)

  const [loading, setLoading] = useState(false)

  const [keyword, setKeyword] = useBusinessPageState('keyword', '')

  const [lifecycleScope, setLifecycleScope] = useState(() =>
    lifecycleScopeFromSearchParams(searchParams)
  )

  const [statusFilter, setStatusFilter] = useState('')

  const [contractKind, setContractKind] = useState('')
  const [supplierFilter, setSupplierFilter] = useState('')

  const [dateField, setDateField] = useState('order_date')

  const [dateRange, setDateRange] = useState([null, null])

  const [sortValue, setSortValue] = useState('updated_at:desc')

  const [pagination, setPagination] = useState(
    DEFAULT_OUTSOURCING_ORDER_PAGINATION
  )

  const [selectedRow, setSelectedRow] = useState(null)

  const lifecycleStatusOptions = useMemo(
    () =>
      filterLifecycleStatusOptions(
        OUTSOURCING_ORDER_STATUS_OPTIONS,
        lifecycleScope,
        ['closed', 'canceled']
      ),
    [lifecycleScope]
  )

  const routeOutsourcingOrderID = searchParamPositiveInt(
    searchParams,
    'outsourcing_order_id'
  )

  const routeOutsourcingFactID = searchParamPositiveInt(
    searchParams,
    'outsourcing_fact_id'
  )

  const linkedKeyword = linkedDocumentContext(searchParams).keyword

  const linkedRouteKey = `${routeOutsourcingOrderID}:${routeOutsourcingFactID}`

  const [resolvedLinkedContext, setResolvedLinkedContext] = useState({
    routeKey: '',
    keyword: '',
  })

  const resolvedLinkedKeyword =
    resolvedLinkedContext.routeKey === linkedRouteKey
      ? resolvedLinkedContext.keyword
      : ''

  const canReadOutsourcingFacts = hasActionPermission(
    adminProfile,
    PermissionCode.OUTSOURCING_FACT_READ
  )

  const beginLatestRequest = useLatestRequestCoordinator()

  const outsourcingListParams = useMemo(() => {
    const routeSelectedID = Number(routeOutsourcingOrderID || 0)
    const routeFactID = Number(routeOutsourcingFactID || 0)
    const { sortBy, sortDirection } = parseOutsourcingOrderSortValue(sortValue)
    return {
      keyword: linkedDocumentRequestKeyword({
        localKeyword: keyword,
        linkedKeyword,
        hasExactContext: Boolean(routeSelectedID || routeFactID),
      }),
      contract_kind: routeSelectedID || routeFactID ? undefined : contractKind || undefined,
      supplier_id: supplierFilter || undefined,
      lifecycle_status: statusFilter,
      lifecycle_scope: lifecycleScope,
      date_field: dateField,
      date_from: dateRange?.[0] || undefined,
      date_to: dateRange?.[1] || undefined,
      sort_by: sortBy,
      sort_direction: sortDirection,
    }
  }, [
    dateField,
    dateRange,
    keyword,
    linkedKeyword,
    lifecycleScope,
    routeOutsourcingFactID,
    routeOutsourcingOrderID,
    sortValue,
    statusFilter,
    contractKind,
    supplierFilter,
  ])

  const { records: rows, total, displayedPagination, commit, fail, blocked, queryFailure } =
    useBusinessQuerySnapshot(adminProfile, linkedRouteKey, outsourcingListParams, pagination, loading)

  const loadRouteOrder = useCallback(
    async ({ signal }) => {
      const routeSelectedID = Number(routeOutsourcingOrderID || 0)
      const routeFactID = Number(routeOutsourcingFactID || 0)
      if (routeSelectedID > 0 && !routeFactID) {
        const order = await getOutsourcingOrder({ id: routeSelectedID }, { signal })
        return order?.id === routeSelectedID ? order : null
      }
      if (routeFactID <= 0 || !canReadOutsourcingFacts) return null
      const sourceFact = await readOutsourcingFact(routeFactID, { signal })
      if (
        String(sourceFact?.source_type || '').toUpperCase() !==
          'OUTSOURCING_ORDER' ||
        Number(sourceFact?.source_id || 0) <= 0 || (routeSelectedID > 0 && sourceFact.source_id !== routeSelectedID)
      ) {
        return null
      }
      const order = await getOutsourcingOrder({ id: sourceFact.source_id }, { signal })
      return order?.id === sourceFact.source_id ? order : null
    },
    [canReadOutsourcingFacts, routeOutsourcingFactID, routeOutsourcingOrderID]
  )

  const loadOrders = useCallback(async () => {
    const request = beginLatestRequest('orders')
    const routeSelectedID = Number(routeOutsourcingOrderID || 0)
    const routeFactID = Number(routeOutsourcingFactID || 0)
    const requestRouteKey = `${routeOutsourcingOrderID}:${routeOutsourcingFactID}`
    setResolvedLinkedContext({ routeKey: requestRouteKey, keyword: '' })
    setLoading(true)
    setStatusCounts(null)
    try {
      const [data, routeOrder] = await Promise.all([
        sourceOnly ? null : listOutsourcingOrders(
          {
            ...outsourcingListParams,
            include_status_counts: true,
            limit: pagination.pageSize,
            offset: (pagination.current - 1) * pagination.pageSize,
          },
          { signal: request.signal }
        ),
        loadRouteOrder({ signal: request.signal }),
      ])
      if (!request.isCurrent()) {
        return
      }
      reportSourceReadError?.(null)
      const listedRows = data?.outsourcing_orders || []
      const exactPage = resolveExactRecordPage({
        records: listedRows,
        exactRecord: routeOrder,
        hasExactContext: routeSelectedID > 0 || routeFactID > 0,
        total: Number(data?.total || 0),
      })
      const nextRows = exactPage.records
      commit({ records: nextRows, total: exactPage.total })
      setStatusCounts(resolveBusinessStatusCounts(data, {
        hasExactContext: routeSelectedID > 0 || routeFactID > 0, exactRecord: routeOrder, statusField: 'lifecycle_status',
      }))
      setSelectedRow((prev) => {
        if (routeSelectedID > 0 || routeFactID > 0) return routeOrder
        return prev
          ? nextRows.find((item) => item.id === prev.id) || null
          : null
      })
      setResolvedLinkedContext({
        routeKey: requestRouteKey,
        keyword:
          routeSelectedID > 0 || routeFactID > 0
            ? routeOrder?.outsourcing_order_no || ''
            : '',
      })
    } catch (error) {
      if (isRpcAbortError(error) || !request.isCurrent()) {
        return
      }
      setResolvedLinkedContext({ routeKey: requestRouteKey, keyword: '' })
      if (reportSourceReadError) reportSourceReadError(error)
      fail(error, '加载加工合同')
    } finally {
      if (request.isCurrent()) {
        setLoading(false)
        request.finish()
      }
    }
  }, [
    beginLatestRequest,
    commit,
    fail,
    loadRouteOrder,
    outsourcingListParams,
    pagination,
    reportSourceReadError,
    routeOutsourcingFactID,
    routeOutsourcingOrderID,
    sourceOnly,
  ])

  useEffect(() => {
    loadOrders()
  }, [loadOrders])

  const loadExportOrders = useCallback(
    async ({ signal }) => {
      if (routeOutsourcingOrderID || routeOutsourcingFactID) {
        const routeOrder = await loadRouteOrder({ signal })
        return routeOrder ? [routeOrder] : []
      }
      const result = await listAllOutsourcingOrders(outsourcingListParams, {
        signal,
      })
      return result?.outsourcing_orders
    },
    [
      loadRouteOrder,
      outsourcingListParams,
      routeOutsourcingFactID,
      routeOutsourcingOrderID,
    ]
  )

  const activeFilterCount = [
    outsourcingListParams.contract_kind,
    lifecycleScope !== LIFECYCLE_SCOPE.CURRENT,
    supplierFilter,
    dateRange?.[0] || dateRange?.[1],
    sortValue !== 'updated_at:desc',
  ].filter(Boolean).length

  const clearRouteContext = useCallback(
    (resetScope = false) => {
      const nextParams = clearLinkedDocumentParams(searchParams)
      nextParams.delete('outsourcing_order_id')
      nextParams.delete('outsourcing_fact_id')
      setSearchParams(
        resetScope
          ? withLifecycleScopeSearchParam(nextParams, LIFECYCLE_SCOPE.CURRENT)
          : nextParams,
        { replace: true }
      )
      setResolvedLinkedContext({ routeKey: '', keyword: '' })
      setPagination(DEFAULT_OUTSOURCING_ORDER_PAGINATION)
    },
    [searchParams, setSearchParams]
  )

  const clearFilters = useCallback(() => {
    setContractKind('')
    setSelectedRow(null)
    setLifecycleScope(LIFECYCLE_SCOPE.CURRENT)
    setStatusFilter((current) => lifecycleScopeIncludesStatus(LIFECYCLE_SCOPE.CURRENT, current, ['closed', 'canceled']) ? current : '')
    setSupplierFilter('')
    setDateField('order_date')
    setDateRange([null, null])
    setSortValue('updated_at:desc')
    setPagination((current) => ({ ...current, current: 1 }))
    setSearchParams((current) => withLifecycleScopeSearchParam(current, LIFECYCLE_SCOPE.CURRENT), { replace: true })
  }, [setSearchParams])
  return {
    searchParams,
    setSearchParams,
    rows,
    blocked,
    queryFailure,
    total,
    statusCounts,
    loading,
    keyword,
    setKeyword,
    lifecycleScope,
    setLifecycleScope,
    statusFilter,
    setStatusFilter,
    contractKind,
    setContractKind,
    supplierFilter,
    setSupplierFilter,
    dateField,
    setDateField,
    dateRange,
    setDateRange,
    sortValue,
    setSortValue,
    pagination: displayedPagination,
    setPagination,
    selectedRow: blocked ? null : selectedRow,
    setSelectedRow,
    lifecycleStatusOptions,
    routeOutsourcingOrderID,
    routeOutsourcingFactID,
    linkedKeyword,
    setResolvedLinkedContext,
    resolvedLinkedKeyword,
    canReadOutsourcingFacts,
    beginLatestRequest,
    loadOrders,
    loadExportOrders,
    activeFilterCount,
    clearRouteContext,
    clearFilters,
  }
}
