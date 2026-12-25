import React from 'react'
import { Alert, Form, Input, Radio } from 'antd'
import Select from '@/common/components/select/AppSelect'
import BusinessForm from '../business-list/BusinessForm.jsx'
import BusinessModal from '../business-list/BusinessModal.jsx'
import RemoteReferenceSelect from '../RemoteReferenceSelect.jsx'
import { materialOption } from '../../utils/referenceSelectOptions.mjs'

export default function ProductionOrderPlanAdjustModal({ aggregate, review = false, canReplace, loading, onCancel, onSubmit }) {
  const [form] = Form.useForm()
  const mode = Form.useWatch('mode', form) || 'quantity'
  const itemID = Form.useWatch('production_order_item_id', form)
  const requirementID = Form.useWatch('material_requirement_id', form)
  const items = aggregate?.items || []
  const item = items.find((line) => line.id === itemID)
  const requirements = (aggregate?.materialRequirements || []).filter((row) => row.production_order_item_id === itemID)
  const selectedRequirement = requirements.find((row) => row.id === requirementID)
  const submit = async () => {
    const values = await form.validateFields()
    const payload = {
      ...(review ? { review_action: 'submit' } : {}),
      production_order_item_id: values.production_order_item_id,
      reason: values.reason.trim(),
      ...(mode === 'quantity'
        ? { planned_quantity: values.planned_quantity.trim() }
        : { material_requirement_id: values.material_requirement_id, replacement_material_id: values.replacement_material_id }),
    }
    await onSubmit(payload)
  }
  return (
    <BusinessModal
      open={Boolean(aggregate)}
      title={review ? '申请在制变更' : '调整生产计划'}
      form={form}
      onOk={submit}
      onCancel={onCancel}
      okText={review ? '提交生产经理审批' : '保存并重新核对'}
      confirmLoading={loading}
      destroyOnHidden
    >
      <BusinessForm form={form} preserve={false} layout="vertical" initialValues={{ mode: 'quantity', production_order_item_id: items.length === 1 ? items[0].id : undefined }}>
        <Alert
          type="info"
          showIcon
          message={review
          ? '生产经理批准后才生效。仅能调整尚未投入的数量或更换未占用的材料。'
          : '开工前且未领料时可直接调整。领料或分派后，请由计划人员（PMC）申请在制变更。'}
        />
        {canReplace ? (
          <Form.Item name="mode" label="调整内容">
            <Radio.Group options={[{ label: '改计划数量', value: 'quantity' }, { label: '换料', value: 'material' }]} />
          </Form.Item>
        ) : null}
        <Form.Item name="production_order_item_id" label="生产明细" rules={[{ required: true }]}>
          <Select
            placeholder={review ? '选择已领料或已安排的明细' : '选择还未领料、未分派的明细'}
            options={items.map((line) => ({ value: line.id, label: `${line.line_no}. ${line.product_name_snapshot || line.product_code_snapshot} · ${line.sku_code_snapshot || line.planned_quantity}` }))}
            onChange={() => form.resetFields(['material_requirement_id', 'replacement_material_id', 'planned_quantity'])}
          />
        </Form.Item>
        {mode === 'material' ? (
          <>
            <Form.Item name="material_requirement_id" label="要替换的物料" rules={[{ required: true }]}>
              <Select
                disabled={!item}
                options={requirements.map((row) => ({ value: row.id, label: `${row.material_code_snapshot} · ${row.material_name_snapshot}` }))}
                onChange={() => form.resetFields(['replacement_material_id'])}
              />
            </Form.Item>
            <Form.Item name="replacement_material_id" label="替换为" rules={[{ required: true }]}>
              <RemoteReferenceSelect
                key={requirementID}
                referenceType="materials"
                placeholder="搜索启用的物料"
                disabled={!selectedRequirement}
                mapOption={(material) => ({ ...materialOption(material), disabled: material.id === selectedRequirement?.material_id || material.default_unit_id !== selectedRequirement?.unit_id })}
              />
            </Form.Item>
            <Alert type="info" showIcon message="替换材料须为同单位、同库存分类，原工程用料和已生成的采购单仍保留原关联。" />
          </>
        ) : (
          <Form.Item
            name="planned_quantity"
            label="调整后的计划数量"
            extra={item ? `当前计划 ${item.planned_quantity} ${item.unit_name_snapshot || ''}` : undefined}
            rules={[{ required: true }, { pattern: /^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/u, message: '请填写有效的数量' }]}
          >
            <Input inputMode="decimal" disabled={!item} />
          </Form.Item>
        )}
        <Form.Item name="reason" label="调整原因" rules={[{ required: true, whitespace: true }]}>
          <Input.TextArea maxLength={255} rows={2} />
        </Form.Item>
      </BusinessForm>
    </BusinessModal>
  )
}
