import React from 'react'
import { Form, Input } from 'antd'
import BusinessTextArea from '../business-list/BusinessTextArea.jsx'

const SNAPSHOT_FIELDS = [
  { name: 'material_code_snapshot', label: '下单材料编码', maxLength: 64 },
  { name: 'material_name_snapshot', label: '下单材料名称', maxLength: 255, multiline: true, widthClass: 'erp-business-action-form__field--wide' },
  { name: 'color_snapshot', label: '下单颜色', maxLength: 64, widthClass: 'erp-business-action-form__field--short' },
]
export default function PurchaseMaterialSnapshotFields({ fieldName, disabled }) {
  return (
    <>
      {SNAPSHOT_FIELDS.map((field) => (
        <Form.Item
          key={field.name}
          className={`erp-line-item-field ${field.widthClass || ''}`.trim()}
          name={[fieldName, field.name]}
          label={field.label}
        >
          {field.multiline
            ? <BusinessTextArea minRows={1} maxLength={field.maxLength} disabled={disabled} />
            : <Input maxLength={field.maxLength} disabled={disabled} />}
        </Form.Item>
      ))}
    </>
  )
}
