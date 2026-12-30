import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useBusinessQuerySnapshot } from '../business-list/OrderQueryFeedback.jsx'
import { normalizeVisualizationPageSize } from '@/common/utils/pagination.mjs'
import useBusinessSearchParams from '../../hooks/useBusinessSearchParams.js'

import { resolveBusinessStatusCounts } from '../../utils/businessStatusCounts.mjs'
import useBusinessPageState from '../../hooks/useBusinessPageState.js'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import {
  compactParams,
  trimOptional,
} from '../../utils/sourceDocumentValues.mjs'
import { canReadReference, loadReferenceIDs } from '../../utils/remoteReferences.mjs'
import { getBusinessPaginationParams } from '../../utils/businessPagination.mjs'
import {
  searchParamPositiveInt,
  searchParamText,
} from '../../utils/routeQuery.mjs'
import {
  clearLinkedDocumentParams,
  linkedDocumentContext,
  linkedDocumentRequestKeyword,
} from '../../utils/relatedDocumentNavigation.mjs'
import { getFinanceFact, readProductionFact } from '../../api/operationalFactApi.mjs'
import { hasAnyPermission } from './OperationalFactForms.jsx'
import { resolveOperationalFactRouteRecord } from '../../utils/operationalFactRelatedNavigation.mjs'
import {
  DEFAULT_OPERATIONAL_FACT_PAGINATION,
  buildOperationalFactViewConfigs,
} from './operationalFactPageConfig.mjs'

const DEFAULT_DUE_PAGE = { current: 1, pageSize: normalizeVisualizationPageSize() }

async function loadAccountPartyNames(rows, config, profile, { signal, isCurrent }) {
  const factType = config.listParams?.fact_type
  if (!['RECEIVABLE', 'PAYABLE'].includes(factType) || !rows?.length) return rows

  const isReceivable = factType === 'RECEIVABLE'
  const type = isReceivable ? 'customers' : 'suppliers'
  const partyType = isReceivable ? 'CUSTOMER' : 'SUPPLIER'
  if (!profile || !canReadReference(profile, type)) return rows
  const ids = rows.filter((row) => row.counterparty_type === partyType).map((row) => row.counterparty_id)
  try {
    const data = await loadReferenceIDs(type, ids, { signal })
    const names = new Map(data[type].map((party) => [party.id, party.name]))
    return rows.map((row) => row.counterparty_type === partyType
      ? { ...row, counterpartyDisplayName: names.get(row.counterparty_id) }
      : row)
  } catch (error) {
    if (signal?.aborted || isRpcAbortError(error)) throw error
    if (isCurrent()) message.error(getActionErrorMessage(error, '加载往来单位名称'))
    return rows
  }
}

