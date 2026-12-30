import React, { Suspense, useLayoutEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { closeDevReading } from './DevReadingNavigation.jsx'
import { DevWorkspaceNavigation } from './DevPageNav.jsx'
import { resolveDevWorkspaceTool } from '../config/devWorkspaceTools.mjs'

export default function ReadingPanel({ location, source, children }) {
  const navigate = useNavigate()
  const [panel, setPanel] = useState(null)
  // 在同一栏继续查阅时，原链接可能被新内容卸载。只补回已经丢失的键盘焦点。
  useLayoutEffect(() => {
    if (panel && document.activeElement === document.body) panel.focus({ preventScroll: true })
  }, [panel, location.key])
  const title = resolveDevWorkspaceTool(location.pathname, location.search, location.hash)?.tool.label
  return (
    <AppPanel
      title={<span role="heading" aria-level={1}>{title || '查阅资料'}</span>}
      width={1080}
      open
      panelRef={setPanel}
      onClose={() => closeDevReading(navigate, source)}
    >
      {panel && (
        <DevWorkspaceNavigation reading>
          <div className="erp-dev-reference">
            <Suspense fallback={<p role="status">正在加载资料…</p>}>
              {children}
            </Suspense>
          </div>
        </DevWorkspaceNavigation>
      )}
    </AppPanel>
  )
}
