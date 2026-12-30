import React from 'react'
import { Button } from 'antd'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import AppPagination, { renderPaginationStatus } from '@/common/components/pagination/AppPagination'
import { WORK_CENTER_PAGE_SIZE_OPTIONS } from '../../utils/workCenterPagination.mjs'
import './workflowTaskPagination.css'

export default function WorkflowTaskPagination({
  total,
  current,
  pageSize,
  loading = false,
  error = false,
  onChange,
  recordLabel = '任务',
  unit = '项',
  retainedPage = null,
  pageSizeOptions = WORK_CENTER_PAGE_SIZE_OPTIONS,
}) {
  const availablePages = Math.max(1, Math.ceil(total / pageSize))
  const retainingPosition = Number.isSafeInteger(retainedPage) && retainedPage > availablePages
  const statusText = loading ? `正在加载${recordLabel}…` : error ? `${recordLabel}加载失败` : null

  return (
    <nav className="erp-task-pagination" aria-label={`${recordLabel}分页`}>
      {retainingPosition ? (
        <div className="erp-task-pagination__recovery">
          <span role="status">{statusText || `原第 ${retainedPage} 页位置，当前筛选共 ${total} ${unit}`}</span>
          <Button className="erp-icon-action" icon={recordActionIcons.collaborate} disabled={loading} onClick={() => onChange(availablePages, pageSize)}>查看当前待办列表</Button>
        </div>
      ) : (
        <AppPagination
          current={current}
          pageSize={pageSize}
          total={total}
          disabled={loading}
          showSizeChanger={pageSizeOptions.length > 1 && { 'aria-label': `每页${recordLabel}数`, showSearch: false }}
          pageSizeOptions={pageSizeOptions}
          showTotal={(count, range) => renderPaginationStatus(count, range, statusText)}
          onChange={(page, nextPageSize) => onChange(nextPageSize === pageSize ? page : 1, nextPageSize)}
        />
      )}
    </nav>
  )
}
