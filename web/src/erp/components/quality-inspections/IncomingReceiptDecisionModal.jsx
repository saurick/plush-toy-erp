import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Alert, Button, Form, InputNumber, Radio, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import Select from '@/common/components/select/AppSelect'
import SectionJump from '@/common/components/navigation/SectionJump.jsx'
import { BusinessTextPolicy } from '../../../common/consts/policies.generated.mjs'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { currentBusinessDate } from '../../utils/businessDate.mjs'
import { incomingChecksIssue, qualityCheckItemIssue } from '../../utils/incomingAcceptance.mjs'
import {
  normalizeQualityDefectPercent,
  QUALITY_DEFECT_RATE_CUSTOM_SELECTION,
  QUALITY_DEFECT_RATE_PRESETS,
} from '../../utils/qualityDefectRate.mjs'
import BusinessAttachmentPanel from '../business-list/BusinessAttachmentPanel.jsx'
import BusinessForm from '../business-list/BusinessForm.jsx'
import BusinessFormModal from '../business-list/BusinessFormModal.jsx'
import { DateInput } from '../business-list/BusinessDateInputs.jsx'
import BusinessTextArea from '../business-list/BusinessTextArea.jsx'
import FieldWithUnitSuffix from '../business-list/FieldWithUnitSuffix.jsx'
import { QUALITY_CONCESSION_HELP, QUALITY_RESULT_OPTIONS } from './qualityInspectionResultOptions.mjs'
import BusinessLineFields from '../business-list/BusinessLineFields.jsx'
import IncomingReceiptCheckRow from './IncomingReceiptCheckRow.jsx'
import {
  initialReceiptDecisionChecks,
  incomingReceiptQuantityCheck,
  NO_DEFECTS_SELECTION,
  recordReceiptFullCheck,
  updateReceiptCheck,
} from './incomingReceiptDecision.mjs'
import './incomingReceiptDecision.css'

const alternateRateOptions = QUALITY_DEFECT_RATE_PRESETS.filter(({ value }) => value !== NO_DEFECTS_SELECTION)

function renderDecisionFooter(rateToggle, canConfirm) {
  return (_, { CancelBtn, OkBtn }) => (
    <div className="erp-incoming-receipt-decision__footer">
      <CancelBtn />
      {rateToggle}
      {canConfirm ? <OkBtn /> : null}
    </div>
  )
}

function checkProgress(items) {
  const unchecked = items.filter((entry) => entry.result === 'NOT_CHECKED').length
  const recorded = items.filter((entry) => !qualityCheckItemIssue(entry, 'PASS')).length
  const incomplete = items.length - unchecked - recorded
  const failed = items.filter((entry) => entry.result === 'FAIL').length
  return { unchecked, recorded, incomplete, failed }
}

