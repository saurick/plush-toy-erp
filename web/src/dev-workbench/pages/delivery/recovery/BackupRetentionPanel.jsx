import { useState } from 'react'
import { Alert, Button, Space, Tag, Typography } from 'antd'
import WorkbenchRecordList from '../../../components/WorkbenchRecordList.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import { WorkbenchSection, WorkbenchSectionHeading, WorkbenchToolbar } from '../../../components/WorkbenchPattern.jsx'
import { formatDeliveryBytes } from '../../../config/devDelivery.mjs'
import {
  RETENTION_STATES,
  retainedBackupRows,
} from '../../../config/devRetention.mjs'

const { Text } = Typography
export default function BackupRetentionPanel({ retention, stale, onOpenBackup }) {
  const [environment, setEnvironment] = useState('demo')
  const [page, setPage] = useState(1)
  const rows = retainedBackupRows(retention, environment)
  const retentionUnverified = stale || retention?.status !== 'passed' ||
    Date.now() - Date.parse(retention.generatedAt) > 3 * 3600_000
  return (
    <WorkbenchSection flat aria-label="备份保留记录">
      <WorkbenchRecordList
        filters={(
          <>
            {retentionUnverified ? (
              <Alert
                type="warning"
                showIcon
                message="最新轮换状态暂未确认，以下为已有记录"
              />
              ) : null}
            <WorkbenchSectionHeading
              title="备份保留记录"
              description="各环境与备份来源分别保留最近 7 份，受保护的恢复点额外保留。"
            />
            <WorkbenchToolbar tools={retention ? <DevTimestamp value={retention.generatedAt} action="轮换核对于" /> : undefined}>
              <Segmented
                aria-label="备份环境"
                options={[
                  'demo',
                  'test',
                  'erp',
                  { label: 'GitLab', value: 'gitlab' },
                ]}
                value={environment}
                onChange={(value) => {
                  setEnvironment(value)
                  setPage(1)
                }}
              />
            </WorkbenchToolbar>
          </>
        )}
        scope={environment}
        onOpen={onOpenBackup}
        actionLabel="核对恢复演练"
        recordLabel={(row) => row.name}
        rowKey="id"
        dataSource={rows}
        pagination={{
            current: page,
            pageSize: 7,
            hideOnSinglePage: true,
            onChange: setPage,
          }}
        scroll={{ x: 760 }}
        columns={[
            {
              title: '备份',
              key: 'backup',
              render: (_, row) => (
                <div>
                  <Space wrap size={6}>
                    <Button type="link" onClick={(event) => onOpenBackup(row, event.currentTarget)}>{row.name}</Button><Text>{row.location}</Text>
                  </Space>
                  <details className="erp-dev-delivery-inline-details">
                    <summary>备份详情</summary>
                    <Text>{formatDeliveryBytes(row.sizeBytes)}</Text>
                    {row.reasons.map((reason) => (
                      <Text key={reason}>{reason}</Text>
                    ))}
                    {row.cleanedAt ? (
                      <DevTimestamp value={row.cleanedAt} action="清理于" />
                    ) : null}
                  </details>
                </div>
              ),
            },
            {
              title: '生成时间',
              dataIndex: 'createdAt',
              render: (value) => <DevTimestamp value={value} action="生成于" />,
            },
            {
              title: retentionUnverified && rows.length ? '上次记录的保留状态' : '保留状态',
              dataIndex: 'state',
              render: (value, row) => (
                <Space direction="vertical" size={0}>
                  <Tag color={retentionUnverified ? 'default' : RETENTION_STATES[value]?.color}>
                    {RETENTION_STATES[value]?.label ?? '待核对'}
                  </Tag>
                  {row.state === 'protected' ? (
                    <Text type="secondary">{row.reasons.join('；')}</Text>
                  ) : null}
                  {row.state === 'cleaned' ? (
                    <Text type="secondary">文件已清理，记录保留</Text>
                  ) : null}
                </Space>
              ),
            },
          ]}
        emptyDescription={retention ? '此环境尚无已登记备份记录' : '等待保留记录读取'}
      />
    </WorkbenchSection>
  )
}
