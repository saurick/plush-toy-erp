import { useState } from 'react'
import { createBusinessTablePagination, DEFAULT_BUSINESS_PAGE_SIZE } from '../../common/utils/pagination.mjs'

// 弹窗中的关联行和多段回执按阅读空间分批，在完整列表中使用业务分页。
export const EMBEDDED_ROWS = Object.freeze({ pageSize: 8, showSizeChanger: false, hideOnSinglePage: true })
export const EMBEDDED_REPORTS = Object.freeze({ pageSize: 5, showSizeChanger: false, hideOnSinglePage: true })

// 本地完整列表先筛选再分页。切换条件重置页码，保留用户选择的条数。
export function useWorkbenchPagination(total, scope) {
  const [state, setState] = useState({ scope, current: 1, pageSize: DEFAULT_BUSINESS_PAGE_SIZE })
  const { pageSize } = state
  const current = state.scope === scope
    ? Math.min(state.current, Math.max(1, Math.ceil(total / pageSize)))
    : 1
  if (scope !== state.scope) setState({ scope, current, pageSize })
  return createBusinessTablePagination({
    pagination: { current, pageSize },
    total,
    onChange: (next, size) => setState({ scope, current: next, pageSize: size }),
  })
}
