import { useLayoutEffect, useRef, useState } from 'react'
import useWorkflowTaskBusinessResult from '../../hooks/useWorkflowTaskBusinessResult.js'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isSourceBusinessActionResultUnknown } from '../../utils/sourceBusinessAction.mjs'
import { matchesOperationalFactLifecycleResult } from '../../utils/operationalFactLifecycle.mjs'
import { operationalFactActionPresentation } from '../../utils/businessFactActionPresentation.mjs'

export function useOperationalFactMutations({
  adminProfile,
  currentActiveKey,
  loadRows,
  activeSelectedRow,
  activeConfig,
}) {
  const reportBusinessResult = useWorkflowTaskBusinessResult()
  const activeCustomerKey = adminProfile?.effective_session?.customer?.key || ''

  // 回执属于提交时的单据，刷新始终属于此刻的页签与筛选。
  const activeQuery = useRef(null)
  useLayoutEffect(() => {
    activeQuery.current = { key: currentActiveKey, loadRows }
    return () => { activeQuery.current = null }
  }, [currentActiveKey, loadRows])

  const [saving, setSaving] = useState(false)

  const [financeCancelOpen, setFinanceCancelOpen] = useState(false)

  const [financeCancelReason, setFinanceCancelReason] = useState('')

  useLayoutEffect(() => {
    setFinanceCancelOpen(false)
    setFinanceCancelReason('')
  }, [currentActiveKey, activeSelectedRow?.id, activeSelectedRow?.version])

  const runRowAction = async (
    config,
    row,
    actionKey,
    actionLabel,
    extraParams = {}
  ) => {
    const action = config[actionKey]
    if (!action || !row?.id) {
      return false
    }
    const usesStrictFactLifecycle =
      ['production', 'outsourcing', 'finance'].includes(currentActiveKey) &&
      ['post', 'settle', 'cancel'].includes(actionKey)
    const targetStatus = usesStrictFactLifecycle
      ? {
          post: 'POSTED',
          settle: 'SETTLED',
          cancel: 'CANCELLED',
        }[actionKey]
      : ''
    const attempt = Object.freeze({
      id: row.id,
      ...(usesStrictFactLifecycle
        ? {
            expected_version: row.version,
            ...(activeCustomerKey ? { customer_key: activeCustomerKey } : {}),
          }
        : currentActiveKey === 'outsourcing' && activeCustomerKey
          ? { customer_key: activeCustomerKey }
          : {}),
      ...extraParams,
    })
    let confirmedRecord
    let resultUnknown = false
    try {
      setSaving(true)
      confirmedRecord = await action(attempt)
    } catch (error) {
      if (
        !usesStrictFactLifecycle ||
        !isSourceBusinessActionResultUnknown(error) ||
        !targetStatus
      ) {
        message.error(getActionErrorMessage(error, actionLabel))
        setSaving(false)
        return false
      }
      resultUnknown = true
    }
    const query = activeQuery.current
    const refresh = query?.loadRows(query.key)
    const successText = ['production', 'outsourcing', 'finance'].includes(currentActiveKey) && ['post', 'cancel'].includes(actionKey)
      ? operationalFactActionPresentation(currentActiveKey, row, actionKey).success
      : `${actionLabel}已完成`
    const receipt = row.fact_no || row.shipment_no || row.reservation_no
    const resultText = receipt ? `${receipt} · ${successText}` : successText
    if (!resultUnknown) message.success(resultText)
    const refreshedRows = await refresh
    if (resultUnknown) {
      confirmedRecord = query?.key === currentActiveKey && refreshedRows?.find((record) =>
        matchesOperationalFactLifecycleResult(record, attempt, targetStatus)
      )
      if (!confirmedRecord) {
        message.warning(
          '暂时无法确认操作结果，请刷新原单核对后再决定是否重试'
        )
        setSaving(false)
        return false
      }
    }
    if (currentActiveKey === 'production' || currentActiveKey === 'finance') await reportBusinessResult(successText, confirmedRecord)
    if (resultUnknown) message.success(`已重新读取并确认：${resultText}`)
    if (!refreshedRows && activeQuery.current === query) {
      message.warning(`${successText}，请稍后刷新查看最新结果`)
    }
    setSaving(false)
    return true
  }

  const confirmFinanceCancellation = async () => {
    if (!activeSelectedRow?.id) return
    const reason = financeCancelReason.trim()
    if (!reason) {
      message.error('请填写业务原因')
      return
    }
    if ([...reason].length > 255) {
      message.error('业务原因不能超过 255 个字')
      return
    }
    const actionLabel = operationalFactActionPresentation(currentActiveKey, activeSelectedRow, 'cancel').label
    const succeeded = await runRowAction(
      activeConfig,
      activeSelectedRow,
      'cancel',
      actionLabel,
      { reason }
    )
    if (succeeded) {
      setFinanceCancelOpen(false)
      setFinanceCancelReason('')
    }
  }
  return {
    activeCustomerKey,
    saving,
    financeCancelOpen,
    setFinanceCancelOpen,
    financeCancelReason,
    setFinanceCancelReason,
    runRowAction,
    confirmFinanceCancellation,
  }
}
