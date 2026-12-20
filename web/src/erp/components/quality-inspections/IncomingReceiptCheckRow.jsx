import React from 'react'
import { Button, Form, Input, Tag, Typography } from 'antd'
import Select from '@/common/components/select/AppSelect'
import { BusinessTextPolicy } from '../../../common/consts/policies.generated.mjs'
import {
  CHECK_RESULT_LABELS,
  isActualQualityCheck,
  qualityCheckItemIssue,
} from '../../utils/incomingAcceptance.mjs'
import BusinessTextArea from '../business-list/BusinessTextArea.jsx'
import BusinessLineItemActionButton from '../business-list/BusinessLineItemActionButton.jsx'
import { QUANTITY_CHECK_PRESET } from './incomingReceiptDecision.mjs'

const resultOptions = Object.entries(CHECK_RESULT_LABELS).map(([value, label]) => ({ value, label }))
const scopeOptions = [
  { value: 'FULL', label: '全检' },
  { value: 'SAMPLE', label: '抽检' },
]

export default function IncomingReceiptCheckRow({
  index, item, quantity, editing, adjusting, showingNote, issue, disabled,
  onEdit, onAdjust, onShowNote, onChange, onFullCheck, onRemove,
}) {
  const name = item.name?.trim() || '新检查项'
  const checked = isActualQualityCheck(item)
  const complete = !qualityCheckItemIssue(item, 'PASS')
  const quantityRow = item.presetIndex === QUANTITY_CHECK_PRESET
  const lockedMismatch = quantityRow && quantity.mismatch
  const awaitingQuantity = quantityRow && !quantity.matched
  const offerFullCheck = item.result === 'NOT_CHECKED' && !awaitingQuantity
  const checkLabel = quantityRow ? '确认数量一致' : '全检符合'
  const disclosure = editing ? '收起' : complete ? '编辑' : '详细记录'
  const summary = complete && !editing
    ? [scopeOptions.find((option) => option.value === item.scope)?.label, item.observation, item.note]
      .filter(Boolean).join(' · ')
    : quantityRow ? quantity.summary : item.requirement
  const status = item.result === 'FAIL' ? '异常'
    : item.result === 'NOT_CHECKED' && awaitingQuantity ? '待核对'
      : complete ? CHECK_RESULT_LABELS[item.result] : '待补记录'
  const statusColor = item.result === 'FAIL' ? 'error' : item.result === 'PASS' && complete ? 'success' : 'default'
  const sampling = checked && item.scope === 'SAMPLE'
  const notApplicable = item.result === 'NOT_APPLICABLE'
  const noteVisible = notApplicable || sampling || checked && (showingNote || Boolean(item.note))
  const rowError = (field) => issue?.field === field ? { validateStatus: 'error', help: issue.message } : {}
  const remove = (
    <BusinessLineItemActionButton
      action="remove"
      size="small"
      aria-label={`移除此检查项 ${name}`}
      disabled={disabled}
      onClick={onRemove}
    >
      移除
    </BusinessLineItemActionButton>
  )

  return (
    <article className="erp-incoming-receipt-decision__check" aria-label={name}>
      <div className="erp-incoming-receipt-decision__row">
        <div className="erp-incoming-receipt-decision__identity">
          <Typography.Text strong>{name}</Typography.Text>
          {summary ? <Typography.Text type="secondary">{summary}</Typography.Text> : null}
        </div>
        <div className="erp-incoming-receipt-decision__actions">
          {offerFullCheck ? (
            <Button
              color="primary"
              variant="filled"
              size="small"
              disabled={disabled}
              aria-label={`${name} ${checkLabel}`}
              onClick={onFullCheck}
            >
              {checkLabel}
            </Button>
          ) : !editing ? <Tag color={statusColor}>{status}</Tag> : null}
          <Button
            type="link"
            size="small"
            disabled={disabled}
            aria-expanded={editing}
            aria-label={`${disclosure}${name}`}
            onClick={onEdit}
          >
            {disclosure}
          </Button>
          {item.presetIndex === undefined ? remove : null}
        </div>
      </div>
      {editing ? (
        <div className="erp-incoming-receipt-decision__detail" aria-label={`${name}的详细记录`}>
          {adjusting && !lockedMismatch ? (
            <div className="erp-incoming-receipt-decision__basis">
              <Form.Item name={[index, 'name']} label="检查项目" required {...rowError('name')}>
                <Input maxLength={80} placeholder="如幅宽、克重" onChange={(event) => onChange('name', event.target.value)} />
              </Form.Item>
              <Form.Item name={[index, 'requirement']} label="检查依据" required={checked} {...rowError('requirement')}>
                <Input maxLength={255} placeholder="填写本次适用的要求" onChange={(event) => onChange('requirement', event.target.value)} />
              </Form.Item>
            </div>
          ) : null}
          <div className="erp-incoming-receipt-decision__measurements">
            <Form.Item name={[index, 'result']} label="检查结果" required {...rowError('result')}>
              <Select
                aria-label={`${name} 检查结果`}
                options={lockedMismatch ? resultOptions.map((option) => ({
                  ...option, disabled: ['PASS', 'NOT_APPLICABLE'].includes(option.value),
                })) : resultOptions}
                onChange={(value) => onChange('result', value)}
              />
            </Form.Item>
            {checked ? (
              <>
                <Form.Item name={[index, 'scope']} label="检查范围" required {...rowError('scope')}>
                  <Select aria-label="检查范围" options={scopeOptions} placeholder="请选择" onChange={(value) => onChange('scope', value)} />
                </Form.Item>
                <Form.Item name={[index, 'observation']} label="实际情况" required {...rowError('observation')}>
                  <Input
                    maxLength={255}
                    placeholder="填写实测结果或实际发现"
                    onChange={(event) => onChange('observation', event.target.value)}
                  />
                </Form.Item>
              </>
            ) : null}
            {noteVisible ? (
              <Form.Item
                className="erp-incoming-receipt-decision__full-field"
                name={[index, 'note']}
                label={sampling ? '抽检范围' : notApplicable ? '不适用原因' : '检查说明'}
                required={sampling || notApplicable}
                {...rowError('note')}
              >
                <BusinessTextArea
                  maxLength={BusinessTextPolicy.noteMaxCharacters}
                  placeholder={sampling ? '如从同批随机抽查 5 条' : undefined}
                  onChange={(event) => onChange('note', event.target.value)}
                />
              </Form.Item>
            ) : null}
          </div>
          <div className="erp-incoming-receipt-decision__links">
            {!lockedMismatch ? (
              <Button type="link" size="small" disabled={disabled} aria-expanded={adjusting} onClick={onAdjust}>
                {adjusting ? '收起项目调整' : '调整项目与依据'}
              </Button>
            ) : null}
            {adjusting && item.presetIndex !== undefined && !lockedMismatch ? remove : null}
            {checked && !noteVisible ? (
              <Button type="link" size="small" disabled={disabled} onClick={onShowNote}>添加检查说明</Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </article>
  )
}
