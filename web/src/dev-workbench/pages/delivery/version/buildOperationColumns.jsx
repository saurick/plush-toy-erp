import { Button, Space, Typography } from 'antd'
import {
  StatusTag,
  issueDescription,
  operationActionLabel,
  deliveryTargetLabel,
  operationUpdateAction,
} from './shared.jsx'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import {
  deliveryOperationMessagePresentation,
  formatDeliveryDuration,
  shortGitSha,
} from '../../../config/devDelivery.mjs'

const { Text } = Typography

export function buildOperationColumns({ openOperationDetail }) {
  return [
    {
      title: '动作',
      key: 'action',
      render: (_value, record) => (
        <Space direction="vertical" size={2}>
          <Text strong>
            {operationActionLabel(
              record.action,
              record.promotionMode,
              record.target
            )}
          </Text>
        </Space>
      ),
    },
    {
      align: 'left',
      title: '目标',
      key: 'target',
      render: (_value, record) => deliveryTargetLabel(record.target),
    },
    {
      align: 'left',
      title: '版本身份',
      key: 'identity',
      render: (_value, record) => (
        <Space direction="vertical" size={2}>
          <Button type="link" aria-label="查看详情" onClick={(event) => openOperationDetail(record, event.currentTarget)}>
            {record.version || '查看详情'}
          </Button>
          <Text type="secondary" code>
            {shortGitSha(record.gitSha)}
          </Text>
        </Space>
      ),
    },
    {
      align: 'left',
      title: '状态',
      key: 'status',
      render: (_value, record) => (
        <Space direction="vertical" size={2}>
          <StatusTag status={record.status} />
          {record.gitlabRecord?.status === 'recorded' ? <Text type="secondary">已归档</Text> : null}
          {record.gitlabRecord && record.gitlabRecord.status !== 'recorded' ? <Text type="warning">GitLab 待核对</Text> : null}
          {record.issues.length > 0 ? (
            <Text type="danger">{issueDescription(record.issues)}</Text>
          ) : record.status !== 'passed' ? (
            <Text
              type="secondary"
              title={
                deliveryOperationMessagePresentation(
                  record.events.at(-1)?.message
                ).title
              }
            >
              {
                deliveryOperationMessagePresentation(
                  record.events.at(-1)?.message
                ).label
              }
            </Text>
          ) : null}
        </Space>
      ),
    },
    {
      title: '时间',
      key: 'time',
      width: 220,
      render: (_value, record) => (
        <Space direction="vertical" size={2}>
          <DevTimestamp
            value={record.createdAt}
            action="开始于"
            missing="开始时间未证明"
            className="erp-dev-operation-history-time"
          />
          <DevTimestamp
            value={record.updatedAt}
            action={operationUpdateAction(record)}
            missing="完成时间未证明"
            className="erp-dev-operation-history-time"
          />
        </Space>
      ),
    },
    {
      title: '耗时',
      key: 'duration',
      render: (_value, record) => (
        <Space direction="vertical" size={2}>
          <Text>{formatDeliveryDuration(record.durationMs)}</Text>
        </Space>
      ),
    },
  ]
}
