import { WorkCenterPaginationPolicy } from '../../common/consts/policies.generated.mjs'

export const WORK_CENTER_DEFAULT_PAGE_SIZE = WorkCenterPaginationPolicy.defaultPageSize
export const WORK_CENTER_PAGE_SIZE_OPTIONS = Object.freeze([WORK_CENTER_DEFAULT_PAGE_SIZE, 50, WorkCenterPaginationPolicy.maxPageSize])

export function normalizeWorkCenterPageSize(value) {
  const size = Number(value)
  return WORK_CENTER_PAGE_SIZE_OPTIONS.includes(size)
    ? size
    : WORK_CENTER_DEFAULT_PAGE_SIZE
}

export function createWorkCenterTablePagination({ current, pageSize, total, onChange }) {
  return {
    current,
    pageSize,
    total,
    showSizeChanger: { 'aria-label': '每页条数', showSearch: false },
    pageSizeOptions: WORK_CENTER_PAGE_SIZE_OPTIONS,
    onChange(page, nextPageSize = pageSize) {
      const size = normalizeWorkCenterPageSize(nextPageSize)
      onChange(size === pageSize ? page : 1, size)
    },
  }
}
