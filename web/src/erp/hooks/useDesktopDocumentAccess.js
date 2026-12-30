import { useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import useBusinessPageContext from './useBusinessPageContext.js'
import useRelatedDocumentAccess from './useRelatedDocumentAccess.js'
import { mobileBusinessRole } from '../utils/businessTaskRoute.mjs'
import { hasActionPermission } from '../utils/masterDataOrderView.mjs'

function subscribeWidth(notify) {
  const mobile = window.matchMedia?.('(max-width: 767px)')
  mobile?.addEventListener?.('change', notify)
  return () => mobile?.removeEventListener?.('change', notify)
}

const narrowScreen = () => Boolean(window.matchMedia?.('(max-width: 767px)').matches)

// A menu can host several workspaces. Its permission alone does not grant receipt access.
export default function useDesktopDocumentAccess() {
  const narrow = useSyncExternalStore(subscribeWidth, narrowScreen, () => true)
  const { pathname } = useLocation()
  const { adminProfile, allowedMenuPaths, taskBusiness } = useBusinessPageContext() || {}
  const canOpen = useRelatedDocumentAccess(adminProfile, allowedMenuPaths)
  return (path, permission) => {
    if (!adminProfile || narrow || taskBusiness || mobileBusinessRole(pathname) || !canOpen(path)) return false
    if (typeof permission === 'function') return permission(adminProfile)
    if (Array.isArray(permission)) return permission.some((code) => hasActionPermission(adminProfile, code))
    return !permission || hasActionPermission(adminProfile, permission)
  }
}
