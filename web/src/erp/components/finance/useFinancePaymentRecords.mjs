import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { financeAccountPage } from '../../utils/financeWorkspaceViews.mjs'
import { currentPageRecord } from '../../utils/businessListSelection.mjs'
import { financePaymentFilterParams } from '../../utils/financePaymentFilters.mjs'

import { showPageLoadError } from '../PageLoadFeedback.jsx'

import { OperationalFactStatus } from '../../../common/consts/statuses.generated.mjs'

import useBusinessPageState from '../../hooks/useBusinessPageState.js'
import { resolveBusinessStatusCounts } from '../../utils/businessStatusCounts.mjs'

import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'

import {
  getFinancePayment,
  listFinanceFacts,
  listAllFinanceCreditNotes,
  listFinancePayments,
} from '../../api/operationalFactApi.mjs'

import { canReadReference } from '../../utils/remoteReferences.mjs'
import { useReferenceRecords, useReferenceHydration } from '../../hooks/useReferenceRecords.js'

import { DEFAULT_BUSINESS_PAGE_SIZE, getBusinessPaginationParams, resetBusinessPaginationCurrent } from '../../utils/businessPagination.mjs'

import { compactParams } from '../../utils/sourceDocumentValues.mjs'

import {
  isPositiveNumeric20Scale6Units,
  numeric20Scale6Units,
} from '../../utils/numeric20Scale6.mjs'

const DEFAULT_FINANCE_FACT_TYPES = ['RECEIVABLE', 'PAYABLE']

function newestPayment(current, incoming) {
  if (current?.id && current.id === incoming?.id && current.version > incoming.version) return current
  return incoming
}

