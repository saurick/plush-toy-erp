import React, { useEffect, useState } from 'react'
import { Button, Card } from 'antd'
import { CalendarOutlined, ClockCircleOutlined, RightOutlined, WarningOutlined } from '@ant-design/icons'
import { useSearchParams, useOutletContext } from 'react-router-dom'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { getWorkflowWorkbench } from '../api/workflowApi.mjs'
import { hasActionPermission } from '../utils/masterDataOrderView.mjs'
import { canViewWorkflowApprovalInbox } from '../utils/workflowApprovalInbox.mjs'
import { effectiveSessionAllowsPage } from '../utils/adminProfileSync.mjs'
import { adminAccessRequestIdentity } from '../utils/adminAccessRequestIdentity.mjs'
import { getWorkflowTaskDisplayName } from '../utils/processRuntimePresentation.mjs'
import { getWorkflowTaskSourceNo } from '../utils/dashboardTaskDisplay.mjs'
import { formatWorkflowTaskTime } from '../utils/workflowTaskTiming.mjs'
import useBusinessNavigate from '../hooks/useBusinessNavigate.js'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'

import Empty from '@/common/components/empty/AppEmpty.jsx'
import { BusinessOperationPanel, PageHeaderCard } from '../components/business-list/BusinessListLayout.jsx'
import WorkbenchSummaries from '../components/workbench/WorkbenchSummaries.jsx'
import { ProductCoreDashboard } from '../components/workflow/WorkflowDashboardViews.jsx'
import { getWorkbenchSummaryOptions } from '../utils/workbenchSummary.mjs'

const queues = [
  { value: 'actionable', label: '待处理', Icon: ClockCircleOutlined, query: 'mode=todo' },
  { value: 'approval', label: '待审批', Icon: CalendarOutlined, query: 'mode=approval' },
  { value: 'risk', label: '需关注', Icon: WarningOutlined, query: 'view=risk' },
]

function WorkbenchInbox({ profile, revision }) {
  const [params, setParams] = useSearchParams()
  const navigate = useBusinessNavigate()
  const [response, setResponse] = useState(null)
  const [reload, setReload] = useState(0)
  const options = queues.filter((q) => q.value !== 'approval' || canViewWorkflowApprovalInbox(profile))
  const selected = options.find((q) => q.value === params.get('queue')) || options[0]
  const key = JSON.stringify([selected.value, revision, reload])
  const current = response?.key === key ? response : null
  useEffect(() => {
    const controller = new AbortController()
    getWorkflowWorkbench({ queue_key: selected.value, limit: 3, offset: 0 }, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setResponse({ data, key }) },
      () => { if (!controller.signal.aborted) setResponse({ failed: true, key }) },
    )
    return () => controller.abort()
  }, [key, selected.value])
  const open = (id) => navigate(`/erp/task-board?${selected.query}${id ? `&task_id=${id}` : ''}`,
    { state: { workbenchTask: id ? { adminID: profile.id, taskID: id } : null } })
  return (
    <section className="erp-workbench-priorities" aria-label="我的工作" aria-busy={!current}>
      <PageHeaderCard
        compact
        title="工作概览"
        viewSwitch={(
          <SlidingTabList
            aria-label="工作概览任务"
            value={selected.value}
            options={options.map(({ value, label, Icon }) => ({
            value,
            label: <><Icon aria-hidden="true" /> {label} {current?.data?.counts[value] ?? '—'}</>,
          }))}
            onChange={(value) => {
            const next = new URLSearchParams(params)
            next.set('queue', value)
            setParams(next, { replace: true })
          }}
          />
      )}
      />
      <BusinessOperationPanel
        compact
        commandSummary={<strong><CalendarOutlined aria-hidden="true" /> {selected.value === 'risk' ? '需要关注' : selected.value === 'approval' ? '待我审批' : '待我办理'}</strong>}
        actions={<Button type="link" size="small" onClick={() => open()}>任务管理<RightOutlined aria-hidden="true" /></Button>}
      />
      <div className="erp-workbench-inbox">
        {!current ? <span role="status">正在读取任务…</span> : current.failed ? (
          <span role="alert">暂时无法读取任务<Button type="link" size="small" onClick={() => setReload((value) => value + 1)}>重新读取</Button></span>
      ) : !current.data.items.length ? <span>暂无{selected.label}的任务</span> : current.data.items.map((task) => (
        <button key={task.id} type="button" className="erp-workbench-inbox__entry" onClick={() => open(task.id)}>
          <strong>{getWorkflowTaskDisplayName(task)}</strong>
          <span>{getWorkflowTaskSourceNo(task)}</span>
          <span>{task.due_at ? `截止 ${formatWorkflowTaskTime(task.due_at, { exact: true })}` : '截止未设置'}</span>
          <span className="erp-workbench-inbox__action">{selected.value === 'approval' ? '审核' : '查看'}<RightOutlined aria-hidden="true" /></span>
        </button>
      ))}
      </div>
    </section>
  )
}

export default function WorkbenchPage() {
  const { adminProfile, registerPageRefresh, allowedMenuPaths } = useOutletContext()
  const navigate = useBusinessNavigate()
  const [refreshRevision, setRefreshRevision] = useState(0)
  const preview = adminProfile?.is_super_admin === true && !adminProfile.effective_session?.customer?.key
  const options = getWorkbenchSummaryOptions(adminProfile)
  const canReadTasks = !preview && (adminProfile?.is_super_admin || allowedMenuPaths?.includes('/erp/task-board')) &&
    effectiveSessionAllowsPage(adminProfile, 'task-board', { isLocalDev: false, isSuperAdmin: adminProfile?.is_super_admin === true }) &&
    hasActionPermission(adminProfile, PermissionCode.ERP_WORKBENCH_READ) &&
    hasActionPermission(adminProfile, PermissionCode.WORKFLOW_TASK_READ)
  const hasSummaries = !preview && options.length > 0
  useEffect(() => registerPageRefresh?.(hasSummaries || canReadTasks ? () => {
    setRefreshRevision((current) => current + 1)
    return true
  } : null), [registerPageRefresh, hasSummaries, canReadTasks])

  return (
    <section aria-label="工作概览" className="erp-dashboard-page erp-business-page-layout">
      {canReadTasks ? <WorkbenchInbox key={adminAccessRequestIdentity(adminProfile)} profile={adminProfile} revision={refreshRevision} /> : <PageHeaderCard compact title="工作概览" />}
      {preview ? <ProductCoreDashboard onNavigate={navigate} /> : hasSummaries ? (
        <WorkbenchSummaries options={options} refreshRevision={refreshRevision} />
      ) : (
        <Card><Empty description="当前岗位没有可查看的业务汇总" /></Card>
      )}
    </section>
  )
}
