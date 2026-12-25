import {
  getUtilityNavigationSections,
  getNavigationSections,
} from '../../erp/config/seedData.mjs'
import {
  ROLE_NAVIGATION_MODES,
  buildRoleGuidedNavigation,
  normalizeRoleNavigationSettings,
} from '../../erp/config/roleGuidedNavigation.mjs'
import {
  getActiveCustomerMenuConfig,
  getCustomerNavigationPresentation,
  getSidebarNavigationSections,
} from '../../erp/config/customerMenuConfig.mjs'
import {
  getMatchingRoleAccess,
  getPermissionCenterRoleKey,
  getPermissionCenterRoleName,
} from '../../erp/utils/permissionCenterAccess.mjs'
import { getMobileRolePermissionKey } from '../../erp/utils/mobileRolePermissions.mjs'
import {
  PERMISSION_RELATIONSHIP_VIEW_MODE,
  getPermissionRelationshipContext,
} from './devPermissionRelationshipGraph.mjs'
import { formatAdminIdentity } from '../../erp/utils/adminIdentity.mjs'
import { getHistoryCenterSources } from '../../erp/utils/historyRecordCatalog.mjs'
import {
  getBusinessModuleSidebarKey,
  groupSidebarNavigationSections,
  projectBusinessModuleSections,
  projectRoleGuidedModuleNavigation,
} from '../../erp/utils/businessModuleGroups.mjs'

export const PERMISSION_NAVIGATION_STATE = Object.freeze({
  READY: 'ready',
  BLOCKED: 'blocked',
  UNAVAILABLE: 'unavailable',
})

export function buildPermissionMobileEntries(input) {
  const context = getPermissionRelationshipContext(input)
  if (context.special) return []
  return context.roles.map((role) => {
    const key = getPermissionCenterRoleKey(role)
    const permissionKey = getMobileRolePermissionKey(key)
    const access = getMatchingRoleAccess(role, accessForRole(input.accessByRoleKey, key))
    const decision = context.ready && normalizeList(access?.permissions).find(
      (permission) => permission.permission_key === permissionKey,
    )
    let status = '待核对'
    if (!permissionKey) status = '未登记'
    else if (context.blocked || role.disabled === true) status = '受限'
    else if (decision?.effective === true) status = '已生效'
    else if (decision?.rbac_granted === false) status = '未授予'
    else if (decision?.effective === false) status = '受限'
    return { key, label: getPermissionCenterRoleName(role), permissionKey, status }
  })
}

function normalizeText(value = '') {
  return String(value || '').trim()
}

function normalizeList(value = []) {
  return Array.isArray(value) ? value : []
}

function accountName(account = {}) {
  return formatAdminIdentity(account) || '未命名账号'
}

function accessForRole(accessByRoleKey = {}, roleKey = '') {
  if (accessByRoleKey instanceof Map) {
    return accessByRoleKey.get(roleKey) || null
  }
  return accessByRoleKey?.[roleKey] || null
}

function getCurrentNavigationSections(navigationSections, customerMenuConfig) {
  if (Array.isArray(navigationSections)) {
    return navigationSections
  }
  return [
    ...getNavigationSections(customerMenuConfig),
    ...getUtilityNavigationSections(),
  ]
}

function getEffectivePathSet(accesses = []) {
  const paths = new Set()
  normalizeList(accesses).forEach((access) => {
    normalizeList(access?.pages)
      .filter((page) => page?.effective === true)
      .map((page) => normalizeText(page?.path))
      .filter(Boolean)
      .forEach((path) => paths.add(path))
  })
  return paths
}

function filterNavigationSections(
  navigationSections = [],
  effectivePaths = new Set(),
  historyAvailable = false
) {
  return normalizeList(navigationSections)
    .map((section) => ({
      ...section,
      items: normalizeList(section?.items).filter(
        (item) =>
          item?.access === 'history'
            ? historyAvailable
            : effectivePaths.has(item?.path)
      ),
    }))
    .filter((section) => section.items.length > 0)
}

function normalizeMenuItem(item = {}, order = 0) {
  return {
    key: normalizeText(item?.key) || normalizeText(item?.path),
    label: normalizeText(item?.label) || '未命名页面',
    path: normalizeText(item?.path),
    order,
    pages: item.pages || [],
  }
}

function normalizePlacement(menuSections = []) {
  const sections = normalizeList(menuSections).map((section, sectionIndex) => ({
    key:
      normalizeText(section?.key) || `menu-section-${String(sectionIndex + 1)}`,
    title: normalizeText(section?.title) || '其他功能',
    items: normalizeList(section?.items).map((item, index) =>
      normalizeMenuItem(item, index + 1)
    ),
  }))
  return {
    sections,
    totalItemCount: sections.reduce(
      (total, section) => total + section.items.length,
      0
    ),
  }
}