export function useOperationalFactQuery({
  enabled = true,
  dueFilter,
  initialActiveKey,
  enabledViews,
  viewOverrides,
  adminProfile,
}) {
  const [searchParams, setSearchParams] = useBusinessSearchParams()

  const [keyword, setKeyword] = useBusinessPageState('keyword', '')

  const [recordKind, setRecordKind] = useBusinessPageState('recordKind', '')
  const [statusFilter, setStatusFilter] = useBusinessPageState(
    'statusFilter',
    ''
  )

  const [dateFieldByKey, setDateFieldByKey] = useBusinessPageState(
    'dateFieldByKey',
    {}
  )

  const [dateRangeByKey, setDateRangeByKey] = useBusinessPageState(
    'dateRangeByKey',
    {}
  )

  const [loading, setLoading] = useState(false)
  const [statusCountsByKey, setStatusCountsByKey] = useState({})

  const [paginationByKey, setPaginationByKey] = useBusinessPageState(
    'paginationByKey',
    {}
  )

  const [selectedByKey, setSelectedByKey] = useState({})
  const [selectedIDsByKey, setSelectedIDsByKey] = useBusinessPageState(
    'selectedIDs',
    {}
  )
  const selectedIDsRef = useRef(selectedIDsByKey)
  selectedIDsRef.current = selectedIDsByKey
  useEffect(() => {
    if (Object.keys(selectedByKey).length === 0) return
    setSelectedIDsByKey((previous) => ({
      ...previous,
      ...Object.fromEntries(
        Object.entries(selectedByKey).map(([key, record]) => [
          key,
          record?.id || null,
        ])
      ),
    }))
  }, [selectedByKey, setSelectedIDsByKey])

  const [detailRecordID, setDetailRecordID] = useBusinessPageState(
    'detailRecordID',
    0
  )
  const setDetailRecord = useCallback(
    (record) => {
      setDetailRecordID(record?.id || 0)
    },
    [setDetailRecordID]
  )

  const listRequestVersionRef = useRef(0)
  const listRequest = useRef(null)

  const mountedRef = useRef(false)

  const routeSalesOrderID = searchParamPositiveInt(
    searchParams,
    'sales_order_id'
  )

  const routeSourceID = searchParamPositiveInt(searchParams, 'source_id')

  const routeSourceType = searchParamText(searchParams, 'source_type')

  const routeFactID = searchParamPositiveInt(searchParams, 'fact_id')
  const invalidLocation = (searchParams.has('fact_id') && !routeFactID) ||
    ((searchParams.has('source_id') || searchParams.has('source_type')) && !(routeSourceType && routeSourceID))

  const linkedContext = linkedDocumentContext(searchParams)

  const linkedKeyword = linkedContext.keyword

  const baseConfigs = useMemo(() => buildOperationalFactViewConfigs(), [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      listRequest.current?.abort()
      listRequestVersionRef.current += 1
    }
  }, [])

  const enabledViewKeys = useMemo(() => {
    const requestedKeys =
      Array.isArray(enabledViews) && enabledViews.length > 0
        ? enabledViews
        : Object.keys(baseConfigs)
    const validKeys = requestedKeys.filter((key) => Boolean(baseConfigs[key]))
    return validKeys.length > 0 ? validKeys : ['production']
  }, [baseConfigs, enabledViews])

  const configs = useMemo(() => {
    const nextConfigs = {}
    enabledViewKeys.forEach((key) => {
      const baseConfig = baseConfigs[key]
      const override = viewOverrides?.[key] || {}
      nextConfigs[key] = {
        ...baseConfig,
        ...override,
        listParams: {
          ...(baseConfig.listParams || {}),
          ...(override.listParams || {}),
        },
      }
    })
    return nextConfigs
  }, [baseConfigs, enabledViewKeys, viewOverrides])

  const fallbackActiveKey =
    enabledViewKeys.find((key) => configs[key]) || 'production'
  const routeView = searchParamText(searchParams, 'view')
  const currentActiveKey = Object.hasOwn(configs, routeView)
    ? routeView
    : Object.hasOwn(configs, initialActiveKey)
      ? initialActiveKey
      : fallbackActiveKey
  const setActiveKey = useCallback(
    (key) => {
      if (!Object.hasOwn(configs, key) || key === currentActiveKey) return
      setSearchParams((current) => {
        const next = new URLSearchParams(current)
        next.set('view', key)
        return next
      })
    },
    [configs, currentActiveKey, setSearchParams]
  )

  const activeConfig = configs[currentActiveKey] || configs[fallbackActiveKey]

  const openOperationalFactDetails = useCallback(
    (record) => {
      if (!record?.id) return
      setSelectedByKey((prev) => ({
        ...prev,
        [currentActiveKey]: record,
      }))
      setDetailRecord(record)
    },
    [currentActiveKey, setDetailRecord]
  )

  const due = currentActiveKey === 'finance' && ['RECEIVABLE', 'PAYABLE'].includes(activeConfig.listParams?.fact_type) ? dueFilter : undefined
  const exact = routeFactID && ['production', 'finance'].includes(currentActiveKey)
  const paginationKey = due && !exact ? 'finance_due' : currentActiveKey
  const activePagination = paginationByKey[paginationKey] || (due && !exact ? DEFAULT_DUE_PAGE : DEFAULT_OPERATIONAL_FACT_PAGINATION)

  const activeDateField =
    dateFieldByKey[currentActiveKey] ||
    activeConfig.defaultDateField ||
    'occurred_at'

  const resetPaginationForKey = useCallback(
    (key = paginationKey) => {
      setPaginationByKey((prev) => ({
        ...prev,
        [key]: {
          ...(prev[key] || (key === 'finance_due' ? DEFAULT_DUE_PAGE : DEFAULT_OPERATIONAL_FACT_PAGINATION)),
          current: 1,
        },
      }))
    },
    [paginationKey, setPaginationByKey]
  )

  const classification = !routeFactID && !(routeSourceID && routeSourceType) && (
    currentActiveKey === 'production' && !activeConfig.listParams?.fact_type
      ? 'fact_type'
      : currentActiveKey === 'finance' && activeConfig.listParams?.fact_type === 'PAYABLE'
        ? 'source_type' : ''
  )

  const routeListParamsForKey = useCallback(
    (key) => {
      if (key === 'reservations' && routeSalesOrderID) {
        return { source_id: routeSalesOrderID }
      }
      if (
        ['production', 'outsourcing'].includes(key) &&
        routeSourceType &&
        routeSourceID
      ) {
        return {
          source_type: routeSourceType,
          source_id: routeSourceID,
        }
      }
      if (key === 'finance' && routeSourceType && routeSourceID) {
        return {
          source_type: routeSourceType,
          source_id: routeSourceID,
        }
      }
      return key === currentActiveKey && classification && recordKind ? { [classification]: recordKind } : {}
    },
    [routeSalesOrderID, routeSourceID, routeSourceType, classification, currentActiveKey, recordKind]
  )

  const [dueCounts, setDueCounts] = useState(null)
  const readExact = useCallback(async (signal) => {
    const fact = currentActiveKey === 'finance'
      ? await getFinanceFact({ id: routeFactID }, { signal })
      : await readProductionFact(routeFactID, { signal })
    if (!fact || fact.id !== routeFactID ||
        (routeSourceType && fact.source_type !== routeSourceType) ||
        (routeSourceID && fact.source_id !== routeSourceID) ||
        (activeConfig.partyType && fact.counterparty_type !== activeConfig.partyType) ||
        (activeConfig.listParams?.fact_type && fact.fact_type !== activeConfig.listParams.fact_type)) {
      throw new Error('业务记录与当前来源不一致，请重新核对')
    }
    return loadAccountPartyNames([fact], activeConfig, adminProfile, { signal, isCurrent: () => !signal?.aborted })
  }, [currentActiveKey, routeFactID, routeSourceID, routeSourceType, activeConfig, adminProfile])

  const listParams = useMemo(() => compactParams({
    due_filter: due,
    status: statusFilter,
    keyword: trimOptional(linkedDocumentRequestKeyword({
      localKeyword: keyword,
      linkedKeyword,
      hasExactContext: Boolean(routeFactID || routeSalesOrderID || (routeSourceType && routeSourceID)),
    })),
    date_field: dateFieldByKey[currentActiveKey] || activeConfig.defaultDateField,
    date_from: dateRangeByKey[currentActiveKey]?.[0] || undefined,
    date_to: dateRangeByKey[currentActiveKey]?.[1] || undefined,
    ...activeConfig.listParams,
    ...routeListParamsForKey(currentActiveKey),
  }), [activeConfig, currentActiveKey, due, dateFieldByKey, dateRangeByKey, keyword, linkedKeyword,
    routeFactID, routeListParamsForKey, routeSalesOrderID, routeSourceID, routeSourceType, statusFilter])
  const { records: activeRows, total: activeTotal, displayedPagination, commit, fail, blocked, queryFailure } =
    useBusinessQuerySnapshot(adminProfile, JSON.stringify([currentActiveKey, routeFactID, routeSalesOrderID,
      routeSourceType, routeSourceID, invalidLocation, activeConfig.listParams]), listParams, activePagination, loading)

  const loadRows = useCallback(
    async (key = currentActiveKey) => {
      const config = configs[key]
      if (!enabled || !config || key !== currentActiveKey || !mountedRef.current) {
        return
      }
      listRequest.current?.abort()
      listRequest.current = new AbortController()
      const { signal } = listRequest.current
      const requestVersion = listRequestVersionRef.current + 1
      listRequestVersionRef.current = requestVersion
      const shouldApplyRequest = () =>
        mountedRef.current && requestVersion === listRequestVersionRef.current
      if (
        Array.isArray(config.readPermissions) &&
        config.readPermissions.length > 0 &&
        !hasAnyPermission(adminProfile, config.readPermissions)
      ) {
        setStatusCountsByKey((prev) => ({ ...prev, [key]: null }))
        commit({ records: [], total: 0 })
        setSelectedByKey((prev) => ({ ...prev, [key]: null }))
        setLoading(false)
        return
      }
      setLoading(true)
      setStatusCountsByKey((prev) => ({ ...prev, [key]: null }))
      try {
        if (invalidLocation) throw new Error('业务定位不完整，请清除定位后重试')
        const pagination = activePagination
        const data = exact ? { [config.listKey]: await readExact(signal), total: 1 } :
          await config.list(compactParams({
            include_status_counts: ['finance', 'production', 'reservations'].includes(key) ? true : undefined,
            ...listParams,
            ...(due ? { limit: pagination.pageSize, offset: (pagination.current - 1) * pagination.pageSize }
              : getBusinessPaginationParams(pagination)),
          }), { signal })
        const listedRows = data?.[config.listKey]
        if (!Array.isArray(listedRows)) throw new Error('业务记录返回不完整')
        const nextRows = exact ? listedRows : await loadAccountPartyNames(listedRows, config, adminProfile, { signal, isCurrent: shouldApplyRequest })
        if (!shouldApplyRequest()) {
          return
        }
        setDueCounts(data.due_counts || null)
        setStatusCountsByKey((prev) => ({
          ...prev,
          [key]: resolveBusinessStatusCounts(data, { hasExactContext: Boolean(exact), exactRecord: nextRows[0] || null }),
        }))
        commit({
          records: nextRows,
          total: Number(data?.total || 0),
        })
        setSelectedByKey((prev) => {
          const routeRecord = resolveOperationalFactRouteRecord(nextRows, {
            partyType: config.partyType,
            activeKey: key,
            factID: routeFactID,
            sourceType: routeSourceType,
            sourceID: routeSourceID,
            total: Number(data?.total || 0),
          })
          const hasRouteSelection = Boolean(
            (key === 'production' && routeFactID) ||
            (key === 'finance' && (routeFactID || (routeSourceType && routeSourceID)))
          )
          if (hasRouteSelection) {
            return {
              ...prev,
              [key]: routeRecord,
            }
          }
          const current = prev[key] || { id: selectedIDsRef.current[key] }
          if (!current?.id) return prev
          const refreshed = nextRows.find((item) => item.id === current.id)
          return {
            ...prev,
            [key]: refreshed || null,
          }
        })
        return nextRows
      } catch (error) {
        if (shouldApplyRequest()) {
          setSelectedByKey((prev) => ({ ...prev, [key]: null }))
          setDetailRecord(null)
          fail(error, `加载${config.title}`)
        }
        return null
      } finally {
        if (shouldApplyRequest()) {
          setLoading(false)
        }
      }
    },
    [
      enabled, activePagination, adminProfile, configs, currentActiveKey, listParams, commit, fail, exact, readExact, due, invalidLocation,
      routeFactID, routeSourceID, routeSourceType,
      setDetailRecord,
    ]
  )

  useEffect(() => {
    loadRows(currentActiveKey)
  }, [currentActiveKey, loadRows])

  const loadExportRows = useCallback(
    async ({ signal }) => {
      if (
        Array.isArray(activeConfig.readPermissions) &&
        activeConfig.readPermissions.length > 0 &&
        !hasAnyPermission(adminProfile, activeConfig.readPermissions)
      ) {
        return []
      }
      if (invalidLocation) throw new Error('业务定位不完整，请清除定位后重试')
      if (exact) return readExact(signal)
      const data = await activeConfig.listAll(listParams, { signal })
      return loadAccountPartyNames(data?.[activeConfig.listKey], activeConfig, adminProfile, { signal, isCurrent: () => !signal?.aborted })
    },
    [activeConfig, adminProfile, exact, invalidLocation, listParams, readExact]
  )

  const clearRouteContext = useCallback(
    () => {
      const nextParams = clearLinkedDocumentParams(searchParams)
      for (const key of ['sales_order_id', 'source_type', 'source_id', 'fact_id']) nextParams.delete(key)
      setSearchParams(nextParams, { replace: true })
      resetPaginationForKey()
    },
    [resetPaginationForKey, searchParams, setSearchParams]
  )

  const clearFilters = useCallback((searchKeyword = linkedKeyword || keyword) => {
    setRecordKind('')
    if (!['finance', 'production', 'reservations'].includes(currentActiveKey)) setStatusFilter('')
    setDateFieldByKey((prev) => ({
      ...prev,
      [currentActiveKey]: activeConfig.defaultDateField || 'occurred_at',
    }))
    setDateRangeByKey((prev) => ({
      ...prev,
      [currentActiveKey]: ['', ''],
    }))
    if (invalidLocation || routeSalesOrderID || routeFactID || routeSourceType || routeSourceID) {
      setKeyword(searchKeyword)
      clearRouteContext()
    } else resetPaginationForKey()
  }, [
    activeConfig.defaultDateField,
    resetPaginationForKey,
    routeSalesOrderID,
    routeFactID,
    routeSourceType,
    routeSourceID,
    invalidLocation,
    linkedKeyword,
    keyword,
    setKeyword,
    clearRouteContext,
    currentActiveKey,
    setStatusFilter,
    setDateFieldByKey,
    setRecordKind,
    setDateRangeByKey,
  ])
  return {
    setActiveKey,
    keyword,
    setKeyword,
    classification,
    recordKind,
    setRecordKind,
    statusFilter,
    setStatusFilter,
    setDateFieldByKey,
    dateRangeByKey,
    setDateRangeByKey,
    loading,
    blocked,
    queryFailure,
    activeRows,
    dueCounts,
    setPaginationByKey,
    paginationKey,
    selectedByKey,
    setSelectedByKey,
    detailRecordID,
    setDetailRecord,
    routeSalesOrderID,
    routeSourceID,
    routeSourceType,
    routeFactID,
    invalidLocation,
    linkedKeyword,
    configs,
    currentActiveKey,
    activeConfig,
    activeTotal,
    statusCounts: statusCountsByKey[currentActiveKey] ?? null,
    openOperationalFactDetails,
    activePagination: displayedPagination,
    activeDateField,
    resetPaginationForKey,
    loadRows,
    loadExportRows,
    clearRouteContext,
    clearFilters,
  }
}
