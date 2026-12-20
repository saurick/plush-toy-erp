import {
  resolveDefaultFieldPolicySurface as resolveAdminProfileFieldPolicySurface,
} from './adminProfileSync.mjs'

export function parseBusinessSortValue(value = 'updated_at:desc') {
  const [sortBy = 'updated_at', sortDirection = 'desc'] =
    String(value).split(':')
  return { sortBy, sortDirection }
}

export function resolveDefaultFieldPolicySurface(moduleKey = '') {
  return resolveAdminProfileFieldPolicySurface(moduleKey)
}
