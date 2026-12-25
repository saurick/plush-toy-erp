import React from 'react'
import { ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Space, Spin, Typography } from 'antd'

const { Paragraph, Text, Title } = Typography

const VIEW_ITEMS = Object.freeze([
  {
    value: 'chain',
    label: '业务结构',
    englishLabel: 'Business Chain',
    description:
      '把基础资料、来源单据、人、路、业务动作、账、规则和计算结果串起来',
  },
  {
    value: 'processes',
    label: '流程定义',
    description: '查看流程节点、分支与责任定义',
  },
  {
    value: 'decisions',
    label: '决策规则',
    description: '按业务问题对照输入组合、决策结果和上游依据',
  },
  {
    value: 'facts',
    label: '事实规则',
    englishLabel: 'Fact / Ledger',
    description: '查来源、发生条件、入账与纠正规则',
  },
  {
    value: 'states',
    label: '状态流转',
    englishLabel: 'State Machine',
    description: '对象有哪些状态、允许怎样转换',
  },
  {
    value: 'finance_records',
    label: '财务记录',
    description: '按账款查询真实收付、核销、调整与退款关联',
  },
  {
    value: 'finance_rules',
    label: '财务口径',
    description: '来源金额、采购差额、月结到期日和纠错边界',
  },
])

const VIEW_META = Object.freeze(
  Object.fromEntries(VIEW_ITEMS.map((item) => [item.value, item]))
)

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function asArray(value) {
  return Array.isArray(value) ? value : []
}

function KeyValue({ children, value, copyable = true }) {
  return (
    <Text
      copyable={copyable ? { text: value } : undefined}
      className="erp-dev-flow-key-copy"
    >
      <code>{children || value}</code>
    </Text>
  )
}

function CatalogState({ state, onRetry }) {
  if (state.status === 'loading') {
    return (
      <div className="erp-dev-flow-loading" role="status" aria-live="polite">
        <Spin />
        <span>正在加载业务链目录…</span>
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <Alert
        showIcon
        type="error"
        message="业务链目录不可用"
        description={
          <Space direction="vertical">
            <span>{state.error}</span>
            <Button icon={<ReloadOutlined />} onClick={onRetry}>
              重新加载目录
            </Button>
          </Space>
        }
      />
    )
  }
  return null
}

export {
  Paragraph,
  Text,
  Title,
  VIEW_ITEMS,
  VIEW_META,
  cleanText,
  asArray,
  KeyValue,
  CatalogState,
}
