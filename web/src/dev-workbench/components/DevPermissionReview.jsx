import React, { useMemo } from 'react'
import { Typography } from 'antd'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import FilterChip from '@/common/components/navigation/FilterChip'
import Table from '@/common/components/table/AppTable'
import { useWorkbenchPagination } from '../config/devPagination.mjs'
import {
  reviewPermissions,
  reviewCategories,
} from '../config/devPermissionReview.mjs'
import { WorkbenchEmpty } from './WorkbenchPattern.jsx'

export default function DevPermissionReview({
  context,
  permissions,
  rows,
  category,
  onCategory,
  onEvidence,
}) {
  const items = useMemo(
    () => reviewPermissions(context, permissions, rows),
    [context, permissions, rows]
  )
  const matches = category
    ? items.filter((item) => item.category === category)
    : items
  const pagination = useWorkbenchPagination(matches.length, category)
  return (
    <section
      className="erp-permission-relationship__tab-panel"
      aria-label="职责与权限差异"
    >
      <div className="erp-permission-relationship__section-head">
        <Typography.Text>
          逐岗核对办理要求。敏感权限和候选项需人工确认，不自动调整授权。
        </Typography.Text>
      </div>
      <div className="erp-dev-permission-lookups">
        {['', ...reviewCategories].map((key) => (
          <FilterChip
            key={key}
            selected={category === key}
            onClick={() => onCategory(key)}
            count={
              key
                ? items.filter((item) => item.category === key).length
                : items.length
            }
          >
            {key || '全部'}
          </FilterChip>
        ))}
      </div>
      {matches.length ? (
        <Table
          size="small"
          rowKey="key"
          dataSource={matches}
          onRow={(item) => item.permissionKey
            ? recordRowAction((trigger) => onEvidence(item.permissionKey, trigger), { title: '查证权限依据' })
            : {}}
          pagination={pagination}
          scroll={{ x: 740 }}
          columns={[
            { title: '核对项', dataIndex: 'category', width: 135 },
            { title: '岗位', dataIndex: 'source', width: 135 },
            { title: '事项或功能', dataIndex: 'label' },
            { title: '核对依据', dataIndex: 'reason' },
          ]}
        />
      ) : (
        <WorkbenchEmpty title="当前范围未发现对应核对项" />
      )}
    </section>
  )
}
