import { WorkCenterPaginationPolicy } from '../../common/consts/policies.generated.mjs'

export const WORK_CENTER_DEFAULT_PAGE_SIZE = WorkCenterPaginationPolicy.defaultPageSize
export const WORK_CENTER_PAGE_SIZE_OPTIONS = Object.freeze([WORK_CENTER_DEFAULT_PAGE_SIZE, 50, WorkCenterPaginationPolicy.maxPageSize])

export function normalizeWorkCenterPageSize(value) {
  const size = Number(value)
  return WORK_CENTER_PAGE_SIZE_OPTIONS.includes(size)
    ? size
    : WORK_CENTER_DEFAULT_PAGE_SIZE
}
