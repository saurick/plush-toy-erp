import { useLayoutEffect, useState } from 'react'
import { Form } from 'antd'
import useSelectionPrecheck from '../../hooks/useSelectionPrecheck.js'
import useWorkflowTaskBusinessResult from '../../hooks/useWorkflowTaskBusinessResult.js'
import { financePaymentActionPresentation } from '../../utils/businessFactActionPresentation.mjs'

import {
  FinancePaymentStatus,
  ProcessStatus,
} from '../../../common/consts/statuses.generated.mjs'

import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'

import {
  reverseFinanceAllocation,
  cancelFinancePayment,
  reverseFinancePayment,
} from '../../api/operationalFactApi.mjs'
import { getFinancePaymentApprovalProcess } from '../../api/customerConfigApi.mjs'

import { trimOptional } from '../../utils/sourceDocumentValues.mjs'
import { isSourceBusinessActionResultUnknown } from '../../utils/sourceBusinessAction.mjs'

export default function useFinancePaymentAdjustments({
  customerKey,
  currentPayment,
  blocked,
  setLoading,
  rememberPayment,
  recoverPayment,
  loadReferences,
}) {
  const reportBusinessResult = useWorkflowTaskBusinessResult()
  const [unallocateOpen, setUnallocateOpen] = useState(false)

  const [unallocateForm] = Form.useForm()

  const [cancelOpen, setCancelOpen] = useState(false)

  const [reverseOpen, setReverseOpen] = useState(false)

  const [cancelForm] = Form.useForm()

  const [reverseForm] = Form.useForm()

  const reverseAllocation = async () => {
    let values
    try {
      values = await unallocateForm.validateFields()
    } catch {
      return
    }
    setLoading(true)
    try {
      const payment = await reverseFinanceAllocation({
        ...(customerKey ? { customer_key: customerKey } : {}),
        id: currentPayment.id,
        expected_version: currentPayment.version,
        allocation_id: Number(values.allocation_id),
        reason: values.reason.trim(),
      })
      rememberPayment(payment)
      setUnallocateOpen(false)
      reportBusinessResult('抵扣已撤销，款项保留', payment)
      await loadReferences()
      message.success('抵扣已撤销，款项保留，可重新抵扣或按审批办理退款')
    } catch (error) {
      await recoverPayment(currentPayment.id, true)
      message.error(getActionErrorMessage(error, '撤销抵扣'))
    } finally {
      setLoading(false)
    }
  }

  const precheck = useSelectionPrecheck(currentPayment, customerKey, blocked)
  useLayoutEffect(() => {
    setCancelOpen(false)
    setReverseOpen(false)
    setUnallocateOpen(false)
  }, [customerKey, currentPayment?.id, currentPayment?.version])

  const openCancel = async () => {
    const check = precheck.begin()
    if (!check) return
    try {
      const processData = await getFinancePaymentApprovalProcess({
        ...(customerKey ? { customer_key: customerKey } : {}),
        finance_payment_id: currentPayment.id,
      })
      const payment = processData.source_readback
      if (!check.current()) return
      if (!check.accepts(payment)) {
        message.warning('收付款记录已变化，请重新读取后核对')
        return
      }
      rememberPayment(payment)
      const processStatus =
        processData.process_context?.process_instance?.status || ''
      const allowed =
        (payment.status === FinancePaymentStatus.DRAFT &&
          !processData.process_context) ||
        (payment.status === FinancePaymentStatus.APPROVED &&
          processStatus === ProcessStatus.BLOCKED)
      if (!allowed) {
        message.warning(
          payment.status === FinancePaymentStatus.DRAFT
            ? '该收付款已进入审批，请先在任务中心驳回或阻塞流程'
            : payment.status === FinancePaymentStatus.APPROVED
              ? '只有流程受阻且尚未入账的收付款可以取消'
              : '当前状态不能取消收付款'
        )
        return
      }
      cancelForm.resetFields()
      setCancelOpen(true)
    } catch (error) {
      if (check.current()) message.error(getActionErrorMessage(error, '核对收付款取消条件'))
    } finally {
      check.finish()
    }
  }

  const cancelPayment = async () => {
    const presentation = financePaymentActionPresentation(currentPayment, 'cancel')
    let values
    try {
      values = await cancelForm.validateFields(['reason'])
    } catch {
      return
    }
    setLoading(true)
    try {
      const payment = await cancelFinancePayment({
        ...(customerKey ? { customer_key: customerKey } : {}),
        id: currentPayment.id,
        expected_version: currentPayment.version,
        reason: trimOptional(values.reason),
      })
      rememberPayment(payment)
      setCancelOpen(false)
      reportBusinessResult(presentation.success, payment)
      await loadReferences()
      message.success(
        `${presentation.success}；如流程已有审批效果，系统会保留恢复记录，供管理员继续核对处理`
      )
    } catch (error) {
      if (isSourceBusinessActionResultUnknown(error)) {
        const recovered = await recoverPayment(currentPayment.id, true)
        if (recovered?.status === FinancePaymentStatus.CANCELLED) {
          setCancelOpen(false)
          reportBusinessResult(`已重新读取并确认：${presentation.success}`, recovered)
          message.success(`已重新读取并确认：${presentation.success}`)
          return
        }
      }
      message.error(getActionErrorMessage(error, presentation.label))
    } finally {
      setLoading(false)
    }
  }

  const reversePayment = async () => {
    const presentation = financePaymentActionPresentation(currentPayment, 'reverse')
    let values
    try {
      values = await reverseForm.validateFields(['reason'])
    } catch {
      return
    }
    setLoading(true)
    try {
      const payment = await reverseFinancePayment({
        ...(customerKey ? { customer_key: customerKey } : {}),
        id: currentPayment.id,
        expected_version: currentPayment.version,
        reason: trimOptional(values.reason),
      })
      rememberPayment(payment)
      setReverseOpen(false)
      reportBusinessResult(presentation.success, payment)
      await loadReferences()
      message.success(presentation.success)
    } catch (error) {
      if (isSourceBusinessActionResultUnknown(error)) {
        const recovered = await recoverPayment(currentPayment.id, true)
        if (recovered?.status === FinancePaymentStatus.REVERSED) {
          setReverseOpen(false)
          reportBusinessResult(`已重新读取并确认：${presentation.success}`, recovered)
          message.success(`已重新读取并确认：${presentation.success}`)
          return
        }
      }
      message.error(getActionErrorMessage(error, presentation.label))
    } finally {
      setLoading(false)
    }
  }

  return {
    checking: precheck.checking,
    unallocateOpen,
    setUnallocateOpen,
    unallocateForm,
    cancelOpen,
    setCancelOpen,
    reverseOpen,
    setReverseOpen,
    cancelForm,
    reverseForm,
    reverseAllocation,
    openCancel,
    cancelPayment,
    reversePayment,
  }
}
