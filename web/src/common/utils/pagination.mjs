import { cloneElement, createElement } from 'react'
import { BusinessPaginationPolicy } from '../consts/policies.generated.mjs'

export function formatPaginationTotal(count, range) {
  return `第 ${range[0]}-${range[1]} 条 / 共 ${count} 条`
}

export const DEFAULT_BUSINESS_PAGE_SIZE = BusinessPaginationPolicy.defaultPageSize
export const BUSINESS_PAGE_SIZE_OPTIONS = [DEFAULT_BUSINESS_PAGE_SIZE, 100, 200, 300, BusinessPaginationPolicy.maxPageSize]

export function normalizeBusinessPageSize(value) {
  const pageSize = Number(value)
  return BUSINESS_PAGE_SIZE_OPTIONS.includes(pageSize)
    ? pageSize
    : DEFAULT_BUSINESS_PAGE_SIZE
}

export function createBusinessTablePagination({
  pagination = {},
  total = 0,
  onChange,
}) {
  const pageSize = normalizeBusinessPageSize(pagination.pageSize)
  const current = Math.max(Number(pagination.current) || 1, 1)
  return {
    current,
    pageSize,
    total,
    showSizeChanger: true,
    pageSizeOptions: BUSINESS_PAGE_SIZE_OPTIONS,
    showTotal: formatPaginationTotal,
    onChange: onChange
      ? (nextPage, nextPageSize = pageSize) => {
          const normalizedSize = normalizeBusinessPageSize(nextPageSize)
          onChange(normalizedSize === pageSize ? nextPage : 1, normalizedSize)
        }
      : undefined,
  }
}

function PaginationArrow({ element, label, disabled, paginationDisabled }) {
  // 底层按首尾页重写 disabled；同时保留整个分页的加载锁定。
  return cloneElement(element, {
    'aria-label': label,
    disabled: disabled || paginationDisabled,
  })
}

function renderPaginationItem(_page, type, element, disabled) {
  if (type !== 'prev' && type !== 'next') return element
  return createElement(PaginationArrow, {
    element,
    label: type === 'prev' ? '上一页' : '下一页',
    paginationDisabled: disabled,
  })
}

export function resolveAppPagination(pagination, compact = false) {
  if (pagination === false) return false
  const { showTotal = formatPaginationTotal } = pagination || {}
  return {
    itemRender: (page, type, element) => renderPaginationItem(page, type, element, pagination?.disabled),
    ...pagination,
    showTotal,
    size: 'small',
    simple: pagination?.simple ?? (compact ? { readOnly: true } : false),
    className: ['app-pagination', pagination?.className].filter(Boolean).join(' '),
  }
}
