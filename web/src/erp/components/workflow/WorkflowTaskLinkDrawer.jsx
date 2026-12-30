import React, { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LeftOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Spin } from 'antd'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import { isReadAccessDenied } from '@/common/consts/errorCodes'
import { RpcErrorCode } from '@/common/consts/errorCodes.generated.js'
import { WorkflowTaskStatus } from '../../../common/consts/statuses.generated.mjs'
import { explainWorkflowActionAccess, getWorkflowTask, getWorkflowTaskLink } from '../../api/workflowApi.mjs'
import { buildWorkflowBusinessChain } from '../../utils/workflowBusinessChain.mjs'
import { buildWorkflowActionAccessState } from '../../utils/workflowTaskActionAccess.mjs'
import { singleTaskLinkAction, taskLinkID, workflowTaskLinkPath } from '../../utils/workflowTaskLink.mjs'
import { TaskCopyButton } from './WorkflowTaskCopy.jsx'
import WorkflowProgressMarker from './WorkflowProgressMarker.jsx'
import './workflowTracking.css'
import './workflowBusinessChain.css'

export default function WorkflowTaskLinkDrawer({ profile, taskOpen = false, mobile = false, autoOpenRef, onOpenTask }) {
  const [search, setSearch] = useSearchParams()
  const rawID = search.get('link_task')
  const id = taskLinkID(rawID)
  const open = rawID !== null && !taskOpen
  const [result, setResult] = useState(null)
  const [reload, setReload] = useState(0)
  const [opening, setOpening] = useState(false)
  const [failure, setFailure] = useState(null)
  const [appending, setAppending] = useState(false)
  const localAutoRef = useRef('')
  const attempted = autoOpenRef || localAutoRef
  const actionRequest = useRef(null)
  const loadRequest = useRef(null)
  const onOpen = useRef(onOpenTask)
  onOpen.current = onOpenTask
  const scope = JSON.stringify([profile?.id, profile?.effective_session, profile?.permissions, profile?.roles])
  const identity = `${scope}:${id}`
  const key = `${identity}:${reload}`
  useEffect(() => {
    setFailure(null)
    setOpening(false)
    setAppending(false)
    if (!open || !id) return undefined
    const request = new AbortController()
    loadRequest.current = request
    getWorkflowTaskLink(id, { signal: request.signal }).then(
      (data) => { if (!request.signal.aborted) setResult({ key, data, nextOffset: data.items.length }) },
      () => { if (!request.signal.aborted) setResult({ key, error: true }) }
    )
    return () => {
      request.abort()
      loadRequest.current?.abort()
      actionRequest.current?.abort()
      actionRequest.current = null
    }
  }, [open, id, key])
  const current = result?.key === key ? result : null
  const data = current?.data
  const openTask = async (item, automatic = false) => {
    if (actionRequest.current) return
    const request = new AbortController()
    actionRequest.current = request
    setOpening(true)
    setFailure(null)
    try {
      const task = await getWorkflowTask(item.id, { signal: request.signal })
      const explainData = await explainWorkflowActionAccess({ task_id: item.id }, { signal: request.signal })
      if (request.signal.aborted) return
      const access = buildWorkflowActionAccessState({ task, explainData })
      const handle = [WorkflowTaskStatus.READY, WorkflowTaskStatus.BLOCKED].includes(task.task_status_key) && access.source === 'backend' && access.canHandle
      if (automatic && !handle) {
        setReload((value) => value + 1)
        return
      }
      onOpen.current(task, handle)
    } catch {
      if (!request.signal.aborted) {
        setFailure({ kind: 'open', message: '任务暂时无法打开，可能已流转或权限发生变化。请刷新进度后重试。' })
      }
    } finally {
      if (actionRequest.current === request) actionRequest.current = null
      if (!request.signal.aborted) setOpening(false)
    }
  }
  const opener = useRef(openTask)
  opener.current = openTask
  useEffect(() => {
    if (!open || !data || attempted.current === identity) return
    attempted.current = identity
    const task = singleTaskLinkAction(data)
    if (task) opener.current(task, true)
  }, [open, data, identity, attempted])
  const close = () => {
    setSearch((params) => { const next = new URLSearchParams(params); next.delete('link_task'); return next }, { replace: true })
    attempted.current = ''
  }
  const append = async () => {
    if (appending || !data?.truncated) return
    const request = new AbortController()
    loadRequest.current = request
    setAppending(true)
    setFailure(null)
    try {
      const next = await getWorkflowTaskLink(id, { offset: current.nextOffset, signal: request.signal })
      if (!request.signal.aborted) {
        const items = [...new Map([...data.items, ...next.items].map((item) => [item.id, item])).values()]
        setResult({
          key,
          nextOffset: current.nextOffset + next.items.length,
          data: { ...next, items },
          continued: true,
        })
      }
    } catch (error) {
      if (request.signal.aborted) return
      const unavailable = isReadAccessDenied(error) || Number(error?.code) === RpcErrorCode.RESOURCE_NOT_FOUND
      if (mobile && unavailable) {
        setResult({ key, error: true })
        return
      }
      setFailure({
        kind: 'append',
        message: mobile ? '已加载的关联任务保留，请重试。' : '后续任务读取失败，已加载内容保留，请重试。',
      })
    } finally {
      if (!request.signal.aborted) setAppending(false)
    }
  }
  const mobileAppendError = mobile && failure?.kind === 'append'
  const tasks = data ? buildWorkflowBusinessChain(data, id).tasks : []
  const pending = tasks.filter((item) => [WorkflowTaskStatus.READY, WorkflowTaskStatus.BLOCKED].includes(item.task_status_key))
  const ended = tasks.filter((item) => ![WorkflowTaskStatus.READY, WorkflowTaskStatus.BLOCKED].includes(item.task_status_key))
  const renderTask = (item) => (
    <li key={item.id} className="workflow-business-chain__task" data-status={item.task_status_key}>
      <WorkflowProgressMarker status={item.task_status_key} />
      <div className="workflow-business-chain__task-content">
        <div className="workflow-business-chain__task-heading">
          <Button className="erp-icon-action" icon={recordActionIcons.openSource} type="link" disabled={opening || appending} onClick={() => openTask(item)}>{item.name}</Button>
          <span className="workflow-business-chain__responsibility">{item.responsibilityLabel}</span>
        </div>
        <div className="workflow-business-chain__references">
          {item.references.map(({ label, value }) => <span key={value}>{label}：{value}</span>)}
          {item.current ? <span>分享的任务</span> : null}
          {item.can_handle ? <span>待您办理</span> : null}
        </div>
      </div>
    </li>
  )
  return (
    <AppPanel
      sidePanel={{ purpose: 'task-link' }}
      title="任务链"
      open={open}
      onClose={close}
      closeIcon={<LeftOutlined aria-hidden />}
      closable={{ placement: 'start', 'aria-label': '返回任务列表' }}
      width="min(760px, 100vw)"
      className="erp-workflow-drawer erp-workflow-tracking-drawer"
      footer={<div className="erp-workflow-tracking-footer-actions"><Button icon={<ReloadOutlined aria-hidden />} disabled={opening || appending || !id} onClick={() => setReload((value) => value + 1)}>刷新进度</Button>{id ? <TaskCopyButton text={new URL(workflowTaskLinkPath(id), window.location.origin).href} label="任务链接" showLabel /> : null}</div>}
    >
      {!id ? <Alert type="error" message="任务链接无效" /> : !current ? <Spin tip="正在读取任务链"><div className="erp-workflow-tracking-loading" /></Spin> : current.error ? (
        <Alert type="error" showIcon message="无法打开任务链" description="任务不存在、当前账号无权查看，或读取暂时失败。请核对账号后重试。" action={<Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={() => setReload((value) => value + 1)}>重新读取</Button>} />
      ) : (
        <div className="workflow-business-chain erp-workflow-tracking-detail" aria-label="分享任务链" aria-busy={opening}>
          {opening ? <p role="status">正在打开任务…</p> : null}
          {failure && !mobileAppendError ? <p role="alert">{failure.message}</p> : null}
          <h3>当前待办</h3>
          {pending.length ? <ul className="workflow-business-chain__tasks">{pending.map(renderTask)}</ul> : <p>当前可见任务已结束。</p>}
          {ended.length ? <><h3>已处理记录</h3><ul className="workflow-business-chain__tasks">{ended.map(renderTask)}</ul></> : null}
          {mobile && (data.truncated || current.continued) && (
            <MobileListContinuation
              active={!opening}
              loaded={data.items.length}
              unit="条任务"
              hasMore={data.truncated}
              loading={appending}
              error={mobileAppendError ? failure.message : ''}
              onMore={append}
            />
          )}
          {!mobile && data.truncated && <Button className="erp-icon-action" icon={recordActionIcons.more} loading={appending} disabled={opening} onClick={append}>继续加载关联任务</Button>}
        </div>
      )}
    </AppPanel>
  )
}
