import { useRef, useState } from 'react'
import { Form } from 'antd'

import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'

import {
  sourceBusinessActionNo,
  sourceBusinessActionUUID,
} from '../../utils/sourceBusinessAction.mjs'

import {
  buildFinanceCreditCommand,
  executeFinanceCreditCommand,
} from '../../utils/financeCreditSubmission.mjs'

function pendingCreditFormValues({ credit_note_no, reason, finance_fact_id, amount }) {
  return { credit_note_no, reason, ...(finance_fact_id ? { finance_fact_id, amount } : {}) }
}

export default function useFinanceCreditActions({
  customerKey,
  currentCredit,
  setCurrentCredit,
  setLoading,
  attemptsRef,
  loadFinanceFactReferences,
  loadReferences,
}) {
  const [creditOpen, setCreditOpen] = useState(false)
  const pendingCreateScope = useRef(null)

  const [creditForm] = Form.useForm()

  const executeCredit = async (reverse) => {
    let values
    try {
      values = await creditForm.validateFields()
    } catch {
      return
    }
    let source
    let command
    try {
      const scope = reverse
        ? `reverse-credit:${currentCredit?.id}`
        : pendingCreateScope.current || `credit:${Number(values.finance_fact_id)}`
      const pending = attemptsRef.current.peek(scope)
      if (pending) {
        const fields = pendingCreditFormValues(pending.params)
        if (Object.entries(fields).some(([name, value]) => String(values[name] ?? '').trim() !== String(value ?? ''))) {
          creditForm.setFieldsValue(fields)
          message.warning('已恢复结果待确认的账款调整，请核对后重试')
          return
        }
        command = { action: reverse ? 'reverse' : 'create', scope, payload: pending.params }
      } else {
        if (!reverse) source = await loadFinanceFactReferences(Number(values.finance_fact_id))
        command = buildFinanceCreditCommand({
          reverse,
          values,
          source,
          currentCredit,
          customerKey,
        })
      }
    } catch (error) {
      message[error.isCreditAmountWarning ? 'warning' : 'error'](
        getActionErrorMessage(error, '准备账款调整')
      )
      return
    }
    setLoading(true)
    try {
      const result = await executeFinanceCreditCommand({
        command,
        attemptStore: attemptsRef.current,
      })
      if (!reverse) pendingCreateScope.current = result.retained ? command.scope : null
      if (result.outcome === 'unconfirmed') {
        if (result.restore) creditForm.setFieldsValue(pendingCreditFormValues(result.restore))
        message[result.retained ? 'warning' : 'error'](
          result.retained
            ? '调整结果暂时无法确认，请保持内容不变后重试'
            : getActionErrorMessage(
                result.error,
                reverse ? '冲回账款调整' : '登记红冲'
              )
        )
        return
      }
      setCurrentCredit({
        ...result.credit,
        source_no: source?.fact_no || currentCredit?.source_no,
      })
      setCreditOpen(false)
      await loadReferences()
      message.success(
        result.recovered
          ? '已重新读取账款调整冲回结果'
          : reverse
            ? '账款调整已冲回'
            : '红冲已登记'
      )
    } catch (error) {
      message.error(
        getActionErrorMessage(error, reverse ? '冲回账款调整' : '登记红冲')
      )
    } finally {
      setLoading(false)
    }
  }

  const submitting = useRef(false)
  const submitCredit = async (reverse = false) => {
    if (submitting.current) return
    submitting.current = true
    try {
      await executeCredit(reverse)
    } finally {
      submitting.current = false
    }
  }

  const openCredit = (reverse = false) => {
    const pending = attemptsRef.current.peek(reverse ? `reverse-credit:${currentCredit?.id}` : pendingCreateScope.current)
    creditForm.resetFields()
    creditForm.setFieldsValue(pending ? pendingCreditFormValues(pending.params) : {
      credit_note_no: sourceBusinessActionNo(
        reverse ? 'CR-REV' : 'CR',
        currentCredit?.credit_note_no || 'FINANCE',
        sourceBusinessActionUUID()
      ),
      reason: '',
    })
    setCreditOpen(reverse ? 'reverse' : 'create')
  }

  return { creditOpen, setCreditOpen, creditForm, submitCredit, openCredit }
}