function buildMenuSections({
  navigationSections,
  effectivePaths,
  roles,
  presentation,
  accesses,
}) {
  const permissions = new Set(accesses.flatMap((access) =>
    normalizeList(access?.permissions)
      .filter((permission) => permission.effective === true)
      .map((permission) => permission.permission_key)
  ))
  const historySources = getHistoryCenterSources({
    visibleMenuPaths: normalizeList(navigationSections).flatMap((section) => normalizeList(section.items))
      .filter((item) => effectivePaths.has(item.path)).map((item) => item.path),
    canReadPermission: (permission) => permissions.has(permission),
  })
  const visibleSections = getSidebarNavigationSections(
    filterNavigationSections(navigationSections, effectivePaths, historySources.length > 0)
  )
  const decorate = (sections) => {
    const visiblePages = visibleSections.flatMap((section) => section.items)
    return sections.map((section) => ({
      ...section,
      items: section.items.map((entry) => {
        const pages = entry.access === 'history' ? historySources.map((source) => ({
          label: source.label, path: source.menuPath, history: true,
        })) : visiblePages.filter((page) =>
          getBusinessModuleSidebarKey(page.path) === getBusinessModuleSidebarKey(entry.path))
        return { ...entry, pages }
      }),
    }))
  }
  if (presentation !== 'role_guided') {
    return decorate(groupSidebarNavigationSections(
      projectBusinessModuleSections(visibleSections)
    ))
  }
  const placement = projectRoleGuidedModuleNavigation(
    buildRoleGuidedNavigation({
      visibleSections,
      adminProfile: {
        roles,
        effective_session: { roles: roles.map(getPermissionCenterRoleKey) },
      },
    })
  )
  return decorate([
    { key: 'work', title: '工作中心', items: placement.dashboardItems },
    { key: 'primary', title: '常用工作', items: placement.primaryItems },
    ...placement.secondarySections,
  ].filter((section) => section.items.length > 0))
}

function unavailableModel({
  contextLabel = '当前选择',
  modeLabel = '待核对',
  message = '最终菜单结果尚未读取。',
} = {}) {
  return {
    state: PERMISSION_NAVIGATION_STATE.UNAVAILABLE,
    contextLabel,
    mode: '',
    modeLabel,
    message,
    notice: '',
    effectivePageCount: 0,
    sections: [],
    totalItemCount: 0,
  }
}

function readyModel({
  placement,
  contextLabel,
  mode,
  modeLabel,
  notice = '',
  effectivePageCount = 0,
  blocked = false,
  projectionOnly = false,
}) {
  return {
    state: blocked
      ? PERMISSION_NAVIGATION_STATE.BLOCKED
      : PERMISSION_NAVIGATION_STATE.READY,
    contextLabel,
    mode,
    modeLabel,
    message: '',
    notice,
    effectivePageCount,
    projectionOnly,
    ...normalizePlacement(placement),
  }
}

function buildRoleNavigationModel({
  accessByRoleKey,
  navigationSections,
  presentation,
  context,
}) {
  const role = context.roles[0]
  if (!role) {
    return unavailableModel({ message: '请选择要查看的岗位。' })
  }

  const roleKey = getPermissionCenterRoleKey(role)
  const roleName = getPermissionCenterRoleName(role)
  const access = accessForRole(accessByRoleKey, roleKey)
  if (context.blocked) {
    return readyModel({
      placement: [],
      contextLabel: roleName,
      blocked: true,
      modeLabel: '岗位已停用',
      notice: '岗位已停用，当前没有可用菜单。',
    })
  }
  if (!context.ready) {
    return unavailableModel({
      contextLabel: roleName,
      message:
        context.issues.join('；') ||
        '该岗位的最终页面结果尚未完整读取，当前不生成可能失真的菜单。',
    })
  }

  const settings = normalizeRoleNavigationSettings(role)
  const effectivePaths = getEffectivePathSet([access])
  const placement = buildMenuSections({
    navigationSections,
    effectivePaths,
    roles: [role],
    presentation,
    accesses: [access],
  })
  return readyModel({
    placement,
    contextLabel: roleName,
    mode: presentation === 'role_guided' ? settings.mode : 'sectioned',
    modeLabel:
      presentation !== 'role_guided'
        ? '按业务模块'
        : settings.mode === ROLE_NAVIGATION_MODES.CUSTOM
          ? '自定义布局'
          : '系统推荐',
    effectivePageCount: effectivePaths.size,
    projectionOnly: context.projectionOnly,
  })
}

