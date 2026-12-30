import { useCallback } from 'react'
import { canOpenRelatedDocumentPath } from '../utils/relatedDocumentNavigation.mjs'

export default function useRelatedDocumentAccess(adminProfile, allowedMenuPaths) {
  return useCallback(
    (path) => canOpenRelatedDocumentPath({ path, adminProfile, allowedMenuPaths }),
    [adminProfile, allowedMenuPaths]
  )
}
