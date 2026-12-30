import React, { useContext, useEffect, useRef, useState } from 'react'
import { Alert, Button, Spin, Tag } from 'antd'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import BusinessActionTooltip from '../business-list/BusinessActionTooltip.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'

import { AUTH_SESSION_CHANGED_EVENT } from '@/common/auth/auth'
import { SelectionActionOverlayContext } from '../business-list/BusinessListLayout.jsx'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { listWorkflowTracking } from '../../api/workflowApi.mjs'
import { trackingStatus, trackingStatusColor, trackingTitle } from '../../utils/workflowTracking.mjs'
import { formatWorkflowTaskEventTime } from '../../utils/workflowTaskEventPresentation.mjs'
import { getWorkflowTaskSourceTypeLabel } from '../../utils/dashboardTaskDisplay.mjs'
import WorkflowTrackingDrawer from './WorkflowTrackingDrawer.jsx'
import WorkflowTaskPagination from './WorkflowTaskPagination.jsx'

export default function WorkflowSourceProgressButton({
  sourceType, sourceID, sourceNo = '', processID, profile, disabled = false,
  disabledReason, actionKey = 'workflow-progress', children = '流程跟踪',
  onOpenChange, closeLabel = '返回当前单据', showInMobileTask = false,
}) {
  const { taskBusiness } = useBusinessPageContext() || {}
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState(null)
  const [selection, setSelection] = useState(null)
  const [page, setPage] = useState(1)
  const [reload, setReload] = useState(0)
  const trigger = useRef(null)
  const setActionOverlayOpen = useContext(SelectionActionOverlayContext)
  const canRead = hasActionPermission(profile, PermissionCode.WORKFLOW_TASK_READ) && (!taskBusiness || showInMobileTask)
  const sourceKey = JSON.stringify([sourceType, sourceID, processID, profile?.id, profile?.effective_session, profile?.permissions])
  const key = JSON.stringify([sourceKey, page, reload])
  const changeOpen = (value) => { setOpen(value); onOpenChange?.(value) }
  useEffect(() => {
    setOpen(false)
    setSelection(null)
    setPage(1)
    onOpenChange?.(false)
  }, [sourceKey, canRead, onOpenChange])
  useEffect(() => {
    if (!open || !canRead) return undefined
    const controller = new AbortController()
    setActionOverlayOpen?.(true)
    const closeForSessionChange = () => { controller.abort(); setResult(null); setSelection(null); setOpen(false); onOpenChange?.(false) }
    const onStorage = (event) => { if (event.key === null || event.key === 'admin_access_token') closeForSessionChange() }
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, closeForSessionChange)
    window.addEventListener('storage', onStorage)
    if (!processID) {
      listWorkflowTracking({ scope: 'visible', source_type: sourceType, source_id: sourceID, limit: 20, offset: (page - 1) * 20 }, { signal: controller.signal }).then(
        (data) => {
          if (controller.signal.aborted) return
          if (data.items.some((item) => item.source_type !== sourceType || item.source_id !== sourceID)) {
            setResult({ key, error: true })
          } else if (page > Math.max(1, Math.ceil(data.total / 20))) {
            setPage(Math.max(1, Math.ceil(data.total / 20)))
          } else setResult({ key, data })
        },
        () => { if (!controller.signal.aborted) setResult({ key, error: true }) }
      )
    }
    return () => {
      controller.abort()
      setActionOverlayOpen?.(false)
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, closeForSessionChange)
      window.removeEventListener('storage', onStorage)
    }
  }, [open, canRead, sourceType, sourceID, processID, page, key, onOpenChange, setActionOverlayOpen])
  const current = result?.key === key ? result : null
  const data = current?.data
  const selected = processID ? { kind: 'process', id: processID }
    : selection?.key === key ? selection.item : data?.total === 1 ? data.items[0] : null
  const missingSource = !sourceType || !Number.isSafeInteger(sourceID) || sourceID <= 0
  if (!canRead) return null
  return (
    <>
      <BusinessActionTooltip disabled={disabled || missingSource} disabledReason={disabledReason || (missingSource ? '请选择一张有流程来源的单据' : '请等待当前操作完成')}>
        <Button
          icon={recordActionIcons.workflow}
          ref={trigger}
          size="small"
          disabled={disabled || missingSource}
          data-business-action-key={actionKey}
          data-business-action-role="related"
          aria-haspopup="dialog"
          onClick={() => { setPage(1); setSelection(null); setResult(null); setReload((value) => value + 1); changeOpen(true) }}
        >
          {children}
        </Button>
      </BusinessActionTooltip>
      <WorkflowTrackingDrawer
        open={open}
        expectedSourceType={sourceType}
        expectedSourceID={sourceID}
        trackingRef={open && selected ? { kind: selected.kind, id: selected.id } : null}
        closeLabel={closeLabel}
        onClose={() => changeOpen(false)}
        onAfterClose={() => trigger.current?.focus({ preventScroll: true })}
        navigation={selected && data?.total > 1 ? <Button className="erp-icon-action" icon={recordActionIcons.collaborate} type="link" onClick={() => setSelection(null)}>选择其他流程（{data.total}）</Button> : null}
        overviewFooter={
          <div className="erp-workflow-tracking-footer-actions">
            <Button className="erp-icon-action" icon={recordActionIcons.close} onClick={() => changeOpen(false)}>{closeLabel}</Button>
          </div>
        }
        overview={
          <div className="erp-workflow-source-tracking">
            {sourceNo ? <div className="erp-workflow-source-tracking__source"><span className="erp-workflow-source-tracking__label">{getWorkflowTaskSourceTypeLabel(sourceType)}</span><strong>{sourceNo}</strong></div> : null}
            {!current ? <Spin tip="正在读取关联流程"><div className="erp-workflow-tracking-loading" /></Spin> : current.error ? (
              <Alert type="error" showIcon message="关联流程读取失败" action={<Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={() => setReload((value) => value + 1)}>重试</Button>} />
            ) : data.total ? (
              <>
                <p>选择要查看的流程</p>
                <ul>
                  {data.items.map((item) => (
                    <li key={`${item.kind}:${item.id}`}>
                      <button type="button" onClick={() => setSelection({ key, item })}>
                        <span><strong>{trackingTitle(item)}</strong>{recordActionIcons.view}<Tag color={trackingStatusColor(item)}>{trackingStatus(item)}</Tag></span>
                        <span>{formatWorkflowTaskEventTime(item.started_at)} · {item.initiator_name || '发起人未提供'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {data.total > 20 ? <WorkflowTaskPagination total={data.total} current={page} pageSize={20} pageSizeOptions={[20]} recordLabel="关联流程" onChange={(value) => { setPage(value); setSelection(null) }} /> : null}
              </>
            ) : <Empty description="当前单据暂无可见流程" />}
          </div>
        }
      />
    </>
  )
}

WorkflowSourceProgressButton.selectionActionRole = 'related'
WorkflowSourceProgressButton.selectionActionVisible = ({ profile }) => hasActionPermission(profile, PermissionCode.WORKFLOW_TASK_READ)
