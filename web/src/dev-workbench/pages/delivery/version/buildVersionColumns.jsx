import { Space, Tag, Typography } from 'antd'
import { StatusTag } from './shared.jsx'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import { RETENTION_STATES } from '../../../config/devRetention.mjs'
import {
  deliveryReleaseEvidenceDescription,
  shortGitSha,
} from '../../../config/devDelivery.mjs'

const { Text } = Typography

export function buildVersionColumns({
  currentTargetSha,
  initializationReady,
  selectedTargetDefinition,
}) {
  return [
    {
      align: 'left',
      title: '版本',
      dataIndex: 'version',
      key: 'version',
      render: (value, record) => (
        <div className="erp-dev-version-identity">
          <Space wrap size={6}>
            <Text strong>{value}</Text>
            <Text type="secondary" code>{shortGitSha(record.gitSha)}</Text>
          </Space>
          <details className="erp-dev-delivery-inline-details">
            <summary>保留与可用性说明</summary>
            <Text type="secondary">
              {record.retention?.state === 'cleaned' ? '制品文件已清理，版本和部署记录保留' : deliveryReleaseEvidenceDescription(record)}
            </Text>
            {record.retention?.reasons?.map((reason) => <Text key={reason}>{reason}</Text>)}
            {record.retention?.cleanedAt ? <DevTimestamp value={record.retention.cleanedAt} action="清理于" /> : null}
          </details>
        </div>
      ),
    },
    {
      title: '制品状态',
      dataIndex: 'status',
      key: 'status',
      render: (value, record) => record.retention && ['cleaned', 'cleaning', 'protected'].includes(record.retention.state) ? (
        <Tag color={RETENTION_STATES[record.retention.state].color}>{RETENTION_STATES[record.retention.state].label}</Tag>
      ) : value !== 'published' ? <StatusTag status={value} /> : (
        <Tag color={record.promotionEligible ? 'success' : 'warning'}>
          {record.promotionEligible
            ? '保留中 · 制品齐全'
            : record.completeAssets ? deliveryReleaseEvidenceDescription(record) : '制品不完整'}
        </Tag>
      ),
    },
    {
      align: 'left',
      title: selectedTargetDefinition.shortLabel,
      key: 'target',
      render: (_value, record) =>
        !currentTargetSha && !initializationReady ? (
          <Text type="secondary">运行版本未确认</Text>
        ) : record.gitSha === currentTargetSha ? (
          <Tag color="success">当前运行</Tag>
        ) : (
          <Text type="secondary">未部署</Text>
        ),
    },
  ]
}
