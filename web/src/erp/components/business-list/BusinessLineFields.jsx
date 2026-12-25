import React from 'react'
import { Form } from 'antd'

// 行号来自当前 Form.List。插入、复制和移除会改变序号，不能让旧订阅继续读取原下标。
export default function BusinessLineFields({ name = 'items', index, fields, children }) {
  return (
    <Form.Item
      noStyle
      shouldUpdate={(previous, current) => {
        const before = previous[name]?.[index]
        const after = current[name]?.[index]
        return before !== after && (!fields || fields.some((key) => before?.[key] !== after?.[key]))
      }}
    >
      {({ getFieldValue }) => children(getFieldValue([name, index]) || {})}
    </Form.Item>
  )
}
