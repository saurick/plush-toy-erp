import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { BusinessDataTable } from '@/erp/components/business-list/BusinessListLayout.jsx'
import { WorkbenchSectionHeading, WorkbenchSurface } from './WorkbenchPattern.jsx'

// 查阅行只打开对象。当前对象由详情所在页面管理，关闭、后退或刷新都不会留下第二份选择。
export default function WorkbenchRecordList({
  rowKey = 'id', loading, onRow, selectedKey, onOpen, actionLabel,
  filters, beforeTable, embeddedTitle, chart, ...table
}) {
  // 已有上层操作栏的清单沿用其滚动范围，不生成空操作面。
  const local = Boolean(embeddedTitle || filters || beforeTable)
  return (
    <div className={embeddedTitle ? 'erp-workbench-stack' : 'erp-workbench-records'} data-table-scroll-scope={local || undefined}>
      {embeddedTitle ? (
        <>
          <WorkbenchSectionHeading title={embeddedTitle} actions={filters} tools={<span data-table-scroll-toolbar />} />
          {beforeTable}
        </>
      ) : local && (
        <WorkbenchSurface kind="operations">
          {filters}
          {beforeTable}
          <span data-table-scroll-toolbar />
        </WorkbenchSurface>
      )}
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