export default function useFinancePaymentRecords({
  outletContext,
  storageKey,
  linkedFinancePaymentID,
  linkedFinanceFactID,
  beginLatestRequest,
  recordType = 'payments',
  financeFactTypes = DEFAULT_FINANCE_FACT_TYPES,
}) {
  const [listFailed, setListFailed] = useState(false)
  const [currentPayment, setCurrentPayment] = useState(null)
  const [paymentRecovery, setPaymentRecovery] = useState(null)

  const [currentCredit, setCurrentCredit] = useState(null)

  const [payments, setPayments] = useState([])

  const [creditNotes, setCreditNotes] = useState([])

  const [financeFacts, setFinanceFacts] = useState([])

  const profile = outletContext?.adminProfile
  const [customers, , mergeCustomers] = useReferenceRecords(profile)
  const [suppliers, , mergeSuppliers] = useReferenceRecords(profile)
  const parties = currentPayment ? [...payments, currentPayment] : payments
  useReferenceHydration({
    customers: { enabled: Boolean(profile) && canReadReference(profile, 'customers'), ids: parties.filter((row) => row.counterparty_type === 'CUSTOMER').map((row) => row.counterparty_id), records: customers, onRecords: mergeCustomers },
    suppliers: { enabled: Boolean(profile) && canReadReference(profile, 'suppliers'), ids: parties.filter((row) => row.counterparty_type === 'SUPPLIER').map((row) => row.counterparty_id), records: suppliers, onRecords: mergeSuppliers },
  }, profile, payments)

  const [tableLoading, setTableLoading] = useState({
    payments: false,
    credits: false,
  })

  const [referenceLoading, setReferenceLoading] = useState(false)

  const [paymentTotal, setPaymentTotal] = useState(0)
  const [paymentTotals, setPaymentTotals] = useState(null)
  const [paymentFilters, setPaymentFilters] = useBusinessPageState('paymentFilters', {})

  const [paymentStatusCounts, setPaymentStatusCounts] = useState(null)

  const [creditTotal, setCreditTotal] = useState(0)

  const [creditStatusCounts, setCreditStatusCounts] = useState(null)

  const [paymentPagination, setPaymentPagination] = useBusinessPageState(
    'paymentPagination',
    { current: 1, pageSize: DEFAULT_BUSINESS_PAGE_SIZE }
  )

  const [creditPagination, setCreditPagination] = useBusinessPageState(
    'creditPagination',
    { current: 1, pageSize: DEFAULT_BUSINESS_PAGE_SIZE }
  )

  const [recordSort, setRecordSort] = useBusinessPageState(
    recordType === 'credits' ? 'creditSort' : 'paymentSort',
    null
  )
  const [displayedSort, setDisplayedSort] = useState(null)
  const changeRecordSort = useCallback((sort) => {
    setRecordSort(sort)
    resetBusinessPaginationCurrent(recordType === 'credits' ? setCreditPagination : setPaymentPagination)
  }, [recordType, setCreditPagination, setPaymentPagination, setRecordSort])

  const [paymentKeyword, setPaymentKeyword] = useBusinessPageState(
    'paymentKeyword',
    ''
  )

  const [creditKeyword, setCreditKeyword] = useBusinessPageState(
    'creditKeyword',
    ''
  )

  const [paymentStatusFilter, setPaymentStatusFilter] = useBusinessPageState(
    'paymentStatusFilter',
    ''
  )

  const [paymentDirectionFilter, setPaymentDirectionFilter] =
    useBusinessPageState('paymentDirectionFilter', '')

  const [creditStatusFilter, setCreditStatusFilter] = useBusinessPageState(
    'creditStatusFilter',
    ''
  )

  const selection = useRef(0)
  const selectedID = useRef(null)
  useLayoutEffect(() => {
    selectedID.current = linkedFinancePaymentID > 0
      ? linkedFinancePaymentID
      : linkedFinanceFactID ? null : Number(storageKey && window.sessionStorage.getItem(storageKey)) || null
    setCurrentPayment(null)
    setPaymentRecovery(null)
  }, [storageKey, linkedFinancePaymentID, linkedFinanceFactID, recordType])
  useLayoutEffect(() => () => { selection.current++ }, [storageKey, linkedFinancePaymentID, linkedFinanceFactID, recordType])
  const rememberPayment = useCallback(
    (payment) => {
      selection.current++
      selectedID.current = payment?.id || null
      setPaymentRecovery(null)
      setCurrentPayment((current) => newestPayment(current, payment || null))
      if (!storageKey) return
      if (payment?.id) window.sessionStorage.setItem(storageKey, String(payment.id))
      else window.sessionStorage.removeItem(storageKey)
    },
    [storageKey]
  )

  const clearPaymentSelection = useCallback(() => rememberPayment(null), [rememberPayment])

  const recoverPayment = useCallback(
    async (id, quiet = false, request = null) => {
      const current = ++selection.current
      const isCurrent = () => selection.current === current && (!request || request.isCurrent())
      try {
        const payment = await getFinancePayment({ id: Number(id) })
        if (!isCurrent()) return null
        rememberPayment(payment)
        return payment
      } catch (error) {
        if (!isCurrent()) return null
        setPaymentRecovery({ id: Number(id), message: getActionErrorMessage(error, '读取收付款最新结果') })
        if (!quiet) {
          message.error(getActionErrorMessage(error, '恢复收付款记录'))
        }
        return null
      }
    },
    [rememberPayment]
  )

  const loadPaymentRows = useCallback(async () => {
    const request = beginLatestRequest('finance-payment-list')
    setTableLoading((current) => ({ ...current, payments: true }))
    setPaymentStatusCounts(null)
    setPaymentTotals(null)
    try {
      const result = await listFinancePayments(
        compactParams({
          include_status_counts: true,
          include_totals: true,
          ...financePaymentFilterParams(paymentFilters, linkedFinanceFactID),
          status: paymentStatusFilter,
          keyword: paymentKeyword.trim(),
          direction: paymentDirectionFilter,
          ...getBusinessPaginationParams(paymentPagination),
          ...recordSort,
        }),
        { signal: request.signal }
      )
      if (!request.isCurrent()) return
      const nextRows = Array.isArray(result?.payments) ? result.payments : []
      setPayments(nextRows)
      setDisplayedSort(recordSort)
      setPaymentTotal(Number(result?.total || 0))
      setPaymentTotals(Array.isArray(result?.totals) ? result.totals : null)
      setPaymentStatusCounts(resolveBusinessStatusCounts(result))
      setListFailed(false)
      const id = selectedID.current
      const match = currentPageRecord(nextRows, { id })
      if (match) {
        // 深链须由点读确认，列表只能更新已经确认过的单据。
        setCurrentPayment((current) => id === linkedFinancePaymentID && !current
          ? null : newestPayment(current, match))
      } else if (!linkedFinancePaymentID || id !== linkedFinancePaymentID) clearPaymentSelection()
    } catch (error) {
      if (!request.isCurrent() || isRpcAbortError(error)) return
      setListFailed(true)
      if (!linkedFinancePaymentID || selectedID.current !== linkedFinancePaymentID) clearPaymentSelection()
      setPayments([])
      setPaymentTotal(0)
      showPageLoadError(error, '加载收付款记录')
    } finally {
      if (request.isCurrent()) {
        setTableLoading((current) => ({ ...current, payments: false }))
      }
      request.finish()
    }
  }, [
    beginLatestRequest,
    clearPaymentSelection,
    linkedFinancePaymentID,
    linkedFinanceFactID,
    paymentDirectionFilter,
    paymentFilters,
    paymentPagination,
    paymentStatusFilter,
    paymentKeyword,
    recordSort,
  ])

  const loadCreditRows = useCallback(async () => {
    const request = beginLatestRequest('finance-credit-list')
    setTableLoading((current) => ({ ...current, credits: true }))
    setCreditStatusCounts(null)
    try {
      const data = await listAllFinanceCreditNotes(
        compactParams({ keyword: creditKeyword.trim(), ...recordSort }),
        { signal: request.signal }
      )
      if (!request.isCurrent()) return
      const result = financeAccountPage(
        data.credit_notes,
        (row) => financeFactTypes.includes(row.finance_fact_type),
        { status: creditStatusFilter, ...getBusinessPaginationParams(creditPagination) }
      )
      const nextRows = result.rows
      setCreditNotes(nextRows)
      setDisplayedSort(recordSort)
      setCreditTotal(Number(result?.total || 0))
      setCreditStatusCounts(resolveBusinessStatusCounts(result))
      setListFailed(false)
      setCurrentCredit((current) => currentPageRecord(nextRows, current))
    } catch (error) {
      if (!request.isCurrent() || isRpcAbortError(error)) return
      setListFailed(true)
      setCurrentCredit(null)
      setCreditNotes([])
      setCreditTotal(0)
      showPageLoadError(error, '加载红冲记录')
    } finally {
      if (request.isCurrent()) {
        setTableLoading((current) => ({ ...current, credits: false }))
      }
      request.finish()
    }
  }, [beginLatestRequest, creditPagination, creditStatusFilter, creditKeyword, recordSort, financeFactTypes])

  const loadFinanceFactReferences = useCallback(async (id) => {
    if (!Number.isSafeInteger(id) || id <= 0 || !financeFactTypes.length) return null
    const request = beginLatestRequest('finance-fact-references')
    setReferenceLoading(true)
    try {
      const data = await listFinanceFacts({
        id,
        credit_eligible: true,
        status: OperationalFactStatus.POSTED,
        ...(financeFactTypes.length === 1 ? { fact_type: financeFactTypes[0] } : {}),
        limit: 1,
        offset: 0,
      }, { signal: request.signal })
      const fact = data?.finance_facts?.[0]
      return request.isCurrent() && fact?.id === id && financeFactTypes.includes(fact.fact_type) ? fact : null
    } finally {
      if (request.isCurrent()) setReferenceLoading(false)
      request.finish()
    }
  }, [beginLatestRequest, financeFactTypes])

  const loadReferences = useCallback(
    () =>
      Promise.allSettled(recordType === 'credits'
        ? [loadCreditRows()]
        : [loadPaymentRows()]),
    [loadCreditRows, loadPaymentRows, recordType]
  )

  useEffect(() => {
    if (recordType === 'payments') loadPaymentRows()
  }, [loadPaymentRows, recordType])

  useEffect(() => {
    if (recordType === 'credits') loadCreditRows()
  }, [loadCreditRows, recordType])

  useEffect(() => {
    if (recordType !== 'payments') return
    if (
      Number.isSafeInteger(linkedFinancePaymentID) &&
      linkedFinancePaymentID > 0
    ) {
      recoverPayment(linkedFinancePaymentID)
    }
  }, [linkedFinancePaymentID, recoverPayment, storageKey, recordType])

  useEffect(
    () => outletContext?.registerPageRefresh?.(loadReferences),
    [loadReferences, outletContext]
  )

  // 列表与单据重读是独立请求，迟到的列表行不能把已选单据的版本降回去。
  const visiblePayments = useMemo(() => payments.map((row) =>
    row.id === currentPayment?.id ? newestPayment(currentPayment, row) : row
  ), [currentPayment, payments])

  const allocationCandidates = useMemo(() => {
    if (!currentPayment) return []
    const factType =
      currentPayment.direction === 'RECEIPT' ? 'RECEIVABLE' : 'PAYABLE'
    return financeFacts.filter(
      (fact) =>
        fact.fact_type === factType &&
        fact.status === OperationalFactStatus.POSTED &&
        Number(fact.counterparty_id || 0) ===
          Number(currentPayment.counterparty_id || 0) &&
        fact.currency === currentPayment.currency &&
        isPositiveNumeric20Scale6Units(
          numeric20Scale6Units(fact.outstanding_amount)
        )
    )
  }, [currentPayment, financeFacts])

  return {
    recordSort,
    displayedSort,
    changeRecordSort,
    paymentRecovery,
    currentPayment,
    currentCredit,
    setCurrentCredit,
    payments: visiblePayments,
    creditNotes,
    financeFacts,
    setFinanceFacts,
    customers,
    suppliers,
    tableLoading,
    listFailed,
    referenceLoading,
    paymentTotal,
    paymentTotals,
    paymentFilters,
    setPaymentFilters,
    paymentStatusCounts,
    creditTotal,
    creditStatusCounts,
    paymentPagination,
    setPaymentPagination,
    creditPagination,
    setCreditPagination,
    paymentKeyword,
    setPaymentKeyword,
    creditKeyword,
    setCreditKeyword,
    paymentStatusFilter,
    setPaymentStatusFilter,
    paymentDirectionFilter,
    setPaymentDirectionFilter,
    creditStatusFilter,
    setCreditStatusFilter,
    rememberPayment,
    clearPaymentSelection,
    recoverPayment,
    loadFinanceFactReferences,
    loadReferences,
    allocationCandidates,
  }
}
