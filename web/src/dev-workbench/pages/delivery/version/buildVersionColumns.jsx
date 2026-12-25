import { Space, Tag, Typography } from 'antd'
import { CheckCircleOutlined, WarningOutlined } from '@ant-design/icons'
import { StatusTag } from './shared.jsx'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import { RETENTION_STATES } from '../../../config/devRetention.mjs'
import { deliveryReleaseEvidenceDescription, missingReleaseAssets, shortGitSha } from '../../../config/devDelivery.mjs'

const { Text } = Typography

function retentionTag(record) {
  const state = RETENTION_STATES[record.retention?.state] ?? RETENTION_STATES.unverified
  return <Tag color={state.color}>{state.label}</Tag>
}

function evidence(record) {
  if (record.retention?.state === 'cleaned') return <Text type="secondary">仅留记录</Text>
  if (record.status !== 'published') return <StatusTag status={record.status} />
  if (record.promotionEligible && record.completeAssets) {
    return <Text type="success"><CheckCircleOutlined /> 已核验</Text>
  }
  const missing = missingReleaseAssets(record)
  return (
    <Text type="warning">
      <WarningOutlined /> {missing.length > 1 ? `缺少 ${missing.length} 项制品` : deliveryReleaseEvidenceDescription(record)}
    </Text>
  )
}

export function buildVersionColumns({
  currentTargetSha,
  initializationReady,
  selectedTargetDefinition,
  summaryFresh,
  targetRetention,
}) {
  return [
    {
      title: '版本',
      dataIndex: 'version',
      key: 'version',
      render: (value) => <Text strong>{value}</Text>,
    },
    {
      title: '提交',
      dataIndex: 'gitSha',
      key: 'gitSha',
      render: (value) => <code title={value}>{shortGitSha(value)}</code>,
      detailValue: (record) => record.gitSha,
    },
    {
      title: selectedTargetDefinition.shortLabel,
      key: 'target',
      render: (_value, record) => {
        if (!currentTargetSha && !initializationReady) return <Text type="secondary">运行版本未确认</Text>
        if (summaryFresh && targetRetention?.protectionStatus === 'complete' &&
          targetRetention.rollbackReleaseShas?.includes(record.gitSha) && record.gitSha !== currentTargetSha) {
          return <Tag color="processing">回滚保留</Tag>
        }
        if (record.gitSha !== currentTargetSha) return <Text type="secondary">未部署</Text>
        return summaryFresh ? <Tag color="success">当前运行</Tag> : <Tag>上次运行</Tag>
      },
    },
    {
      title: '制品核验',
      key: 'evidence',
      render: (_, record) => evidence(record),
      detailValue: (record) => record.retention?.state === 'cleaned'
        ? '制品文件已清理，版本和部署记录保留'
        : deliveryReleaseEvidenceDescription(record),
    },
    {
      title: '保留状态',
      key: 'retention',
      render: (_, record) => retentionTag(record),
      detailValue: (record) => (
        <Space direction="vertical" size={4} role="group" aria-label="保留与可用性说明">
          {retentionTag(record)}
          {record.retention?.reasons?.map((reason) => <Text key={reason}>{reason}</Text>)}
          {record.retention?.cleanedAt && <DevTimestamp value={record.retention.cleanedAt} action="清理于" />}
        </Space>
      ),
    },
  ]
}
