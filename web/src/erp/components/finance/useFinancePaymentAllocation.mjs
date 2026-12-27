import { useLayoutEffect, useRef, useState } from 'react'
import { Form } from 'antd'
import { createLatestRequestCoordinator } from '../../hooks/useLatestRequestCoordinator.js'
import useWorkflowTaskBusinessResult from '../../hooks/useWorkflowTaskBusinessResult.js'
import { financePaymentActionPresentation } from '../../utils/businessFactActionPresentation.mjs'

import { showPageLoadError } from '../PageLoadFeedback.jsx'

import { FinancePaymentStatus } from '../../../common/consts/statuses.generated.mjs'

import { useProcessSubmissionReceipt } from '../workflow/ProcessSubmissionReceipt.jsx'

import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'

import {
  allocateFinancePayment,
  listFinancePaymentAllocationCandidates,
} from '../../api/operationalFactApi.mjs'
import {
  executeFinancePaymentPost,
  findExceptionProcessActiveNode,
  getFinancePaymentApprovalProcess,
  startFinancePaymentApprovalProcess,
} from '../../api/customerConfigApi.mjs'

import { isSourceBusinessActionResultUnknown } from '../../utils/sourceBusinessAction.mjs'

import {
  validateFinanceAllocationDraft,
  financePaymentPostMatchesIntent,
  pendingFinanceAllocationAttempt,
} from '../../utils/financePaymentAllocation.mjs'

