import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { useWorkbenchPagination } from '@/dev-workbench/config/devPagination.mjs'
import { BusinessDataTable } from '@/erp/components/business-list/BusinessListLayout.jsx'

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
      data-table-scroll-scope
      role="tabpanel"
      aria-labelledby="dev-migration-tab-history"
    >
      <BusinessDataTable
        aria-label="数据库迁移操作记录"
        onRow={(row) => initialLoading ? {} : recordRowAction(() => onOpen(row), { title: '查看回执' })}
        rowKey="id"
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
