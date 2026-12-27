import React, { useEffect, useState } from 'react'
import { Card } from 'antd'
import { useOutletContext } from 'react-router-dom'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { getWorkflowWorkbench } from '../api/workflowApi.mjs'
import { hasActionPermission } from '../utils/masterDataOrderView.mjs'
import { canViewWorkflowApprovalInbox } from '../utils/workflowApprovalInbox.mjs'
import { effectiveSessionAllowsPage } from '../utils/adminProfileSync.mjs'
import { adminAccessRequestIdentity } from '../utils/adminAccessRequestIdentity.mjs'
import { WORKFLOW_TASKS_CHANGED } from '../utils/workflowTaskChanges.mjs'
import useBusinessNavigate from '../hooks/useBusinessNavigate.js'

import Empty from '@/common/components/empty/AppEmpty.jsx'
import { PageHeaderCard } from '../components/business-list/BusinessListLayout.jsx'
import WorkbenchSummaries from '../components/workbench/WorkbenchSummaries.jsx'
import { ProductCoreDashboard } from '../components/workflow/WorkflowDashboardViews.jsx'
import { getWorkbenchSummaryOptions } from '../utils/workbenchSummary.mjs'

const queues = [
  { key: 'todo', label: '待处理' },
  { key: 'approval', label: '待审批' },
  { key: 'risk', label: '需关注' },
]

function WorkbenchTaskCounts({ profile, revision, todoCount }) {
  const [result, setResult] = useState(null)
  const [changes, setChanges] = useState(0)
  const canApprove = canViewWorkflowApprovalInbox(profile)
  useEffect(() => {
    const refresh = () => setChanges((n) => n + 1)
    window.addEventListener(WORKFLOW_TASKS_CHANGED, refresh)
    return () => window.removeEventListener(WORKFLOW_TASKS_CHANGED, refresh)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    // 概览接口同时返回审批和风险总数，取最小页即可。普通队列排除了风险任务，不能代替待办总数。
    getWorkflowWorkbench({ queue_key: 'risk', limit: 1, offset: 0 }, { signal: controller.signal }).then(
      ({ counts }) => { if (!controller.signal.aborted) setResult({ counts, revision, changes }) },
      () => { if (!controller.signal.aborted) setResult({ failed: true, revision, changes }) }
    )
    return () => controller.abort()
  }, [revision, changes])
  const current = result?.revision === revision && result.changes === changes ? result : null
  return (
    <dl className="erp-workbench-task-counts" aria-label="工作概览任务" role="group" aria-busy={!current || todoCount === undefined}>
      {queues.filter(({ key }) => key !== 'approval' || canApprove).map(({ key, label }) => {
        const count = key === 'todo' ? todoCount : current?.counts?.[key]
        const failed = key === 'todo' ? todoCount === null : current?.failed
        const missing = failed ? '数量暂不可用，请刷新重试' : '数量读取中'
        return (
          <div key={key} title={count == null ? missing : undefined}>
            <dt>{label}</dt>
            <dd aria-label={count == null ? missing : `${count} 项`}>{count ?? '—'}</dd>
          </div>
        )
      })}
    </dl>
  )
}

export default function WorkbenchPage() {
  const { adminProfile, registerPageRefresh, allowedMenuPaths, desktopTodoCount } = useOutletContext()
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
      <PageHeaderCard
        compact
        title="工作概览"
        viewSwitch={canReadTasks ? (
          <WorkbenchTaskCounts
            key={adminAccessRequestIdentity(adminProfile)}
            profile={adminProfile}
            revision={refreshRevision}
            todoCount={desktopTodoCount}
          />
        ) : null}
      />
      {preview ? <ProductCoreDashboard onNavigate={navigate} /> : hasSummaries ? (
        <WorkbenchSummaries options={options} refreshRevision={refreshRevision} />
      ) : (
        <Card><Empty description="当前岗位没有可查看的业务汇总" /></Card>
      )}
    </section>
  )
}