export default function useFinancePaymentAllocation({
  customerKey,
  currentPayment,
  setFinanceFacts,
  setLoading,
  attemptsRef,
  rememberPayment,
  recoverPayment,
  loadReferences,
  allocationCandidates,
}) {
  const reportBusinessResult = useWorkflowTaskBusinessResult()
  const showProcessSubmissionReceipt = useProcessSubmissionReceipt()
  const [requests] = useState(createLatestRequestCoordinator)
  const [allocation, setAllocation] = useState(null)
  const [allocationLoading, setAllocationLoading] = useState(false)

  // 选单可以中断候选读取。已发出的资金操作仍须在原客户页面按最新筛选核对列表。
  const page = useRef(null)
  useLayoutEffect(() => {
    page.current = {}
    return () => { page.current = null }
  }, [customerKey])
  useLayoutEffect(() => {
    page.current.reload = loadReferences
  }, [customerKey, loadReferences])

  useLayoutEffect(() => {
    page.current.paymentID = currentPayment?.id
  }, [customerKey, currentPayment?.id])

  const selectedVersion = useRef(currentPayment?.version)
  // 切单、切客户或离开页面时，旧请求和已打开的表单一起失效。
  useLayoutEffect(() => {
    setAllocation(null)
    setAllocationLoading(false)
    return () => requests.abortAll()
  }, [requests, customerKey, currentPayment?.id])

  useLayoutEffect(() => {
    if (selectedVersion.current === currentPayment?.version) return
    selectedVersion.current = currentPayment?.version
    // 同一单据的抵扣回执丢失后，读回可能升版。这里只保留原意图的幂等重试。
    if (allocation?.isCurrent() && attemptsRef.current.peek(`finance-allocation:${currentPayment?.id}`)) return
    requests.abortAll()
    setAllocation(null)
    setAllocationLoading(false)
  }, [requests, allocation, attemptsRef, currentPayment?.id, currentPayment?.version])

  const closeAllocation = () => {
    requests.abortAll()
    setAllocation(null)
    setAllocationLoading(false)
  }

  const [allocationForm] = Form.useForm()

  const ensurePaymentApprovalProcess = async () => {
    if (
      !currentPayment?.id ||
      currentPayment.status !== FinancePaymentStatus.DRAFT
    ) {
      return
    }
    setLoading(true)
    try {
      let processData = await getFinancePaymentApprovalProcess({
        ...(customerKey ? { customer_key: customerKey } : {}),
        finance_payment_id: currentPayment.id,
      })
      const alreadyStarted = Boolean(processData?.process_context)
      if (!alreadyStarted) {
        try {
          processData = await startFinancePaymentApprovalProcess({
            ...(customerKey ? { customer_key: customerKey } : {}),
            finance_payment_id: currentPayment.id,
            idempotency_key: `finance-payment-approval/${currentPayment.id}`,
          })
        } catch (error) {
          if (!isSourceBusinessActionResultUnknown(error)) throw error
          processData = await getFinancePaymentApprovalProcess({
            ...(customerKey ? { customer_key: customerKey } : {}),
            finance_payment_id: currentPayment.id,
          })
          if (!processData?.process_context) throw error
        }
      }
      if (!processData?.process_context || !processData?.source_readback?.id) {
        throw Object.assign(new Error('收付款审批流结果暂时无法确认'), {
          isInvalidResponse: true,
        })
      }
      rememberPayment(processData.source_readback)
      await loadReferences()
      showProcessSubmissionReceipt({
        result: processData,
        record: processData.source_readback,
        title: alreadyStarted ? '收付款审批流已存在' : '收付款审批流已恢复发起',
      })
    } catch (error) {
      message.error(getActionErrorMessage(error, '核对收付款审批流'))
    } finally {
      setLoading(false)
    }
  }

  const openAllocation = async () => {
    if (!currentPayment) return
    const request = requests.begin('allocation')
    setAllocationLoading(true)
    try {
      const rows = await listFinancePaymentAllocationCandidates(
        { id: currentPayment.id },
        { signal: request.signal }
      )
      if (!request.isCurrent()) return
      setFinanceFacts(rows)
      setAllocation(request)
    } catch (error) {
      if (request.isCurrent()) showPageLoadError(error, '加载可抵扣的应收应付')
    } finally {
      if (request.isCurrent()) setAllocationLoading(false)
    }
  }

  const initializeAllocationForm = (visible) => {
    if (!visible) return
    if (!allocation?.isCurrent()) return
    allocationForm.resetFields()
    const pending = attemptsRef.current.peek(
      `finance-allocation:${currentPayment?.id}`
    )
    if (pending) {
      allocationForm.setFieldsValue({
        allocations: pending.params.allocations.map((item) => ({
          ...item,
          label:
            allocationCandidates.find(
              (fact) => fact.id === item.finance_fact_id
            )?.fact_no || '上次抵扣来源',
        })),
      })
      return
    }
    allocationForm.setFieldsValue({
      allocations: allocationCandidates.map((fact) => ({
        finance_fact_id: fact.id,
        label: `${fact.fact_no || '财务记录'} / 原金额 ${fact.amount || '-'} ${fact.currency || ''}`,
        outstanding_amount: fact.outstanding_amount,
        amount: '',
      })),
    })
  }

  const postPayment = async (cashOnly = false) => {
    if (!currentPayment || (!cashOnly && !allocation?.isCurrent())) return
    const submittedFrom = page.current
    const request = cashOnly ? requests.begin('allocation') : allocation
    const presentation = financePaymentActionPresentation(currentPayment, 'post', { cashOnly })
    const existingCash = currentPayment?.status === FinancePaymentStatus.POSTED
    let values
    try {
      values = cashOnly
        ? { allocations: [] }
        : await allocationForm.validateFields()
    } catch {
      return
    }
    if (!request.isCurrent()) return
    const allocations = (values.allocations || [])
      .filter((item) => String(item.amount || '').trim())
      .map((item) => ({
        finance_fact_id: Number(item.finance_fact_id),
        amount: String(item.amount).trim(),
      }))
    const allocationScope = `finance-allocation:${currentPayment.id}`
    const allocationPayload = {
      id: currentPayment.id,
      expected_version: currentPayment.version,
      allocations,
      ...(customerKey ? { customer_key: customerKey } : {}),
    }
    let pendingAttempt
    try {
      pendingAttempt = existingCash
        ? pendingFinanceAllocationAttempt(
            attemptsRef.current,
            allocationScope,
            allocationPayload
          )
        : null
    } catch {
      message.warning(
        '上次抵扣结果尚未确认，请保留原抵扣内容并重新确认后再办理新的抵扣'
      )
      return
    }
    const allocationCheck = pendingAttempt
      ? { ok: true }
      : validateFinanceAllocationDraft({
          allocations,
          candidates: allocationCandidates,
          paymentAmount: existingCash
            ? currentPayment?.available_amount
            : currentPayment?.amount,
          allowPartial: existingCash,
        })
    if (!cashOnly && allocationCheck.reason === 'EMPTY') {
      message.warning('请至少填写一笔核销金额')
      return
    }
    if (!cashOnly && allocationCheck.reason === 'SOURCE_CHANGED') {
      message.error('核销来源或未核销金额已变化，请重新打开核销窗口')
      return
    }
    if (!cashOnly && allocationCheck.reason === 'EXCEEDS_OUTSTANDING') {
      message.warning(
        `${
          allocationCheck.financeFactNo || '财务记录'
        }的本次核销金额超过未核销金额`
      )
      return
    }
    if (!cashOnly && allocationCheck.reason === 'TOTAL_MISMATCH') {
      message.warning(
        existingCash
          ? `抵扣合计不能超过可用余额 ${currentPayment?.available_amount || '0'}`
          : `核销合计 ${allocationCheck.total || '0'} 必须等于本次收付款金额 ${currentPayment?.amount || '-'}`
      )
      return
    }
    let sent = false
    const refreshResult = async (confirmed, notice) => {
      if (submittedFrom !== page.current) return
      await submittedFrom.reload()
      if (submittedFrom !== page.current) return
      if (notice && submittedFrom.paymentID === currentPayment.id) {
        message.success(notice)
        return
      }
      const label = currentPayment.payment_no || '上一笔收付款'
      if (confirmed) message.success(`${label} 的办理结果已确认，请核对最新记录`)
      else message.warning(`${label} 的办理结果尚未确认，请先重读原单再操作`)
    }
    setLoading(true)
    try {
      if (existingCash) {
        const scope = allocationScope
        const attempt =
          pendingAttempt ||
          attemptsRef.current.prepare(scope, allocationPayload)
        try {
          sent = true
          const payment = await allocateFinancePayment(attempt.params)
          attemptsRef.current.settle(scope, attempt, null)
          if (!request.isCurrent()) return await refreshResult(true)
          rememberPayment(payment)
          closeAllocation()
          const notice = pendingAttempt ? '原抵扣请求已确认，请核对当前抵扣明细和余额' : '已抵扣应收应付，剩余款项继续保留'
          reportBusinessResult(notice, payment)
          await refreshResult(true, notice)
        } catch (error) {
          attemptsRef.current.settle(scope, attempt, error)
          throw error
        }
        return
      }
      const processData = await getFinancePaymentApprovalProcess({
        ...(customerKey ? { customer_key: customerKey } : {}),
        finance_payment_id: currentPayment.id,
      })
      if (!request.isCurrent()) return
      const node = findExceptionProcessActiveNode(
        processData,
        'post_finance_payment'
      )
      sent = true
      const execution = await executeFinancePaymentPost({
        ...(customerKey ? { customer_key: customerKey } : {}),
        process_instance_id: processData.process_context.process_instance.id,
        process_node_instance_id: node.id,
        expected_version: node.version,
        finance_payment_id: currentPayment.id,
        idempotency_key: `finance-payment-post/${currentPayment.id}/${node.id}`,
        allocations,
        ...(cashOnly ? { cash_only: true } : {}),
      })
      const payment = execution.source_readback
      if (!request.isCurrent()) return await refreshResult(true)
      rememberPayment(payment)
      closeAllocation()
      reportBusinessResult(presentation.success, payment)
      await refreshResult(true, presentation.success)
    } catch (error) {
      if (submittedFrom !== page.current || (!sent && !request.isCurrent())) return
      if (sent && !existingCash && isSourceBusinessActionResultUnknown(error)) {
        try {
          const processData = await getFinancePaymentApprovalProcess({
            ...(customerKey ? { customer_key: customerKey } : {}),
            finance_payment_id: currentPayment.id,
          })
          const payment = processData.source_readback
          const confirmed = financePaymentPostMatchesIntent(payment, currentPayment, allocations)
          if (!request.isCurrent()) return await refreshResult(confirmed)
          rememberPayment(payment)
          if (confirmed) {
            closeAllocation()
            reportBusinessResult(`已重新读取并确认：${presentation.success}`, payment)
            await refreshResult(true, `已重新读取并确认：${presentation.success}`)
            return
          }
        } catch {
          if (request.isCurrent()) await recoverPayment(currentPayment.id, true, request)
        }
      } else {
        if (request.isCurrent()) await recoverPayment(currentPayment.id, true, request)
      }
      if (!request.isCurrent()) return await refreshResult(false)
      message.error(
        getActionErrorMessage(
          error,
          existingCash
            ? '抵扣应收应付'
            : presentation.label
        )
      )
    } finally {
      setLoading(false)
    }
  }

  return {
    allocationOpen: Boolean(allocation?.isCurrent()),
    allocationLoading,
    closeAllocation,
    allocationForm,
    ensurePaymentApprovalProcess,
    openAllocation,
    initializeAllocationForm,
    postPayment,
  }
}
