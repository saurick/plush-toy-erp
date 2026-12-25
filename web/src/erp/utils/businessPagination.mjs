import { normalizeBusinessPageSize } from '../../common/utils/pagination.mjs'

export {
  BUSINESS_PAGE_SIZE_OPTIONS,
  DEFAULT_BUSINESS_PAGE_SIZE,
  createBusinessTablePagination,
  normalizeBusinessPageSize,
} from '../../common/utils/pagination.mjs'

export function getBusinessPaginationParams(pagination = {}) {
  const pageSize = normalizeBusinessPageSize(pagination.pageSize)
  const current = Math.max(Number(pagination.current) || 1, 1)
  return {
    limit: pageSize,
    offset: (current - 1) * pageSize,
  }
}

export function resetBusinessPaginationCurrent(setPagination) {
  setPagination((current) => ({
    ...current,
    current: 1,
  }))
}

export function resolveExactRecordPage({
  records = [],
  exactRecord = null,
  hasExactContext = false,
  total = 0,
} = {}) {
  const listedRecords = Array.isArray(records) ? records : []
  if (!hasExactContext) {
    return {
      records: listedRecords,
      total: Math.max(Number(total) || 0, 0),
    }
  }
  return {
    records: exactRecord ? [exactRecord] : [],
    total: exactRecord ? 1 : 0,
  }
}