export default function IncomingReceiptDecisionModal({
  open, mode, inspection, receipt, item, material, lot, warehouse,
  saving, canUpload, canWithdraw, onCancel, onConfirm,
}) {
  const [form] = Form.useForm()
  const attachmentRef = useRef(null)
  const addButtonRef = useRef(null)
  const exceptionRef = useRef(null)
  const titleId = useId()
  const inline = Boolean(useBusinessPageContext()?.taskBusiness)
  const [initialValues] = useState(() => ({
    check_items: initialReceiptDecisionChecks(),
    inspected_at: currentBusinessDate(),
  }))
  const { unchecked, recorded, incomplete, failed } = Form.useWatch(
    (draft) => draft.check_items && checkProgress(draft.check_items), form
  ) ?? checkProgress(initialValues.check_items)
  const rate = Form.useWatch('defect_rate_selection', form)
  const [outcome, setOutcome] = useState(mode === 'reject' ? 'REJECT' : 'PASS')
  const [focusField, setFocusField] = useState(null)
  const [issue, setIssue] = useState(null)
  const [showOtherRate, setShowOtherRate] = useState(false)
  const [attachmentsBusy, setAttachmentsBusy] = useState(false)
  const updateAttachmentsBusy = useCallback(({ busy }) => setAttachmentsBusy(busy), [])

  useEffect(() => {
    setOutcome(mode === 'reject' ? 'REJECT' : 'PASS')
    setIssue(null)
  }, [mode])
  // 字段挂载后立即定位，避免下一帧把已经切到「检查依据」的焦点抢回「检查项目」。
  useLayoutEffect(() => {
    if (focusField === null) return
    form.scrollToField(focusField, { focus: true, block: 'nearest' })
    setFocusField(null)
  }, [focusField, form])

  const quantity = incomingReceiptQuantityCheck(item, inspection.unit_name)
  const exceptionRequired = quantity.mismatch || failed > 0
  const result = exceptionRequired && outcome === 'PASS' ? '' : outcome
  const exceptionPanel = exceptionRequired || outcome !== 'PASS'
  const hasRateField = result && (exceptionPanel || showOtherRate)
  const noDefects = result === 'PASS' && !showOtherRate
  const disabled = saving || attachmentsBusy
  const decisionLabel = result === 'REJECT' ? '不合格原因' : result === 'CONCESSION' ? '让步接收理由' : '判定备注'
  const decisionText = result === 'REJECT' ? '确认不合格' : result === 'CONCESSION' ? '确认让步接收' : '确认合格'
  const progress = [
    recorded ? `${recorded} 项已记录` : '',
    unchecked ? `${unchecked} 项未检` : '',
    incomplete ? `${incomplete} 项待补记录` : '',
    failed ? `${failed} 项异常` : '',
  ].filter(Boolean).join(' · ')

  function editRow(index, field) {
    if (!field) return
    setFocusField(['check_items', index, field])
  }

  function setItem(index, next) {
    form.setFieldValue(['check_items', index], next)
    setIssue(null)
  }

  const submit = async () => {
    if (!result || disabled) return
    const decisionItems = form.getFieldValue('check_items')
    const nextIssue = incomingChecksIssue(decisionItems, result)
    setIssue(nextIssue)
    if (nextIssue) {
      if (nextIssue.index !== undefined) editRow(nextIssue.index, nextIssue.field)
      return
    }
    await form.validateFields()
    const values = form.getFieldsValue(true)
    return onConfirm({
      result,
      inspected_at: values.inspected_at || initialValues.inspected_at,
      check_items: decisionItems.map(({ presetIndex: _presetIndex, ...entry }) => entry),
      decision_note: values.decision_notes?.[result],
      defect_rate_selection: noDefects ? NO_DEFECTS_SELECTION : values.defect_rate_selection,
      defect_rate_custom_percent: noDefects ? undefined : values.defect_rate_custom_percent,
    }, attachmentRef)
  }

  const rateToggle = !exceptionPanel ? (
    <Button
      type="link"
      disabled={disabled}
      aria-expanded={showOtherRate}
      onClick={() => {
        setShowOtherRate(!showOtherRate)
        form.setFieldsValue({ defect_rate_selection: undefined, defect_rate_custom_percent: undefined })
      }}
    >
      {showOtherRate ? '用 0% 确认' : '其他比例'}
    </Button>
  ) : null
  const summary = [
    material?.name || '材料待核对',
    item ? [item.quantity, inspection.unit_name].filter(Boolean).join(' ') : '',
  ].filter(Boolean).join(' · ')
  const batch = lot?.lot_no || item?.lot_no

  return (
    <BusinessFormModal
      form={form}
      taskInline
      className="erp-incoming-receipt-decision-modal"
      title="来料质检"
      description={[inspection.inspection_no, batch ? `批次 ${batch}` : ''].filter(Boolean).join(' · ')}
      open={open}
      cancelText="返回列表"
      onCancel={onCancel}
      onOk={submit}
      confirmLoading={saving}
      maskClosable={!attachmentsBusy}
      keyboard={!attachmentsBusy}
      closable={!attachmentsBusy}
      cancelButtonProps={{ disabled }}
      okButtonProps={{ disabled: disabled || !result }}
      okText={noDefects ? '0% 未发现不良，确认合格' : decisionText}
      footer={inline ? undefined : renderDecisionFooter(rateToggle, Boolean(result))}
    >
      <div className="erp-incoming-receipt-decision">
        <BusinessForm
          form={form}
          name="incoming_receipt_decision"
          layout="vertical"
          disabled={disabled}
          className="erp-business-form erp-incoming-receipt-decision__form"
          initialValues={initialValues}
        >
          <section className="erp-incoming-receipt-decision__source" aria-label="检验来源">
            <div className="erp-incoming-receipt-decision__row">
              <div className="erp-incoming-receipt-decision__identity">
                {inline ? <Typography.Text type="secondary">{[inspection.inspection_no, batch && `批次 ${batch}`].filter(Boolean).join(' · ')}</Typography.Text> : null}
                <Typography.Text strong>{summary}</Typography.Text>
                <Typography.Text type="secondary">
                  {[receipt?.receipt_no || inspection.source_no || '采购入库单已关联', item?.source_line_no].filter(Boolean).join(' · ')}
                </Typography.Text>
              </div>
            </div>
            <Typography.Text type="secondary">
              {[material?.code, warehouse?.name, receipt?.supplier_name].filter(Boolean).join(' · ') || '目前没有可查看的来源资料'}
            </Typography.Text>
            <Form.Item name="inspected_at" label="检验日期">
              <DateInput />
            </Form.Item>
          </section>
          <section aria-labelledby={titleId}>
            <div className="erp-incoming-receipt-decision__row erp-incoming-receipt-decision__check-header">
              <Typography.Title level={5} id={titleId} className="erp-incoming-receipt-decision__heading">逐项检查</Typography.Title>
              <Typography.Text type="secondary" aria-live="polite">{progress || '待添加检查项'}</Typography.Text>
              {exceptionPanel && <SectionJump target={exceptionRef}>定位异常判定</SectionJump>}
            </div>
            <Form.List name="check_items">
              {(fields, { add, remove }) => (
                <>
                  <div className="erp-incoming-receipt-decision__links">
                    <Button
                      ref={addButtonRef}
                      type="link"
                      icon={<PlusOutlined aria-hidden="true" />}
                      disabled={disabled || fields.length >= 50}
                      onClick={() => {
                        add({ result: 'NOT_CHECKED' })
                        setIssue(null)
                        editRow(fields.length, 'name')
                      }}
                    >
                      添加检查项
                    </Button>
                  </div>
                  {fields.map(({ key, name: index }) => (
                    <BusinessLineFields key={key} name="check_items" index={index}>
                      {(entry) => (
                        <IncomingReceiptCheckRow
                          index={index}
                          item={entry}
                          quantity={quantity}
                          issue={issue?.index === index ? issue : null}
                          disabled={disabled}
                          onChange={(field, value) => setItem(index, updateReceiptCheck(entry, field, value))}
                          onFullCheck={() => {
                            const next = recordReceiptFullCheck(entry, quantity)
                            setItem(index, next)
                            if (!next.observation) editRow(index, !next.name?.trim() ? 'name' : !next.requirement?.trim() ? 'requirement' : 'observation')
                          }}
                          onRemove={() => {
                            remove(index)
                            setIssue(null)
                            addButtonRef.current?.focus()
                          }}
                        />
                      )}
                    </BusinessLineFields>
                  ))}
                </>
              )}
            </Form.List>
            {issue && issue.index === undefined ? <Alert type="warning" showIcon message={issue.message} /> : null}
          </section>
          {exceptionPanel ? (
            <section ref={exceptionRef} tabIndex={-1} className="erp-incoming-receipt-decision__source" aria-label="异常判定">
              <div className="erp-incoming-receipt-decision__row">
                <Typography.Title level={5} className="erp-incoming-receipt-decision__heading">异常判定</Typography.Title>
                <Radio.Group
                  role="radiogroup"
                  aria-label="判定结果"
                  optionType="button"
                  value={result}
                  options={QUALITY_RESULT_OPTIONS.filter(({ value }) => !exceptionRequired || value !== 'PASS')}
                  onChange={(event) => {
                    setOutcome(event.target.value)
                    setIssue(null)
                  }}
                />
              </div>
              {quantity.mismatch ? <Typography.Text type="warning">实点与标示有差异。核对来源后，按实际结果办理。</Typography.Text> : null}
              {!failed ? <Typography.Text type="secondary">请先记录一项实际异常</Typography.Text> : null}
              {result === 'CONCESSION' ? <Typography.Text type="secondary">{QUALITY_CONCESSION_HELP}</Typography.Text> : null}
            </section>
          ) : null}
          {hasRateField ? (
            <div className="erp-incoming-receipt-decision__basis">
              <Form.Item
                name="defect_rate_selection"
                label="估算不良比例"
                rules={[{ required: true, message: '请选择估算不良比例' }]}
              >
                <Select
                  aria-label="估算不良比例"
                  options={exceptionPanel ? QUALITY_DEFECT_RATE_PRESETS : alternateRateOptions}
                  placeholder="请选择比例"
                  virtual={false}
                  onChange={(value) => {
                    if (value !== QUALITY_DEFECT_RATE_CUSTOM_SELECTION) form.setFieldValue('defect_rate_custom_percent', undefined)
                  }}
                />
              </Form.Item>
              {rate === QUALITY_DEFECT_RATE_CUSTOM_SELECTION ? (
                <Form.Item
                  name="defect_rate_custom_percent"
                  label="自定义不良比例"
                  rules={[{ required: true, message: '请填写自定义不良比例' }, {
                    validator: async (_, value) => { normalizeQualityDefectPercent(value) },
                  }]}
                >
                  <FieldWithUnitSuffix unitText="%" control={<InputNumber aria-label="自定义不良比例" controls={false} stringMode step="0.01" />} />
                </Form.Item>
              ) : null}
            </div>
          ) : null}
          {result ? (
            <Form.Item
              key={result}
              name={['decision_notes', result]}
              label={decisionLabel}
              rules={exceptionPanel ? [{ required: true, whitespace: true, message: `请填写${decisionLabel}` }] : []}
            >
              <BusinessTextArea maxLength={BusinessTextPolicy.noteMaxCharacters} minRows={2} />
            </Form.Item>
          ) : null}
          {inline ? rateToggle : null}
          <BusinessAttachmentPanel
            ref={attachmentRef}
            ownerType="quality_inspection"
            ownerId={inspection.id}
            title="质检附件"
            description="选择不良照片、检验报告或让步说明，随本次判定保存。"
            canUpload={canUpload}
            canWithdraw={canWithdraw}
            onStateChange={updateAttachmentsBusy}
            variant="inline"
            compact
            uploadWithForm
          />
        </BusinessForm>
      </div>
    </BusinessFormModal>
  )
}
