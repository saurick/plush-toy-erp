import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { hasActionPermission } from './masterDataOrderView.mjs'
import { progressBoardAccess, progressBoardViews } from './progressBoardAccess.mjs'
import { desktopSummaryOptions } from './workbenchSummary.mjs'
import { filterNavigationSectionsByAdminProfile } from './adminProfileSync.mjs'
import { getNavigationSections, getUtilityNavigationSections } from '../config/seedData.mjs'
import { getSidebarNavigationSections } from '../config/customerMenuConfig.mjs'
import { resolveMenuPermissionKey } from '../config/menuPermissions.mjs'

export const DEFAULT_DESKTOP_ENTRY = Object.freeze({
  label: '业务汇总',
  path: '/erp/dashboard',
  description: '按授权查阅业务汇总与经营统计。',
})

function flattenNavigationItems(navigationSections = []) {
  return (Array.isArray(navigationSections) ? navigationSections : []).flatMap(
    (section) => (Array.isArray(section?.items) ? section.items : [])
  )
}

export function filterWorkCenterSections(sections, profile, paths) {
  const summary = desktopSummaryOptions(profile, paths).length > 0
  const tasks = hasActionPermission(profile, PermissionCode.WORKFLOW_TASK_READ)
  const progress = progressBoardViews(progressBoardAccess(profile)).length > 0
  return sections.map((section) => ({
    ...section,
    items: section.items.filter(({ key }) =>
      (key !== 'global-dashboard' || summary) && (key !== 'business-dashboard' || progress) && (key !== 'task-board' || tasks)),
  })).filter(({ items }) => items.length)
}

export function desktopEntryPath(item) {
  return item.path === '/erp/task-board' ? '/erp/task-board?mode=todo' : item.path
}

export function resolveDesktopHomeEntry({
  navigationSections = [],
  fallbackEntry = DEFAULT_DESKTOP_ENTRY,
} = {}) {
  const items = flattenNavigationItems(navigationSections).filter(
    (item) => typeof item?.path === 'string' && item.path.trim()
  )
  const entry = items.find((item) => item.path === fallbackEntry.path) ||
    items.find((item) => item.path === '/erp/task-board') ||
    items.find((item) => item.path === '/erp/business-dashboard') || items[0] || fallbackEntry
  const path = desktopEntryPath(entry)
  return path === entry.path ? entry : { ...entry, path }
}

// 首次登录可能还没有客户投影，交给外壳完成同步后再决定落点。
export function resolveDesktopLoginHome(profile) {
  if (profile?.effective_session?.source !== 'active_customer_config_revision') return DEFAULT_DESKTOP_ENTRY.path
  const allowedMenuPaths = (profile.menus || []).map((menu) =>
    resolveMenuPermissionKey(typeof menu === 'string' ? menu : menu?.path || '')).filter(Boolean)
  const sections = filterNavigationSectionsByAdminProfile({
    navigationSections: [...getNavigationSections(), ...getUtilityNavigationSections()],
    adminProfile: profile,
    allowedMenuPaths,
    isSuperAdmin: profile.is_super_admin === true,
  })
  return resolveDesktopHomeEntry({
    navigationSections: getSidebarNavigationSections(filterWorkCenterSections(sections, profile, allowedMenuPaths)),
  }).path
}

export function resolveCurrentNavigationEntry({
  navigationSections = [],
  locationPath = '',
  fallbackEntry = DEFAULT_DESKTOP_ENTRY,
} = {}) {
  const normalizedPath =
    typeof locationPath === 'string' ? locationPath.trim() : ''
  const items = flattenNavigationItems(navigationSections)
  const exactMatch = items.find((item) => item.path === normalizedPath)
  if (exactMatch) {
    return {
      entry: exactMatch,
      matched: true,
      matchType: 'exact',
      pageKey: exactMatch.key || '',
      menuPath: exactMatch.path || '',
    }
  }

  const prefixMatch = items.find((item) =>
    normalizedPath.startsWith(`${item.path}/`)
  )
  if (prefixMatch) {
    return {
      entry: prefixMatch,
      matched: true,
      matchType: 'prefix',
      pageKey: prefixMatch.key || '',
      menuPath: prefixMatch.path || '',
    }
  }

  return {
    entry:
      items.find((item) => item.path === fallbackEntry.path) || fallbackEntry,
    matched: false,
    matchType: 'fallback',
    pageKey: '',
    menuPath: '',
  }
}
