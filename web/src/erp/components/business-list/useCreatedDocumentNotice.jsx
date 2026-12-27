import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button } from 'antd'
import { useLocation } from 'react-router-dom'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import useBusinessNavigate from '../../hooks/useBusinessNavigate.js'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import { canOpenRelatedDocumentPath } from '../../utils/relatedDocumentNavigation.mjs'
import { mobileBusinessRole } from '../../utils/businessTaskRoute.mjs'

// 业务写入成功只展示回执。切换账号、来源或任务后，旧请求不能把入口带到新对象上。
export default function useCreatedDocumentNotice(source, canRead) {
  const { adminProfile, allowedMenuPaths, taskBusiness } = useBusinessPageContext() || {}
  const { pathname } = useLocation()
  const navigate = useBusinessNavigate()
  const access = useMemo(() => adminAccessRequestIdentity(adminProfile), [adminProfile])
  const taskID = taskBusiness?.task?.id
  const scope = useMemo(() => ({ source, access, taskID }), [source, access, taskID])
  const [notice, setNotice] = useState(null)
  const current = useRef(scope)
  useLayoutEffect(() => {
    current.current = scope
    return () => { current.current = null }
  }, [scope])
  const show = useCallback((result) => {
    if (current.current === scope) setNotice({ ...result, scope })
  }, [scope])
  if (!source || notice?.scope !== scope) return [null, show]

  const { message, number, label, to } = notice
  const canOpen = canRead && !taskBusiness && !mobileBusinessRole(pathname) &&
    canOpenRelatedDocumentPath({ path: to, adminProfile, allowedMenuPaths })
  const receipt = (
    <Alert
      key={to}
      type="success"
      showIcon
      closable
      onClose={() => setNotice(null)}
      message={<span role="status"><span>{message}</span> · <strong>{number}</strong></span>}
      action={canOpen ? <Button size="small" onClick={() => navigate(to)}>{label}</Button> : null}
    />
  )
  return [receipt, show]
}
