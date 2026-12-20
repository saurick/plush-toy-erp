import React, { useState } from 'react'
import { Alert, Form, Input } from 'antd'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { confirmProductionReworkHandover } from '../../api/operationalFactApi.mjs'
import BusinessForm from '../business-list/BusinessForm.jsx'
import BusinessModal from '../business-list/BusinessModal.jsx'

export default function ProductionReworkHandoverModal({ source, customerKey, onSuccess, onCancel }) {
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const submit = async () => {
    if (loading) return
    const { quantity } = await form.validateFields()
    setLoading(true)
    try {
      const checked = await confirmProductionReworkHandover({
        id: source.id,
        expected_version: source.version,
        lot_id: source.lot_id,
        warehouse_id: source.warehouse_id,
        counted_quantity: quantity.trim(),
        ...(customerKey ? { customer_key: customerKey } : {}),
      })
      message.success('实物核对已登记，等待生产确认扣回')
      onSuccess(checked)
    } catch (error) {
      message.error(getActionErrorMessage(error, '核对返工实物'))
    } finally { setLoading(false) }
  }
  return (
    <BusinessModal
      open
      form={form}
      title="返工退库实物核对"
      onCancel={onCancel}
      onOk={submit}
      okText="确认实物交接"
      confirmLoading={loading}
    >
      <BusinessForm form={form} layout="vertical">
        <Form.Item label="返工单与原收仓单">{source.fact_no} {source.source_no}</Form.Item>
        <Form.Item label="产品、原仓与批号">
          {[source.subject_name || source.subject_code, source.warehouse_name || source.warehouse_code, source.lot_no].join(' · ')}
        </Form.Item>
        <Form.Item
          name="quantity"
          label="仓库实点数量"
          extra={`应交接 ${source.quantity} ${source.unit_name}`}
          rules={[{ required: true }, { pattern: /^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/u, message: '请填写有效数量' }]}
        >
          <Input aria-label="仓库实点数量" inputMode="decimal" suffix={source.unit_name} />
        </Form.Item>
        <Alert type="info" showIcon message="实物核对不扣库存。数量不符请生产更正，核对后由生产确认扣回并开补制批。" />
      </BusinessForm>
    </BusinessModal>
  )
}
