import { Space, Typography } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { StatusTag, operationActionLabel } from './shared.jsx'

const { Text } = Typography

export function CurrentDeliveryOperations({ operations, openOperationDetail }) {
  if (operations.length === 0) return null
  const content = operations.map((operation) => (
    <article key={operation.id} className="erp-dev-version-current-operation__item" aria-label={`当前操作 ${operation.version}`}>
      <Space wrap size={[8, 4]}>
        <StatusTag status={operation.status} />
        <Text strong>{operationActionLabel(operation.action, operation.promotionMode, operation.target)}</Text>
        <Text>{operation.version}</Text>
      </Space>
      <div className="erp-dev-version-current-operation__actions">
        <ToolbarButton onClick={(event) => openOperationDetail(operation, event.currentTarget)}>查看详情</ToolbarButton>
      </div>
    </article>
  ))
  return <div className="erp-dev-version-current-operation" role="status">{content}</div>
}
