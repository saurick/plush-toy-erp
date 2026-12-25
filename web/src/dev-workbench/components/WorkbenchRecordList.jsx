import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { BusinessDataTable } from '@/erp/components/business-list/BusinessListLayout.jsx'
import { WorkbenchSectionHeading, WorkbenchSurface } from './WorkbenchPattern.jsx'

// 查阅行只打开对象。当前对象由详情所在页面管理，关闭、后退或刷新都不会留下第二份选择。
export default function WorkbenchRecordList({
  rowKey = 'id', loading, onRow, selectedKey, onOpen, actionLabel,
  filters, beforeTable, embeddedTitle, controls, chart, ...table
}) {
  return (
    <div className="erp-workbench-records" data-table-scroll-scope="">
      {controls || (embeddedTitle ? (
        <WorkbenchSectionHeading title={embeddedTitle} actions={filters} />
      ) : filters && <WorkbenchSurface kind="operations">{filters}</WorkbenchSurface>)}
      {beforeTable}
      {chart || (
        <BusinessDataTable
          {...table}
          rowKey={rowKey}
          loading={loading}
          onRow={(row, index) => {
            const key = typeof rowKey === 'function' ? rowKey(row) : row[rowKey]
            return {
              ...onRow?.(row, index),
              'aria-selected': selectedKey != null ? key === selectedKey : undefined,
              ...(!loading && recordRowAction((trigger) => onOpen(row, trigger), { title: actionLabel })),
            }
          }}
        />
      )}
    </div>
  )
}
