import { useState } from 'react'
import { Alert, Space, Tag, Typography } from 'antd'
import { useWorkbenchPagination } from '@/dev-workbench/config/devPagination.mjs'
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
export default function BackupRetentionPanel({ retention, stale, selectedKey, onOpenBackup }) {
  const [environment, setEnvironment] = useState('demo')
  const rows = retainedBackupRows(retention, environment)
  const pagination = useWorkbenchPagination(rows.length, environment)
  const retentionUnverified = stale || retention?.status !== 'passed' ||
    Date.now() - Date.parse(retention.generatedAt) > 3 * 3600_000
  return (
    <WorkbenchSection flat aria-label="备份保留记录">
      <WorkbenchRecordList
        aria-label="备份保留记录清单"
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
                onChange={setEnvironment}
              />
            </WorkbenchToolbar>
          </>
        )}
        selectedKey={selectedKey}
        onOpen={onOpenBackup}
        actionLabel="核对恢复演练"
        rowKey="id"
        dataSource={rows}
        pagination={pagination}
        scroll={{ x: 760 }}
        columns={[
            {
              title: '备份',
              key: 'backup',
              render: (_, row) => (
                <div>
                  <Space wrap size={6}>
                    <span>{row.name}</span><Text>{row.location}</Text>
                  </Space>
                  <Text type="secondary">{formatDeliveryBytes(row.sizeBytes)}</Text>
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
                  {row.reasons.length ? (
                    <Text type="secondary">{row.reasons.join('；')}</Text>
                  ) : null}
                  {row.cleanedAt ? <DevTimestamp value={row.cleanedAt} action="清理于" /> : null}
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
