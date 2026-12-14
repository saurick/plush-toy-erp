import React from 'react'
import { Space, Typography } from 'antd'
import { MonthInput } from '../business-list/BusinessDateInputs.jsx'

export default function ReviewMonthPicker({ label, month, onChange }) {
  return (
    <Space size={8}>
      <Typography.Text>{label}</Typography.Text>
      <MonthInput
        aria-label={label}
        allowClear={false}
        value={month}
        onChange={onChange}
      />
    </Space>
  )
}
