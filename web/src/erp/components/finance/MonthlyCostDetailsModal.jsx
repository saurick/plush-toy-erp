import React, { useId, useState } from 'react'
import { Alert, Col, Form, Input, Row, Space, Typography } from 'antd'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import BusinessForm from '../business-list/BusinessForm.jsx'
import BusinessFormModal from '../business-list/BusinessFormModal.jsx'
import { PRODUCTION_ORDER_STATUS_META } from '../../utils/productionOrderModel.mjs'
import { unixToDateInputValue } from '../../utils/masterDataOrderView.mjs'
import { costTrialReviewState } from '../../utils/productionCost.mjs'
import { calculateMonthlyCost, formatTrialAmount, MONTHLY_COST_FIELDS, MONTHLY_COST_PROGRESS } from '../../utils/monthlyCostTrial.mjs'

export default function MonthlyCostDetailsModal({ month, trial, sourceVisible, onApply, onClose }) {
  const controlId = useId()
  const [input, setInput] = useState(trial)
  const result = input === trial && trial.savedResult ? trial.savedResult : calculateMonthlyCost(input)
  const amount = formatTrialAmount
  const status = result.ready
    ? `${amount(result.total)} = 在制 ${amount(result.ending)} + 完工 ${amount(result.finished)}`
    : `待核 · ${Object.values(result.errors)[0]}`
  const { hint } = costTrialReviewState(trial)
  const alertDescription = hint
    ? `此处修改仅用于本地试算。${hint}`
    : '按所选月录入已核对金额和来源。无发生额请填 0，试算数据仅保留在本次登录期间打开的页面。'

  function updateField(group, key, value) {
    setInput((current) => ({ ...current, [group]: { ...current[group], [key]: value } }))
  }

  return (
    <BusinessFormModal
      open
      width={760}
      title={`成本明细 · ${trial.orderNo}`}
      dirty={input !== trial}
      onCancel={onClose}
      onOk={() => onApply(input)}
      okText="应用试算"
      cancelText="返回列表"
    >
      <Space direction="vertical" style={{ width: '100%' }}>
        <Space wrap>
          <Typography.Text strong>{month}</Typography.Text>
          {trial.product && <Typography.Text>{trial.product}</Typography.Text>}
          <Typography.Text type="secondary">金额（CNY 元）</Typography.Text>
          {sourceVisible && trial.sourceStatus && (
            <Typography.Text type="secondary">
              选取时{PRODUCTION_ORDER_STATUS_META[trial.sourceStatus].label}
              {trial.releasedAt ? ` · 发布日期 ${unixToDateInputValue(trial.releasedAt)}` : ''}
            </Typography.Text>
          )}
        </Space>
        <Alert
          type={result.ready && !hint ? 'success' : 'warning'}
          showIcon
          message={<span aria-live="polite">{status}</span>}
          description={alertDescription}
        />
        <BusinessForm layout="vertical" component={false}>
          <Form.Item label="期末完工进度" htmlFor={`${controlId}-progress`}>
            <AppSelect
              id={`${controlId}-progress`}
              aria-label="期末完工进度"
              placeholder="请选择"
              value={input.progress || undefined}
              options={MONTHLY_COST_PROGRESS}
              onChange={(progress) => setInput((current) => ({ ...current, progress: progress ?? '' }))}
            />
          </Form.Item>
          {MONTHLY_COST_FIELDS.map(({ key, label, source }) => (
            <Row gutter={12} key={key}>
              <Col xs={24} sm={9}>
                <Form.Item
                  label={label}
                  htmlFor={`${controlId}-${key}`}
                  validateStatus={result.errors[key] && input.amounts[key] ? 'error' : undefined}
                  help={input.amounts[key] ? result.errors[key] : undefined}
                >
                  <Input
                    id={`${controlId}-${key}`}
                    inputMode="decimal"
                    maxLength={17}
                    value={input.amounts[key] || ''}
                    onChange={(event) => updateField('amounts', key, event.target.value)}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} sm={15}>
                <Form.Item label={`${label}来源`} htmlFor={`${controlId}-${key}-source`}>
                  <Input
                    id={`${controlId}-${key}-source`}
                    maxLength={120}
                    placeholder={source}
                    value={input.references[key] || ''}
                    onChange={(event) => updateField('references', key, event.target.value)}
                  />
                </Form.Item>
              </Col>
            </Row>
          ))}
        </BusinessForm>
      </Space>
    </BusinessFormModal>
  )
}
