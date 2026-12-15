import { useCallback, useRef } from 'react'
import { requireSourceActionRecord } from '../../utils/sourceBusinessAction.mjs'
import {
  cancelQualityInspection,
  createQualityInspectionDraft,
  passQualityInspection,
  rejectQualityInspection,
} from '../../api/qualityApi.mjs'
import {
  buildDecisionParams,
  buildInspectionParams,
} from './QualityInspectionForms.jsx'
import { validateIncomingChecks } from '../../utils/incomingAcceptance.mjs'
import { compactParams } from '../../utils/sourceDocumentValues.mjs'
import { resetBusinessPaginationCurrent } from '../../utils/businessPagination.mjs'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isSourceActionPermissionDenied, SOURCE_ACCESS_REVOKED_MESSAGE } from '../../utils/sourceActionAccess.mjs'

export default function useQualityInspectionActions({
  editor,
  sourceAccess,
  activeCustomerKey,
  loadRows,
  reportBusinessResult,
  setSelectedRow,
  setPagination,
}) {
  const {
    referenceDataState,
    inspectionForm,
    decisionForm,
    inspectionModal,
    inspectionAttachmentRef,
    closeModal,
    closeSavedDecision,
    setSaving,
  } = editor
  const mutationInFlight = useRef(false)
  const sourceAccessRef = useRef(sourceAccess)
  sourceAccessRef.current = sourceAccess
  const handleCreateInspection = useCallback(async () => {
    if (!sourceAccessRef.current?.allowed) {
      message.warning(sourceAccessRef.current?.reason || SOURCE_ACCESS_REVOKED_MESSAGE)
      return
    }
    if (referenceDataState !== 'ready') {
      message.warning('质检来源资料尚未就绪，本次未生成，请刷新后重试')
      return
    }
    const values = await inspectionForm.validateFields()
    if (!sourceAccessRef.current?.allowed) return
    if (mutationInFlight.current) return
    mutationInFlight.current = true
    setSaving(true)
    try {
      const inspection = await createQualityInspectionDraft(
        compactParams({
          customer_key: activeCustomerKey || undefined,
          ...buildInspectionParams(values),
        })
      )
      const attachmentSaved =
        (await inspectionAttachmentRef.current?.flushPendingAttachments(
          inspection?.id
        )) !== false
      message.success(
        attachmentSaved
          ? '来料质检草稿已创建'
          : '来料质检草稿已创建，未上传的附件请重新选择'
      )
      setSelectedRow(inspection)
      closeModal()
      resetBusinessPaginationCurrent(setPagination)
    } catch (error) {
      if (isSourceActionPermissionDenied(error)) {
        inspectionForm.resetFields()
        closeModal()
        message.warning(SOURCE_ACCESS_REVOKED_MESSAGE)
      } else {
        message.error(getActionErrorMessage(error, '创建来料质检草稿'))
      }
    } finally {
      mutationInFlight.current = false
      setSaving(false)
    }
  }, [
    activeCustomerKey,
    closeModal,
    inspectionForm,
    referenceDataState,
    inspectionAttachmentRef,
    setSaving,
    setSelectedRow,
    setPagination,
  ])
  const runInspectionAction = useCallback(
    async (inspection, action, successText) => {
      if (!inspection?.id) return
      if (mutationInFlight.current) return
      mutationInFlight.current = true
      setSaving(true)
      try {
        const nextInspection = requireSourceActionRecord(await action({ id: inspection.id }), inspection.id)
        setSelectedRow(nextInspection)
        reportBusinessResult(successText, nextInspection)
        message.success(successText)
        await loadRows()
        return nextInspection
      } catch (error) {
        message.error(getActionErrorMessage(error, successText))
        return null
      } finally {
        mutationInFlight.current = false
        setSaving(false)
      }
    },
    [loadRows, reportBusinessResult, setSaving, setSelectedRow]
  )
  const saveDecision = useCallback(async (values, result, attachmentRef) => {
    const inspection = inspectionModal?.inspection
    if (!inspection?.id) return
    const cancelling = inspectionModal.mode === 'cancel'
    if (!cancelling) {
      const error = validateIncomingChecks(values.check_items, result)
      if (error) {
        message.warning(error)
        return
      }
      if (
        ['CONCESSION', 'REJECT'].includes(result) &&
        !String(values.decision_note || '').trim()
      ) {
        message.warning('请填写异常或让步理由')
        return
      }
    }
    if (mutationInFlight.current) return
    mutationInFlight.current = true
    setSaving(true)
    try {
      let action = passQualityInspection
      const params = cancelling
        ? buildDecisionParams(inspection.id, { decision_note: values.decision_note })
        : buildDecisionParams(inspection.id, values, result)
      let successText = result === 'CONCESSION'
        ? '质量检验已记录为让步接收'
        : '质量检验已判定合格'
      if (cancelling) {
        action = cancelQualityInspection
        successText = '质量检验已取消'
      } else if (result === 'REJECT') {
        action = rejectQualityInspection
        successText = '质量检验已判定不合格'
      }
      const nextInspection = requireSourceActionRecord(await action(params), inspection.id)
      const attachmentSaved =
        (await attachmentRef.current?.flushPendingAttachments(
          nextInspection?.id || inspection.id
        )) !== false
      setSelectedRow(nextInspection)
      reportBusinessResult(successText, nextInspection)
      message.success(
        attachmentSaved ? successText : `${successText}，未上传的附件请重新选择`
      )
      closeSavedDecision(inspection.id)
      await loadRows()
    } catch (error) {
      message.error(getActionErrorMessage(error, '处理质量检验'))
    } finally {
      mutationInFlight.current = false
      setSaving(false)
    }
  }, [
    closeSavedDecision,
    inspectionModal,
    loadRows,
    reportBusinessResult,
    setSaving,
    setSelectedRow,
  ])

  const handleDecision = useCallback(async () => {
    if (!inspectionModal?.inspection?.id) return
    const values = await decisionForm.validateFields()
    const result = inspectionModal?.mode === 'reject' ? 'REJECT' : values.result
    return saveDecision(values, result, inspectionAttachmentRef)
  }, [decisionForm, inspectionModal, inspectionAttachmentRef, saveDecision])

  const handleIncomingDecision = useCallback((values, attachmentRef) =>
    saveDecision(values, values.result, attachmentRef), [saveDecision])

  return { handleCreateInspection, runInspectionAction, handleDecision, handleIncomingDecision }
}
