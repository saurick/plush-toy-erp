import WorkbenchRecordList from '@/dev-workbench/components/WorkbenchRecordList.jsx'
import { useWorkbenchPagination } from '@/dev-workbench/config/devPagination.mjs'

export function MigrationHistoryPanel({
  activeView,
  onOpen,
  columns,
  initialLoading,
  operations,
}) {
  const pagination = useWorkbenchPagination(operations.length)
  return (
    <section
      hidden={activeView !== 'history'}
      id="dev-migration-panel-history"
      role="tabpanel"
      aria-labelledby="dev-migration-tab-history"
    >
      <WorkbenchRecordList
        aria-label="数据库迁移操作记录"
        onOpen={onOpen}
        actionLabel="查看回执"
        columns={columns}
        dataSource={operations}
        loading={initialLoading}
        pagination={pagination}
        emptyDescription="尚无数据库迁移操作"
        scroll={{ x: 760 }}
      />
    </section>
  )
}
