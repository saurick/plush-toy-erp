import React, { useLayoutEffect, useRef } from 'react'
import { Button, Typography } from 'antd'
import { useLocation, useSearchParams } from 'react-router-dom'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import {
  WorkbenchNotice,
  WorkbenchSection,
} from '../components/WorkbenchPattern.jsx'
import TaskHandlingMatrix, { TaskHandlingRules } from '../components/flow-state/TaskHandlingMatrix.jsx'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { validateTaskHandlingSearch } from '../config/devTaskHandling.mjs'
import { DEV_TASK_HANDLING_PANELS } from '../config/devWorkspaceTools.mjs'
import '../components/flow-state/taskHandlingMatrix.css'

export default function DevTaskHandlingPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const view = params.get('view') === 'rules' ? 'rules' : 'list'
  const listScrollTop = useRef(null)
  const focusListSearch = useRef(false)
  const error = validateTaskHandlingSearch(params, DEV_FLOW_STATE_CATALOG)
  const showList = view === 'list'
  const changeView = (next) => {
    if (next === view) return
    if (showList) listScrollTop.current = window.scrollY
    setParams((current) => {
      const search = new URLSearchParams(current)
      if (next === 'rules') search.set('view', next)
      else search.delete('view')
      return search
    }, { state: location.state, preventScrollReset: true })
  }

  useLayoutEffect(() => {
    if (error) {
      listScrollTop.current = null
      return undefined
    }
    if (listScrollTop.current === null && !focusListSearch.current) return undefined
    const top = showList ? listScrollTop.current ?? 0 : 0
    // Restore the scroll position once the newly visible pane has its full height.
    const frame = window.requestAnimationFrame(() => {
      if (showList && focusListSearch.current) {
        focusListSearch.current = false
        document.getElementById(DEV_TASK_HANDLING_PANELS.list.panelId)?.querySelector('input[aria-label="搜索办理事项"]')?.focus()
      } else if (window.scrollY !== top) window.scrollTo({ top, behavior: 'instant' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [error, showList])

  return (
    <div className="erp-dev-workspace-page erp-dev-task-handling-page">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-task-handling__header"
        title={
          <Typography.Title level={1}>
            岗位与任务
          </Typography.Title>
        }
        onWorkspaceViewChange={() => {
          if (!showList) changeView('list')
          return true
        }}
        tools={showList ? <Button type="link" onClick={() => changeView('rules')}>通用办理规则</Button> : null}
      >
        <DevReadingReturn />
      </DevPageHeader>
      <main className="erp-dev-task-handling__content">
        {error ? (
          <WorkbenchNotice
            tone="error"
            title={error}
            action={<Button onClick={() => setParams({})}>重新选择</Button>}
          />
        ) : (
          <WorkbenchSection flat>
            <div id={DEV_TASK_HANDLING_PANELS.list.panelId} role="tabpanel" aria-labelledby={DEV_TASK_HANDLING_PANELS.list.tabId}>
              <div hidden={!showList}><TaskHandlingMatrix businessCatalog={DEV_FLOW_STATE_CATALOG} /></div>
              {!showList && <TaskHandlingRules onBrowseTasks={() => { focusListSearch.current = true; changeView('list') }} />}
            </div>
          </WorkbenchSection>
        )}
      </main>
    </div>
  )
}
