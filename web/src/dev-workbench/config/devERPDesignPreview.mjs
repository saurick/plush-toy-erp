import { mobileRoleDefinitions } from '../../erp/config/appRegistry.mjs'

export const ERP_DESIGN_PREVIEW_DOCUMENT = '/erp-design-preview.html'
export const ERP_DESIGN_PREVIEW_CHANNEL = 'plush-erp-design-preview'
export const ERP_DESIGN_PREVIEW_ENTRIES = [
  { value: 'desktop', label: '桌面 ERP' },
  { value: 'mobile-tasks', label: '手机版' },
  { value: 'login', label: '登录页' },
]

export const ERP_DESIGN_PREVIEW_ROLES = [
  ...mobileRoleDefinitions.map(({ roleKey, label }) => ({
    value: roleKey,
    label,
  })),
  { value: 'all', label: '全部岗位' },
]
const mobileRoles = new Set(ERP_DESIGN_PREVIEW_ROLES.map(({ value }) => value))
const defaultRole = 'warehouse'
const desktopEntry = '/erp/dashboard'
const loginEntry = '/admin-login'
const localBase = 'https://preview.invalid'

export function normalizeERPDesignPath(path) {
  if (
    typeof path !== 'string' ||
    !path.startsWith('/') ||
    path.startsWith('//') ||
    /[\\\s]/u.test(path)
  ) {
    return ''
  }
  const { origin, pathname, search, hash } = new URL(path, localBase)
  if (
    origin !== localBase ||
    !/^\/(?:erp(?:\/[a-z0-9-]+)*\/?|m\/[a-z-]+(?:\/[a-z0-9-]+)*\/?|entry|admin-login|legal\/(?:privacy|system-rules)|task-link\/\d+)$/u.test(
      pathname
    )
  ) {
    return ''
  }
  const role = /^\/m\/([^/]+)/u.exec(pathname)?.[1]
  return role && !mobileRoles.has(role) ? '' : pathname + search + hash
}

export function erpDesignMobileRole(path) {
  return /^\/m\/([^/?#]+)/u.exec(path)?.[1] ?? ''
}

export function erpDesignMobilePath(role) {
  return `/m/${mobileRoles.has(role) ? role : defaultRole}/tasks`
}

export function erpDesignModeForPath(path, previous) {
  if (/^\/erp(?:\/|[?#]|$)/u.test(path)) return 'desktop'
  if (erpDesignMobileRole(path)) return 'mobile-tasks'
  if (path.startsWith(loginEntry)) return 'login'
  return previous
}

export function erpDesignPreviewLocation(params) {
  const requested = params.get('page')
  const mode = ERP_DESIGN_PREVIEW_ENTRIES.some(
    ({ value }) => value === requested
  )
    ? requested
    : 'desktop'
  const fallback =
    mode === 'mobile-tasks'
      ? erpDesignMobilePath(params.get('role'))
      : mode === 'login'
        ? loginEntry
        : desktopEntry
  const path = normalizeERPDesignPath(params.get('erp'))
  const from = normalizeERPDesignPath(params.get('from'))
  const legalFrom = normalizeERPDesignPath(params.get('legalFrom'))
  return {
    mode,
    path: path && erpDesignModeForPath(path, mode) === mode ? path : fallback,
    from: mode === 'login' && /^\/(?:erp|m)\//u.test(from) ? from : '',
    legalFrom:
      mode === 'login' &&
      path.startsWith('/legal/') &&
      legalFrom.startsWith(loginEntry)
        ? legalFrom
        : '',
  }
}

export function erpDesignPreviewParams(mode, path, from, legalFrom) {
  const role = erpDesignMobileRole(path)
  const entry = {
    desktop: desktopEntry,
    'mobile-tasks': erpDesignMobilePath(role),
    login: loginEntry,
  }[mode]
  return {
    page: mode,
    role: role || null,
    erp: path === entry ? null : path,
    from: from || null,
    legalFrom: legalFrom || null,
  }
}

export function isERPDesignPreviewDocument(pathname) {
  return (
    pathname === ERP_DESIGN_PREVIEW_DOCUMENT ||
    pathname.startsWith(`${ERP_DESIGN_PREVIEW_DOCUMENT}/`)
  )
}
