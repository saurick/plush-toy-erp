import React, { useLayoutEffect, useRef } from 'react'
import { Button, Typography } from 'antd'
import { useSearchParams } from 'react-router-dom'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import {
  WorkbenchNotice,
  WorkbenchSection,
} from '../components/WorkbenchPattern.jsx'
import TaskHandlingMatrix, { TaskHandlingRules } from '../components/flow-state/TaskHandlingMatrix.jsx'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import {
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_TASK_HANDLING_ROUTE,
} from '../config/devRoutes.mjs'
import { validateTaskHandlingSearch } from '../config/devTaskHandling.mjs'
import '../components/flow-state/taskHandlingMatrix.css'

const TASK_HANDLING_VIEWS = [
  { value: 'list', label: '任务清单' },
  { value: 'rules', label: '操作与填写规则' },
]

export default function DevTaskHandlingPage() {
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'rules' ? 'rules' : 'list'
  const listScrollTop = useRef(null)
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
    }, { preventScrollReset: true })
  }

  useLayoutEffect(() => {
    if (error) {
      listScrollTop.current = null
      return undefined
    }
    if (listScrollTop.current === null) return undefined
    const top = showList ? listScrollTop.current : 0
    // Restore the scroll position once the newly visible pane has its full height.
    const frame = window.requestAnimationFrame(() => {
      if (window.scrollY !== top) window.scrollTo({ top, behavior: 'instant' })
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
            {DEV_PAGE_TITLE_BY_ROUTE[DEV_TASK_HANDLING_ROUTE]}
          </Typography.Title>
        }
        navigation={!error && (
          <SlidingTabList className="erp-navigation-tabs erp-navigation-tabs--options" aria-label="任务办理视图">
            {TASK_HANDLING_VIEWS.map(({ value, label }) => (
              <button
                key={value}
                id={`dev-task-handling-tab-${value}`}
                type="button"
                role="tab"
                aria-selected={value === view}
                aria-controls={`dev-task-handling-panel-${value}`}
                onClick={() => changeView(value)}
              >
                {label}
              </button>
            ))}
          </SlidingTabList>
        )}
      />
      <main className="erp-dev-task-handling__content">
        {error ? (
          <WorkbenchNotice
            tone="error"
            title={error}
            action={<Button onClick={() => setParams({})}>重新选择</Button>}
          />
        ) : (
          <WorkbenchSection>
            <div id="dev-task-handling-panel-list" role="tabpanel" aria-labelledby="dev-task-handling-tab-list" hidden={!showList} tabIndex={0}>
              <TaskHandlingMatrix businessCatalog={DEV_FLOW_STATE_CATALOG} />
            </div>
            <div id="dev-task-handling-panel-rules" role="tabpanel" aria-labelledby="dev-task-handling-tab-rules" hidden={showList} tabIndex={0}>
              {!showList && <TaskHandlingRules />}
            </div>
          </WorkbenchSection>
        )}
      </main>
    </div>
  )
}
