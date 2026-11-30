import React from 'react'
import { Button, Space } from 'antd'
import { lineItemFieldIndex, useBusinessLineItemGroupErrors } from './useBusinessLineItemGroups.js'

export default function BusinessLineItemGroupControls({ controller, form, label }) {
  const counts = useBusinessLineItemGroupErrors(controller)
  const errors = [...counts.values()].reduce((total, count) => total + count, 0)
  const locate = () => {
    const fields = form.getFieldsError().filter((field) => field.errors.length > 0 && lineItemFieldIndex(field.name, controller.fieldName) !== null)
    if (!fields.length) return
    form.scrollToField(fields[0].name, { focus: true, block: 'nearest' })
  }
  return errors ? (
    <Space className="erp-line-item-group-controls" role="group" aria-label={`${label}分组`} size={4} wrap>
      <Button disabled={false} onClick={locate}>{errors} 项待修改 · 定位</Button>
    </Space>
  ) : null
}
