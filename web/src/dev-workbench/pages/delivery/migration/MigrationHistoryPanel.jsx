import WorkbenchRecordList from '../../../components/WorkbenchRecordList.jsx'
import { DEV_PAGINATION } from '../../../config/devPagination.mjs'

export function MigrationHistoryPanel({
  activeView,
  onOpen,
  columns,
  initialLoading,
  operations,
}) {
  return (
    <section
      hidden={activeView !== 'history'}
      id="dev-migration-panel-history"
      role="tabpanel"
      aria-labelledby="dev-migration-tab-history"
    >
      <WorkbenchRecordList
        recordLabel={(row) => row.kind === 'migration' ? '数据库升级' : '后端重启'}
        onOpen={(row) => onOpen(row)}
        actionLabel="查看回执详情"
        rowKey="id"
        columns={columns}
        dataSource={operations}
        loading={initialLoading}
        pagination={{ ...DEV_PAGINATION, pageSize: 8, hideOnSinglePage: true }}
        emptyDescription="尚无数据库迁移操作"
        scroll={{ x: 760 }}
      />
    </section>
  )
}
