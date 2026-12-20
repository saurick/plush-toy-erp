import React from 'react'
import { CheckOutlined, CloseOutlined, ExclamationOutlined, FileDoneOutlined, HistoryOutlined, SendOutlined } from '@ant-design/icons'
import { Tag } from 'antd'
import { businessTagTone } from '../../utils/businessStatusTone.mjs'
import './businessEventMark.css'

const icons = {
  info: SendOutlined,
  success: CheckOutlined,
  warning: ExclamationOutlined,
  danger: CloseOutlined,
  closed: FileDoneOutlined,
  neutral: HistoryOutlined,
}

export function BusinessEventMark({ tone, children }) {
  const Icon = Object.hasOwn(icons, tone) ? icons[tone] : HistoryOutlined
  return (
    <span className="erp-business-event-mark" data-business-tone={tone} aria-hidden="true">
      {children || <Icon />}
    </span>
  )
}

export function BusinessStateText({ tone, children }) {
  return tone ? <span className="erp-business-state-text" data-business-tone={tone}>{children}</span> : children
}

export function BusinessStatusTag({ color, children, ...props }) {
  return (
    <Tag {...props} className="erp-business-status-tag" color={color} data-business-tone={businessTagTone(color)}>
      {children}
    </Tag>
  )
}
