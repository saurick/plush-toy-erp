import { useLayoutEffect, useRef, useState } from 'react'
import { createBusinessTablePagination, DEFAULT_BUSINESS_PAGE_SIZE } from '../../common/utils/pagination.mjs'

// 弹窗中的关联行和多段回执按阅读空间分批，在完整列表中使用业务分页。
export const EMBEDDED_ROWS = Object.freeze({ pageSize: 8, showSizeChanger: false, hideOnSinglePage: true })
export const EMBEDDED_REPORTS = Object.freeze({ pageSize: 5, showSizeChanger: false, hideOnSinglePage: true })

// 控件样例用较小的初始范围展示翻页，两个对照表始终共用同一页。
export function createExamplePagination({ page = 1, pageSize, total, onChange, initialSize }) {
  const size = pageSize ?? initialSize
  return {
    current: Math.min(page, Math.max(1, Math.ceil(total / size))),
    pageSize: size,
    total,
    pageSizeOptions: [initialSize, initialSize * 2, initialSize * 4],
    showSizeChanger: { 'aria-label': '每页示例条数', showSearch: false },
    onChange: (next, nextSize) => onChange(nextSize === size ? next : 1, nextSize),
  }
}

// 本地完整列表先筛选再分页。切换条件重置页码，保留用户选择的条数。
export function useWorkbenchPagination(total, scope, initialIndex = 0) {
  const firstPage = (size) => Math.floor(Math.max(0, initialIndex) / size) + 1
  const [state, setState] = useState(() => ({
    scope,
    current: firstPage(DEFAULT_BUSINESS_PAGE_SIZE),
    pageSize: DEFAULT_BUSINESS_PAGE_SIZE,
  }))
  const { pageSize } = state
  const current = state.scope === scope
    ? Math.min(state.current, Math.max(1, Math.ceil(total / pageSize)))
    : firstPage(pageSize)
  if (scope !== state.scope) setState({ scope, current, pageSize })
  return createBusinessTablePagination({
    pagination: { current, pageSize },
    total,
    onChange: (next, size) => setState({ scope, current: next, pageSize: size }),
  })
}

// 原生表格只滚动数据区。筛选和翻页回到表头，开关右栏不重置阅读位置。
export function useWorkbenchTablePage(rows, filters, initialIndex) {
  const scope = JSON.stringify(filters)
  const pagination = useWorkbenchPagination(rows.length, scope, initialIndex)
  const { current, pageSize } = pagination
  const scrollRef = useRef(null)
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [scope, current, pageSize])
  const pageRows = rows.slice((current - 1) * pageSize, current * pageSize)
  return { pagination, pageRows, scrollRef }
}