function buildAccountNavigationModel({
  accessByRoleKey,
  navigationSections,
  presentation,
  context,
}) {
  const { account } = context
  if (!account) {
    return unavailableModel({ message: '请选择要查看的员工账号。' })
  }

  const contextLabel = accountName(account)
  if (account?.is_super_admin === true) {
    return unavailableModel({
      contextLabel,
      modeLabel: '系统保留账号',
      message:
        '超级管理员菜单不由岗位布局生成；本页没有该账号的独立有效会话，不推导可能失真的完整菜单。',
    })
  }

  if (context.blocked) {
    return readyModel({
      placement: [],
      contextLabel,
      blocked: true,
      modeLabel: '当前不可使用',
      notice: `${context.blockedReason}；岗位分配仍保留，当前没有可用菜单。`,
    })
  }
  if (context.issues.length > 0) {
    return unavailableModel({
      contextLabel,
      message: context.issues.join('；'),
    })
  }

  const selectedRoles = context.roles.filter((role) => role.disabled !== true)
  const roleKeys = selectedRoles.map(getPermissionCenterRoleKey)
  if (roleKeys.length === 0) {
    return unavailableModel({
      contextLabel,
      modeLabel: '未分配岗位',
      message: '该账号尚未分配岗位，没有可汇聚的岗位菜单。',
    })
  }

  const accesses = roleKeys.map((roleKey) =>
    accessForRole(accessByRoleKey, roleKey)
  )
  const effectivePaths = getEffectivePathSet(accesses)
  const placement = buildMenuSections({
    navigationSections,
    effectivePaths,
    roles: selectedRoles,
    presentation,
    accesses,
  })
  const singleRoleSettings =
    selectedRoles.length === 1
      ? normalizeRoleNavigationSettings(selectedRoles[0])
      : null
  return readyModel({
    placement,
    contextLabel,
    mode:
      presentation !== 'role_guided'
        ? 'sectioned'
        : singleRoleSettings?.mode || 'merged',
    modeLabel:
      selectedRoles.length > 1
        ? `多岗位合并（${selectedRoles.length}）`
        : presentation !== 'role_guided'
          ? '按业务模块'
          : singleRoleSettings?.mode === ROLE_NAVIGATION_MODES.CUSTOM
            ? '自定义布局'
            : '系统推荐',
    notice: context.projectionOnly
      ? '以下是各岗位菜单的合并参考；跨岗位组合后的实际菜单须以该账号登录会话为准。'
      : '',
    effectivePageCount: effectivePaths.size,
    projectionOnly: context.projectionOnly,
  })
}

export function buildPermissionRelationshipNavigationModel({
  viewMode = PERMISSION_RELATIONSHIP_VIEW_MODE.ROLE,
  targetKey = '',
  accounts = [],
  roles = [],
  accessByRoleKey = {},
  navigationSections = null,
  customerMenuConfig = getActiveCustomerMenuConfig(),
} = {}) {
  const currentNavigationSections = getCurrentNavigationSections(
    navigationSections,
    customerMenuConfig
  )
  const presentation = getCustomerNavigationPresentation(customerMenuConfig)
  const context = getPermissionRelationshipContext({
    viewMode,
    targetKey,
    accounts,
    roles,
    accessByRoleKey,
  })
  if (viewMode === PERMISSION_RELATIONSHIP_VIEW_MODE.ACCOUNT) {
    return buildAccountNavigationModel({
      accessByRoleKey,
      navigationSections: currentNavigationSections,
      presentation,
      context,
    })
  }
  return buildRoleNavigationModel({
    accessByRoleKey,
    navigationSections: currentNavigationSections,
    presentation,
    context,
  })
}

// Page decisions and menu placement are independent. Keep every page even when
// its module has only one sidebar entry or it has no sidebar entry of its own.
export function permissionMenuPages(model, input, context, rows) {
  const pages = new Map()
  for (const role of context.roles) {
    if (role.disabled || !context.ready || context.blocked) continue
    const key = getPermissionCenterRoleKey(role)
    const access = accessForRole(input.accessByRoleKey, key)
    for (const page of access.pages || []) {
      if (!page.path || !page.key) continue
      const current = pages.get(page.path) || {
        key: page.key, path: page.path, label: page.label || page.name || '未命名页面', visible: false, reasons: [], keys: new Set(),
      }
      if (page.effective === true) current.visible = true
      else {
        const result = rows.find((row) => row.roleKey === key && row.pageKey === page.key)
        current.reasons.push(`${getPermissionCenterRoleName(role)} · ${result?.result || '待核对'}`)
      }
      for (const id of [...(page.required_all || []), ...(page.required_any || [])]) current.keys.add(id)
      pages.set(page.path, current)
    }
  }
  for (const permission of input.permissions) {
    for (const ref of permission.usage?.pages || []) {
      const page = pages.get(ref.path) || [...pages.values()].find((item) => item.key === ref.key)
      if (page) page.keys.add(permission.permission_key)
    }
  }
  const sections = model.sections.map((group) => ({
    ...group,
    items: group.items.map((entry) => ({
      ...entry,
      pages: entry.pages.flatMap((ref) => {
        const page = pages.get(ref.path)
        if (!page?.visible) return []
        if (!ref.history) page.inMenu = true
        return [ref.history ? { ...page, label: ref.label, history: true } : page]
      }),
    })),
  }))
  return { sections, pages: [...pages.values()] }
}
