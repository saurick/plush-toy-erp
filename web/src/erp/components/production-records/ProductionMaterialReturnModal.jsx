import React from 'react'
import { Alert, Form, Input } from 'antd'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { createProductionMaterialReturn } from '../../api/operationalFactApi.mjs'
import { isProductionOrderResultUnknown } from '../../utils/productionOrderModel.mjs'
import BusinessCopyButton from '../business-list/BusinessCopyButton.jsx'
import BusinessForm from '../business-list/BusinessForm.jsx'
import BusinessModal from '../business-list/BusinessModal.jsx'

export default function ProductionMaterialReturnModal({ source, customerKey, attempts, onCancel, onSuccess }) {
  const [form] = Form.useForm()

  const submit = async () => {
    const values = await form.validateFields()
    const scope = `return:${source.id}`
    const attempt = attempts.prepare(scope, {
      source_issue_id: source.id,
      quantity: values.quantity.trim(),
      reason: values.reason.trim(),
      ...(customerKey ? { customer_key: customerKey } : {}),
    })
    try {
      const fact = await createProductionMaterialReturn({
        ...attempt.params,
        fact_no: `PRT-${attempt.params.idempotency_key}`,
      })
      attempts.finish(scope, attempt)
      message.success('余料退仓已登记，请仓库核对并确认入库')
      onSuccess(fact)
    } catch (error) {
      if (isProductionOrderResultUnknown(error)) {
        message.warning('暂时无法确认登记结果，请保持内容不变后重试')
      } else {
        attempts.finish(scope, attempt)
        message.error(getActionErrorMessage(error, '登记余料退仓'))
      }
    }
  }

  return (
    <BusinessModal open title="登记余料退仓" form={form} okText="登记退仓" onOk={submit} onCancel={onCancel}>
      <BusinessForm name="production-material-return" form={form} layout="vertical">
        <Form.Item label="原领料">
          <span>{source.fact_no}</span><BusinessCopyButton value={source.fact_no} label="原领料单号" />
        </Form.Item>
        <Form.Item label="退回材料、仓库与批次">
          <div>{[source.subject_name || source.subject_code, source.warehouse_name || source.warehouse_code, source.lot_no].filter(Boolean).join(' · ')}</div>
          <div>原领数量 {source.quantity} {source.unit_name || ''}</div>
        </Form.Item>
        <Form.Item name="quantity" label="实际退回数量" rules={[{ required: true }, { pattern: /^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/u, message: '请填写有效的数量' }]}>
          <Input aria-label="实际退回数量" inputMode="decimal" suffix={source.unit_name} />
        </Form.Item>
        <Form.Item name="reason" label="退仓原因" rules={[{ required: true, whitespace: true }]}>
          <Input.TextArea maxLength={255} rows={2} />
        </Form.Item>
        <Alert showIcon type="info" message="全行完成手工且无继续用料的工序后可退。登记后由仓库按原批次核对实收并确认入库。" />
      </BusinessForm>
    </BusinessModal>
  )
}
