import { useCallback, useRef, useState } from 'react'
import { canReadReference, loadReferenceIDs } from '../../utils/remoteReferences.mjs'
import { financePaymentFilterParams } from '../../utils/financePaymentFilters.mjs'

import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'

import {
  listAllFinanceCreditNotes,
  listAllFinancePayments,
} from '../../api/operationalFactApi.mjs'

import { downloadBusinessList } from '../business-list/BusinessListToolbarActions.jsx'

import { compactParams } from '../../utils/sourceDocumentValues.mjs'

import { currentBusinessDate } from '../../utils/businessDate.mjs'

export default function useFinancePaymentExports({
  adminProfile,
  linkedFinanceFactID,
  paymentKeyword,
  paymentFilters,
  creditKeyword,
  financeFactTypes,
  paymentStatusFilter,
  paymentDirectionFilter,
  creditStatusFilter,
  recordSort,
  beginLatestRequest,
  paymentExportColumns,
  creditExportColumns,
}) {
  const [exportingTab, setExportingTab] = useState('')

  const exportInFlightRef = useRef(false)

  const loadPaymentRows = useCallback(async ({ signal }) => {
    const result = await listAllFinancePayments(
      compactParams({
        ...financePaymentFilterParams(paymentFilters, linkedFinanceFactID),
        status: paymentStatusFilter,
        keyword: paymentKeyword.trim(),
        direction: paymentDirectionFilter,
        ...recordSort,
      }),
      { signal }
    )
    const labels = new Map()
    for (const [kind, type] of [['CUSTOMER', 'customers'], ['SUPPLIER', 'suppliers']]) {
      if (!adminProfile || !canReadReference(adminProfile, type)) continue
      const ids = result.payments.filter((row) => row.counterparty_type === kind).map((row) => row.counterparty_id)
      const data = await loadReferenceIDs(type, ids, { signal })
      for (const row of data[type]) labels.set(`${kind}:${row.id}`, row.name)
    }
    return result.payments.map((row) => ({ ...row, partyLabel: labels.get(`${row.counterparty_type}:${row.counterparty_id}`) }))
  }, [adminProfile, linkedFinanceFactID, paymentFilters, paymentStatusFilter, paymentKeyword, paymentDirectionFilter, recordSort])

  const exportPaymentRows = useCallback(async () => {
    if (exportInFlightRef.current) return
    exportInFlightRef.current = true
    setExportingTab('payments')
    const request = beginLatestRequest('finance-payment-export')
    try {
      const rows = await loadPaymentRows({ signal: request.signal })
      if (!request.isCurrent()) return
      if (rows.length === 0) {
        message.info('当前筛选没有可导出的收付款记录')
        return
      }
      const saved = await downloadBusinessList({
        current: request.isCurrent,
        filename: `收付款记录-${currentBusinessDate()}`,
        columns: paymentExportColumns,
        rows,
      })
      if (saved && request.isCurrent()) message.success(`已导出 ${rows.length} 条收付款记录`)
    } catch (error) {
      if (!request.isCurrent() || isRpcAbortError(error)) return
      message.error(getActionErrorMessage(error, '导出收付款记录'))
    } finally {
      if (request.isCurrent()) setExportingTab('')
      exportInFlightRef.current = false
      request.finish()
    }
  }, [
    beginLatestRequest,
    loadPaymentRows,
    paymentExportColumns,
  ])

  const exportCreditRows = useCallback(async () => {
    if (exportInFlightRef.current) return
    exportInFlightRef.current = true
    setExportingTab('credits')
    const request = beginLatestRequest('finance-credit-export')
    try {
      const result = await listAllFinanceCreditNotes(
        compactParams({
          status: creditStatusFilter,
          keyword: creditKeyword.trim(),
          ...recordSort,
        }),
        { signal: request.signal }
      )
      if (!request.isCurrent()) return
      const rows = Array.isArray(result?.credit_notes)
        ? result.credit_notes.filter((row) => financeFactTypes.includes(row.finance_fact_type))
        : []
      if (rows.length === 0) {
        message.info('当前筛选没有可导出的账款调整记录')
        return
      }
      const saved = await downloadBusinessList({
        current: request.isCurrent,
        filename: `账款调整记录-${currentBusinessDate()}`,
        columns: creditExportColumns,
        rows,
      })
      if (saved && request.isCurrent()) message.success(`已导出 ${rows.length} 条账款调整记录`)
    } catch (error) {
      if (!request.isCurrent() || isRpcAbortError(error)) return
      message.error(getActionErrorMessage(error, '导出账款调整记录'))
    } finally {
      if (request.isCurrent()) setExportingTab('')
      exportInFlightRef.current = false
      request.finish()
    }
  }, [
    beginLatestRequest,
    creditExportColumns,
    financeFactTypes,
    creditStatusFilter,
    creditKeyword,
    recordSort,
  ])

  return { loadPaymentRows, exportingTab, exportPaymentRows, exportCreditRows }
}
