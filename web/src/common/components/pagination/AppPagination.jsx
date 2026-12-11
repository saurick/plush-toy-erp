import React from 'react'
import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import { Button, Grid, Pagination, Tooltip } from 'antd'
import { formatPaginationTotal, resolveAppPagination } from '../../utils/pagination.mjs'
import './app-pagination.css'

export function renderPaginationStatus(count, range, statusText) {
  return <span role="status">{statusText || formatPaginationTotal(count, range)}</span>
}

export function useAppPagination(pagination) {
  const screens = Grid.useBreakpoint()
  return resolveAppPagination(pagination, screens.sm === false)
}

export default function AppPagination({ showSizeChanger = false, ...props }) {
  const pagination = useAppPagination({ showSizeChanger, ...props })
  return <Pagination {...pagination} />
}

export function AppAdjacentPagination({ label, statusText, previous, next }) {
  return (
    <div className="app-pagination app-pagination--adjacent" role="group" aria-label={label}>
      <span className="app-pagination__status" role="status">{statusText}</span>
      {previous && (
        <Tooltip title="上一页" trigger={['hover', 'focus']}>
          <Button type="text" size="small" aria-label="上一页" icon={<LeftOutlined />} {...previous} />
        </Tooltip>
      )}
      {next && (
        <Tooltip title="下一页" trigger={['hover', 'focus']}>
          <Button type="text" size="small" aria-label="下一页" icon={<RightOutlined />} {...next} />
        </Tooltip>
      )}
    </div>
  )
}
