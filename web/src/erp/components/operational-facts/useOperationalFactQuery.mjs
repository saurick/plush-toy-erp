import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { getFinanceFact, listAllProductionFacts } from '../../api/operationalFactApi.mjs'
import { hasAnyPermission } from './OperationalFactForms.jsx'
import { resolveOperationalFactRouteRecord } from '../../utils/operationalFactRelatedNavigation.mjs'
import {
  DEFAULT_OPERATIONAL_FACT_PAGINATION,
  buildOperationalFactViewConfigs,
} from './operationalFactPageConfig.mjs'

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

  const [listFailed, setListFailed] = useState(false)
  const [loading, setLoading] = useState(false)

  const [rowsByKey, setRowsByKey] = useState({})

  const [totalByKey, setTotalByKey] = useState({})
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

  const [detailRecord, setDetailRecordValue] = useState(null)
  const [detailRecordID, setDetailRecordID] = useBusinessPageState(
    'detailRecordID',
    0
  )
  const setDetailRecord = useCallback(
    (record) => {
      setDetailRecordValue(record)
      setDetailRecordID(record?.id || 0)
    },
    [setDetailRecordID]
  )

  const listRequestVersionRef = useRef(0)

  const mountedRef = useRef(false)

  const routeSalesOrderID = searchParamPositiveInt(
    searchParams,
    'sales_order_id'
  )

  const routeSourceID = searchParamPositiveInt(searchParams, 'source_id')

  const routeSourceType = searchParamText(searchParams, 'source_type')

  const routeFactID = searchParamPositiveInt(searchParams, 'fact_id')

  const linkedContext = linkedDocumentContext(searchParams)

  const linkedKeyword = linkedContext.keyword

  const baseConfigs = useMemo(() => buildOperationalFactViewConfigs(), [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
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

  const activeTotal = totalByKey[currentActiveKey] || 0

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

  const activePagination =
    paginationByKey[currentActiveKey] || DEFAULT_OPERATIONAL_FACT_PAGINATION

  const activeDateField =
    dateFieldByKey[currentActiveKey] ||
    activeConfig.defaultDateField ||
    'occurred_at'

  const resetPaginationForKey = useCallback(
    (key = currentActiveKey) => {
      setPaginationByKey((prev) => ({
        ...prev,
        [key]: {
          ...(prev[key] || DEFAULT_OPERATIONAL_FACT_PAGINATION),
          current: 1,
        },
      }))
    },
    [currentActiveKey, setPaginationByKey]
  )

  const classification = !routeFactID && !(routeSourceID && routeSourceType) && (
    currentActiveKey === 'production' && !activeConfig.listParams?.fact_type
      ? 'fact_type'
      : currentActiveKey === 'finance' && activeConfig.listParams?.fact_type === 'PAYABLE'
        ? 'source_type' : ''
  )

  const routeListParamsForKey = useCallback(
    (key) => {
      if (['shipments', 'reservations'].includes(key) && routeSalesOrderID) {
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

  const loadRows = useCallback(
    async (key = currentActiveKey) => {
      const config = configs[key]
      if (!config) {
        return
      }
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
        setRowsByKey((prev) => ({ ...prev, [key]: [] }))
        setSelectedByKey((prev) => ({ ...prev, [key]: null }))
        setTotalByKey((prev) => ({ ...prev, [key]: 0 }))
        setLoading(false)
        return
      }
      setListFailed(false)
      setLoading(true)
      setStatusCountsByKey((prev) => ({ ...prev, [key]: null }))
      try {
        const pagination = paginationByKey[key] || activePagination
        const exactRouteContext = Boolean(
          routeFactID || routeSalesOrderID || (routeSourceType && routeSourceID)
        )
        const exactProductionFactID =
          key === 'production' ? Number(routeFactID || 0) : 0
        let exactFinanceFact = null
        if (key === 'finance' && routeFactID && routeSourceType && routeSourceID) {
          exactFinanceFact = await getFinanceFact({ id: routeFactID })
          if (!exactFinanceFact || exactFinanceFact.id !== routeFactID ||
            exactFinanceFact.source_type !== routeSourceType || exactFinanceFact.source_id !== routeSourceID ||
            (config.listParams?.fact_type && exactFinanceFact.fact_type !== config.listParams.fact_type)) {
            throw new Error('账款与当前来源不一致，请重新读取任务')
          }
        }
        const data = exactFinanceFact ? { [config.listKey]: [exactFinanceFact], total: 1 } :
          exactProductionFactID > 0
            ? await listAllProductionFacts({
                keyword: String(exactProductionFactID),
              })
            : await config.list(
                compactParams({
                  include_status_counts: ['finance', 'production', 'reservations'].includes(key) ? true : undefined,
                  status: statusFilter,
                  keyword: trimOptional(
                    linkedDocumentRequestKeyword({
                      localKeyword: keyword,
                      linkedKeyword,
                      hasExactContext: exactRouteContext,
                    })
                  ),
                  date_field: dateFieldByKey[key] || config.defaultDateField,
                  date_from: dateRangeByKey[key]?.[0] || undefined,
                  date_to: dateRangeByKey[key]?.[1] || undefined,
                  ...(config.listParams || {}),
                  ...routeListParamsForKey(key),
                  ...getBusinessPaginationParams(pagination),
                })
              )
        const listedRows = Array.isArray(data?.[config.listKey])
          ? data[config.listKey]
          : []
        const nextRows =
          exactProductionFactID > 0
            ? listedRows.filter(
                (item) => Number(item?.id || 0) === exactProductionFactID
              )
            : await loadAccountPartyNames(listedRows, config, adminProfile, { isCurrent: shouldApplyRequest })
        if (!shouldApplyRequest()) {
          return
        }
        setStatusCountsByKey((prev) => ({
          ...prev,
          [key]: resolveBusinessStatusCounts(data, { hasExactContext: exactProductionFactID > 0 || Boolean(exactFinanceFact), exactRecord: nextRows[0] || null }),
        }))
        setRowsByKey((prev) => ({
          ...prev,
          [key]: nextRows,
        }))
        setSelectedByKey((prev) => {
          const routeRecord = resolveOperationalFactRouteRecord(nextRows, {
            activeKey: key,
            factID: routeFactID,
            sourceType: routeSourceType,
            sourceID: routeSourceID,
            total:
              exactProductionFactID > 0
                ? nextRows.length
                : Number(data?.total || 0),
          })
          const hasRouteSelection = Boolean(
            (key === 'production' && routeFactID) ||
            (key === 'finance' && routeSourceType && routeSourceID)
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
        setTotalByKey((prev) => ({
          ...prev,
          [key]:
            exactProductionFactID > 0
              ? nextRows.length
              : Number(data?.total || 0),
        }))
        return nextRows
      } catch (error) {
        if (shouldApplyRequest()) {
          setSelectedByKey((prev) => ({ ...prev, [key]: null }))
          setDetailRecord(null)
          setListFailed(true)
          message.error(getActionErrorMessage(error, `加载${config.title}`))
        }
        return null
      } finally {
        if (shouldApplyRequest()) {
          setLoading(false)
        }
      }
    },
    [
      activePagination,
      adminProfile,
      configs,
      currentActiveKey,
      dateFieldByKey,
      dateRangeByKey,
      keyword,
      linkedKeyword,
      paginationByKey,
      routeFactID,
      routeListParamsForKey,
      routeSalesOrderID,
      routeSourceID,
      routeSourceType,
      statusFilter,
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
      const exactProductionFactID =
        currentActiveKey === 'production' ? Number(routeFactID || 0) : 0
      const exactRouteContext = Boolean(
        routeFactID || routeSalesOrderID || (routeSourceType && routeSourceID)
      )
      const data =
        exactProductionFactID > 0
          ? await listAllProductionFacts(
              { keyword: String(exactProductionFactID) },
              { signal }
            )
          : await activeConfig.listAll(
              compactParams({
                status: statusFilter,
                keyword: trimOptional(
                  linkedDocumentRequestKeyword({
                    localKeyword: keyword,
                    linkedKeyword,
                    hasExactContext: exactRouteContext,
                  })
                ),
                date_field: activeDateField,
                date_from: dateRangeByKey[currentActiveKey]?.[0] || undefined,
                date_to: dateRangeByKey[currentActiveKey]?.[1] || undefined,
                ...(activeConfig.listParams || {}),
                ...routeListParamsForKey(currentActiveKey),
              }),
              { signal }
            )
      const exportRows = data?.[activeConfig.listKey]
      return exactProductionFactID > 0 && Array.isArray(exportRows)
        ? exportRows.filter(
            (item) => Number(item?.id || 0) === exactProductionFactID
          )
        : loadAccountPartyNames(exportRows, activeConfig, adminProfile, { signal, isCurrent: () => !signal?.aborted })
    },
    [
      activeConfig,
      activeDateField,
      adminProfile,
      currentActiveKey,
      dateRangeByKey,
      keyword,
      linkedKeyword,
      routeFactID,
      routeListParamsForKey,
      routeSalesOrderID,
      routeSourceID,
      routeSourceType,
      statusFilter,
    ]
  )

  const clearRouteContext = useCallback(
    (keys) => {
      const nextParams = clearLinkedDocumentParams(searchParams)
      const keysToDelete =
        Array.isArray(keys) && keys.length > 0
          ? keys
          : ['sales_order_id', 'source_type', 'source_id', 'fact_id']
      keysToDelete.forEach((key) => nextParams.delete(key))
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
    if (routeSalesOrderID || routeFactID) {
      setKeyword(searchKeyword)
      clearRouteContext()
    } else resetPaginationForKey()
  }, [
    activeConfig.defaultDateField,
    resetPaginationForKey,
    routeSalesOrderID,
    routeFactID,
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
    listFailed,
    rowsByKey,
    setPaginationByKey,
    selectedByKey,
    setSelectedByKey,
    detailRecord,
    detailRecordID,
    setDetailRecord,
    routeSalesOrderID,
    routeSourceID,
    routeSourceType,
    routeFactID,
    linkedKeyword,
    configs,
    currentActiveKey,
    activeConfig,
    activeTotal,
    statusCounts: statusCountsByKey[currentActiveKey] ?? null,
    openOperationalFactDetails,
    activePagination,
    activeDateField,
    resetPaginationForKey,
    loadRows,
    loadExportRows,
    clearRouteContext,
    clearFilters,
  }
}
