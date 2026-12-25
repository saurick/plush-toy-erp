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
import TaskFlowView from '../components/flow-state/TaskFlowView.jsx'
import TaskHandlingMatrix, { TaskHandlingRules } from '../components/flow-state/TaskHandlingMatrix.jsx'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { validateTaskHandlingSearch } from '../config/devTaskHandling.mjs'
import { DEV_TASK_HANDLING_PANELS } from '../config/devWorkspaceTools.mjs'
import '../components/flow-state/taskHandlingMatrix.css'

export default function DevTaskHandlingPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const view = params.get('view') || 'list'
  const listScrollTop = useRef(null)
  const restoringFlow = useRef(Boolean(location.state?.flowRestoreFrame?.sourceContext?.taskFlow))
  const focusListSearch = useRef(false)
  const error = validateTaskHandlingSearch(params, DEV_FLOW_STATE_CATALOG)
  const showList = view === 'list'
  const changeView = (next) => {
    if (next === view) return
    if (showList) listScrollTop.current = window.scrollY
    setParams((current) => {
      const search = new URLSearchParams(current)
      if (next !== 'list') search.set('view', next)
      else search.delete('view')
      return search
    }, { state: location.state, preventScrollReset: true })
  }

  useLayoutEffect(() => {
    if (error) {
      listScrollTop.current = null
      return undefined
    }
    // 从规则返回时由共用阅读器恢复滚动和焦点，避免页签初始化抢回页首。
    if (restoringFlow.current && view === 'flow') return undefined
    restoringFlow.current = false
    if (showList && listScrollTop.current === null && !focusListSearch.current) return undefined
    const top = showList ? listScrollTop.current ?? 0 : 0
    // 重新停靠详情后，页签切回清单仍由原页签接续键盘导航。
    const listTab = document.getElementById(DEV_TASK_HANDLING_PANELS.list.tabId)
    const fromTab = showList && document.activeElement === listTab
    const frame = window.requestAnimationFrame(() => {
      if (showList && focusListSearch.current) {
        focusListSearch.current = false
        document.getElementById(DEV_TASK_HANDLING_PANELS.list.panelId)?.querySelector('input[aria-label="搜索办理事项"]')?.focus()
      } else {
        if (fromTab) listTab.focus({ preventScroll: true })
        if (window.scrollY !== top) window.scrollTo({ top, behavior: 'instant' })
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [error, showList, view])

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
        onWorkspaceViewChange={(target) => {
          changeView(target.tabId === DEV_TASK_HANDLING_PANELS.flow.tabId ? 'flow' : 'list')
          return true
        }}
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
            <div id={DEV_TASK_HANDLING_PANELS.list.panelId} role="tabpanel" hidden={view === 'flow'} aria-labelledby={DEV_TASK_HANDLING_PANELS.list.tabId}>
              <div hidden={!showList}><TaskHandlingMatrix businessCatalog={DEV_FLOW_STATE_CATALOG} onShowFlow={() => changeView('flow')} onShowRules={() => changeView('rules')} /></div>
              {view === 'rules' && <TaskHandlingRules onBrowseTasks={() => { focusListSearch.current = true; changeView('list') }} />}
            </div>
            <div id={DEV_TASK_HANDLING_PANELS.flow.panelId} role="tabpanel" hidden={view !== 'flow'} aria-labelledby={DEV_TASK_HANDLING_PANELS.flow.tabId}>
              {view === 'flow' && <TaskFlowView catalog={DEV_FLOW_STATE_CATALOG} stage={params.get('stage')} action={params.get('action')} />}
            </div>
          </WorkbenchSection>
        )}
      </main>
    </div>
  )
}
